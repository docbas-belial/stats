import { describe, expect, it } from 'vitest';
import {
  compareHistograms,
  comparePlayerSignatures,
  createKalmanTracker2D,
  estimateCameraShift,
  extractJerseyHistogram,
  extractPlayerSignature,
  filterDetectionsByCourt,
  isSuspiciousJumpOrOcclusion,
  matchTargetByteTrack,
  matchTargetDetection,
  selectInitialTarget,
  smoothKeyframesZeroPhase,
  splitDetectionsByScore,
  toPercentageCoords,
  toViewBoxCoords,
} from '../src/features/video-analysis/ai-tracker.js';

function createSolidBoxFrame(w, h, normBox, rgba) {
  const data = new Uint8ClampedArray(w * h * 4);
  const x1 = Math.floor(normBox.x1 * w);
  const x2 = Math.ceil(normBox.x2 * w);
  const y1 = Math.floor(normBox.y1 * h);
  const y2 = Math.ceil(normBox.y2 * h);

  for (let y = y1; y < y2; y += 1) {
    for (let x = x1; x < x2; x += 1) {
      const idx = (y * w + x) * 4;
      data[idx] = rgba[0];
      data[idx + 1] = rgba[1];
      data[idx + 2] = rgba[2];
      data[idx + 3] = 255;
    }
  }
  return data;
}

