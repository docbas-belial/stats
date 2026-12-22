import {
  computeIoU,
  detectPeopleInFrame,
  loadPersonDetector,
} from './video-ai-detector.js';
import {
  TELESTRATOR_VIEWBOX_H,
  TELESTRATOR_VIEWBOX_W,
} from './video-telestrator.js';

const HUE_BINS = 12;
const SAT_BINS = 3;
const GRAY_BINS = 4;
const HIST_TOTAL_BINS = HUE_BINS * SAT_BINS + GRAY_BINS;
const JERSEY_SAMPLE_W = 640;
const JERSEY_SAMPLE_H = 360;

let jerseyCanvas = null;
let jerseyCtx = null;

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function getJerseySampleCtx() {
  if (typeof document === 'undefined') {
    throw new Error('Jersey color sampling requires a browser DOM.');
  }
  if (!jerseyCanvas) {
    jerseyCanvas = document.createElement('canvas');
    jerseyCanvas.width = JERSEY_SAMPLE_W;
    jerseyCanvas.height = JERSEY_SAMPLE_H;
    jerseyCtx = jerseyCanvas.getContext('2d', { willReadFrequently: true });
  }
  return jerseyCtx;
}

/**
 * Creates a decoupled 2D constant-velocity Kalman filter for smooth player foot tracking.
 * @param {number} initX
 * @param {number} initY
 * @param {{ processNoise?: number, measurementNoise?: number }} [options]
 */
export function createKalmanTracker2D(initX, initY, options = {}) {
  const processNoise = options.processNoise ?? 1500;
  const measurementNoise = options.measurementNoise ?? 12;

  const axisX = { p: initX, v: 0, p00: 100, p01: 0, p10: 0, p11: 1500 };
  const axisY = { p: initY, v: 0, p00: 100, p01: 0, p10: 0, p11: 1500 };

  function predictAxis(axis, dt) {
    const safeDt = Math.max(0.01, dt);
    const dt2 = safeDt * safeDt;
    const dt3 = dt2 * safeDt;
    const dt4 = dt3 * safeDt;

    axis.p += axis.v * safeDt;

    const p00 = axis.p00 + safeDt * (axis.p10 + axis.p01) + dt2 * axis.p11;
    const p01 = axis.p01 + safeDt * axis.p11;
    const p10 = axis.p10 + safeDt * axis.p11;
    const p11 = axis.p11;

    axis.p00 = p00 + 0.25 * dt4 * processNoise;
    axis.p01 = p01 + 0.5 * dt3 * processNoise;
    axis.p10 = p10 + 0.5 * dt3 * processNoise;
    axis.p11 = p11 + dt2 * processNoise;
  }

  function updateAxis(axis, meas) {
    const innovation = meas - axis.p;
    const s = axis.p00 + measurementNoise;
    if (s <= 0) return;

    const k0 = axis.p00 / s;
    const k1 = axis.p10 / s;

    axis.p += k0 * innovation;
    axis.v += k1 * innovation;

    const p00 = axis.p00;
    const p01 = axis.p01;
    axis.p00 = (1 - k0) * p00;
    axis.p01 = (1 - k0) * p01;
    axis.p10 = axis.p10 - k1 * p00;
    axis.p11 = axis.p11 - k1 * p01;
  }

  return {
    predict(dt) {
      predictAxis(axisX, dt);
      predictAxis(axisY, dt);
      return { x: axisX.p, y: axisY.p, vx: axisX.v, vy: axisY.v };
    },
    update(measX, measY) {
      updateAxis(axisX, measX);
      updateAxis(axisY, measY);
      return { x: axisX.p, y: axisY.p, vx: axisX.v, vy: axisY.v };
    },
    getState() {
      return { x: axisX.p, y: axisY.p, vx: axisX.v, vy: axisY.v };
    },
  };
}

function rgbToHsv(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d > 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h /= 6;
    if (h < 0) h += 1;
  }
  const s = max === 0 ? 0 : d / max;
  return { h, s, v: max };
}

