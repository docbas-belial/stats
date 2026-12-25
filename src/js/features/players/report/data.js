import { txGetAll, getSetting } from '../../../shared/db/index.js';
import { loadMatchMetaMap, dedupeMatchesBySourceId } from '../../../shared/utils/match-utils.js';

let _cachedMatchShots = null;
let _cachedMatchShotsAt = 0;
const MATCH_SHOTS_CACHE_TTL_MS = 60_000;

let _prBaseCache = { rev: -1, data: null };
export const _prRosterAggCache = { key: '', rows: null };
export const _prScopedShotsCache = { key: '', rows: null };
export const _prReportCache = new Map();

export async function _loadMatchShotsCached() {
  const now = Date.now();
  if (_cachedMatchShots && now - _cachedMatchShotsAt < MATCH_SHOTS_CACHE_TTL_MS) {
    return _cachedMatchShots;
  }
  if (typeof window !== 'undefined' && typeof window.ensureMatchShotsLoaded === 'function') {
    await window.ensureMatchShotsLoaded();
  }
  const rows = await txGetAll('match_shots').catch(() => []);
  _cachedMatchShots = rows;
  _cachedMatchShotsAt = now;
  return rows;
}

export async function _getPlayerReportBaseData() {
  const rev = (typeof window !== 'undefined' && typeof window.getDbRevision === 'function')
    ? window.getDbRevision()
    : -1;
  if (rev >= 0 && _prBaseCache.rev === rev && _prBaseCache.data) {
    return _prBaseCache.data;
  }

  const [players, matches, rosters, pmsList] = await Promise.all([
    txGetAll('players'),
    txGetAll('matches'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
  ]);
  const done = matches.filter(m => m.status === 'completed' || m.status === 'archived');
  if (!done.length) {
    const empty = { empty: true, players, rosters, pmsMap: {}, gsMap: {}, metaByMatch: {}, reportMatches: [], filterRows: [] };
    if (rev >= 0) _prBaseCache = { rev, data: empty };
    return empty;
  }

  const { gsMap, metaByMatch } = await loadMatchMetaMap(done, getSetting);
  const reportMatches = dedupeMatchesBySourceId(done, gsMap);
  const filterRows = reportMatches.flatMap(m => {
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

  const data = { empty: false, players, rosters, pmsMap, gsMap, metaByMatch, reportMatches, filterRows };
  if (rev >= 0) _prBaseCache = { rev, data };
  return data;
}
