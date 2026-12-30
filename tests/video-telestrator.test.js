import { describe, expect, it } from 'vitest';
import {
  buildAnnotationBadgeLabel,
  buildPiecewiseLinearExpr,
  getAnnotationsForCut,
  getCirclePositionAtTime,
  hitTestAnnotation,
  renderTelestratorSvgMarkup,
  replaceCircleKeyframesFrom,
  simplifyTimelinePoints,
  upsertCircleKeyframe,
} from '../src/features/video-analysis/video-telestrator.js';
import {
  buildFFmpegAnnotatedTrimArgs,
  mapCircleKeyframesForFreezes,
  mapSourceTimeToOutputTime,
  normalizeCutFreezes,
} from '../src/features/video-analysis/video-export.js';
import { extractRgbPatch, findBestPatchMatch } from '../src/features/video-analysis/video-tracker.js';

describe('video-telestrator', () => {
  it('filters and sorts annotations overlapping a cut range', () => {
    const anns = [
      { id: 'a1', type: 'pass', startTime: 25, endTime: 29 },
      { id: 'a2', type: 'circle', jersey: '23', startTime: 12, endTime: 16 },
      { id: 'a3', type: 'screen', startTime: 5, endTime: 9 },
      { id: 'a4', type: 'dribble', startTime: 10, endTime: 14 },
    ];
    const cut = { id: 'c1', start: 10, end: 20 };
    const matched = getAnnotationsForCut(anns, cut);
    expect(matched.map(a => a.id)).toEqual(['a4', 'a2']);
    expect(buildAnnotationBadgeLabel(matched[1])).toBe('Circle #23');
    expect(buildAnnotationBadgeLabel(matched[0])).toBe('Dribble');
  });

  it('renders active annotations at currentTime into SVG markup', () => {
    const anns = [
      { id: 'a1', type: 'circle', color: '#f59e0b', jersey: '7', startTime: 10, endTime: 14, x: 50, y: 50, rx: 3, ry: 2 },
      { id: 'a2', type: 'dribble', color: '#38bdf8', startTime: 10, endTime: 14, x1: 20, y1: 20, x2: 40, y2: 40 },
      { id: 'a3', type: 'screen', color: '#ef4444', startTime: 20, endTime: 24, x1: 10, y1: 10, x2: 30, y2: 30 },
    ];
    const svgAt12 = renderTelestratorSvgMarkup(anns, 12);
    expect(svgAt12).toContain('<ellipse');
    expect(svgAt12).toContain('#7');
    expect(svgAt12).toContain('<path');
    expect(svgAt12).not.toContain('#ef4444');
  });

  it('interpolates Player Circle keyframes and renders curved arrows', () => {
    let circle = {
      id: 'c1',
      type: 'circle',
      color: '#f59e0b',
      startTime: 10,
      endTime: 14,
      x: 20,
      y: 30,
      rx: 3,
      ry: 2,
    };
    circle = upsertCircleKeyframe(circle, 12, 60, 70);
    expect(circle.keyframes).toEqual([
      { t: 10, x: 20, y: 30 },
      { t: 12, x: 60, y: 70 },
    ]);
    expect(getCirclePositionAtTime(circle, 11)).toEqual({ x: 40, y: 50 });

    const curvedCut = {
      id: 'cut1',
      type: 'cut',
      color: '#38bdf8',
      startTime: 10,
      endTime: 14,
      x1: 10,
      y1: 20,
      x2: 80,
      y2: 20,
      cx: 45,
      cy: 5,
    };
    const svg = renderTelestratorSvgMarkup([circle, curvedCut], 11, null, 'cut1');
    expect(svg).toContain(' Q ');
    expect(svg).toContain('data-va-handle="curve"');

    const hit = hitTestAnnotation([circle, curvedCut], 40, 50, 11);
    expect(hit?.id).toBe('c1');
  });

  it('renders clean player name HUD on Circle without forcing jersey number', () => {
    const namedCircle = {
      id: 'cn1',
      type: 'circle',
      color: '#ef4444',
      jersey: '7',
      name: 'Rafi Pratama',
      role: 'offense',
      startTime: 10,
      endTime: 14,
      x: 50,
      y: 50,
      rx: 2.8,
      ry: 1.9,
    };
    const svg = renderTelestratorSvgMarkup([namedCircle], 12);
    expect(svg).toContain('Rafi Pratama');
    expect(svg).not.toContain('#7');
    expect(buildAnnotationBadgeLabel(namedCircle)).toBe('Circle: Rafi Pratama');

    // Hit test on the wider name pill below the ring
    const hit = hitTestAnnotation([namedCircle], 54, 53.5, 12);
    expect(hit?.id).toBe('cn1');

    // Fallback to #jersey when name is omitted
    const unnamed = { ...namedCircle, name: '' };
    expect(renderTelestratorSvgMarkup([unnamed], 12)).toContain('#7');
    expect(buildAnnotationBadgeLabel(unnamed)).toBe('Circle #7');
  });

  it('tracks a shifted colored patch in a synthetic frame buffer', () => {
    const w = 80;
    const h = 60;
    const makeFrame = (bx, by) => {
      const buf = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          const isPlayer = Math.abs(x - bx) <= 4 && Math.abs(y - by) <= 5;
          buf[i] = isPlayer ? 240 : 30;
          buf[i + 1] = isPlayer ? 150 : 40;
          buf[i + 2] = isPlayer ? 20 : 60;
          buf[i + 3] = 255;
        }
      }
      return buf;
    };

    const frame1 = makeFrame(30, 30);
    const patch = extractRgbPatch(frame1, w, h, 30, 30, 4, 5);
    const frame2 = makeFrame(36, 28);
    const match = findBestPatchMatch(frame2, w, h, patch, 30, 30, { halfW: 4, halfH: 5, searchR: 12 });
    expect(match.x).toBe(36);
    expect(match.y).toBe(28);
    expect(match.confidence).toBeGreaterThan(0.9);
  });

  it('builds FFmpeg overlay filter_complex and piecewise linear keyframe expressions', () => {
    const expr = buildPiecewiseLinearExpr([
      { t: 0, v: 100 },
      { t: 2, v: 300 },
    ]);
    expect(expr).toContain('if(lt(t,2.00)');
    expect(expr).toContain('200.0');

    const args = buildFFmpegAnnotatedTrimArgs({
      inputName: 'input.mp4',
      outputName: 'out.mp4',
      start: 10,
      end: 15,
      exportRes: '720p',
      overlays: [
        { fileName: 'ov_0.png', relStart: 0.5, relEnd: 4.5, xExpr: '0', yExpr: '0' },
        { fileName: 'ov_1.png', relStart: 1.0, relEnd: 4.0, xExpr: expr, yExpr: '250' },
      ],
    });
    expect(args).toContain('-filter_complex');
    const fc = args[args.indexOf('-filter_complex') + 1];
    expect(fc).toContain('scale=1280:720');
    expect(fc).toContain("enable='between(t,0.50,4.50)'");
    expect(fc).toContain("enable='between(t,1.00,4.00)'");
    expect(args).toContain('[v2]');
  });

  it('renders wavy curved dribble, box highlight, and freeze badge label', () => {
    const dribble = {
      id: 'd1',
      type: 'dribble',
      color: '#f59e0b',
      startTime: 10,
      endTime: 14,
      x1: 10,
      y1: 50,
      x2: 70,
      y2: 50,
      cx: 40,
      cy: 20,
    };
    const box = {
      id: 'b1',
      type: 'box',
      color: '#ef4444',
      startTime: 10,
      endTime: 14,
      x1: 20,
      y1: 20,
      x2: 40,
      y2: 40,
    };
    const freeze = {
      id: 'f1',
      type: 'freeze',
      startTime: 11,
      endTime: 11,
      freezeDuration: 5,
    };

    const finishing = {
      id: 'fin1',
      type: 'finishing',
      color: '#22c55e',
      startTime: 10,
      endTime: 14,
      x1: 15,
      y1: 60,
      x2: 45,
      y2: 35,
      cx: 30,
      cy: 40,
    };

    const svg = renderTelestratorSvgMarkup([dribble, box, freeze, finishing], 11, null, 'fin1');
    expect(svg).toContain('data-va-handle="curve"');
    expect(svg).toContain('<polygon');
    expect(svg).toContain('#ef4444');
    expect(svg).toContain('#22c55e');
    expect(hitTestAnnotation([box], 30, 30, 11)?.id).toBe('b1');
    expect(buildAnnotationBadgeLabel(freeze)).toBe('Freeze 5s');
    expect(buildAnnotationBadgeLabel(finishing)).toBe('Finishing');
  });

  it('preserves earlier keyframes on Re-Track from Here and keeps 0.07s steps distinct', () => {
    let ann = {
      id: 'c2',
      type: 'circle',
      startTime: 10,
      endTime: 12,
      x: 20,
      y: 30,
      keyframes: [
        { t: 10.0, x: 20, y: 30 },
        { t: 10.5, x: 25, y: 32 },
        { t: 11.0, x: 80, y: 80 },
      ],
    };

    ann = upsertCircleKeyframe(ann, 10.57, 27, 33);
    expect(ann.keyframes).toHaveLength(4);

    const retracked = replaceCircleKeyframesFrom(ann, 11.0, [
      { t: 11.0, x: 28, y: 34 },
      { t: 11.07, x: 30, y: 35 },
    ]);
    expect(retracked.keyframes).toEqual([
      { t: 10.0, x: 20, y: 30 },
      { t: 10.5, x: 25, y: 32 },
      { t: 10.57, x: 27, y: 33 },
      { t: 11.0, x: 28, y: 34 },
      { t: 11.07, x: 30, y: 35 },
    ]);
  });

  it('normalizes freeze frames, shifts timeline & circle keyframes, and builds freeze filter_complex', () => {
    const cut = { id: 'c1', start: 10, end: 18 };
    const freezes = normalizeCutFreezes([
      { id: 'f1', type: 'freeze', startTime: 13, endTime: 13, freezeDuration: 4 },
      { id: 'f2', type: 'freeze', startTime: 13.02, endTime: 13.02, freezeDuration: 2 },
      { id: 'f_out', type: 'freeze', startTime: 25, endTime: 25, freezeDuration: 3 },
    ], cut);
    expect(freezes).toEqual([{ time: 13, duration: 4 }]);

    expect(mapSourceTimeToOutputTime(12, 10, freezes, false)).toBe(2);
    expect(mapSourceTimeToOutputTime(13, 10, freezes, false)).toBe(3);
    expect(mapSourceTimeToOutputTime(13, 10, freezes, true)).toBe(7);
    expect(mapSourceTimeToOutputTime(15, 10, freezes, false)).toBe(9);

    const mappedKfs = mapCircleKeyframesForFreezes([
      { t: 12, x: 20, y: 30 },
      { t: 14, x: 40, y: 50 },
    ], 10, freezes);
    expect(mappedKfs).toEqual([
      { t: 2, x: 20, y: 30 },
      { t: 3, x: 30, y: 40 },
      { t: 7, x: 30, y: 40 },
      { t: 8, x: 40, y: 50 },
    ]);

    const densePts = Array.from({ length: 60 }, (_, idx) => ({ t: idx * 0.1, v: idx * 2 }));
    const simplified = simplifyTimelinePoints(densePts, 24);
    expect(simplified).toHaveLength(24);
    expect(simplified[0]).toEqual(densePts[0]);
    expect(simplified[simplified.length - 1]).toEqual(densePts[densePts.length - 1]);

    const argsWithAudio = buildFFmpegAnnotatedTrimArgs({
      inputName: 'input.mp4',
      outputName: 'out.mp4',
      start: 10,
      end: 18,
      exportRes: '1080p',
      overlays: [{ fileName: 'ov_0.png', relStart: 3, relEnd: 11, xExpr: '0', yExpr: '0' }],
      freezes,
      hasAudio: true,
    });
    const fcAudio = argsWithAudio[argsWithAudio.indexOf('-filter_complex') + 1];
    expect(fcAudio).toContain('tpad=stop_duration=4.00:stop_mode=clone');
    expect(fcAudio).toContain('apad=pad_dur=4.00');
    expect(fcAudio).toContain('concat=n=2:v=1:a=1[v0][a0]');
    expect(fcAudio).toContain("enable='between(t,3.00,11.00)'");
    expect(argsWithAudio).toContain('[a0]');

    const argsNoAudio = buildFFmpegAnnotatedTrimArgs({
      inputName: 'input.mp4',
      outputName: 'out.mp4',
      start: 10,
      end: 18,
      exportRes: '720p',
      overlays: [],
      freezes,
      hasAudio: false,
    });
    const fcNoAudio = argsNoAudio[argsNoAudio.indexOf('-filter_complex') + 1];
    expect(fcNoAudio).toContain('concat=n=2:v=1:a=0[v0]');
    expect(argsNoAudio).not.toContain('-c:a');
  });

  it('renders translucent black text box with white text, hit-tests, and formats badge label', () => {
    const textAnn = {
      id: 't1',
      type: 'text',
      text: 'Weakside Help',
      startTime: 10,
      endTime: 14,
      x: 50,
      y: 30,
    };
    const svg = renderTelestratorSvgMarkup([textAnn], 12, null, 't1');
    expect(svg).toContain('rgba(0, 0, 0, 0.72)');
    expect(svg).toContain('fill="#ffffff"');
    expect(svg).toContain('Weakside Help');
    expect(svg).toContain('data-va-handle="center"');
    expect(hitTestAnnotation([textAnn], 50, 30, 12)?.id).toBe('t1');
    expect(buildAnnotationBadgeLabel(textAnn)).toBe('Text: Weakside Help');
  });

  it('shows freeze-bound signs while paused or frozen and hides them once playback resumes', () => {
    const freezeBoundCut = {
      id: 'cut_f',
      type: 'cut',
      color: '#f59e0b',
      startTime: 61.1,
      endTime: 61.1,
      freezeId: 'frz_1',
      x1: 10,
      y1: 20,
      x2: 40,
      y2: 50,
    };
    // Visible while paused within ±0.5s
    expect(renderTelestratorSvgMarkup([freezeBoundCut], 61.35, null, null, { isPlaying: false })).toContain('<polygon');
    // Visible during active freeze hold
    expect(
      renderTelestratorSvgMarkup([freezeBoundCut], 61.1, null, null, { isPlaying: false, activeFreezeId: 'frz_1' }),
    ).toContain('<polygon');
    // Hidden as soon as playback resumes
    expect(renderTelestratorSvgMarkup([freezeBoundCut], 61.15, null, null, { isPlaying: true })).toBe('');
  });
});
