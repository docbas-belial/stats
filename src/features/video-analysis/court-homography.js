// ============================================================
// COURT CALIBRATION & 3x3 HOMOGRAPHY (PURE JS)
// FIBA Half-Court: 1500x1400 (100 units = 1m, basket at 750, 1242.5)
// ============================================================
import { TELESTRATOR_VIEWBOX_H, TELESTRATOR_VIEWBOX_W } from './telestrator/constants.js';

export const FIBA_HALF_W = 1500;
export const FIBA_HALF_H = 1400;
export const FIBA_BASKET_X = 750;
export const FIBA_BASKET_Y = 1242.5;
export const FIBA_PAINT_X1 = 505;
export const FIBA_PAINT_X2 = 995;
export const FIBA_PAINT_Y1 = 820;
export const FIBA_PAINT_Y2 = 1400;
export const FIBA_FT_RADIUS = 180;
export const FIBA_THREE_RADIUS = 675;
export const FIBA_THREE_SIDE_X = 90;
export const FIBA_RESTRICTED_RADIUS = 125;

/**
 * Calibration presets matching real FIBA half-court intersections.
 * Points are ordered clockwise starting top-left in FIBA space.
 */
export const CALIBRATION_PRESETS = {
  paint: {
    id: 'paint',
    label: 'Paint / Key',
    points: [
      { id: 'P1', label: 'FT Left', x: FIBA_PAINT_X1, y: FIBA_PAINT_Y1 },
      { id: 'P2', label: 'FT Right', x: FIBA_PAINT_X2, y: FIBA_PAINT_Y1 },
      { id: 'P3', label: 'Base Right', x: FIBA_PAINT_X2, y: FIBA_PAINT_Y2 },
      { id: 'P4', label: 'Base Left', x: FIBA_PAINT_X1, y: FIBA_PAINT_Y2 },
    ],
  },
  half: {
    id: 'half',
    label: 'Half-Court',
    points: [
      { id: 'P1', label: 'Mid Left', x: 0, y: 0 },
      { id: 'P2', label: 'Mid Right', x: FIBA_HALF_W, y: 0 },
      { id: 'P3', label: 'Base Right', x: FIBA_HALF_W, y: FIBA_HALF_H },
      { id: 'P4', label: 'Base Left', x: 0, y: FIBA_HALF_H },
    ],
  },
};

/** Default initial screen percentage (0-100) quad when creating a preset. */
export function buildDefaultScreenPoints(preset = 'paint') {
  if (preset === 'half') {
    return [
      { x: 24, y: 38 },
      { x: 64, y: 34 },
      { x: 86, y: 68 },
      { x: 18, y: 76 },
    ];
  }
  return [
    { x: 46, y: 45 },
    { x: 62, y: 42 },
    { x: 76, y: 55 },
    { x: 56, y: 60 },
  ];
}

/**
 * Solve a 3x3 planar homography mapping 4 source points -> 4 destination points
 * using Direct Linear Transform (DLT) + Gaussian elimination with partial pivoting.
 * @param {Array<{ x: number, y: number }>} src
 * @param {Array<{ x: number, y: number }>} dst
 * @returns {number[] | null} Row-major 9-element matrix, or null if degenerate.
 */
export function solveHomography(src, dst) {
  if (!Array.isArray(src) || !Array.isArray(dst) || src.length !== 4 || dst.length !== 4) {
    return null;
  }

  const A = [];
  const b = [];
  for (let i = 0; i < 4; i += 1) {
    const sx = Number(src[i]?.x);
    const sy = Number(src[i]?.y);
    const dx = Number(dst[i]?.x);
    const dy = Number(dst[i]?.y);
    if (!Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(dx) || !Number.isFinite(dy)) {
      return null;
    }
    A.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy]);
    b.push(dx);
    A.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy]);
    b.push(dy);
  }

  const n = 8;
  for (let col = 0; col < n; col += 1) {
    let maxRow = col;
    let maxVal = Math.abs(A[col][col]);
    for (let r = col + 1; r < n; r += 1) {
      const val = Math.abs(A[r][col]);
      if (val > maxVal) {
        maxVal = val;
        maxRow = r;
      }
    }
    if (maxVal < 1e-10) return null;
    if (maxRow !== col) {
      [A[col], A[maxRow]] = [A[maxRow], A[col]];
      [b[col], b[maxRow]] = [b[maxRow], b[col]];
    }

    const pivot = A[col][col];
    for (let j = col; j < n; j += 1) {
      A[col][j] /= pivot;
    }
    b[col] /= pivot;

    for (let r = 0; r < n; r += 1) {
      if (r === col) continue;
      const factor = A[r][col];
      if (Math.abs(factor) < 1e-12) continue;
      for (let j = col; j < n; j += 1) {
        A[r][j] -= factor * A[col][j];
      }
      b[r] -= factor * b[col];
    }
  }

  if (b.some(v => !Number.isFinite(v))) return null;
  return [b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], 1];
}

