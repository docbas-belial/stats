import { _clone, keyOf, now, uuid } from './schema.js';
import { _mem, bumpDbRevision, scheduleSave } from './cache.js';
import { _enqueue } from './sync.js';

export async function txGet(storeName, id) {
  return _mem[storeName]?.[id] ?? null;
}

export async function txPut(storeName, obj) {
  _mem[storeName][obj[keyOf(storeName)]] = obj;
  bumpDbRevision();
  _enqueue({ op: 'upsert', store: storeName, rows: [_clone(obj)] });
  scheduleSave();
  return obj;
}

export async function txDelete(storeName, id) {
  delete _mem[storeName][id];
  bumpDbRevision();
  _enqueue({ op: 'delete', store: storeName, id });
  scheduleSave();
}

export async function txMultiDelete(storeName, ids) {
  if (!ids || !ids.length) return;
  for (const id of ids) delete _mem[storeName][id];
  bumpDbRevision();
  for (let i = 0; i < ids.length; i += 500) {
    _enqueue({ op: 'delete', store: storeName, ids: ids.slice(i, i + 500) });
  }
  scheduleSave();
}

export async function txGetAll(storeName, indexField, value) {
  const all = Object.values(_mem[storeName] || {});
  if (indexField !== undefined && value !== undefined) {
    return all.filter(r => r[indexField] === value);
  }
  return all;
}

export async function txMultiPut(storeName, objs) {
  if (!objs || !objs.length) return;
  const k = keyOf(storeName);
  for (const obj of objs) _mem[storeName][obj[k]] = obj;
  bumpDbRevision();
  for (let i = 0; i < objs.length; i += 500) {
    _enqueue({ op: 'upsert', store: storeName, rows: objs.slice(i, i + 500).map(_clone) });
  }
  scheduleSave();
}

export async function txClear(storeName) {
  _mem[storeName] = {};
  bumpDbRevision();
  _enqueue({ op: 'clear', store: storeName });
  scheduleSave();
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
