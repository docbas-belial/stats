import { formatGenderLabel } from '../../../shared/config/constants.js';
import {
  aggregatePlayerStats,
  aggregateTeamMatches,
  computePlayerDerived,
  filterMatchesByScope,
  pmsRowsByMatch,
  resolvePmsTeam,
  rowsForMatch,
} from '../../../shared/utils/match-utils.js';
import { buildVrcShotChart } from './shot-court.js';
import { buildScoringBreakdown } from '../../stats/team-analytics/data.js';

export const vrcSections = ['Team Overview', 'Team Analytics', 'Player Analytics', 'Box Score', 'Shooting Chart', 'Team Trends'];
export const vrcYear = (match, meta = {}) => String(meta.year || match.year || (match.date || '').slice(0, 4) || '');

export function filterOptions(matches, field, vrcData) {
  const values = new Set();
  for (const match of matches) {
    const meta = vrcData.metaByMatch[match.id] || {};
    if (field === 'team') {
      if (match.home_team) values.add(match.home_team);
      if (match.opponent) values.add(match.opponent);
    } else {
      const value = field === 'competition' ? (meta.competition || match.competition) : field === 'year' ? vrcYear(match, meta) : meta[field];
      if (value) values.add(String(value));
    }
  }
  return [...values].sort((a, b) => a.localeCompare(b));
}

export function scopedVrcMatches(vrcData, vrcFilters) {
  const { year, competition, level, ageGroup, gender, team } = vrcFilters;
  let list = filterMatchesByScope(vrcData.completed, vrcData.metaByMatch, { year, competition, level, ageGroup, gender });
  if (team) list = list.filter(match => match.home_team === team || match.opponent === team);
  const unique = new Map();
  for (const match of list) {
    const gs = vrcData.gsByMatch[match.id] || {};
    const gsId = gs.gsMatchId || gs.matchId || gs.gs_match_id || match.gs_match_id || vrcData.gsIdByMatchId[match.id];
    const away = team && match.opponent === team;
    const opponent = away ? match.home_team : match.opponent;
    const ownScore = away ? match.away_score : match.home_score;
    const oppScore = away ? match.home_score : match.away_score;
    const signature = `${match.date || ''}|${opponent || ''}|${ownScore ?? ''}-${oppScore ?? ''}`;
    const key = gsId ? `gs:${gsId}` : `sig:${signature}`;
    if (!unique.has(key)) unique.set(key, match);
  }
  return [...unique.values()].sort((a, b) => new Date(a.date || 0) - new Date(b.date || 0));
}

