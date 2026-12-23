/**
 * Basketball Telestrator SVG geometry, keyframe interpolation, & notation helpers.
 * Coordinates are stored as 0-100% of the 16:9 stage and mapped to a 1600x900 SVG viewBox.
 */

export const TELESTRATOR_VIEWBOX_W = 1600;
export const TELESTRATOR_VIEWBOX_H = 900;

export const TELESTRATOR_TOOLS = [
  { id: 'select', label: 'Select / Move' },
  { id: 'circle', label: 'Player Circle' },
  { id: 'dribble', label: 'Dribble' },
  { id: 'cut', label: 'Cut' },
  { id: 'pass', label: 'Pass' },
  { id: 'handoff', label: 'Handoff' },
  { id: 'screen', label: 'Screen' },
  { id: 'box', label: 'Box' },
  { id: 'text', label: 'Text' },
];

export const TELESTRATOR_COLORS = [
  { id: '#f59e0b', label: 'Amber' },
  { id: '#38bdf8', label: 'Sky' },
  { id: '#ef4444', label: 'Red' },
  { id: '#22c55e', label: 'Green' },
  { id: '#ffffff', label: 'White' },
];

function escapeSvgText(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function toPxX(pct) {
  return (Number(pct) || 0) * (TELESTRATOR_VIEWBOX_W / 100);
}

function toPxY(pct) {
  return (Number(pct) || 0) * (TELESTRATOR_VIEWBOX_H / 100);
}

/** Mini inline SVG icon representing a telestrator tool or basketball tactical symbol. */
export function getToolIconSvg(type, size = 13) {
  const s = Number(size) || 13;
  const wrap = (body) =>
    `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  switch (type) {
    case 'select':
      return wrap('<path d="M5 3l14 9-6 2-3 6-5-17z"/>');
    case 'circle':
      return wrap('<ellipse cx="12" cy="14" rx="9" ry="4.5"/><circle cx="12" cy="7" r="2.5"/>');
    case 'dribble':
      return wrap('<path d="M3 18l4-4 3 3 4-5 3 3 4-7"/><polyline points="16 8 21 8 21 13"/>');
    case 'cut':
      return wrap('<line x1="4" y1="19" x2="20" y2="5"/><polyline points="14 5 20 5 20 11"/>');
    case 'pass':
      return wrap('<line x1="4" y1="19" x2="20" y2="5" stroke-dasharray="3 3"/><polyline points="14 5 20 5 20 11"/>');
    case 'handoff':
      return wrap('<line x1="4" y1="18" x2="18" y2="6"/><line x1="14" y1="4" x2="20" y2="10"/><line x1="11" y1="7" x2="17" y2="13"/>');
    case 'screen':
      return wrap('<line x1="4" y1="19" x2="17" y2="7"/><line x1="13" y1="3" x2="21" y2="11"/>');
    case 'box':
      return wrap('<rect x="4" y="5" width="16" height="14" rx="2"/>');
    case 'text':
      return wrap('<polyline points="4 7 4 4 20 4 20 7"/><line x1="9" y1="20" x2="15" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/>');
    case 'freeze':
      return wrap('<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>');
    default:
      return wrap('<circle cx="12" cy="12" r="8"/>');
  }
}

/** Concise human-readable label for clip notation badges. */
export function buildAnnotationBadgeLabel(ann) {
  if (ann?.type === 'freeze') {
    const dur = Math.max(1, Math.round(Number(ann.freezeDuration) || 3));
    return `Freeze ${dur}s`;
  }
  if (ann?.type === 'text') {
    const raw = String(ann.text || '').trim().replace(/\s+/g, ' ');
    if (!raw) return 'Text';
    return raw.length > 14 ? `Text: ${raw.slice(0, 14)}…` : `Text: ${raw}`;
  }
  const tool = TELESTRATOR_TOOLS.find(t => t.id === ann?.type);
  const base = tool ? (tool.id === 'circle' ? 'Circle' : tool.label) : 'Note';
  if (ann?.type === 'circle' && ann?.jersey) {
    return `${base} #${ann.jersey}`;
  }
  return base;
}

