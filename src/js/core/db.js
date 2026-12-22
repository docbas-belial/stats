// ============================================================
// DATABASE ENGINE — LocalStorage Cache + Supabase Sync
// ============================================================

// ============================================================
// SUPABASE STORAGE ENGINE  (v2 — local cache + background sync)
//
// All reads/writes are in-memory → instant UI, no waiting for network.
// Every change goes into a queue (outbox) and is sent to Supabase in
// the background (batched). Outbox is stored in localStorage, so it's safe
// even if the tab is closed or online — it will send when back online.
// If Supabase is unavailable, the app runs fully from localStorage.
// ============================================================

import { LS_KEY, SUPABASE_URL, SUPABASE_KEY } from '../config/constants.js';

const STORE_NAMES = [
  'players', 'seasons', 'competitions', 'matches', 'match_rosters',
  'game_events', 'period_scores', 'player_match_stats', 'team_match_stats',
  'match_shots',
  'backup_history', 'audit_log', 'settings',
];
const STORES = Object.fromEntries(STORE_NAMES.map(s => [s, true]));
const KEY_OF = { settings: 'key' };  // All other stores use 'id'.
const keyOf = s => KEY_OF[s] || 'id';

function uuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}
const now = () => new Date().toISOString();
const _clone = o => JSON.parse(JSON.stringify(o));

// --- Inisialisasi Supabase client ---
let _sb = null;
let _useSupabase = false;
// Full settings pulls exclude gs_match_*, share_token_*, and share_player_*; match metadata and
// box scores are fetched separately without play-by-play payloads.

async function _initSupabase() {
  if (_sb) return;
  try {
    if (!SUPABASE_URL.includes('YOUR_PROJECT') && !SUPABASE_KEY.includes('YOUR_ANON')) {
      const { createClient } = await import('@supabase/supabase-js');
      _sb = createClient(SUPABASE_URL, SUPABASE_KEY);
      _useSupabase = true;
      console.log('[BSM] Supabase connected');
    } else {
      console.warn('[BSM] Supabase credentials not set — using localStorage only');
    }
  } catch (e) {
    console.warn('[BSM] Supabase init failed, using localStorage only:', e.message);
  }
}

// --- Cache lokal (IndexedDB tanpa batas 5MB + fallback localStorage) ---
const IDB_NAME = 'bsm_cache_db';
const IDB_STORE = 'kv';
const OUTBOX_KEY = 'bsm_outbox_v1';
const SYNC_FLAG = 'bsm_sb_synced_v1';
const _mem = {};
for (const s of STORE_NAMES) _mem[s] = {};
const _matchFilterMetaCache = new Map();
let _outbox = [];            // [{op:'upsert'|'delete'|'clear', store, rows?, id?}]
let _saveTimer = null;

const SUPABASE_COLUMNS = {
  players: ['id', 'name', 'number', 'position', 'height', 'dob', 'dominant_hand', 'gender', 'level', 'status', 'notes', 'created_at', 'updated_at'],
  seasons: ['id', 'name', 'start_year', 'end_year', 'is_current', 'created_at', 'updated_at'],
  matches: ['id', 'date', 'home_team', 'opponent', 'competition', 'season_id', 'venue', 'category', 'quarter_duration', 'status', 'home_score', 'away_score', 'opp_stats', 'notes', 'current_period', 'created_at', 'updated_at'],
  match_rosters: ['id', 'match_id', 'player_id', 'number', 'jersey_number', 'created_at', 'updated_at'],
  player_match_stats: ['id', 'match_id', 'player_id', 'minutes', 'pts', 'pm2', 'pa2', 'pm3', 'pa3', 'ftm', 'fta', 'orb', 'drb', 'trb', 'ast', 'stl', 'blk', 'tov', 'pf', 'created_at', 'updated_at'],
  team_match_stats: ['id', 'match_id', 'team_id', 'team_name', 'pts', 'fgm', 'fga', 'pm2', 'pa2', 'pm3', 'pa3', 'ftm', 'fta', 'orb', 'drb', 'trb', 'ast', 'stl', 'blk', 'tov', 'pf', 'created_at', 'updated_at'],
  period_scores: ['id', 'match_id', 'period', 'home_score', 'away_score', 'created_at', 'updated_at'],
  match_shots: ['id', 'gs_match_id', 'competition_id', 'team_name', 'team_code', 'player_number', 'player_name', 'quarter', 'made', 'shot_type', 'norm_x', 'norm_y', 'synced_at'],
  settings: ['key', 'value', 'updated_at'],
};

