import {
  computeIoU,
  detectPeopleInFrame,
  loadPersonDetector,
} from './ai-detector.js';
import { getHomographyAtTime, projectScreenPctToFiba } from './court-homography.js';
import {
  TELESTRATOR_VIEWBOX_H,
  TELESTRATOR_VIEWBOX_W,
} from './video-telestrator.js';

const HUE_BINS = 12;
const SAT_BINS = 3;
const GRAY_BINS = 8;
const HIST_TOTAL_BINS = HUE_BINS * SAT_BINS + GRAY_BINS;
const JERSEY_SAMPLE_W = 640;
const JERSEY_SAMPLE_H = 360;

export const BYTETRACK_HIGH_CONF = 0.45;
export const BYTETRACK_LOW_CONF = 0.15;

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

function extractRegionMeanLuma(rgbaData, frameW, frameH, normBox, yStartFrac, yEndFrac, xStartFrac, xEndFrac) {
  if (!rgbaData || !normBox || frameW <= 0 || frameH <= 0) return null;
  const boxW = normBox.x2 - normBox.x1;
  const boxH = normBox.y2 - normBox.y1;
  if (boxW <= 0 || boxH <= 0) return null;
  const sx1 = clamp(Math.floor((normBox.x1 + boxW * xStartFrac) * frameW), 0, frameW - 1);
  const sx2 = clamp(Math.ceil((normBox.x1 + boxW * xEndFrac) * frameW), sx1 + 1, frameW);
  const sy1 = clamp(Math.floor((normBox.y1 + boxH * yStartFrac) * frameH), 0, frameH - 1);
  const sy2 = clamp(Math.ceil((normBox.y1 + boxH * yEndFrac) * frameH), sy1 + 1, frameH);

  let sum = 0;
  let count = 0;
  for (let y = sy1; y < sy2; y += 1) {
    for (let x = sx1; x < sx2; x += 1) {
      const idx = (y * frameW + x) * 4;
      sum += (0.299 * rgbaData[idx] + 0.587 * rgbaData[idx + 1] + 0.114 * rgbaData[idx + 2]) / 255;
      count += 1;
    }
  }
  return count > 0 ? sum / count : null;
}

/**
 * Extracts multi-zone appearance signature (jersey, shorts, shoes, torso luma, aspect ratio) for Re-ID.
 * @param {Uint8ClampedArray|Uint8Array} rgbaData
 * @param {number} frameW
 * @param {number} frameH
 * @param {{ x1: number, y1: number, x2: number, y2: number }} normBox
 */
