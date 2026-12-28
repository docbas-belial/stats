import { escapeHtml } from '../../../shared/ui/ui.js';
import { sampleDribbleWavePoints } from '../video-analysis/telestrator/constants.js';
import { COURT_DIMS } from './constants.js';
import { boardState } from './state.js';

// ============================================================
// STRATEGY BOARD SVG RENDERER
// ============================================================

export function courtLinesMarkup(mode) {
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

function _buildFilledArrowHead(fromX, fromY, toX, toY, headLen = 36, headWidth = 22) {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const len = Math.hypot(dx, dy);
  if (len < 1) return '';
  const ux = dx / len;
  const uy = dy / len;
  const bx = toX - ux * headLen;
  const by = toY - uy * headLen;
  const px = -uy * headWidth;
  const py = ux * headWidth;
  return `${toX.toFixed(1)},${toY.toFixed(1)} ${(bx + px).toFixed(1)},${(by + py).toFixed(1)} ${(bx - px).toFixed(1)},${(by - py).toFixed(1)}`;
}

function _getCurveControl(s) {
  if (typeof s.cx === 'number' && typeof s.cy === 'number') {
    return { cx: s.cx, cy: s.cy };
  }
  return {
    cx: ((Number(s.x1) || 0) + (Number(s.x2) || 0)) / 2,
    cy: ((Number(s.y1) || 0) + (Number(s.y2) || 0)) / 2,
  };
}

export function strokeMarkup(s, idx) {
  const col = s.color || '#f59e0b';
  const w = Number(s.width) || 10;
  const scale = w / 6;
  const clickable = boardState.tool === 'erase' || boardState.tool === 'select';
  const strokeAttr = clickable
    ? `data-stroke-idx="${idx}" style="cursor:pointer"`
    : `data-stroke-idx="${idx}"`;

  // Legacy freehand pen support for previously saved plays
  if (s.type === 'pen' && Array.isArray(s.points) && s.points.length > 0) {
    const pts = s.points.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    return `<polyline ${strokeAttr} points="${pts}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" />`;
  }

  const x1 = Number(s.x1) || 0;
  const y1 = Number(s.y1) || 0;
  const x2 = Number(s.x2) || 0;
  const y2 = Number(s.y2) || 0;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 6) return '';

  const hasCurve = typeof s.cx === 'number' && typeof s.cy === 'number';
  const ctrlX = hasCurve ? s.cx : (x1 + x2) / 2;
  const ctrlY = hasCurve ? s.cy : (y1 + y2) / 2;

  const tanDx = x2 - ctrlX;
  const tanDy = y2 - ctrlY;
  const tanLen = Math.hypot(tanDx, tanDy);
  const ux = tanLen > 1 ? tanDx / tanLen : dx / len;
  const uy = tanLen > 1 ? tanDy / tanLen : dy / len;
  const nx = -uy;
  const ny = ux;

  const pathD = hasCurve
    ? `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`
    : `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  const hitPad = `<path d="${pathD}" fill="none" stroke="transparent" stroke-width="${Math.max(30, w * 3.2)}" stroke-linecap="round" />`;

  if (s.type === 'screen') {
    const barHalf = Math.max(36, 24 * scale);
    const bx1 = x2 + nx * barHalf;
    const by1 = y2 + ny * barHalf;
    const bx2 = x2 - nx * barHalf;
    const by2 = y2 - ny * barHalf;
    return `<g ${strokeAttr} stroke="${col}" stroke-linecap="round" stroke-linejoin="round">
      ${hitPad}
      <line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke-width="${w}" />
      <line x1="${bx1.toFixed(1)}" y1="${by1.toFixed(1)}" x2="${bx2.toFixed(1)}" y2="${by2.toFixed(1)}" stroke-width="${w + 3}" />
    </g>`;
  }

  if (s.type === 'handoff') {
    const barHalf = Math.max(28, 19 * scale);
    const tick = (dist) => {
      const cx = x2 - ux * dist;
      const cy = y2 - uy * dist;
      return `<line x1="${(cx + nx * barHalf).toFixed(1)}" y1="${(cy + ny * barHalf).toFixed(1)}" x2="${(cx - nx * barHalf).toFixed(1)}" y2="${(cy - ny * barHalf).toFixed(1)}" stroke-width="${w}" />`;
    };
    return `<g ${strokeAttr} stroke="${col}" fill="none" stroke-linecap="round" stroke-linejoin="round">
      ${hitPad}
      <path d="${pathD}" stroke-width="${w}" />
      ${tick(Math.max(16, 12 * scale))}
      ${tick(Math.max(38, 28 * scale))}
    </g>`;
  }

  if (s.type === 'dribble') {
    const waveScale = Math.max(1.3, 1.55 * (w / 10));
    const pts = sampleDribbleWavePoints(x1, y1, ctrlX, ctrlY, x2, y2, waveScale);
    const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const headLen = Math.max(34, 24 * scale);
    const headW = Math.max(22, 15 * scale);
    const headPts = _buildFilledArrowHead(ctrlX, ctrlY, x2, y2, headLen, headW);
    return `<g ${strokeAttr}>
      ${hitPad}
      <path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" />
      <polygon points="${headPts}" fill="${col}" />
    </g>`;
  }

  if (s.type === 'finishing') {
    const startDx = ctrlX - x1;
    const startDy = ctrlY - y1;
    const startLen = Math.hypot(startDx, startDy);
    const sUx = startLen > 1 ? startDx / startLen : ux;
    const sUy = startLen > 1 ? startDy / startLen : uy;
    const sNx = -sUy;
    const sNy = sUx;

    const gap = Math.max(8, 6 * scale);
    const headLen = Math.max(40, 28 * scale);
    const headW = Math.max(26, 18 * scale);
    const shaftEndX = x2 - ux * (headLen * 0.72);
    const shaftEndY = y2 - uy * (headLen * 0.72);
    const headPts = _buildFilledArrowHead(ctrlX, ctrlY, x2, y2, headLen, headW);
    const rail = (sign) => {
      const sx = x1 + sNx * gap * sign;
      const sy = y1 + sNy * gap * sign;
      const ex = shaftEndX + nx * gap * sign;
      const ey = shaftEndY + ny * gap * sign;
      if (hasCurve) {
        const cxOff = ctrlX + ((sNx + nx) / 2) * gap * sign;
        const cyOff = ctrlY + ((sNy + ny) / 2) * gap * sign;
        return `<path d="M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cxOff.toFixed(1)} ${cyOff.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}" fill="none" stroke="${col}" stroke-width="${Math.max(5, w * 0.75)}" stroke-linecap="round" />`;
      }
      return `<line x1="${sx.toFixed(1)}" y1="${sy.toFixed(1)}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}" stroke="${col}" stroke-width="${Math.max(5, w * 0.75)}" stroke-linecap="round" />`;
    };
    return `<g ${strokeAttr}>
      ${hitPad}
      ${rail(1)}
      ${rail(-1)}
      <polygon points="${headPts}" fill="${col}" />
    </g>`;
  }

  // 'cut' (legacy 'arrow') or 'pass' — supports quadratic curve
  const headLen = Math.max(34, 24 * scale);
  const headW = Math.max(22, 15 * scale);
  const shaftEndX = x2 - ux * (headLen * 0.72);
  const shaftEndY = y2 - uy * (headLen * 0.72);
  const shaftD = hasCurve
    ? `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${shaftEndX.toFixed(1)} ${shaftEndY.toFixed(1)}`
    : `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${shaftEndX.toFixed(1)} ${shaftEndY.toFixed(1)}`;
  const headPts = _buildFilledArrowHead(ctrlX, ctrlY, x2, y2, headLen, headW);
  const dashAttr = s.type === 'pass' ? 'stroke-dasharray="28 20"' : '';
  return `<g ${strokeAttr}>
    ${hitPad}
    <path d="${shaftD}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" ${dashAttr} />
    <polygon points="${headPts}" fill="${col}" />
  </g>`;
}

export function handlesMarkup() {
  if (boardState.tool !== 'select') return '';

  // Defense token 360-degree rotation handle
  if (boardState.selectedTokenId) {
    const t = boardState.tokens.find(tok => tok.id === boardState.selectedTokenId);
    if (t && t.kind === 'defense') {
      const rot = Number(t.rotation) || 0;
      const rad = ((rot - 90) * Math.PI) / 180;
      const dist = 56;
      const hx = t.x + Math.cos(rad) * dist;
      const hy = t.y + Math.sin(rad) * dist;
      return `<g>
        <line x1="${t.x.toFixed(1)}" y1="${t.y.toFixed(1)}" x2="${hx.toFixed(1)}" y2="${hy.toFixed(1)}" stroke="rgba(56,189,248,0.7)" stroke-width="2.5" stroke-dasharray="5 5" style="pointer-events:none" />
        <circle data-board-handle="rotate" cx="${hx.toFixed(1)}" cy="${hy.toFixed(1)}" r="22" fill="transparent" style="cursor:grab" />
        <circle cx="${hx.toFixed(1)}" cy="${hy.toFixed(1)}" r="10" fill="#38bdf8" stroke="#0f172a" stroke-width="3" style="pointer-events:none" />
      </g>`;
    }
  }

  const idx = boardState.selectedStrokeIdx;
  if (!Number.isInteger(idx) || idx < 0 || idx >= boardState.strokes.length) return '';
  const s = boardState.strokes[idx];
  if (!s || s.type === 'pen') return '';

  const x1 = Number(s.x1) || 0;
  const y1 = Number(s.y1) || 0;
  const x2 = Number(s.x2) || 0;
  const y2 = Number(s.y2) || 0;
  const supportsCurve = ['cut', 'arrow', 'pass', 'handoff', 'dribble', 'finishing'].includes(s.type);
  const { cx, cy } = _getCurveControl(s);
  const midX = (x1 + x2) / 2;
  const midY = (y1 + y2) / 2;

  const curveGuide = supportsCurve
    ? `<line x1="${midX.toFixed(1)}" y1="${midY.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${cy.toFixed(1)}" stroke="rgba(248,250,252,0.5)" stroke-width="3" stroke-dasharray="8 8" style="pointer-events:none" />
       <circle data-board-handle="curve" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="22" fill="transparent" style="cursor:grab" />
       <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="14" fill="#38bdf8" stroke="#0f172a" stroke-width="4" style="pointer-events:none" />`
    : '';

  return `<g>
    ${curveGuide}
    <circle data-board-handle="p1" cx="${x1.toFixed(1)}" cy="${y1.toFixed(1)}" r="22" fill="transparent" style="cursor:grab" />
    <circle cx="${x1.toFixed(1)}" cy="${y1.toFixed(1)}" r="13" fill="#f8fafc" stroke="#0f172a" stroke-width="4" style="pointer-events:none" />
    <circle data-board-handle="p2" cx="${x2.toFixed(1)}" cy="${y2.toFixed(1)}" r="22" fill="transparent" style="cursor:grab" />
    <circle cx="${x2.toFixed(1)}" cy="${y2.toFixed(1)}" r="13" fill="#f59e0b" stroke="#0f172a" stroke-width="4" style="pointer-events:none" />
  </g>`;
}

export function tokenMarkup(t) {
  const cursor = boardState.tool === 'select' ? 'grab' : 'default';
  const x = Number(t.x) || 0;
  const y = Number(t.y) || 0;

  if (t.kind === 'ball') {
    return `<g data-token-id="${escapeHtml(t.id)}" style="cursor:${cursor}" transform="translate(${x.toFixed(1)}, ${y.toFixed(1)})">
      <circle r="34" fill="transparent" />
      <circle r="17" fill="#ea580c" stroke="#0f172a" stroke-width="3" />
      <line x1="-16" y1="0" x2="16" y2="0" stroke="#0f172a" stroke-width="2.4" />
      <line x1="0" y1="-16" x2="0" y2="16" stroke="#0f172a" stroke-width="2.4" />
      <path d="M -10 -13.5 Q -3.5 0 -10 13.5" fill="none" stroke="#0f172a" stroke-width="2.4" stroke-linecap="round" />
      <path d="M 10 -13.5 Q 3.5 0 10 13.5" fill="none" stroke="#0f172a" stroke-width="2.4" stroke-linecap="round" />
    </g>`;
  }

  if (t.kind === 'cone') {
    return `<g data-token-id="${escapeHtml(t.id)}" style="cursor:${cursor}" transform="translate(${x.toFixed(1)}, ${y.toFixed(1)})">
      <circle r="36" fill="transparent" />
      <g transform="scale(0.72)">
        <path d="M -5 -26 Q 0 -30 5 -26 L 20 20 L -20 20 Z" fill="#ea580c" />
        <polygon points="-9,-12 9,-12 12,-3 -12,-3" fill="#e2e8f0" />
        <polygon points="-14,5 14,5 17,13 -17,13" fill="#e2e8f0" />
        <rect x="-26" y="18" width="52" height="9" rx="4" fill="#c2410c" />
      </g>
    </g>`;
  }

  if (t.kind === 'defense') {
    // Top-down defender silhouette (shoulders/arms arc cradling head) + rotatable 360 deg + upright offset number
    const num = String(t.label || '').replace(/^X/i, '');
    const rot = Number(t.rotation) || 0;
    return `<g data-token-id="${escapeHtml(t.id)}" style="cursor:${cursor}" transform="translate(${x.toFixed(1)}, ${y.toFixed(1)})">
      <circle r="42" fill="transparent" />
      <g transform="rotate(${rot.toFixed(1)}) scale(0.72)">
        <path d="M -42 -12 C -32 22, 32 22, 42 -12 L 30 -16 C 22 4, -22 4, -30 -16 Z" fill="#f43f5e" stroke="#fff1f2" stroke-width="3.2" stroke-linejoin="round" />
        <circle cx="0" cy="-6" r="15" fill="#f43f5e" stroke="#fff1f2" stroke-width="3.2" />
      </g>
      ${num ? `<text x="27" y="25" text-anchor="start" fill="#fda4af" font-family="system-ui, sans-serif" font-size="24" font-weight="800" style="pointer-events:none;user-select:none">${escapeHtml(num)}</text>` : ''}
    </g>`;
  }

  return `<g data-token-id="${escapeHtml(t.id)}" style="cursor:${cursor}" transform="translate(${x.toFixed(1)}, ${y.toFixed(1)})">
    <circle r="42" fill="transparent" />
    <circle r="28" fill="#2563eb" stroke="#93c5fd" stroke-width="4.5" />
    <text x="0" y="9" text-anchor="middle" fill="#ffffff" font-family="system-ui, sans-serif" font-size="24" font-weight="800" style="pointer-events:none;user-select:none">${escapeHtml(t.label)}</text>
  </g>`;
}

export function buildBoardSvgMarkup(mode = boardState.courtMode) {
  const { w, h } = COURT_DIMS[mode] || COURT_DIMS.half;
  const allStrokes = boardState.activeStroke
    ? [...boardState.strokes, boardState.activeStroke]
    : boardState.strokes;
  const strokesSvg = allStrokes.map((s, idx) => strokeMarkup(s, idx)).join('');
  const tokensSvg = boardState.tokens.map(t => tokenMarkup(t)).join('');
  const handlesSvg = handlesMarkup();
  return `<svg id="strategy-board-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" class="block h-full w-full touch-none select-none" preserveAspectRatio="xMidYMid meet">
    ${courtLinesMarkup(mode)}
    <g id="board-strokes-layer">${strokesSvg}</g>
    <g id="board-tokens-layer">${tokensSvg}</g>
    <g id="board-handles-layer">${handlesSvg}</g>
  </svg>`;
}

export function buildMiniFrameSvg(frame, mode) {
  const { w, h } = COURT_DIMS[mode] || COURT_DIMS.half;
  const strokesSvg = (frame.strokes || []).map((s, idx) => strokeMarkup(s, idx)).join('');
  const tokensSvg = (frame.tokens || []).map(t => tokenMarkup(t)).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" class="block h-full w-full" preserveAspectRatio="xMidYMid meet">
    ${courtLinesMarkup(mode)}
    <g>${strokesSvg}</g>
    <g>${tokensSvg}</g>
  </svg>`;
}
