/**
 * Lightweight browser-local 1-player patch tracker for Local Video files.
 * Samples frames onto a 320x180 offscreen canvas and generates editable keyframes.
 */

export const TRACK_GRID_W = 320;
export const TRACK_GRID_H = 180;
const BODY_OFFSET_PCT_Y = 3.5; // Sample player body slightly above floor circle

/**
 * Extract an RGB patch centered at (cx, cy) from an RGBA ImageData buffer.
 */
export function extractRgbPatch(rgba, width, height, cx, cy, halfW = 7, halfH = 10) {
  const pw = halfW * 2 + 1;
  const ph = halfH * 2 + 1;
  const patch = new Uint8ClampedArray(pw * ph * 3);
  let idx = 0;
  for (let dy = -halfH; dy <= halfH; dy++) {
    const y = Math.max(0, Math.min(height - 1, Math.round(cy + dy)));
    for (let dx = -halfW; dx <= halfW; dx++) {
      const x = Math.max(0, Math.min(width - 1, Math.round(cx + dx)));
      const src = (y * width + x) * 4;
      patch[idx++] = rgba[src];
      patch[idx++] = rgba[src + 1];
      patch[idx++] = rgba[src + 2];
    }
  }
  return patch;
}

/**
 * Find the best matching center (x, y) in `rgba` for `templatePatch` near `(predX, predY)`.
 * Combines RGB SAD similarity with a mild spatial distance penalty to resist jumping to teammates.
 */
export function findBestPatchMatch(rgba, width, height, templatePatch, predX, predY, opts = {}) {
  const halfW = opts.halfW ?? 7;
  const halfH = opts.halfH ?? 10;
  const searchR = opts.searchR ?? 16;
  const step = opts.step ?? 2;

  const minX = Math.max(halfW, Math.floor(predX - searchR));
  const maxX = Math.min(width - 1 - halfW, Math.ceil(predX + searchR));
  const minY = Math.max(halfH, Math.floor(predY - searchR));
  const maxY = Math.min(height - 1 - halfH, Math.ceil(predY + searchR));

  let bestX = Math.max(halfW, Math.min(width - 1 - halfW, Math.round(predX)));
  let bestY = Math.max(halfH, Math.min(height - 1 - halfH, Math.round(predY)));
  let bestScore = Infinity;

  const pixelCount = (halfW * 2 + 1) * (halfH * 2 + 1);

  const evalCandidate = (cx, cy) => {
    let sad = 0;
    let pIdx = 0;
    for (let dy = -halfH; dy <= halfH; dy++) {
      const rowOffset = (cy + dy) * width;
      for (let dx = -halfW; dx <= halfW; dx++) {
        const src = (rowOffset + (cx + dx)) * 4;
        sad +=
          Math.abs(rgba[src] - templatePatch[pIdx++]) +
          Math.abs(rgba[src + 1] - templatePatch[pIdx++]) +
          Math.abs(rgba[src + 2] - templatePatch[pIdx++]);
      }
    }
    const meanSad = sad / (pixelCount * 3);
    const dist = Math.hypot(cx - predX, cy - predY);
    return { score: meanSad + dist * 0.45, meanSad };
  };

  // Coarse pass
  for (let cy = minY; cy <= maxY; cy += step) {
    for (let cx = minX; cx <= maxX; cx += step) {
      const { score } = evalCandidate(cx, cy);
      if (score < bestScore) {
        bestScore = score;
        bestX = cx;
        bestY = cy;
      }
    }
  }

  // Fine 1px refinement around coarse winner
  let bestMeanSad = 255;
  for (let cy = Math.max(minY, bestY - 1); cy <= Math.min(maxY, bestY + 1); cy++) {
    for (let cx = Math.max(minX, bestX - 1); cx <= Math.min(maxX, bestX + 1); cx++) {
      const { score, meanSad } = evalCandidate(cx, cy);
      if (score <= bestScore) {
        bestScore = score;
        bestMeanSad = meanSad;
        bestX = cx;
        bestY = cy;
      }
    }
  }

  const confidence = Math.max(0, Math.min(1, 1 - bestMeanSad / 90));
  return { x: bestX, y: bestY, confidence };
}

