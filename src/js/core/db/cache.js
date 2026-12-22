import { LS_KEY } from '../../config/constants.js';
import { STORE_NAMES, sanitizeOutbox } from './schema.js';

export const IDB_NAME = 'bsm_cache_db';
export const IDB_STORE = 'kv';
export const OUTBOX_KEY = 'bsm_outbox_v1';
export const SYNC_FLAG = 'bsm_sb_synced_v1';
export const MATCH_FILTER_META_KEY = 'bsm_match_filter_meta_v1';
const MATCH_FILTER_MISS_TTL_MS = 24 * 60 * 60 * 1000;

export const _mem = {};
for (const s of STORE_NAMES) _mem[s] = {};
export const getMem = () => _mem;

export const _matchFilterMetaCache = new Map();

let _outbox = []; // [{op:'upsert'|'delete'|'clear', store, rows?, id?}]
let _saveTimer = null;
let _dbRevision = 0;

export function getOutbox() {
  return _outbox;
}

export function setOutbox(next) {
  _outbox = next;
}

export function getDbRevision() {
  return _dbRevision;
}

export function bumpDbRevision() {
  _dbRevision++;
}

if (typeof window !== 'undefined') window.getDbRevision = getDbRevision;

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

export async function idbGet(key) {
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

export async function idbSet(key, val) {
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

export function scheduleSave() {
  if (_saveTimer) clearTimeout(_saveTimer);
  _saveTimer = setTimeout(_persistNow, 300);
}

export function _persistNow() {
  idbSet(LS_KEY, _mem);
  idbSet(OUTBOX_KEY, _outbox);
  try { localStorage.setItem(OUTBOX_KEY, JSON.stringify(_outbox)); } catch (e) { /* ignore */ }
}

export function persistMatchFilterMetaCache() {
  if (typeof indexedDB === 'undefined') return;
  const payload = {};
  const ts = Date.now();
  for (const [id, val] of _matchFilterMetaCache.entries()) {
    payload[id] = val ? { v: val, t: ts } : { v: null, t: ts };
  }
  idbSet(MATCH_FILTER_META_KEY, payload);
}

export async function _loadFromStorage() {
  let ok = false;
  try {
    let parsed = await idbGet(LS_KEY);
    if (!parsed) {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) parsed = JSON.parse(raw);
    }
    if (parsed) {
      for (const s of STORE_NAMES) if (parsed[s]) _mem[s] = parsed[s];
      ok = STORE_NAMES.some(s => Object.keys(_mem[s]).length > 0);
    }
  } catch (e) { /* ignore */ }
  try {
    const metaCached = await idbGet(MATCH_FILTER_META_KEY);
    if (metaCached && typeof metaCached === 'object') {
      const nowMs = Date.now();
      for (const [id, entry] of Object.entries(metaCached)) {
        if (!entry || typeof entry !== 'object') continue;
        if (entry.v) {
          _matchFilterMetaCache.set(id, entry.v);
        } else if (entry.v === null && nowMs - (entry.t || 0) < MATCH_FILTER_MISS_TTL_MS) {
          _matchFilterMetaCache.set(id, null);
        }
      }
    }
  } catch (e) { /* ignore */ }
  try {
    const obIdb = await idbGet(OUTBOX_KEY);
    if (Array.isArray(obIdb)) {
      _outbox = sanitizeOutbox(obIdb);
    } else {
      const ob = localStorage.getItem(OUTBOX_KEY);
      if (ob) _outbox = sanitizeOutbox(JSON.parse(ob) || []);
    }
  } catch (e) { _outbox = []; }
  return ok;
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('beforeunload', () => _persistNow());
  window.addEventListener('pagehide', () => _persistNow());
}
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('visibilitychange', () => { if (document.hidden) _persistNow(); });
}
