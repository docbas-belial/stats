import { iconDownload, iconReset, iconVideo, iconX } from '../../../shared/ui/icons.js';
import { escapeHtml, toast } from '../../../shared/ui/ui.js';
import { COURT_DIMS, FRAME_DURATION_MS } from './constants.js';
import { interpolateBoardTokens, stopBoardPlay } from './player.js';
import {
  boardState,
  syncActiveFrameFromState,
  triggerBoardRender,
} from './state.js';
import {
  courtLinesMarkup,
  strokeMarkup,
  tokenMarkup,
} from './svg-renderer.js';

// ============================================================
// STRATEGY BOARD PNG & VIDEO EXPORT + PREVIEW MODAL
// ============================================================

const PREVIEW_MODAL_ID = 'board-export-preview-modal';
let _pngPreviewScope = 'current';
let _pngPreviewDataUrl = '';
let _videoPreviewRafId = null;

function _getBoardPlayTitle() {
  const input = typeof document !== 'undefined' ? document.getElementById('board-play-name') : null;
  const raw = input ? input.value : boardState.playName;
  const title = String(raw || '').trim();
  boardState.playName = title;
  return title;
}

function _safeExportSlug(title) {
  return (title || 'strategy-board')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'strategy-board';
}

function _wrapCanvasText(ctx, text, maxWidth) {
  const paragraphs = String(text || '').split(/\r?\n/);
  const lines = [];
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines.push('');
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const test = `${current} ${words[i]}`;
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }
  return lines;
}

