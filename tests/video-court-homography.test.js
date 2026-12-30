import { describe, expect, it } from 'vitest';
import {
  CALIBRATION_PRESETS,
  FIBA_HALF_H,
  FIBA_HALF_W,
  applyHomography,
  getHomographyAtTime,
  interpolateCalibrationPoints,
  invertMatrix3x3,
  isPointInQuad,
  projectScreenPctToFiba,
  removeCalibrationKeyframeNear,
  solveHomography,
  upsertCalibrationKeyframe,
} from '../src/features/video-analysis/court-homography.js';

describe('court-homography', () => {
  it('maps 4 non-collinear points accurately forward and backward', () => {
    const src = [
      { x: 38, y: 42 },
      { x: 64, y: 39 },
      { x: 82, y: 66 },
      { x: 28, y: 72 },
    ];
    const dst = CALIBRATION_PRESETS.paint.points;

    const H = solveHomography(src, dst);
    expect(H).not.toBeNull();

    for (let i = 0; i < 4; i += 1) {
      const mapped = applyHomography(H, src[i].x, src[i].y);
      expect(mapped.x).toBeCloseTo(dst[i].x, 4);
      expect(mapped.y).toBeCloseTo(dst[i].y, 4);
    }

    const inv = invertMatrix3x3(H);
    expect(inv).not.toBeNull();

    const roundTrip = applyHomography(inv, 750, 1100);
    const back = applyHomography(H, roundTrip.x, roundTrip.y);
    expect(back.x).toBeCloseTo(750, 3);
    expect(back.y).toBeCloseTo(1100, 3);
  });

  it('returns null for collinear or invalid point sets', () => {
    const collinear = [
      { x: 10, y: 10 },
      { x: 20, y: 20 },
      { x: 30, y: 30 },
      { x: 40, y: 40 },
    ];
    expect(solveHomography(collinear, CALIBRATION_PRESETS.half.points)).toBeNull();
    expect(solveHomography([], [])).toBeNull();
  });

  it('interpolates horizontal pan calibration keyframes smoothly', () => {
    let cal = upsertCalibrationKeyframe(
      { preset: 'paint', keyframes: [] },
      10,
      [{ x: 40, y: 40 }, { x: 60, y: 40 }, { x: 65, y: 60 }, { x: 35, y: 60 }],
    );
    cal = upsertCalibrationKeyframe(
      cal,
      14,
      [{ x: 20, y: 40 }, { x: 40, y: 40 }, { x: 45, y: 60 }, { x: 15, y: 60 }],
    );

    const before = interpolateCalibrationPoints(cal, 8);
    expect(before[0].x).toBeCloseTo(40, 4);

    const mid = interpolateCalibrationPoints(cal, 12);
    expect(mid[0].x).toBeCloseTo(30, 4);
    expect(mid[1].x).toBeCloseTo(50, 4);

    const after = interpolateCalibrationPoints(cal, 20);
    expect(after[0].x).toBeCloseTo(20, 4);

    const removed = removeCalibrationKeyframeNear(cal, 14.1, 0.35);
    expect(removed.keyframes).toHaveLength(1);
    expect(removed.keyframes[0].t).toBe(10);
  });

  it('builds homography and projects screen percentage into clamped FIBA coordinates', () => {
    const cal = upsertCalibrationKeyframe(
      { preset: 'half', keyframes: [] },
      0,
      [{ x: 10, y: 20 }, { x: 90, y: 20 }, { x: 90, y: 80 }, { x: 10, y: 80 }],
    );
    const hom = getHomographyAtTime(cal, 0);
    expect(hom).not.toBeNull();

    const center = projectScreenPctToFiba(hom.screenToFiba, 50, 50);
    expect(center.insideCourt).toBe(true);
    expect(center.x).toBeCloseTo(FIBA_HALF_W / 2, 2);
    expect(center.y).toBeCloseTo(FIBA_HALF_H / 2, 2);

    const outside = projectScreenPctToFiba(hom.screenToFiba, 0, 0);
    expect(outside.insideCourt).toBe(false);
    expect(outside.x).toBe(0);
    expect(outside.y).toBe(0);
  });

  it('checks point-in-quad polygon containment', () => {
    const quad = [
      { x: 20, y: 20 },
      { x: 80, y: 20 },
      { x: 80, y: 80 },
      { x: 20, y: 80 },
    ];
    expect(isPointInQuad(50, 50, quad)).toBe(true);
    expect(isPointInQuad(10, 50, quad)).toBe(false);
  });
});
