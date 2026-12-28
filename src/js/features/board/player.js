import { iconPause, iconPlay } from '../../../shared/ui/icons.js';
import { toast } from '../../../shared/ui/ui.js';
import { FRAME_DURATION_MS, SPEED_OPTIONS } from './constants.js';
import {
  boardState,
  loadFrameIntoState,
  syncActiveFrameFromState,
  triggerBoardRender,
} from './state.js';
import {
  buildMiniFrameSvg,
  handlesMarkup,
  strokeMarkup,
  tokenMarkup,
} from './svg-renderer.js';

// ============================================================
// STRATEGY BOARD ANIMATION & PLAYBACK
// ============================================================

function _easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2;
}

function _lerpAngle(fromDeg, toDeg, t) {
  const a = Number(fromDeg) || 0;
  const b = Number(toDeg) || 0;
  const delta = ((b - a + 540) % 360) - 180;
  return (((a + delta * t) % 360) + 360) % 360;
}

function _evalQuadBezier(x1, y1, cx, cy, x2, y2, t) {
  const mt = 1 - t;
  return {
    x: mt * mt * x1 + 2 * mt * t * cx + t * t * x2,
    y: mt * mt * y1 + 2 * mt * t * cy + t * t * y2,
  };
}

function _findBestTokenForStroke(stroke, tokens, allowedKinds, usedIds, maxDist = 130) {
  const sx = Number(stroke.x1) || 0;
  const sy = Number(stroke.y1) || 0;
  let best = null;
  let bestDist = maxDist;
  for (const t of tokens) {
    if (!t || !allowedKinds.has(t.kind) || usedIds.has(t.id)) continue;
    const d = Math.hypot((Number(t.x) || 0) - sx, (Number(t.y) || 0) - sy);
    if (d <= bestDist) {
      bestDist = d;
      best = t;
    }
  }
  return best;
}

const PLAYER_PATH_TYPES = new Set(['cut', 'arrow', 'dribble', 'handoff']);
const PLAYER_KINDS = new Set(['offense', 'defense']);
const BALL_KINDS = new Set(['ball']);
const OFFENSE_KINDS = new Set(['offense']);

function _matchTokenPaths(fromTokens = [], fromStrokes = []) {
  const strokes = Array.isArray(fromStrokes) ? fromStrokes : [];
  const usedIds = new Set();
  const pathByTokenId = new Map();

  // 1) Match pass & finishing strokes to nearest unclaimed ball first (shot/pass moves the ball, not the player)
  for (const s of strokes) {
    if (!s || (s.type !== 'pass' && s.type !== 'finishing')) continue;
    const tok = _findBestTokenForStroke(s, fromTokens, BALL_KINDS, usedIds, 140);
    if (tok) {
      usedIds.add(tok.id);
      pathByTokenId.set(tok.id, s);
    }
  }

  // 2) Only if no ball claimed a finishing stroke, let it match the nearest unclaimed offense token
  for (const s of strokes) {
    if (!s || s.type !== 'finishing') continue;
    if ([...pathByTokenId.values()].includes(s)) continue;
    const tok = _findBestTokenForStroke(s, fromTokens, OFFENSE_KINDS, usedIds, 130);
    if (tok) {
      usedIds.add(tok.id);
      pathByTokenId.set(tok.id, s);
    }
  }

  // 3) Match movement strokes to nearest unclaimed offense or defense token
  for (const s of strokes) {
    if (!s || !PLAYER_PATH_TYPES.has(s.type)) continue;
    const tok = _findBestTokenForStroke(s, fromTokens, PLAYER_KINDS, usedIds, 130);
    if (tok) {
      usedIds.add(tok.id);
      pathByTokenId.set(tok.id, s);
    }
  }

  // 4) Attach any unmatched ball near a moving offense carrier
  const carrierByBallId = new Map();
  for (const ball of fromTokens) {
    if (!ball || ball.kind !== 'ball' || pathByTokenId.has(ball.id)) continue;
    let carrier = null;
    let bestDist = 95;
    for (const tok of fromTokens) {
      if (!tok || tok.kind !== 'offense') continue;
      const st = pathByTokenId.get(tok.id);
      if (!st || !['dribble', 'cut', 'arrow'].includes(st.type)) continue;
      const d = Math.hypot((Number(ball.x) || 0) - (Number(tok.x) || 0), (Number(ball.y) || 0) - (Number(tok.y) || 0));
      if (d <= bestDist) {
        bestDist = d;
        carrier = tok;
      }
    }
    if (carrier) {
      carrierByBallId.set(ball.id, carrier);
    }
  }

  return { pathByTokenId, carrierByBallId };
}

