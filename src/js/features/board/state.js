import { toast } from '../../shared/ui/ui.js';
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

export function readSavedPlays() {
  try {
    const raw = localStorage.getItem(PLAYS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeSavedPlays(plays) {
  try {
    localStorage.setItem(PLAYS_STORAGE_KEY, JSON.stringify(plays));
  } catch {
    toast('Storage full — could not save play locally.', 'error');
  }
}
