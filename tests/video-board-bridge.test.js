import { describe, expect, it } from 'vitest';
import {
  buildBoardPlayFromCut,
  buildBoardSampleTimes,
} from '../src/features/video-analysis/board-bridge.js';
import { FIBA_HALF_H, FIBA_HALF_W } from '../src/features/video-analysis/court-homography.js';

const HALF_CAL = {
  preset: 'half',
  keyframes: [{
    t: 10,
    points: [
      { x: 10, y: 10 },
      { x: 90, y: 10 },
      { x: 90, y: 90 },
      { x: 10, y: 90 },
    ],
  }],
};

describe('video-board-bridge', () => {
  it('builds simplified sample timestamps including start and end', () => {
    const times = buildBoardSampleTimes(10, 18, { intervalSec: 1.5, maxFrames: 6 });
    expect(times[0]).toBe(10);
    expect(times[times.length - 1]).toBe(18);
    expect(times.length).toBeLessThanOrEqual(6);
    expect(times.length).toBeGreaterThanOrEqual(2);
  });

  it('rejects conversion when court calibration or circles are missing', () => {
    const cut = { id: 'c1', tag: 'DREB', start: 10, end: 16 };
    const noCal = buildBoardPlayFromCut({ cut, annotations: [], calibration: null });
    expect(noCal.ok).toBe(false);
    expect(noCal.reason).toMatch(/Calibrate/i);

    const noCircle = buildBoardPlayFromCut({ cut, annotations: [], calibration: HALF_CAL });
    expect(noCircle.ok).toBe(false);
    expect(noCircle.reason).toMatch(/Circle/i);
  });

  it('projects tracked offense and defense circles into FIBA half-court Board frames', () => {
    const cut = { id: 'c1', tag: 'PnR', note: 'High ball screen', start: 10, end: 14 };
    const annotations = [
      {
        id: 'a1',
        type: 'circle',
        role: 'offense',
        name: 'Rafi Pratama',
        jersey: '7',
        startTime: 10,
        endTime: 14,
        x: 50,
        y: 50,
        keyframes: [
          { t: 10, x: 50, y: 50 },
          { t: 14, x: 50, y: 90 },
        ],
      },
      {
        id: 'a2',
        type: 'circle',
        role: 'defense',
        name: 'Lawan 1',
        jersey: '',
        startTime: 10,
        endTime: 14,
        x: 30,
        y: 50,
      },
    ];

    const res = buildBoardPlayFromCut({ cut, annotations, calibration: HALF_CAL });
    expect(res.ok).toBe(true);
    expect(res.play.courtMode).toBe('half');
    expect(res.play.name).toBe('PnR (00:10–00:14)');
    expect(res.play.notes).toContain('High ball screen');
    expect(res.play.notes).toContain('Rafi Pratama (O)');
    expect(res.play.notes).toContain('Lawan 1 (D)');
    expect(res.play.frames.length).toBeGreaterThanOrEqual(2);

    const first = res.play.frames[0].tokens;
    const last = res.play.frames[res.play.frames.length - 1].tokens;

    expect(first[0].kind).toBe('offense');
    expect(first[0].label).toBe('7');
    expect(first[0].x).toBeCloseTo(FIBA_HALF_W / 2, -1);
    expect(first[0].y).toBeCloseTo(FIBA_HALF_H / 2, -1);

    expect(last[0].y).toBeCloseTo(FIBA_HALF_H, -1);

    expect(first[1].kind).toBe('defense');
    expect(first[1].label).toBe('LAW');
    expect(first[1].rotation).toBe(180);
  });
});
