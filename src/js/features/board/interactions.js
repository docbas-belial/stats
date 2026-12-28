import { toast } from '../../../shared/ui/ui.js';
import { COURT_DIMS, TOOLS, buildPresetTokens } from './constants.js';
import { computeNextFrameTokensFromStrokes, stopBoardPlay } from './player.js';
import {
  boardState,
  cloneBoardSnapshot,
  loadFrameIntoState,
  makeFrame,
  pushUndoSnapshot,
  readSavedPlays,
  syncActiveFrameFromState,
  triggerBoardRender,
  writeSavedPlays,
} from './state.js';
import {
  deleteBoardPlayFromCloud,
  pushBoardPlayToCloud,
} from './sync.js';
import {
  buildBoardSvgMarkup,
  buildMiniFrameSvg,
  handlesMarkup,
  strokeMarkup,
  tokenMarkup,
} from './svg-renderer.js';

// ============================================================
// STRATEGY BOARD CANVAS POINTER EVENTS & UI ACTIONS
// ============================================================

function _svgCoordsFromEvent(svg, evt) {
  const { w, h } = COURT_DIMS[boardState.courtMode] || COURT_DIMS.half;
  // Use getScreenCTM().inverse() so letterboxing (preserveAspectRatio="xMidYMid meet") never offsets cursor coordinates
  if (typeof svg.createSVGPoint === 'function' && typeof svg.getScreenCTM === 'function') {
    const ctm = svg.getScreenCTM();
    if (ctm) {
      const pt = svg.createSVGPoint();
      pt.x = evt.clientX;
      pt.y = evt.clientY;
      const mapped = pt.matrixTransform(ctm.inverse());
      return {
        x: Math.max(0, Math.min(w, mapped.x)),
        y: Math.max(0, Math.min(h, mapped.y)),
      };
    }
  }
  const rect = svg.getBoundingClientRect();
  const x = ((evt.clientX - rect.left) / Math.max(rect.width, 1)) * w;
  const y = ((evt.clientY - rect.top) / Math.max(rect.height, 1)) * h;
  return {
    x: Math.max(0, Math.min(w, x)),
    y: Math.max(0, Math.min(h, y)),
  };
}

export function refreshSvgOnly() {
  const strokesLayer = document.getElementById('board-strokes-layer');
  const tokensLayer = document.getElementById('board-tokens-layer');
  const handlesLayer = document.getElementById('board-handles-layer');
  if (!strokesLayer || !tokensLayer || !handlesLayer) {
    const wrap = document.getElementById('board-canvas-wrap');
    if (!wrap) return;
    wrap.innerHTML = buildBoardSvgMarkup(boardState.courtMode);
    bindBoardCanvasEvents();
    return;
  }
  const allStrokes = boardState.activeStroke
    ? [...boardState.strokes, boardState.activeStroke]
    : boardState.strokes;
  strokesLayer.innerHTML = allStrokes.map((s, idx) => strokeMarkup(s, idx)).join('');
  tokensLayer.innerHTML = boardState.tokens.map(t => tokenMarkup(t)).join('');
  handlesLayer.innerHTML = handlesMarkup();
  // Keep active frame thumbnail in sync when drawing/dragging settles
  if (!boardState.activeStroke && !boardState.dragTokenId && !boardState.dragHandle) {
    syncActiveFrameFromState();
    const activeThumb = document.getElementById(`board-frame-thumb-${boardState.activeFrameIdx}`);
    if (activeThumb) {
      activeThumb.innerHTML = buildMiniFrameSvg(boardState.frames[boardState.activeFrameIdx], boardState.courtMode);
    }
  }
}

