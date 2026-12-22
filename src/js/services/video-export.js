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

/** Build ffmpeg CLI args for instant zero-reencode stream-copy trimming (low RAM, <1s). */
export function buildFFmpegFastTrimArgs({ inputName, outputName, start, end }) {
  return [
    '-y',
    '-ss', fmtFFmpegSeek(start),
    '-to', fmtFFmpegSeek(end),
    '-i', inputName,
    '-c', 'copy',
    '-avoid_negative_ts', 'make_zero',
    '-movflags', '+faststart',
    outputName,
  ];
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
    '-pix_fmt', 'yuv420p',
    '-preset', 'ultrafast',
    '-tune', 'zerolatency',
    '-threads', '1',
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
  reencode = false,
  onProgress,
}) {
  if (!file) throw new Error('No local video file selected.');
  const validCuts = Array.isArray(cuts)
    ? cuts.filter(c => c && Number(c.end) > Number(c.start))
    : [];
  if (!validCuts.length) throw new Error('No valid cuts selected for export.');

  const ffmpeg = await getFFmpeg(onProgress);
  const tempFiles = [];
  const logLines = [];
  let mountedWorkDir = false;

  const progressHandler = ({ progress }) => {
    if (typeof progress === 'number' && progress >= 0 && progress <= 1) {
      onProgress?.({ stage: 'encoding', rawProgress: progress });
    }
  };
  const logHandler = ({ message }) => {
    if (message) {
      logLines.push(message);
      if (logLines.length > 25) logLines.shift();
    }
  };
  ffmpeg.on('progress', progressHandler);
  ffmpeg.on('log', logHandler);

  try {
    onProgress?.({ stage: 'reading', message: 'Mounting local video…', percent: 12 });
    let inputName;
    if (typeof ffmpeg.mount === 'function') {
      try { await ffmpeg.createDir('/work'); } catch { /* dir may exist */ }
      await ffmpeg.mount('WORKERFS', { files: [file] }, '/work');
      mountedWorkDir = true;
      inputName = `/work/${file.name}`;
    } else {
      const { fetchFile } = await import('@ffmpeg/util');
      const extMatch = String(file.name || '').match(/\.[a-z0-9]+$/i);
      inputName = `input_source${extMatch ? extMatch[0].toLowerCase() : '.mp4'}`;
      tempFiles.push(inputName);
      await ffmpeg.writeFile(inputName, await fetchFile(file));
    }

    const clipOutputs = [];
    for (let i = 0; i < validCuts.length; i++) {
      const cut = validCuts[i];
      const outName = buildCutFilename(cut, i);
      tempFiles.push(outName);
      const basePct = 15 + Math.round((i / validCuts.length) * 70);
      onProgress?.({
        stage: 'trimming',
        message: reencode
          ? `Encoding clip ${i + 1} of ${validCuts.length} (${exportRes} 60 FPS)…`
          : `Cutting clip ${i + 1} of ${validCuts.length} (fast mode)…`,
        percent: basePct,
      });

      const args = reencode
        ? buildFFmpegTrimArgs({
            inputName,
            outputName: outName,
            start: cut.start,
            end: cut.end,
            exportRes,
          })
        : buildFFmpegFastTrimArgs({
            inputName,
            outputName: outName,
            start: cut.start,
            end: cut.end,
          });
      const trimCode = await ffmpeg.exec(args);
      if (trimCode !== 0) {
        const tail = logLines.slice(-4).join(' | ');
        throw new Error(`FFmpeg failed while encoding clip ${i + 1} (exit code ${trimCode})${tail ? `: ${tail}` : ''}`);
      }
      clipOutputs.push(outName);
    }

    if (exportMode === 'merge' && clipOutputs.length > 1) {
      onProgress?.({ stage: 'merging', message: 'Merging clips into 1 MP4…', percent: 90 });
      const concatList = clipOutputs.map(name => `file '${name}'`).join('\n');
      const concatFile = 'concat_list.txt';
      const mergedName = `yourstats_export_${exportRes}_60fps.mp4`;
      tempFiles.push(concatFile, mergedName);

      await ffmpeg.writeFile(concatFile, new TextEncoder().encode(concatList));
      const mergeCode = await ffmpeg.exec(['-y', '-f', 'concat', '-safe', '0', '-i', concatFile, '-c', 'copy', '-movflags', '+faststart', mergedName]);
      if (mergeCode !== 0) {
        const tail = logLines.slice(-4).join(' | ');
        throw new Error(`FFmpeg failed while merging clips (exit code ${mergeCode})${tail ? `: ${tail}` : ''}`);
      }
      const data = await ffmpeg.readFile(mergedName);
      if (!data || !data.byteLength) {
        throw new Error('Merged MP4 output is empty.');
      }
      onProgress?.({ stage: 'done', message: 'Export complete!', percent: 100 });
      return [{ filename: mergedName, blob: new Blob([data.buffer], { type: 'video/mp4' }) }];
    }

    const results = [];
    for (const outName of clipOutputs) {
      const data = await ffmpeg.readFile(outName);
      if (!data || !data.byteLength) {
        throw new Error(`Exported clip "${outName}" is empty.`);
      }
      results.push({ filename: outName, blob: new Blob([data.buffer], { type: 'video/mp4' }) });
    }
    onProgress?.({ stage: 'done', message: 'Export complete!', percent: 100 });
    return results;
  } catch (err) {
    if (/Aborted\(|memory|OOM/i.test(String(err?.message || err))) {
      try { ffmpeg.terminate(); } catch { /* ignore */ }
      _ffmpegInstance = null;
      _ffmpegLoadPromise = null;
    }
    throw err;
  } finally {
    ffmpeg.off('progress', progressHandler);
    ffmpeg.off('log', logHandler);
    if (mountedWorkDir) {
      try { await ffmpeg.unmount('/work'); } catch { /* ignore unmount errors */ }
      try { await ffmpeg.deleteDir('/work'); } catch { /* ignore rmdir errors */ }
    }
    for (const f of tempFiles) {
      try { await ffmpeg.deleteFile(f); } catch { /* ignore cleanup errors */ }
    }
  }
}
