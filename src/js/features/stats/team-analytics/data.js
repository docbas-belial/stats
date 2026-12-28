import { loadMatchMetaMap, aggregateTeamMatches, dedupeMatchesBySourceId } from '../../../../shared/utils/match-utils.js';

let _taBaseCache = { rev: -1, data: null };

export async function getTeamAnalyticsBaseData() {
  const rev = (typeof window !== 'undefined' && typeof window.getDbRevision === 'function')
    ? window.getDbRevision()
    : -1;
  if (rev >= 0 && _taBaseCache.rev === rev && _taBaseCache.data) {
    return _taBaseCache.data;
  }

  const [matches, players, rosters, pmsList, defaultTeamName] = await Promise.all([
    txGetAll('matches'),
    txGetAll('players'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
    getSetting('team_name', 'My Team'),
  ]);
  const rawCompleted = matches.filter(m => m.status === 'completed' || m.status === 'archived');
  if (!rawCompleted.length) {
    const empty = { empty: true, players, rosters, pmsList, defaultTeamName, gsMap: {}, metaByMatch: {}, completed: [], filterRows: [] };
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

  const data = { empty: false, players, rosters, pmsList, defaultTeamName, gsMap, metaByMatch, completed, filterRows };
  if (rev >= 0) _taBaseCache = { rev, data };
  return data;
}

export function buildTeamAnalyticsMetrics(filtered, selectedTeam, {
  gsMap, defaultTeamName, rosters, pmsMap, metaByMatch, levelFilter, genderFilter,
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

  return {
    ts, gp, adv, advOpp, oppPpg, views,
    wins, losses, subtitleLevel, subtitleGender,
    drbPct, spg, bpg, pfPg, netRtgLabel, netPositive,
    safeGp, totalPts, pctStr, shootingRows, fourFactorCards,
  };
}