/** Filter annotations whose time range overlaps a cut [start, end]. */
export function getAnnotationsForCut(annotations, cut) {
  if (!Array.isArray(annotations) || !cut) return [];
  const cStart = Number(cut.start) || 0;
  const cEnd = Number(cut.end) || 0;
  return annotations
    .filter((ann) => {
      const aStart = Number(ann.startTime) || 0;
      const aEnd = Number(ann.endTime) || aStart;
      return aStart <= cEnd && aEnd >= cStart;
    })
    .sort((a, b) => (Number(a.startTime) || 0) - (Number(b.startTime) || 0));
}

/** Linearly interpolate a Player Circle's (x, y) position at time `t` from keyframes. */
export function getCirclePositionAtTime(ann, t) {
  const kfs = Array.isArray(ann?.keyframes) ? ann.keyframes : [];
  if (!kfs.length) {
    return { x: Number(ann?.x) || 0, y: Number(ann?.y) || 0 };
  }
  const time = Number(t) || 0;
  if (time <= kfs[0].t) return { x: kfs[0].x, y: kfs[0].y };
  const last = kfs[kfs.length - 1];
  if (time >= last.t) return { x: last.x, y: last.y };

  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i];
    const b = kfs[i + 1];
    if (time >= a.t && time <= b.t) {
      const span = b.t - a.t;
      const alpha = span > 0.001 ? (time - a.t) / span : 0;
      return {
        x: a.x + (b.x - a.x) * alpha,
        y: a.y + (b.y - a.y) * alpha,
      };
    }
  }
  return { x: last.x, y: last.y };
}

/** Insert or update a keyframe on a Player Circle annotation at time `t` (rounded to 0.01s). */
export function upsertCircleKeyframe(ann, t, x, y) {
  const time = Math.round((Number(t) || 0) * 100) / 100;
  const px = Math.round((Number(x) || 0) * 100) / 100;
  const py = Math.round((Number(y) || 0) * 100) / 100;
  const prevKfs = Array.isArray(ann.keyframes) ? [...ann.keyframes] : [];

  if (!prevKfs.length && Math.abs(time - (Number(ann.startTime) || 0)) >= 0.15) {
    prevKfs.push({
      t: Math.round((Number(ann.startTime) || 0) * 100) / 100,
      x: Number(ann.x) || 0,
      y: Number(ann.y) || 0,
    });
  }

  const idx = prevKfs.findIndex(k => Math.abs(k.t - time) <= 0.025);
  if (idx >= 0) {
    prevKfs[idx] = { t: time, x: px, y: py };
  } else {
    prevKfs.push({ t: time, x: px, y: py });
  }
  prevKfs.sort((a, b) => a.t - b.t);

  return {
    ...ann,
    x: prevKfs[0].x,
    y: prevKfs[0].y,
    startTime: Math.min(Number(ann.startTime) || time, prevKfs[0].t),
    endTime: Math.max(Number(ann.endTime) || time, prevKfs[prevKfs.length - 1].t),
    keyframes: prevKfs,
  };
}

/**
 * Replaces Player Circle keyframes at or after `fromTime` while preserving earlier keyframes
 * ("Re-Track from Here").
 */
export function replaceCircleKeyframesFrom(ann, fromTime, newKeyframes = []) {
  const cutoff = Math.round((Number(fromTime) || 0) * 100) / 100;
  const prevKfs = Array.isArray(ann.keyframes) ? [...ann.keyframes] : [];
  const kept = prevKfs.filter(k => k.t < cutoff - 0.025);

  if (!kept.length && cutoff - (Number(ann.startTime) || 0) >= 0.15) {
    kept.push({
      t: Math.round((Number(ann.startTime) || 0) * 100) / 100,
      x: Number(ann.x) || 0,
      y: Number(ann.y) || 0,
    });
  }

  const normalizedNew = (Array.isArray(newKeyframes) ? newKeyframes : []).map(k => ({
    t: Math.round((Number(k.t) || 0) * 100) / 100,
    x: Math.round((Number(k.x) || 0) * 100) / 100,
    y: Math.round((Number(k.y) || 0) * 100) / 100,
  }));

  const merged = [...kept, ...normalizedNew].sort((a, b) => a.t - b.t);
  if (!merged.length) {
    return { ...ann, keyframes: [] };
  }

  return {
    ...ann,
    x: merged[0].x,
    y: merged[0].y,
    startTime: Math.min(Number(ann.startTime) || merged[0].t, merged[0].t),
    endTime: Math.max(Number(ann.endTime) || merged[merged.length - 1].t, merged[merged.length - 1].t),
    keyframes: merged,
  };
}