function extractRegionHistogram(rgbaData, frameW, frameH, normBox, yStartFrac, yEndFrac, xStartFrac, xEndFrac) {
  if (!rgbaData || !normBox || frameW <= 0 || frameH <= 0) return null;

  const boxW = normBox.x2 - normBox.x1;
  const boxH = normBox.y2 - normBox.y1;
  if (boxW <= 0 || boxH <= 0) return null;

  const sx1 = clamp(Math.floor((normBox.x1 + boxW * xStartFrac) * frameW), 0, frameW - 1);
  const sx2 = clamp(Math.ceil((normBox.x1 + boxW * xEndFrac) * frameW), sx1 + 1, frameW);
  const sy1 = clamp(Math.floor((normBox.y1 + boxH * yStartFrac) * frameH), 0, frameH - 1);
  const sy2 = clamp(Math.ceil((normBox.y1 + boxH * yEndFrac) * frameH), sy1 + 1, frameH);

  const hist = new Float32Array(HIST_TOTAL_BINS);
  let count = 0;

  for (let y = sy1; y < sy2; y += 1) {
    for (let x = sx1; x < sx2; x += 1) {
      const idx = (y * frameW + x) * 4;
      const { h, s, v } = rgbToHsv(
        rgbaData[idx],
        rgbaData[idx + 1],
        rgbaData[idx + 2]
      );
      if (s < 0.22) {
        const vBin = Math.min(GRAY_BINS - 1, Math.floor(v * GRAY_BINS));
        hist[HUE_BINS * SAT_BINS + vBin] += 1;
      } else {
        const hBin = Math.min(HUE_BINS - 1, Math.floor(h * HUE_BINS));
        const sBin = Math.min(SAT_BINS - 1, Math.floor(((s - 0.22) / 0.78) * SAT_BINS));
        hist[hBin * SAT_BINS + sBin] += 1;
      }
      count += 1;
    }
  }

  if (count === 0) return null;
  for (let i = 0; i < HIST_TOTAL_BINS; i += 1) {
    hist[i] /= count;
  }
  return hist;
}

/**
 * Extracts a normalized HSV color histogram (chromatic hue+sat + achromatic gray/white/black bins)
 * from the player's upper-torso jersey region.
 * @param {Uint8ClampedArray|Uint8Array} rgbaData
 * @param {number} frameW
 * @param {number} frameH
 * @param {{ x1: number, y1: number, x2: number, y2: number }} normBox
 * @returns {Float32Array|null}
 */
export function extractJerseyHistogram(rgbaData, frameW, frameH, normBox) {
  return extractRegionHistogram(rgbaData, frameW, frameH, normBox, 0.2, 0.52, 0.28, 0.72);
}

/**
 * Extracts multi-zone appearance signature (jersey, shorts, shoes, aspect ratio) for Re-ID.
 * @param {Uint8ClampedArray|Uint8Array} rgbaData
 * @param {number} frameW
 * @param {number} frameH
 * @param {{ x1: number, y1: number, x2: number, y2: number }} normBox
 */
export function extractPlayerSignature(rgbaData, frameW, frameH, normBox) {
  if (!rgbaData || !normBox || frameW <= 0 || frameH <= 0) return null;
  const jersey = extractRegionHistogram(rgbaData, frameW, frameH, normBox, 0.18, 0.48, 0.26, 0.74);
  if (!jersey) return null;
  const shorts = extractRegionHistogram(rgbaData, frameW, frameH, normBox, 0.5, 0.72, 0.24, 0.76);
  const shoes = extractRegionHistogram(rgbaData, frameW, frameH, normBox, 0.78, 0.98, 0.24, 0.76);
  const boxW = Math.max(1e-4, normBox.x2 - normBox.x1);
  const boxH = Math.max(1e-4, normBox.y2 - normBox.y1);
  return {
    jersey,
    shorts,
    shoes,
    aspectRatio: boxW / boxH,
    boxH,
  };
}

/**
 * Compares two multi-zone player signatures and returns similarity in [0..1].
 */
export function comparePlayerSignatures(sigA, sigB) {
  if (!sigA?.jersey || !sigB?.jersey) return 0;
  let weightedSum = 0.55 * compareHistograms(sigA.jersey, sigB.jersey);
  let totalWeight = 0.55;

  if (sigA.shorts && sigB.shorts) {
    weightedSum += 0.25 * compareHistograms(sigA.shorts, sigB.shorts);
    totalWeight += 0.25;
  }
  if (sigA.shoes && sigB.shoes) {
    weightedSum += 0.2 * compareHistograms(sigA.shoes, sigB.shoes);
    totalWeight += 0.2;
  }
  return clamp(weightedSum / totalWeight, 0, 1);
}