function sanitizeSupabaseRow(store, row) {
  const columns = SUPABASE_COLUMNS[store];
  if (!columns || !row || typeof row !== 'object') return row;
  const clean = {};
  for (const column of columns) {
    if (Object.prototype.hasOwnProperty.call(row, column)) clean[column] = row[column];
  }
  return clean;
}

function sanitizeOutbox(outbox) {
  return (Array.isArray(outbox) ? outbox : []).map(item => {
    if (item?.op !== 'upsert') return item;
    return { ...item, rows: (item.rows || []).map(row => sanitizeSupabaseRow(item.store, row)) };
  });
}

function _openCacheDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('No IndexedDB'));
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) {
        req.result.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function _idbGet(key) {
  try {
    const db = await _openCacheDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch { return null; }
}
async function _idbSet(key, val) {
  try {
    const db = await _openCacheDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(val, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) { console.warn('[BSM] IDB save failed:', e.message); }
}

function scheduleSave() {
  if (_saveTimer) clearTimeout(_saveTimer);
  _saveTimer = setTimeout(_persistNow, 300);
}
function _persistNow() {
  _idbSet(LS_KEY, _mem);
  _idbSet(OUTBOX_KEY, _outbox);
  try { localStorage.setItem(OUTBOX_KEY, JSON.stringify(_outbox)); } catch (e) { /* abaikan */ }
}
async function _loadFromStorage() {
  let ok = false;
  try {
    let parsed = await _idbGet(LS_KEY);
    if (!parsed) {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) parsed = JSON.parse(raw);
    }
    if (parsed) {
      for (const s of STORE_NAMES) if (parsed[s]) _mem[s] = parsed[s];
      ok = STORE_NAMES.some(s => Object.keys(_mem[s]).length > 0);
    }
  } catch (e) { /* abaikan */ }
  try {
    const obIdb = await _idbGet(OUTBOX_KEY);
    if (Array.isArray(obIdb)) {
      _outbox = sanitizeOutbox(obIdb);
    } else {
      const ob = localStorage.getItem(OUTBOX_KEY);
      if (ob) _outbox = sanitizeOutbox(JSON.parse(ob) || []);
    }
  } catch (e) { _outbox = []; }
  return ok;
}
// Pastikan data & antrean tersimpan saat tab ditutup / disembunyikan
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('beforeunload', () => _persistNow());
  window.addEventListener('pagehide', () => _persistNow());
}
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('visibilitychange', () => { if (document.hidden) _persistNow(); });
}
// --- Status sinkron (ditampilkan di status bar) ---
let _syncState = 'idle';     // idle | syncing | offline | error
let _syncMsg = '';
let _lastErrToast = '';

function _pendingCount() {
  return _outbox.reduce((a, o) => a + (o.rows ? o.rows.length : o.ids ? o.ids.length : 1), 0);
}
function _setSync(st, msg = '') {
  _syncState = st; _syncMsg = msg;
  _renderSyncStatus();
}
function _renderSyncStatus() {
  const dot = document.getElementById('dot-db');
  const txt = document.getElementById('status-db');
  if (!dot || !txt) return;
  const n = _pendingCount();
  txt.title = _syncMsg || '';
  if (!state.dbReady) { dot.className = 'status-dot err'; txt.textContent = 'DB Error'; }
  else if (!_useSupabase) { dot.className = 'status-dot warn'; txt.textContent = 'Local only'; }
  else if (_syncState === 'error') { dot.className = 'status-dot err'; txt.textContent = 'Sync error' + (n ? ` (${n}) 🔄` : ' 🔄'); }
  else if (_syncState === 'offline') { dot.className = 'status-dot warn'; txt.textContent = 'Offline' + (n ? ` · ${n} pending` : ''); }
  else if (_syncState === 'syncing' || n > 0) { dot.className = 'status-dot warn'; txt.textContent = `Syncing${n ? ` (${n})` : '…'}`; }
  else { dot.className = 'status-dot ok'; txt.textContent = 'Synced 🔄'; }
}