function getCurveControlPct(ann) {
  if (typeof ann.cx === 'number' && typeof ann.cy === 'number') {
    return { cx: ann.cx, cy: ann.cy };
  }
  return {
    cx: ((Number(ann.x1) || 0) + (Number(ann.x2) || 0)) / 2,
    cy: ((Number(ann.y1) || 0) + (Number(ann.y2) || 0)) / 2,
  };
}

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

function sampleDribbleWavePoints(x1, y1, ctrlX, ctrlY, x2, y2, scale = 1) {
  const approxLen = Math.hypot(ctrlX - x1, ctrlY - y1) + Math.hypot(x2 - ctrlX, y2 - ctrlY);
  if (approxLen < 12 * scale) {
    return [{ x: x1, y: y1 }, { x: x2, y: y2 }];
  }
  const samples = Math.max(16, Math.min(180, Math.ceil(approxLen / (4 * scale))));
  const amp = 10 * scale;
  const waveLen = 36 * scale;
  const stopDist = Math.max(0, approxLen - 18 * scale);

  const pts = [{ x: x1, y: y1 }];
  let accum = 0;
  let prevX = x1;
  let prevY = y1;

  for (let i = 1; i <= samples; i++) {
    const t = i / samples;
    const omt = 1 - t;
    const bx = omt * omt * x1 + 2 * omt * t * ctrlX + t * t * x2;
    const by = omt * omt * y1 + 2 * omt * t * ctrlY + t * t * y2;
    accum += Math.hypot(bx - prevX, by - prevY);
    prevX = bx;
    prevY = by;

    if (accum >= stopDist) {
      pts.push({ x: bx, y: by });
      break;
    }

    const tx = 2 * omt * (ctrlX - x1) + 2 * t * (x2 - ctrlX);
    const ty = 2 * omt * (ctrlY - y1) + 2 * t * (y2 - ctrlY);
    const tLen = Math.hypot(tx, ty) || 1;
    const nx = -ty / tLen;
    const ny = tx / tLen;

    // Smooth taper at the start and end of the wave
    const u = stopDist > 0 ? accum / stopDist : 0;
    const env = Math.min(1, u * 6, (1 - u) * 6);
    const offset = Math.sin((accum / waveLen) * Math.PI * 2) * amp * env;
    pts.push({ x: bx + nx * offset, y: by + ny * offset });
  }
  return pts;
}

function buildDribblePath(x1, y1, ctrlX, ctrlY, x2, y2) {
  const pts = sampleDribbleWavePoints(x1, y1, ctrlX, ctrlY, x2, y2, 1);
  return pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
}

