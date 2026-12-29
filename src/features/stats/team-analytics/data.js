import { loadMatchMetaMap, aggregateTeamMatches, dedupeMatchesBySourceId } from '../../../shared/utils/match-utils.js';

let _taBaseCache = { rev: -1, data: null };

const SCORING_BREAKDOWN_DEFS = [
  { key: 'pts_paint', label: 'Points in the Paint' },
  { key: 'pts_from_tov', label: 'Points from Turnovers' },
  { key: 'pts_fastbreak', label: 'Fastbreak Points' },
  { key: 'pts_second_chance', label: 'Second Chance Points' },
  { key: 'pts_bench', label: 'Bench Points' },
];

export function buildScoringBreakdown(views = [], teamStatsList = [], selectedTeam = '') {
  const byMatch = new Map();
  for (const row of teamStatsList || []) {
    if (!row || row.match_id == null) continue;
    const key = String(row.match_id);
    const list = byMatch.get(key);
    if (list) list.push(row);
    else byMatch.set(key, [row]);
  }

  const normTeam = String(selectedTeam || '').trim().toLowerCase();
  const buckets = SCORING_BREAKDOWN_DEFS.map(def => ({
    ...def,
    teamTotal: 0,
    oppTotal: 0,
    teamGames: 0,
    oppGames: 0,
    trackedPts: 0,
  }));

  let trackedGp = 0;
  for (const v of views || []) {
    const rows = byMatch.get(String(v.m?.id)) || [];
    if (!rows.length) continue;

    const myRow = rows.find(r => String(r.team_id || '') === v.mySide)
      || (normTeam ? rows.find(r => String(r.team_name || '').trim().toLowerCase() === normTeam) : null)
      || null;
    const oppRow = rows.find(r => String(r.team_id || '') === v.oppSide)
      || (myRow ? rows.find(r => r !== myRow) : null)
      || null;

    const hasAnyMy = myRow && SCORING_BREAKDOWN_DEFS.some(d => myRow[d.key] != null);
    if (hasAnyMy) trackedGp++;

    for (const b of buckets) {
      const myVal = myRow?.[b.key];
      if (myVal != null && Number.isFinite(Number(myVal))) {
        b.teamTotal += Number(myVal);
        b.teamGames++;
        if (v.myScore != null && Number.isFinite(Number(v.myScore))) {
          b.trackedPts += Number(v.myScore);
        }
      }
      const oppVal = oppRow?.[b.key];
      if (oppVal != null && Number.isFinite(Number(oppVal))) {
        b.oppTotal += Number(oppVal);
        b.oppGames++;
      }
    }
  }

  const cards = buckets.map(b => {
    const hasTeam = b.teamGames > 0;
    const hasOpp = b.oppGames > 0;
    const tAvg = hasTeam ? b.teamTotal / b.teamGames : 0;
    const oAvg = hasOpp ? b.oppTotal / b.oppGames : 0;
    let barPct = 0;
    if (hasTeam && hasOpp) {
      barPct = (tAvg + oAvg) > 0
        ? Math.max(8, Math.min(92, (tAvg / (tAvg + oAvg)) * 100))
        : 50;
    } else if (hasTeam) {
      barPct = tAvg > 0 ? 100 : 0;
    }

    return {
      key: b.key,
      label: b.label,
      teamAvg: hasTeam ? tAvg.toFixed(1) : 'N/A',
      oppAvg: hasOpp ? oAvg.toFixed(1) : 'N/A',
      teamTotal: b.teamTotal,
      oppTotal: b.oppTotal,
      teamGames: b.teamGames,
      oppGames: b.oppGames,
      share: hasTeam && b.trackedPts > 0
        ? `${((b.teamTotal / b.trackedPts) * 100).toFixed(1)}%`
        : null,
      barPct,
      better: hasTeam && hasOpp ? tAvg >= oAvg : true,
      hasData: hasTeam,
    };
  });

  return {
    trackedGp,
    totalGp: (views || []).length,
    cards,
  };
}

