// ============================================================
// CLIENT-SIDE MP4 TRIM & EXPORT SERVICE (ffmpeg.wasm)
// ============================================================

const FFMPEG_CORE_BASE = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm';

let _ffmpegInstance = null;
let _ffmpegLoadPromise = null;

/** Format seconds as HH:MM:SS.d for precise ffmpeg seeking. */
export function fmtFFmpegSeek(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = (s % 60).toFixed(2).padStart(5, '0');
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${rem}`;
}

/** Build ffmpeg CLI args for trimming and scaling a single cut to 720p or 1080p at 60 FPS. */
export function buildFFmpegTrimArgs({ inputName, outputName, start, end, exportRes = '1080p' }) {
  const scale = exportRes === '720p' ? '1280:720' : '1920:1080';
  return [
    '-y',
    '-ss', fmtFFmpegSeek(start),
    '-to', fmtFFmpegSeek(end),
    '-i', inputName,
    '-vf', `scale=${scale}:force_original_aspect_ratio=decrease,pad=${scale}:(ow-iw)/2:(oh-ih)/2`,
    '-r', '60',
    '-c:v', 'libx264',
    '-preset', 'ultrafast',
    '-crf', '22',
    '-c:a', 'aac',
    '-movflags', '+faststart',
    outputName,
  ];
}

/** Build a sanitized output filename for a cut. */
export function buildCutFilename(cut, idx) {
  const safeTag = String(cut?.tag || 'clip').replace(/[^a-zA-Z0-9_-]/g, '');
  const safeJersey = String(cut?.jersey || '0').replace(/[^a-zA-Z0-9_-]/g, '');
  return `cut_${String(idx + 1).padStart(2, '0')}_no${safeJersey}_${safeTag}.mp4`;
}

async function getFFmpeg(onProgress) {
  if (_ffmpegInstance) return _ffmpegInstance;
  if (_ffmpegLoadPromise) return _ffmpegLoadPromise;

  _ffmpegLoadPromise = (async () => {
    onProgress?.({ stage: 'loading', message: 'Loading FFmpeg WebAssembly core…', percent: 5 });
    const [{ FFmpeg }, { toBlobURL }] = await Promise.all([
      import('@ffmpeg/ffmpeg'),
      import('@ffmpeg/util'),
    ]);

    const ffmpeg = new FFmpeg();
    const coreURL = await toBlobURL(`${FFMPEG_CORE_BASE}/ffmpeg-core.js`, 'text/javascript');
    const wasmURL = await toBlobURL(`${FFMPEG_CORE_BASE}/ffmpeg-core.wasm`, 'application/wasm');
    await ffmpeg.load({ coreURL, wasmURL });
    _ffmpegInstance = ffmpeg;
    return ffmpeg;
  })();

  try {
    return await _ffmpegLoadPromise;
  } catch (err) {
    _ffmpegLoadPromise = null;
    throw err;
  }
}

/**
 * Trim selected cuts from a local video File into MP4 Blobs entirely in the browser.
 * @param {{ file: File, cuts: Array, exportRes?: '720p'|'1080p', exportMode?: 'merge'|'split', onProgress?: Function }} opts
 * @returns {Promise<Array<{ filename: string, blob: Blob }>>}
 */
export async function exportLocalMp4Clips({
  file,
  cuts,
  exportRes = '1080p',
  exportMode = 'merge',
  onProgress,
}) {
  if (!file) throw new Error('No local video file selected.');
  if (!Array.isArray(cuts) || !cuts.length) throw new Error('No cuts selected for export.');

  const ffmpeg = await getFFmpeg(onProgress);
  const { fetchFile } = await import('@ffmpeg/util');

  const extMatch = String(file.name || '').match(/\.[a-z0-9]+$/i);
  const inputName = `input_source${extMatch ? extMatch[0].toLowerCase() : '.mp4'}`;
  const tempFiles = [inputName];

  const progressHandler = ({ progress }) => {
    if (typeof progress === 'number' && progress >= 0 && progress <= 1) {
      onProgress?.({ stage: 'encoding', rawProgress: progress });
    }
  };
  ffmpeg.on('progress', progressHandler);

  try {
    onProgress?.({ stage: 'reading', message: 'Reading local video into memory…', percent: 12 });
    await ffmpeg.writeFile(inputName, await fetchFile(file));

    const clipOutputs = [];
    for (let i = 0; i < cuts.length; i++) {
      const cut = cuts[i];
      const outName = buildCutFilename(cut, i);
      tempFiles.push(outName);
      const basePct = 15 + Math.round((i / cuts.length) * 70);
      onProgress?.({
        stage: 'trimming',
        message: `Encoding clip ${i + 1} of ${cuts.length} (${exportRes} 60 FPS)…`,
        percent: basePct,
      });

      const args = buildFFmpegTrimArgs({
        inputName,
        outputName: outName,
        start: cut.start,
        end: cut.end,
        exportRes,
      });
      await ffmpeg.exec(args);
      clipOutputs.push(outName);
    }

    if (exportMode === 'merge' && clipOutputs.length > 1) {
      onProgress?.({ stage: 'merging', message: 'Merging clips into 1 MP4…', percent: 90 });
      const concatList = clipOutputs.map(name => `file '${name}'`).join('\n');
      const concatFile = 'concat_list.txt';
      const mergedName = `yourstats_export_${exportRes}_60fps.mp4`;
      tempFiles.push(concatFile, mergedName);

      await ffmpeg.writeFile(concatFile, new TextEncoder().encode(concatList));
      await ffmpeg.exec(['-y', '-f', 'concat', '-safe', '0', '-i', concatFile, '-c', 'copy', mergedName]);
      const data = await ffmpeg.readFile(mergedName);
      onProgress?.({ stage: 'done', message: 'Export complete!', percent: 100 });
      return [{ filename: mergedName, blob: new Blob([data.buffer], { type: 'video/mp4' }) }];
    }

    const results = [];
    for (const outName of clipOutputs) {
      const data = await ffmpeg.readFile(outName);
      results.push({ filename: outName, blob: new Blob([data.buffer], { type: 'video/mp4' }) });
    }
    onProgress?.({ stage: 'done', message: 'Export complete!', percent: 100 });
    return results;
  } finally {
    ffmpeg.off('progress', progressHandler);
    for (const f of tempFiles) {
      try { await ffmpeg.deleteFile(f); } catch { /* ignore cleanup errors */ }
    }
  }
}