/**
 * Computes Bhattacharyya similarity [0..1] between two normalized color histograms.
 * @param {Float32Array|Array<number>|null} histA
 * @param {Float32Array|Array<number>|null} histB
 * @returns {number}
 */
export function compareHistograms(histA, histB) {
  if (!histA || !histB || histA.length !== histB.length) return 0;
  let sum = 0;
  for (let i = 0; i < histA.length; i += 1) {
    sum += Math.sqrt(Math.max(0, histA[i]) * Math.max(0, histB[i]));
  }
  return clamp(sum, 0, 1);
}

function blendHistograms(baseHist, nextHist, alpha = 0.2) {
  if (!baseHist) return nextHist;
  if (!nextHist) return baseHist;
  const out = new Float32Array(baseHist.length);
  const invAlpha = 1 - alpha;
  for (let i = 0; i < out.length; i += 1) {
    out[i] = invAlpha * baseHist[i] + alpha * nextHist[i];
  }
  return out;
}

function blendSignatures(baseSig, nextSig, alpha = 0.2) {
  if (!baseSig) return nextSig;
  if (!nextSig) return baseSig;
  return {
    jersey: blendHistograms(baseSig.jersey, nextSig.jersey, alpha),
    shorts: blendHistograms(baseSig.shorts, nextSig.shorts, alpha),
    shoes: blendHistograms(baseSig.shoes, nextSig.shoes, alpha),
    aspectRatio: (1 - alpha) * baseSig.aspectRatio + alpha * nextSig.aspectRatio,
    boxH: (1 - alpha) * baseSig.boxH + alpha * nextSig.boxH,
  };
}

/**
 * Estimates global camera pan `(dx, dy)` in `1600x900` viewBox coordinates between two RGBA frames
 * via coarse block-matching on a downsampled luma grid.
 * @param {Uint8ClampedArray|Uint8Array} prevRgba
 * @param {Uint8ClampedArray|Uint8Array} currRgba
 * @param {number} frameW
 * @param {number} frameH
 * @returns {{ dx: number, dy: number }}
 */
export function estimateCameraShift(prevRgba, currRgba, frameW, frameH) {
  if (!prevRgba || !currRgba || frameW < 32 || frameH < 32) {
    return { dx: 0, dy: 0 };
  }

  const stride = 8;
  const gw = Math.floor(frameW / stride);
  const gh = Math.floor(frameH / stride);
  const maxDx = 8;
  const maxDy = 4;

  const lumaAt = (buf, gx, gy) => {
    const idx = (gy * stride * frameW + gx * stride) * 4;
    return (buf[idx] * 3 + buf[idx + 1] * 6 + buf[idx + 2]) >> 3;
  };

  let bestDx = 0;
  let bestDy = 0;
  let bestSad = Infinity;

  const xStart = maxDx;
  const xEnd = gw - maxDx;
  const yStart = maxDy;
  const yEnd = gh - maxDy;
  if (xEnd <= xStart || yEnd <= yStart) return { dx: 0, dy: 0 };

  for (let dy = -maxDy; dy <= maxDy; dy += 1) {
    for (let dx = -maxDx; dx <= maxDx; dx += 1) {
      let sad = 0;
      for (let gy = yStart; gy < yEnd; gy += 2) {
        for (let gx = xStart; gx < xEnd; gx += 2) {
          const prevVal = lumaAt(prevRgba, gx, gy);
          const currVal = lumaAt(currRgba, gx + dx, gy + dy);
          sad += Math.abs(prevVal - currVal);
        }
      }
      // Small tie-breaker bias toward zero shift to prevent drift on flat frames.
      const biasedSad = sad + (Math.abs(dx) + Math.abs(dy)) * 8;
      if (biasedSad < bestSad) {
        bestSad = biasedSad;
        bestDx = dx;
        bestDy = dy;
      }
    }
  }

  return {
    dx: bestDx * stride * (TELESTRATOR_VIEWBOX_W / frameW),
    dy: bestDy * stride * (TELESTRATOR_VIEWBOX_H / frameH),
  };
}

/**
 * Applies a zero-phase 3-tap `[0.2, 0.6, 0.2]` smoothing pass to remove detection jitter
 * without introducing temporal lag. Keeps the first keyframe anchored.
 * @param {Array<{ t: number, x: number, y: number }>} keyframes
 * @returns {Array<{ t: number, x: number, y: number }>}
 */