export async function getTeamAnalyticsBaseData() {
  const rev = (typeof window !== 'undefined' && typeof window.getDbRevision === 'function')
    ? window.getDbRevision()
    : -1;
  if (rev >= 0 && _taBaseCache.rev === rev && _taBaseCache.data) {
    return _taBaseCache.data;
  }

  const [matches, players, rosters, pmsList, teamStatsList, defaultTeamName] = await Promise.all([
    txGetAll('matches'),
    txGetAll('players'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
    txGetAll('team_match_stats'),
    getSetting('team_name', 'My Team'),
  ]);
  const rawCompleted = matches.filter(m => m.status === 'completed' || m.status === 'archived');
  if (!rawCompleted.length) {
    const empty = { empty: true, players, rosters, pmsList, teamStatsList, defaultTeamName, gsMap: {}, metaByMatch: {}, completed: [], filterRows: [] };
    if (rev >= 0) _taBaseCache = { rev, data: empty };
    return empty;
  }

  const { gsMap, metaByMatch } = await loadMatchMetaMap(rawCompleted, getSetting);
  const completed = dedupeMatchesBySourceId(rawCompleted, gsMap, metaByMatch);
  const filterRows = completed.flatMap(m => {
    const meta = metaByMatch[m.id] || {};
    const base = {
      year: meta.year || '',
      competition: meta.competition || m.competition || '',
      level: meta.level || m.level || '',
      ageGroup: meta.ageGroup || '',
      gender: meta.gender || '',
    };
    return [...new Set([m.home_team, m.opponent].filter(Boolean))].map(team => ({ ...base, team }));
  });

  const data = { empty: false, players, rosters, pmsList, teamStatsList, defaultTeamName, gsMap, metaByMatch, completed, filterRows };
  if (rev >= 0) _taBaseCache = { rev, data };
  return data;
}

export function buildTeamAnalyticsMetrics(filtered, selectedTeam, {
  gsMap, defaultTeamName, rosters, pmsMap, teamStatsList = [], metaByMatch, levelFilter, genderFilter,
}) {
  const agg = aggregateTeamMatches(filtered, selectedTeam, {
    gsMap,
    defaultTeamName,
    rosters,
    pmsMap,
  });
  const { ts, gp, adv, advOpp, oppPpg, views } = agg;

  const wins = views.filter(v => (v.myScore ?? 0) > (v.oppScore ?? 0)).length;
  const losses = views.filter(v => (v.myScore ?? 0) < (v.oppScore ?? 0)).length;

  const teamLevelSet = new Set();
  const teamGenderSet = new Set();
  for (const m of filtered) {
    const lv = metaByMatch[m.id]?.level || m.level;
    const gd = metaByMatch[m.id]?.gender;
    if (lv) teamLevelSet.add(lv);
    if (gd) teamGenderSet.add(gd);
  }
  const subtitleLevel = levelFilter || ([...teamLevelSet].join(' / ') || 'All Levels');
  const subtitleGender = genderFilter || ([...teamGenderSet].join(' / ') || 'All Genders');

  const drbPct = adv.drbPct === 'N/A' && agg.drbPct === 'N/A' ? 'N/A' : `${agg.drbPct}%`;
  const spg = gp > 0 ? (ts.stl / gp).toFixed(1) : 'N/A';
  const bpg = gp > 0 ? (ts.blk / gp).toFixed(1) : 'N/A';
  const pfPg = gp > 0 ? (ts.pf / gp).toFixed(1) : 'N/A';

  const netRtgNum = Number(adv.netRtg);
  const netRtgLabel = Number.isFinite(netRtgNum) ? `${netRtgNum > 0 ? '+' : ''}${netRtgNum.toFixed(1)}` : adv.netRtg;
  const netPositive = Number.isFinite(netRtgNum) ? netRtgNum >= 0 : true;

  const safeGp = Math.max(1, gp);
  const totalPts = ts.pts || 0;
  const pctStr = (made, att) => (att > 0 ? `${((made / att) * 100).toFixed(1)}%` : 'N/A');
  const shootingRows = [
    {
      label: '2-Point Field Goals',
      madeAtt: `${ts.pm2} / ${ts.pa2}`,
      pct: pctStr(ts.pm2, ts.pa2),
      total: ts.pm2 * 2,
      perGame: `${((ts.pm2 * 2) / safeGp).toFixed(1)} PPG`,
      share: totalPts ? `${(((ts.pm2 * 2) / totalPts) * 100).toFixed(1)}%` : '0.0%',
    },
    {
      label: '3-Point Field Goals',
      madeAtt: `${ts.pm3} / ${ts.pa3}`,
      pct: pctStr(ts.pm3, ts.pa3),
      total: ts.pm3 * 3,
      perGame: `${((ts.pm3 * 3) / safeGp).toFixed(1)} PPG`,
      share: totalPts ? `${(((ts.pm3 * 3) / totalPts) * 100).toFixed(1)}%` : '0.0%',
    },
    {
      label: 'Free Throws',
      madeAtt: `${ts.ftm} / ${ts.fta}`,
      pct: pctStr(ts.ftm, ts.fta),
      total: ts.ftm,
      perGame: `${(ts.ftm / safeGp).toFixed(1)} PPG`,
      share: totalPts ? `${((ts.ftm / totalPts) * 100).toFixed(1)}%` : '0.0%',
    },
  ];

  const clampBar = v => (Number.isFinite(Number(v)) ? Math.max(10, Math.min(96, Number(v))) : 0);
  const fourFactorCards = [
    {
      label: 'eFG%',
      title: 'Effective Field Goal %',
      teamVal: adv.efgPct !== 'N/A' ? `${adv.efgPct}%` : 'N/A',
      oppVal: advOpp.efgPct !== 'N/A' ? `${advOpp.efgPct}%` : 'N/A',
      pct: clampBar(adv.efgPct),
      better: Number(adv.efgPct) >= Number(advOpp.efgPct),
    },
    {
      label: 'TOV%',
      title: 'Turnover Rate (Lower is Better)',
      teamVal: adv.tovPct !== 'N/A' ? `${adv.tovPct}%` : 'N/A',
      oppVal: advOpp.tovPct !== 'N/A' ? `${advOpp.tovPct}%` : 'N/A',
      pct: clampBar(100 - Number(adv.tovPct || 0)),
      better: Number(adv.tovPct) <= Number(advOpp.tovPct),
    },
    {
      label: 'ORB%',
      title: 'Offensive Rebound %',
      teamVal: adv.orbPct !== 'N/A' ? `${adv.orbPct}%` : 'N/A',
      oppVal: advOpp.orbPct !== 'N/A' ? `${advOpp.orbPct}%` : 'N/A',
      pct: clampBar(adv.orbPct),
      better: Number(adv.orbPct) >= Number(advOpp.orbPct),
    },
    {
      label: 'FTR',
      title: 'Free Throw Rate (FTA / FGA)',
      teamVal: adv.ftRate !== 'N/A' && Number.isFinite(Number(adv.ftRate)) ? `${Number(adv.ftRate).toFixed(1)}%` : 'N/A',
      oppVal: advOpp.ftRate !== 'N/A' && Number.isFinite(Number(advOpp.ftRate)) ? `${Number(advOpp.ftRate).toFixed(1)}%` : 'N/A',
      pct: clampBar(Number(adv.ftRate || 0) * 1.6),
      better: Number(adv.ftRate) >= Number(advOpp.ftRate),
    },
  ];

  const scoringBreakdown = buildScoringBreakdown(views, teamStatsList, selectedTeam);

  return {
    ts, gp, adv, advOpp, oppPpg, views,
    wins, losses, subtitleLevel, subtitleGender,
    drbPct, spg, bpg, pfPg, netRtgLabel, netPositive,
    safeGp, totalPts, pctStr, shootingRows, fourFactorCards,
    scoringBreakdown,
  };
}
