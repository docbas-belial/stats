import { toast } from '../../../shared/ui/ui.js';
import { PLAYS_STORAGE_KEY } from './constants.js';

// ============================================================
// STRATEGY BOARD STATE, FRAMES, UNDO/REDO & LOCAL STORAGE
// ============================================================

export function makeFrame(tokens = [], strokes = [], notes = '') {
  return {
    id: `frame_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    tokens: JSON.parse(JSON.stringify(tokens)),
    strokes: JSON.parse(JSON.stringify(strokes)),
    notes: String(notes || ''),
  };
}

export const boardState = {
  courtMode: 'half',
  tool: 'select',
  color: '#ef4444',
  strokeWidth: 10,
  playName: '',
  notes: '',
  tokens: [],
  strokes: [],
  frames: [makeFrame([], [], '')],
  activeFrameIdx: 0,
  undoStack: [],
  redoStack: [],
  activeStroke: null,
  selectedStrokeIdx: null,
  selectedTokenId: null,
  dragTokenId: null,
  dragHandle: null,
  dragOffset: { x: 0, y: 0 },
  isPlaying: false,
  playLoop: true,
  playSpeed: 1,
  playRafId: null,
  isExportingVideo: false,
};

let _renderCallback = null;

export function setBoardRenderCallback(fn) {
  _renderCallback = typeof fn === 'function' ? fn : null;
}

export function triggerBoardRender() {
  if (_renderCallback) _renderCallback();
}

export function syncActiveFrameFromState() {
  if (!Array.isArray(boardState.frames) || !boardState.frames.length) {
    boardState.frames = [makeFrame(boardState.tokens, boardState.strokes, boardState.notes)];
    boardState.activeFrameIdx = 0;
    return;
  }
  const idx = Math.max(0, Math.min(boardState.frames.length - 1, boardState.activeFrameIdx));
  boardState.activeFrameIdx = idx;
  boardState.frames[idx] = {
    ...boardState.frames[idx],
    tokens: JSON.parse(JSON.stringify(boardState.tokens)),
    strokes: JSON.parse(JSON.stringify(boardState.strokes)),
    notes: String(boardState.notes || ''),
  };
}

export function loadFrameIntoState(idx) {
  if (!Array.isArray(boardState.frames) || !boardState.frames.length) return;
  const safeIdx = Math.max(0, Math.min(boardState.frames.length - 1, idx));
  const f = boardState.frames[safeIdx];
  boardState.activeFrameIdx = safeIdx;
  boardState.tokens = JSON.parse(JSON.stringify(f.tokens || []));
  boardState.strokes = JSON.parse(JSON.stringify(f.strokes || []));
  boardState.notes = String(f.notes || '');
  boardState.selectedStrokeIdx = null;
  boardState.selectedTokenId = null;
  boardState.activeStroke = null;
}

export function cloneBoardSnapshot() {
  return {
    tokens: JSON.parse(JSON.stringify(boardState.tokens)),
    strokes: JSON.parse(JSON.stringify(boardState.strokes)),
  };
}

export function pushUndoSnapshot() {
  boardState.undoStack.push(cloneBoardSnapshot());
  if (boardState.undoStack.length > 40) boardState.undoStack.shift();
  boardState.redoStack = [];
}

let _activeUserId = null;

function _playsStorageKey(userId = _activeUserId) {
  return userId ? `${PLAYS_STORAGE_KEY}:${userId}` : PLAYS_STORAGE_KEY;
}

function _tombstonesStorageKey(userId = _activeUserId) {
  return userId ? `${PLAYS_STORAGE_KEY}:tombstones:${userId}` : null;
}

function _lastPullStorageKey(userId = _activeUserId) {
  return userId ? `${PLAYS_STORAGE_KEY}:last_pull:${userId}` : null;
}

function _migratedFlagKey() {
  return `${PLAYS_STORAGE_KEY}:migrated_to`;
}

function _parseTimeMs(iso) {
  const ms = Date.parse(iso || '');
  return Number.isFinite(ms) ? ms : 0;
}

function _readJson(key, fallback) {
  if (!key) return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function _writeJson(key, value) {
  if (!key) return false;
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    toast('Storage full — could not save play locally.', 'error');
    return false;
  }
}

export function getBoardSyncUserId() {
  return _activeUserId;
}

/**
 * Scope board local storage to the signed-in account.
 * Migrates any pre-existing legacy plays into the first account that signs in.
 */
export function setBoardSyncUser(userId) {
  const nextId = userId ? String(userId) : null;
  _activeUserId = nextId;
  if (!nextId) return;

  const migratedTo = localStorage.getItem(_migratedFlagKey());
  if (migratedTo) return;

  const legacyPlays = _readJson(PLAYS_STORAGE_KEY, []);
  if (Array.isArray(legacyPlays) && legacyPlays.length > 0) {
    const scopedKey = _playsStorageKey(nextId);
    const current = _readJson(scopedKey, []);
    const mergedMap = new Map();
    for (const p of Array.isArray(current) ? current : []) {
      if (p?.id) mergedMap.set(p.id, p);
    }
    for (const p of legacyPlays) {
      if (!p?.id) continue;
      const existing = mergedMap.get(p.id);
      if (!existing || _parseTimeMs(p.updatedAt) > _parseTimeMs(existing.updatedAt)) {
        mergedMap.set(p.id, p);
      }
    }
    const merged = [...mergedMap.values()].sort(
      (a, b) => _parseTimeMs(b.updatedAt) - _parseTimeMs(a.updatedAt),
    );
    if (_writeJson(scopedKey, merged)) {
      localStorage.setItem(_migratedFlagKey(), nextId);
      localStorage.removeItem(PLAYS_STORAGE_KEY);
    }
  } else {
    localStorage.setItem(_migratedFlagKey(), nextId);
  }
}

export function readSavedPlays() {
  const parsed = _readJson(_playsStorageKey(), []);
  if (!Array.isArray(parsed)) return [];
  return [...parsed].sort((a, b) => _parseTimeMs(b.updatedAt) - _parseTimeMs(a.updatedAt));
}

export function writeSavedPlays(plays) {
  _writeJson(_playsStorageKey(), Array.isArray(plays) ? plays : []);
}

export function readBoardTombstones() {
  const obj = _readJson(_tombstonesStorageKey(), {});
  return obj && typeof obj === 'object' ? obj : {};
}

export function writeBoardTombstones(tombstones) {
  const key = _tombstonesStorageKey();
  if (!key) return;
  _writeJson(key, tombstones && typeof tombstones === 'object' ? tombstones : {});
}

export function getBoardLastPullIso() {
  const key = _lastPullStorageKey();
  return key ? (localStorage.getItem(key) || null) : null;
}

export function setBoardLastPullIso(iso) {
  const key = _lastPullStorageKey();
  if (!key || !iso) return;
  try {
    localStorage.setItem(key, String(iso));
  } catch {
    // Ignore storage errors for cursor metadata.
  }
}

/**
 * Pure Last-Write-Wins merge between local plays, local soft-delete tombstones,
 * and remote Supabase rows from `public.board_plays`.
 */
export function mergeBoardPlays(localPlays = [], remoteRows = [], localTombstones = {}) {
  const playMap = new Map();
  const nextTombstones = { ...(localTombstones || {}) };
  const toPushUpserts = [];
  const toPushDeletes = [];

  for (const p of localPlays) {
    if (p?.id) playMap.set(p.id, p);
  }

  const seenRemoteIds = new Set();
  for (const row of remoteRows) {
    if (!row?.id) continue;
    seenRemoteIds.add(row.id);
    const remoteMs = _parseTimeMs(row.updated_at);
    const localPlay = playMap.get(row.id);
    const localPlayMs = localPlay ? _parseTimeMs(localPlay.updatedAt) : -1;
    const localDeletedMs = nextTombstones[row.id] ? _parseTimeMs(nextTombstones[row.id]) : -1;

    if (row.deleted_at) {
      const remoteDeleteMs = Math.max(remoteMs, _parseTimeMs(row.deleted_at));
      if (localPlayMs > remoteDeleteMs) {
        // Local edit is newer than remote delete -> keep local and push back.
        delete nextTombstones[row.id];
        toPushUpserts.push(localPlay);
      } else {
        playMap.delete(row.id);
        delete nextTombstones[row.id];
      }
      continue;
    }

    if (localDeletedMs >= remoteMs && localDeletedMs > localPlayMs) {
      // Local delete is newer than remote upsert -> keep deleted and push delete.
      playMap.delete(row.id);
      toPushDeletes.push({ id: row.id, deletedAt: nextTombstones[row.id] });
      continue;
    }

    if (localPlayMs > remoteMs) {
      // Local edit is newer -> keep local and push update.
      delete nextTombstones[row.id];
      toPushUpserts.push(localPlay);
    } else {
      // Remote is newer or equal -> adopt remote row.
      const data = row.data && typeof row.data === 'object' ? row.data : {};
      playMap.set(row.id, {
        id: row.id,
        name: row.name || data.name || 'Untitled Play',
        notes: data.notes || '',
        courtMode: row.court_mode === 'full' ? 'full' : 'half',
        tokens: Array.isArray(data.tokens) ? data.tokens : [],
        strokes: Array.isArray(data.strokes) ? data.strokes : [],
        frames: Array.isArray(data.frames) ? data.frames : [],
        updatedAt: row.updated_at || new Date().toISOString(),
      });
      delete nextTombstones[row.id];
    }
  }

  // Local-only plays or tombstones not present in remoteRows are candidates to push.
  for (const p of playMap.values()) {
    if (!seenRemoteIds.has(p.id)) {
      const deletedMs = nextTombstones[p.id] ? _parseTimeMs(nextTombstones[p.id]) : -1;
      if (deletedMs >= _parseTimeMs(p.updatedAt)) {
        playMap.delete(p.id);
        toPushDeletes.push({ id: p.id, deletedAt: nextTombstones[p.id] });
      } else {
        toPushUpserts.push(p);
      }
    }
  }
  for (const [id, deletedAt] of Object.entries(nextTombstones)) {
    if (!seenRemoteIds.has(id) && !toPushDeletes.some(d => d.id === id)) {
      toPushDeletes.push({ id, deletedAt });
    }
  }

  const mergedPlays = [...playMap.values()].sort(
    (a, b) => _parseTimeMs(b.updatedAt) - _parseTimeMs(a.updatedAt),
  );

  return { mergedPlays, nextTombstones, toPushUpserts, toPushDeletes };
}
