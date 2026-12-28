import {
  loadMatchMetaMap,
  aggregatePlayerStats,
  dedupeMatchesBySourceId,
  computePlayerDerived,
  createEmptyBox,
  mergeBoxInto,
} from '../../../../shared/utils/match-utils.js';

let _paBaseCache = { rev: -1, data: null };

export async function getPlayerAnalyticsBaseData() {
  const rev = (typeof window !== 'undefined' && typeof window.getDbRevision === 'function')
    ? window.getDbRevision()
    : -1;
  if (rev >= 0 && _paBaseCache.rev === rev && _paBaseCache.data) {
    return _paBaseCache.data;
  }

  const [players, matches, rosters, pmsList] = await Promise.all([
    txGetAll('players'),
    txGetAll('matches'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
  ]);
  const rawDone = matches.filter(m => m.status === 'completed' || m.status === 'archived');
  if (!rawDone.length) {
    const empty = { empty: true, players, rosters, pmsMap: {}, gsMap: {}, metaByMatch: {}, done: [], filterRows: [] };
    if (rev >= 0) _paBaseCache = { rev, data: empty };
    return empty;
  }

  const { gsMap, metaByMatch } = await loadMatchMetaMap(rawDone, getSetting);
  const done = dedupeMatchesBySourceId(rawDone, gsMap, metaByMatch);
  const filterRows = done.flatMap(m => {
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
  const pmsMap = Object.fromEntries(pmsList.map(s => [`${s.match_id}_${s.player_id}`, s]));

  const data = { empty: false, players, rosters, pmsMap, gsMap, metaByMatch, done, filterRows };
  if (rev >= 0) _paBaseCache = { rev, data };
  return data;
}

export function buildPlayerAnalyticsRows({
  filteredMatches, gsMap, players, rosters, pmsMap, team, sortKey, sortDir, statMode,
}) {
  const aggList = aggregatePlayerStats(filteredMatches, {
    gsMap,
    players,
    rosters,
    pmsMap,
    teamFilter: team,
  });

  const rows = aggList.map(s => {
    const profile = players.find(pl => s.id != null && String(pl.id) === String(s.id))
      || players.find(pl => s.name && String(pl.name || '').trim().toLowerCase() === String(s.name).trim().toLowerCase())
      || {};
    return {
      p: {
        id: profile.id || s.id || null,
        name: s.name || profile.name || 'Unknown',
        number: s.number ?? profile.number ?? null,
        position: profile.position || profile.pos || '',
      },
      s,
    };
  });

  const getSortVal = ({ p, s }) => {
    const gp = s.gp || 0;
    const isTotal = statMode === 'total';
    const div = isTotal ? 1 : Math.max(1, gp);
    switch (sortKey) {
      case 'number': return (p.number == null || p.number === '') ? 999 : Number(p.number);
      case 'name': return String(p.name || '').toLowerCase();
      case 'gp': return gp;
      case 'min': return s.minsGp > 0 ? (isTotal ? s.minsSum : (s.minsSum / s.minsGp)) : -1;
      case 'ppg': return gp > 0 ? (s.pts / div) : -1;
      case 'fgPct': return s.fga > 0 ? (s.fgm / s.fga) : -1;
      case 'p2Pct': return s.pa2 > 0 ? (s.pm2 / s.pa2) : -1;
      case 'p3Pct': return s.pa3 > 0 ? (s.pm3 / s.pa3) : -1;
      case 'ftPct': return s.fta > 0 ? (s.ftm / s.fta) : -1;
      case 'trb': return gp > 0 ? (s.trb / div) : -1;
      case 'rpg': return gp > 0 ? (s.trb / div) : -1;
      case 'apg': return gp > 0 ? (s.ast / div) : -1;
      case 'spg': return gp > 0 ? (s.stl / div) : -1;
      case 'bpg': return gp > 0 ? (s.blk / div) : -1;
      case 'tov': return gp > 0 ? (s.tov / div) : -1;
      case 'astTov': return s.tov > 0 ? (s.ast / s.tov) : -1;
      case 'efgPct': return s.efgPctVal != null ? s.efgPctVal : -1;
      case 'tsPct': return s.tsPctVal != null ? s.tsPctVal : -1;
      case 'ppp': return s.pppVal != null ? s.pppVal : -1;
      case 'eff': return gp > 0 ? (s.eff / div) : -999;
      default: return (p.number == null || p.number === '') ? 999 : Number(p.number);
    }
  };

  rows.sort((a, b) => {
    const va = getSortVal(a);
    const vb = getSortVal(b);
    if (typeof va === 'string' && typeof vb === 'string') {
      return sortDir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
    }
    const diff = (Number(va) || 0) - (Number(vb) || 0);
    if (diff !== 0) return sortDir === 'asc' ? diff : -diff;
    const na = (a.p.number == null || a.p.number === '') ? Infinity : Number(a.p.number);
    const nb = (b.p.number == null || b.p.number === '') ? Infinity : Number(b.p.number);
    return na - nb || String(a.p.name).localeCompare(String(b.p.name));
  });

  const activeRows = rows.filter(r => (r.s.gp || 0) > 0);
  const topScorer = [...activeRows].sort((a, b) => (b.s.pts / b.s.gp) - (a.s.pts / a.s.gp))[0] || null;
  const topEff = [...activeRows].sort((a, b) => (b.s.eff / b.s.gp) - (a.s.eff / a.s.gp))[0] || null;
  const qualifiedShooters = activeRows.filter(r => r.s.fga >= 3 && r.s.tsPctVal != null);
  const topTs = [...(qualifiedShooters.length ? qualifiedShooters : activeRows.filter(r => r.s.tsPctVal != null))]
    .sort((a, b) => (b.s.tsPctVal ?? -1) - (a.s.tsPctVal ?? -1))[0] || null;
  const topReb = [...activeRows].sort((a, b) => (b.s.trb / b.s.gp) - (a.s.trb / a.s.gp))[0] || null;
  const topAst = [...activeRows].sort((a, b) => (b.s.ast / b.s.gp) - (a.s.ast / a.s.gp))[0] || null;

  const tot = createEmptyBox();
  for (const { s } of rows) {
    mergeBoxInto(tot, s);
  }
  if (tot.minsGp > 0) {
    tot.minsGp = filteredMatches.length;
  }
  computePlayerDerived(tot);

  return {
    rows,
    activeRows,
    topScorer,
    topEff,
    topTs,
    topReb,
    topAst,
    tot,
  };
}