export function extractPlayerSignature(rgbaData, frameW, frameH, normBox) {
  if (!rgbaData || !normBox || frameW <= 0 || frameH <= 0) return null;
  // Tighter torso crop avoids sampling background paint/court on distant camera angles.
  const jersey = extractRegionHistogram(rgbaData, frameW, frameH, normBox, 0.22, 0.46, 0.32, 0.68);
  if (!jersey) return null;
  const jerseyLuma = extractRegionMeanLuma(rgbaData, frameW, frameH, normBox, 0.22, 0.46, 0.32, 0.68);
  const shorts = extractRegionHistogram(rgbaData, frameW, frameH, normBox, 0.52, 0.72, 0.3, 0.7);
  const shoes = extractRegionHistogram(rgbaData, frameW, frameH, normBox, 0.8, 0.96, 0.32, 0.68);
  const boxW = Math.max(1e-4, normBox.x2 - normBox.x1);
  const boxH = Math.max(1e-4, normBox.y2 - normBox.y1);
  return {
    jersey,
    jerseyLuma,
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
  let weightedSum = 0.65 * compareHistograms(sigA.jersey, sigB.jersey);
  let totalWeight = 0.65;

  if (sigA.shorts && sigB.shorts) {
    weightedSum += 0.22 * compareHistograms(sigA.shorts, sigB.shorts);
    totalWeight += 0.22;
  }
  if (sigA.shoes && sigB.shoes) {
    weightedSum += 0.13 * compareHistograms(sigA.shoes, sigB.shoes);
    totalWeight += 0.13;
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
  const luma = Number.isFinite(baseSig.jerseyLuma) && Number.isFinite(nextSig.jerseyLuma)
    ? (1 - alpha) * baseSig.jerseyLuma + alpha * nextSig.jerseyLuma
    : (baseSig.jerseyLuma ?? nextSig.jerseyLuma ?? null);
  return {
    jersey: blendHistograms(baseSig.jersey, nextSig.jersey, alpha),
    jerseyLuma: luma,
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
  minIou = 0,
}) {
  if (!Array.isArray(detections) || detections.length === 0) return null;

  const refHeight = Math.max(60, lastBox?.h || 140);
  const maxGateDist = Math.min(185, refHeight * (0.68 + Math.min(missedFrames, 3) * 0.16));

  let bestMatch = null;
  let bestScore = -1;

  for (const det of detections) {
    const dist = Math.hypot(det.footX - predictedX, det.footY - predictedY);
    if (dist > maxGateDist) continue;

    const distScore = Math.max(0, 1 - dist / maxGateDist);
    const iouScore = lastBox ? computeIoU(det, lastBox) : 0;
    if (lastBox && minIou > 0 && iouScore < minIou) continue;
    const heightScore = lastBox?.h
      ? Math.max(0, 1 - Math.abs((det.h || refHeight) - refHeight) / Math.max(40, refHeight))
      : 1;
    const refAspect = lastBox?.w && lastBox?.h ? lastBox.w / Math.max(1, lastBox.h) : null;
    const detAspect = det.w && det.h ? det.w / Math.max(1, det.h) : null;
    const aspectScore = refAspect && detAspect
      ? Math.max(0, 1 - Math.abs(detAspect - refAspect) / Math.max(0.25, refAspect))
      : 1;

    let colorSim = 1;
    let detHist = null;
    let detSignature = null;
    if (frameData && frameW > 0 && frameH > 0) {
      if (refSignature) {
        detSignature = extractPlayerSignature(frameData, frameW, frameH, det.normBox);
        if (detSignature) {
          // Hard gate on upper-torso brightness so dark jerseys (navy/black) never jump onto white jerseys.
          if (
            Number.isFinite(refSignature.jerseyLuma) &&
            Number.isFinite(detSignature.jerseyLuma) &&
            Math.abs(refSignature.jerseyLuma - detSignature.jerseyLuma) > 0.34
          ) {
            continue;
          }
          // Hard gate on upper-torso jersey color alone so shared court/paint backgrounds
          // under shorts/shoes can never let an opponent jersey pass.
          const jerseySim = compareHistograms(refSignature.jersey, detSignature.jersey);
          if (jerseySim < Math.max(0.5, minColorSimilarity * 0.92)) continue;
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
      ? 0.32 * distScore + 0.2 * iouScore + 0.33 * colorSim + 0.08 * heightScore + 0.07 * aspectScore
      : 0.6 * distScore + 0.22 * iouScore + 0.1 * heightScore + 0.08 * aspectScore;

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

/**
 * Splits detections into ByteTrack high-score and low-score buckets.
 * Detections below `lowThresh` are discarded as background noise.
 * @param {Array<object>} detections
 * @param {number} [highThresh=BYTETRACK_HIGH_CONF]
 * @param {number} [lowThresh=BYTETRACK_LOW_CONF]
 * @returns {{ high: Array<object>, low: Array<object> }}
 */
export function splitDetectionsByScore(
  detections,
  highThresh = BYTETRACK_HIGH_CONF,
  lowThresh = BYTETRACK_LOW_CONF
) {
  const high = [];
  const low = [];
  if (!Array.isArray(detections)) return { high, low };

  for (const det of detections) {
    const score = Number(det?.score ?? det?.confidence ?? 1);
    if (score >= highThresh) high.push(det);
    else if (score >= lowThresh) low.push(det);
  }
  return { high, low };
}

/**
 * ByteTrack-style two-stage target matcher.
 * Stage 1 matches high-confidence detections normally.
 * Stage 2 recovers occluded/blurred targets using low-confidence detections
 * with stricter appearance and IoU gates so tracks survive short drops without ID switches.
 * @param {object} params
 * @returns {(object & { stage: 'high' | 'low' }) | null}
 */
export function matchTargetByteTrack({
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
  highThresh = BYTETRACK_HIGH_CONF,
  lowThresh = BYTETRACK_LOW_CONF,
  minColorSimilarity = 0.45,
  lowStageMinIou = 0.15,
  lowStageMinColorSimilarity = 0.62,
}) {
  const { high, low } = splitDetectionsByScore(detections, highThresh, lowThresh);

  const highMatch = matchTargetDetection({
    detections: high,
    predictedX,
    predictedY,
    lastBox,
    refHistogram,
    refSignature,
    frameData,
    frameW,
    frameH,
    missedFrames,
    minColorSimilarity,
    minIou: 0,
  });
  if (highMatch) return { ...highMatch, stage: 'high' };

  if (low.length === 0) return null;

  const lowMatch = matchTargetDetection({
    detections: low,
    predictedX,
    predictedY,
    lastBox,
    refHistogram,
    refSignature,
    frameData,
    frameW,
    frameH,
    missedFrames,
    minColorSimilarity: Math.max(minColorSimilarity, lowStageMinColorSimilarity),
    minIou: missedFrames > 2 ? 0 : lowStageMinIou,
  });
  return lowMatch ? { ...lowMatch, stage: 'low' } : null;
}

/**
 * Flags sudden single-step jumps or merged/widened bounding boxes typical of
 * two players crossing paths so the tracker holds its predicted position briefly.
 * @param {{
 *   prevBox?: { footX?: number, footY?: number, w?: number, h?: number, x1?: number, x2?: number, y1?: number, y2?: number }|null,
 *   nextDet: { footX: number, footY: number, w?: number, h?: number },
 *   camShift?: { dx: number, dy: number },
 *   stepSec?: number,
 *   missedFrames?: number,
 * }} params
 * @returns {boolean}
 */
export function isSuspiciousJumpOrOcclusion({
  prevBox,
  nextDet,
  camShift = { dx: 0, dy: 0 },
  stepSec = 0.2,
  missedFrames = 0,
}) {
  if (!prevBox || !nextDet || missedFrames > 2) return false;

  const prevFootX = prevBox.footX ?? ((prevBox.x1 + prevBox.x2) / 2);
  const prevFootY = prevBox.footY ?? prevBox.y2;
  const worldDx = nextDet.footX - prevFootX - (camShift.dx || 0);
  const worldDy = nextDet.footY - prevFootY - (camShift.dy || 0);
  const worldDist = Math.hypot(worldDx, worldDy);
  const speed = worldDist / Math.max(0.02, stepSec);

  // Unrealistic single-frame teleport during active tracking (fast breaks can hit 850-1200 px/s).
  if (missedFrames === 0 && speed > 1400) return true;

  // Sudden box width/height surge during overlap (striding limbs can reach ~1.7x width).
  const prevW = prevBox.w ?? ((prevBox.x2 ?? 0) - (prevBox.x1 ?? 0));
  const prevH = prevBox.h ?? ((prevBox.y2 ?? 0) - (prevBox.y1 ?? 0));
  if (missedFrames <= 1 && prevW > 10 && prevH > 20 && nextDet.w && nextDet.h) {
    const heightRatio = nextDet.h / prevH;
    const widthRatio = nextDet.w / prevW;
    if (heightRatio > 2.0 || heightRatio < 0.5 || widthRatio > 2.2) {
      return true;
    }
  }

  return false;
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
 * Filter YOLO person detections using the calibrated FIBA court homography so bench/crowd
 * detections far outside the playing area are ignored. Falls back to the full list when no
 * calibration is present or if filtering would eliminate every detection.
 */
export function filterDetectionsByCourt(detections, calibration, time, margin = 20) {
  if (!Array.isArray(detections) || !detections.length || !calibration) {
    return Array.isArray(detections) ? detections : [];
  }
  const homography = getHomographyAtTime(calibration, time);
  if (!homography?.screenToFiba) return detections;

  const inside = detections.filter((det) => {
    const footPct = toPercentageCoords(det.footX, det.footY);
    const projected = projectScreenPctToFiba(homography.screenToFiba, footPct.x, footPct.y, margin);
    return projected ? projected.insideCourt : true;
  });
  return inside.length > 0 ? inside : detections;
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
 *   calibration?: object | null,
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
  maxMissedFrames = 15,
  calibration = null,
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
  const warnings = [];
  onKeyframe?.(keyframes[0]);

  await seekVideoToTime(videoEl, safeStart, signal);
  const initFrameData = sampleJerseyFrameData(videoEl);
  let initResult = await detectPeopleInFrame(videoEl, {
    detector,
    confThreshold: 0.25,
    signal,
  });
  let initDets = filterDetectionsByCourt(initResult.detections, calibration, safeStart);
  let initialDet = selectInitialTarget(initDets, startPx.x, startPx.y, 240);

  if (!initialDet) {
    // Retry initial lock with lower confidence for small/distant corner players.
    initResult = await detectPeopleInFrame(videoEl, {
      detector,
      confThreshold: 0.12,
      signal,
    });
    initDets = filterDetectionsByCourt(initResult.detections, calibration, safeStart);
    initialDet = selectInitialTarget(initDets, startPx.x, startPx.y, 280);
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

      const { detections: rawDets } = await detectPeopleInFrame(videoEl, {
        detector,
        confThreshold: BYTETRACK_LOW_CONF,
        signal,
      });
      const detections = filterDetectionsByCourt(rawDets, calibration, t);

      const match = matchTargetByteTrack({
        detections,
        predictedX,
        predictedY,
        lastBox: shiftedLastBox,
        refSignature,
        frameData,
        frameW: JERSEY_SAMPLE_W,
        frameH: JERSEY_SAMPLE_H,
        missedFrames,
        minColorSimilarity: 0.56,
        lowStageMinColorSimilarity: 0.72,
      });

      const stepJump = match
        ? Math.hypot(match.detection.footX - lastFootX - camShift.dx, match.detection.footY - lastFootY - camShift.dy)
        : 0;
      const isSpike = match && (
        ((match.stage === 'low' || match.colorSim < 0.78) && isSuspiciousJumpOrOcclusion({
          prevBox: lastBox,
          nextDet: match.detection,
          camShift,
          stepSec,
          missedFrames,
        })) ||
        (missedFrames === 0 && stepJump > 115 && match.colorSim < 0.85)
      );

      if (!match || isSpike) {
        if (isSpike) {
          warnings.push({ t: Math.round(t * 100) / 100, reason: 'occlusion' });
        }
        missedFrames += 1;
        lastFootX = predictedX;
        lastFootY = predictedY;
        lastBox = shiftedLastBox;
        velX *= 0.65;
        velY *= 0.65;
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

      // Only update the appearance reference from high-confidence, strong-similarity detections.
      if (match.stage === 'high' && match.signature && match.colorSim >= 0.85 && initSignature) {
        refSignature = blendSignatures(initSignature, match.signature, 0.2);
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
    warnings,
    provider: initResult.provider,
    lockedBox: initialDet,
  };
}

/**
 * Tracks multiple Player Circles simultaneously in a single YOLO detection pass per frame.
 * Reserves matched detections across targets so overlapping players resist ID collapse.
 */
export async function trackMultiplePlayersWithAI({
  videoEl,
  targets,
  startTime,
  maxDurationSec = 5,
  stepSec = 0.06,
  maxMissedFrames = 15,
  calibration = null,
  signal,
  detector: providedDetector,
  onTargetKeyframe,
  onProgress,
  onModelProgress,
}) {
  if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) {
    throw new Error('Local video must be loaded before AI tracking.');
  }
  if (!Array.isArray(targets) || !targets.length) {
    throw new Error('No player circles selected for multi-player tracking.');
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

  await seekVideoToTime(videoEl, safeStart, signal);
  const initFrameData = sampleJerseyFrameData(videoEl);
  let initResult = await detectPeopleInFrame(videoEl, {
    detector,
    confThreshold: 0.2,
    signal,
  });
  let initDets = filterDetectionsByCourt(initResult.detections, calibration, safeStart);

  // Retry once at lower confidence if any target isn't matched on first pass.
  const usedInit = new Set();
  const trackStates = [];
  const skippedIds = [];

  for (const tgt of targets) {
    const startPx = toViewBoxCoords(tgt.startX, tgt.startY);
    const available = initDets.filter(d => !usedInit.has(d));
    let initialDet = selectInitialTarget(available, startPx.x, startPx.y, 240);
    if (!initialDet && available.length === 0) {
      initialDet = selectInitialTarget(initDets, startPx.x, startPx.y, 240);
    }
    if (!initialDet) {
      skippedIds.push(tgt.id);
      continue;
    }
    usedInit.add(initialDet);
    const initSig = extractPlayerSignature(initFrameData, JERSEY_SAMPLE_W, JERSEY_SAMPLE_H, initialDet.normBox);
    const initKf = { t: Math.round(safeStart * 100) / 100, x: tgt.startX, y: tgt.startY };
    onTargetKeyframe?.(tgt.id, initKf);
    trackStates.push({
      id: tgt.id,
      initSignature: initSig,
      refSignature: initSig,
      lastBox: initialDet,
      lastFootX: initialDet.footX,
      lastFootY: initialDet.footY,
      velX: 0,
      velY: 0,
      missedFrames: 0,
      anchorOffsetX: clamp(startPx.x - initialDet.footX, -20, 20),
      anchorOffsetY: clamp(startPx.y - initialDet.footY, -15, 15),
      keyframes: [initKf],
      warnings: [],
    });
  }

  if (!trackStates.length) {
    throw new Error(
      `No players detected near the circles (${initResult.detections.length} people in frame).`
    );
  }

  let prevFrameData = initFrameData;
  try {
    for (let step = 1; step <= totalSteps; step += 1) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const active = trackStates.filter(ts => ts.missedFrames <= maxMissedFrames);
      if (!active.length) break;

      const t = Math.min(endTime, safeStart + step * stepSec);
      await seekVideoToTime(videoEl, t, signal);
      const frameData = sampleJerseyFrameData(videoEl);
      const camShift = estimateCameraShift(prevFrameData, frameData, JERSEY_SAMPLE_W, JERSEY_SAMPLE_H);
      prevFrameData = frameData;

      const { detections: rawDets } = await detectPeopleInFrame(videoEl, {
        detector,
        confThreshold: BYTETRACK_LOW_CONF,
        signal,
      });
      const frameDets = filterDetectionsByCourt(rawDets, calibration, t);

      // Compute predictions once per target, then perform globally scored 1-to-1 assignment
      // so overlapping players claim their strongest jersey + motion match instead of stealing by list order.
      const predictions = new Map();
      const candidatePairs = [];
      for (const ts of active) {
        const predictedX = ts.lastFootX + camShift.dx + ts.velX * stepSec * 0.55;
        const predictedY = ts.lastFootY + camShift.dy + ts.velY * stepSec * 0.55;
        const shiftedLastBox = ts.lastBox
          ? {
              ...ts.lastBox,
              x1: ts.lastBox.x1 + camShift.dx,
              x2: ts.lastBox.x2 + camShift.dx,
              y1: ts.lastBox.y1 + camShift.dy,
              y2: ts.lastBox.y2 + camShift.dy,
            }
          : null;
        predictions.set(ts.id, { predictedX, predictedY, shiftedLastBox });

        const match = matchTargetByteTrack({
          detections: frameDets,
          predictedX,
          predictedY,
          lastBox: shiftedLastBox,
          refSignature: ts.refSignature,
          frameData,
          frameW: JERSEY_SAMPLE_W,
          frameH: JERSEY_SAMPLE_H,
          missedFrames: ts.missedFrames,
          minColorSimilarity: 0.56,
          lowStageMinColorSimilarity: 0.72,
        });
        if (match) {
          candidatePairs.push({ ts, match });
        }
      }

      // Also fallback per unassigned target against remaining detections if its top choice was claimed.
      candidatePairs.sort((a, b) => {
        if (a.ts.missedFrames !== b.ts.missedFrames) return a.ts.missedFrames - b.ts.missedFrames;
        return b.match.score - a.match.score;
      });
      const assignedByTarget = new Map();
      const claimed = new Set();
      for (const pair of candidatePairs) {
        if (assignedByTarget.has(pair.ts.id) || claimed.has(pair.match.detection)) continue;
        assignedByTarget.set(pair.ts.id, pair.match);
        claimed.add(pair.match.detection);
      }

      for (const ts of active) {
        const { predictedX, predictedY, shiftedLastBox } = predictions.get(ts.id);
        let match = assignedByTarget.get(ts.id) || null;
        if (!match) {
          const remaining = frameDets.filter(d => !claimed.has(d));
          match = matchTargetByteTrack({
            detections: remaining,
            predictedX,
            predictedY,
            lastBox: shiftedLastBox,
            refSignature: ts.refSignature,
            frameData,
            frameW: JERSEY_SAMPLE_W,
            frameH: JERSEY_SAMPLE_H,
            missedFrames: ts.missedFrames,
            minColorSimilarity: 0.56,
            lowStageMinColorSimilarity: 0.72,
          });
        }

        const stepJump = match
          ? Math.hypot(match.detection.footX - ts.lastFootX - camShift.dx, match.detection.footY - ts.lastFootY - camShift.dy)
          : 0;
        const isSpike = match && (
          ((match.stage === 'low' || match.colorSim < 0.78) && isSuspiciousJumpOrOcclusion({
            prevBox: ts.lastBox,
            nextDet: match.detection,
            camShift,
            stepSec,
            missedFrames: ts.missedFrames,
          })) ||
          (ts.missedFrames === 0 && stepJump > 115 && match.colorSim < 0.85)
        );

        if (!match || isSpike) {
          if (isSpike) {
            ts.warnings.push({ t: Math.round(t * 100) / 100, reason: 'occlusion' });
          }
          ts.missedFrames += 1;
          ts.lastFootX = predictedX;
          ts.lastFootY = predictedY;
          ts.lastBox = shiftedLastBox;
          ts.velX *= 0.65;
          ts.velY *= 0.65;
          continue;
        }

        claimed.add(match.detection);
        ts.missedFrames = 0;
        const rawFootX = match.detection.footX;
        const rawFootY = match.detection.footY;
        ts.velX = clamp((rawFootX - ts.lastFootX - camShift.dx) / Math.max(0.02, stepSec), -900, 900);
        ts.velY = clamp((rawFootY - ts.lastFootY - camShift.dy) / Math.max(0.02, stepSec), -700, 700);
        ts.lastFootX = rawFootX;
        ts.lastFootY = rawFootY;
        ts.lastBox = match.detection;

        if (match.stage === 'high' && match.signature && match.colorSim >= 0.85 && ts.initSignature) {
          ts.refSignature = blendSignatures(ts.initSignature, match.signature, 0.2);
        }

        const pctPos = toPercentageCoords(rawFootX + ts.anchorOffsetX, rawFootY + ts.anchorOffsetY);
        const kf = { t: Math.round(t * 100) / 100, x: pctPos.x, y: pctPos.y };
        ts.keyframes.push(kf);
        onTargetKeyframe?.(ts.id, kf);
      }

      onProgress?.(step / totalSteps);
    }
  } finally {
    await seekVideoToTime(videoEl, safeStart).catch(() => {});
  }

  return {
    provider: initResult.provider,
    skippedIds,
    results: trackStates.map(ts => ({
      id: ts.id,
      keyframes: smoothKeyframesZeroPhase(ts.keyframes),
      trackedCount: ts.keyframes.length,
      warnings: ts.warnings,
    })),
  };
}