export function smoothKeyframesZeroPhase(keyframes) {
  if (!Array.isArray(keyframes) || keyframes.length < 3) {
    return Array.isArray(keyframes) ? [...keyframes] : [];
  }
  const out = keyframes.map(k => ({ ...k }));
  for (let i = 1; i < keyframes.length - 1; i += 1) {
    const prev = keyframes[i - 1];
    const curr = keyframes[i];
    const next = keyframes[i + 1];
    out[i] = {
      t: curr.t,
      x: Math.round((0.2 * prev.x + 0.6 * curr.x + 0.2 * next.x) * 100) / 100,
      y: Math.round((0.2 * prev.y + 0.6 * curr.y + 0.2 * next.y) * 100) / 100,
    };
  }
  return out;
}

/**
 * Locks onto the detected player closest to the user's initial circle coordinates.
 * @param {Array<object>} detections
 * @param {number} startX
 * @param {number} startY
 * @param {number} [maxSnapDist=220]
 * @returns {object|null}
 */
export function selectInitialTarget(
  detections,
  startX,
  startY,
  maxSnapDist = 220
) {
  if (!Array.isArray(detections) || detections.length === 0) return null;

  let best = null;
  let bestCost = Infinity;

  for (const det of detections) {
    const distToFoot = Math.hypot(det.footX - startX, det.footY - startY);
    const insideBox =
      startX >= det.x1 - 24 &&
      startX <= det.x2 + 24 &&
      startY >= det.y1 - 12 &&
      startY <= det.y2 + 32;

    const effectiveDist = insideBox ? distToFoot * 0.65 : distToFoot;
    if (distToFoot > maxSnapDist && !insideBox) continue;

    if (effectiveDist < bestCost) {
      bestCost = effectiveDist;
      best = det;
    }
  }

  return best;
}

/**
 * Matches the locked player across frames using Kalman prediction, IoU, and team jersey color.
 * @param {{
 *   detections: Array<object>,
 *   predictedX: number,
 *   predictedY: number,
 *   lastBox?: { x1: number, y1: number, x2: number, y2: number, h?: number }|null,
 *   refHistogram?: Float32Array|null,
 *   frameData?: Uint8ClampedArray|Uint8Array|null,
 *   frameW?: number,
 *   frameH?: number,
 *   missedFrames?: number,
 *   minColorSimilarity?: number,
 * }} params
 * @returns {{ detection: object, score: number, colorSim: number, histogram: Float32Array|null }|null}
 */
export function matchTargetDetection({
  detections,
  predictedX,
  predictedY,
  lastBox = null,
  refHistogram = null,
  refSignature = null,
  frameData = null,
  frameW = 0,
  frameH = 0,
  missedFrames = 0,
  minColorSimilarity = 0.45,
}) {
  if (!Array.isArray(detections) || detections.length === 0) return null;

  const refHeight = Math.max(60, lastBox?.h || 140);
  const maxGateDist = Math.min(280, refHeight * (1.05 + missedFrames * 0.28));

  let bestMatch = null;
  let bestScore = -1;

  for (const det of detections) {
    const dist = Math.hypot(det.footX - predictedX, det.footY - predictedY);
    if (dist > maxGateDist) continue;

    const distScore = Math.max(0, 1 - dist / maxGateDist);
    const iouScore = lastBox ? computeIoU(det, lastBox) : 0;
    const heightScore = lastBox?.h
      ? Math.max(0, 1 - Math.abs((det.h || refHeight) - refHeight) / Math.max(40, refHeight))
      : 1;

    let colorSim = 1;
    let detHist = null;
    let detSignature = null;
    if (frameData && frameW > 0 && frameH > 0) {
      if (refSignature) {
        detSignature = extractPlayerSignature(frameData, frameW, frameH, det.normBox);
        if (detSignature) {
          colorSim = comparePlayerSignatures(refSignature, detSignature);
          if (colorSim < minColorSimilarity) continue;
        }
      } else if (refHistogram) {
        detHist = extractJerseyHistogram(frameData, frameW, frameH, det.normBox);
        if (detHist) {
          colorSim = compareHistograms(refHistogram, detHist);
          if (colorSim < minColorSimilarity) continue;
        }
      }
    }

    const hasAppearance = Boolean(refSignature || refHistogram);
    const totalScore = hasAppearance
      ? 0.35 * distScore + 0.2 * iouScore + 0.35 * colorSim + 0.1 * heightScore
      : 0.65 * distScore + 0.25 * iouScore + 0.1 * heightScore;

    if (totalScore > bestScore) {
      bestScore = totalScore;
      bestMatch = {
        detection: det,
        score: totalScore,
        colorSim,
        histogram: detHist || detSignature?.jersey || null,
        signature: detSignature,
      };
    }
  }

  return bestMatch;
}