/**
 * Invert a 3x3 row-major matrix analytically.
 * @param {number[] | null} m
 * @returns {number[] | null}
 */
export function invertMatrix3x3(m) {
  if (!Array.isArray(m) || m.length !== 9) return null;
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const D = -(b * i - c * h);
  const E = a * i - c * g;
  const F = -(a * h - b * g);
  const G = b * f - c * e;
  const H = -(a * f - c * d);
  const I = a * e - b * d;

  const det = a * A + b * B + c * C;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  const invDet = 1 / det;
  return [
    A * invDet, D * invDet, G * invDet,
    B * invDet, E * invDet, H * invDet,
    C * invDet, F * invDet, I * invDet,
  ];
}

/**
 * Project a 2D point through a 3x3 homography matrix.
 * @param {number[] | null} H
 * @param {number} x
 * @param {number} y
 * @returns {{ x: number, y: number } | null}
 */
export function applyHomography(H, x, y) {
  if (!Array.isArray(H) || H.length !== 9) return null;
  const denom = H[6] * x + H[7] * y + H[8];
  if (!Number.isFinite(denom) || Math.abs(denom) < 1e-9) return null;
  const ox = (H[0] * x + H[1] * y + H[2]) / denom;
  const oy = (H[3] * x + H[4] * y + H[5]) / denom;
  if (!Number.isFinite(ox) || !Number.isFinite(oy)) return null;
  return { x: ox, y: oy };
}

/**
 * Normalize and sort calibration keyframes by time ascending.
 * Supports legacy/simple `{ preset, keyframes: [{ t, points }] }`.
 */
export function getSortedCalibrationKeyframes(calibration) {
  const list = Array.isArray(calibration?.keyframes) ? calibration.keyframes : [];
  return list
    .filter(kf => Array.isArray(kf?.points) && kf.points.length === 4 && Number.isFinite(Number(kf.t)))
    .map(kf => ({
      t: Number(kf.t),
      points: kf.points.map(p => ({ x: Number(p.x) || 0, y: Number(p.y) || 0 })),
    }))
    .sort((a, b) => a.t - b.t);
}

/**
 * Interpolate 4 screen calibration points (%) at timestamp `time` (supports horizontal pan keyframes).
 * @returns {Array<{ x: number, y: number }> | null}
 */
export function interpolateCalibrationPoints(calibration, time) {
  const kfs = getSortedCalibrationKeyframes(calibration);
  if (!kfs.length) return null;
  const t = Number(time) || 0;
  if (kfs.length === 1 || t <= kfs[0].t) {
    return kfs[0].points.map(p => ({ x: p.x, y: p.y }));
  }
  const last = kfs[kfs.length - 1];
  if (t >= last.t) {
    return last.points.map(p => ({ x: p.x, y: p.y }));
  }

  for (let i = 0; i < kfs.length - 1; i += 1) {
    const a = kfs[i];
    const b = kfs[i + 1];
    if (t <= b.t) {
      const span = b.t - a.t;
      const u = span > 1e-6 ? (t - a.t) / span : 0;
      return a.points.map((pt, idx) => ({
        x: pt.x + (b.points[idx].x - pt.x) * u,
        y: pt.y + (b.points[idx].y - pt.y) * u,
      }));
    }
  }
  return last.points.map(p => ({ x: p.x, y: p.y }));
}

