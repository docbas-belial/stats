import { SUPABASE_URL, SUPABASE_KEY } from '../config/constants.js';
import {
  BG_PULL_BASE_DELAY_MS,
  DELTA_SYNC_STORES,
  HEAVY_BG_PULL_STORES,
  LAST_PULL_ISO_KEY,
  LAZY_PULL_STORES,
  LOG_STORE_LIMITS,
  PULL_CONCURRENCY,
  PULL_COOLDOWN_MS,
  SKIP_PULL_STORES,
  STORE_NAMES,
  SUPABASE_COLUMNS,
  _applyToMem,
  _sig,
  collectOutboxBatch,
  keyOf,
  mapWithConcurrency,
  nextBackoffDelay,
  sanitizeSupabaseRow,
} from './schema.js';
import {
  SYNC_FLAG,
  _matchFilterMetaCache,
  _mem,
  _persistNow,
  bumpDbRevision,
  getOutbox,
  idbSet,
  markStoreDirty,
  persistMatchFilterMetaCache,
  scheduleSave,
  setOutbox,
} from './cache.js';

let _sb = null;
let _useSupabase = false;

export const isSupabaseEnabled = () => _useSupabase;
export const getSupabaseClient = () => _sb;

// Full settings pulls exclude gs_match_*, share_token_*, and share_player_*; match metadata and
// box scores are fetched separately without play-by-play payloads.
export async function _initSupabase() {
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

let _syncState = 'idle'; // idle | syncing | offline | error
let _syncMsg = '';
let _lastErrToast = '';
let _flushing = false;
let _pulling = false;
let _flushTimer = null;
let _retryDelay = 5000;
let _pulledOnce = false;
let _lastPullAt = 0;
let _matchShotsLoaded = false;
let _matchShotsPromise = null;
let _bgBusy = false;
let _bgPullDelay = BG_PULL_BASE_DELAY_MS;
let _bgTimer = null;

function _pendingCount() {
  return getOutbox().reduce((a, o) => a + (o.rows ? o.rows.length : o.ids ? o.ids.length : 1), 0);
}

function _setSync(st, msg = '') {
  _syncState = st;
  _syncMsg = msg;
  _renderSyncStatus();
}

export function _renderSyncStatus() {
  const dot = document.getElementById('dot-db');
  const txt = document.getElementById('status-db');
  if (!dot || !txt) return;
  const n = _pendingCount();
  txt.title = _syncMsg || '';
  if (!state.dbReady) { dot.className = 'status-dot err'; txt.textContent = 'DB Error'; }
  else if (!_useSupabase) { dot.className = 'status-dot warn'; txt.textContent = 'Local only'; }
  else if (_syncState === 'error') { dot.className = 'status-dot err'; txt.textContent = 'Sync error' + (n ? ` (${n})` : ''); }
  else if (_syncState === 'offline') { dot.className = 'status-dot warn'; txt.textContent = 'Offline' + (n ? ` · ${n} pending` : ''); }
  else if (_syncState === 'syncing' || n > 0) { dot.className = 'status-dot warn'; txt.textContent = `Syncing${n ? ` (${n})` : '…'}`; }
  else { dot.className = 'status-dot ok'; txt.textContent = 'Synced'; }
}

export function _enqueue(op) {
  if (!_useSupabase) return;
  const outbox = op.op === 'clear'
    ? getOutbox().filter(o => o.store !== op.store)
    : getOutbox();
  outbox.push(op);
  setOutbox(outbox);
  _renderSyncStatus();
  _scheduleFlush(150);
}

export function _scheduleFlush(ms = 150) {
  clearTimeout(_flushTimer);
  _flushTimer = setTimeout(_flush, ms);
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
  if (!getOutbox().length) { _setSync('idle'); return; }
  if (!navigator.onLine) { _setSync('offline'); return; }
  _flushing = true;
  _setSync('syncing');
  try {
    while (getOutbox().length) {
      const next = collectOutboxBatch(getOutbox());
      if (!next) break;
      await _sendOp(next.op, next.store, next.payload);
      const sent = new Set(next.batch);
      setOutbox(getOutbox().filter(o => !sent.has(o)));
      scheduleSave();
      _renderSyncStatus();
    }
    _retryDelay = 5000;
    _lastErrToast = '';
    _setSync('idle');
  } catch (e) {
    const msg = (e && e.message) ? e.message : String(e);
    const isNet = !navigator.onLine;
    const isRlsDenied = /row-level security|permission denied|42501/i.test(msg);
    if (isRlsDenied) {
      setOutbox([]);
      scheduleSave();
      _setSync('idle');
      if (_lastErrToast !== 'rls') {
        _lastErrToast = 'rls';
        toast('Read-only account: changes are not saved to server.', 'warning');
      }
      return;
    }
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

function _refreshUI() {
  if (!state.dbReady) return;
  if ((document.getElementById('modal-root')?.children.length || 0) > 0) return;
  if (state.currentPage === 'live' || state.currentPage === 'video-analysis' || state.currentPage === 'sync') return;
  const contentEl = document.getElementById('content');
  if (contentEl && document.activeElement && contentEl.contains(document.activeElement)) return;
  const prevScrollTop = contentEl ? contentEl.scrollTop : 0;
  renderPage(state.currentPage)
    .then(() => {
      if (contentEl) contentEl.scrollTop = prevScrollTop;
    })
    .catch(e => console.warn('[BSM] refresh failed', e));
  updateStatusBar();
}

export async function _fetchTable(s, sb = _sb, sinceIso = null) {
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

export async function _pullAll({ silent = false, includeHeavy = false } = {}) {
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
    try { firstSync = !localStorage.getItem(SYNC_FLAG); } catch { /* ignore */ }
    const serverEmpty = failed.length === 0 && succeeded.every(r => r.rows.length === 0);
    const localHas = STORE_NAMES.some(s => Object.keys(_mem[s]).length > 0);
    let changed = false;

    if (firstSync && localHas && !serverEmpty) {
      idbSet('bsm_pre_sync', _mem);
    }
    if (firstSync && serverEmpty) {
      // An empty cloud on first sync is authoritative; discard stale local writes.
      setOutbox([]);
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
      for (const o of getOutbox()) _applyToMem(fresh, o);
    }
    for (const s of STORE_NAMES) {
      if (_sig(fresh[s]) !== _sig(_mem[s])) {
        changed = true;
        markStoreDirty(s);
      }
      _mem[s] = fresh[s];
    }
    try { localStorage.setItem(SYNC_FLAG, '1'); } catch { /* ignore */ }
    _persistNow();
    _lastPullAt = Date.now();
    if (failed.length === 0) {
      _pulledOnce = true;
      ok = true;
      try {
        localStorage.setItem(LAST_PULL_ISO_KEY, pullStartedIso);
        localStorage.setItem('bsm_last_pull_at_v1', String(_lastPullAt));
      } catch { /* ignore */ }
      if (includeHeavy) _matchShotsLoaded = true;
    } else {
      partialError = failed.map(f => f.error).join('; ');
    }
    if (changed) {
      bumpDbRevision();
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
  if (getOutbox().length) _scheduleFlush(0);
  return ok;
}

export async function _bgSync() {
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
      const hasLocalCache = STORE_NAMES.some(s => Object.keys(_mem[s]).length > 0);
      let savedPullAt = 0;
      try { savedPullAt = Number(localStorage.getItem('bsm_last_pull_at_v1') || 0); } catch { /* ignore */ }
      if (hasLocalCache && savedPullAt > 0 && (Date.now() - savedPullAt < PULL_COOLDOWN_MS)) {
        _lastPullAt = savedPullAt;
        _pulledOnce = true;
        pulledOk = true;
      } else {
        pulledOk = await _pullAll();
      }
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

export async function forceSyncNow() {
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
  for (const [id, val] of _matchFilterMetaCache.entries()) {
    if (val === null) _matchFilterMetaCache.delete(id);
  }
  toast('Syncing data with server…', 'info');
  await _flush();
  const ok = await _pullAll({ includeHeavy: true });
  const pending = _pendingCount();
  if (ok && pending === 0) {
    toast('All data synced with server!', 'success');
    _refreshUI();
  } else if (pending > 0) {
    toast(`There are still ${pending} pending items to send: ${_syncMsg || 'check connection'}`, 'warning');
  }
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !state.dbReady || !_useSupabase || !navigator.onLine) return;
    if (getOutbox().length && !_flushing && !_pulling) _scheduleFlush(0);
  });
}

export async function getMatchFilterMetadata(matchIds = []) {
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
    if (results.some(result => result.ok)) {
      persistMatchFilterMetaCache();
    }
  }
  return Object.fromEntries(ids.map(id => [id, _matchFilterMetaCache.get(id) || null]));
}

export async function ensureMatchShotsLoaded() {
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
        markStoreDirty('match_shots');
        bumpDbRevision();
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
