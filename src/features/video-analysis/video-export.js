// ============================================================
// CLIENT-SIDE MP4 TRIM & EXPORT SERVICE (ffmpeg.wasm)
// ============================================================

import {
  buildPiecewiseLinearExpr,
  getAnnotationsForCut,
  renderCircleSpritePng,
  renderStaticAnnotationsPng,
} from './video-telestrator.js';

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

/** Extract, clamp, and deduplicate freeze annotations falling within [cut.start, cut.end]. */
export function normalizeCutFreezes(annotations, cut) {
  if (!Array.isArray(annotations) || !cut) return [];
  const cStart = Number(cut.start) || 0;
  const cEnd = Number(cut.end) || 0;
  if (cEnd <= cStart) return [];
  const raw = annotations
    .filter((a) => {
      if (!a || a.type !== 'freeze' || !(Number(a.freezeDuration) > 0)) return false;
      const t = Number(a.startTime) || 0;
      return t >= cStart - 0.05 && t <= cEnd + 0.05;
    })
    .map(a => ({
      time: Math.max(cStart, Math.min(cEnd, Number(a.startTime) || 0)),
      duration: Math.max(0.5, Math.min(60, Number(a.freezeDuration) || 3)),
    }))
    .sort((a, b) => a.time - b.time);

  const merged = [];
  for (const f of raw) {
    const prev = merged[merged.length - 1];
    if (prev && Math.abs(f.time - prev.time) < 0.05) {
      prev.duration = Math.max(prev.duration, f.duration);
    } else {
      merged.push({ ...f });
    }
  }
  return merged;
}

/**
 * Map a source video timestamp `srcTime` to output clip-relative time accounting for
 * inserted freeze-frame durations. When `snapToFreezeEnd` is true, a timestamp equal
 * to a freeze point maps to the end of that freeze hold.
 */
export function mapSourceTimeToOutputTime(srcTime, cutStart, freezes = [], snapToFreezeEnd = false) {
  let outT = (Number(srcTime) || 0) - (Number(cutStart) || 0);
  for (const f of freezes) {
    if (srcTime > f.time + 0.001) {
      outT += f.duration;
    } else if (snapToFreezeEnd && Math.abs(srcTime - f.time) <= 0.001) {
      outT += f.duration;
    }
  }
  return Math.max(0, Math.round(outT * 1000) / 1000);
}

/**
 * Map moving circle keyframes to output clip timestamps, inserting hold points
 * at freeze boundaries so the circle stays locked during a freeze and resumes after.
 */
