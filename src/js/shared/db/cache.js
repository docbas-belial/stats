import { LS_KEY } from '../config/constants.js';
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
let _dbPromise = null;
const _dirtyStores = new Set();
let _outboxDirty = false;

const storeKey = s => `${LS_KEY}_${s}`;

export function markStoreDirty(storeName) {
  if (storeName) _dirtyStores.add(storeName);
}

export function markAllStoresDirty() {
  for (const s of STORE_NAMES) _dirtyStores.add(s);
}

export function getOutbox() {
  return _outbox;
}

export function setOutbox(next) {
  _outbox = next;
  _outboxDirty = true;
}

export function getDbRevision() {
  return _dbRevision;
}

export function bumpDbRevision() {
  _dbRevision++;
}

if (typeof window !== 'undefined') window.getDbRevision = getDbRevision;

function _openCacheDB() {
  if (_dbPromise) return _dbPromise;
  _dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      _dbPromise = null;
      return reject(new Error('No IndexedDB'));
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) {
        req.result.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => { _dbPromise = null; };
      db.onversionchange = () => {
        db.close();
        _dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      _dbPromise = null;
      reject(req.error);
    };
  });
  return _dbPromise;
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

export function scheduleSave(storeName) {
  if (storeName) _dirtyStores.add(storeName);
  if (_saveTimer) clearTimeout(_saveTimer);
  _saveTimer = setTimeout(_persistNow, 300);
}

export function _persistNow() {
  if (_dirtyStores.size > 0) {
    const dirty = [..._dirtyStores];
    _dirtyStores.clear();
    for (const s of dirty) {
      idbSet(storeKey(s), _mem[s]);
    }
  }
  if (_outboxDirty) {
    _outboxDirty = false;
    idbSet(OUTBOX_KEY, _outbox);
  }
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
    const [storeValues, metaCached, obIdb] = await Promise.all([
      Promise.all(STORE_NAMES.map(s => idbGet(storeKey(s)))),
      idbGet(MATCH_FILTER_META_KEY),
      idbGet(OUTBOX_KEY),
    ]);

    const missingStores = [];
    STORE_NAMES.forEach((s, i) => {
      if (storeValues[i] && typeof storeValues[i] === 'object') {
        _mem[s] = storeValues[i];
      } else {
        missingStores.push(s);
      }
    });

    if (missingStores.length > 0) {
      let legacy = await idbGet(LS_KEY);
      if (!legacy) {
        const raw = localStorage.getItem(LS_KEY);
        if (raw) legacy = JSON.parse(raw);
      }
      if (legacy && typeof legacy === 'object') {
        for (const s of missingStores) {
          if (legacy[s]) {
            _mem[s] = legacy[s];
            _dirtyStores.add(s);
          }
        }
      }
    }

    ok = STORE_NAMES.some(s => Object.keys(_mem[s]).length > 0);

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

    if (Array.isArray(obIdb)) {
      _outbox = sanitizeOutbox(obIdb);
    } else {
      const ob = localStorage.getItem(OUTBOX_KEY);
      if (ob) {
        _outbox = sanitizeOutbox(JSON.parse(ob) || []);
        _outboxDirty = true;
      }
    }
  } catch (e) { /* ignore */ }
  return ok;
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('beforeunload', () => _persistNow());
  window.addEventListener('pagehide', () => _persistNow());
}
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('visibilitychange', () => { if (document.hidden) _persistNow(); });
}