function seekVideoToTime(videoEl, targetTime, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }

    const clamped = Math.max(0, Math.min(videoEl.duration || targetTime, targetTime));
    if (Math.abs((videoEl.currentTime || 0) - clamped) < 0.015) {
      resolve();
      return;
    }

    let settled = false;
    const cleanup = () => {
      videoEl.removeEventListener('seeked', onSeeked);
      signal?.removeEventListener('abort', onAbort);
    };
    const onSeeked = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new DOMException('Aborted', 'AbortError'));
    };

    videoEl.addEventListener('seeked', onSeeked, { once: true });
    signal?.addEventListener('abort', onAbort, { once: true });
    videoEl.currentTime = clamped;
  });
}

function sampleJerseyFrameData(videoEl) {
  const ctx = getJerseySampleCtx();
  ctx.drawImage(videoEl, 0, 0, JERSEY_SAMPLE_W, JERSEY_SAMPLE_H);
  return ctx.getImageData(0, 0, JERSEY_SAMPLE_W, JERSEY_SAMPLE_H).data;
}

export function toViewBoxCoords(pctX, pctY) {
  return {
    x: (Number(pctX) / 100) * TELESTRATOR_VIEWBOX_W,
    y: (Number(pctY) / 100) * TELESTRATOR_VIEWBOX_H,
  };
}

export function toPercentageCoords(pxX, pxY) {
  return {
    x: clamp(Math.round((pxX / TELESTRATOR_VIEWBOX_W) * 10000) / 100, 0, 100),
    y: clamp(Math.round((pxY / TELESTRATOR_VIEWBOX_H) * 10000) / 100, 0, 100),
  };
}

/**
 * Tracks a player in a local HTML5 video using YOLO person detection, team jersey color Re-ID,
 * and a 2D Kalman smoother. Accepts and emits `0..100` percentage `{ t, x, y }` keyframes.
 * @param {{
 *   videoEl: HTMLVideoElement,
 *   startX: number,
 *   startY: number,
 *   startTime: number,
 *   maxDurationSec?: number,
 *   stepSec?: number,
 *   maxMissedFrames?: number,
 *   signal?: AbortSignal,
 *   detector?: object,
 *   onKeyframe?: (kf: { t: number, x: number, y: number }) => void,
 *   onProgress?: (p: number) => void,
 *   onModelProgress?: (progress: object) => void,
 * }} options
 */