export function bindBoardCanvasEvents() {
  const svg = document.getElementById('strategy-board-svg');
  if (!svg || svg._boardBound) return;
  svg._boardBound = true;

  svg.addEventListener('pointerdown', evt => {
    const pt = _svgCoordsFromEvent(svg, evt);

    if (boardState.tool === 'erase') {
      const strokeEl = evt.target?.closest?.('[data-stroke-idx]');
      if (strokeEl) {
        const idx = Number(strokeEl.getAttribute('data-stroke-idx'));
        if (Number.isInteger(idx) && idx >= 0 && idx < boardState.strokes.length) {
          pushUndoSnapshot();
          boardState.strokes.splice(idx, 1);
          refreshSvgOnly();
        }
        return;
      }
      const tokenEl = evt.target?.closest?.('[data-token-id]');
      if (tokenEl) {
        const tid = tokenEl.getAttribute('data-token-id');
        const idx = boardState.tokens.findIndex(t => t.id === tid);
        if (idx >= 0) {
          pushUndoSnapshot();
          boardState.tokens.splice(idx, 1);
          refreshSvgOnly();
        }
      }
      return;
    }

    if (boardState.tool === 'select') {
      const handleEl = evt.target?.closest?.('[data-board-handle]');
      if (handleEl) {
        const handleType = handleEl.getAttribute('data-board-handle');
        if (handleType === 'rotate' && boardState.selectedTokenId) {
          pushUndoSnapshot();
          boardState.dragHandle = { type: 'rotate', tokenId: boardState.selectedTokenId };
          svg.setPointerCapture?.(evt.pointerId);
          return;
        }
        if (Number.isInteger(boardState.selectedStrokeIdx)) {
          pushUndoSnapshot();
          boardState.dragHandle = { type: handleType, idx: boardState.selectedStrokeIdx };
          svg.setPointerCapture?.(evt.pointerId);
          return;
        }
      }

      const tokenEl = evt.target?.closest?.('[data-token-id]');
      if (tokenEl) {
        const tid = tokenEl.getAttribute('data-token-id');
        const token = boardState.tokens.find(t => t.id === tid);
        if (!token) return;
        pushUndoSnapshot();
        boardState.selectedStrokeIdx = null;
        boardState.selectedTokenId = tid;
        boardState.dragTokenId = tid;
        boardState.dragOffset = { x: token.x - pt.x, y: token.y - pt.y };
        tokenEl.style.cursor = 'grabbing';
        svg.setPointerCapture?.(evt.pointerId);
        refreshSvgOnly();
        return;
      }

      const strokeEl = evt.target?.closest?.('[data-stroke-idx]');
      if (strokeEl) {
        const idx = Number(strokeEl.getAttribute('data-stroke-idx'));
        if (Number.isInteger(idx) && idx >= 0 && idx < boardState.strokes.length) {
          boardState.selectedTokenId = null;
          boardState.selectedStrokeIdx = idx;
          refreshSvgOnly();
          return;
        }
      }

      if (boardState.selectedStrokeIdx !== null || boardState.selectedTokenId !== null) {
        boardState.selectedStrokeIdx = null;
        boardState.selectedTokenId = null;
        refreshSvgOnly();
      }
      return;
    }

    boardState.selectedStrokeIdx = null;
    boardState.selectedTokenId = null;
    pushUndoSnapshot();
    svg.setPointerCapture?.(evt.pointerId);
    boardState.activeStroke = {
      type: boardState.tool,
      color: boardState.color,
      width: boardState.strokeWidth,
      x1: pt.x,
      y1: pt.y,
      x2: pt.x,
      y2: pt.y,
    };
    refreshSvgOnly();
  });

  svg.addEventListener('pointermove', evt => {
    if (boardState.dragHandle) {
      const { type, idx, tokenId } = boardState.dragHandle;
      const pt = _svgCoordsFromEvent(svg, evt);
      if (type === 'rotate' && tokenId) {
        const t = boardState.tokens.find(tok => tok.id === tokenId);
        if (!t) return;
        const deg = (Math.atan2(pt.y - t.y, pt.x - t.x) * 180) / Math.PI + 90;
        t.rotation = ((deg % 360) + 360) % 360;
        refreshSvgOnly();
        return;
      }
      const s = boardState.strokes[idx];
      if (!s) return;
      if (type === 'p1') {
        s.x1 = pt.x;
        s.y1 = pt.y;
      } else if (type === 'p2') {
        s.x2 = pt.x;
        s.y2 = pt.y;
      } else if (type === 'curve') {
        s.cx = pt.x;
        s.cy = pt.y;
      }
      refreshSvgOnly();
      return;
    }

    if (boardState.dragTokenId) {
      const token = boardState.tokens.find(t => t.id === boardState.dragTokenId);
      if (!token) return;
      const { w, h } = COURT_DIMS[boardState.courtMode] || COURT_DIMS.half;
      const pt = _svgCoordsFromEvent(svg, evt);
      token.x = Math.max(0, Math.min(w, pt.x + boardState.dragOffset.x));
      token.y = Math.max(0, Math.min(h, pt.y + boardState.dragOffset.y));
      const tokenEl = svg.querySelector(`[data-token-id="${CSS.escape(token.id)}"]`);
      if (tokenEl) {
        tokenEl.setAttribute('transform', `translate(${token.x.toFixed(1)}, ${token.y.toFixed(1)})`);
      } else {
        refreshSvgOnly();
      }
      return;
    }

    if (!boardState.activeStroke) return;
    const pt = _svgCoordsFromEvent(svg, evt);
    boardState.activeStroke.x2 = pt.x;
    boardState.activeStroke.y2 = pt.y;
    const strokesLayer = document.getElementById('board-strokes-layer');
    if (strokesLayer) {
      const allStrokes = [...boardState.strokes, boardState.activeStroke];
      strokesLayer.innerHTML = allStrokes.map((s, idx) => strokeMarkup(s, idx)).join('');
    }
  });

  const finishPointer = (evt) => {
    if (evt?.pointerId != null && svg.hasPointerCapture?.(evt.pointerId)) {
      svg.releasePointerCapture(evt.pointerId);
    }
    if (boardState.dragHandle) {
      boardState.dragHandle = null;
      refreshSvgOnly();
      return;
    }
    if (boardState.dragTokenId) {
      boardState.dragTokenId = null;
      refreshSvgOnly();
      return;
    }
    if (boardState.activeStroke) {
      const s = boardState.activeStroke;
      const keep = Math.hypot((s.x2 || 0) - (s.x1 || 0), (s.y2 || 0) - (s.y1 || 0)) >= 14;
      if (keep) {
        boardState.strokes.push(s);
        boardState.selectedStrokeIdx = boardState.strokes.length - 1;
      }
      boardState.activeStroke = null;
      refreshSvgOnly();
    }
  };

  svg.addEventListener('pointerup', finishPointer);
  svg.addEventListener('pointercancel', finishPointer);
}

