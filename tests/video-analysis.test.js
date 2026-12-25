import { describe, expect, it } from 'vitest';
import {
  buildExportScript,
  fmtFFmpegTime,
  fmtTime,
  fmtTimeFull,
  parseYouTubeId,
} from '../src/js/features/video-analysis/index.js';
import {
  buildCutFilename,
  buildFFmpegFastTrimArgs,
  buildFFmpegTrimArgs,
  fmtFFmpegSeek,
} from '../src/js/features/video-analysis/video-export.js';

describe('video-analysis helpers', () => {
  it('parses YouTube IDs across supported URL formats', () => {
    expect(parseYouTubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(parseYouTubeId('https://www.youtube.com/watch?t=12&v=dQw4w9WgXcQ&si=abc')).toBe('dQw4w9WgXcQ');
    expect(parseYouTubeId('https://youtu.be/dQw4w9WgXcQ?si=xyz')).toBe('dQw4w9WgXcQ');
    expect(parseYouTubeId('https://www.youtube.com/live/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(parseYouTubeId('https://www.youtube.com/embed/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(parseYouTubeId('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(parseYouTubeId('https://example.com/video.mp4')).toBeNull();
    expect(parseYouTubeId('')).toBeNull();
  });

  it('formats timestamps accurately', () => {
    expect(fmtTime(0)).toBe('00:00');
    expect(fmtTime(125.9)).toBe('02:05');
    expect(fmtTimeFull(65.4)).toBe('01:05.4');
    expect(fmtFFmpegTime(3661)).toBe('01:01:01');
  });

  it('generates PowerShell yt-dlp + ffmpeg export scripts for 720p and 1080p 60fps', () => {
    const cuts = [
      { jersey: '12', tag: 'PnR', start: 42, end: 56 },
      { jersey: '7', tag: '3PT', start: 108, end: 121 },
    ];
    const merged1080 = buildExportScript({
      youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ',
      selectedCuts: cuts,
      exportRes: '1080p',
      exportMode: 'merge',
    });
    expect(merged1080).toContain('height<=1080');
    expect(merged1080).toContain('scale=1920:1080');
    expect(merged1080).toContain('-r 60');
    expect(merged1080).toContain('yourstats_export_1080p_60fps.mp4');

    const split720 = buildExportScript({
      youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ',
      selectedCuts: cuts,
      exportRes: '720p',
      exportMode: 'split',
    });
    expect(split720).toContain('height<=720');
    expect(split720).toContain('scale=1280:720');
    expect(split720).not.toContain('concat_list.txt');
  });

  it('builds ffmpeg.wasm trim args for 720p and 1080p 60fps local MP4 export', () => {
    expect(fmtFFmpegSeek(65.5)).toBe('00:01:05.50');
    expect(buildCutFilename({ jersey: '12', tag: '3PT' }, 0)).toBe('cut_01_no12_3PT.mp4');

    const args1080 = buildFFmpegTrimArgs({
      inputName: 'input.mp4',
      outputName: 'out.mp4',
      start: 10,
      end: 25.5,
      exportRes: '1080p',
    });
    expect(args1080).toContain('00:00:10.00');
    expect(args1080).toContain('00:00:25.50');
    expect(args1080.join(' ')).toContain('scale=1920:1080');
    expect(args1080).toContain('60');

    const args720 = buildFFmpegTrimArgs({
      inputName: 'input.mp4',
      outputName: 'out.mp4',
      start: 0,
      end: 5,
      exportRes: '720p',
    });
    expect(args720.join(' ')).toContain('scale=1280:720');

    const fastArgs = buildFFmpegFastTrimArgs({
      inputName: '/work/match.mp4',
      outputName: 'clip.mp4',
      start: 426,
      end: 431,
    });
    expect(fastArgs).toContain('-c');
    expect(fastArgs).toContain('copy');
    expect(fastArgs).toContain('00:07:06.00');
    expect(fastArgs).toContain('00:07:11.00');
  });
});
