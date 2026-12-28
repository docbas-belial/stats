import { getSupabaseClient } from '../../../../shared/db/index.js';

// ============================================================
// COMPETITIONS — Cascade deletion helper
// ============================================================

function _collectCompIds(comp) {
  const ids = new Set();
  if (!comp) return ids;
  for (const val of [comp.id, comp.compId, comp.gs_comp_id, comp.competition_id]) {
    if (val != null && String(val).trim() !== '') ids.add(String(val));
  }
  return ids;
}

function _collectScheduleMatchIds(comp) {
  const ids = new Set();
  if (!comp || !Array.isArray(comp.matches)) return ids;
  for (const m of comp.matches) {
    for (const val of [m?.gsMatchId, m?.matchId, m?.id, m?.fgMatchId]) {
      if (val != null && String(val).trim() !== '') ids.add(String(val));
    }
  }
  return ids;
}

/**
 * Finds all match records belonging to a saved competition.
 * Matches by competition_id, schedule index mappings (Genius Sports & Fotogrit),
 * and legacy competition name fallback (only when a match has no conflicting competition_id).
 */
export function findCompetitionMatches(
  comp,
  { matches = [], gsMatchIndex = {}, fgMatchIndex = {}, gsMap = {} } = {},
) {
  if (!comp) return [];
  const compIds = _collectCompIds(comp);
  const scheduleIds = _collectScheduleMatchIds(comp);
  const indexedMatchIds = new Set();

  for (const idx of [gsMatchIndex, fgMatchIndex]) {
    if (!idx || typeof idx !== 'object') continue;
    for (const [extId, matchId] of Object.entries(idx)) {
      if (scheduleIds.has(String(extId)) && matchId != null && String(matchId).trim() !== '') {
        indexedMatchIds.add(String(matchId));
      }
    }
  }

  const compName = String(comp.name || '').trim().toLowerCase();
  const matched = [];

  for (const m of matches || []) {
    if (!m?.id) continue;
    const mid = String(m.id);
    const gs = gsMap?.[mid] || null;

    const matchCompId = m.competition_id ?? m.gs_comp_id ?? gs?.competition_id ?? gs?.gs_comp_id ?? null;
    const hasMatchCompId = matchCompId != null && String(matchCompId).trim() !== '';

    if (hasMatchCompId && compIds.has(String(matchCompId))) {
      matched.push(m);
      continue;
    }
    if (indexedMatchIds.has(mid)) {
      matched.push(m);
      continue;
    }
    if (!hasMatchCompId && compName) {
      const mName = String(gs?.competition || m.competition || '').trim().toLowerCase();
      if (mName && mName === compName) {
        matched.push(m);
      }
    }
  }

  return matched;
}

function _pruneIndexByMatchIds(indexObj, matchIdSet) {
  if (!indexObj || typeof indexObj !== 'object') return { next: {}, changed: false, removedExtIds: [] };
  const next = {};
  const removedExtIds = [];
  let changed = false;
  for (const [extId, mid] of Object.entries(indexObj)) {
    if (mid != null && matchIdSet.has(String(mid))) {
      removedExtIds.push(String(extId));
      changed = true;
    } else {
      next[extId] = mid;
    }
  }
  return { next, changed, removedExtIds };
}

/**
 * Computes how many synced matches belong to a competition.
 */
export async function countCompetitionMatches(compId, deps = {}) {
  const txGetAllFn = deps.txGetAll || globalThis.txGetAll;
  const getSettingFn = deps.getSetting || globalThis.getSetting;
  const [comps, matches, gsMatchIndex, fgMatchIndex] = await Promise.all([
    getSettingFn('gs_competitions', []),
    txGetAllFn('matches'),
    getSettingFn('gs_match_index', {}),
    getSettingFn('fg_match_index', {}),
  ]);
  const comp = (Array.isArray(comps) ? comps : []).find(c => c.id === compId);
  if (!comp) return { comp: null, matchCount: 0, matches: [] };
  const gsMap = {};
  await Promise.all((matches || []).map(async (m) => {
    if (!m?.id) return;
    gsMap[String(m.id)] = await getSettingFn(`gs_match_${m.id}`, null);
  }));
  const matched = findCompetitionMatches(comp, { matches, gsMatchIndex, fgMatchIndex, gsMap });
  return { comp, matchCount: matched.length, matches: matched };
}

/**
 * Deletes a competition from gs_competitions along with all of its matches,
 * child stats/rosters/period scores/events, shots, and match metadata settings.
 * Player master profiles in `players` are preserved.
 */