// --- Antrean kirim ke Supabase ---
let _flushing = false, _pulling = false, _flushTimer = null, _retryDelay = 5000;

function _enqueue(op) {
  if (!_useSupabase) return;
  if (op.op === 'clear') _outbox = _outbox.filter(o => o.store !== op.store);
  _outbox.push(op);
  _renderSyncStatus();
  _scheduleFlush(150);   // tunggu sebentar agar banyak tulis jadi 1 request
}
function _scheduleFlush(ms = 150) {
  clearTimeout(_flushTimer);
  _flushTimer = setTimeout(_flush, ms);
}

function collectOutboxBatch(outbox, keyOfFn = keyOf) {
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

async function _sendOp(op, store, payload) {
  const t = _sb.from(store);
  const k = keyOf(store);
  let res;
  if (op === 'upsert') {
    let rows = payload.map(row => sanitizeSupabaseRow(store, row));
    if (store === 'game_events') {
      rows = payload.map(r => {
        const clean = { ...r };
        if (clean.period == null && clean.quarter != null) clean.period = clean.quarter;
        if (!clean.source) clean.source = 'sync';
        delete clean.quarter;
        delete clean.game_clock;
        delete clean.points;
        return clean;
      });
    }
    res = await t.upsert(rows);
  } else if (op === 'delete') {
    if (!payload || !payload.length) return;
    res = payload.length === 1
      ? await t.delete().eq(k, payload[0])
      : await t.delete().in(k, payload);
  } else if (op === 'clear') {
    res = await t.delete().not(k, 'is', null);
  }
  if (res && res.error) {
    console.error('[BSM sync] Failed op:', {
      op,
      store,
      count: Array.isArray(payload) ? payload.length : 1,
      code: res.error.code,
      details: res.error.details,
      hint: res.error.hint,
      message: res.error.message,
    });
    throw new Error(`${store} (${op}): ${res.error.message}`);
  }
}

async function _flush() {
  if (!_useSupabase || !_sb || _flushing) return;
  if (_pulling) { _scheduleFlush(300); return; }
  if (!_outbox.length) { _setSync('idle'); return; }
  if (!navigator.onLine) { _setSync('offline'); return; }
  _flushing = true;
  _setSync('syncing');
  try {
    while (_outbox.length) {
      const next = collectOutboxBatch(_outbox);
      if (!next) break;
      await _sendOp(next.op, next.store, next.payload);
      const sent = new Set(next.batch);
      _outbox = _outbox.filter(o => !sent.has(o));
      scheduleSave();
      _renderSyncStatus();
    }
    _retryDelay = 5000;
    _lastErrToast = '';
    _setSync('idle');
  } catch (e) {
    const msg = (e && e.message) ? e.message : String(e);
    const isNet = !navigator.onLine;
    if (isNet) {
      _setSync('offline', msg);
    } else {
      _setSync('error', msg);
      if (_lastErrToast !== msg) {
        _lastErrToast = msg;
        toast('Supabase sync failed: ' + msg, 'error');
      }
    }
    console.error('[BSM sync]', msg);
    _retryDelay = Math.min(_retryDelay * 2, 60000);
    _scheduleFlush(_retryDelay);
  } finally {
    _flushing = false;
  }
}

// --- Tarik data dari Supabase (latar belakang / pertama kali) ---
let _pulledOnce = false;
let _lastPullAt = 0;

function _applyToMem(mem, o) {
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
function _sig(m) {
  return Object.entries(m || {})
    .map(([id, r]) => id + '|' + (r.updated_at || r.created_at || ''))
    .sort().join(',');
}
function _refreshUI() {
  if (!state.dbReady) return;
  if ((document.getElementById('modal-root')?.children.length || 0) > 0) return; // keep active modal intact
  if (state.currentPage === 'live' || state.currentPage === 'video-analysis' || state.currentPage === 'sync') return; // keep live / sync intact
  const contentEl = document.getElementById('content');
  if (contentEl && document.activeElement && contentEl.contains(document.activeElement)) return;
  renderPage(state.currentPage).catch(e => console.warn('[BSM] refresh failed', e));
  updateStatusBar();
}

const PULL_CONCURRENCY = 2;
const PULL_COOLDOWN_MS = 5 * 60 * 1000;
const LAST_PULL_ISO_KEY = 'bsm_last_pull_iso_v1';
const LOG_STORE_LIMITS = { backup_history: 20 };
const SKIP_PULL_STORES = new Set(['audit_log', 'game_events']);
const HEAVY_BG_PULL_STORES = new Set(['match_shots', 'player_match_stats', 'match_rosters']);
const LAZY_PULL_STORES = new Set(['match_shots']);
const DELTA_SYNC_STORES = new Set([
  'players',
  'matches',
  'match_rosters',
  'period_scores',
  'player_match_stats',
  'team_match_stats',
  'settings',
]);
let _matchShotsLoaded = false;
let _matchShotsPromise = null;

async function mapWithConcurrency(items, limit, fn) {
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

async function _fetchTable(s, sb = _sb, sinceIso = null) {
  const k = keyOf(s);
  const selectCols = SUPABASE_COLUMNS[s] ? SUPABASE_COLUMNS[s].join(',') : '*';
  const logLimit = LOG_STORE_LIMITS[s];
  if (logLimit) {
    const { data, error } = await sb
      .from(s)
      .select(selectCols)
      .order('created_at', { ascending: false })
      .limit(logLimit);
    if (error) throw new Error(`${s}: ${error.message}`);
    return [s, data || []];
  }
  const rows = [];
  let lastKey = null;
  const pageSize = s === 'settings' ? 100 : 1000;
  const useDelta = Boolean(sinceIso && DELTA_SYNC_STORES.has(s));
  while (true) {
    let query = sb
      .from(s)
      .select(selectCols)
      .order(k, { ascending: true })
      .limit(pageSize);
    if (lastKey !== null) {
      query = query.gt(k, lastKey);
    }
    if (useDelta) {
      query = query.gt('updated_at', sinceIso);
    }
    if (s === 'settings') {
      query = query
        .not('key', 'like', 'gs_match_%')
        .not('key', 'like', 'share_token_%')
        .not('key', 'like', 'share_player_%');
    }
    const { data, error } = await query;
    if (error) throw new Error(`${s}: ${error.message}`);
    const page = data || [];
    rows.push(...page);
    if (page.length < pageSize) break;
    const nextKey = page[page.length - 1]?.[k];
    if (nextKey == null || nextKey === lastKey) break;
    lastKey = nextKey;
  }
  return [s, rows];
}

async function _pullAll({ silent = false, includeHeavy = false } = {}) {
  if (!_useSupabase || !_sb || _pulling) return false;
  if (!includeHeavy && _pulledOnce && _lastPullAt && (Date.now() - _lastPullAt < PULL_COOLDOWN_MS)) {
    return true;
  }
  if (!navigator.onLine) { _setSync('offline'); return false; }
  _pulling = true;
  if (!silent) _setSync('syncing');
  let ok = false;
  let partialError = '';
  const pullStartedIso = new Date().toISOString();
  const hasLocalCache = STORE_NAMES.some(s => Object.keys(_mem[s]).length > 0);
  let lastPullIso = null;
  if (hasLocalCache) {
    try { lastPullIso = localStorage.getItem(LAST_PULL_ISO_KEY); } catch { /* ignore */ }
  }
  try {
    // Pull stores with bounded concurrency to avoid Supabase Free/Nano timeouts;
    // skip audit_log, game_events, lazy stores, and heavy stores after initial pull.
    const pullStores = STORE_NAMES.filter(s => {
      if (SKIP_PULL_STORES.has(s)) return false;
      if (!includeHeavy && LAZY_PULL_STORES.has(s)) return false;
      if (_pulledOnce && !includeHeavy && HEAVY_BG_PULL_STORES.has(s)) return false;
      return true;
    });
    const settled = await mapWithConcurrency(pullStores, PULL_CONCURRENCY, async (s) => {
      const sinceIso = (lastPullIso && DELTA_SYNC_STORES.has(s)) ? lastPullIso : null;
      try {
        const [, rows] = await _fetchTable(s, _sb, sinceIso);
        return { store: s, ok: true, rows, isDelta: Boolean(sinceIso) };
      } catch (err) {
        const msg = (err && err.message) ? err.message : String(err);
        console.error(`[BSM pull] ${s}:`, msg);
        return { store: s, ok: false, error: msg };
      }
    });

    const succeeded = settled.filter(r => r.ok);
    const failed = settled.filter(r => !r.ok);

    if (succeeded.length === 0 && failed.length > 0) {
      const msg = failed.map(f => f.error).join('; ');
      _setSync(/fetch|network|load failed/i.test(msg) ? 'offline' : 'error', msg);
      return false;
    }

    let firstSync = true;
    try { firstSync = !localStorage.getItem(SYNC_FLAG); } catch (e) { }
    const serverEmpty = failed.length === 0 && succeeded.every(r => r.rows.length === 0);
    const localHas = STORE_NAMES.some(s => Object.keys(_mem[s]).length > 0);
    let changed = false;

    if (firstSync && localHas && !serverEmpty) {
      try { localStorage.setItem('bsm_pre_sync', JSON.stringify(_mem)); } catch (e) { }
    }
    if (firstSync && serverEmpty) {
      // An empty cloud on first sync is authoritative; discard stale local writes.
      _outbox = [];
    }
    const fresh = {};
    for (const s of STORE_NAMES) fresh[s] = { ..._mem[s] };
    for (const { store: s, rows, isDelta } of succeeded) {
      const k = keyOf(s);
      if (!isDelta) fresh[s] = {};
      for (const r of rows) fresh[s][r[k]] = r;
    }
    // Pending local changes remain only when they are not stale data from an empty first sync.
    if (!(firstSync && serverEmpty)) {
      for (const o of _outbox) _applyToMem(fresh, o);
    }
    for (const s of STORE_NAMES) {
      if (_sig(fresh[s]) !== _sig(_mem[s])) changed = true;
      _mem[s] = fresh[s];
    }
    try { localStorage.setItem(SYNC_FLAG, '1'); } catch (e) { }
    _persistNow();
    _lastPullAt = Date.now();
    if (failed.length === 0) {
      _pulledOnce = true;
      ok = true;
      try { localStorage.setItem(LAST_PULL_ISO_KEY, pullStartedIso); } catch { /* ignore */ }
      if (includeHeavy) _matchShotsLoaded = true;
    } else {
      partialError = failed.map(f => f.error).join('; ');
    }
    if (changed) {
      _dbRevision++;
      setTimeout(async () => {
        if (typeof autoMergeObviousDuplicates === 'function') await autoMergeObviousDuplicates();
        _refreshUI();
      }, 0);
    }
  } catch (e) {
    const msg = (e && e.message) ? e.message : String(e);
    console.error('[BSM pull]', msg);
    _setSync(/fetch|network|load failed/i.test(msg) ? 'offline' : 'error', msg);
  } finally {
    _pulling = false;
  }
  if (ok) {
    _setSync('idle');
  } else if (partialError) {
    _setSync(/fetch|network|load failed/i.test(partialError) ? 'offline' : 'error', partialError);
  }
  if (_outbox.length) _scheduleFlush(0);
  return ok;
}

const BG_PULL_BASE_DELAY_MS = 15000;
const BG_PULL_MAX_DELAY_MS = 5 * 60 * 1000; // 5 menit
let _bgBusy = false;
let _bgPullDelay = BG_PULL_BASE_DELAY_MS;
let _bgTimer = null;

function nextBackoffDelay(currentMs, maxMs = BG_PULL_MAX_DELAY_MS) {
  return Math.min(currentMs * 2, maxMs);
}

async function _bgSync() {
  if (!_useSupabase || _bgBusy) return;
  if (_bgTimer) {
    clearTimeout(_bgTimer);
    _bgTimer = null;
  }
  _bgBusy = true;
  let pulledOk = _pulledOnce;
  try {
    await _flush();
    if (!_pulledOnce) {
      pulledOk = await _pullAll();
    }
  } finally {
    _bgBusy = false;
  }
  if (pulledOk || _pulledOnce) {
    _bgPullDelay = BG_PULL_BASE_DELAY_MS;
  } else {
    const delay = _bgPullDelay;
    _bgPullDelay = nextBackoffDelay(_bgPullDelay);
    _bgTimer = setTimeout(_bgSync, delay);
  }
}

async function forceSyncNow() {
  if (!_useSupabase || !_sb) {
    toast('Supabase not configured (local mode)', 'warning');
    return;
  }
  if (!navigator.onLine) {
    toast('Device is offline', 'error');
    return;
  }
  _retryDelay = 5000;
  _lastErrToast = '';
  toast('Syncing data with server…', 'info');
  await _flush();
  const ok = await _pullAll({ includeHeavy: true });
  const pending = _pendingCount();
  if (ok && pending === 0) {
    toast('✅ All data synced with server!', 'success');
    _refreshUI();
  } else if (pending > 0) {
    toast(`There are still ${pending} pending items to send: ${_syncMsg || 'check connection'}`, 'warning');
  }
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !state.dbReady || !_useSupabase || !navigator.onLine) return;
    if (_outbox.length && !_flushing && !_pulling) _scheduleFlush(0);
  });
}