export async function trackLocalPlayerWithAI({
  videoEl,
  startX,
  startY,
  startTime,
  maxDurationSec = 5,
  stepSec = 0.2,
  maxMissedFrames = 10,
  signal,
  detector: providedDetector,
  onKeyframe,
  onProgress,
  onModelProgress,
}) {
  if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) {
    throw new Error('Local video must be loaded before AI tracking.');
  }

  const detector =
    providedDetector ||
    (await loadPersonDetector({ onProgress: onModelProgress, signal }));

  const safeStart = Math.max(0, startTime || 0);
  const videoDur = Number.isFinite(videoEl.duration) ? videoEl.duration : safeStart + maxDurationSec;
  const endTime = Math.min(videoDur, safeStart + Math.max(0.2, maxDurationSec));
  const totalSteps = Math.max(1, Math.floor((endTime - safeStart) / stepSec));
  const wasPlaying = !videoEl.paused;
  if (wasPlaying) videoEl.pause();

  const startPx = toViewBoxCoords(startX, startY);
  const keyframes = [{ t: Math.round(safeStart * 100) / 100, x: startX, y: startY }];
  onKeyframe?.(keyframes[0]);

  await seekVideoToTime(videoEl, safeStart, signal);
  const initFrameData = sampleJerseyFrameData(videoEl);
  let initResult = await detectPeopleInFrame(videoEl, {
    detector,
    confThreshold: 0.25,
    signal,
  });
  let initialDet = selectInitialTarget(initResult.detections, startPx.x, startPx.y, 240);

  if (!initialDet) {
    // Retry initial lock with lower confidence for small/distant corner players.
    initResult = await detectPeopleInFrame(videoEl, {
      detector,
      confThreshold: 0.12,
      signal,
    });
    initialDet = selectInitialTarget(initResult.detections, startPx.x, startPx.y, 280);
  }

  if (!initialDet) {
    throw new Error(
      `No player detected near the selected circle (${initResult.detections.length} people in frame).`
    );
  }

  let initSignature = extractPlayerSignature(
    initFrameData,
    JERSEY_SAMPLE_W,
    JERSEY_SAMPLE_H,
    initialDet.normBox
  );
  let refSignature = initSignature;
  let prevFrameData = initFrameData;
  let lastBox = initialDet;
  let lastFootX = initialDet.footX;
  let lastFootY = initialDet.footY;
  let velX = 0;
  let velY = 0;
  let missedFrames = 0;

  const anchorOffsetX = clamp(startPx.x - initialDet.footX, -20, 20);
  const anchorOffsetY = clamp(startPx.y - initialDet.footY, -15, 15);

  try {
    for (let step = 1; step <= totalSteps; step += 1) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const t = Math.min(endTime, safeStart + step * stepSec);
      await seekVideoToTime(videoEl, t, signal);

      const frameData = sampleJerseyFrameData(videoEl);
      const camShift = estimateCameraShift(
        prevFrameData,
        frameData,
        JERSEY_SAMPLE_W,
        JERSEY_SAMPLE_H
      );
      prevFrameData = frameData;

      // Predict search center using camera motion compensation + damped velocity.
      const predictedX = lastFootX + camShift.dx + velX * stepSec * 0.55;
      const predictedY = lastFootY + camShift.dy + velY * stepSec * 0.55;
      const shiftedLastBox = lastBox
        ? {
            ...lastBox,
            x1: lastBox.x1 + camShift.dx,
            x2: lastBox.x2 + camShift.dx,
            y1: lastBox.y1 + camShift.dy,
            y2: lastBox.y2 + camShift.dy,
          }
        : null;

      const { detections } = await detectPeopleInFrame(videoEl, {
        detector,
        confThreshold: 0.25,
        signal,
      });

      const match = matchTargetDetection({
        detections,
        predictedX,
        predictedY,
        lastBox: shiftedLastBox,
        refSignature,
        frameData,
        frameW: JERSEY_SAMPLE_W,
        frameH: JERSEY_SAMPLE_H,
        missedFrames,
      });

      if (!match) {
        missedFrames += 1;
        lastFootX = predictedX;
        lastFootY = predictedY;
        lastBox = shiftedLastBox;
        if (missedFrames > maxMissedFrames) break;
        onProgress?.(step / totalSteps);
        continue;
      }

      missedFrames = 0;
      const rawFootX = match.detection.footX;
      const rawFootY = match.detection.footY;
      // Compute player velocity in world-compensated space so camera pans don't corrupt velocity.
      velX = clamp((rawFootX - lastFootX - camShift.dx) / Math.max(0.02, stepSec), -900, 900);
      velY = clamp((rawFootY - lastFootY - camShift.dy) / Math.max(0.02, stepSec), -700, 700);
      lastFootX = rawFootX;
      lastFootY = rawFootY;
      lastBox = match.detection;

      if (match.signature && match.colorSim >= 0.8 && initSignature) {
        refSignature = blendSignatures(initSignature, match.signature, 0.25);
      }

      const pctPos = toPercentageCoords(
        rawFootX + anchorOffsetX,
        rawFootY + anchorOffsetY
      );
      const kf = {
        t: Math.round(t * 100) / 100,
        x: pctPos.x,
        y: pctPos.y,
      };
      keyframes.push(kf);
      onKeyframe?.(kf);
      onProgress?.(step / totalSteps);
    }
  } finally {
    await seekVideoToTime(videoEl, safeStart).catch(() => {});
  }

  const smoothedKeyframes = smoothKeyframesZeroPhase(keyframes);

  return {
    keyframes: smoothedKeyframes,
    trackedCount: smoothedKeyframes.length,
    provider: initResult.provider,
    lockedBox: initialDet,
  };
}