export async function buildVrcReport({
  vrcData,
  vrcFilters,
  vrcSection,
  vrcBoxMode,
  vrcCourtMode,
}) {
  const d = vrcData;
  const matches = scopedVrcMatches(d, vrcFilters);
  const team = vrcFilters.team || d.defaultTeamName;
  const pmsMap = Object.fromEntries(d.pmsList.map(row => [`${row.match_id}_${row.player_id}`, row]));
  const pmsByMatch = pmsRowsByMatch(pmsMap);

  const teamRowsForView = (view, gs) => {
    const box = view.mySide === 'away' ? gs.awayBox : gs.homeBox;
    if (box?.length) return box;
    return rowsForMatch(pmsByMatch, view.m, gs).filter(row => {
      const roster = d.rosters.find(item => item.player_id === row.player_id && [view.m.id, gs.gsMatchId, gs.matchId].includes(item.match_id));
      return resolvePmsTeam(view.m, row, roster, d.defaultTeamName) === team;
    });
  };

  const agg = aggregateTeamMatches(matches, team, { gsMap: d.gsByMatch, defaultTeamName: d.defaultTeamName, rosters: d.rosters, pmsMap });
  const games = agg.views.map((view, index) => ({ view, game: `G${index + 1}` }));

  const matchRows = games.map(({ view, game }) => {
    const gs = d.gsByMatch[view.m.id] || {};
    const rows = teamRowsForView(view, gs);
    const fgm = rows.reduce((sum, row) => sum + (Number(row.fgm) || Number(row.pm2) || 0) + (Number(row.pm3) || 0), 0);
    const fga = rows.reduce((sum, row) => sum + (Number(row.fga) || Number(row.pa2) || 0) + (Number(row.pa3) || 0), 0);
    const ftm = rows.reduce((sum, row) => sum + (Number(row.ftm) || 0), 0);
    const fta = rows.reduce((sum, row) => sum + (Number(row.fta) || 0), 0);
    const sum = key => rows.reduce((total, row) => total + (Number(row[key]) || 0), 0);
    const eff = rows.length ? sum('pts') + sum('orb') + sum('drb') + sum('ast') + sum('stl') + sum('blk') - Math.max(0, fga - fgm) - Math.max(0, fta - ftm) - sum('tov') : null;
    return { game, date: view.m.date?.split('T')[0] || '—', opp: view.oppLabel, pts: view.myScore ?? '—', oppPts: view.oppScore ?? '—', fgPct: fga ? (fgm / fga) * 100 : null, ftPct: fta ? (ftm / fta) * 100 : null, teamEff: eff, rows };
  });

  const enrichedPlayers = aggregatePlayerStats(matches, { gsMap: d.gsByMatch, players: d.players, rosters: d.rosters, pmsMap, teamFilter: team, defaultTeamName: d.defaultTeamName }).map(p => {
    const profile = d.players.find(player => p.id != null && String(player.id) === String(p.id))
      || d.players.find(player => p.name && player.name.trim().toLowerCase() === String(p.name).trim().toLowerCase())
      || d.players.find(player => p.number != null && String(player.number) === String(p.number))
      || {};
    const getPct = (made, att) => (att ? `${((made / att) * 100).toFixed(1)}%` : '—');
    return {
      ...p,
      name: p.name || profile.name || `Player${p.number != null ? ` #${p.number}` : ''}`,
      no: p.number !== '' && p.number != null ? p.number : (profile.number ?? ''),
      pos: profile.position || profile.pos || '',
      min: p.minsSum || 0,
      reb: p.trb,
      fgPct: getPct(p.fgm, p.fga),
      threePct: getPct(p.pm3, p.pa3),
      ftPct: getPct(p.ftm, p.fta),
      effPerGame: p.effPg,
      ptsPerGame: p.ppg,
      rebPerGame: p.rpg,
      astPerGame: p.apg,
    };
  });

  const bestBy = key => [...enrichedPlayers].sort((a, b) => b[key] - a[key])[0];
  const performers = [
    [bestBy('effPerGame'), 'Highest EFF / G', 'effPerGame', 'EFF/G'],
    [bestBy('ptsPerGame'), 'Top Scorer (PTS / G)', 'ptsPerGame', 'PTS/G'],
    [bestBy('rebPerGame'), 'Top Rebounder (REB / G)', 'rebPerGame', 'REB/G'],
  ]
    .filter(([p]) => p)
    .map(([player, role, key, suffix]) => {
      const gp = Math.max(1, player.gp);
      let statSub = `${(player.pts / gp).toFixed(1)} PTS • ${(player.reb / gp).toFixed(1)} REB • ${(player.ast / gp).toFixed(1)} AST`;
      if (key === 'ptsPerGame') {
        statSub = `${player.fgPct} FG • ${player.threePct} 3P • ${player.ftPct} FT`;
      } else if (key === 'rebPerGame') {
        statSub = `${((player.orb || 0) / gp).toFixed(1)} ORB • ${((player.drb || 0) / gp).toFixed(1)} DRB • ${(player.blk / gp).toFixed(1)} BLK`;
      }
      return {
        role,
        player: player.name,
        pos: `#${player.no || '—'}${player.pos ? ` • ${player.pos}` : ''}`,
        statMain: `${player[key].toFixed(1)} ${suffix}`,
        statSub,
      };
    });

  const makeRow = (category, made, att, totalPts, perGame, share) => ({
    category,
    madeAtt: `${made} / ${att}`,
    pct: att ? `${((made / att) * 100).toFixed(1)}%` : '—',
    totalPts: String(totalPts),
    perGame: `${perGame} PPG`,
    share,
  });

  const totalPts = agg.ts.pts || 0;
  const gp = Math.max(1, agg.gp);
  const shooting = [
    makeRow('2-Point Field Goals', agg.ts.pm2, agg.ts.pa2, agg.ts.pm2 * 2, ((agg.ts.pm2 * 2) / gp).toFixed(1), totalPts ? `${(((agg.ts.pm2 * 2) / totalPts) * 100).toFixed(1)}%` : '0%'),
    makeRow('3-Point Field Goals', agg.ts.pm3, agg.ts.pa3, agg.ts.pm3 * 3, ((agg.ts.pm3 * 3) / gp).toFixed(1), totalPts ? `${(((agg.ts.pm3 * 3) / totalPts) * 100).toFixed(1)}%` : '0%'),
    makeRow('Free Throws', agg.ts.ftm, agg.ts.fta, agg.ts.ftm, (agg.ts.ftm / gp).toFixed(1), totalPts ? `${((agg.ts.ftm / totalPts) * 100).toFixed(1)}%` : '0%'),
  ];

  const percent = value => (Number.isFinite(Number(value)) ? `${Number(value).toFixed(1)}%` : '—');
  const clampPct = val => (Number.isFinite(Number(val)) ? Math.max(12, Math.min(96, Number(val))) : 50);
  const factors = [
    ['eFG%', agg.adv.efgPct, agg.advOpp.efgPct, clampPct(agg.adv.efgPct), 'Effective Field Goal %'],
    ['TOV%', agg.adv.tovPct, agg.advOpp.tovPct, clampPct(100 - Number(agg.adv.tovPct || 0)), 'Turnover Rate (Lower is Better)'],
    ['ORB%', agg.adv.orbPct, agg.advOpp.orbPct, clampPct(agg.adv.orbPct), 'Offensive Rebound %'],
    ['FTR', agg.adv.ftRate, agg.advOpp.ftRate, clampPct(Number(agg.adv.ftRate || 0) * 1.6), 'Free Throw Rate (FTA / FGA)'],
  ].map(([label, value, opp, progress, sub]) => ({ label, val: percent(value), opp: percent(opp), pct: progress, sub }));

  const efficiency = [
    ['Offensive Rating', agg.adv.offRtg, 'ORtg', 'Pts per 100 possessions', 'text-emerald-400', 'text-emerald-700'],
    ['Defensive Rating', agg.adv.defRtg, 'DRtg', 'Opp pts per 100 poss', 'text-blue-400', 'text-blue-700'],
    ['Effective FG%', agg.adv.efgPct, 'eFG%', '3PT-adjusted shooting %', 'text-white', 'text-slate-900'],
    ['True Shooting', agg.adv.tsPct, 'TS%', 'Overall scoring efficiency', 'text-amber-400', 'text-amber-700'],
  ].map(([label, value, unit, sub, accent, pdfAccent]) => ({
    label,
    value: Number.isFinite(Number(value)) ? Number(value).toFixed(1) : '—',
    unit,
    sub,
    accent,
    pdfAccent,
  }));

  const scoredGames = matchRows.filter(row => Number.isFinite(Number(row.pts)) && Number.isFinite(Number(row.oppPts)));
  const margins = scoredGames.map(row => Number(row.pts) - Number(row.oppPts));
  const seasonPoints = scoredGames.map(row => Number(row.pts));
  const validEff = matchRows.map(row => row.teamEff).filter(value => value != null);
  const seasonHigh = seasonPoints.length ? Math.max(...seasonPoints) : null;
  const seasonLow = seasonPoints.length ? Math.min(...seasonPoints) : null;

  const highlights = [
    {
      label: 'Avg Point Margin',
      value: margins.length ? `${margins.reduce((a, b) => a + b, 0) / margins.length > 0 ? '+' : ''}${(margins.reduce((a, b) => a + b, 0) / margins.length).toFixed(1)}` : '—',
      sub: `${agg.ppg} vs ${agg.oppPpg} PPG`,
      accent: 'text-emerald-400',
      pdfAccent: 'text-emerald-700',
    },
    {
      label: 'Season High PTS',
      value: seasonHigh ?? '—',
      sub: seasonHigh == null ? 'No score data' : `G${scoredGames.findIndex(row => Number(row.pts) === seasonHigh) + 1} vs ${scoredGames.find(row => Number(row.pts) === seasonHigh)?.opp}`,
      accent: 'text-white',
      pdfAccent: 'text-slate-900',
    },
    {
      label: 'Season Low PTS',
      value: seasonLow ?? '—',
      sub: seasonLow == null ? 'No score data' : `G${scoredGames.findIndex(row => Number(row.pts) === seasonLow) + 1} vs ${scoredGames.find(row => Number(row.pts) === seasonLow)?.opp}`,
      accent: 'text-rose-400',
      pdfAccent: 'text-rose-700',
    },
    {
      label: 'Peak Team EFF',
      value: validEff.length ? Math.max(...validEff) : '—',
      sub: validEff.length ? `${(validEff.reduce((a, b) => a + b, 0) / validEff.length).toFixed(1)} Avg Team EFF` : 'No box score data',
      accent: 'text-amber-400',
      pdfAccent: 'text-amber-700',
    },
  ];

  const wins = scoredGames.filter(row => Number(row.pts) > Number(row.oppPts)).length;
  const losses = scoredGames.filter(row => Number(row.pts) < Number(row.oppPts)).length;
  const matchTrend = scoredGames.map(row => ({
    game: row.game,
    date: row.date,
    opp: row.opp,
    shortOpp: row.opp.length > 10 ? row.opp.split(/\s+/).slice(0, 2).join(' ') : row.opp,
    pts: Number(row.pts),
    oppPts: Number(row.oppPts),
    res: Number(row.pts) > Number(row.oppPts) ? 'W' : Number(row.pts) < Number(row.oppPts) ? 'L' : 'T',
    fgPct: row.fgPct,
    ftPct: row.ftPct,
    eff: row.teamEff,
  }));

  const netRtgNum = Number(agg.adv.netRtg);
  const netRtgFormatted = Number.isFinite(netRtgNum)
    ? `${netRtgNum > 0 ? '+' : ''}${netRtgNum.toFixed(1)}`
    : (agg.adv.netRtg ?? '—');

  const kpis = [
    { label: 'Record', value: `${wins}-${losses}`, sub: `${scoredGames.length ? ((wins / scoredGames.length) * 100).toFixed(1) : '0.0'}% Win (${scoredGames.length} GP)`, accent: 'text-emerald-400', pdfAccent: 'text-emerald-700' },
    { label: 'Points Per Game', value: agg.ppg, sub: `${scoredGames.reduce((sum, row) => sum + (Number(row.pts) || 0), 0)} Total Points`, accent: 'text-white', pdfAccent: 'text-slate-900' },
    { label: 'Opponent PPG', value: agg.oppPpg, sub: `${scoredGames.reduce((sum, row) => sum + (Number(row.oppPts) || 0), 0)} Points Allowed`, accent: 'text-blue-400', pdfAccent: 'text-blue-700' },
    { label: 'Net Rating', value: netRtgFormatted, sub: `${agg.adv.offRtg ?? '—'} ORtg / ${agg.adv.defRtg ?? '—'} DRtg`, accent: 'text-amber-400', pdfAccent: 'text-amber-700' },
  ];

  const last5 = scoredGames.slice(-5).reverse().map(row => ({
    res: Number(row.pts) > Number(row.oppPts) ? 'W' : Number(row.pts) < Number(row.oppPts) ? 'L' : 'T',
    date: Number.isNaN(Date.parse(row.date)) ? '—' : new Date(row.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
    opp: row.opp,
    score: `${row.pts} - ${row.oppPts}`,
  }));

  const scoringBreakdown = buildScoringBreakdown(agg.views, d.teamStatsList || [], team);

  const report = {
    team,
    competition: vrcFilters.competition || 'All Competitions',
    level: vrcFilters.level === 'Club' && vrcFilters.ageGroup ? `Club (${vrcFilters.ageGroup})` : (vrcFilters.level || 'All Levels'),
    gender: formatGenderLabel(vrcFilters.gender) || 'All Genders',
    year: vrcFilters.year || new Date().getFullYear(),
    type: 'overview',
    games: matchRows,
    performers,
    kpis,
    last5,
    fourFactors: factors,
    efficiencyCards: efficiency,
    shootingBreakdown: shooting,
    scoringBreakdown,
    netRtg: agg.adv.netRtg,
    offRtg: agg.adv.offRtg,
    defRtg: agg.adv.defRtg,
    factors,
    efficiency,
    shooting,
    highlights,
    matchTrend,
    mode: vrcBoxMode,
    gp: agg.gp,
    rows: enrichedPlayers.map(p => ({ ...p, fg: `${p.fgm}/${p.fga}`, three: `${p.pm3}/${p.pa3}`, ft: `${p.ftm}/${p.fta}`, eff: p.eff })),
  };

  if (vrcSection === 'Team Analytics') report.type = 'analytics';
  if (vrcSection === 'Team Trends') report.type = 'trends';
  if (vrcSection === 'Player Analytics') {
    const pctFmt = (m, a) => (a ? `${((m / a) * 100).toFixed(1)}%` : '—');
    const fmtMinSec = (sum, count) => {
      if (!count || sum <= 0) return '—';
      const totalSec = Math.round((sum / count) * 60);
      return `${String(Math.floor(totalSec / 60)).padStart(2, '0')}:${String(totalSec % 60).padStart(2, '0')}`;
    };
    const activePlayers = enrichedPlayers.filter(p => (p.gp || 0) > 0);
    const topPts = [...activePlayers].sort((a, b) => (b.pts / b.gp) - (a.pts / a.gp))[0];
    const topEff = [...activePlayers].sort((a, b) => (b.eff / b.gp) - (a.eff / a.gp))[0];
    const qualShooters = activePlayers.filter(p => p.fga >= 3 && p.tsPctVal != null);
    const topTs = [...(qualShooters.length ? qualShooters : activePlayers.filter(p => p.tsPctVal != null))]
      .sort((a, b) => (b.tsPctVal ?? -1) - (a.tsPctVal ?? -1))[0];
    const topReb = [...activePlayers].sort((a, b) => (b.trb / b.gp) - (a.trb / a.gp))[0];

    report.type = 'playeranalytics';
    report.paLeaders = activePlayers.length ? [
      { label: 'Scoring Leader', value: topPts ? `${(topPts.pts / topPts.gp).toFixed(1)} PPG` : '—', sub: topPts ? `${topPts.name} · ${topPts.pts} PTS` : '—', accent: 'text-blue-400', pdfAccent: 'text-blue-700' },
      { label: 'Efficiency Leader', value: topEff ? `${(topEff.eff / topEff.gp).toFixed(1)} EFF` : '—', sub: topEff ? `${topEff.name} · ${topEff.gp} GP` : '—', accent: 'text-emerald-400', pdfAccent: 'text-emerald-700' },
      { label: 'True Shooting Leader', value: topTs?.tsPctVal != null ? `${topTs.tsPctVal.toFixed(1)}% TS` : '—', sub: topTs ? `${topTs.name}${topTs.efgPctVal != null ? ` · eFG ${topTs.efgPctVal.toFixed(1)}%` : ''}` : '—', accent: 'text-blue-300', pdfAccent: 'text-blue-700' },
      { label: 'Rebound Leader', value: topReb ? `${(topReb.trb / topReb.gp).toFixed(1)} RPG` : '—', sub: topReb ? `${topReb.name} · ${topReb.trb} REB` : '—', accent: 'text-amber-400', pdfAccent: 'text-amber-700' },
    ] : [];

    report.paRows = enrichedPlayers.map(p => {
      const pGp = Math.max(1, p.gp || 1);
      return {
        no: p.no !== '' && p.no != null ? p.no : '—',
        name: p.name,
        gp: p.gp || 0,
        minAvg: fmtMinSec(p.minsSum || 0, p.minsGp || 0),
        ppg: ((p.pts || 0) / pGp).toFixed(1),
        fgPct: pctFmt(p.fgm, p.fga),
        p2Pct: pctFmt(p.pm2, p.pa2),
        p3Pct: pctFmt(p.pm3, p.pa3),
        ftPct: pctFmt(p.ftm, p.fta),
        rpg: ((p.trb || 0) / pGp).toFixed(1),
        apg: ((p.ast || 0) / pGp).toFixed(1),
        spg: ((p.stl || 0) / pGp).toFixed(1),
        bpg: ((p.blk || 0) / pGp).toFixed(1),
        tov: ((p.tov || 0) / pGp).toFixed(1),
        efgPct: p.efgPctVal != null ? `${p.efgPctVal.toFixed(1)}%` : '—',
        tsPct: p.tsPctVal != null ? `${p.tsPctVal.toFixed(1)}%` : '—',
        ppp: p.pppVal != null ? p.pppVal.toFixed(2) : '—',
        effPg: ((p.eff || 0) / pGp).toFixed(1),
      };
    });

    const totMinSum = enrichedPlayers.reduce((s, p) => s + (Number(p.minsSum) || 0), 0);
    const totMinGp = enrichedPlayers.some(p => (p.minsGp || 0) > 0) ? gp : 0;
    const totEff = enrichedPlayers.reduce((s, p) => s + (p.eff || 0), 0);
    const totDerived = computePlayerDerived({ ...agg.ts, gp });
    const totEfg = totDerived.efgPctVal != null ? `${totDerived.efgPctVal.toFixed(1)}%` : '—';
    const totTs = totDerived.tsPctVal != null ? `${totDerived.tsPctVal.toFixed(1)}%` : '—';
    const totPoss = agg.ts.fga + 0.44 * agg.ts.fta + agg.ts.tov;
    report.paTotal = {
      gp: agg.gp,
      minAvg: fmtMinSec(totMinSum, totMinGp),
      ppg: (agg.ts.pts / gp).toFixed(1),
      fgPct: pctFmt(agg.ts.fgm, agg.ts.fga),
      p2Pct: pctFmt(agg.ts.pm2, agg.ts.pa2),
      p3Pct: pctFmt(agg.ts.pm3, agg.ts.pa3),
      ftPct: pctFmt(agg.ts.ftm, agg.ts.fta),
      rpg: (agg.ts.trb / gp).toFixed(1),
      apg: (agg.ts.ast / gp).toFixed(1),
      spg: (agg.ts.stl / gp).toFixed(1),
      bpg: (agg.ts.blk / gp).toFixed(1),
      tov: (agg.ts.tov / gp).toFixed(1),
      efgPct: totEfg,
      tsPct: totTs,
      ppp: totPoss > 0 ? (agg.ts.pts / totPoss).toFixed(2) : '—',
      effPg: (totEff / gp).toFixed(1),
    };
  }
  if (vrcSection === 'Box Score') {
    const pctFmt = (m, a) => (a ? `${((m / a) * 100).toFixed(1)}%` : '0.0%');
    const fmtMinSec = mins => {
      const totalSec = Math.round((Number(mins) || 0) * 60);
      const m = Math.floor(totalSec / 60);
      const s = totalSec % 60;
      return `${m}:${String(s).padStart(2, '0')}`;
    };
    const totMin = enrichedPlayers.reduce((s, p) => s + (Number(p.min) || 0), 0);
    const totOrb = agg.ts.orb ?? enrichedPlayers.reduce((s, p) => s + (p.orb || 0), 0);
    const totDrb = agg.ts.drb ?? enrichedPlayers.reduce((s, p) => s + (p.drb || 0), 0);
    const totPf = agg.ts.pf ?? enrichedPlayers.reduce((s, p) => s + (p.pf || 0), 0);
    const totEff = enrichedPlayers.reduce((s, p) => s + (p.eff || 0), 0) || (agg.ts.pts + agg.ts.trb + agg.ts.ast + agg.ts.stl + agg.ts.blk - agg.ts.tov);
    report.type = 'boxscore';
    report.boxScorePlayers = enrichedPlayers.map(p => ({
      no: p.no,
      name: p.name,
      gp: p.gp,
      min: p.min,
      pts: p.pts,
      fgm: p.fgm,
      fga: p.fga,
      fgPct: p.fga ? (p.fgm / p.fga) * 100 : 0,
      p2m: p.pm2,
      p2a: p.pa2,
      twoPct: p.pa2 ? (p.pm2 / p.pa2) * 100 : 0,
      tpm: p.pm3,
      tpa: p.pa3,
      threePct: p.pa3 ? (p.pm3 / p.pa3) * 100 : 0,
      ftm: p.ftm,
      fta: p.fta,
      ftPct: p.fta ? (p.ftm / p.fta) * 100 : 0,
      orb: p.orb || 0,
      drb: p.drb || 0,
      ast: p.ast,
      stl: p.stl,
      blk: p.blk,
      tov: p.tov,
      pf: p.pf || 0,
      eff: p.eff,
    }));
    report.total = {
      min: fmtMinSec(totMin),
      pts: agg.ts.pts,
      fg: `${agg.ts.fgm}/${agg.ts.fga}`,
      fgPct: pctFmt(agg.ts.fgm, agg.ts.fga),
      two: `${agg.ts.pm2}/${agg.ts.pa2}`,
      twoPct: pctFmt(agg.ts.pm2, agg.ts.pa2),
      three: `${agg.ts.pm3}/${agg.ts.pa3}`,
      threePct: pctFmt(agg.ts.pm3, agg.ts.pa3),
      ft: `${agg.ts.ftm}/${agg.ts.fta}`,
      ftPct: pctFmt(agg.ts.ftm, agg.ts.fta),
      orb: totOrb,
      drb: totDrb,
      reb: agg.ts.trb,
      ast: agg.ts.ast,
      stl: agg.ts.stl,
      blk: agg.ts.blk,
      tov: agg.ts.tov,
      pf: totPf,
      eff: totEff,
    };
    report.average = {
      min: fmtMinSec(totMin / gp),
      pts: (agg.ts.pts / gp).toFixed(1),
      fg: `${(agg.ts.fgm / gp).toFixed(1)}/${(agg.ts.fga / gp).toFixed(1)}`,
      fgPct: pctFmt(agg.ts.fgm, agg.ts.fga),
      two: `${(agg.ts.pm2 / gp).toFixed(1)}/${(agg.ts.pa2 / gp).toFixed(1)}`,
      twoPct: pctFmt(agg.ts.pm2, agg.ts.pa2),
      three: `${(agg.ts.pm3 / gp).toFixed(1)}/${(agg.ts.pa3 / gp).toFixed(1)}`,
      threePct: pctFmt(agg.ts.pm3, agg.ts.pa3),
      ft: `${(agg.ts.ftm / gp).toFixed(1)}/${(agg.ts.fta / gp).toFixed(1)}`,
      ftPct: pctFmt(agg.ts.ftm, agg.ts.fta),
      orb: (totOrb / gp).toFixed(1),
      drb: (totDrb / gp).toFixed(1),
      reb: (agg.ts.trb / gp).toFixed(1),
      ast: (agg.ts.ast / gp).toFixed(1),
      stl: (agg.ts.stl / gp).toFixed(1),
      blk: (agg.ts.blk / gp).toFixed(1),
      tov: (agg.ts.tov / gp).toFixed(1),
      pf: (totPf / gp).toFixed(1),
      eff: (totEff / gp).toFixed(1),
    };
  }
  if (vrcSection === 'Shooting Chart') Object.assign(report, await buildVrcShotChart(games, team, d, vrcCourtMode));
  return report;
}