export function setBoardCourtMode(mode) {
  stopBoardPlay();
  const next = mode === 'full' ? 'full' : 'half';
  if (boardState.courtMode === next) return;
  pushUndoSnapshot();
  boardState.courtMode = next;
  boardState.strokes = [];
  boardState.tokens = [];
  boardState.notes = '';
  boardState.frames = [makeFrame([], [], '')];
  boardState.activeFrameIdx = 0;
  boardState.selectedStrokeIdx = null;
  boardState.selectedTokenId = null;
  triggerBoardRender();
}

export function setBoardTool(tool) {
  stopBoardPlay();
  if (!TOOLS.some(t => t.id === tool)) return;
  boardState.tool = tool;
  if (tool !== 'select') {
    boardState.selectedStrokeIdx = null;
    boardState.selectedTokenId = null;
  }
  triggerBoardRender();
}

export function selectBoardFrame(idx) {
  stopBoardPlay();
  syncActiveFrameFromState();
  loadFrameIntoState(idx);
  triggerBoardRender();
}

export function addBoardFrame() {
  stopBoardPlay();
  syncActiveFrameFromState();
  // Snap offense, defense, and ball tokens to the ends of lines drawn in the current frame
  const nextTokens = computeNextFrameTokensFromStrokes(boardState.tokens, boardState.strokes);
  const nextFrame = makeFrame(nextTokens, [], '');
  boardState.frames.splice(boardState.activeFrameIdx + 1, 0, nextFrame);
  loadFrameIntoState(boardState.activeFrameIdx + 1);
  triggerBoardRender();
}

export function moveBoardFrame(delta) {
  stopBoardPlay();
  syncActiveFrameFromState();
  const from = boardState.activeFrameIdx;
  const to = from + Number(delta || 0);
  if (to < 0 || to >= boardState.frames.length) return;
  const [moved] = boardState.frames.splice(from, 1);
  boardState.frames.splice(to, 0, moved);
  boardState.activeFrameIdx = to;
  triggerBoardRender();
}

export function deleteBoardFrame() {
  stopBoardPlay();
  if (boardState.frames.length <= 1) {
    boardState.tokens = [];
    boardState.strokes = [];
    boardState.notes = '';
    syncActiveFrameFromState();
    triggerBoardRender();
    return;
  }
  boardState.frames.splice(boardState.activeFrameIdx, 1);
  const nextIdx = Math.min(boardState.activeFrameIdx, boardState.frames.length - 1);
  loadFrameIntoState(nextIdx);
  triggerBoardRender();
}

export function setBoardColor(hex) {
  boardState.color = hex;
  if (boardState.tool === 'select' || boardState.tool === 'erase') {
    boardState.tool = 'cut';
  }
  triggerBoardRender();
}

export function setBoardWidth(width) {
  boardState.strokeWidth = Number(width) || 10;
  triggerBoardRender();
}

export function applyBoardPreset(preset) {
  pushUndoSnapshot();
  boardState.tokens = buildPresetTokens(boardState.courtMode, preset);
  triggerBoardRender();
}

