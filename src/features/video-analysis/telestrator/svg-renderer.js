import {
  TELESTRATOR_VIEWBOX_W,
  TELESTRATOR_VIEWBOX_H,
  escapeSvgText,
  toPxX,
  toPxY,
  getCurveControlPct,
  sampleDribbleWavePoints,
  getTextBoxLayout,
  getCircleBadgeLayout,
} from './constants.js';
import { getCirclePositionAtTime } from './keyframes.js';

function buildArrowHeadPoints(fromX, fromY, toX, toY, headLen = 22, headWidth = 14) {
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

function buildDribblePath(x1, y1, ctrlX, ctrlY, x2, y2) {
  const pts = sampleDribbleWavePoints(x1, y1, ctrlX, ctrlY, x2, y2, 1);
  return pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
}

function renderSingleAnnotationSvg(ann, currentTime, isPreview = false) {
  const color = ann.color || '#f59e0b';
  const opacity = isPreview ? '0.82' : '0.95';
  const filterShadow = 'filter="drop-shadow(0px 2px 4px rgba(2,6,23,0.85))"';

  if (ann.type === 'freeze') {
    return '';
  }

  if (ann.type === 'text') {
    const cx = toPxX(ann.x);
    const cy = toPxY(ann.y);
    const { lines, boxW, boxH, lineHeight } = getTextBoxLayout(ann.text);
    const bx = cx - boxW / 2;
    const by = cy - boxH / 2;
    const firstY = cy - ((lines.length - 1) * lineHeight) / 2 + 8;
    const tspans = lines
      .map((line, i) => `<text x="${cx.toFixed(1)}" y="${(firstY + i * lineHeight).toFixed(1)}" text-anchor="middle" fill="#ffffff" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="24" font-weight="600">${escapeSvgText(line)}</text>`)
      .join('');
    return `
      <g opacity="${opacity}" ${filterShadow}>
        <rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${boxW}" height="${boxH}" rx="10" fill="rgba(0, 0, 0, 0.72)" stroke="rgba(255, 255, 255, 0.18)" stroke-width="2"/>
        ${tspans}
      </g>`;
  }

  if (ann.type === 'circle') {
    const pos = getCirclePositionAtTime(ann, currentTime);
    const cx = toPxX(pos.x);
    const cy = toPxY(pos.y);
    const rx = toPxX(ann.rx || 2.8);
    const ry = toPxY(ann.ry || 1.9);
    const badge = getCircleBadgeLayout(ann);
    const badgeMarkup = badge
      ? `
        <g transform="translate(${cx.toFixed(1)}, ${(cy + ry + (badge.isName ? 20 : 18)).toFixed(1)})">
          <rect x="${(-badge.boxW / 2).toFixed(1)}" y="${(-badge.boxH / 2).toFixed(1)}" width="${badge.boxW}" height="${badge.boxH}" rx="${Math.round(badge.boxH / 2)}" fill="rgba(15,23,42,0.92)" stroke="${escapeSvgText(color)}" stroke-width="2.5"/>
          <text x="0" y="5" text-anchor="middle" fill="#f8fafc" font-family="${badge.isName ? 'ui-sans-serif, system-ui, -apple-system, sans-serif' : 'ui-monospace, SFMono-Regular, Menlo, monospace'}" font-size="${badge.fontSize}" font-weight="700">${escapeSvgText(badge.text)}</text>
        </g>`
      : '';
    return `
      <g opacity="${opacity}" ${filterShadow}>
        <ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${(rx + 6).toFixed(1)}" ry="${(ry + 3).toFixed(1)}" fill="none" stroke="${escapeSvgText(color)}" stroke-opacity="0.28" stroke-width="6"/>
        <ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="${escapeSvgText(color)}" fill-opacity="0.14" stroke="${escapeSvgText(color)}" stroke-width="5"/>
        ${badgeMarkup}
      </g>`;
  }

  const x1 = toPxX(ann.x1);
  const y1 = toPxY(ann.y1);
  const x2 = toPxX(ann.x2);
  const y2 = toPxY(ann.y2);
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 4) return '';

  const hasCurve = typeof ann.cx === 'number' && typeof ann.cy === 'number';
  const ctrlX = hasCurve ? toPxX(ann.cx) : (x1 + x2) / 2;
  const ctrlY = hasCurve ? toPxY(ann.cy) : (y1 + y2) / 2;

  const tanDx = x2 - ctrlX;
  const tanDy = y2 - ctrlY;
  const tanLen = Math.hypot(tanDx, tanDy);
  const ux = tanLen > 1 ? tanDx / tanLen : dx / len;
  const uy = tanLen > 1 ? tanDy / tanLen : dy / len;
  const nx = -uy;
  const ny = ux;

  if (ann.type === 'box') {
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minY = Math.min(y1, y2);
    const maxY = Math.max(y1, y2);
    const bw = maxX - minX;
    const bh = maxY - minY;
    const taper = Math.min(bw * 0.18, bh * 0.45);
    const pts = `${(minX + taper).toFixed(1)},${minY.toFixed(1)} ${(maxX - taper).toFixed(1)},${minY.toFixed(1)} ${maxX.toFixed(1)},${maxY.toFixed(1)} ${minX.toFixed(1)},${maxY.toFixed(1)}`;
    return `
      <g opacity="${opacity}" ${filterShadow} stroke-linejoin="round">
        <polygon points="${pts}" fill="none" stroke="${escapeSvgText(color)}" stroke-opacity="0.28" stroke-width="11"/>
        <polygon points="${pts}" fill="${escapeSvgText(color)}" fill-opacity="0.14" stroke="${escapeSvgText(color)}" stroke-width="5"/>
      </g>`;
  }

  if (ann.type === 'screen') {
    const barHalf = 22;
    const bx1 = x2 + nx * barHalf;
    const by1 = y2 + ny * barHalf;
    const bx2 = x2 - nx * barHalf;
    const by2 = y2 - ny * barHalf;
    return `
      <g opacity="${opacity}" ${filterShadow} stroke="${escapeSvgText(color)}" stroke-linecap="round" stroke-linejoin="round">
        <line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke-width="6"/>
        <line x1="${bx1.toFixed(1)}" y1="${by1.toFixed(1)}" x2="${bx2.toFixed(1)}" y2="${by2.toFixed(1)}" stroke-width="7.5"/>
      </g>`;
  }

  if (ann.type === 'handoff') {
    const barHalf = 18;
    const makeTickAt = (dist) => {
      const cx = x2 - ux * dist;
      const cy = y2 - uy * dist;
      return `<line x1="${(cx + nx * barHalf).toFixed(1)}" y1="${(cy + ny * barHalf).toFixed(1)}" x2="${(cx - nx * barHalf).toFixed(1)}" y2="${(cy - ny * barHalf).toFixed(1)}" stroke-width="6"/>`;
    };
    const pathD = hasCurve
      ? `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`
      : `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
    return `
      <g opacity="${opacity}" ${filterShadow} stroke="${escapeSvgText(color)}" fill="none" stroke-linecap="round" stroke-linejoin="round">
        <path d="${pathD}" stroke-width="6"/>
        ${makeTickAt(10)}
        ${makeTickAt(24)}
      </g>`;
  }

  if (ann.type === 'dribble') {
    const headPts = buildArrowHeadPoints(ctrlX, ctrlY, x2, y2);
    const d = buildDribblePath(x1, y1, ctrlX, ctrlY, x2, y2);
    return `
      <g opacity="${opacity}" ${filterShadow}>
        <path d="${d}" fill="none" stroke="${escapeSvgText(color)}" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>
        <polygon points="${headPts}" fill="${escapeSvgText(color)}"/>
      </g>`;
  }

  if (ann.type === 'finishing') {
    const startDx = ctrlX - x1;
    const startDy = ctrlY - y1;
    const startLen = Math.hypot(startDx, startDy);
    const sUx = startLen > 1 ? startDx / startLen : ux;
    const sUy = startLen > 1 ? startDy / startLen : uy;
    const sNx = -sUy;
    const sNy = sUx;

    const gap = 5.5;
    const shaftEndX = x2 - ux * 18;
    const shaftEndY = y2 - uy * 18;
    const headPts = buildArrowHeadPoints(ctrlX, ctrlY, x2, y2, 26, 17);
    const buildRail = (sign) => {
      const sx = x1 + sNx * gap * sign;
      const sy = y1 + sNy * gap * sign;
      const ex = shaftEndX + nx * gap * sign;
      const ey = shaftEndY + ny * gap * sign;
      if (hasCurve) {
        const cxOff = ctrlX + ((sNx + nx) / 2) * gap * sign;
        const cyOff = ctrlY + ((sNy + ny) / 2) * gap * sign;
        return `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cxOff.toFixed(1)} ${cyOff.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
      }
      return `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${ex.toFixed(1)} ${ey.toFixed(1)}`;
    };
    return `
      <g opacity="${opacity}" ${filterShadow}>
        <path d="${buildRail(1)}" fill="none" stroke="${escapeSvgText(color)}" stroke-width="4.5" stroke-linecap="round"/>
        <path d="${buildRail(-1)}" fill="none" stroke="${escapeSvgText(color)}" stroke-width="4.5" stroke-linecap="round"/>
        <polygon points="${headPts}" fill="${escapeSvgText(color)}"/>
      </g>`;
  }

  // 'cut' or 'pass' (supports quadratic Bezier curve)
  const shaftEndX = x2 - ux * 16;
  const shaftEndY = y2 - uy * 16;
  const headPts = buildArrowHeadPoints(ctrlX, ctrlY, x2, y2);
  const pathD = hasCurve
    ? `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${shaftEndX.toFixed(1)} ${shaftEndY.toFixed(1)}`
    : `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${shaftEndX.toFixed(1)} ${shaftEndY.toFixed(1)}`;
  const dashAttr = ann.type === 'pass' ? 'stroke-dasharray="18 13"' : '';
  return `
    <g opacity="${opacity}" ${filterShadow}>
      <path d="${pathD}" fill="none" stroke="${escapeSvgText(color)}" stroke-width="6" stroke-linecap="round" ${dashAttr}/>
      <polygon points="${headPts}" fill="${escapeSvgText(color)}"/>
    </g>`;
}