// --- CRUD helpers — semua instan dari cache, tulis diteruskan ke antrean ---

let _dbRevision = 0;
function getDbRevision() {
  return _dbRevision;
}
if (typeof window !== 'undefined') window.getDbRevision = getDbRevision;

async function txGet(storeName, id) {
  return _mem[storeName]?.[id] ?? null;
}

async function txPut(storeName, obj) {
  _mem[storeName][obj[keyOf(storeName)]] = obj;
  _dbRevision++;
  _enqueue({ op: 'upsert', store: storeName, rows: [_clone(obj)] });
  scheduleSave();
  return obj;
}

async function txDelete(storeName, id) {
  delete _mem[storeName][id];
  _dbRevision++;
  _enqueue({ op: 'delete', store: storeName, id });
  scheduleSave();
}

async function txMultiDelete(storeName, ids) {
  if (!ids || !ids.length) return;
  for (const id of ids) delete _mem[storeName][id];
  _dbRevision++;
  for (let i = 0; i < ids.length; i += 500) {
    _enqueue({ op: 'delete', store: storeName, ids: ids.slice(i, i + 500) });
  }
  scheduleSave();
}

async function txGetAll(storeName, indexField, value) {
  const all = Object.values(_mem[storeName] || {});
  if (indexField !== undefined && value !== undefined) {
    return all.filter(r => r[indexField] === value);
  }
  return all;
}