export async function deleteCompetitionCascade(compId, deps = {}) {
  const txGetAllFn = deps.txGetAll || globalThis.txGetAll;
  const txMultiDeleteFn = deps.txMultiDelete || globalThis.txMultiDelete;
  const getSettingFn = deps.getSetting || globalThis.getSetting;
  const setSettingFn = deps.setSetting || globalThis.setSetting;
  const auditFn = deps.audit || globalThis.audit;

  const [compsRaw, matches, gsMatchIndexRaw, fgMatchIndexRaw] = await Promise.all([
    getSettingFn('gs_competitions', []),
    txGetAllFn('matches'),
    getSettingFn('gs_match_index', {}),
    getSettingFn('fg_match_index', {}),
  ]);

  const comps = Array.isArray(compsRaw) ? compsRaw : [];
  const comp = comps.find(c => c.id === compId);
  if (!comp) return { deleted: false, reason: 'not_found' };

  const gsMap = {};
  await Promise.all((matches || []).map(async (m) => {
    if (!m?.id) return;
    gsMap[String(m.id)] = await getSettingFn(`gs_match_${m.id}`, null);
  }));

  const targetMatches = findCompetitionMatches(comp, {
    matches,
    gsMatchIndex: gsMatchIndexRaw,
    fgMatchIndex: fgMatchIndexRaw,
    gsMap,
  });
  const matchIds = targetMatches.map(m => m.id);
  const matchIdSet = new Set(matchIds.map(String));

  const compIds = _collectCompIds(comp);
  const gsMatchIds = _collectScheduleMatchIds(comp);
  for (const m of targetMatches) {
    const gs = gsMap[String(m.id)];
    for (const extId of [m.gs_match_id, m.gsMatchId, gs?.gs_match_id, gs?.gsMatchId, gs?.matchId]) {
      if (extId != null && String(extId).trim() !== '') gsMatchIds.add(String(extId));
    }
  }

  const gsPruned = _pruneIndexByMatchIds(gsMatchIndexRaw, matchIdSet);
  const fgPruned = _pruneIndexByMatchIds(fgMatchIndexRaw, matchIdSet);
  for (const extId of [...gsPruned.removedExtIds, ...fgPruned.removedExtIds]) {
    gsMatchIds.add(extId);
  }

  // Delete match-scoped child rows.
  const childStores = [
    'match_rosters',
    'player_match_stats',
    'team_match_stats',
    'period_scores',
    'game_events',
  ];
  const deletedCounts = {};
  for (const store of childStores) {
    const ids = [];
    for (const mid of matchIds) {
      const rows = await txGetAllFn(store, 'match_id', mid);
      for (const r of rows || []) {
        if (r?.id != null) ids.push(r.id);
      }
    }
    const uniqueIds = [...new Set(ids)];
    deletedCounts[store] = uniqueIds.length;
    if (uniqueIds.length) {
      await txMultiDeleteFn(store, uniqueIds);
    }
  }

  // Delete match_shots by competition_id and gs_match_id.
  const shotIds = new Set();
  for (const cid of compIds) {
    const rows = await txGetAllFn('match_shots', 'competition_id', cid);
    for (const r of rows || []) {
      if (r?.id != null) shotIds.add(r.id);
    }
  }
  for (const extId of gsMatchIds) {
    const rows = await txGetAllFn('match_shots', 'gs_match_id', extId);
    for (const r of rows || []) {
      if (r?.id != null) shotIds.add(r.id);
    }
  }
  const uniqueShotIds = [...shotIds];
  if (uniqueShotIds.length) {
    await txMultiDeleteFn('match_shots', uniqueShotIds);
  }

  // Delete lazy-loaded match_shots directly in Supabase so unloaded rows
  // for this competition are not left behind on the server.
  const getSbFn = deps.getSupabaseClient || getSupabaseClient;
  const sb = typeof getSbFn === 'function' ? getSbFn() : null;
  if (sb && typeof sb.from === 'function') {
    const compIdList = [...compIds];
    const gsMatchIdList = [...gsMatchIds];
    const runRemoteDelete = async (column, values) => {
      for (let i = 0; i < values.length; i += 200) {
        const chunk = values.slice(i, i + 200);
        const { error } = await sb.from('match_shots').delete().in(column, chunk);
        if (error) throw error;
      }
    };
    try {
      if (compIdList.length) await runRemoteDelete('competition_id', compIdList);
      if (gsMatchIdList.length) await runRemoteDelete('gs_match_id', gsMatchIdList);
    } catch (err) {
      console.warn('[BSM] Failed to delete remote match_shots:', err?.message || err);
    }
  }

  // Delete matches themselves.
  if (matchIds.length) {
    await txMultiDeleteFn('matches', matchIds);
  }

  // Delete per-match settings metadata.
  const settingKeys = matchIds
    .filter(mid => gsMap[String(mid)] != null)
    .map(mid => `gs_match_${mid}`);
  if (settingKeys.length) {
    await txMultiDeleteFn('settings', settingKeys);
  }

  // Update match index maps if any deleted match was indexed.
  if (gsPruned.changed) await setSettingFn('gs_match_index', gsPruned.next);
  if (fgPruned.changed) await setSettingFn('fg_match_index', fgPruned.next);

  // Remove competition entry from gs_competitions.
  const remainingComps = comps.filter(c => c.id !== compId);
  await setSettingFn('gs_competitions', remainingComps);

  if (typeof auditFn === 'function') {
    await auditFn('competition', compId, 'delete', {
      name: comp.name || comp.compId || compId,
      deletedMatches: matchIds.length,
      deletedShots: uniqueShotIds.length,
      ...deletedCounts,
    });
  }

  return {
    deleted: true,
    comp,
    deletedMatches: matchIds.length,
    deletedShots: uniqueShotIds.length,
    deletedRosters: deletedCounts.match_rosters,
    deletedPlayerStats: deletedCounts.player_match_stats,
    deletedTeamStats: deletedCounts.team_match_stats,
    deletedPeriodScores: deletedCounts.period_scores,
    deletedEvents: deletedCounts.game_events,
    remainingComps,
  };
}