function renderSelectionHandlesSvg(ann, currentTime) {
  if (!ann) return '';
  if (ann.type === 'circle') {
    const pos = getCirclePositionAtTime(ann, currentTime);
    const cx = toPxX(pos.x);
    const cy = toPxY(pos.y);
    return `
      <g>
        <circle data-va-handle="center" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="15" fill="#f59e0b" stroke="#0f172a" stroke-width="3" class="cursor-grab"/>
      </g>`;
  }

  if (ann.type === 'text') {
    const cx = toPxX(ann.x);
    const cy = toPxY(ann.y);
    const { boxH } = getTextBoxLayout(ann.text);
    const hy = Math.max(20, cy - boxH / 2 - 14);
    return `
      <g>
        <circle data-va-handle="center" cx="${cx.toFixed(1)}" cy="${hy.toFixed(1)}" r="13" fill="#f59e0b" stroke="#0f172a" stroke-width="3" class="cursor-grab"/>
      </g>`;
  }

  const x1 = toPxX(ann.x1);
  const y1 = toPxY(ann.y1);
  const x2 = toPxX(ann.x2);
  const y2 = toPxY(ann.y2);
  const supportsCurve = ann.type === 'cut' || ann.type === 'pass' || ann.type === 'handoff' || ann.type === 'dribble' || ann.type === 'finishing';
  const ctrl = getCurveControlPct(ann);
  const cx = toPxX(ctrl.cx);
  const cy = toPxY(ctrl.cy);
  const curveHandle = supportsCurve
    ? `<line x1="${((x1 + x2) / 2).toFixed(1)}" y1="${((y1 + y2) / 2).toFixed(1)}" x2="${cx.toFixed(1)}" y2="${cy.toFixed(1)}" stroke="rgba(248,250,252,0.45)" stroke-width="2" stroke-dasharray="4 4"/>
       <circle data-va-handle="curve" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="11" fill="#38bdf8" stroke="#0f172a" stroke-width="3" class="cursor-grab"/>`
    : '';

  const boxMoveHandle = ann.type === 'box'
    ? `<circle data-va-handle="box-move" cx="${((x1 + x2) / 2).toFixed(1)}" cy="${((y1 + y2) / 2).toFixed(1)}" r="12" fill="#f59e0b" stroke="#0f172a" stroke-width="3" class="cursor-grab"/>`
    : '';

  return `
    <g>
      ${curveHandle}
      ${boxMoveHandle}
      <circle data-va-handle="p1" cx="${x1.toFixed(1)}" cy="${y1.toFixed(1)}" r="10" fill="#f8fafc" stroke="#0f172a" stroke-width="3" class="cursor-grab"/>
      <circle data-va-handle="p2" cx="${x2.toFixed(1)}" cy="${y2.toFixed(1)}" r="10" fill="#f8fafc" stroke="#0f172a" stroke-width="3" class="cursor-grab"/>
    </g>`;
}