function seekVideoTo(videoEl, time, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    if (Math.abs((videoEl.currentTime || 0) - time) < 0.01) {
      resolve();
      return;
    }
    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onAbort = () => {
      cleanup();
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, 1500);
    const cleanup = () => {
      clearTimeout(timer);
      videoEl.removeEventListener('seeked', onSeeked);
      signal?.removeEventListener('abort', onAbort);
    };
    videoEl.addEventListener('seeked', onSeeked, { once: true });
    signal?.addEventListener('abort', onAbort, { once: true });
    videoEl.currentTime = time;
  });
}

/**
 * Track a single player in a local `<video>` starting from floor circle `(startX, startY)`%.
 * Returns an array of `{ t, x, y }` keyframes in 0-100% coordinates.
 */
export async function trackLocalPlayer({
  videoEl,
  startX,
  startY,
  startTime,
  maxDurationSec = 5,
  stepSec = 0.2,
  signal,
  onKeyframe,
  onProgress,
}) {
  if (!videoEl || !videoEl.duration) {
    throw new Error('Local video is not ready for tracking.');
  }
  const canvas = document.createElement('canvas');
  canvas.width = TRACK_GRID_W;
  canvas.height = TRACK_GRID_H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const wasPaused = videoEl.paused;
  if (!wasPaused) videoEl.pause();

  const endTime = Math.min(videoEl.duration, startTime + maxDurationSec);
  const totalSteps = Math.max(1, Math.floor((endTime - startTime) / stepSec));

  const bodyStartPctY = Math.max(4, startY - BODY_OFFSET_PCT_Y);
  let curPxX = (startX / 100) * TRACK_GRID_W;
  let curPxY = (bodyStartPctY / 100) * TRACK_GRID_H;
  let vx = 0;
  let vy = 0;

  await seekVideoTo(videoEl, startTime, signal);
  ctx.drawImage(videoEl, 0, 0, TRACK_GRID_W, TRACK_GRID_H);
  const firstFrame = ctx.getImageData(0, 0, TRACK_GRID_W, TRACK_GRID_H).data;
  let template = extractRgbPatch(firstFrame, TRACK_GRID_W, TRACK_GRID_H, curPxX, curPxY);

  const keyframes = [{
    t: Math.round(startTime * 10) / 10,
    x: Math.round(startX * 100) / 100,
    y: Math.round(startY * 100) / 100,
  }];
  onKeyframe?.(keyframes[0]);

  try {
    for (let i = 1; i <= totalSteps; i++) {
      if (signal?.aborted) break;
      const t = Math.min(endTime, Math.round((startTime + i * stepSec) * 10) / 10);
      await seekVideoTo(videoEl, t, signal);
      if (signal?.aborted) break;

      ctx.drawImage(videoEl, 0, 0, TRACK_GRID_W, TRACK_GRID_H);
      const frame = ctx.getImageData(0, 0, TRACK_GRID_W, TRACK_GRID_H).data;

      const predX = curPxX + vx * 0.65;
      const predY = curPxY + vy * 0.65;
      const match = findBestPatchMatch(frame, TRACK_GRID_W, TRACK_GRID_H, template, predX, predY);

      if (match.confidence >= 0.35) {
        vx = match.x - curPxX;
        vy = match.y - curPxY;
        curPxX = match.x;
        curPxY = match.y;
        const freshPatch = extractRgbPatch(frame, TRACK_GRID_W, TRACK_GRID_H, curPxX, curPxY);
        for (let k = 0; k < template.length; k++) {
          template[k] = Math.round(template[k] * 0.78 + freshPatch[k] * 0.22);
        }
      }

      const pctX = Math.max(0, Math.min(100, Math.round((curPxX / TRACK_GRID_W) * 10000) / 100));
      const pctY = Math.max(0, Math.min(100, Math.round(((curPxY / TRACK_GRID_H) * 100 + BODY_OFFSET_PCT_Y) * 100) / 100));
      const kf = { t, x: pctX, y: pctY };
      keyframes.push(kf);
      onKeyframe?.(kf);
      onProgress?.(Math.min(100, Math.round((i / totalSteps) * 100)));
    }
  } finally {
    try {
      videoEl.currentTime = startTime;
    } catch { /* ignore */ }
  }

  return keyframes;
}