describe('video-ai-tracker', () => {
  it('smooths noisy measurements and predicts motion with Kalman 2D tracker', () => {
    const kf = createKalmanTracker2D(400, 500);
    // Player moving right (+20 per 0.2s) with slight jitter
    const steps = [
      { measX: 422, measY: 502 },
      { measX: 439, measY: 499 },
      { measX: 463, measY: 501 },
      { measX: 478, measY: 500 },
    ];

    let state = kf.getState();
    for (const s of steps) {
      kf.predict(0.2);
      state = kf.update(s.measX, s.measY);
    }

    expect(state.x).toBeGreaterThan(465);
    expect(state.x).toBeLessThan(485);
    expect(state.vx).toBeGreaterThan(50);

    const nextPred = kf.predict(0.2);
    expect(nextPred.x).toBeGreaterThan(state.x);
  });

  it('distinguishes team jersey colors via histogram comparison', () => {
    const w = 80;
    const h = 45;
    const box = { x1: 0.2, y1: 0.2, x2: 0.4, y2: 0.8 };

    const blueFrame = createSolidBoxFrame(w, h, box, [20, 90, 230]);
    const blueFrame2 = createSolidBoxFrame(w, h, box, [30, 100, 220]);
    const redFrame = createSolidBoxFrame(w, h, box, [225, 30, 30]);
    const whiteFrame = createSolidBoxFrame(w, h, box, [215, 220, 225]);
    const tealFrame = createSolidBoxFrame(w, h, box, [45, 145, 135]);

    const hBlue1 = extractJerseyHistogram(blueFrame, w, h, box);
    const hBlue2 = extractJerseyHistogram(blueFrame2, w, h, box);
    const hRed = extractJerseyHistogram(redFrame, w, h, box);
    const hWhite = extractJerseyHistogram(whiteFrame, w, h, box);
    const hTeal = extractJerseyHistogram(tealFrame, w, h, box);

    expect(compareHistograms(hBlue1, hBlue2)).toBeGreaterThan(0.95);
    expect(compareHistograms(hBlue1, hRed)).toBeLessThan(0.1);
    expect(compareHistograms(hWhite, hTeal)).toBeLessThan(0.1);
  });

  it('locks onto the closest player detection near the circle', () => {
    const detections = [
      { x1: 100, y1: 200, x2: 180, y2: 420, footX: 140, footY: 420, h: 220 },
      { x1: 760, y1: 220, x2: 840, y2: 460, footX: 800, footY: 460, h: 240 },
    ];

    const selected = selectInitialTarget(detections, 808, 452);
    expect(selected).not.toBeNull();
    expect(selected.footX).toBe(800);

    const none = selectInitialTarget(detections, 1450, 850);
    expect(none).toBeNull();
  });

  it('converts between 0..100 percentage and 1600x900 viewBox coordinates', () => {
    const px = toViewBoxCoords(50, 25);
    expect(px.x).toBe(800);
    expect(px.y).toBe(225);

    const pct = toPercentageCoords(1200, 675);
    expect(pct.x).toBe(75);
    expect(pct.y).toBe(75);
  });

  it('prevents jumping onto an opponent wearing a different jersey color during a screen', () => {
    const w = 160;
    const h = 90;

    const targetNorm = { x1: 0.48, y1: 0.2, x2: 0.56, y2: 0.6 };
    const opponentNorm = { x1: 0.45, y1: 0.2, x2: 0.53, y2: 0.6 };

    // Reference player wears white/light-blue jersey
    const refFrame = createSolidBoxFrame(w, h, targetNorm, [235, 240, 250]);
    const refHist = extractJerseyHistogram(refFrame, w, h, targetNorm);

    // Current frame: opponent (dark red) is slightly closer to predictedX (784) than target (832)
    const frame = new Uint8ClampedArray(w * h * 4);
    const oppData = createSolidBoxFrame(w, h, opponentNorm, [200, 25, 25]);
    const tgtData = createSolidBoxFrame(w, h, targetNorm, [235, 240, 250]);
    for (let i = 0; i < frame.length; i += 1) {
      frame[i] = tgtData[i] || oppData[i];
    }
    // Paint opponent cleanly on left side so opponent histogram is pure red
    const oppOnlyFrame = createSolidBoxFrame(w, h, { x1: 0.2, y1: 0.2, x2: 0.28, y2: 0.6 }, [200, 25, 25]);
    const tgtOnlyFrame = createSolidBoxFrame(w, h, { x1: 0.6, y1: 0.2, x2: 0.68, y2: 0.6 }, [235, 240, 250]);
    const combined = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < combined.length; i += 1) {
      combined[i] = Math.max(oppOnlyFrame[i], tgtOnlyFrame[i]);
    }

    const oppDet = {
      x1: 720,
      y1: 180,
      x2: 840,
      y2: 540,
      w: 120,
      h: 360,
      footX: 780,
      footY: 540,
      normBox: { x1: 0.2, y1: 0.2, x2: 0.28, y2: 0.6 },
    };
    const tgtDet = {
      x1: 790,
      y1: 180,
      x2: 910,
      y2: 540,
      w: 120,
      h: 360,
      footX: 850,
      footY: 540,
      normBox: { x1: 0.6, y1: 0.2, x2: 0.68, y2: 0.6 },
    };

    const match = matchTargetDetection({
      detections: [oppDet, tgtDet],
      predictedX: 790,
      predictedY: 540,
      lastBox: { x1: 740, y1: 180, x2: 860, y2: 540, h: 360 },
      refHistogram: refHist,
      frameData: combined,
      frameW: w,
      frameH: h,
    });

    expect(match).not.toBeNull();
    expect(match.detection.footX).toBe(850);
    expect(match.colorSim).toBeGreaterThan(0.9);
  });

  it('estimates horizontal camera pan shift on synthetic luma patterns', () => {
    const w = 160;
    const h = 90;
    const makePatternFrame = (offsetX) => {
      const buf = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const idx = (y * w + x) * 4;
          const v = Math.floor(128 + 100 * Math.sin((x - offsetX) * 0.18));
          buf[idx] = v;
          buf[idx + 1] = v;
          buf[idx + 2] = v;
          buf[idx + 3] = 255;
        }
      }
      return buf;
    };

    const prev = makePatternFrame(0);
    // Pattern shifts +16px right in 160x90 -> bestDx = +2 (16px in 160x90) -> +160px in 1600x900
    const curr = makePatternFrame(16);
    const shift = estimateCameraShift(prev, curr, w, h);
    expect(shift.dx).toBe(160);
    expect(shift.dy).toBe(0);
  });

  it('distinguishes same-jersey teammates using multi-zone shorts and shoes signature', () => {
    const w = 160;
    const h = 90;
    const normBox = { x1: 0.3, y1: 0.1, x2: 0.5, y2: 0.9 };
    const makePlayerFrame = (shortsRgb, shoesRgb) => {
      const buf = new Uint8ClampedArray(w * h * 4);
      for (let y = Math.floor(normBox.y1 * h); y < Math.ceil(normBox.y2 * h); y += 1) {
        const relY = (y / h - normBox.y1) / (normBox.y2 - normBox.y1);
        const rgb = relY < 0.5 ? [240, 240, 240] : relY < 0.76 ? shortsRgb : shoesRgb;
        for (let x = Math.floor(normBox.x1 * w); x < Math.ceil(normBox.x2 * w); x += 1) {
          const idx = (y * w + x) * 4;
          buf[idx] = rgb[0];
          buf[idx + 1] = rgb[1];
          buf[idx + 2] = rgb[2];
          buf[idx + 3] = 255;
        }
      }
      return buf;
    };

    const sigTarget = extractPlayerSignature(makePlayerFrame([20, 60, 220], [230, 40, 40]), w, h, normBox);
    const sigTeammate = extractPlayerSignature(makePlayerFrame([20, 20, 20], [240, 240, 240]), w, h, normBox);

    expect(comparePlayerSignatures(sigTarget, sigTarget)).toBeCloseTo(1, 3);
    expect(comparePlayerSignatures(sigTarget, sigTeammate)).toBeLessThan(0.7);
  });

  it('smooths keyframes with zero-phase filter while keeping start anchor', () => {
    const smoothed = smoothKeyframesZeroPhase([
      { t: 0, x: 10, y: 20 },
      { t: 0.07, x: 15, y: 25 },
      { t: 0.14, x: 20, y: 30 },
    ]);
    expect(smoothed[0]).toEqual({ t: 0, x: 10, y: 20 });
    expect(smoothed[1]).toEqual({ t: 0.07, x: 15, y: 25 });
    expect(smoothed[2]).toEqual({ t: 0.14, x: 20, y: 30 });
  });

  it('splits detections into ByteTrack high and low score buckets', () => {
    const dets = [
      { id: 'h1', score: 0.82 },
      { id: 'h2', score: 0.45 },
      { id: 'l1', score: 0.3 },
      { id: 'l2', score: 0.15 },
      { id: 'drop', score: 0.1 },
    ];
    const { high, low } = splitDetectionsByScore(dets);
    expect(high.map(d => d.id)).toEqual(['h1', 'h2']);
    expect(low.map(d => d.id)).toEqual(['l1', 'l2']);
  });

  it('recovers occluded targets via ByteTrack Stage 2 low-score matching without switching jerseys', () => {
    const w = 160;
    const h = 90;
    const boxNorm = { x1: 0.4, y1: 0.2, x2: 0.5, y2: 0.7 };
    const refFrame = createSolidBoxFrame(w, h, boxNorm, [20, 90, 230]);
    const refHist = extractJerseyHistogram(refFrame, w, h, boxNorm);

    const oppNorm = { x1: 0.1, y1: 0.2, x2: 0.2, y2: 0.7 };
    const oppFrame = createSolidBoxFrame(w, h, oppNorm, [220, 30, 30]);
    const combined = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < combined.length; i += 1) {
      combined[i] = Math.max(refFrame[i], oppFrame[i]);
    }

    const lowTarget = {
      x1: 650,
      y1: 185,
      x2: 810,
      y2: 635,
      w: 160,
      h: 450,
      footX: 730,
      footY: 635,
      score: 0.24,
      normBox: boxNorm,
    };
    const highWrongColor = {
      x1: 640,
      y1: 180,
      x2: 800,
      y2: 630,
      w: 160,
      h: 450,
      footX: 720,
      footY: 630,
      score: 0.78,
      normBox: oppNorm,
    };

    const match = matchTargetByteTrack({
      detections: [highWrongColor, lowTarget],
      predictedX: 720,
      predictedY: 630,
      lastBox: { x1: 640, y1: 180, x2: 800, y2: 630, h: 450 },
      refHistogram: refHist,
      frameData: combined,
      frameW: w,
      frameH: h,
    });

    expect(match).not.toBeNull();
    expect(match.stage).toBe('low');
    expect(match.detection.footX).toBe(730);
  });

  it('rejects low-score noise detections that have insufficient IoU overlap', () => {
    const lowFar = {
      x1: 900,
      y1: 180,
      x2: 1020,
      y2: 540,
      w: 120,
      h: 360,
      footX: 960,
      footY: 540,
      score: 0.2,
    };

    const match = matchTargetByteTrack({
      detections: [lowFar],
      predictedX: 780,
      predictedY: 540,
      lastBox: { x1: 720, y1: 180, x2: 840, y2: 540, h: 360 },
      missedFrames: 0,
    });

    expect(match).toBeNull();
  });

  it('flags suspicious single-frame jumps and merged occlusion boxes', () => {
    const prevBox = { x1: 700, y1: 200, x2: 800, y2: 500, w: 100, h: 300, footX: 750, footY: 500 };

    // Clean small move -> OK
    expect(isSuspiciousJumpOrOcclusion({
      prevBox,
      nextDet: { footX: 785, footY: 505, w: 104, h: 305 },
      stepSec: 0.2,
      missedFrames: 0,
    })).toBe(false);

    // Fast break sprint (200px in 0.2s = 1000px/s) with wide stride (1.7x width) -> OK
    expect(isSuspiciousJumpOrOcclusion({
      prevBox,
      nextDet: { footX: 950, footY: 505, w: 170, h: 305 },
      stepSec: 0.2,
      missedFrames: 0,
    })).toBe(false);

    // Unrealistic single-step jump (320px in 0.2s = 1600px/s) -> flagged
    expect(isSuspiciousJumpOrOcclusion({
      prevBox,
      nextDet: { footX: 1070, footY: 500, w: 100, h: 300 },
      stepSec: 0.2,
      missedFrames: 0,
    })).toBe(true);

    // Extreme widened box (merged overlapping players, 2.4x width) -> flagged
    expect(isSuspiciousJumpOrOcclusion({
      prevBox,
      nextDet: { footX: 760, footY: 502, w: 240, h: 310 },
      stepSec: 0.2,
      missedFrames: 0,
    })).toBe(true);

    // After prolonged occlusion (missedFrames > 2), allow recovery freely
    expect(isSuspiciousJumpOrOcclusion({
      prevBox,
      nextDet: { footX: 970, footY: 500, w: 185, h: 310 },
      stepSec: 0.2,
      missedFrames: 3,
    })).toBe(false);
  });

  it('rejects an opponent wearing a different jersey even on identical court background', () => {
    const w = 160;
    const h = 90;
    const normBox = { x1: 0.4, y1: 0.2, x2: 0.5, y2: 0.8 };
    const makePlayerOnBluePaint = (jerseyRgb) => {
      const buf = new Uint8ClampedArray(w * h * 4);
      // Paint entire background with light blue court paint.
      for (let i = 0; i < buf.length; i += 4) {
        buf[i] = 95;
        buf[i + 1] = 160;
        buf[i + 2] = 225;
        buf[i + 3] = 255;
      }
      for (let y = Math.floor(normBox.y1 * h); y < Math.ceil(normBox.y2 * h); y += 1) {
        const relY = (y / h - normBox.y1) / (normBox.y2 - normBox.y1);
        // Same shoes/legs background, only upper jersey differs (white vs red).
        const rgb = relY < 0.5 ? jerseyRgb : relY < 0.72 ? [30, 30, 30] : [95, 160, 225];
        for (let x = Math.floor((normBox.x1 + 0.025) * w); x < Math.ceil((normBox.x2 - 0.025) * w); x += 1) {
          const idx = (y * w + x) * 4;
          buf[idx] = rgb[0];
          buf[idx + 1] = rgb[1];
          buf[idx + 2] = rgb[2];
          buf[idx + 3] = 255;
        }
      }
      return buf;
    };

    const whiteSig = extractPlayerSignature(makePlayerOnBluePaint([240, 242, 245]), w, h, normBox);
    const redFrame = makePlayerOnBluePaint([210, 35, 35]);

    const match = matchTargetDetection({
      detections: [{
        x1: 640,
        y1: 180,
        x2: 800,
        y2: 720,
        w: 160,
        h: 540,
        footX: 720,
        footY: 720,
        normBox,
      }],
      predictedX: 720,
      predictedY: 720,
      lastBox: { x1: 640, y1: 180, x2: 800, y2: 720, w: 160, h: 540 },
      refSignature: whiteSig,
      frameData: redFrame,
      frameW: w,
      frameH: h,
    });

    expect(match).toBeNull();
  });

  it('filters out detections outside calibrated court while falling back if all would be dropped', () => {
    const calibration = {
      preset: 'half',
      keyframes: [{
        t: 0,
        points: [
          { x: 20, y: 20 },
          { x: 80, y: 20 },
          { x: 80, y: 80 },
          { x: 20, y: 80 },
        ],
      }],
    };
    const onCourt = { footX: 800, footY: 450 }; // (50%, 50%)
    const spectator = { footX: 50, footY: 50 }; // (3.1%, 5.5%) far outside

    const filtered = filterDetectionsByCourt([onCourt, spectator], calibration, 0);
    expect(filtered).toEqual([onCourt]);

    // Safety fallback: if every detection is outside, return original list unchanged
    const fallback = filterDetectionsByCourt([spectator], calibration, 0);
    expect(fallback).toEqual([spectator]);
  });

  it('hard-blocks dark navy jersey from switching onto a bright white jersey', () => {
    const w = 160;
    const h = 90;
    const normBox = { x1: 0.4, y1: 0.2, x2: 0.5, y2: 0.8 };
    const navyFrame = createSolidBoxFrame(w, h, normBox, [22, 32, 58]);
    const whiteFrame = createSolidBoxFrame(w, h, normBox, [235, 238, 242]);

    const navySig = extractPlayerSignature(navyFrame, w, h, normBox);
    const match = matchTargetDetection({
      detections: [{
        x1: 640, y1: 180, x2: 800, y2: 720, w: 160, h: 540, footX: 720, footY: 720, normBox,
      }],
      predictedX: 720,
      predictedY: 720,
      lastBox: { x1: 640, y1: 180, x2: 800, y2: 720, w: 160, h: 540 },
      refSignature: navySig,
      frameData: whiteFrame,
      frameW: w,
      frameH: h,
    });

    expect(match).toBeNull();
  });
});
