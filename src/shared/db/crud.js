import { _clone, keyOf, now, uuid } from './schema.js';
import { _mem, bumpDbRevision, getDbRevision, scheduleSave } from './cache.js';
import { _enqueue } from './sync.js';

let _indexRevision = -1;
const _secondaryIndexCache = new Map();

function _getSecondaryIndex(storeName, indexField) {
  const rev = getDbRevision();
  if (_indexRevision !== rev) {
    _secondaryIndexCache.clear();
    _indexRevision = rev;
  }
  const cacheKey = `${storeName}\0${indexField}`;
  let indexMap = _secondaryIndexCache.get(cacheKey);
  if (!indexMap) {
    indexMap = new Map();
    const storeObj = _mem[storeName] || {};
    for (const id in storeObj) {
      const row = storeObj[id];
      const val = row[indexField];
      let bucket = indexMap.get(val);
      if (!bucket) {
        bucket = [];
        indexMap.set(val, bucket);
      }
      bucket.push(row);
    }
    _secondaryIndexCache.set(cacheKey, indexMap);
  }
  return indexMap;
}

export async function txGet(storeName, id) {
  return _mem[storeName]?.[id] ?? null;
}

export async function txPut(storeName, obj) {
  _mem[storeName][obj[keyOf(storeName)]] = obj;
  bumpDbRevision();
  _enqueue({ op: 'upsert', store: storeName, rows: [_clone(obj)] });
  scheduleSave(storeName);
  return obj;
}

export async function txDelete(storeName, id) {
  delete _mem[storeName][id];
  bumpDbRevision();
  _enqueue({ op: 'delete', store: storeName, id });
  scheduleSave(storeName);
}

export async function txMultiDelete(storeName, ids) {
  if (!ids || !ids.length) return;
  for (const id of ids) delete _mem[storeName][id];
  bumpDbRevision();
  for (let i = 0; i < ids.length; i += 500) {
    _enqueue({ op: 'delete', store: storeName, ids: ids.slice(i, i + 500) });
  }
  scheduleSave(storeName);
}

export async function txGetAll(storeName, indexField, value) {
  if (indexField !== undefined && value !== undefined) {
    const matched = _getSecondaryIndex(storeName, indexField).get(value);
    return matched ? matched.slice() : [];
  }
  return Object.values(_mem[storeName] || {});
}

export async function txMultiPut(storeName, objs) {
  if (!objs || !objs.length) return;
  const k = keyOf(storeName);
  for (const obj of objs) _mem[storeName][obj[k]] = obj;
  bumpDbRevision();
  for (let i = 0; i < objs.length; i += 500) {
    _enqueue({ op: 'upsert', store: storeName, rows: objs.slice(i, i + 500).map(_clone) });
  }
  scheduleSave(storeName);
}

export async function txClear(storeName) {
  _mem[storeName] = {};
  bumpDbRevision();
  _enqueue({ op: 'clear', store: storeName });
  scheduleSave(storeName);
}

// Idempotent per gs_match_id: re-syncing a match deletes existing rows then
// inserts fresh ones, so duplicate shot records are never created.
export async function saveMatchShots(gsMatchId, competitionId, shots) {
  const store = 'match_shots';
  const existing = await txGetAll(store, 'gs_match_id', String(gsMatchId));
  if (existing.length) {
    await txMultiDelete(store, existing.map(r => r.id));
  }
  if (!shots || !shots.length) return;
  const rows = shots.map((s, i) => ({
    id: s.id || `${String(gsMatchId)}|${i}`,
    gs_match_id: String(gsMatchId),
    competition_id: String(competitionId || ''),
    team_name: s.team_name ?? '',
    team_code: s.team_code ?? null,
    player_number: s.player_number ?? null,
    player_name: s.player_name ?? null,
    quarter: s.quarter ?? null,
    made: Boolean(s.made),
    shot_type: s.shot_type ?? '2PT',
    norm_x: s.norm_x ?? null,
    norm_y: s.norm_y ?? null,
    synced_at: s.synced_at ?? now(),
  }));
  await txMultiPut(store, rows);
  return rows;
}

// Idempotent per match_id: merges incoming team scoring breakdown fields into
// deterministic `${matchId}|${team_id}` rows and removes superseded duplicates.
export async function saveTeamMatchStats(matchId, statsRows) {
  if (!matchId || !Array.isArray(statsRows) || !statsRows.length) return [];
  const store = 'team_match_stats';
  const mid = String(matchId);
  const existing = await txGetAll(store, 'match_id', mid);
  const timestamp = now();
  const staleIds = [];
  const rows = statsRows.map(s => {
    const teamId = String(s.team_id || 'home');
    const targetId = s.id || `${mid}|${teamId}`;
    const nameKey = String(s.team_name || '').trim().toLowerCase();
    const prev = existing.find(r => r.id === targetId)
      || existing.find(r => String(r.team_id || '') === teamId)
      || (nameKey ? existing.find(r => String(r.team_name || '').trim().toLowerCase() === nameKey) : null);
    if (prev && prev.id !== targetId) staleIds.push(prev.id);
    return {
      ...(prev || {}),
      ...s,
      id: targetId,
      match_id: mid,
      team_id: teamId,
      team_name: s.team_name ?? prev?.team_name ?? '',
      created_at: prev?.created_at ?? s.created_at ?? timestamp,
      updated_at: timestamp,
    };
  });
  if (staleIds.length) {
    await txMultiDelete(store, [...new Set(staleIds)]);
  }
  await txMultiPut(store, rows);
  return rows;
}

export async function getSetting(key, def = null) {
  const r = await txGet('settings', key);
  if (r) return r.value;
  return def;
}

export async function setSetting(key, value) {
  await txPut('settings', { key, value, updated_at: now() });
}

export async function audit(entity_type, entity_id, action, data = {}) {
  await txPut('audit_log', { id: uuid(), entity_type, entity_id, action, data, created_at: now() });
}