export function computeNextFrameTokensFromStrokes(fromTokens = [], fromStrokes = []) {
  const { pathByTokenId, carrierByBallId } = _matchTokenPaths(fromTokens, fromStrokes);
  return fromTokens.map(t => {
    const stroke = pathByTokenId.get(t.id);
    if (stroke) {
      return {
        ...t,
        x: Number(stroke.x2) || 0,
        y: Number(stroke.y2) || 0,
      };
    }
    const carrier = carrierByBallId.get(t.id);
    if (carrier) {
      const cStroke = pathByTokenId.get(carrier.id);
      const offX = (Number(t.x) || 0) - (Number(carrier.x) || 0);
      const offY = (Number(t.y) || 0) - (Number(carrier.y) || 0);
      return {
        ...t,
        x: (Number(cStroke.x2) || 0) + offX,
        y: (Number(cStroke.y2) || 0) + offY,
      };
    }
    return { ...t };
  });
}

export function interpolateBoardTokens(fromTokens = [], toTokens = [], rawProgress = 0, fromStrokes = []) {
  const p = Math.max(0, Math.min(1, Number(rawProgress) || 0));
  const moveT = p <= 0.2 ? 0 : _easeInOutCubic((p - 0.2) / 0.8);
  const toMap = new Map(toTokens.map(t => [t.id, t]));
  const { pathByTokenId, carrierByBallId } = _matchTokenPaths(fromTokens, fromStrokes);

  const evalStroke = (s) => {
    const x1 = Number(s.x1) || 0;
    const y1 = Number(s.y1) || 0;
    const x2 = Number(s.x2) || 0;
    const y2 = Number(s.y2) || 0;
    const cx = typeof s.cx === 'number' ? s.cx : (x1 + x2) / 2;
    const cy = typeof s.cy === 'number' ? s.cy : (y1 + y2) / 2;
    return _evalQuadBezier(x1, y1, cx, cy, x2, y2, moveT);
  };

  const result = [];
  for (const ft of fromTokens) {
    const tt = toMap.get(ft.id);
    const matched = pathByTokenId.get(ft.id);
    if (matched) {
      const pos = evalStroke(matched);
      const next = { ...ft, x: pos.x, y: pos.y };
      if (ft.kind === 'defense' && tt) {
        next.rotation = _lerpAngle(ft.rotation, tt.rotation, moveT);
      }
      result.push(next);
      continue;
    }

    const carrier = carrierByBallId.get(ft.id);
    if (carrier) {
      const cPos = evalStroke(pathByTokenId.get(carrier.id));
      const offX = (Number(ft.x) || 0) - (Number(carrier.x) || 0);
      const offY = (Number(ft.y) || 0) - (Number(carrier.y) || 0);
      result.push({ ...ft, x: cPos.x + offX, y: cPos.y + offY });
      continue;
    }

    if (!tt) {
      result.push({ ...ft });
      continue;
    }
    const next = {
      ...ft,
      x: (Number(ft.x) || 0) + ((Number(tt.x) || 0) - (Number(ft.x) || 0)) * moveT,
      y: (Number(ft.y) || 0) + ((Number(tt.y) || 0) - (Number(ft.y) || 0)) * moveT,
    };
    if (ft.kind === 'defense') {
      next.rotation = _lerpAngle(ft.rotation, tt.rotation, moveT);
    }
    result.push(next);
  }
  return result;
}

function _renderAnimatedFrame(fromIdx, progress) {
  const frames = boardState.frames;
  if (!frames.length) return;
  const toIdx = Math.min(fromIdx + 1, frames.length - 1);
  const fromFrame = frames[fromIdx];
  const toFrame = frames[toIdx];
  const strokes = fromFrame.strokes || [];
  const tokens = interpolateBoardTokens(fromFrame.tokens || [], toFrame.tokens || [], progress, strokes);

  const strokesLayer = document.getElementById('board-strokes-layer');
  const tokensLayer = document.getElementById('board-tokens-layer');
  const handlesLayer = document.getElementById('board-handles-layer');
  if (strokesLayer) strokesLayer.innerHTML = strokes.map((s, idx) => strokeMarkup(s, idx)).join('');
  if (tokensLayer) tokensLayer.innerHTML = tokens.map(t => tokenMarkup(t)).join('');
  if (handlesLayer) handlesLayer.innerHTML = '';

  const notesEl = document.getElementById('board-play-notes');
  if (notesEl && notesEl.value !== (fromFrame.notes || '')) {
    notesEl.value = fromFrame.notes || '';
  }
  const counterEl = document.getElementById('board-frame-counter');
  if (counterEl) {
    counterEl.textContent = `${fromIdx + 1}/${frames.length}`;
  }
}

