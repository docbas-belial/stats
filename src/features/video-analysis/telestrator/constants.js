/**
 * Basketball Telestrator constants, coordinate helpers, & notation labels.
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
  { id: 'finishing', label: 'Finishing' },
  { id: 'box', label: 'Box' },
  { id: 'text', label: 'Text' },
];

export const TELESTRATOR_COLORS = [
  { id: '#ef4444', label: 'Red' },
  { id: '#22c55e', label: 'Green' },
];

export function escapeSvgText(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function toPxX(pct) {
  return (Number(pct) || 0) * (TELESTRATOR_VIEWBOX_W / 100);
}

export function toPxY(pct) {
  return (Number(pct) || 0) * (TELESTRATOR_VIEWBOX_H / 100);
}

export function getCurveControlPct(ann) {
  if (typeof ann.cx === 'number' && typeof ann.cy === 'number') {
    return { cx: ann.cx, cy: ann.cy };
  }
  return {
    cx: ((Number(ann.x1) || 0) + (Number(ann.x2) || 0)) / 2,
    cy: ((Number(ann.y1) || 0) + (Number(ann.y2) || 0)) / 2,
  };
}

export function sampleDribbleWavePoints(x1, y1, ctrlX, ctrlY, x2, y2, scale = 1) {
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

export function getTextBoxLayout(text) {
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
    case 'finishing':
      return wrap('<line x1="3" y1="17" x2="16" y2="6"/><line x1="6" y1="20" x2="19" y2="9"/><polyline points="14 5 20 5 20 11"/>');
    case 'box':
      return wrap('<polygon points="6 7 18 7 21 17 3 17"/>');
    case 'text':
      return wrap('<polyline points="4 7 4 4 20 4 20 7"/><line x1="9" y1="20" x2="15" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/>');
    case 'freeze':
      return wrap('<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>');
    default:
      return wrap('<circle cx="12" cy="12" r="8"/>');
  }
}

/** Compute pill layout dimensions for a Circle player name or #jersey badge. */
export function getCircleBadgeLayout(ann) {
  const name = ann?.name ? String(ann.name).trim() : '';
  const jersey = ann?.jersey ? String(ann.jersey).trim() : '';
  if (name) {
    const label = name.slice(0, 24);
    const boxW = Math.max(54, Math.min(280, Math.round(label.length * 10.5 + 22)));
    return { text: label, isName: true, boxW, boxH: 26, fontSize: 15 };
  }
  if (jersey) {
    return { text: `#${jersey}`, isName: false, boxW: 44, boxH: 24, fontSize: 14 };
  }
  return null;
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
  if (ann?.type === 'circle') {
    const name = String(ann.name || '').trim();
    if (name) {
      return `${base}: ${name.length > 14 ? `${name.slice(0, 14)}…` : name}`;
    }
    if (ann?.jersey) {
      return `${base} #${ann.jersey}`;
    }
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