async function txMultiPut(storeName, objs) {
  if (!objs || !objs.length) return;
  const k = keyOf(storeName);
  for (const obj of objs) _mem[storeName][obj[k]] = obj;
  _dbRevision++;
  for (let i = 0; i < objs.length; i += 500) {
    _enqueue({ op: 'upsert', store: storeName, rows: objs.slice(i, i + 500).map(_clone) });
  }
  scheduleSave();
}

async function txClear(storeName) {
  _mem[storeName] = {};
  _dbRevision++;
  _enqueue({ op: 'clear', store: storeName });
  scheduleSave();
}

// --- Match shots (FIBA LiveStats shot chart) ---
// Idempotent per gs_match_id: re-syncing a match deletes existing rows then
// inserts fresh ones, so duplicate shot records are never created.
async function saveMatchShots(gsMatchId, competitionId, shots) {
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

// --- Settings shortcuts ---
async function getSetting(key, def = null) {
  const r = await txGet('settings', key);
  if (r) return r.value;
  return def;
}
async function getMatchFilterMetadata(matchIds = []) {
  await _initSupabase();
  const ids = [...new Set((matchIds || []).map(id => String(id || '').trim()).filter(Boolean))];
  const missing = ids.filter(id => !_matchFilterMetaCache.has(id));
  if (missing.length && _useSupabase) {
    const chunks = [];
    for (let i = 0; i < missing.length; i += 100) chunks.push(missing.slice(i, i + 100));
    const results = await mapWithConcurrency(chunks, 2, async chunk => {
      try {
        const keys = chunk.map(id => `gs_match_${id}`);
        const { data, error } = await _sb
          .from('settings')
          .select('key,year:value->>year,level:value->>level,ageGroup:value->>ageGroup,gender:value->>gender,compId:value->>compId,gsMatchId:value->>gsMatchId,homeBox:value->homeBox,awayBox:value->awayBox')
          .in('key', keys);
        if (error) throw error;
        return { ok: true, rows: data || [] };
      } catch (error) {
        console.warn('[BSM] Match filter metadata chunk unavailable:', error.message);
        return { ok: false, rows: [] };
      }
    });
    for (const row of results.flatMap(result => result.rows)) {
      const id = String(row.key || '').replace(/^gs_match_/, '');
      if (!id) continue;
      _matchFilterMetaCache.set(id, {
        year: row.year || '',
        level: row.level || '',
        ageGroup: row.ageGroup || '',
        gender: row.gender || '',
        compId: row.compId || '',
        gsMatchId: row.gsMatchId || '',
        homeBox: Array.isArray(row.homeBox) ? row.homeBox : [],
        awayBox: Array.isArray(row.awayBox) ? row.awayBox : [],
      });
    }
    if (results.every(result => result.ok)) {
      for (const id of missing) {
        if (!_matchFilterMetaCache.has(id)) _matchFilterMetaCache.set(id, null);
      }
    }
  }
  return Object.fromEntries(ids.map(id => [id, _matchFilterMetaCache.get(id) || null]));
}
async function setSetting(key, value) {
  await txPut('settings', { key, value, updated_at: now() });
}

// --- Audit log ---
async function audit(entity_type, entity_id, action, data = {}) {
  await txPut('audit_log', { id: uuid(), entity_type, entity_id, action, data, created_at: now() });
}

async function ensureMatchShotsLoaded() {
  if (!_useSupabase || !_sb) return false;
  if (_matchShotsLoaded || Object.keys(_mem.match_shots || {}).length > 0) {
    _matchShotsLoaded = true;
    return true;
  }
  if (_matchShotsPromise) return _matchShotsPromise;
  _matchShotsPromise = (async () => {
    try {
      const [, rows] = await _fetchTable('match_shots', _sb, null);
      const k = keyOf('match_shots');
      const next = { ..._mem.match_shots };
      for (const r of rows) next[r[k]] = r;
      if (_sig(next) !== _sig(_mem.match_shots)) {
        _mem.match_shots = next;
        _dbRevision++;
        _persistNow();
      }
      _matchShotsLoaded = true;
      return true;
    } catch (err) {
      console.warn('[BSM lazy match_shots]', err?.message || err);
      return false;
    } finally {
      _matchShotsPromise = null;
    }
  })();
  return _matchShotsPromise;
}
if (typeof window !== 'undefined') window.ensureMatchShotsLoaded = ensureMatchShotsLoaded;

export const isSupabaseEnabled = () => _useSupabase;
export const getSupabaseClient = () => _sb;
export const getMem = () => _mem;

export {
  STORE_NAMES, STORES, KEY_OF, keyOf, uuid, now,
  _initSupabase, _loadFromStorage, _pullAll, _fetchTable, _bgSync, _scheduleFlush,
  _renderSyncStatus, forceSyncNow, scheduleSave,
  _idbGet as idbGet, _idbSet as idbSet,
  txGet, txPut, txDelete, txMultiDelete, txGetAll, txMultiPut, txClear, getDbRevision,
  collectOutboxBatch, mapWithConcurrency, nextBackoffDelay,
  getSetting, getMatchFilterMetadata, setSetting, audit, saveMatchShots, ensureMatchShotsLoaded,
};