function getTextBoxLayout(text) {
  const lines = String(text ?? '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);
  const safeLines = lines.length ? lines.slice(0, 4) : ['Text'];
  const maxChars = safeLines.reduce((m, l) => Math.max(m, l.length), 1);
  const lineHeight = 32;
  const padX = 20;
  const padY = 12;
  const boxW = Math.max(84, Math.min(960, Math.round(maxChars * 14 + padX * 2)));
  const boxH = safeLines.length * lineHeight + padY * 2;
  return { lines: safeLines, boxW, boxH, lineHeight };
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
    const jersey = ann.jersey ? String(ann.jersey).trim() : '';
    const badgeMarkup = jersey
      ? `
        <g transform="translate(${cx.toFixed(1)}, ${(cy + ry + 18).toFixed(1)})">
          <rect x="-22" y="-12" width="44" height="24" rx="12" fill="rgba(15,23,42,0.92)" stroke="${escapeSvgText(color)}" stroke-width="2.5"/>
          <text x="0" y="5" text-anchor="middle" fill="#f8fafc" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="14" font-weight="700">#${escapeSvgText(jersey)}</text>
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

  // Tangent at end point (x2, y2) points from control point toward (x2, y2)
  const tanDx = x2 - ctrlX;
  const tanDy = y2 - ctrlY;
  const tanLen = Math.hypot(tanDx, tanDy);
  const ux = tanLen > 1 ? tanDx / tanLen : dx / len;
  const uy = tanLen > 1 ? tanDy / tanLen : dy / len;
  const nx = -uy;
  const ny = ux;

  if (ann.type === 'box') {
    const bx = Math.min(x1, x2);
    const by = Math.min(y1, y2);
    const bw = Math.abs(x2 - x1);
    const bh = Math.abs(y2 - y1);
    return `
      <g opacity="${opacity}" ${filterShadow}>
        <rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="8" fill="${escapeSvgText(color)}" fill-opacity="0.14" stroke="${escapeSvgText(color)}" stroke-width="5.5"/>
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
  const supportsCurve = ann.type === 'cut' || ann.type === 'pass' || ann.type === 'handoff' || ann.type === 'dribble';
  const ctrl = getCurveControlPct(ann);
  const cx = toPxX(ctrl.cx);
  const cy = toPxY(ctrl.cy);
  const curveHandle = supportsCurve
    ? `<line x1="${((x1 + x2) / 2).toFixed(1)}" y1="${((y1 + y2) / 2).toFixed(1)}" x2="${cx.toFixed(1)}" y2="${cy.toFixed(1)}" stroke="rgba(248,250,252,0.45)" stroke-width="2" stroke-dasharray="4 4"/>
       <circle data-va-handle="curve" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="11" fill="#38bdf8" stroke="#0f172a" stroke-width="3" class="cursor-grab"/>`
    : '';

  return `
    <g>
      ${curveHandle}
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
      const inJerseyPill = ann.jersey && Math.abs(pctX - pos.x) <= 3.0 && pctY >= pos.y && pctY <= pos.y + ry + 3.5;
      if (norm <= 2.2 || inJerseyPill) return ann;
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
      // Check proximity to start, control/mid, or end, plus segment distance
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

/**
 * Downsample a sorted `[{ t, v }]` point array to at most `maxPoints` while
 * always preserving the first and last points so FFmpeg expressions stay compact.
 */
export function simplifyTimelinePoints(points, maxPoints = 24) {
  if (!Array.isArray(points) || points.length <= maxPoints || maxPoints < 2) {
    return Array.isArray(points) ? points : [];
  }
  const out = [points[0]];
  const innerCount = maxPoints - 2;
  const span = points.length - 1;
  for (let i = 1; i <= innerCount; i++) {
    const idx = Math.round((i / (innerCount + 1)) * span);
    if (idx > 0 && idx < span && out[out.length - 1] !== points[idx]) {
      out.push(points[idx]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

/**
 * Build a piecewise-linear FFmpeg expression over clip-relative time `t`
 * from sorted `[{ t, v }]` points.
 */
export function buildPiecewiseLinearExpr(points, defaultVal = 0) {
  const pts = simplifyTimelinePoints(points, 24);
  if (!pts.length) return String(Math.round(defaultVal));
  if (pts.length === 1) return String(Math.round(pts[0].v));
  let expr = String(Math.round(pts[pts.length - 1].v));
  for (let i = pts.length - 2; i >= 0; i--) {
    const a = pts[i];
    const b = pts[i + 1];
    const dt = b.t - a.t;
    const seg = dt > 0.001
      ? `(${a.v.toFixed(1)}+(${(b.v - a.v).toFixed(1)})*(t-${a.t.toFixed(2)})/${dt.toFixed(3)})`
      : String(Math.round(a.v));
    expr = `if(lt(t,${b.t.toFixed(2)}),${seg},${expr})`;
  }
  const first = pts[0];
  return `if(lt(t,${first.t.toFixed(2)}),${Math.round(first.v)},${expr})`;
}

function drawArrowHeadCanvas(ctx, fromX, fromY, toX, toY, color, headLen, headWidth) {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;
  const ux = dx / len;
  const uy = dy / len;
  const bx = toX - ux * headLen;
  const by = toY - uy * headLen;
  const px = -uy * headWidth;
  const py = ux * headWidth;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(toX, toY);
  ctx.lineTo(bx + px, by + py);
  ctx.lineTo(bx - px, by - py);
  ctx.closePath();
  ctx.fill();
}

function drawCircleAtCanvas(ctx, cx, cy, rx, ry, color, jersey, scale) {
  ctx.save();
  ctx.shadowColor = 'rgba(2, 6, 23, 0.85)';
  ctx.shadowBlur = 4 * scale;
  ctx.shadowOffsetY = 2 * scale;

  // Outer glow ring
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx + 6 * scale, ry + 3 * scale, 0, 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = 6 * scale;
  ctx.stroke();

  // Main floor ellipse
  ctx.globalAlpha = 0.95;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.14;
  ctx.fill();
  ctx.globalAlpha = 0.95;
  ctx.lineWidth = 5 * scale;
  ctx.stroke();

  const j = jersey ? String(jersey).trim() : '';
  if (j) {
    const bw = 44 * scale;
    const bh = 24 * scale;
    const bx = cx - bw / 2;
    const by = cy + ry + 6 * scale;
    const r = 12 * scale;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, r);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.fill();
    ctx.lineWidth = 2.5 * scale;
    ctx.strokeStyle = color;
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = `700 ${Math.round(14 * scale)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`#${j}`, cx, by + bh / 2 + 0.5 * scale);
  }
  ctx.restore();
}

