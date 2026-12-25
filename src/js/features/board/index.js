import {
  iconCheck,
  iconDownload,
  iconEdit,
  iconPlus,
  iconReset,
  iconSave,
  iconTrash,
  iconX,
} from '../../shared/ui/icons.js';
import { UI_FIELD_CLS, escapeHtml, toast } from '../../shared/ui/ui.js';

// ============================================================
// DIGITAL STRATEGY BOARD (#board)
// FIBA Court Geometry: Full = 2800x1500, Half = 1500x1400 (100 units = 1m)
// ============================================================

const PLAYS_STORAGE_KEY = 'ys_strategy_plays_v1';

const COURT_DIMS = {
  half: { w: 1500, h: 1400, aspect: 'aspect-[15/14]' },
  full: { w: 2800, h: 1500, aspect: 'aspect-[28/15]' },
};

const PALETTE = [
  { id: 'white', label: 'White', hex: '#f8fafc' },
  { id: 'amber', label: 'Amber', hex: '#f59e0b' },
  { id: 'blue', label: 'Blue', hex: '#3b82f6' },
  { id: 'emerald', label: 'Emerald', hex: '#10b981' },
  { id: 'rose', label: 'Rose', hex: '#f43f5e' },
];

const TOOLS = [
  { id: 'select', label: 'Move' },
  { id: 'pen', label: 'Pen' },
  { id: 'arrow', label: 'Cut' },
  { id: 'pass', label: 'Pass' },
  { id: 'screen', label: 'Screen' },
  { id: 'erase', label: 'Erase' },
];

const WIDTHS = [
  { id: 6, label: 'Fine' },
  { id: 10, label: 'Med' },
  { id: 16, label: 'Bold' },
];

export function buildPresetTokens(courtMode = 'half', preset = '5out') {
  if (preset === 'empty') return [];

  if (courtMode === 'full') {
    if (preset === 'transition') {
      return [
        { id: 'o1', kind: 'offense', label: '1', x: 750, y: 750 },
        { id: 'o2', kind: 'offense', label: '2', x: 1500, y: 240 },
        { id: 'o3', kind: 'offense', label: '3', x: 1500, y: 1260 },
        { id: 'o4', kind: 'offense', label: '4', x: 1950, y: 520 },
        { id: 'o5', kind: 'offense', label: '5', x: 2150, y: 980 },
        { id: 'd1', kind: 'defense', label: 'X1', x: 1120, y: 750 },
        { id: 'd2', kind: 'defense', label: 'X2', x: 1850, y: 360 },
        { id: 'd3', kind: 'defense', label: 'X3', x: 1850, y: 1140 },
        { id: 'd4', kind: 'defense', label: 'X4', x: 2220, y: 650 },
        { id: 'd5', kind: 'defense', label: 'X5', x: 2360, y: 840 },
        { id: 'b1', kind: 'ball', label: '', x: 810, y: 750 },
      ];
    }
    return [
      { id: 'o1', kind: 'offense', label: '1', x: 1100, y: 750 },
      { id: 'o2', kind: 'offense', label: '2', x: 1650, y: 230 },
      { id: 'o3', kind: 'offense', label: '3', x: 1650, y: 1270 },
      { id: 'o4', kind: 'offense', label: '4', x: 2180, y: 270 },
      { id: 'o5', kind: 'offense', label: '5', x: 2180, y: 1230 },
      { id: 'b1', kind: 'ball', label: '', x: 1160, y: 750 },
    ];
  }

  if (preset === 'horns') {
    return [
      { id: 'o1', kind: 'offense', label: '1', x: 750, y: 420 },
      { id: 'o2', kind: 'offense', label: '2', x: 150, y: 1210 },
      { id: 'o3', kind: 'offense', label: '3', x: 1350, y: 1210 },
      { id: 'o4', kind: 'offense', label: '4', x: 520, y: 740 },
      { id: 'o5', kind: 'offense', label: '5', x: 980, y: 740 },
      { id: 'd1', kind: 'defense', label: 'X1', x: 750, y: 530 },
      { id: 'd2', kind: 'defense', label: 'X2', x: 250, y: 1190 },
      { id: 'd3', kind: 'defense', label: 'X3', x: 1250, y: 1190 },
      { id: 'd4', kind: 'defense', label: 'X4', x: 530, y: 845 },
      { id: 'd5', kind: 'defense', label: 'X5', x: 970, y: 845 },
      { id: 'b1', kind: 'ball', label: '', x: 805, y: 420 },
    ];
  }

  // Default half-court 5-Out
  return [
    { id: 'o1', kind: 'offense', label: '1', x: 750, y: 460 },
    { id: 'o2', kind: 'offense', label: '2', x: 230, y: 760 },
    { id: 'o3', kind: 'offense', label: '3', x: 1270, y: 760 },
    { id: 'o4', kind: 'offense', label: '4', x: 140, y: 1220 },
    { id: 'o5', kind: 'offense', label: '5', x: 1360, y: 1220 },
    { id: 'b1', kind: 'ball', label: '', x: 805, y: 460 },
  ];
}