export function addBoardToken(kind) {
  pushUndoSnapshot();
  const { w, h } = COURT_DIMS[boardState.courtMode] || COURT_DIMS.half;
  const count = boardState.tokens.filter(t => t.kind === kind).length;
  const id = `${kind}_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const label = kind === 'offense' || kind === 'defense' ? String(count + 1) : '';
  const token = {
    id,
    kind,
    label,
    x: w / 2 + ((count % 5) - 2) * 55,
    y: h / 2 + Math.floor(count / 5) * 55,
  };
  if (kind === 'defense') token.rotation = 0;
  boardState.tokens.push(token);
  boardState.tool = 'select';
  if (kind === 'defense') {
    boardState.selectedTokenId = id;
    boardState.selectedStrokeIdx = null;
  }
  syncActiveFrameFromState();
  triggerBoardRender();
}

export function undoBoardAction() {
  if (!boardState.undoStack.length) return;
  boardState.redoStack.push(cloneBoardSnapshot());
  const prev = boardState.undoStack.pop();
  boardState.tokens = prev.tokens;
  boardState.strokes = prev.strokes;
  refreshSvgOnly();
}

export function redoBoardAction() {
  if (!boardState.redoStack.length) return;
  boardState.undoStack.push(cloneBoardSnapshot());
  const next = boardState.redoStack.pop();
  boardState.tokens = next.tokens;
  boardState.strokes = next.strokes;
  refreshSvgOnly();
}

export function clearBoardDrawings() {
  if (!boardState.strokes.length) return;
  pushUndoSnapshot();
  boardState.strokes = [];
  refreshSvgOnly();
  toast('Drawings cleared', 'info');
}

export function newBoardPlay() {
  stopBoardPlay();
  boardState.playName = '';
  boardState.notes = '';
  boardState.tokens = [];
  boardState.strokes = [];
  boardState.frames = [makeFrame([], [], '')];
  boardState.activeFrameIdx = 0;
  boardState.selectedStrokeIdx = null;
  boardState.selectedTokenId = null;
  boardState.activeStroke = null;
  boardState.undoStack = [];
  boardState.redoStack = [];
  toast('Started a new blank play', 'info');
  triggerBoardRender();
}

export function saveBoardPlay() {
  const input = document.getElementById('board-play-name');
  const notesEl = document.getElementById('board-play-notes');
  const name = (input?.value || boardState.playName || '').trim();
  const notes = (notesEl ? notesEl.value : boardState.notes) || '';
  if (!name) {
    toast('Enter a play name before saving', 'error');
    return;
  }
  boardState.playName = name;
  boardState.notes = notes;
  syncActiveFrameFromState();
  const plays = readSavedPlays();
  const entry = {
    id: `play_${Date.now()}`,
    name,
    notes,
    courtMode: boardState.courtMode,
    tokens: JSON.parse(JSON.stringify(boardState.tokens)),
    strokes: JSON.parse(JSON.stringify(boardState.strokes)),
    frames: JSON.parse(JSON.stringify(boardState.frames)),
    updatedAt: new Date().toISOString(),
  };
  const existingIdx = plays.findIndex(p => p.name.toLowerCase() === name.toLowerCase());
  const savedEntry = existingIdx >= 0
    ? { ...plays[existingIdx], ...entry, id: plays[existingIdx].id }
    : entry;
  if (existingIdx >= 0) plays[existingIdx] = savedEntry;
  else plays.unshift(savedEntry);
  writeSavedPlays(plays);
  pushBoardPlayToCloud(savedEntry);
  toast(`Saved play "${name}" (${savedEntry.frames.length} ${savedEntry.frames.length === 1 ? 'part' : 'parts'})`, 'success');
  triggerBoardRender();
}

export function loadBoardPlay(playId) {
  stopBoardPlay();
  const play = readSavedPlays().find(p => p.id === playId);
  if (!play) return;
  pushUndoSnapshot();
  boardState.courtMode = play.courtMode === 'full' ? 'full' : 'half';
  boardState.playName = play.name || '';
  boardState.frames = Array.isArray(play.frames) && play.frames.length
    ? JSON.parse(JSON.stringify(play.frames))
    : [makeFrame(play.tokens || [], play.strokes || [], play.notes || '')];
  loadFrameIntoState(0);
  toast(`Loaded "${play.name}"`, 'info');
  triggerBoardRender();
}

export function deleteBoardPlay(playId) {
  const plays = readSavedPlays().filter(p => p.id !== playId);
  writeSavedPlays(plays);
  deleteBoardPlayFromCloud(playId);
  triggerBoardRender();
}

export function _boardSetPlayName(val) {
  boardState.playName = String(val || '');
}

export function _boardSetPlayNotes(val) {
  boardState.notes = String(val || '');
  syncActiveFrameFromState();
}