/** Draw one annotation onto a 2D Canvas scaled to (width x height). */
export function drawAnnotationToCanvasCtx(ctx, ann, width, height, currentTime) {
  const scale = width / TELESTRATOR_VIEWBOX_W;
  const pxX = pct => ((Number(pct) || 0) / 100) * width;
  const pxY = pct => ((Number(pct) || 0) / 100) * height;
  const color = ann.color || '#f59e0b';

  if (ann.type === 'circle') {
    const pos = getCirclePositionAtTime(ann, currentTime);
    drawCircleAtCanvas(
      ctx,
      pxX(pos.x),
      pxY(pos.y),
      pxX(ann.rx || 2.8),
      pxY(ann.ry || 1.9),
      color,
      ann.jersey,
      scale,
    );
    return;
  }

  if (ann.type === 'text') {
    const cx = pxX(ann.x);
    const cy = pxY(ann.y);
    const { lines, lineHeight } = getTextBoxLayout(ann.text);
    const fontSize = Math.round(24 * scale);
    const scaledLH = lineHeight * scale;
    const padX = 20 * scale;
    const padY = 12 * scale;

    ctx.save();
    ctx.font = `600 ${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
    const maxTextW = lines.reduce((m, l) => Math.max(m, ctx.measureText(l).width), 0);
    const boxW = Math.max(84 * scale, Math.min(960 * scale, maxTextW + padX * 2));
    const boxH = lines.length * scaledLH + padY * 2;
    const bx = cx - boxW / 2;
    const by = cy - boxH / 2;

    ctx.shadowColor = 'rgba(2, 6, 23, 0.85)';
    ctx.shadowBlur = 4 * scale;
    ctx.shadowOffsetY = 2 * scale;
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, 10 * scale);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
    ctx.fill();
    ctx.lineWidth = 2 * scale;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.stroke();

    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const firstY = cy - ((lines.length - 1) * scaledLH) / 2;
    lines.forEach((line, i) => {
      ctx.fillText(line, cx, firstY + i * scaledLH);
    });
    ctx.restore();
    return;
  }

  const x1 = pxX(ann.x1);
  const y1 = pxY(ann.y1);
  const x2 = pxX(ann.x2);
  const y2 = pxY(ann.y2);
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 4 * scale) return;

  const hasCurve = typeof ann.cx === 'number' && typeof ann.cy === 'number';
  const ctrlX = hasCurve ? pxX(ann.cx) : (x1 + x2) / 2;
  const ctrlY = hasCurve ? pxY(ann.cy) : (y1 + y2) / 2;
  const tanDx = x2 - ctrlX;
  const tanDy = y2 - ctrlY;
  const tanLen = Math.hypot(tanDx, tanDy);
  const ux = tanLen > 1 ? tanDx / tanLen : dx / len;
  const uy = tanLen > 1 ? tanDy / tanLen : dy / len;
  const nx = -uy;
  const ny = ux;

  ctx.save();
  ctx.globalAlpha = 0.95;
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(2, 6, 23, 0.85)';
  ctx.shadowBlur = 4 * scale;
  ctx.shadowOffsetY = 2 * scale;

  if (ann.type === 'freeze') {
    ctx.restore();
    return;
  }

  if (ann.type === 'box') {
    const bx = Math.min(x1, x2);
    const by = Math.min(y1, y2);
    const bw = Math.abs(x2 - x1);
    const bh = Math.abs(y2 - y1);
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 8 * scale);
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.14;
    ctx.fill();
    ctx.globalAlpha = 0.95;
    ctx.lineWidth = 5.5 * scale;
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (ann.type === 'screen') {
    const barHalf = 22 * scale;
    ctx.lineWidth = 6 * scale;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.lineWidth = 7.5 * scale;
    ctx.beginPath();
    ctx.moveTo(x2 + nx * barHalf, y2 + ny * barHalf);
    ctx.lineTo(x2 - nx * barHalf, y2 - ny * barHalf);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (ann.type === 'handoff') {
    const barHalf = 18 * scale;
    ctx.lineWidth = 6 * scale;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    if (hasCurve) ctx.quadraticCurveTo(ctrlX, ctrlY, x2, y2);
    else ctx.lineTo(x2, y2);
    ctx.stroke();

    [10 * scale, 24 * scale].forEach((dist) => {
      const tx = x2 - ux * dist;
      const ty = y2 - uy * dist;
      ctx.beginPath();
      ctx.moveTo(tx + nx * barHalf, ty + ny * barHalf);
      ctx.lineTo(tx - nx * barHalf, ty - ny * barHalf);
      ctx.stroke();
    });
    ctx.restore();
    return;
  }

  if (ann.type === 'dribble') {
    const pts = sampleDribbleWavePoints(x1, y1, ctrlX, ctrlY, x2, y2, scale);
    ctx.lineWidth = 5.5 * scale;
    ctx.beginPath();
    pts.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();
    drawArrowHeadCanvas(ctx, ctrlX, ctrlY, x2, y2, color, 22 * scale, 14 * scale);
    ctx.restore();
    return;
  }

  // 'cut' or 'pass'
  const shaftEndX = x2 - ux * 16 * scale;
  const shaftEndY = y2 - uy * 16 * scale;
  ctx.lineWidth = 6 * scale;
  if (ann.type === 'pass') ctx.setLineDash([18 * scale, 13 * scale]);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  if (hasCurve) ctx.quadraticCurveTo(ctrlX, ctrlY, shaftEndX, shaftEndY);
  else ctx.lineTo(shaftEndX, shaftEndY);
  ctx.stroke();
  ctx.setLineDash([]);
  drawArrowHeadCanvas(ctx, ctrlX, ctrlY, x2, y2, color, 22 * scale, 14 * scale);
  ctx.restore();
}

async function canvasToPngUint8Array(canvas) {
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Failed to encode annotation overlay PNG.');
  return new Uint8Array(await blob.arrayBuffer());
}

/** Render a group of static annotations onto a transparent PNG buffer matching `width x height`. */
export async function renderStaticAnnotationsPng(annotations, width, height, currentTime) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  annotations.forEach(ann => drawAnnotationToCanvasCtx(ctx, ann, width, height, currentTime));
  return canvasToPngUint8Array(canvas);
}

/** Render a single Player Circle sprite centered at (anchorX, anchorY) for FFmpeg overlay animation. */
export async function renderCircleSpritePng(ann, outWidth, outHeight) {
  const scale = outWidth / TELESTRATOR_VIEWBOX_W;
  const rx = ((Number(ann.rx) || 2.8) / 100) * outWidth;
  const ry = ((Number(ann.ry) || 1.9) / 100) * outHeight;
  const pad = Math.round(52 * scale);
  const spriteW = Math.ceil(rx * 2 + pad * 2);
  const spriteH = Math.ceil(ry * 2 + pad * 2 + 32 * scale);
  const anchorX = Math.round(spriteW / 2);
  const anchorY = Math.round(ry + pad);

  const canvas = document.createElement('canvas');
  canvas.width = spriteW;
  canvas.height = spriteH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  drawCircleAtCanvas(ctx, anchorX, anchorY, rx, ry, ann.color || '#f59e0b', ann.jersey, scale);
  return {
    bytes: await canvasToPngUint8Array(canvas),
    spriteW,
    spriteH,
    anchorX,
    anchorY,
  };
}