export function mapCircleKeyframesForFreezes(keyframes, cutStart, freezes = []) {
  if (!Array.isArray(keyframes) || !keyframes.length) return [];
  const sorted = [...keyframes].sort((a, b) => a.t - b.t);
  if (!freezes.length) {
    return sorted.map(k => ({ t: k.t - cutStart, x: k.x, y: k.y }));
  }
  const out = [];
  for (const k of sorted) {
    const tStart = mapSourceTimeToOutputTime(k.t, cutStart, freezes, false);
    const tEnd = mapSourceTimeToOutputTime(k.t, cutStart, freezes, true);
    out.push({ t: tStart, x: k.x, y: k.y });
    if (tEnd > tStart + 0.01) {
      out.push({ t: tEnd, x: k.x, y: k.y });
    }
  }
  // Ensure any freeze occurring strictly between two keyframes holds the interpolated position
  for (const f of freezes) {
    const firstT = sorted[0].t;
    const lastT = sorted[sorted.length - 1].t;
    if (f.time > firstT + 0.001 && f.time < lastT - 0.001) {
      const hasAtFreeze = sorted.some(k => Math.abs(k.t - f.time) <= 0.001);
      if (!hasAtFreeze) {
        let interpX = sorted[0].x;
        let interpY = sorted[0].y;
        for (let i = 0; i < sorted.length - 1; i++) {
          const a = sorted[i];
          const b = sorted[i + 1];
          if (f.time >= a.t && f.time <= b.t) {
            const span = b.t - a.t;
            const alpha = span > 0.001 ? (f.time - a.t) / span : 0;
            interpX = a.x + (b.x - a.x) * alpha;
            interpY = a.y + (b.y - a.y) * alpha;
            break;
          }
        }
        const fStart = mapSourceTimeToOutputTime(f.time, cutStart, freezes, false);
        const fEnd = mapSourceTimeToOutputTime(f.time, cutStart, freezes, true);
        out.push({ t: fStart, x: interpX, y: interpY }, { t: fEnd, x: interpX, y: interpY });
      }
    }
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Build ffmpeg CLI args for trimming, scaling, freeze-frame holds, and burning in telestrator PNG overlays. */
export function buildFFmpegAnnotatedTrimArgs({
  inputName,
  outputName,
  start,
  end,
  exportRes = '1080p',
  overlays = [],
  freezes = [],
  hasAudio = true,
}) {
  const scale = exportRes === '720p' ? '1280:720' : '1920:1080';
  const args = [
    '-y',
    '-ss', fmtFFmpegSeek(start),
    '-to', fmtFFmpegSeek(end),
    '-i', inputName,
  ];
  overlays.forEach((ov) => {
    args.push('-i', ov.fileName);
  });

  const chains = [];
  let audioMap = '0:a?';

  if (freezes.length) {
    const clipDur = Math.max(0.05, Number(end) - Number(start));
    const segments = [];
    let prevRel = 0;
    for (const f of freezes) {
      const relF = Math.max(prevRel, Math.min(clipDur, f.time - Number(start)));
      segments.push({ start: prevRel, end: relF, freezeDur: f.duration });
      prevRel = relF;
    }
    if (clipDur - prevRel > 0.02) {
      segments.push({ start: prevRel, end: clipDur, freezeDur: 0 });
    }

    chains.push(`[0:v]scale=${scale}:force_original_aspect_ratio=decrease,pad=${scale}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=60[vnorm]`);
    if (segments.length > 1) {
      const vSplits = segments.map((_, idx) => `[vs${idx}]`).join('');
      chains.push(`[vnorm]split=${segments.length}${vSplits}`);
      if (hasAudio) {
        const aSplits = segments.filter(s => s.end - s.start > 0.02).map((_, idx) => `[as${idx}]`).join('');
        const aSplitCount = segments.filter(s => s.end - s.start > 0.02).length;
        if (aSplitCount > 1) {
          chains.push(`[0:a]asplit=${aSplitCount}${aSplits}`);
        } else if (aSplitCount === 1) {
          chains.push('[0:a]acopy[as0]');
        }
      }
    } else {
      chains.push('[vnorm]copy[vs0]');
      if (hasAudio && segments[0].end - segments[0].start > 0.02) {
        chains.push('[0:a]acopy[as0]');
      }
    }

    let aIdx = 0;
    segments.forEach((seg, idx) => {
      const segDur = seg.end - seg.start;
      if (segDur <= 0.02 && seg.freezeDur > 0) {
        const holdEnd = Math.min(clipDur, seg.start + 0.05);
        chains.push(
          `[vs${idx}]trim=start=${seg.start.toFixed(3)}:end=${holdEnd.toFixed(3)},setpts=PTS-STARTPTS,tpad=stop_duration=${seg.freezeDur.toFixed(2)}:stop_mode=clone,trim=duration=${seg.freezeDur.toFixed(2)},setpts=PTS-STARTPTS[vseg${idx}]`,
        );
        if (hasAudio) {
          chains.push(`anullsrc=r=44100:cl=stereo,atrim=duration=${seg.freezeDur.toFixed(2)},asetpts=PTS-STARTPTS[aseg${idx}]`);
        }
      } else {
        const padFilter = seg.freezeDur > 0
          ? `,tpad=stop_duration=${seg.freezeDur.toFixed(2)}:stop_mode=clone`
          : '';
        chains.push(
          `[vs${idx}]trim=start=${seg.start.toFixed(3)}:end=${seg.end.toFixed(3)},setpts=PTS-STARTPTS${padFilter},setpts=PTS-STARTPTS[vseg${idx}]`,
        );
        if (hasAudio) {
          const apadFilter = seg.freezeDur > 0 ? `,apad=pad_dur=${seg.freezeDur.toFixed(2)}` : '';
          chains.push(
            `[as${aIdx}]atrim=start=${seg.start.toFixed(3)}:end=${seg.end.toFixed(3)},asetpts=PTS-STARTPTS${apadFilter},asetpts=PTS-STARTPTS[aseg${idx}]`,
          );
          aIdx++;
        }
      }
    });

    if (segments.length > 1) {
      if (hasAudio) {
        const concatIn = segments.map((_, idx) => `[vseg${idx}][aseg${idx}]`).join('');
        chains.push(`${concatIn}concat=n=${segments.length}:v=1:a=1[v0][a0]`);
        audioMap = '[a0]';
      } else {
        const concatIn = segments.map((_, idx) => `[vseg${idx}]`).join('');
        chains.push(`${concatIn}concat=n=${segments.length}:v=1:a=0[v0]`);
        audioMap = null;
      }
    } else {
      chains.push('[vseg0]copy[v0]');
      if (hasAudio) {
        chains.push('[aseg0]acopy[a0]');
        audioMap = '[a0]';
      } else {
        audioMap = null;
      }
    }
  } else {
    chains.push(`[0:v]scale=${scale}:force_original_aspect_ratio=decrease,pad=${scale}:(ow-iw)/2:(oh-ih)/2,setsar=1[v0]`);
  }

  overlays.forEach((ov, idx) => {
    const inTag = `[v${idx}]`;
    const outTag = `[v${idx + 1}]`;
    const xExpr = ov.xExpr ?? '0';
    const yExpr = ov.yExpr ?? '0';
    const s = Math.max(0, Number(ov.relStart) || 0).toFixed(2);
    const e = Math.max(Number(s) + 0.05, Number(ov.relEnd) || 0).toFixed(2);
    chains.push(`${inTag}[${idx + 1}:v]overlay=x='${xExpr}':y='${yExpr}':enable='between(t,${s},${e})'${outTag}`);
  });

  const finalTag = `[v${overlays.length}]`;
  args.push('-filter_complex', chains.join(';'), '-map', finalTag);
  if (audioMap) {
    args.push('-map', audioMap);
  }
  args.push(
    '-r', '60',
    '-c:v', 'libx264',
    '-pix_fmt', 'yuv420p',
    '-preset', 'ultrafast',
    '-tune', 'zerolatency',
    '-threads', '1',
    '-crf', '22',
  );
  if (audioMap) {
    args.push('-c:a', 'aac');
  }
  args.push('-movflags', '+faststart', outputName);
  return args;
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
  annotations = [],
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

  const outW = exportRes === '720p' ? 1280 : 1920;
  const outH = exportRes === '720p' ? 720 : 1080;
  const anyCutHasAnnotations = validCuts.some(c => getAnnotationsForCut(annotations, c).length > 0);
  // Merged MP4 requires matching stream parameters across all clips when any clip is re-encoded
  const forceReencodeAll = reencode || (exportMode === 'merge' && anyCutHasAnnotations);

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

    let hasAudio = true;
    const anyCutHasFreezes = validCuts.some(c => normalizeCutFreezes(annotations, c).length > 0);
    if (anyCutHasFreezes) {
      logLines.length = 0;
      await ffmpeg.exec(['-i', inputName]);
      hasAudio = logLines.some(line => /Stream #\d+:\d+.*Audio:/i.test(line));
    }

    const clipOutputs = [];
    for (let i = 0; i < validCuts.length; i++) {
      const cut = validCuts[i];
      const outName = buildCutFilename(cut, i);
      tempFiles.push(outName);
      const cutAnns = getAnnotationsForCut(annotations, cut);
      const freezes = normalizeCutFreezes(cutAnns, cut);
      const drawableAnns = cutAnns.filter(a => a.type !== 'freeze');
      const shouldReencode = forceReencodeAll || cutAnns.length > 0;
      const basePct = 15 + Math.round((i / validCuts.length) * 70);
      onProgress?.({
        stage: 'trimming',
        message: cutAnns.length
          ? `Burning in ${cutAnns.length} annotation${cutAnns.length > 1 ? 's' : ''} on clip ${i + 1} of ${validCuts.length}…`
          : shouldReencode
            ? `Encoding clip ${i + 1} of ${validCuts.length} (${exportRes} 60 FPS)…`
            : `Cutting clip ${i + 1} of ${validCuts.length} (fast mode)…`,
        percent: basePct,
      });

      let args;
      if (drawableAnns.length || freezes.length) {
        const totalFreezeDur = freezes.reduce((acc, f) => acc + f.duration, 0);
        const outDur = Math.max(0.1, Number(cut.end) - Number(cut.start) + totalFreezeDur);
        const overlays = [];
        const movingCircles = drawableAnns.filter(
          a => a.type === 'circle' && Array.isArray(a.keyframes) && a.keyframes.length > 1,
        );
        const staticAnns = drawableAnns.filter(
          a => !(a.type === 'circle' && Array.isArray(a.keyframes) && a.keyframes.length > 1),
        );

        // Group static annotations by identical output-timeline [relStart, relEnd]
        const staticGroups = new Map();
        staticAnns.forEach((ann) => {
          const clampedStart = Math.max(Number(cut.start), Number(ann.startTime) || 0);
          const clampedEnd = Math.min(Number(cut.end), Number(ann.endTime) || clampedStart);
          const relStart = Math.max(0, Math.round(mapSourceTimeToOutputTime(clampedStart, cut.start, freezes, false) * 100) / 100);
          const relEnd = Math.min(outDur, Math.round(mapSourceTimeToOutputTime(clampedEnd, cut.start, freezes, true) * 100) / 100);
          if (relEnd <= relStart) return;
          const key = `${relStart.toFixed(2)}_${relEnd.toFixed(2)}`;
          if (!staticGroups.has(key)) staticGroups.set(key, { relStart, relEnd, sampleTime: clampedStart, items: [] });
          staticGroups.get(key).items.push(ann);
        });

        let ovIdx = 0;
        for (const grp of staticGroups.values()) {
          const pngName = `ov_${i}_${ovIdx++}.png`;
          tempFiles.push(pngName);
          const bytes = await renderStaticAnnotationsPng(grp.items, outW, outH, grp.sampleTime);
          await ffmpeg.writeFile(pngName, bytes);
          overlays.push({ fileName: pngName, relStart: grp.relStart, relEnd: grp.relEnd, xExpr: '0', yExpr: '0' });
        }

        for (const circle of movingCircles) {
          const clampedStart = Math.max(Number(cut.start), Number(circle.startTime) || 0);
          const clampedEnd = Math.min(Number(cut.end), Number(circle.endTime) || clampedStart);
          const relStart = Math.max(0, mapSourceTimeToOutputTime(clampedStart, cut.start, freezes, false));
          const relEnd = Math.min(outDur, mapSourceTimeToOutputTime(clampedEnd, cut.start, freezes, true));
          if (relEnd <= relStart) continue;
          const sprite = await renderCircleSpritePng(circle, outW, outH);
          const pngName = `ov_${i}_${ovIdx++}.png`;
          tempFiles.push(pngName);
          await ffmpeg.writeFile(pngName, sprite.bytes);

          const mappedKfs = mapCircleKeyframesForFreezes(circle.keyframes, Number(cut.start), freezes);
          const xPts = mappedKfs.map(k => ({
            t: k.t,
            v: (k.x / 100) * outW - sprite.anchorX,
          }));
          const yPts = mappedKfs.map(k => ({
            t: k.t,
            v: (k.y / 100) * outH - sprite.anchorY,
          }));
          overlays.push({
            fileName: pngName,
            relStart,
            relEnd,
            xExpr: buildPiecewiseLinearExpr(xPts, xPts[0]?.v ?? 0),
            yExpr: buildPiecewiseLinearExpr(yPts, yPts[0]?.v ?? 0),
          });
        }

        args = (overlays.length || freezes.length)
          ? buildFFmpegAnnotatedTrimArgs({
              inputName,
              outputName: outName,
              start: cut.start,
              end: cut.end,
              exportRes,
              overlays,
              freezes,
              hasAudio,
            })
          : buildFFmpegTrimArgs({
              inputName,
              outputName: outName,
              start: cut.start,
              end: cut.end,
              exportRes,
            });
      } else {
        args = shouldReencode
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
      }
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