export function stopBoardPlay() {
  if (boardState.playRafId != null) {
    cancelAnimationFrame(boardState.playRafId);
    boardState.playRafId = null;
  }
  if (boardState.isPlaying) {
    boardState.isPlaying = false;
    loadFrameIntoState(boardState.activeFrameIdx);
    const btn = document.getElementById('board-play-toggle-btn');
    if (btn) {
      btn.innerHTML = `${iconPlay(12)}<span>Play</span>`;
    }
    const strokesLayer = document.getElementById('board-strokes-layer');
    const tokensLayer = document.getElementById('board-tokens-layer');
    const handlesLayer = document.getElementById('board-handles-layer');
    if (strokesLayer && tokensLayer && handlesLayer) {
      strokesLayer.innerHTML = boardState.strokes.map((s, idx) => strokeMarkup(s, idx)).join('');
      tokensLayer.innerHTML = boardState.tokens.map(t => tokenMarkup(t)).join('');
      handlesLayer.innerHTML = handlesMarkup();
      const activeThumb = document.getElementById(`board-frame-thumb-${boardState.activeFrameIdx}`);
      if (activeThumb) {
        activeThumb.innerHTML = buildMiniFrameSvg(boardState.frames[boardState.activeFrameIdx], boardState.courtMode);
      }
    }
  }
}

export function toggleBoardPlay() {
  if (boardState.isPlaying) {
    stopBoardPlay();
    return;
  }
  syncActiveFrameFromState();
  if (boardState.frames.length < 2) {
    toast('Add at least 2 play parts to play animation', 'info');
    return;
  }
  boardState.isPlaying = true;
  boardState.selectedStrokeIdx = null;
  boardState.selectedTokenId = null;
  const btn = document.getElementById('board-play-toggle-btn');
  if (btn) {
    btn.innerHTML = `${iconPause(12)}<span>Pause</span>`;
  }

  let currentIdx = boardState.activeFrameIdx >= boardState.frames.length - 1 ? 0 : boardState.activeFrameIdx;
  let segmentStart = performance.now();

  const tick = (now) => {
    if (!boardState.isPlaying) return;
    const duration = FRAME_DURATION_MS / Math.max(0.25, Number(boardState.playSpeed) || 1);
    const elapsed = now - segmentStart;
    const progress = Math.min(1, elapsed / duration);

    boardState.activeFrameIdx = currentIdx;
    _renderAnimatedFrame(currentIdx, progress);

    if (progress >= 1) {
      if (currentIdx + 1 < boardState.frames.length - 1) {
        currentIdx += 1;
        segmentStart = now;
      } else if (boardState.playLoop) {
        currentIdx = 0;
        segmentStart = now;
      } else {
        boardState.activeFrameIdx = boardState.frames.length - 1;
        stopBoardPlay();
        triggerBoardRender();
        return;
      }
    }
    boardState.playRafId = requestAnimationFrame(tick);
  };

  boardState.playRafId = requestAnimationFrame(tick);
}

export function toggleBoardLoop() {
  boardState.playLoop = !boardState.playLoop;
  const btn = document.getElementById('board-loop-btn');
  if (btn) {
    btn.className = `inline-flex h-8 cursor-pointer items-center justify-center rounded-lg border px-2 text-[11px] font-semibold transition ${boardState.playLoop ? 'border-brand/50 bg-brand/20 text-brand-light' : 'border-border-subtle bg-elevated text-slate-400 hover:text-white'}`;
  }
}

export function cycleBoardSpeed() {
  const curIdx = SPEED_OPTIONS.indexOf(boardState.playSpeed);
  boardState.playSpeed = SPEED_OPTIONS[(curIdx + 1) % SPEED_OPTIONS.length];
  const btn = document.getElementById('board-speed-btn');
  if (btn) btn.textContent = `${boardState.playSpeed}×`;
}