function _svgStringToImage(svgStr) {
  return new Promise((resolve, reject) => {
    const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function _buildFrameSvgString(frame, mode) {
  const { w, h } = COURT_DIMS[mode] || COURT_DIMS.half;
  const strokesSvg = (frame.strokes || []).map((s, idx) => strokeMarkup(s, idx)).join('');
  const tokensSvg = (frame.tokens || []).map(t => tokenMarkup(t)).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
    ${courtLinesMarkup(mode)}
    <g>${strokesSvg}</g>
    <g>${tokensSvg}</g>
  </svg>`;
}

function _drawBoardFrameToCanvas(ctx, canvas, courtImg, mode, title, notesText) {
  const { w, h } = COURT_DIMS[mode] || COURT_DIMS.half;
  const isFull = mode === 'full';
  const padX = isFull ? 96 : 64;
  const headerH = title ? 92 : 44;

  ctx.fillStyle = '#0f1115';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (title) {
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 44px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title, canvas.width / 2, 62);
  }

  ctx.drawImage(courtImg, padX, headerH, w, h);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 4;
  ctx.strokeRect(padX, headerH, w, h);

  const notesTop = headerH + h + 64;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 36px system-ui, -apple-system, sans-serif';
  const labelText = 'Notes:';
  ctx.fillText(labelText, padX, notesTop);
  const labelW = ctx.measureText(labelText).width + 22;

  const lineSpacing = 62;
  const lineCount = isFull ? 3 : 4;
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 3;
  if (isFull) {
    const colGap = 56;
    const colW = (w - colGap * 2) / 3;
    for (let r = 0; r < lineCount; r++) {
      const ly = notesTop + r * lineSpacing + 8;
      for (let c = 0; c < 3; c++) {
        const xStart = padX + c * (colW + colGap) + (r === 0 && c === 0 ? labelW : 0);
        const xEnd = padX + c * (colW + colGap) + colW;
        ctx.beginPath();
        ctx.moveTo(xStart, ly);
        ctx.lineTo(xEnd, ly);
        ctx.stroke();
      }
    }
  } else {
    for (let r = 0; r < lineCount; r++) {
      const ly = notesTop + r * lineSpacing + 8;
      const xStart = r === 0 ? padX + labelW : padX;
      ctx.beginPath();
      ctx.moveTo(xStart, ly);
      ctx.lineTo(padX + w, ly);
      ctx.stroke();
    }
  }

  if (notesText) {
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '500 32px system-ui, -apple-system, sans-serif';
    const wrapped = _wrapCanvasText(ctx, notesText, w - labelW);
    wrapped.slice(0, lineCount).forEach((ln, i) => {
      const lx = i === 0 ? padX + labelW : padX;
      const ly = notesTop + i * lineSpacing - 2;
      ctx.fillText(ln, lx, ly);
    });
  }
}

async function _buildPngCanvas(scope = 'current') {
  syncActiveFrameFromState();
  const mode = boardState.courtMode;
  const { w, h } = COURT_DIMS[mode] || COURT_DIMS.half;
  const isFull = mode === 'full';
  const title = _getBoardPlayTitle();

  if (scope !== 'all' || boardState.frames.length <= 1) {
    const activeFrame = boardState.frames[boardState.activeFrameIdx] || {
      tokens: boardState.tokens,
      strokes: boardState.strokes,
      notes: boardState.notes,
    };
    const padX = isFull ? 96 : 64;
    const headerH = title ? 92 : 44;
    const footerH = isFull ? 280 : 320;
    const canvas = document.createElement('canvas');
    canvas.width = w + padX * 2;
    canvas.height = headerH + h + footerH;
    const ctx = canvas.getContext('2d');
    const img = await _svgStringToImage(_buildFrameSvgString(activeFrame, mode));
    _drawBoardFrameToCanvas(ctx, canvas, img, mode, title, String(activeFrame.notes || '').trim());
    return canvas;
  }

  // All Parts coaching sheet (2 columns for half-court, 1 column for full-court)
  const frames = boardState.frames;
  const cols = isFull ? 1 : 2;
  const rows = Math.ceil(frames.length / cols);
  const cellPad = 48;
  const cellScale = isFull ? 0.62 : 0.56;
  const cw = Math.round(w * cellScale);
  const ch = Math.round(h * cellScale);
  const labelH = 44;
  const notesH = 128;
  const cellH = labelH + ch + notesH;
  const headerH = title ? 112 : 52;
  const outerPad = 56;

  const canvas = document.createElement('canvas');
  canvas.width = outerPad * 2 + cols * cw + (cols - 1) * cellPad;
  canvas.height = headerH + rows * cellH + (rows - 1) * cellPad + outerPad;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#0f1115';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (title) {
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 42px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title, canvas.width / 2, 68);
  }

  const images = await Promise.all(
    frames.map(f => _svgStringToImage(_buildFrameSvgString(f, mode)))
  );

  for (let i = 0; i < frames.length; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = outerPad + col * (cw + cellPad);
    const y = headerH + row * (cellH + cellPad);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#93c5fd';
    ctx.font = '700 24px system-ui, -apple-system, sans-serif';
    ctx.fillText(`Part ${i + 1}`, x, y + 30);

    ctx.drawImage(images[i], x, y + labelH, cw, ch);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.strokeRect(x, y + labelH, cw, ch);

    const nTop = y + labelH + ch + 34;
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '700 20px system-ui, -apple-system, sans-serif';
    const nLabel = 'Notes:';
    ctx.fillText(nLabel, x, nTop);
    const nLabelW = ctx.measureText(nLabel).width + 12;

    const lineSpacing = 34;
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    for (let r = 0; r < 3; r++) {
      const ly = nTop + r * lineSpacing + 6;
      const xStart = r === 0 ? x + nLabelW : x;
      ctx.beginPath();
      ctx.moveTo(xStart, ly);
      ctx.lineTo(x + cw, ly);
      ctx.stroke();
    }

    const noteText = String(frames[i].notes || '').trim();
    if (noteText) {
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '500 19px system-ui, -apple-system, sans-serif';
      const wrapped = _wrapCanvasText(ctx, noteText, cw - nLabelW);
      wrapped.slice(0, 3).forEach((ln, li) => {
        ctx.fillText(ln, li === 0 ? x + nLabelW : x, nTop + li * lineSpacing - 2);
      });
    }
  }

  return canvas;
}

function _stopVideoPreviewLoop() {
  if (_videoPreviewRafId != null) {
    cancelAnimationFrame(_videoPreviewRafId);
    _videoPreviewRafId = null;
  }
}

export function closeBoardExportPreview() {
  _stopVideoPreviewLoop();
  const modal = document.getElementById(PREVIEW_MODAL_ID);
  if (modal) modal.remove();
}

function _ensurePreviewModal() {
  let modal = document.getElementById(PREVIEW_MODAL_ID);
  if (!modal) {
    modal = document.createElement('div');
    modal.id = PREVIEW_MODAL_ID;
    modal.className = 'fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4';
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeBoardExportPreview();
    });
    document.body.appendChild(modal);
  }
  return modal;
}

export async function setBoardPngPreviewScope(scope) {
  _pngPreviewScope = scope === 'all' ? 'all' : 'current';
  const curBtn = document.getElementById('board-preview-scope-current');
  const allBtn = document.getElementById('board-preview-scope-all');
  const activeCls = 'cursor-pointer rounded-md bg-brand px-3 py-1 text-xs font-semibold text-white transition';
  const idleCls = 'cursor-pointer rounded-md px-3 py-1 text-xs font-semibold text-slate-400 transition hover:text-white';
  if (curBtn) curBtn.className = _pngPreviewScope === 'current' ? activeCls : idleCls;
  if (allBtn) allBtn.className = _pngPreviewScope === 'all' ? activeCls : idleCls;

  const imgEl = document.getElementById('board-png-preview-img');
  const loadingEl = document.getElementById('board-png-preview-loading');
  if (loadingEl) loadingEl.classList.remove('hidden');
  if (imgEl) imgEl.classList.add('opacity-40');

  try {
    const canvas = await _buildPngCanvas(_pngPreviewScope);
    _pngPreviewDataUrl = canvas.toDataURL('image/png');
    if (imgEl) {
      imgEl.src = _pngPreviewDataUrl;
      imgEl.classList.remove('opacity-40');
    }
  } catch {
    toast('Failed to render PNG preview', 'error');
  } finally {
    if (loadingEl) loadingEl.classList.add('hidden');
  }
}

export async function openBoardPngPreview(scope = 'current') {
  stopBoardPlay();
  syncActiveFrameFromState();
  _pngPreviewScope = scope === 'all' ? 'all' : 'current';
  const title = _getBoardPlayTitle();
  const partCount = boardState.frames.length;
  const modal = _ensurePreviewModal();
  modal.innerHTML = `
    <div class="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-border-subtle bg-surface shadow-2xl">
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-5 py-3.5">
        <div>
          <div class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">Preview Export</div>
          <h2 class="text-base font-extrabold text-white">${title ? escapeHtml(title) : 'PNG Export Preview'}</h2>
        </div>
        <div class="flex items-center gap-2">
          <div class="inline-flex rounded-lg border border-border-subtle bg-elevated p-0.5">
            <button id="board-preview-scope-current" type="button" onclick="setBoardPngPreviewScope('current')" class="cursor-pointer rounded-md px-3 py-1 text-xs font-semibold transition">Current Part</button>
            <button id="board-preview-scope-all" type="button" onclick="setBoardPngPreviewScope('all')" class="cursor-pointer rounded-md px-3 py-1 text-xs font-semibold transition">All Parts (${partCount})</button>
          </div>
          <button type="button" onclick="closeBoardExportPreview()" class="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-border-subtle bg-elevated text-slate-300 transition hover:text-white" aria-label="Close preview">${iconX(14)}</button>
        </div>
      </div>
      <div class="relative flex min-h-[260px] flex-1 items-center justify-center overflow-auto bg-[#0b0d12] p-4">
        <div id="board-png-preview-loading" class="text-xs font-semibold text-slate-400">Rendering preview…</div>
        <img id="board-png-preview-img" alt="Strategy board PNG preview" class="max-h-[65vh] w-auto rounded-lg border border-border-subtle transition-opacity" />
      </div>
      <div class="flex items-center justify-end gap-2 border-t border-border-subtle px-5 py-3">
        <button type="button" onclick="closeBoardExportPreview()" class="inline-flex h-9 cursor-pointer items-center rounded-lg border border-border-subtle bg-elevated px-4 text-xs font-semibold text-slate-200 transition hover:bg-card">Cancel</button>
        <button type="button" onclick="downloadBoardPngFromPreview()" class="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-brand px-4 text-xs font-semibold text-white transition hover:bg-blue-500">
          ${iconDownload(13)}<span>Download PNG</span>
        </button>
      </div>
    </div>
  `;
  await setBoardPngPreviewScope(_pngPreviewScope);
}

export async function downloadBoardPngFromPreview() {
  if (!_pngPreviewDataUrl) {
    const canvas = await _buildPngCanvas(_pngPreviewScope);
    _pngPreviewDataUrl = canvas.toDataURL('image/png');
  }
  const title = _getBoardPlayTitle();
  const suffix = _pngPreviewScope === 'all' && boardState.frames.length > 1 ? '-all-parts' : '';
  const a = document.createElement('a');
  a.download = `${_safeExportSlug(title)}${suffix}.png`;
  a.href = _pngPreviewDataUrl;
  a.click();
  toast('Strategy board exported as PNG', 'success');
  closeBoardExportPreview();
}

export async function replayBoardVideoPreview() {
  _stopVideoPreviewLoop();
  const canvas = document.getElementById('board-video-preview-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const mode = boardState.courtMode;
  const { w, h } = COURT_DIMS[mode] || COURT_DIMS.half;
  const title = _getBoardPlayTitle();
  const frames = boardState.frames;
  const speed = Math.max(0.25, Number(boardState.playSpeed) || 1);
  const segDurationMs = FRAME_DURATION_MS / speed;
  const statusEl = document.getElementById('board-video-preview-status');

  // Pre-render static court + strokes images per frame? Dynamic tokens change each frame,
  // so render compact SVG images directly via rAF (smooth for preview).
  let segIdx = 0;
  let segStart = performance.now();
  let busy = false;

  const step = async (now) => {
    if (!document.getElementById('board-video-preview-canvas')) {
      _stopVideoPreviewLoop();
      return;
    }
    if (!busy) {
      busy = true;
      const elapsed = now - segStart;
      const progress = Math.min(1, elapsed / segDurationMs);
      const fromFrame = frames[segIdx];
      const toFrame = frames[Math.min(segIdx + 1, frames.length - 1)];
      const tokens = interpolateBoardTokens(fromFrame.tokens || [], toFrame.tokens || [], progress, fromFrame.strokes || []);
      const strokesSvg = (fromFrame.strokes || []).map((s, idx) => strokeMarkup(s, idx)).join('');
      const tokensSvg = tokens.map(t => tokenMarkup(t)).join('');
      const svgStr = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
        ${courtLinesMarkup(mode)}
        <g>${strokesSvg}</g>
        <g>${tokensSvg}</g>
      </svg>`;
      try {
        const img = await _svgStringToImage(svgStr);
        _drawBoardFrameToCanvas(ctx, canvas, img, mode, title, String(fromFrame.notes || '').trim());
        if (statusEl) statusEl.textContent = `Part ${segIdx + 1}/${frames.length} · ${speed}×`;
      } catch {
        // Ignore transient image decode error during rapid close
      }
      busy = false;

      if (progress >= 1) {
        if (segIdx + 1 < frames.length - 1) {
          segIdx += 1;
          segStart = performance.now();
        } else {
          segIdx = 0;
          segStart = performance.now() + 450;
        }
      }
    }
    _videoPreviewRafId = requestAnimationFrame(step);
  };

  _videoPreviewRafId = requestAnimationFrame(step);
}

export function openBoardVideoPreview() {
  stopBoardPlay();
  syncActiveFrameFromState();
  if (boardState.frames.length < 2) {
    toast('Add at least 2 play parts to preview & export video', 'info');
    return;
  }
  const mode = boardState.courtMode;
  const { w, h } = COURT_DIMS[mode] || COURT_DIMS.half;
  const isFull = mode === 'full';
  const padX = isFull ? 96 : 64;
  const title = _getBoardPlayTitle();
  const headerH = title ? 92 : 44;
  const footerH = isFull ? 280 : 320;

  const modal = _ensurePreviewModal();
  modal.innerHTML = `
    <div class="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-border-subtle bg-surface shadow-2xl">
      <div class="flex items-center justify-between gap-2 border-b border-border-subtle px-5 py-3.5">
        <div>
          <div class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">Preview Export</div>
          <h2 class="text-base font-extrabold text-white">${title ? escapeHtml(title) : 'Video Export Preview'}</h2>
        </div>
        <div class="flex items-center gap-2">
          <span id="board-video-preview-status" class="rounded-md border border-border-subtle bg-elevated px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-300">Part 1/${boardState.frames.length}</span>
          <button type="button" onclick="replayBoardVideoPreview()" class="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-border-subtle bg-elevated px-2.5 text-xs font-semibold text-slate-200 transition hover:text-white">
            ${iconReset(12)}<span>Replay</span>
          </button>
          <button type="button" onclick="closeBoardExportPreview()" class="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-border-subtle bg-elevated text-slate-300 transition hover:text-white" aria-label="Close preview">${iconX(14)}</button>
        </div>
      </div>
      <div class="flex min-h-[260px] flex-1 items-center justify-center overflow-auto bg-[#0b0d12] p-4">
        <canvas id="board-video-preview-canvas" width="${w + padX * 2}" height="${headerH + h + footerH}" class="max-h-[65vh] w-auto rounded-lg border border-border-subtle"></canvas>
      </div>
      <div class="flex items-center justify-end gap-2 border-t border-border-subtle px-5 py-3">
        <button type="button" onclick="closeBoardExportPreview()" class="inline-flex h-9 cursor-pointer items-center rounded-lg border border-border-subtle bg-elevated px-4 text-xs font-semibold text-slate-200 transition hover:bg-card">Cancel</button>
        <button type="button" onclick="downloadBoardVideoFromPreview()" class="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-brand px-4 text-xs font-semibold text-white transition hover:bg-blue-500">
          ${iconVideo(13)}<span>Download Video</span>
        </button>
      </div>
    </div>
  `;
  replayBoardVideoPreview();
}

export async function downloadBoardVideoFromPreview() {
  closeBoardExportPreview();
  await exportBoardVideo();
}

export async function exportBoardVideo() {
  if (boardState.isExportingVideo) return;
  stopBoardPlay();
  syncActiveFrameFromState();

  const frames = boardState.frames;
  if (frames.length < 2) {
    toast('Add at least 2 play parts to export a video', 'info');
    return;
  }
  if (typeof MediaRecorder === 'undefined') {
    toast('Video recording is not supported in this browser', 'error');
    return;
  }

  const mimeCandidates = [
    'video/mp4;codecs=avc1',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  const mimeType = mimeCandidates.find(m => MediaRecorder.isTypeSupported?.(m)) || '';
  if (!mimeType) {
    toast('No supported video format available in this browser', 'error');
    return;
  }

  const mode = boardState.courtMode;
  const { w, h } = COURT_DIMS[mode] || COURT_DIMS.half;
  const isFull = mode === 'full';
  const padX = isFull ? 96 : 64;
  const title = _getBoardPlayTitle();
  const headerH = title ? 92 : 44;
  const footerH = isFull ? 280 : 320;

  const canvas = document.createElement('canvas');
  canvas.width = w + padX * 2;
  canvas.height = headerH + h + footerH;
  const ctx = canvas.getContext('2d');
  if (!ctx || typeof canvas.captureStream !== 'function') {
    toast('Canvas stream recording is unavailable in this browser', 'error');
    return;
  }

  boardState.isExportingVideo = true;
  triggerBoardRender();
  toast('Rendering strategy video…', 'info');

  try {
    const stream = canvas.captureStream(30);
    const recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: 4_000_000,
    });
    const chunks = [];
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    const donePromise = new Promise((resolve) => {
      recorder.onstop = () => resolve();
    });

    recorder.start();
    const fps = 30;
    const speed = Math.max(0.25, Number(boardState.playSpeed) || 1);
    const segDurationSec = (FRAME_DURATION_MS / 1000) / speed;
    const stepsPerSeg = Math.max(12, Math.round(segDurationSec * fps));
    const frameDelayMs = 1000 / fps;

    for (let seg = 0; seg < frames.length - 1; seg++) {
      const fromFrame = frames[seg];
      const toFrame = frames[seg + 1];
      const strokesSvg = (fromFrame.strokes || []).map((s, idx) => strokeMarkup(s, idx)).join('');
      const notesText = String(fromFrame.notes || '').trim();

      for (let i = 0; i <= stepsPerSeg; i++) {
        const progress = i / stepsPerSeg;
        const tokens = interpolateBoardTokens(fromFrame.tokens || [], toFrame.tokens || [], progress, fromFrame.strokes || []);
        const tokensSvg = tokens.map(t => tokenMarkup(t)).join('');
        const svgStr = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
          ${courtLinesMarkup(mode)}
          <g>${strokesSvg}</g>
          <g>${tokensSvg}</g>
        </svg>`;
        const img = await _svgStringToImage(svgStr);
        _drawBoardFrameToCanvas(ctx, canvas, img, mode, title, notesText);
        await new Promise(r => setTimeout(r, frameDelayMs));
      }
    }

    // Hold final part briefly so the ending reads clearly
    const lastFrame = frames[frames.length - 1];
    const lastImg = await _svgStringToImage(_buildFrameSvgString(lastFrame, mode));
    _drawBoardFrameToCanvas(ctx, canvas, lastImg, mode, title, String(lastFrame.notes || '').trim());
    await new Promise(r => setTimeout(r, 700));

    recorder.stop();
    await donePromise;

    const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
    const blob = new Blob(chunks, { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.download = `${_safeExportSlug(title)}.${ext}`;
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast(`Strategy video exported (.${ext})`, 'success');
  } catch {
    toast('Failed to export strategy video', 'error');
  } finally {
    boardState.isExportingVideo = false;
    triggerBoardRender();
  }
}

export async function exportBoardPng(scope = 'current') {
  try {
    const canvas = await _buildPngCanvas(scope);
    const title = _getBoardPlayTitle();
    const suffix = scope === 'all' && boardState.frames.length > 1 ? '-all-parts' : '';
    const a = document.createElement('a');
    a.download = `${_safeExportSlug(title)}${suffix}.png`;
    a.href = canvas.toDataURL('image/png');
    a.click();
    toast('Strategy board exported as PNG', 'success');
  } catch {
    toast('Failed to export PNG image', 'error');
  }
}
