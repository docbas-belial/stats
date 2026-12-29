export const STORE_NAMES = [
  'players', 'seasons', 'competitions', 'matches', 'match_rosters',
  'game_events', 'period_scores', 'player_match_stats', 'team_match_stats',
  'match_shots',
  'backup_history', 'audit_log', 'settings',
];
export const STORES = Object.fromEntries(STORE_NAMES.map(s => [s, true]));
export const KEY_OF = { settings: 'key' }; // All other stores use 'id'.
export const keyOf = s => KEY_OF[s] || 'id';

export function uuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}

export const now = () => new Date().toISOString();
export const _clone = o => JSON.parse(JSON.stringify(o));

export const SUPABASE_COLUMNS = {
  players: ['id', 'name', 'number', 'position', 'height', 'dob', 'dominant_hand', 'gender', 'level', 'status', 'notes', 'created_at', 'updated_at'],
  seasons: ['id', 'name', 'start_year', 'end_year', 'is_current', 'created_at', 'updated_at'],
  matches: ['id', 'date', 'home_team', 'opponent', 'competition', 'season_id', 'venue', 'category', 'quarter_duration', 'status', 'home_score', 'away_score', 'opp_stats', 'notes', 'current_period', 'created_at', 'updated_at'],
  match_rosters: ['id', 'match_id', 'player_id', 'number', 'jersey_number', 'created_at', 'updated_at'],
  player_match_stats: ['id', 'match_id', 'player_id', 'minutes', 'pts', 'pm2', 'pa2', 'pm3', 'pa3', 'ftm', 'fta', 'orb', 'drb', 'trb', 'ast', 'stl', 'blk', 'tov', 'pf', 'created_at', 'updated_at'],
  team_match_stats: ['id', 'match_id', 'team_id', 'team_name', 'pts', 'fgm', 'fga', 'pm2', 'pa2', 'pm3', 'pa3', 'ftm', 'fta', 'orb', 'drb', 'trb', 'ast', 'stl', 'blk', 'tov', 'pf', 'pts_paint', 'pts_from_tov', 'pts_fastbreak', 'pts_second_chance', 'pts_bench', 'created_at', 'updated_at'],
  period_scores: ['id', 'match_id', 'period', 'home_score', 'away_score', 'created_at', 'updated_at'],
  match_shots: ['id', 'gs_match_id', 'competition_id', 'team_name', 'team_code', 'player_number', 'player_name', 'quarter', 'made', 'shot_type', 'norm_x', 'norm_y', 'synced_at'],
  settings: ['key', 'value', 'updated_at'],
};

export function sanitizeSupabaseRow(store, row) {
  const columns = SUPABASE_COLUMNS[store];
  if (!columns || !row || typeof row !== 'object') return row;
  const clean = {};
  for (const column of columns) {
    if (Object.prototype.hasOwnProperty.call(row, column)) clean[column] = row[column];
  }
  return clean;
}

export function sanitizeOutbox(outbox) {
  return (Array.isArray(outbox) ? outbox : []).map(item => {
    if (item?.op !== 'upsert') return item;
    return { ...item, rows: (item.rows || []).map(row => sanitizeSupabaseRow(item.store, row)) };
  });
}

export function collectOutboxBatch(outbox, keyOfFn = keyOf) {
  const first = outbox[0];
  if (!first) return null;
  if (first.op === 'clear') {
    return { op: 'clear', store: first.store, batch: [first], payload: null };
  }
  const k = keyOfFn(first.store);
  const batch = [];
  if (first.op === 'upsert') {
    const map = new Map();
    for (const o of outbox) {
      if (o.store !== first.store) continue;
      if (o.op !== 'upsert') break;
      for (const r of o.rows || []) map.set(r[k], r);
      batch.push(o);
      if (map.size >= 500) break;
    }
    return { op: 'upsert', store: first.store, batch, payload: [...map.values()] };
  }
  if (first.op === 'delete') {
    const idSet = new Set();
    for (const o of outbox) {
      if (o.store !== first.store) continue;
      if (o.op !== 'delete') break;
      const ids = Array.isArray(o.ids) ? o.ids : (o.id !== undefined ? [o.id] : []);
      for (const id of ids) idSet.add(id);
      batch.push(o);
      if (idSet.size >= 500) break;
    }
    return { op: 'delete', store: first.store, batch, payload: [...idSet] };
  }
  return { op: first.op, store: first.store, batch: [first], payload: null };
}

export function _applyToMem(mem, o) {
  const k = keyOf(o.store);
  if (o.op === 'upsert') {
    for (const r of o.rows) mem[o.store][r[k]] = r;
  } else if (o.op === 'delete') {
    const ids = Array.isArray(o.ids) ? o.ids : (o.id !== undefined ? [o.id] : []);
    for (const id of ids) delete mem[o.store][id];
  } else if (o.op === 'clear') {
    mem[o.store] = {};
  }
}

export function _sig(m) {
  return Object.entries(m || {})
    .map(([id, r]) => id + '|' + (r.updated_at || r.created_at || ''))
    .sort().join(',');
}

export const PULL_CONCURRENCY = 2;
export const PULL_COOLDOWN_MS = 5 * 60 * 1000;
export const LAST_PULL_ISO_KEY = 'bsm_last_pull_iso_v1';
export const LOG_STORE_LIMITS = { backup_history: 20 };
export const SKIP_PULL_STORES = new Set(['audit_log', 'game_events']);
export const HEAVY_BG_PULL_STORES = new Set(['match_shots', 'player_match_stats', 'match_rosters']);
export const LAZY_PULL_STORES = new Set(['match_shots']);
export const DELTA_SYNC_STORES = new Set([
  'players',
  'matches',
  'match_rosters',
  'period_scores',
  'player_match_stats',
  'team_match_stats',
  'settings',
]);

export const BG_PULL_BASE_DELAY_MS = 15000;
export const BG_PULL_MAX_DELAY_MS = 5 * 60 * 1000;

export async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(Math.max(1, limit), items.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      results[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

export function nextBackoffDelay(currentMs, maxMs = BG_PULL_MAX_DELAY_MS) {
  return Math.min(currentMs * 2, maxMs);
}