/** Upsert a calibration keyframe at timestamp `t`, replacing any existing key within 0.25s. */
export function upsertCalibrationKeyframe(calibration, t, points) {
  const preset = CALIBRATION_PRESETS[calibration?.preset] ? calibration.preset : 'paint';
  const safeT = Math.max(0, Math.round((Number(t) || 0) * 100) / 100);
  const safePts = points.slice(0, 4).map(p => ({
    x: Math.round(Math.max(0, Math.min(100, Number(p.x) || 0)) * 100) / 100,
    y: Math.round(Math.max(0, Math.min(100, Number(p.y) || 0)) * 100) / 100,
  }));
  const kfs = getSortedCalibrationKeyframes(calibration);
  const idx = kfs.findIndex(k => Math.abs(k.t - safeT) < 0.25);
  if (idx >= 0) {
    kfs[idx] = { t: safeT, points: safePts };
  } else {
    kfs.push({ t: safeT, points: safePts });
    kfs.sort((a, b) => a.t - b.t);
  }
  return { preset, keyframes: kfs };
}

/** Remove the calibration keyframe nearest to `t` (within `toleranceSec`). */
export function removeCalibrationKeyframeNear(calibration, t, toleranceSec = 0.35) {
  const kfs = getSortedCalibrationKeyframes(calibration);
  if (!kfs.length) return calibration;
  let bestIdx = -1;
  let bestDist = toleranceSec;
  for (let i = 0; i < kfs.length; i += 1) {
    const d = Math.abs(kfs[i].t - (Number(t) || 0));
    if (d <= bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  if (bestIdx < 0) return calibration;
  kfs.splice(bestIdx, 1);
  return {
    preset: CALIBRATION_PRESETS[calibration?.preset] ? calibration.preset : 'paint',
    keyframes: kfs,
  };
}

/**
 * Compute both screen(%) -> FIBA and FIBA -> screen(%) homographies at `time`.
 * @returns {{ preset: object, screenPoints: Array<{x:number,y:number}>, screenToFiba: number[], fibaToScreen: number[] } | null}
 */
export function getHomographyAtTime(calibration, time) {
  if (!calibration) return null;
  const preset = CALIBRATION_PRESETS[calibration.preset] || CALIBRATION_PRESETS.paint;
  const screenPoints = interpolateCalibrationPoints(calibration, time);
  if (!screenPoints || screenPoints.length !== 4) return null;

  const screenToFiba = solveHomography(screenPoints, preset.points);
  if (!screenToFiba) return null;
  const fibaToScreen = invertMatrix3x3(screenToFiba);
  if (!fibaToScreen) return null;

  return { preset, screenPoints, screenToFiba, fibaToScreen };
}

/**
 * Ray-casting point-in-polygon check (used to ignore detections outside court area).
 * @param {number} px
 * @param {number} py
 * @param {Array<{ x: number, y: number }>} quad
 */
export function isPointInQuad(px, py, quad) {
  if (!Array.isArray(quad) || quad.length < 3) return false;
  let inside = false;
  for (let i = 0, j = quad.length - 1; i < quad.length; j = i, i += 1) {
    const xi = quad[i].x;
    const yi = quad[i].y;
    const xj = quad[j].x;
    const yj = quad[j].y;
    const intersects = (yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

/** Project a screen-percentage point into clamped FIBA half-court coordinates. */
export function projectScreenPctToFiba(screenToFiba, pctX, pctY, margin = 80) {
  const mapped = applyHomography(screenToFiba, Number(pctX) || 0, Number(pctY) || 0);
  if (!mapped) return null;
  const safeMargin = Number.isFinite(Number(margin)) ? Number(margin) : 80;
  const insideCourt =
    mapped.x >= -safeMargin &&
    mapped.x <= FIBA_HALF_W + safeMargin &&
    mapped.y >= -safeMargin &&
    mapped.y <= FIBA_HALF_H + safeMargin;
  return {
    x: Math.max(0, Math.min(FIBA_HALF_W, mapped.x)),
    y: Math.max(0, Math.min(FIBA_HALF_H, mapped.y)),
    rawX: mapped.x,
    rawY: mapped.y,
    insideCourt,
  };
}

function buildArcPoints(cx, cy, r, startAngle, endAngle, steps = 32) {
  const pts = [];
  for (let i = 0; i <= steps; i += 1) {
    const a = startAngle + ((endAngle - startAngle) * i) / steps;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

/** Returns FIBA half-court lines in 1500x1400 coordinates for wireframe projection. */
export function getFibaWireframePolylines() {
  const dx = FIBA_BASKET_X - FIBA_THREE_SIDE_X;
  const dy = Math.sqrt(Math.max(0, FIBA_THREE_RADIUS * FIBA_THREE_RADIUS - dx * dx));
  const joinY = FIBA_BASKET_Y - dy;
  const startA = Math.atan2(joinY - FIBA_BASKET_Y, FIBA_THREE_SIDE_X - FIBA_BASKET_X);
  const endA = Math.atan2(joinY - FIBA_BASKET_Y, (FIBA_HALF_W - FIBA_THREE_SIDE_X) - FIBA_BASKET_X);

  return [
    {
      key: 'outer',
      dashed: false,
      points: [[0, 0], [FIBA_HALF_W, 0], [FIBA_HALF_W, FIBA_HALF_H], [0, FIBA_HALF_H], [0, 0]],
    },
    {
      key: 'paint',
      dashed: false,
      points: [
        [FIBA_PAINT_X1, FIBA_PAINT_Y1],
        [FIBA_PAINT_X2, FIBA_PAINT_Y1],
        [FIBA_PAINT_X2, FIBA_PAINT_Y2],
        [FIBA_PAINT_X1, FIBA_PAINT_Y2],
      ],
    },
    {
      key: 'ft-solid',
      dashed: false,
      points: buildArcPoints(FIBA_BASKET_X, FIBA_PAINT_Y1, FIBA_FT_RADIUS, Math.PI, Math.PI * 2, 24),
    },
    {
      key: 'ft-dashed',
      dashed: true,
      points: buildArcPoints(FIBA_BASKET_X, FIBA_PAINT_Y1, FIBA_FT_RADIUS, 0, Math.PI, 24),
    },
    {
      key: 'mid-circle',
      dashed: false,
      points: buildArcPoints(FIBA_BASKET_X, 0, FIBA_FT_RADIUS, 0, Math.PI, 24),
    },
    {
      key: 'three-pt',
      dashed: false,
      points: [
        [FIBA_THREE_SIDE_X, FIBA_HALF_H],
        [FIBA_THREE_SIDE_X, joinY],
        ...buildArcPoints(FIBA_BASKET_X, FIBA_BASKET_Y, FIBA_THREE_RADIUS, startA, endA, 36).slice(1),
        [FIBA_HALF_W - FIBA_THREE_SIDE_X, joinY],
        [FIBA_HALF_W - FIBA_THREE_SIDE_X, FIBA_HALF_H],
      ],
    },
    {
      key: 'rim',
      dashed: false,
      points: buildArcPoints(FIBA_BASKET_X, FIBA_BASKET_Y, 22.5, 0, Math.PI * 2, 16),
    },
  ];
}

function projectPolylineToSvgPath(fibaToScreen, pts, viewW, viewH) {
  let d = '';
  let drawing = false;
  for (const [fx, fy] of pts) {
    const p = applyHomography(fibaToScreen, fx, fy);
    if (!p || Math.abs(p.x) > 400 || Math.abs(p.y) > 400) {
      drawing = false;
      continue;
    }
    const sx = (p.x / 100) * viewW;
    const sy = (p.y / 100) * viewH;
    d += drawing ? `L ${sx.toFixed(1)} ${sy.toFixed(1)} ` : `M ${sx.toFixed(1)} ${sy.toFixed(1)} `;
    drawing = true;
  }
  return d.trim();
}

/**
 * Render the FIBA wireframe overlay + draggable 4 calibration corner points in SVG space.
 * @param {{ preset: object, screenPoints: Array<{x:number,y:number}>, fibaToScreen: number[] | null } | null} homography
 * @param {{ pendingPoints?: Array<{x:number,y:number}>, presetId?: string, showHandles?: boolean }} [opts]
 */
export function buildCalibrationSvgMarkup(homography, opts = {}) {
  const viewW = TELESTRATOR_VIEWBOX_W;
  const viewH = TELESTRATOR_VIEWBOX_H;
  const pendingPoints = Array.isArray(opts.pendingPoints) ? opts.pendingPoints : null;
  const showHandles = opts.showHandles !== false;
  const preset = CALIBRATION_PRESETS[opts.presetId] || homography?.preset || CALIBRATION_PRESETS.paint;

  if (pendingPoints) {
    const dots = pendingPoints.map((pt, idx) => {
      const cx = (pt.x / 100) * viewW;
      const cy = (pt.y / 100) * viewH;
      const meta = preset.points[idx];
      return `
        <g>
          <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="14" fill="#06b6d4" stroke="#0f172a" stroke-width="3.5" />
          <text x="${cx.toFixed(1)}" y="${(cy + 5).toFixed(1)}" text-anchor="middle" fill="#0f172a" font-family="ui-monospace, monospace" font-size="14" font-weight="800">${idx + 1}</text>
          ${meta ? `<text x="${(cx + 22).toFixed(1)}" y="${(cy + 5).toFixed(1)}" fill="#ecfeff" stroke="#0f172a" stroke-width="4" paint-order="stroke" font-family="system-ui, sans-serif" font-size="18" font-weight="700">${meta.label}</text>` : ''}
        </g>
      `;
    }).join('');
    return dots;
  }

  if (!homography) return '';

  const wireMarkup = homography.fibaToScreen
    ? getFibaWireframePolylines().map((line) => {
      const d = projectPolylineToSvgPath(homography.fibaToScreen, line.points, viewW, viewH);
      if (!d) return '';
      const dash = line.dashed ? 'stroke-dasharray="14 10"' : '';
      const color = line.key === 'rim' ? '#f59e0b' : '#22d3ee';
      const sw = line.key === 'outer' || line.key === 'paint' ? 4 : 3;
      const op = line.key === 'outer' || line.key === 'paint' ? 0.9 : 0.72;
      return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-opacity="${op}" ${dash} style="pointer-events:none" />`;
    }).join('')
    : '';

  if (!showHandles) return wireMarkup;

  const quadPts = homography.screenPoints
    .map(p => `${((p.x / 100) * viewW).toFixed(1)},${((p.y / 100) * viewH).toFixed(1)}`)
    .join(' ');
  const quadOutline = `<polygon points="${quadPts}" fill="rgba(34,211,238,0.08)" stroke="#22d3ee" stroke-width="2.5" stroke-dasharray="10 6" style="pointer-events:none" />`;

  const handles = homography.screenPoints.map((pt, idx) => {
    const cx = (pt.x / 100) * viewW;
    const cy = (pt.y / 100) * viewH;
    const meta = preset.points[idx];
    const ox = idx === 1 || idx === 2 ? 22 : -22;
    const anchor = idx === 1 || idx === 2 ? 'start' : 'end';
    return `
      <g data-court-pt="${idx}" style="cursor:grab">
        <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="30" fill="transparent" />
        <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="15" fill="#06b6d4" stroke="#0f172a" stroke-width="3.5" style="pointer-events:none" />
        <text x="${cx.toFixed(1)}" y="${(cy + 5).toFixed(1)}" text-anchor="middle" fill="#0f172a" font-family="ui-monospace, monospace" font-size="14" font-weight="800" style="pointer-events:none;user-select:none">${idx + 1}</text>
        ${meta ? `<text x="${(cx + ox).toFixed(1)}" y="${(cy + 5).toFixed(1)}" text-anchor="${anchor}" fill="#ecfeff" stroke="#0f172a" stroke-width="4.5" paint-order="stroke" font-family="system-ui, sans-serif" font-size="17" font-weight="700" style="pointer-events:none;user-select:none">${meta.label}</text>` : ''}
      </g>
    `;
  }).join('');

  return `${wireMarkup}${quadOutline}${handles}`;
}
