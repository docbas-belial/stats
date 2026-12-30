import {
  TELESTRATOR_VIEWBOX_W,
  sampleDribbleWavePoints,
  getTextBoxLayout,
  getCircleBadgeLayout,
} from './constants.js';
import { getCirclePositionAtTime } from './keyframes.js';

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

function drawCircleAtCanvas(ctx, cx, cy, rx, ry, color, badgeOrJersey, scale) {
  ctx.save();
  ctx.shadowColor = 'rgba(2, 6, 23, 0.85)';
  ctx.shadowBlur = 4 * scale;
  ctx.shadowOffsetY = 2 * scale;

  ctx.beginPath();
  ctx.ellipse(cx, cy, rx + 6 * scale, ry + 3 * scale, 0, 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = 6 * scale;
  ctx.stroke();

  ctx.globalAlpha = 0.95;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.14;
  ctx.fill();
  ctx.globalAlpha = 0.95;
  ctx.lineWidth = 5 * scale;
  ctx.stroke();

  const badge = typeof badgeOrJersey === 'object' && badgeOrJersey !== null
    ? badgeOrJersey
    : getCircleBadgeLayout({ jersey: badgeOrJersey });

  if (badge) {
    const fontFamily = badge.isName
      ? 'ui-sans-serif, system-ui, -apple-system, sans-serif'
      : 'ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.font = `700 ${Math.round(badge.fontSize * scale)}px ${fontFamily}`;
    const measuredW = badge.isName ? ctx.measureText(badge.text).width : 0;
    const bw = badge.isName
      ? Math.max(54 * scale, Math.min(320 * scale, measuredW + 22 * scale))
      : badge.boxW * scale;
    const bh = badge.boxH * scale;
    const bx = cx - bw / 2;
    const by = cy + ry + (badge.isName ? 7 : 6) * scale;
    const r = bh / 2;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, r);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.fill();
    ctx.lineWidth = 2.5 * scale;
    ctx.strokeStyle = color;
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badge.text, cx, by + bh / 2 + 0.5 * scale);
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
      getCircleBadgeLayout(ann),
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
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minY = Math.min(y1, y2);
    const maxY = Math.max(y1, y2);
    const bw = maxX - minX;
    const bh = maxY - minY;
    const taper = Math.min(bw * 0.18, bh * 0.45);
    const tracePoly = () => {
      ctx.beginPath();
      ctx.moveTo(minX + taper, minY);
      ctx.lineTo(maxX - taper, minY);
      ctx.lineTo(maxX, maxY);
      ctx.lineTo(minX, maxY);
      ctx.closePath();
    };
    tracePoly();
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.14;
    ctx.fill();
    tracePoly();
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = 11 * scale;
    ctx.stroke();
    tracePoly();
    ctx.globalAlpha = 0.95;
    ctx.lineWidth = 5 * scale;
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

  if (ann.type === 'finishing') {
    const startDx = ctrlX - x1;
    const startDy = ctrlY - y1;
    const startLen = Math.hypot(startDx, startDy);
    const sUx = startLen > 1 ? startDx / startLen : ux;
    const sUy = startLen > 1 ? startDy / startLen : uy;
    const sNx = -sUy;
    const sNy = sUx;

    const gap = 5.5 * scale;
    const shaftEndX = x2 - ux * 18 * scale;
    const shaftEndY = y2 - uy * 18 * scale;
    ctx.lineWidth = 4.5 * scale;
    [1, -1].forEach((sign) => {
      const sx = x1 + sNx * gap * sign;
      const sy = y1 + sNy * gap * sign;
      const ex = shaftEndX + nx * gap * sign;
      const ey = shaftEndY + ny * gap * sign;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      if (hasCurve) {
        const cxOff = ctrlX + ((sNx + nx) / 2) * gap * sign;
        const cyOff = ctrlY + ((sNy + ny) / 2) * gap * sign;
        ctx.quadraticCurveTo(cxOff, cyOff, ex, ey);
      } else {
        ctx.lineTo(ex, ey);
      }
      ctx.stroke();
    });
    drawArrowHeadCanvas(ctx, ctrlX, ctrlY, x2, y2, color, 26 * scale, 17 * scale);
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
  const badge = getCircleBadgeLayout(ann);
  const badgeHalfW = badge ? (badge.boxW * scale) / 2 + 18 * scale : 0;
  const pad = Math.round(52 * scale);
  const halfW = Math.max(rx + pad, badgeHalfW);
  const spriteW = Math.ceil(halfW * 2);
  const spriteH = Math.ceil(ry * 2 + pad * 2 + (badge?.isName ? 40 : 32) * scale);
  const anchorX = Math.round(spriteW / 2);
  const anchorY = Math.round(ry + pad);

  const canvas = document.createElement('canvas');
  canvas.width = spriteW;
  canvas.height = spriteH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  drawCircleAtCanvas(ctx, anchorX, anchorY, rx, ry, ann.color || '#f59e0b', badge, scale);
  return {
    bytes: await canvasToPngUint8Array(canvas),
    spriteW,
    spriteH,
    anchorX,
    anchorY,
  };
}