const _boardState = {
  courtMode: 'half',
  tool: 'pen',
  color: '#f59e0b',
  strokeWidth: 10,
  playName: '',
  tokens: buildPresetTokens('half', '5out'),
  strokes: [],
  undoStack: [],
  redoStack: [],
  activeStroke: null,
  dragTokenId: null,
};

function _cloneBoardSnapshot() {
  return {
    tokens: JSON.parse(JSON.stringify(_boardState.tokens)),
    strokes: JSON.parse(JSON.stringify(_boardState.strokes)),
  };
}

function _pushUndoSnapshot() {
  _boardState.undoStack.push(_cloneBoardSnapshot());
  if (_boardState.undoStack.length > 40) _boardState.undoStack.shift();
  _boardState.redoStack = [];
}

function _readSavedPlays() {
  try {
    const raw = localStorage.getItem(PLAYS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function _writeSavedPlays(plays) {
  try {
    localStorage.setItem(PLAYS_STORAGE_KEY, JSON.stringify(plays));
  } catch {
    toast('Storage full — could not save play locally.', 'error');
  }
}

function _courtLinesMarkup(mode) {
  if (mode === 'full') {
    return `
      <rect x="0" y="0" width="2800" height="1500" fill="#131922" />
      <rect x="2" y="2" width="2796" height="1496" fill="none" stroke="#475569" stroke-width="6" />
      <line x1="1400" y1="0" x2="1400" y2="1500" stroke="#475569" stroke-width="6" />
      <circle cx="1400" cy="750" r="180" fill="none" stroke="#475569" stroke-width="6" />
      <circle cx="1400" cy="750" r="18" fill="rgba(59,130,246,0.25)" />
      <!-- Left Paint & 3pt -->
      <rect x="0" y="505" width="580" height="490" fill="rgba(59,130,246,0.08)" stroke="#475569" stroke-width="6" />
      <path d="M 580 570 A 180 180 0 0 1 580 930" fill="none" stroke="#475569" stroke-width="6" />
      <path d="M 580 570 A 180 180 0 0 0 580 930" fill="none" stroke="#475569" stroke-width="5" stroke-dasharray="22 22" />
      <path d="M 0 90 L 299 90 A 675 675 0 0 1 299 1410 L 0 1410" fill="none" stroke="#64748b" stroke-width="6" />
      <path d="M 120 625 L 157.5 625 A 125 125 0 0 1 157.5 875 L 120 875" fill="none" stroke="#475569" stroke-width="5" />
      <line x1="120" y1="660" x2="120" y2="840" stroke="#cbd5e1" stroke-width="9" />
      <circle cx="157.5" cy="750" r="22.5" fill="none" stroke="#f59e0b" stroke-width="8" />
      <!-- Right Paint & 3pt -->
      <rect x="2220" y="505" width="580" height="490" fill="rgba(244,63,94,0.07)" stroke="#475569" stroke-width="6" />
      <path d="M 2220 570 A 180 180 0 0 0 2220 930" fill="none" stroke="#475569" stroke-width="6" />
      <path d="M 2220 570 A 180 180 0 0 1 2220 930" fill="none" stroke="#475569" stroke-width="5" stroke-dasharray="22 22" />
      <path d="M 2800 90 L 2501 90 A 675 675 0 0 0 2501 1410 L 2800 1410" fill="none" stroke="#64748b" stroke-width="6" />
      <path d="M 2680 625 L 2642.5 625 A 125 125 0 0 0 2642.5 875 L 2680 875" fill="none" stroke="#475569" stroke-width="5" />
      <line x1="2680" y1="660" x2="2680" y2="840" stroke="#cbd5e1" stroke-width="9" />
      <circle cx="2642.5" cy="750" r="22.5" fill="none" stroke="#f59e0b" stroke-width="8" />
    `;
  }

  // Half court FIBA (1500x1400, basket at bottom center x=750, y=1242.5)
  return `
    <rect x="0" y="0" width="1500" height="1400" fill="#131922" />
    <rect x="2" y="2" width="1496" height="1396" fill="none" stroke="#475569" stroke-width="6" />
    <!-- Half-court circle -->
    <path d="M 570 0 A 180 180 0 0 0 930 0" fill="none" stroke="#475569" stroke-width="6" />
    <!-- Key / Paint -->
    <rect x="505" y="820" width="490" height="580" fill="rgba(59,130,246,0.08)" stroke="#475569" stroke-width="6" />
    <path d="M 570 820 A 180 180 0 0 1 930 820" fill="none" stroke="#475569" stroke-width="6" />
    <path d="M 570 820 A 180 180 0 0 0 930 820" fill="none" stroke="#475569" stroke-width="5" stroke-dasharray="20 20" />
    <!-- 3-point arc -->
    <path d="M 90 1400 L 90 1101 A 675 675 0 0 1 1410 1101 L 1410 1400" fill="none" stroke="#64748b" stroke-width="6" />
    <!-- Restricted area -->
    <path d="M 625 1280 L 625 1242.5 A 125 125 0 0 1 875 1242.5 L 875 1280" fill="none" stroke="#475569" stroke-width="5" />
    <!-- Backboard & Rim -->
    <line x1="660" y1="1280" x2="840" y2="1280" stroke="#cbd5e1" stroke-width="9" />
    <circle cx="750" cy="1242.5" r="22.5" fill="none" stroke="#f59e0b" stroke-width="8" />
  `;
}

function _arrowHeadPoints(x1, y1, x2, y2, size = 34) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const a1 = angle - Math.PI / 6;
  const a2 = angle + Math.PI / 6;
  const p1x = (x2 - size * Math.cos(a1)).toFixed(1);
  const p1y = (y2 - size * Math.sin(a1)).toFixed(1);
  const p2x = (x2 - size * Math.cos(a2)).toFixed(1);
  const p2y = (y2 - size * Math.sin(a2)).toFixed(1);
  return `${p1x},${p1y} ${x2.toFixed(1)},${y2.toFixed(1)} ${p2x},${p2y}`;
}

function _screenBarCoords(x1, y1, x2, y2, halfLen = 40) {
  const angle = Math.atan2(y2 - y1, x2 - x1) + Math.PI / 2;
  const dx = Math.cos(angle) * halfLen;
  const dy = Math.sin(angle) * halfLen;
  return {
    bx1: (x2 - dx).toFixed(1),
    by1: (y2 - dy).toFixed(1),
    bx2: (x2 + dx).toFixed(1),
    by2: (y2 + dy).toFixed(1),
  };
}

function _strokeMarkup(s, idx) {
  const col = s.color || '#f59e0b';
  const w = Number(s.width) || 10;
  const eraserAttr = _boardState.tool === 'erase'
    ? `data-stroke-idx="${idx}" style="cursor:pointer"`
    : `data-stroke-idx="${idx}"`;

  if (s.type === 'pen' && Array.isArray(s.points) && s.points.length > 0) {
    const pts = s.points.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    return `<polyline ${eraserAttr} points="${pts}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" />`;
  }

  const x1 = Number(s.x1) || 0;
  const y1 = Number(s.y1) || 0;
  const x2 = Number(s.x2) || 0;
  const y2 = Number(s.y2) || 0;
  if (Math.hypot(x2 - x1, y2 - y1) < 5) return '';

  if (s.type === 'arrow') {
    const head = _arrowHeadPoints(x1, y1, x2, y2, Math.max(28, w * 3.1));
    return `<g ${eraserAttr}>
      <line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${col}" stroke-width="${w}" stroke-linecap="round" />
      <polyline points="${head}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" />
    </g>`;
  }

  if (s.type === 'pass') {
    const head = _arrowHeadPoints(x1, y1, x2, y2, Math.max(26, w * 2.9));
    return `<g ${eraserAttr}>
      <line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${col}" stroke-width="${w}" stroke-dasharray="26 20" stroke-linecap="round" />
      <polyline points="${head}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" />
    </g>`;
  }

  if (s.type === 'screen') {
    const { bx1, by1, bx2, by2 } = _screenBarCoords(x1, y1, x2, y2, Math.max(36, w * 4));
    return `<g ${eraserAttr}>
      <line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${col}" stroke-width="${w}" stroke-linecap="round" />
      <line x1="${bx1}" y1="${by1}" x2="${bx2}" y2="${by2}" stroke="${col}" stroke-width="${w + 3}" stroke-linecap="round" />
    </g>`;
  }

  return '';
}

function _tokenMarkup(t) {
  const cursor = _boardState.tool === 'select' ? 'grab' : 'default';
  const x = Number(t.x) || 0;
  const y = Number(t.y) || 0;

  if (t.kind === 'ball') {
    return `<g data-token-id="${escapeHtml(t.id)}" style="cursor:${cursor}" transform="translate(${x.toFixed(1)}, ${y.toFixed(1)})">
      <circle r="24" fill="#ea580c" stroke="#1e293b" stroke-width="5" />
      <path d="M -24 0 H 24 M 0 -24 V 24" stroke="#431407" stroke-width="3" fill="none" />
    </g>`;
  }

  if (t.kind === 'cone') {
    return `<g data-token-id="${escapeHtml(t.id)}" style="cursor:${cursor}" transform="translate(${x.toFixed(1)}, ${y.toFixed(1)})">
      <polygon points="0,-28 26,22 -26,22" fill="#f59e0b" stroke="#0f172a" stroke-width="5" stroke-linejoin="round" />
      <line x1="-13" y1="2" x2="13" y2="2" stroke="#fef3c7" stroke-width="5" stroke-linecap="round" />
    </g>`;
  }

  const isDefense = t.kind === 'defense';
  const fill = isDefense ? '#be123c' : '#2563eb';
  const stroke = isDefense ? '#fda4af' : '#93c5fd';
  return `<g data-token-id="${escapeHtml(t.id)}" style="cursor:${cursor}" transform="translate(${x.toFixed(1)}, ${y.toFixed(1)})">
    <circle r="40" fill="${fill}" stroke="${stroke}" stroke-width="6" />
    <text x="0" y="13" text-anchor="middle" fill="#ffffff" font-family="system-ui, sans-serif" font-size="34" font-weight="800" style="pointer-events:none;user-select:none">${escapeHtml(t.label)}</text>
  </g>`;
}

function _buildBoardSvgMarkup(mode = _boardState.courtMode) {
  const { w, h } = COURT_DIMS[mode] || COURT_DIMS.half;
  const allStrokes = _boardState.activeStroke
    ? [..._boardState.strokes, _boardState.activeStroke]
    : _boardState.strokes;
  const strokesSvg = allStrokes.map((s, idx) => _strokeMarkup(s, idx)).join('');
  const tokensSvg = _boardState.tokens.map(t => _tokenMarkup(t)).join('');
  return `<svg id="strategy-board-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" class="block h-full w-full touch-none select-none" preserveAspectRatio="xMidYMid meet">
    ${_courtLinesMarkup(mode)}
    <g id="board-strokes-layer">${strokesSvg}</g>
    <g id="board-tokens-layer">${tokensSvg}</g>
  </svg>`;
}

function _refreshSvgOnly() {
  const wrap = document.getElementById('board-canvas-wrap');
  if (!wrap) return;
  wrap.innerHTML = _buildBoardSvgMarkup(_boardState.courtMode);
  _bindBoardCanvasEvents();
}

function _svgCoordsFromEvent(svg, evt) {
  const rect = svg.getBoundingClientRect();
  const { w, h } = COURT_DIMS[_boardState.courtMode] || COURT_DIMS.half;
  const x = ((evt.clientX - rect.left) / Math.max(rect.width, 1)) * w;
  const y = ((evt.clientY - rect.top) / Math.max(rect.height, 1)) * h;
  return {
    x: Math.max(0, Math.min(w, x)),
    y: Math.max(0, Math.min(h, y)),
  };
}

function _bindBoardCanvasEvents() {
  const svg = document.getElementById('strategy-board-svg');
  if (!svg || svg._boardBound) return;
  svg._boardBound = true;

  svg.addEventListener('pointerdown', evt => {
    const pt = _svgCoordsFromEvent(svg, evt);

    if (_boardState.tool === 'erase') {
      const strokeEl = evt.target?.closest?.('[data-stroke-idx]');
      if (!strokeEl) return;
      const idx = Number(strokeEl.getAttribute('data-stroke-idx'));
      if (Number.isInteger(idx) && idx >= 0 && idx < _boardState.strokes.length) {
        _pushUndoSnapshot();
        _boardState.strokes.splice(idx, 1);
        _refreshSvgOnly();
      }
      return;
    }

    if (_boardState.tool === 'select') {
      const tokenEl = evt.target?.closest?.('[data-token-id]');
      if (!tokenEl) return;
      _pushUndoSnapshot();
      _boardState.dragTokenId = tokenEl.getAttribute('data-token-id');
      svg.setPointerCapture?.(evt.pointerId);
      return;
    }

    _pushUndoSnapshot();
    svg.setPointerCapture?.(evt.pointerId);
    if (_boardState.tool === 'pen') {
      _boardState.activeStroke = {
        type: 'pen',
        color: _boardState.color,
        width: _boardState.strokeWidth,
        points: [pt],
      };
    } else {
      _boardState.activeStroke = {
        type: _boardState.tool,
        color: _boardState.color,
        width: _boardState.strokeWidth,
        x1: pt.x,
        y1: pt.y,
        x2: pt.x,
        y2: pt.y,
      };
    }
    _refreshSvgOnly();
  });

  svg.addEventListener('pointermove', evt => {
    if (_boardState.dragTokenId) {
      const token = _boardState.tokens.find(t => t.id === _boardState.dragTokenId);
      if (!token) return;
      const pt = _svgCoordsFromEvent(svg, evt);
      token.x = pt.x;
      token.y = pt.y;
      _refreshSvgOnly();
      return;
    }

    if (!_boardState.activeStroke) return;
    const pt = _svgCoordsFromEvent(svg, evt);
    if (_boardState.activeStroke.type === 'pen') {
      const pts = _boardState.activeStroke.points;
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 8) {
        pts.push(pt);
        _refreshSvgOnly();
      }
    } else {
      _boardState.activeStroke.x2 = pt.x;
      _boardState.activeStroke.y2 = pt.y;
      _refreshSvgOnly();
    }
  });

  const finishPointer = () => {
    if (_boardState.dragTokenId) {
      _boardState.dragTokenId = null;
      _refreshSvgOnly();
      return;
    }
    if (_boardState.activeStroke) {
      const s = _boardState.activeStroke;
      const keep = s.type === 'pen'
        ? (s.points?.length || 0) >= 2
        : Math.hypot((s.x2 || 0) - (s.x1 || 0), (s.y2 || 0) - (s.y1 || 0)) >= 12;
      if (keep) _boardState.strokes.push(s);
      _boardState.activeStroke = null;
      _refreshSvgOnly();
    }
  };

  svg.addEventListener('pointerup', finishPointer);
  svg.addEventListener('pointercancel', finishPointer);
}

function setBoardCourtMode(mode) {
  const next = mode === 'full' ? 'full' : 'half';
  if (_boardState.courtMode === next) return;
  _pushUndoSnapshot();
  _boardState.courtMode = next;
  _boardState.strokes = [];
  _boardState.tokens = buildPresetTokens(next, next === 'full' ? 'transition' : '5out');
  renderBoardPage();
}

function setBoardTool(tool) {
  if (!TOOLS.some(t => t.id === tool)) return;
  _boardState.tool = tool;
  renderBoardPage();
}

function setBoardColor(hex) {
  _boardState.color = hex;
  if (_boardState.tool === 'select' || _boardState.tool === 'erase') {
    _boardState.tool = 'pen';
  }
  renderBoardPage();
}

function setBoardWidth(width) {
  _boardState.strokeWidth = Number(width) || 10;
  renderBoardPage();
}

function applyBoardPreset(preset) {
  _pushUndoSnapshot();
  _boardState.tokens = buildPresetTokens(_boardState.courtMode, preset);
  renderBoardPage();
}

function addBoardToken(kind) {
  _pushUndoSnapshot();
  const { w, h } = COURT_DIMS[_boardState.courtMode] || COURT_DIMS.half;
  const count = _boardState.tokens.filter(t => t.kind === kind).length;
  const id = `${kind}_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const label = kind === 'offense'
    ? String(count + 1)
    : kind === 'defense'
      ? `X${count + 1}`
      : '';
  _boardState.tokens.push({
    id,
    kind,
    label,
    x: w / 2 + ((count % 5) - 2) * 55,
    y: h / 2 + Math.floor(count / 5) * 55,
  });
  _boardState.tool = 'select';
  renderBoardPage();
}

function undoBoardAction() {
  if (!_boardState.undoStack.length) return;
  _boardState.redoStack.push(_cloneBoardSnapshot());
  const prev = _boardState.undoStack.pop();
  _boardState.tokens = prev.tokens;
  _boardState.strokes = prev.strokes;
  _refreshSvgOnly();
}

function redoBoardAction() {
  if (!_boardState.redoStack.length) return;
  _boardState.undoStack.push(_cloneBoardSnapshot());
  const next = _boardState.redoStack.pop();
  _boardState.tokens = next.tokens;
  _boardState.strokes = next.strokes;
  _refreshSvgOnly();
}

function clearBoardDrawings() {
  if (!_boardState.strokes.length) return;
  _pushUndoSnapshot();
  _boardState.strokes = [];
  _refreshSvgOnly();
  toast('Drawings cleared', 'info');
}

function saveBoardPlay() {
  const input = document.getElementById('board-play-name');
  const name = (input?.value || _boardState.playName || '').trim();
  if (!name) {
    toast('Enter a play name before saving', 'error');
    return;
  }
  _boardState.playName = name;
  const plays = _readSavedPlays();
  const entry = {
    id: `play_${Date.now()}`,
    name,
    courtMode: _boardState.courtMode,
    tokens: JSON.parse(JSON.stringify(_boardState.tokens)),
    strokes: JSON.parse(JSON.stringify(_boardState.strokes)),
    updatedAt: new Date().toISOString(),
  };
  const existingIdx = plays.findIndex(p => p.name.toLowerCase() === name.toLowerCase());
  if (existingIdx >= 0) plays[existingIdx] = { ...plays[existingIdx], ...entry, id: plays[existingIdx].id };
  else plays.unshift(entry);
  _writeSavedPlays(plays);
  toast(`Saved play "${name}"`, 'success');
  renderBoardPage();
}

function loadBoardPlay(playId) {
  const play = _readSavedPlays().find(p => p.id === playId);
  if (!play) return;
  _pushUndoSnapshot();
  _boardState.courtMode = play.courtMode === 'full' ? 'full' : 'half';
  _boardState.playName = play.name || '';
  _boardState.tokens = Array.isArray(play.tokens) ? JSON.parse(JSON.stringify(play.tokens)) : [];
  _boardState.strokes = Array.isArray(play.strokes) ? JSON.parse(JSON.stringify(play.strokes)) : [];
  toast(`Loaded "${play.name}"`, 'info');
  renderBoardPage();
}

function deleteBoardPlay(playId) {
  const plays = _readSavedPlays().filter(p => p.id !== playId);
  _writeSavedPlays(plays);
  renderBoardPage();
}

function exportBoardPng() {
  const svg = document.getElementById('strategy-board-svg');
  if (!svg) return;
  const { w, h } = COURT_DIMS[_boardState.courtMode] || COURT_DIMS.half;
  const serializer = new XMLSerializer();
  const svgStr = serializer.serializeToString(svg);
  const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#0f1115';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const safeName = (_boardState.playName || 'strategy-board')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      const a = document.createElement('a');
      a.download = `${safeName || 'strategy-board'}.png`;
      a.href = canvas.toDataURL('image/png');
      a.click();
      toast('Strategy board exported as PNG', 'success');
    }
    URL.revokeObjectURL(url);
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    toast('Failed to export PNG image', 'error');
  };
  img.src = url;
}

export async function renderBoardPage() {
  const content = document.getElementById('content');
  if (!content) return;
  const plays = _readSavedPlays();
  const { aspect } = COURT_DIMS[_boardState.courtMode] || COURT_DIMS.half;

  const toolBtnCls = active =>
    `inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition ${active
      ? 'border-brand/50 bg-brand text-white'
      : 'border-border-subtle bg-elevated text-slate-300 hover:bg-card hover:text-white'}`;

  content.innerHTML = `
  <div class="flex flex-col gap-4">
    <section class="rounded-xl border border-border-subtle bg-surface p-4 sm:px-5 sm:py-4">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div class="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">OVERVIEW · STRATEGY BOARD</div>
          <h1 class="mt-0.5 text-lg font-extrabold tracking-tight text-white sm:text-xl">Digital Strategy Board</h1>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <div class="inline-flex rounded-lg border border-border-subtle bg-elevated p-0.5">
            <button type="button" class="cursor-pointer rounded-md px-3 py-1 text-xs font-semibold transition ${_boardState.courtMode === 'half' ? 'bg-brand text-white' : 'text-slate-400 hover:text-white'}" onclick="setBoardCourtMode('half')">Half Court</button>
            <button type="button" class="cursor-pointer rounded-md px-3 py-1 text-xs font-semibold transition ${_boardState.courtMode === 'full' ? 'bg-brand text-white' : 'text-slate-400 hover:text-white'}" onclick="setBoardCourtMode('full')">Full Court</button>
          </div>
          <button type="button" class="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-elevated px-3 text-xs font-semibold text-slate-100 transition hover:bg-card" onclick="exportBoardPng()">
            ${iconDownload(13)}<span>Export PNG</span>
          </button>
        </div>
      </div>

      <div class="mt-3 flex flex-wrap items-center justify-between gap-2.5 border-t border-border-subtle/80 pt-3">
        <div class="flex flex-wrap items-center gap-1.5">
          ${TOOLS.map(t => `<button type="button" class="${toolBtnCls(_boardState.tool === t.id)}" onclick="setBoardTool('${t.id}')">${t.id === 'pen' ? iconEdit(12) : ''}${t.id === 'erase' ? iconX(12) : ''}<span>${t.label}</span></button>`).join('')}
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <div class="flex items-center gap-1 rounded-lg border border-border-subtle bg-elevated px-2 py-1">
            ${PALETTE.map(c => `<button type="button" class="h-5 w-5 cursor-pointer rounded-full border-2 transition ${_boardState.color === c.hex ? 'border-white scale-110' : 'border-transparent opacity-80 hover:opacity-100'}" style="background:${c.hex}" title="${c.label}" aria-label="${c.label} color" onclick="setBoardColor('${c.hex}')"></button>`).join('')}
          </div>
          <div class="flex items-center gap-1 rounded-lg border border-border-subtle bg-elevated p-0.5">
            ${WIDTHS.map(w => `<button type="button" class="cursor-pointer rounded-md px-2 py-1 text-[11px] font-semibold transition ${_boardState.strokeWidth === w.id ? 'bg-slate-600 text-white' : 'text-slate-400 hover:text-white'}" onclick="setBoardWidth(${w.id})">${w.label}</button>`).join('')}
          </div>
          <div class="flex items-center gap-1">
            <button type="button" class="${toolBtnCls(false)}" onclick="undoBoardAction()" title="Undo">${iconReset(12)}<span>Undo</span></button>
            <button type="button" class="${toolBtnCls(false)}" onclick="redoBoardAction()" title="Redo"><span>Redo</span></button>
            <button type="button" class="${toolBtnCls(false)}" onclick="clearBoardDrawings()" title="Clear drawings">${iconTrash(12)}<span>Clear</span></button>
          </div>
        </div>
      </div>

      <div class="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle/50 pt-2.5">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase mr-1">Add</span>
          <button type="button" class="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-blue-500/40 bg-blue-500/15 px-2.5 text-[11px] font-semibold text-blue-300 hover:bg-blue-500/25" onclick="addBoardToken('offense')">${iconPlus(11)}<span>Offense</span></button>
          <button type="button" class="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/15 px-2.5 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/25" onclick="addBoardToken('defense')">${iconPlus(11)}<span>Defense</span></button>
          <button type="button" class="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-orange-500/40 bg-orange-500/15 px-2.5 text-[11px] font-semibold text-orange-300 hover:bg-orange-500/25" onclick="addBoardToken('ball')">${iconPlus(11)}<span>Ball</span></button>
          <button type="button" class="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 px-2.5 text-[11px] font-semibold text-amber-court hover:bg-amber-500/25" onclick="addBoardToken('cone')">${iconPlus(11)}<span>Cone</span></button>
        </div>
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase mr-1">Formation</span>
          ${_boardState.courtMode === 'half' ? `
            <button type="button" class="h-7 cursor-pointer rounded-md border border-border-subtle bg-elevated px-2.5 text-[11px] font-semibold text-slate-300 hover:text-white" onclick="applyBoardPreset('5out')">5-Out</button>
            <button type="button" class="h-7 cursor-pointer rounded-md border border-border-subtle bg-elevated px-2.5 text-[11px] font-semibold text-slate-300 hover:text-white" onclick="applyBoardPreset('horns')">Horns</button>
          ` : `
            <button type="button" class="h-7 cursor-pointer rounded-md border border-border-subtle bg-elevated px-2.5 text-[11px] font-semibold text-slate-300 hover:text-white" onclick="applyBoardPreset('transition')">Transition</button>
          `}
          <button type="button" class="h-7 cursor-pointer rounded-md border border-border-subtle bg-elevated px-2.5 text-[11px] font-semibold text-slate-300 hover:text-white" onclick="applyBoardPreset('empty')">Empty</button>
        </div>
      </div>
    </section>

    <div class="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_280px]">
      <section class="rounded-2xl border border-border-subtle bg-surface p-3 sm:p-4">
        <div id="board-canvas-wrap" class="relative mx-auto w-full ${aspect} max-h-[700px] overflow-hidden rounded-xl border border-border-subtle bg-[#0f1115]">
          ${_buildBoardSvgMarkup(_boardState.courtMode)}
        </div>
        <div class="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <span>Active tool: <strong class="text-slate-200 uppercase">${escapeHtml(_boardState.tool)}</strong> — Use <strong>Move</strong> to drag players, <strong>Pen/Cut/Pass/Screen</strong> to diagram plays.</span>
          <span>FIBA ${_boardState.courtMode === 'full' ? '28m × 15m' : '15m × 14m'}</span>
        </div>
      </section>

      <aside class="flex flex-col gap-3 rounded-2xl border border-border-subtle bg-surface p-4">
        <div>
          <div class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">Save Playbook</div>
          <div class="mt-2 flex flex-col gap-2">
            <input id="board-play-name" class="${UI_FIELD_CLS} h-9 text-[13px]" placeholder="e.g. Horns Flare Exit" value="${escapeHtml(_boardState.playName)}" oninput="window._boardSetPlayName(this.value)">
            <button type="button" class="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-brand px-3 text-xs font-semibold text-white transition hover:bg-blue-500" onclick="saveBoardPlay()">
              ${iconSave(13)}<span>Save Play</span>
            </button>
          </div>
        </div>

        <div class="border-t border-border-subtle pt-3">
          <div class="mb-2 flex items-center justify-between">
            <span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">Saved Plays (${plays.length})</span>
          </div>
          ${plays.length === 0
            ? `<div class="rounded-lg border border-dashed border-border-subtle bg-elevated/50 px-3 py-5 text-center text-xs text-slate-400">No saved plays yet. Draw a diagram and click Save Play.</div>`
            : `<div class="flex max-h-[380px] flex-col gap-2 overflow-y-auto pr-0.5">
                ${plays.map(p => `
                  <div class="flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-elevated px-2.5 py-2">
                    <button type="button" class="min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-left" onclick="loadBoardPlay('${escapeHtml(p.id)}')">
                      <div class="truncate text-xs font-semibold text-slate-100">${escapeHtml(p.name)}</div>
                      <div class="text-[10px] text-slate-400 uppercase">${p.courtMode === 'full' ? 'Full Court' : 'Half Court'} · ${(p.strokes || []).length} lines</div>
                    </button>
                    <button type="button" class="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-border-subtle bg-card text-slate-400 transition hover:text-rose-400" title="Delete play" onclick="deleteBoardPlay('${escapeHtml(p.id)}')">${iconX(12)}</button>
                  </div>
                `).join('')}
              </div>`}
        </div>
        <div class="mt-auto rounded-lg border border-border-subtle bg-elevated/60 px-3 py-2 text-[11px] text-slate-400">
          ${iconCheck(11)} Plays are saved locally in this browser for instant offline access.
        </div>
      </aside>
    </div>
  </div>`;

  _bindBoardCanvasEvents();
}

function _boardSetPlayName(val) {
  _boardState.playName = String(val || '');
}

if (typeof window !== 'undefined') {
  Object.assign(window, {
    renderBoardPage,
    setBoardCourtMode,
    setBoardTool,
    setBoardColor,
    setBoardWidth,
    applyBoardPreset,
    addBoardToken,
    undoBoardAction,
    redoBoardAction,
    clearBoardDrawings,
    saveBoardPlay,
    loadBoardPlay,
    deleteBoardPlay,
    exportBoardPng,
    _boardSetPlayName,
  });
}
