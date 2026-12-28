import {
  iconCheck,
  iconDownload,
  iconPause,
  iconPlay,
  iconPlus,
  iconReset,
  iconSave,
  iconSync,
  iconTrash,
  iconVideo,
  iconX,
} from '../../../shared/ui/icons.js';
import { UI_FIELD_CLS, escapeHtml } from '../../../shared/ui/ui.js';
import { getToolIconSvg } from '../video-analysis/telestrator/constants.js';
import {
  COURT_DIMS,
  PALETTE,
  TOOLS,
  WIDTHS,
  buildPresetTokens,
} from './constants.js';
import {
  closeBoardExportPreview,
  downloadBoardPngFromPreview,
  downloadBoardVideoFromPreview,
  exportBoardPng,
  exportBoardVideo,
  openBoardPngPreview,
  openBoardVideoPreview,
  replayBoardVideoPreview,
  setBoardPngPreviewScope,
} from './export.js';
import {
  _boardSetPlayName,
  _boardSetPlayNotes,
  addBoardFrame,
  addBoardToken,
  applyBoardPreset,
  bindBoardCanvasEvents,
  clearBoardDrawings,
  deleteBoardFrame,
  deleteBoardPlay,
  loadBoardPlay,
  moveBoardFrame,
  newBoardPlay,
  redoBoardAction,
  saveBoardPlay,
  selectBoardFrame,
  setBoardColor,
  setBoardCourtMode,
  setBoardTool,
  setBoardWidth,
  undoBoardAction,
} from './interactions.js';
import {
  cycleBoardSpeed,
  interpolateBoardTokens,
  stopBoardPlay,
  toggleBoardLoop,
  toggleBoardPlay,
} from './player.js';
import {
  boardState,
  readSavedPlays,
  setBoardRenderCallback,
} from './state.js';
import {
  buildBoardSvgMarkup,
  buildMiniFrameSvg,
} from './svg-renderer.js';
import {
  boardSyncState,
  ensureBoardUserSynced,
  refreshBoardCloudSync,
} from './sync.js';

export { buildPresetTokens, interpolateBoardTokens };

// ============================================================
// DIGITAL STRATEGY BOARD (#board)
// ============================================================

let _activeBoardContainer = null;