function isAnnotationVisibleAtTime(ann, t, { isPlaying = false, activeFreezeId = null } = {}) {
  if (!ann) return false;
  const s = Number(ann.startTime) || 0;
  const e = Number(ann.endTime) || s;
  const isFreezeBound = Boolean(ann.freezeId) || (ann.type !== 'freeze' && Math.abs(e - s) < 0.001);
  if (isFreezeBound) {
    if (activeFreezeId && (ann.freezeId === activeFreezeId || Math.abs(t - s) <= 0.5)) {
      return true;
    }
    if (isPlaying) {
      return false;
    }
    return Math.abs(t - s) <= 0.5;
  }
  return t >= s && t <= e;
}

/** Hit-test active annotations in reverse draw order, returning the topmost match. */
export function hitTestAnnotation(annotations, pctX, pctY, currentTime, opts = {}) {
  if (!Array.isArray(annotations)) return null;
  const t = Number(currentTime) || 0;
  for (let i = annotations.length - 1; i >= 0; i--) {
    const ann = annotations[i];
    if (!isAnnotationVisibleAtTime(ann, t, opts)) continue;
    if (ann.type === 'freeze') continue;

    if (ann.type === 'circle') {
      const pos = getCirclePositionAtTime(ann, t);
      const rx = Math.max(4.5, Number(ann.rx) || 2.8);
      const ry = Math.max(3.5, Number(ann.ry) || 1.9);
      const norm = ((pctX - pos.x) / rx) ** 2 + ((pctY - pos.y) / ry) ** 2;
      const badge = getCircleBadgeLayout(ann);
      const badgeHalfW = badge ? ((badge.boxW / TELESTRATOR_VIEWBOX_W) * 100) / 2 + 1.0 : 0;
      const inBadgePill = Boolean(badge) && Math.abs(pctX - pos.x) <= badgeHalfW && pctY >= pos.y && pctY <= pos.y + ry + 4.2;
      if (norm <= 2.2 || inBadgePill) return ann;
    } else if (ann.type === 'text') {
      const { boxW, boxH } = getTextBoxLayout(ann.text);
      const halfW = ((boxW / TELESTRATOR_VIEWBOX_W) * 100) / 2 + 1.5;
      const halfH = ((boxH / TELESTRATOR_VIEWBOX_H) * 100) / 2 + 2.0;
      const cx = Number(ann.x) || 0;
      const cy = Number(ann.y) || 0;
      if (Math.abs(pctX - cx) <= halfW && Math.abs(pctY - cy) <= halfH) return ann;
    } else if (ann.type === 'box') {
      const minX = Math.min(Number(ann.x1) || 0, Number(ann.x2) || 0) - 2;
      const maxX = Math.max(Number(ann.x1) || 0, Number(ann.x2) || 0) + 2;
      const minY = Math.min(Number(ann.y1) || 0, Number(ann.y2) || 0) - 2;
      const maxY = Math.max(Number(ann.y1) || 0, Number(ann.y2) || 0) + 2;
      if (pctX >= minX && pctX <= maxX && pctY >= minY && pctY <= maxY) return ann;
    } else {
      const ctrl = getCurveControlPct(ann);
      const pts = [
        { x: Number(ann.x1) || 0, y: Number(ann.y1) || 0 },
        { x: ctrl.cx, y: ctrl.cy },
        { x: Number(ann.x2) || 0, y: Number(ann.y2) || 0 },
      ];
      if (pts.some(p => Math.hypot(pctX - p.x, pctY - p.y) <= 4.5)) return ann;
      const x1 = pts[0].x;
      const y1 = pts[0].y;
      const x2 = pts[2].x;
      const y2 = pts[2].y;
      const l2 = (x2 - x1) ** 2 + (y2 - y1) ** 2;
      if (l2 > 0.1) {
        const proj = Math.max(0, Math.min(1, ((pctX - x1) * (x2 - x1) + (pctY - y1) * (y2 - y1)) / l2));
        const dist = Math.hypot(pctX - (x1 + proj * (x2 - x1)), pctY - (y1 + proj * (y2 - y1)));
        if (dist <= 3.5) return ann;
      }
    }
  }
  return null;
}

/**
 * Render all annotations visible at `currentTime`, plus any `previewAnn` or `selectedAnnId` handles.
 */
export function renderTelestratorSvgMarkup(
  annotations,
  currentTime,
  previewAnn = null,
  selectedAnnId = null,
  opts = {},
) {
  const t = Number(currentTime) || 0;
  const active = Array.isArray(annotations)
    ? annotations.filter(ann => isAnnotationVisibleAtTime(ann, t, opts))
    : [];
  const parts = active.map(ann => renderSingleAnnotationSvg(ann, t, false));
  if (previewAnn) {
    parts.push(renderSingleAnnotationSvg(previewAnn, t, true));
  }
  if (selectedAnnId && !previewAnn) {
    const sel = active.find(a => a.id === selectedAnnId);
    if (sel) {
      parts.push(renderSelectionHandlesSvg(sel, t));
    }
  }
  return parts.join('');
}
