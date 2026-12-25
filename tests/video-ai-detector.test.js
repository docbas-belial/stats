import { describe, expect, it } from 'vitest';
import {
  computeIoU,
  computeLetterboxTransform,
  decodeYoloPersonDetections,
  imageDataToYoloTensor,
  nonMaxSuppression,
} from '../src/js/features/video-analysis/ai-detector.js';

describe('video-ai-detector', () => {
  it('computes letterbox transform preserving 16:9 aspect ratio', () => {
    const t = computeLetterboxTransform(1920, 1080, 640);
    expect(t.scale).toBeCloseTo(640 / 1920, 5);
    expect(t.resizedW).toBe(640);
    expect(t.resizedH).toBe(360);
    expect(t.padX).toBe(0);
    expect(t.padY).toBe(140);
  });

  it('converts RGBA ImageData into normalized NCHW Float32Array', () => {
    const rgba = new Uint8ClampedArray([
      255, 0, 128, 255,
      0, 255, 64, 255,
    ]);
    const tensor = imageDataToYoloTensor(rgba, 2, 1);
    expect(tensor.length).toBe(6);
    // R plane: [1, 0]
    expect(tensor[0]).toBeCloseTo(1, 5);
    expect(tensor[1]).toBeCloseTo(0, 5);
    // G plane: [0, 1]
    expect(tensor[2]).toBeCloseTo(0, 5);
    expect(tensor[3]).toBeCloseTo(1, 5);
    // B plane: [128/255, 64/255]
    expect(tensor[4]).toBeCloseTo(128 / 255, 5);
    expect(tensor[5]).toBeCloseTo(64 / 255, 5);
  });

  it('computes IoU and applies Non-Maximum Suppression', () => {
    const a = { x1: 100, y1: 100, x2: 200, y2: 300, score: 0.9 };
    const dup = { x1: 105, y1: 105, x2: 205, y2: 305, score: 0.75 };
    const other = { x1: 400, y1: 100, x2: 500, y2: 300, score: 0.8 };

    expect(computeIoU(a, dup)).toBeGreaterThan(0.7);
    expect(computeIoU(a, other)).toBe(0);

    const kept = nonMaxSuppression([dup, other, a], 0.45);
    expect(kept).toHaveLength(2);
    expect(kept[0].score).toBe(0.9);
    expect(kept[1].score).toBe(0.8);
  });

  it('decodes [1, 84, N] YOLOv8/YOLO11 person detections with foot coordinates and NMS', () => {
    const transform = computeLetterboxTransform(1920, 1080, 640);
    const numAnchors = 4;
    const numAttrs = 84;
    const data = new Float32Array(numAttrs * numAnchors);

    // Anchor 0: person centered at letterbox (320, 320) -> 1600x900 center (800, 450), size 64x180 in 640x360 -> 160x450 in 1600x900
    data[0 * numAnchors + 0] = 320;
    data[1 * numAnchors + 0] = 320;
    data[2 * numAnchors + 0] = 64;
    data[3 * numAnchors + 0] = 180;
    data[4 * numAnchors + 0] = 0.88;

    // Anchor 1: duplicate overlapping person with lower confidence (should be suppressed by NMS)
    data[0 * numAnchors + 1] = 322;
    data[1 * numAnchors + 1] = 321;
    data[2 * numAnchors + 1] = 64;
    data[3 * numAnchors + 1] = 180;
    data[4 * numAnchors + 1] = 0.55;

    // Anchor 2: non-person class (class 32 = sports ball) — person score is 0.05 (ignored)
    data[0 * numAnchors + 2] = 100;
    data[1 * numAnchors + 2] = 200;
    data[2 * numAnchors + 2] = 20;
    data[3 * numAnchors + 2] = 20;
    data[4 * numAnchors + 2] = 0.05;
    data[(4 + 32) * numAnchors + 2] = 0.92;

    // Anchor 3: second distinct person at x=480, y=320 (top=230, bottom=410)
    data[0 * numAnchors + 3] = 480;
    data[1 * numAnchors + 3] = 320;
    data[2 * numAnchors + 3] = 40;
    data[3 * numAnchors + 3] = 180;
    data[4 * numAnchors + 3] = 0.72;

    const dets = decodeYoloPersonDetections(
      data,
      [1, numAttrs, numAnchors],
      transform,
      { confThreshold: 0.35, iouThreshold: 0.45 }
    );

    expect(dets).toHaveLength(2);
    expect(dets[0].score).toBeCloseTo(0.88, 3);
    expect(dets[0].footX).toBeCloseTo(800, 1);
    expect(dets[0].footY).toBeCloseTo(675, 1);
    expect(dets[0].normBox.x1).toBeCloseTo(0.45, 2);

    expect(dets[1].score).toBeCloseTo(0.72, 3);
    expect(dets[1].footX).toBeCloseTo(1200, 1);
  });

  it('decodes [1, N, 6] end-to-end YOLO person detections', () => {
    const transform = computeLetterboxTransform(1600, 900, 640);
    const data = new Float32Array([
      // person box: [x1, y1, x2, y2, score, classId]
      280, 200, 360, 440, 0.91, 0,
      // non-person box: classId = 2
      100, 200, 150, 300, 0.95, 2,
    ]);

    const dets = decodeYoloPersonDetections(data, [1, 2, 6], transform, {
      confThreshold: 0.35,
    });

    expect(dets).toHaveLength(1);
    expect(dets[0].footX).toBeCloseTo(800, 1);
    expect(dets[0].score).toBeCloseTo(0.91, 3);
  });
});