/** @param {HTMLElement | null} [targetEl] */
export async function renderBoardPage(targetEl = null) {
  if (targetEl) _activeBoardContainer = targetEl;
  const content = (_activeBoardContainer && _activeBoardContainer.isConnected)
    ? _activeBoardContainer
    : document.getElementById('content');
  if (!content) return;
  const plays = readSavedPlays();
  const { aspect } = COURT_DIMS[boardState.courtMode] || COURT_DIMS.half;

  const toolBtnCls = active =>
    `inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition ${active
      ? 'border-brand/50 bg-brand text-white'
      : 'border-border-subtle bg-elevated text-slate-300 hover:bg-card hover:text-white'}`;

  content.innerHTML = `
  <div class="flex flex-col gap-4">
    <section class="rounded-xl border border-border-subtle bg-surface p-4 sm:px-5 sm:py-4">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div class="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">OVERVIEW · STRATEGY BOARD</div>
          <h1 class="mt-0.5 text-lg font-extrabold tracking-tight text-white sm:text-xl">Digital Strategy Board</h1>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <div class="inline-flex rounded-lg border border-border-subtle bg-elevated p-0.5">
            <button type="button" class="cursor-pointer rounded-md px-3 py-1 text-xs font-semibold transition ${boardState.courtMode === 'half' ? 'bg-brand text-white' : 'text-slate-400 hover:text-white'}" onclick="setBoardCourtMode('half')">Half Court</button>
            <button type="button" class="cursor-pointer rounded-md px-3 py-1 text-xs font-semibold transition ${boardState.courtMode === 'full' ? 'bg-brand text-white' : 'text-slate-400 hover:text-white'}" onclick="setBoardCourtMode('full')">Full Court</button>
          </div>
          <button type="button" class="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-elevated px-3 text-xs font-semibold text-slate-100 transition hover:bg-card" onclick="openBoardPngPreview()">
            ${iconDownload(13)}<span>Export PNG</span>
          </button>
          <button type="button" class="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-brand/40 bg-brand/15 px-3 text-xs font-semibold text-brand-light transition hover:bg-brand/25 disabled:opacity-50" ${boardState.isExportingVideo ? 'disabled' : ''} onclick="openBoardVideoPreview()">
            ${iconVideo(13)}<span>${boardState.isExportingVideo ? 'Recording…' : 'Export Video'}</span>
          </button>
        </div>
      </div>

      <div class="mt-3 flex flex-wrap items-center justify-between gap-2.5 border-t border-border-subtle/80 pt-3">
        <div class="flex flex-wrap items-center gap-1">
          ${TOOLS.map(t => `<button type="button" title="${escapeHtml(t.label)}" aria-label="${escapeHtml(t.label)}" class="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border transition ${boardState.tool === t.id ? 'border-brand/50 bg-brand text-white' : 'border-border-subtle bg-elevated text-slate-300 hover:bg-card hover:text-white'}" onclick="setBoardTool('${t.id}')">${t.id === 'erase' ? iconX(14) : getToolIconSvg(t.id, 15)}</button>`).join('')}
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <div class="flex items-center gap-1 rounded-lg border border-border-subtle bg-elevated px-2 py-1">
            ${PALETTE.map(c => `<button type="button" class="h-5 w-5 cursor-pointer rounded-full border-2 transition ${boardState.color === c.hex ? 'border-white scale-110' : 'border-transparent opacity-80 hover:opacity-100'}" style="background:${c.hex}" title="${c.label}" aria-label="${c.label} color" onclick="setBoardColor('${c.hex}')"></button>`).join('')}
          </div>
          <div class="flex items-center gap-1 rounded-lg border border-border-subtle bg-elevated p-0.5">
            ${WIDTHS.map(w => `<button type="button" class="cursor-pointer rounded-md px-2 py-1 text-[11px] font-semibold transition ${boardState.strokeWidth === w.id ? 'bg-slate-600 text-white' : 'text-slate-400 hover:text-white'}" onclick="setBoardWidth(${w.id})">${w.label}</button>`).join('')}
          </div>
          <div class="flex items-center gap-1">
            <button type="button" class="${toolBtnCls(false)}" onclick="undoBoardAction()" title="Undo">${iconReset(12)}<span>Undo</span></button>
            <button type="button" class="${toolBtnCls(false)}" onclick="redoBoardAction()" title="Redo"><span>Redo</span></button>
            <button type="button" class="${toolBtnCls(false)}" onclick="clearBoardDrawings()" title="Clear drawings">${iconTrash(12)}<span>Clear</span></button>
          </div>
        </div>
      </div>

      <div class="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-border-subtle/50 pt-2.5">
        <span class="mr-1 text-[11px] font-bold tracking-wider text-slate-400 uppercase">Add</span>
        <button type="button" title="Add Offense" aria-label="Add Offense" class="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-blue-500/40 bg-blue-500/15 transition hover:bg-blue-500/25" onclick="addBoardToken('offense')">
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="9" fill="#2563eb" stroke="#93c5fd" stroke-width="2" />
            <text x="12" y="15.5" text-anchor="middle" fill="#ffffff" font-family="system-ui, sans-serif" font-size="10" font-weight="800">1</text>
          </svg>
        </button>
        <button type="button" title="Add Defense" aria-label="Add Defense" class="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/15 transition hover:bg-rose-500/25" onclick="addBoardToken('defense')">
          <svg width="18" height="18" viewBox="-26 -18 52 36" aria-hidden="true">
            <path d="M -21 -6 C -16 11, 16 11, 21 -6 L 15 -8 C 11 2, -11 2, -15 -8 Z" fill="#f43f5e" stroke="#fff1f2" stroke-width="1.8" stroke-linejoin="round" />
            <circle cx="0" cy="-3" r="7.5" fill="#f43f5e" stroke="#fff1f2" stroke-width="1.8" />
          </svg>
        </button>
        <button type="button" title="Add Basketball" aria-label="Add Basketball" class="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-orange-500/40 bg-orange-500/15 transition hover:bg-orange-500/25" onclick="addBoardToken('ball')">
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="9.5" fill="#ea580c" stroke="#0f172a" stroke-width="1.8" />
            <line x1="2.5" y1="12" x2="21.5" y2="12" stroke="#0f172a" stroke-width="1.6" />
            <line x1="12" y1="2.5" x2="12" y2="21.5" stroke="#0f172a" stroke-width="1.6" />
            <path d="M 6.5 4.3 Q 10.2 12 6.5 19.7" fill="none" stroke="#0f172a" stroke-width="1.6" stroke-linecap="round" />
            <path d="M 17.5 4.3 Q 13.8 12 17.5 19.7" fill="none" stroke="#0f172a" stroke-width="1.6" stroke-linecap="round" />
          </svg>
        </button>
        <button type="button" title="Add Cone" aria-label="Add Cone" class="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-amber-500/40 bg-amber-500/15 transition hover:bg-amber-500/25" onclick="addBoardToken('cone')">
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M 10.5 2.5 Q 12 1.2 13.5 2.5 L 18.8 18.5 L 5.2 18.5 Z" fill="#ea580c" />
            <polygon points="8.6,8.2 15.4,8.2 16.4,11.2 7.6,11.2" fill="#e2e8f0" />
            <polygon points="6.9,13.4 17.1,13.4 18.1,16.4 5.9,16.4" fill="#e2e8f0" />
            <rect x="2.5" y="18" width="19" height="3.5" rx="1.5" fill="#c2410c" />
          </svg>
        </button>
      </div>
    </section>

    <div class="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_280px]">
      <section class="flex flex-col gap-3 rounded-2xl border border-border-subtle bg-surface p-3 sm:p-4">
        <div id="board-canvas-wrap" class="relative mx-auto w-full ${aspect} max-h-[700px] overflow-hidden rounded-xl border border-border-subtle bg-[#0f1115]">
          ${buildBoardSvgMarkup(boardState.courtMode)}
        </div>
        <div class="rounded-xl border border-border-subtle bg-elevated/60 p-3">
          <label for="board-play-notes" class="mb-1.5 block text-[11px] font-bold tracking-wider text-slate-300 uppercase">Notes</label>
          <textarea
            id="board-play-notes"
            rows="3"
            class="${UI_FIELD_CLS} w-full resize-y py-2 text-[13px] leading-relaxed"
            placeholder="Write play instructions, reads, or coaching points (included below the court on PNG export)..."
            oninput="window._boardSetPlayNotes(this.value)"
          >${escapeHtml(boardState.notes)}</textarea>
        </div>
      </section>

      <aside class="flex flex-col gap-3 rounded-2xl border border-border-subtle bg-surface p-4">
        <div>
          <div class="mb-2 flex items-center justify-between">
            <span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">Play Parts</span>
            <span id="board-frame-counter" class="font-mono text-[11px] font-semibold text-slate-300">${boardState.activeFrameIdx + 1}/${boardState.frames.length}</span>
          </div>
          <div class="grid max-h-[260px] grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
            ${boardState.frames.map((f, idx) => `
              <button
                type="button"
                onclick="selectBoardFrame(${idx})"
                class="group relative cursor-pointer overflow-hidden rounded-lg border p-1 transition ${idx === boardState.activeFrameIdx ? 'border-brand bg-brand/15 ring-1 ring-brand/50' : 'border-border-subtle bg-elevated hover:border-slate-500'}"
                title="Part ${idx + 1}"
              >
                <div id="board-frame-thumb-${idx}" class="${aspect} w-full overflow-hidden rounded bg-[#0f1115]">
                  ${buildMiniFrameSvg(f, boardState.courtMode)}
                </div>
                <div class="mt-1 flex items-center justify-between px-0.5 text-[10px] font-semibold ${idx === boardState.activeFrameIdx ? 'text-brand-light' : 'text-slate-400'}">
                  <span>Part ${idx + 1}</span>
                  <span>${(f.strokes || []).length}</span>
                </div>
              </button>
            `).join('')}
          </div>
          <div class="mt-2 flex flex-col gap-1.5">
            <div class="flex items-center gap-1.5">
              <button id="board-play-toggle-btn" type="button" class="inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-brand px-2.5 text-xs font-semibold text-white transition hover:bg-blue-500" onclick="toggleBoardPlay()">
                ${boardState.isPlaying ? iconPause(12) : iconPlay(12)}<span>${boardState.isPlaying ? 'Pause' : 'Play'}</span>
              </button>
              <button id="board-speed-btn" type="button" title="Playback speed" class="inline-flex h-8 w-11 cursor-pointer items-center justify-center rounded-lg border border-border-subtle bg-elevated text-[11px] font-semibold text-slate-200 transition hover:text-white" onclick="cycleBoardSpeed()">${boardState.playSpeed}×</button>
              <button id="board-loop-btn" type="button" title="Loop animation" class="inline-flex h-8 cursor-pointer items-center justify-center rounded-lg border px-2 text-[11px] font-semibold transition ${boardState.playLoop ? 'border-brand/50 bg-brand/20 text-brand-light' : 'border-border-subtle bg-elevated text-slate-400 hover:text-white'}" onclick="toggleBoardLoop()">Loop</button>
            </div>
            <button type="button" class="inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-brand/40 bg-brand/15 px-2.5 text-xs font-semibold text-brand-light transition hover:bg-brand/25" onclick="addBoardFrame()">
              ${iconPlus(12)}<span>Add Play Part</span>
            </button>
            <div class="grid grid-cols-3 gap-1.5">
              <button type="button" class="inline-flex h-7 cursor-pointer items-center justify-center rounded-md border border-border-subtle bg-elevated px-2 text-[11px] font-semibold text-slate-300 transition hover:text-white disabled:opacity-40" ${boardState.activeFrameIdx === 0 ? 'disabled' : ''} onclick="moveBoardFrame(-1)">Up</button>
              <button type="button" class="inline-flex h-7 cursor-pointer items-center justify-center rounded-md border border-border-subtle bg-elevated px-2 text-[11px] font-semibold text-slate-300 transition hover:text-white disabled:opacity-40" ${boardState.activeFrameIdx >= boardState.frames.length - 1 ? 'disabled' : ''} onclick="moveBoardFrame(1)">Down</button>
              <button type="button" class="inline-flex h-7 cursor-pointer items-center justify-center rounded-md border border-rose-500/30 bg-rose-500/10 px-2 text-[11px] font-semibold text-rose-300 transition hover:bg-rose-500/20" onclick="deleteBoardFrame()">Delete</button>
            </div>
          </div>
        </div>

        <div class="border-t border-border-subtle pt-3">
          <div class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">Save Playbook</div>
          <div class="mt-2 flex flex-col gap-2">
            <input id="board-play-name" class="${UI_FIELD_CLS} h-9 text-[13px]" placeholder="e.g. Horns Flare Exit" value="${escapeHtml(boardState.playName)}" oninput="window._boardSetPlayName(this.value)">
            <div class="grid grid-cols-2 gap-2">
              <button type="button" class="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-elevated px-3 text-xs font-semibold text-slate-200 transition hover:bg-card hover:text-white" onclick="newBoardPlay()">
                ${iconPlus(13)}<span>New Play</span>
              </button>
              <button type="button" class="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-brand px-3 text-xs font-semibold text-white transition hover:bg-blue-500" onclick="saveBoardPlay()">
                ${iconSave(13)}<span>Save Play</span>
              </button>
            </div>
          </div>
        </div>

        <div class="border-t border-border-subtle pt-3">
          <div class="mb-2 flex items-center justify-between">
            <span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">Saved Plays (${plays.length})</span>
            <button type="button" class="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border border-border-subtle bg-elevated px-2 text-[10px] font-semibold text-slate-300 transition hover:text-white" title="Sync plays with your account" onclick="refreshBoardCloudSync()">
              ${iconSync(11)}<span>${boardSyncState.status === 'syncing' ? 'Syncing…' : 'Sync'}</span>
            </button>
          </div>
          ${plays.length === 0
            ? `<div class="rounded-lg border border-dashed border-border-subtle bg-elevated/50 px-3 py-5 text-center text-xs text-slate-400">No saved plays yet. Draw a diagram and click Save Play.</div>`
            : `<div class="flex max-h-[260px] flex-col gap-2 overflow-y-auto pr-0.5">
                ${plays.map(p => {
                  const parts = Array.isArray(p.frames) && p.frames.length ? p.frames.length : 1;
                  return `
                  <div class="flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-elevated px-2.5 py-2">
                    <button type="button" class="min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-left" onclick="loadBoardPlay('${escapeHtml(p.id)}')">
                      <div class="truncate text-xs font-semibold text-slate-100">${escapeHtml(p.name)}</div>
                      <div class="text-[10px] text-slate-400 uppercase">${p.courtMode === 'full' ? 'Full Court' : 'Half Court'} · ${parts} ${parts === 1 ? 'part' : 'parts'}</div>
                    </button>
                    <button type="button" class="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-border-subtle bg-card text-slate-400 transition hover:text-rose-400" title="Delete play" onclick="deleteBoardPlay('${escapeHtml(p.id)}')">${iconX(12)}</button>
                  </div>`;
                }).join('')}
              </div>`}
        </div>
        <div class="mt-auto rounded-lg border border-border-subtle bg-elevated/60 px-3 py-2 text-[11px] text-slate-400">
          ${iconCheck(11)} ${boardSyncState.status === 'synced'
            ? 'Synced privately to your account across devices.'
            : boardSyncState.status === 'error'
              ? escapeHtml(boardSyncState.lastError || 'Cloud sync paused — saved locally.')
              : 'Saved locally in this browser. Sign in to sync across devices.'}
        </div>
      </aside>
    </div>
  </div>`;

  bindBoardCanvasEvents();
  ensureBoardUserSynced();
}

setBoardRenderCallback(renderBoardPage);

if (typeof window !== 'undefined') {
  Object.assign(window, {
    renderBoardPage,
    setBoardCourtMode,
    setBoardTool,
    setBoardColor,
    setBoardWidth,
    applyBoardPreset,
    addBoardToken,
    selectBoardFrame,
    addBoardFrame,
    moveBoardFrame,
    deleteBoardFrame,
    toggleBoardPlay,
    stopBoardPlay,
    toggleBoardLoop,
    cycleBoardSpeed,
    undoBoardAction,
    redoBoardAction,
    clearBoardDrawings,
    newBoardPlay,
    saveBoardPlay,
    loadBoardPlay,
    deleteBoardPlay,
    exportBoardPng,
    exportBoardVideo,
    openBoardPngPreview,
    openBoardVideoPreview,
    closeBoardExportPreview,
    setBoardPngPreviewScope,
    downloadBoardPngFromPreview,
    replayBoardVideoPreview,
    downloadBoardVideoFromPreview,
    refreshBoardCloudSync,
    _boardSetPlayName,
    _boardSetPlayNotes,
  });
}
