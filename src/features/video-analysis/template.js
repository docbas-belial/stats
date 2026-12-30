// ============================================================
// VIDEO ANALYSIS — HTML TEMPLATE BUILDER
// ============================================================
import {
  iconClock,
  iconCopy,
  iconCourt,
  iconDownload,
  iconEdit,
  iconLink,
  iconPause,
  iconPlay,
  iconReset,
  iconTrash,
  iconUpload,
  iconVideo,
  iconVolume,
  iconVolumeOff,
  iconX,
} from '../../shared/ui/icons.js';
import { escapeHtml } from '../../shared/ui/ui.js';
import {
  TELESTRATOR_COLORS,
  TELESTRATOR_TOOLS,
  TELESTRATOR_VIEWBOX_H,
  TELESTRATOR_VIEWBOX_W,
  getToolIconSvg,
} from './video-telestrator.js';
import { TAG_OPTIONS } from './constants.js';

/** Build the Video Analysis studio HTML markup. */
export function buildVideoAnalysisHTML(vaState) {
  const tagOptionsHtml = TAG_OPTIONS.map(t => `<option value="${t}">${t}</option>`).join('');

  return `
  <div id="va-root" class="flex flex-col gap-3">
    <!-- Toolbar -->
    <div class="bg-card border border-border-subtle rounded-xl p-2.5 sm:px-3.5 flex flex-wrap items-center justify-between gap-2.5">
      <form id="va-yt-form" class="flex-1 min-w-[240px] flex items-center gap-1.5">
        <div class="relative flex-1 min-w-0">
          <span class="text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none inline-flex">${iconLink(14)}</span>
          <input
            id="va-yt-input"
            type="text"
            value="${escapeHtml(vaState.youtubeUrl)}"
            placeholder="Paste YouTube match link…"
            class="w-full h-8 pl-8 pr-2.5 rounded-md bg-surface border border-border-subtle text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-brand transition-colors"
          />
        </div>
        <button
          type="submit"
          class="h-8 px-3 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-xs font-medium text-slate-200 whitespace-nowrap transition-colors shrink-0"
        >
          Load Video
        </button>
        <button
          id="va-btn-toolbar-local"
          type="button"
          title="Load local MP4/MOV file for browser trimming"
          class="h-8 px-2.5 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-xs font-medium text-slate-200 whitespace-nowrap transition-colors shrink-0 inline-flex items-center gap-1.5"
        >
          ${iconUpload(13)}
          <span class="hidden sm:inline">Local File</span>
        </button>
        <input id="va-toolbar-local-file" type="file" accept="video/mp4,video/*" class="hidden" />
      </form>

      <div class="flex items-center gap-2 shrink-0 flex-wrap">
        <button
          id="va-btn-history"
          type="button"
          class="h-8 px-3 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-xs font-medium text-slate-200 transition-colors whitespace-nowrap inline-flex items-center gap-1.5"
        >
          ${iconClock(14)}
          <span>History</span>
          <span id="va-history-count" class="px-1.5 py-0.5 rounded bg-surface text-[10px] font-mono text-slate-300">${Object.keys(vaState.history).length}</span>
        </button>

        <div class="hidden xl:flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-[11px] font-medium text-emerald-400 whitespace-nowrap">
          <span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
          <span>Saved locally · IndexedDB</span>
        </div>

        <button
          id="va-btn-export-top"
          type="button"
          class="h-8 px-3.5 rounded-md bg-amber-court hover:bg-amber-400 text-xs font-semibold text-slate-950 transition-colors whitespace-nowrap inline-flex items-center gap-1.5"
        >
          ${iconDownload(14)}
          <span>Export</span>
        </button>
      </div>
    </div>

    <!-- Empty State -->
    <div id="va-empty-view" class="min-h-[420px] bg-card border border-border-subtle rounded-xl flex items-center justify-center p-6">
      <div class="w-full max-w-md text-center space-y-4">
        <div class="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-elevated border border-border-subtle text-slate-400">
          ${iconVideo(22)}
        </div>
        <div class="space-y-1.5">
          <h2 class="text-base font-semibold text-slate-100">No video loaded</h2>
          <p class="text-xs text-slate-400">
            Paste a YouTube link above or choose a local video file to start tagging clips.
          </p>
        </div>
        <div class="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          <button id="va-btn-focus-yt" type="button" class="h-9 px-4 rounded-md bg-amber-court hover:bg-amber-400 text-xs font-semibold text-slate-950 transition-colors inline-flex items-center gap-1.5">
            ${iconLink(14)}
            <span>Paste YouTube Link</span>
          </button>
          <button id="va-btn-empty-local" type="button" class="h-9 px-4 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-xs font-medium text-slate-200 transition-colors inline-flex items-center gap-1.5">
            ${iconUpload(14)}
            <span>Open Local File</span>
          </button>
          <button id="va-btn-empty-history" type="button" class="h-9 px-4 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-xs font-medium text-slate-200 transition-colors inline-flex items-center gap-1.5">
            ${iconClock(14)}
            <span>Video History</span>
          </button>
        </div>
      </div>
    </div>

    <!-- Dedicated Video Analysis History View -->
    <div id="va-history-view" class="hidden bg-card border border-border-subtle rounded-xl p-4 sm:p-5 space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
        <div>
          <h2 class="text-sm font-semibold text-slate-100">Analyzed Video History</h2>
          <p class="text-xs text-slate-400">Saved locally in IndexedDB. Reopen any session to review or export clips.</p>
        </div>
        <button
          id="va-btn-history-back"
          type="button"
          class="h-8 px-3 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-xs font-medium text-slate-200 transition-colors"
        >
          Back
        </button>
      </div>
      <div id="va-history-list" class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3"></div>
    </div>

    <!-- Active 2-Column Studio Workspace -->
    <div id="va-workspace" class="hidden flex flex-col lg:flex-row gap-3 items-start">
      <!-- Left Column: Video Stage + Transport + Quick-Cut + Timeline -->
      <section class="flex-1 min-w-0 w-full space-y-3">
        <!-- 16:9 Video Monitor Stage -->
        <div class="relative w-full aspect-video rounded-xl overflow-hidden bg-slate-950 border border-border-subtle select-none">
          <div id="va-yt-wrapper" class="hidden absolute inset-0 w-full h-full">
            <div id="va-yt-player" class="w-full h-full"></div>
            <div id="va-yt-error-overlay" class="hidden absolute inset-0 z-10 bg-slate-950/95 flex items-center justify-center p-4">
              <div class="w-full max-w-md rounded-xl bg-card border border-border-subtle p-4 space-y-3 text-center">
                <div class="flex items-start justify-between gap-2 text-left">
                  <div>
                    <h4 id="va-yt-err-title" class="text-sm font-semibold text-slate-100">Embedding Disabled by Video Owner</h4>
                    <p id="va-yt-err-desc" class="text-xs text-slate-400 mt-1">YouTube blocked playback on external sites for this video. Download it locally with yt-dlp and open it via Local File to edit and export clips in-app.</p>
                  </div>
                  <button id="va-yt-err-dismiss" type="button" title="Dismiss" class="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-elevated">${iconX()}</button>
                </div>
                <div class="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button id="va-yt-err-local" type="button" class="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-amber-court hover:bg-amber-400 text-slate-950 text-xs font-semibold transition-colors">
                    ${iconUpload()}
                    <span>Open Local File</span>
                  </button>
                  <button id="va-yt-err-copy" type="button" class="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-slate-100 text-xs font-medium transition-colors">
                    ${iconCopy()}
                    <span>Copy yt-dlp Command</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
          <video id="va-local-video" class="hidden absolute inset-0 w-full h-full object-contain bg-black" playsinline></video>

          <!-- Basketball Telestrator SVG Overlay -->
          <svg
            id="va-telestrator-svg"
            viewBox="0 0 ${TELESTRATOR_VIEWBOX_W} ${TELESTRATOR_VIEWBOX_H}"
            preserveAspectRatio="none"
            class="absolute inset-0 w-full h-full z-[15] pointer-events-none touch-none"
          ></svg>

          <!-- FIBA Court 4-Point Calibration SVG Overlay -->
          <svg
            id="va-court-svg"
            viewBox="0 0 ${TELESTRATOR_VIEWBOX_W} ${TELESTRATOR_VIEWBOX_H}"
            preserveAspectRatio="none"
            class="hidden absolute inset-0 w-full h-full z-[16] pointer-events-none touch-none"
          ></svg>

          <!-- Live 2D Strategy Board Minimap Preview -->
          <div
            id="va-court-minimap"
            class="hidden absolute top-3 right-3 z-[12] w-36 sm:w-44 aspect-[15/14] rounded-lg bg-slate-950/90 border border-cyan-500/40 p-1 shadow-lg pointer-events-none"
          ></div>

          <!-- Fallback stage when workspace is open without a loaded video file -->
          <div id="va-no-source-stage" class="absolute inset-0 bg-slate-950 flex flex-col items-center justify-center text-center p-6 gap-3">
            <div class="inline-flex items-center justify-center w-11 h-11 rounded-xl bg-elevated border border-border-subtle text-slate-400">
              ${iconVideo(20)}
            </div>
            <div class="space-y-1 max-w-sm">
              <p id="va-no-source-title" class="text-xs font-medium text-slate-200">No video stream loaded</p>
              <p id="va-no-source-desc" class="text-[11px] text-slate-400">Paste a YouTube link or open a local video file to play and export clips.</p>
            </div>
            <button
              id="va-btn-reopen-local"
              type="button"
              class="h-8 px-3.5 rounded-md bg-amber-court hover:bg-amber-400 text-xs font-semibold text-slate-950 transition-colors inline-flex items-center gap-1.5"
            >
              ${iconUpload(13)}
              <span id="va-btn-reopen-label">Open Local File</span>
            </button>
          </div>

          <!-- Active Clip Overlay -->
          <div
            id="va-active-chip"
            class="hidden absolute bottom-3 left-3 z-10 flex items-center gap-2 px-2.5 py-1 rounded-md bg-slate-950/90 border border-amber-court/60 text-xs"
          >
            <span class="w-1.5 h-1.5 rounded-full bg-amber-court animate-pulse"></span>
            <span id="va-active-chip-text" class="font-mono font-medium text-slate-100"></span>
          </div>

          <!-- Freeze Frame Countdown Overlay -->
          <div
            id="va-freeze-chip"
            class="hidden absolute bottom-3 right-3 z-10 flex items-center gap-2 px-2.5 py-1 rounded-md bg-slate-950/90 border border-cyan-400/70 text-xs"
          >
            <span class="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse"></span>
            <span id="va-freeze-chip-text" class="font-mono font-semibold text-cyan-300">FREEZE</span>
          </div>
        </div>

        <!-- Annotate Toolbar (below video so court stays unobstructed) -->
        <div
          id="va-annotate-bar"
          class="hidden bg-card border border-border-subtle rounded-xl px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-1.5"
        >
          <div class="flex flex-wrap items-center gap-1">
            <div class="flex items-center gap-0.5 pr-1.5 border-r border-border-subtle">
              ${TELESTRATOR_TOOLS.map(tool => `
                <button
                  type="button"
                  data-va-tool="${tool.id}"
                  title="${tool.label}"
                  aria-label="${tool.label}"
                  class="va-ann-tool-btn w-7 h-7 rounded inline-flex items-center justify-center transition-colors ${
                    tool.id === 'circle'
                      ? 'bg-amber-court text-slate-950'
                      : 'text-slate-300 hover:bg-elevated hover:text-slate-100'
                  }"
                >
                  ${getToolIconSvg(tool.id, 14)}
                </button>
              `).join('')}
            </div>
            <div class="flex items-center gap-1.5 px-1.5 border-r border-border-subtle">
              ${TELESTRATOR_COLORS.map((c, idx) => `
                <button
                  type="button"
                  data-va-color="${c.id}"
                  title="${c.label}"
                  aria-label="${c.label}"
                  class="va-ann-color-btn w-4 h-4 rounded-full border transition-transform ${
                    idx === 0 ? 'border-white scale-110 ring-1 ring-white/60' : 'border-slate-600 hover:scale-110'
                  }"
                  style="background-color: ${c.id}"
                ></button>
              `).join('')}
            </div>
            <input
              id="va-ann-jersey"
              type="text"
              maxlength="3"
              placeholder="#No"
              title="Optional player jersey for Circle"
              class="h-7 w-11 px-1 rounded bg-surface border border-border-subtle text-[11px] font-mono text-center text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-brand"
            />
            <input
              id="va-ann-name"
              type="text"
              maxlength="24"
              list="va-ann-roster-list"
              placeholder="Player name..."
              title="Optional player name HUD for Circle (select from linked match roster or type freely)"
              class="h-7 w-28 px-2 rounded bg-surface border border-border-subtle text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-brand"
            />
            <datalist id="va-ann-roster-list"></datalist>
            <div id="va-ann-role-group" class="inline-flex items-center h-7 rounded bg-surface border border-border-subtle p-0.5 gap-0.5" title="Board token role (Offense / Defense)">
              <button
                type="button"
                data-va-role="offense"
                title="Offense token (blue circle on Board)"
                class="va-ann-role-btn h-6 px-1.5 rounded text-[10px] font-semibold bg-blue-600 text-white transition-colors"
              >Off</button>
              <button
                type="button"
                data-va-role="defense"
                title="Defense token (red silhouette on Board)"
                class="va-ann-role-btn h-6 px-1.5 rounded text-[10px] font-semibold text-slate-400 hover:text-slate-200 transition-colors"
              >Def</button>
            </div>
            <select
              id="va-ann-match"
              aria-label="Link match roster"
              title="Optional: link a cached match to autocomplete player names & numbers (0 Supabase egress)"
              class="h-7 max-w-[140px] px-1.5 rounded bg-surface border border-border-subtle text-[11px] text-slate-200 focus:outline-none focus:border-brand"
            >
              <option value="">No match linked</option>
            </select>
            <input
              id="va-ann-text"
              type="text"
              maxlength="120"
              placeholder="Label text..."
              title="Text overlay content (click video to place, or edit selected)"
              class="hidden h-7 w-36 px-2 rounded bg-surface border border-border-subtle text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-brand"
            />
          </div>

          <div class="flex flex-wrap items-center gap-1">
            <div class="inline-flex items-center h-7 rounded bg-surface border border-border-subtle px-1.5 gap-0.5" title="Custom Freeze &amp; Sign duration (1s–60s)">
              <input
                id="va-ann-dur"
                type="number"
                min="1"
                max="60"
                step="0.5"
                value="4"
                aria-label="Freeze and sign duration in seconds"
                class="w-9 bg-transparent text-[11px] font-mono text-center text-slate-100 rounded focus:outline-none focus-visible:ring-1 focus-visible:ring-brand-light"
              />
              <span class="text-[10px] font-mono text-slate-400 select-none">s</span>
            </div>
            <button
              id="va-btn-ann-freeze"
              type="button"
              title="Pause &amp; add Freeze Frame for selected duration"
              aria-label="Freeze Frame"
              class="w-7 h-7 rounded bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 inline-flex items-center justify-center transition-colors"
            >
              ${getToolIconSvg('freeze', 13)}
            </button>
            <button
              id="va-btn-ann-track"
              type="button"
              title="Auto-track selected Player Circle (Local Video only)"
              class="h-7 px-2 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-[11px] font-medium text-sky-300 inline-flex items-center gap-1 transition-colors"
            >
              <span>Auto-Track</span>
            </button>
            <button
              id="va-btn-ann-track-all"
              type="button"
              title="Track all visible Player Circles together in 1 AI pass (Local Video only)"
              class="hidden h-7 px-2 rounded bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-[11px] font-medium text-cyan-300 inline-flex items-center gap-1 transition-colors"
            >
              <span>Track All</span>
            </button>
            <button
              id="va-btn-ann-undo"
              type="button"
              title="Undo last annotation"
              aria-label="Undo"
              class="w-7 h-7 rounded bg-elevated hover:bg-slate-800 border border-border-subtle text-slate-200 inline-flex items-center justify-center transition-colors"
            >
              ${iconReset(13)}
            </button>
            <button
              id="va-btn-ann-delete"
              type="button"
              title="Delete selected annotation"
              aria-label="Delete selected"
              class="hidden h-7 px-2 rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-[11px] text-rose-300 inline-flex items-center gap-1 transition-colors"
            >
              ${iconTrash(12)}
              <span>Del</span>
            </button>
            <button
              id="va-btn-ann-clear"
              type="button"
              title="Clear all annotations on this video"
              aria-label="Clear all annotations"
              class="w-7 h-7 rounded bg-elevated hover:bg-rose-500/20 border border-border-subtle text-slate-300 hover:text-rose-300 inline-flex items-center justify-center transition-colors"
            >
              ${iconTrash(13)}
            </button>
            <button
              id="va-btn-ann-done"
              type="button"
              title="Exit Annotate mode (A)"
              class="h-7 px-2.5 rounded bg-amber-court/15 hover:bg-amber-court/25 border border-amber-court/40 text-[11px] font-medium text-amber-court transition-colors"
            >
              Done
            </button>
          </div>
        </div>

        <!-- Court Calibration Toolbar (below video, shown only in Court mode) -->
        <div
          id="va-court-bar"
          class="hidden bg-card border border-cyan-500/35 rounded-xl px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-1.5"
        >
          <div class="flex flex-wrap items-center gap-1.5">
            <div class="flex items-center gap-0.5 pr-1.5 border-r border-border-subtle">
              <button
                type="button"
                data-court-preset="paint"
                title="Calibrate using the 4 corners of the FIBA paint / key"
                class="va-court-preset-btn h-7 px-2.5 rounded text-[11px] font-semibold bg-cyan-500 text-slate-950 transition-colors"
              >Paint</button>
              <button
                type="button"
                data-court-preset="half"
                title="Calibrate using the 4 corners of the FIBA half-court"
                class="va-court-preset-btn h-7 px-2.5 rounded text-[11px] font-medium text-slate-300 hover:bg-elevated hover:text-slate-100 transition-colors"
              >Half-Court</button>
            </div>
            <button
              id="va-btn-court-pick"
              type="button"
              title="Click 4 court corners directly on the video frame"
              class="h-7 px-2 rounded bg-elevated hover:bg-slate-800 border border-border-subtle text-[11px] font-medium text-slate-200 transition-colors"
            >Pick 4 Pts</button>
            <button
              id="va-btn-court-pin"
              type="button"
              title="Pin a calibration keyframe at current video time for horizontal camera pans"
              class="h-7 px-2 rounded bg-elevated hover:bg-slate-800 border border-border-subtle text-[11px] font-medium text-slate-200 transition-colors"
            >Pin Pan Key</button>
            <button
              id="va-btn-court-del-key"
              type="button"
              title="Remove nearest pan keyframe"
              class="hidden h-7 px-2 rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-[11px] text-rose-300 transition-colors"
            >Del Key</button>
            <span id="va-court-hint" class="text-[11px] text-cyan-300/90 px-1">Select a preset to calibrate</span>
          </div>

          <div class="flex flex-wrap items-center gap-1.5">
            <span id="va-court-kf-info" class="text-[10px] font-mono text-slate-400 px-1">Not calibrated</span>
            <button
              id="va-btn-court-minimap"
              type="button"
              aria-pressed="false"
              title="Toggle live 2D FIBA minimap preview"
              class="h-7 px-2 rounded bg-elevated hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed border border-border-subtle text-[11px] font-medium text-slate-200 transition-colors"
            >Minimap</button>
            <button
              id="va-btn-court-reset"
              type="button"
              title="Clear court calibration on this video"
              aria-label="Reset court calibration"
              class="w-7 h-7 rounded bg-elevated hover:bg-rose-500/20 border border-border-subtle text-slate-300 hover:text-rose-300 inline-flex items-center justify-center transition-colors"
            >
              ${iconReset(13)}
            </button>
            <button
              id="va-btn-court-done"
              type="button"
              class="h-7 px-2.5 rounded bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-[11px] font-medium text-cyan-300 transition-colors"
            >Done</button>
          </div>
        </div>

        <!-- Transport & Quick-Cut Bar -->
        <div class="bg-card border border-border-subtle rounded-xl p-2.5 space-y-2.5">
          <!-- Row 1: Playback Transport -->
          <div class="flex items-center flex-wrap gap-1.5 pb-2 border-b border-border-subtle/70">
            <button
              id="va-btn-play"
              type="button"
              title="Play / Pause (Space)"
              class="h-8 w-8 rounded-md bg-amber-court hover:bg-amber-400 text-slate-950 flex items-center justify-center transition-colors"
            >
              <span id="va-icon-play" class="inline-flex">${iconPlay(14)}</span>
              <span id="va-icon-pause" class="hidden inline-flex">${iconPause(14)}</span>
            </button>
            <button id="va-btn-back5" type="button" title="Back 5s (Left Arrow)" class="h-8 px-2 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-xs font-mono text-slate-200 transition-colors">-5s</button>
            <button id="va-btn-back1" type="button" title="Back 1s (Shift+Left)" class="h-8 px-2 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-xs font-mono text-slate-300 transition-colors">-1s</button>
            <button id="va-btn-fwd1" type="button" title="Forward 1s (Shift+Right)" class="h-8 px-2 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-xs font-mono text-slate-300 transition-colors">+1s</button>
            <button id="va-btn-fwd5" type="button" title="Forward 5s (Right Arrow)" class="h-8 px-2 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-xs font-mono text-slate-200 transition-colors">+5s</button>

            <select id="va-speed" aria-label="Playback speed" class="h-8 px-2 rounded-md bg-elevated border border-border-subtle text-xs font-mono text-slate-200 focus:outline-none focus:border-brand">
              <option value="0.5">0.5x</option>
              <option value="1" selected>1x</option>
              <option value="1.5">1.5x</option>
              <option value="2">2x</option>
            </select>

            <button
              id="va-btn-mute"
              type="button"
              title="Mute / Unmute (M)"
              aria-pressed="false"
              class="h-8 px-2.5 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-xs font-medium text-slate-200 transition-colors inline-flex items-center gap-1.5"
            >
              <span id="va-icon-vol" class="inline-flex">${iconVolume(14)}</span>
              <span id="va-icon-muted" class="hidden inline-flex">${iconVolumeOff(14)}</span>
            </button>

            <button
              id="va-btn-annotate"
              type="button"
              title="Toggle Telestrator Annotate Mode (A)"
              aria-pressed="false"
              class="h-8 px-2.5 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-xs font-medium text-slate-200 transition-colors inline-flex items-center gap-1.5"
            >
              ${iconEdit(13)}
              <span class="hidden sm:inline">Annotate</span>
            </button>

            <button
              id="va-btn-court"
              type="button"
              title="Calibrate 4-point FIBA court overlay & live 2D minimap"
              aria-pressed="false"
              class="h-8 px-2.5 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-xs font-medium text-slate-200 transition-colors inline-flex items-center gap-1.5 relative"
            >
              ${iconCourt(13)}
              <span class="hidden sm:inline">Court</span>
              <span id="va-court-dot" class="hidden w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
            </button>

            <div class="ml-auto flex items-center gap-1 font-mono text-xs tabular-nums px-2.5 h-8 rounded-md bg-surface border border-border-subtle">
              <span id="va-time-cur" class="text-slate-100 font-semibold">00:00</span>
              <span class="text-slate-600">/</span>
              <span id="va-time-tot" class="text-slate-400">08:00</span>
            </div>
          </div>

          <!-- Row 2: Cut Range & Tagging -->
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center flex-wrap gap-1.5">
              <button id="va-btn-in" type="button" class="h-8 px-2.5 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-xs font-medium text-slate-200 transition-colors flex items-center gap-1">
                <span>Set IN</span>
                <kbd class="text-[10px] font-mono px-1 rounded bg-surface text-slate-400">I</kbd>
              </button>
              <button id="va-btn-out" type="button" class="h-8 px-2.5 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-xs font-medium text-slate-200 transition-colors flex items-center gap-1">
                <span>Set OUT</span>
                <kbd class="text-[10px] font-mono px-1 rounded bg-surface text-slate-400">O</kbd>
              </button>
              <div id="va-range-display" class="h-8 px-1.5 rounded-md bg-surface border border-border-subtle focus-within:border-brand flex items-center gap-1 font-mono text-[11px] tabular-nums transition-colors">
                <input id="va-in-input" type="text" placeholder="--:--" title="Custom IN time (MM:SS or seconds)" class="w-12 bg-transparent text-center text-slate-100 placeholder:text-slate-500 focus:outline-none focus:bg-elevated focus-visible:ring-1 focus-visible:ring-brand-light rounded px-0.5" />
                <span class="text-slate-500">→</span>
                <input id="va-out-input" type="text" placeholder="--:--" title="Custom OUT time (MM:SS or seconds)" class="w-12 bg-transparent text-center text-slate-100 placeholder:text-slate-500 focus:outline-none focus:bg-elevated focus-visible:ring-1 focus-visible:ring-brand-light rounded px-0.5" />
                <span id="va-range-dur" class="px-1.5 py-0.5 rounded bg-elevated text-amber-court text-[10px] font-semibold">0s</span>
              </div>
              <button id="va-btn-clear-range" type="button" title="Clear IN/OUT" class="hidden h-8 px-2 rounded-md bg-surface hover:bg-elevated border border-border-subtle text-[11px] text-slate-400 hover:text-slate-100 transition-colors items-center gap-1">
                ${iconX(12)}
                <span>Clear</span>
              </button>
            </div>

            <div class="flex items-center flex-wrap gap-1.5 flex-1 sm:flex-initial justify-end">
              <input
                id="va-input-jersey"
                type="number"
                min="0"
                max="99"
                placeholder="#No"
                title="Jersey Number"
                class="h-8 w-14 px-2 rounded-md bg-surface border border-border-subtle text-xs font-mono text-center text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-brand"
              />
              <select id="va-input-tag" aria-label="Action tag" class="h-8 px-2 rounded-md bg-surface border border-border-subtle text-xs text-slate-200 focus:outline-none focus:border-brand">
                ${tagOptionsHtml}
              </select>
              <input
                id="va-input-note"
                type="text"
                placeholder="Short note…"
                class="h-8 flex-1 min-w-[120px] sm:w-36 sm:flex-initial px-2.5 rounded-md bg-surface border border-border-subtle text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-brand"
              />
              <button id="va-btn-save-cut" type="button" class="h-8 px-3 rounded-md bg-amber-court hover:bg-amber-400 text-xs font-semibold text-slate-950 transition-colors flex items-center gap-1 whitespace-nowrap">
                <span>Save Cut</span>
                <kbd class="text-[10px] font-mono px-1 rounded bg-slate-950/20 text-slate-950">S</kbd>
              </button>
            </div>
          </div>
        </div>

        <!-- Visual Timeline -->
        <div class="bg-card border border-border-subtle rounded-xl p-3 space-y-2">
          <div class="flex items-center justify-between gap-2 text-[11px] text-slate-400">
            <span class="font-medium text-slate-300">Cut Timeline</span>
            <div class="flex items-center gap-2 sm:gap-3 font-mono">
              <div class="flex items-center rounded bg-surface border border-border-subtle overflow-hidden">
                <button id="va-zoom-out" type="button" title="Zoom Out" disabled class="h-5 w-6 flex items-center justify-center text-slate-300 hover:bg-elevated disabled:opacity-35 disabled:pointer-events-none transition-colors">-</button>
                <span id="va-zoom-level" class="px-1.5 text-[10px] text-slate-300 tabular-nums border-x border-border-subtle">1x</span>
                <button id="va-zoom-in" type="button" title="Zoom In" class="h-5 w-6 flex items-center justify-center text-slate-300 hover:bg-elevated disabled:opacity-35 disabled:pointer-events-none transition-colors">+</button>
              </div>
              <span class="hidden sm:inline">Click track to seek</span>
              <span id="va-timeline-count" class="text-slate-500">0 markers</span>
            </div>
          </div>
          <div id="va-timeline-scroll" class="overflow-x-auto rounded-md border border-border-subtle bg-surface">
            <div id="va-timeline-track" class="relative h-12 cursor-pointer overflow-hidden select-none" style="width: 100%;">
              <div id="va-timeline-ticks" class="absolute inset-0 pointer-events-none"></div>
              <div id="va-timeline-markers" class="absolute inset-x-0 top-1.5 h-5"></div>
              <div id="va-timeline-selection" class="absolute top-0 bottom-0 bg-amber-court/20 border-x-2 border-amber-court pointer-events-none" style="left: 0%; width: 0%;"></div>
              <div id="va-timeline-playhead" class="absolute top-0 bottom-0 w-0.5 bg-amber-court pointer-events-none z-10" style="left: 0%;">
                <div class="w-2.5 h-2.5 -ml-[4px] -mt-0.5 bg-amber-court rounded-sm"></div>
              </div>
            </div>
          </div>
          <div class="flex items-center flex-wrap gap-x-4 gap-y-1 text-[10px] text-slate-500">
            <span><kbd class="font-mono text-slate-400">Space</kbd> Play/Pause</span>
            <span><kbd class="font-mono text-slate-400">←/→</kbd> ±5s</span>
            <span><kbd class="font-mono text-slate-400">I</kbd> Set IN</span>
            <span><kbd class="font-mono text-slate-400">O</kbd> Set OUT</span>
            <span><kbd class="font-mono text-slate-400">S</kbd> Save Cut</span>
          </div>
        </div>
      </section>

      <!-- Right Sidebar: Cut List -->
      <aside class="w-full lg:w-[300px] xl:w-[360px] shrink-0 bg-card border border-border-subtle rounded-xl flex flex-col lg:max-h-[calc(100vh-140px)]">
        <div class="p-3 border-b border-border-subtle space-y-2.5 shrink-0">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <h2 class="text-sm font-semibold text-slate-100">Cut List</h2>
              <span id="va-cut-badge" class="font-mono inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-full bg-elevated border border-border-subtle text-[11px] font-semibold text-slate-200">0</span>
            </div>
            <div class="flex items-center gap-2.5">
              <button id="va-btn-loop" type="button" title="Loop active clip" class="h-6 px-2 rounded-md bg-surface border border-border-subtle text-[11px] text-slate-400 hover:text-slate-100 transition-colors" aria-pressed="false">Loop</button>
              <button id="va-btn-autoplay" type="button" class="flex items-center gap-1.5 text-[11px] text-slate-300 hover:text-slate-100 transition-colors" aria-pressed="false">
                <span>Auto-Play</span>
                <span id="va-autoplay-track" class="relative inline-flex h-4 w-7 items-center rounded-full bg-slate-700 transition-colors">
                  <span id="va-autoplay-thumb" class="inline-block h-3 w-3 transform rounded-full bg-white translate-x-0.5 transition-transform"></span>
                </span>
              </button>
            </div>
          </div>

          <div class="flex items-center gap-2">
            <select id="va-filter-tag" aria-label="Filter by tag" class="flex-1 h-8 px-2 rounded-md bg-surface border border-border-subtle text-xs text-slate-200 focus:outline-none focus:border-brand">
              <option value="ALL">All Tags</option>
              ${tagOptionsHtml}
            </select>
            <input id="va-filter-jersey" type="text" placeholder="#Jersey" class="w-20 h-8 px-2 rounded-md bg-surface border border-border-subtle text-xs font-mono text-center text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-brand" />
          </div>

          <div class="flex items-center justify-between pt-0.5">
            <label class="inline-flex items-center gap-2 text-[11px] text-slate-400 cursor-pointer select-none">
              <input id="va-select-all" type="checkbox" class="w-3.5 h-3.5 rounded border-border-subtle bg-surface accent-amber-500 cursor-pointer" />
              <span>Select All</span>
            </label>
            <span id="va-filter-info" class="font-mono text-[10px] text-slate-500">0 of 0 cuts</span>
          </div>
        </div>

        <div id="va-cut-list" class="flex-1 overflow-y-auto p-2.5 space-y-2 min-h-[240px]"></div>

        <div class="p-3 border-t border-border-subtle bg-card rounded-b-xl space-y-2.5 shrink-0">
          <div class="flex items-center justify-between text-xs">
            <span id="va-footer-summary" class="font-mono text-slate-300">0 selected · Total 00:00</span>
            <span class="text-[10px] font-mono text-emerald-400">Local</span>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <button id="va-btn-save-json" type="button" class="h-9 px-3 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-xs font-medium text-slate-200 transition-colors">Save JSON</button>
            <button id="va-btn-export-footer" type="button" class="h-9 px-3 rounded-md bg-amber-court hover:bg-amber-400 text-xs font-semibold text-slate-950 transition-colors">Export MP4</button>
          </div>
        </div>
      </aside>
    </div>

    <!-- Edit Cut Modal -->
    <div id="va-edit-modal" class="hidden fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
      <div class="w-full max-w-md rounded-xl bg-card border border-border-subtle shadow-2xl overflow-hidden">
        <div class="px-4 py-3 border-b border-border-subtle flex items-center justify-between">
          <h3 class="text-sm font-semibold text-slate-100">Edit Video Cut</h3>
          <button id="va-btn-close-edit" type="button" class="text-slate-400 hover:text-slate-100 p-1">${iconX(16)}</button>
        </div>
        <form id="va-edit-form" class="p-4 space-y-3">
          <input type="hidden" id="va-edit-id" />
          <div class="grid grid-cols-3 gap-2.5">
            <div>
              <label class="block text-[11px] text-slate-400 mb-1">Jersey</label>
              <input id="va-edit-jersey" type="number" min="0" max="99" placeholder="-" class="w-full h-9 px-2.5 rounded-md bg-surface border border-border-subtle text-xs font-mono text-center text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-brand" />
            </div>
            <div class="col-span-2">
              <label class="block text-[11px] text-slate-400 mb-1">Action Tag</label>
              <select id="va-edit-tag" class="w-full h-9 px-2.5 rounded-md bg-surface border border-border-subtle text-xs text-slate-100 focus:outline-none focus:border-brand">
                ${tagOptionsHtml}
              </select>
            </div>
          </div>
          <div>
            <label class="block text-[11px] text-slate-400 mb-1">Title / Note</label>
            <input id="va-edit-note" type="text" class="w-full h-9 px-2.5 rounded-md bg-surface border border-border-subtle text-xs text-slate-100 focus:outline-none focus:border-brand" />
          </div>
          <div class="flex items-center justify-end gap-2 pt-2">
            <button id="va-btn-cancel-edit" type="button" class="h-8 px-3 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-xs font-medium text-slate-300">Cancel</button>
            <button type="submit" class="h-8 px-4 rounded-md bg-amber-court hover:bg-amber-400 text-xs font-semibold text-slate-950">Save Changes</button>
          </div>
        </form>
      </div>
    </div>

    <!-- Export MP4 Modal -->
    <div id="va-export-modal" class="hidden fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
      <div class="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl bg-card border border-border-subtle shadow-2xl overflow-hidden">
        <div class="px-5 py-3.5 border-b border-border-subtle flex items-center justify-between shrink-0">
          <div>
            <h3 class="text-sm font-semibold text-slate-100">Export MP4</h3>
            <p id="va-export-summary" class="font-mono text-[11px] text-slate-400 mt-0.5">0 selected · Total 00:00</p>
          </div>
          <button id="va-btn-close-export" type="button" class="text-slate-400 hover:text-slate-100 p-1.5 rounded-md hover:bg-elevated">${iconX(16)}</button>
        </div>

        <div class="p-5 overflow-y-auto space-y-4">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div class="space-y-1.5">
              <label class="text-[11px] font-medium text-slate-400">Resolution &amp; Frame Rate</label>
              <div class="grid grid-cols-2 bg-surface border border-border-subtle rounded-md p-0.5 gap-0.5">
                <button id="va-res-720" type="button" class="h-8 rounded text-xs font-mono font-medium text-slate-400 hover:text-slate-100 transition-colors">720p · 60 FPS</button>
                <button id="va-res-1080" type="button" class="h-8 rounded text-xs font-mono font-semibold bg-amber-court text-slate-950 transition-colors">1080p · 60 FPS</button>
              </div>
            </div>
            <div class="space-y-1.5">
              <label class="text-[11px] font-medium text-slate-400">Export Mode</label>
              <div class="grid grid-cols-2 bg-surface border border-border-subtle rounded-md p-0.5 gap-0.5">
                <button id="va-mode-merge" type="button" class="h-8 rounded text-xs font-medium bg-elevated text-slate-100 transition-colors">Merge 1 MP4</button>
                <button id="va-mode-split" type="button" class="h-8 rounded text-xs font-medium text-slate-400 hover:text-slate-100 transition-colors">Separate Clips</button>
              </div>
            </div>
          </div>

          <div class="border-b border-border-subtle flex items-center gap-1 overflow-x-auto">
            <button data-va-tab="script" type="button" class="va-export-tab px-3 py-2 text-xs font-medium border-b-2 border-amber-court text-slate-100 whitespace-nowrap flex items-center gap-1.5">
              <span>Windows Script (yt-dlp + ffmpeg)</span>
              <span class="px-1.5 py-0.5 rounded bg-amber-court/15 text-amber-court text-[9px] font-semibold">YouTube Recommended</span>
            </button>
            <button data-va-tab="local" type="button" class="va-export-tab px-3 py-2 text-xs font-medium border-b-2 border-transparent text-slate-400 hover:text-slate-200 whitespace-nowrap">Local MP4 (Browser)</button>
            <button data-va-tab="json" type="button" class="va-export-tab px-3 py-2 text-xs font-medium border-b-2 border-transparent text-slate-400 hover:text-slate-200 whitespace-nowrap">Backup Cuts (.json)</button>
          </div>

          <!-- Tab 1: PowerShell Script -->
          <div id="va-panel-script" class="space-y-2.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="text-xs text-slate-300">Run this PowerShell script locally to download &amp; cut MP4 clips at 60 FPS.</span>
              <div class="flex items-center gap-1.5 shrink-0">
                <button id="va-btn-download-ps1" type="button" class="h-7 px-2.5 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-[11px] font-medium text-slate-200 inline-flex items-center gap-1">
                  ${iconDownload(12)}
                  <span>Download .ps1</span>
                </button>
                <button id="va-btn-copy-script" type="button" class="h-7 px-3 rounded-md bg-amber-court hover:bg-amber-400 text-[11px] font-semibold text-slate-950 inline-flex items-center gap-1">
                  ${iconCopy(12)}
                  <span>Copy Command</span>
                </button>
              </div>
            </div>
            <div id="va-script-ann-note" class="hidden px-3 py-2 rounded-lg bg-amber-court/10 border border-amber-court/30 text-[11px] text-amber-200">
              Telestrator drawings and freeze frames are only burned in when exporting via the <strong>Local File</strong> tab.
            </div>
            <pre id="va-script-output" class="p-3 rounded-lg bg-surface border border-border-subtle text-[11px] font-mono text-slate-300 overflow-x-auto max-h-56 leading-relaxed whitespace-pre"></pre>
          </div>

          <!-- Tab 2: Local MP4 (Browser ffmpeg.wasm) -->
          <div id="va-panel-local" class="hidden space-y-3">
            <div class="p-4 rounded-lg bg-surface border border-dashed border-slate-700 text-center space-y-2.5">
              <p class="text-xs text-slate-300">Trim &amp; export selected cuts from a local video file directly in your browser (0 server cost).</p>
              <div class="flex flex-wrap items-center justify-center gap-2">
                <label class="inline-flex items-center justify-center h-8 px-4 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-xs font-medium text-slate-100 cursor-pointer transition-colors">
                  <span>Choose Local MP4</span>
                  <input id="va-local-mp4" type="file" accept="video/mp4,video/*" class="hidden" />
                </label>
                <button
                  id="va-btn-render-mp4"
                  type="button"
                  disabled
                  class="h-8 px-4 rounded-md bg-amber-court hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold text-slate-950 transition-colors inline-flex items-center gap-1.5"
                >
                  ${iconDownload(13)}
                  <span>Render &amp; Download MP4</span>
                </button>
              </div>
              <p id="va-local-mp4-status" class="text-[11px] font-mono text-slate-500">No local file selected</p>
              <div id="va-render-progress-wrap" class="hidden max-w-md mx-auto space-y-1 pt-1">
                <div class="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div id="va-render-progress-bar" class="h-full bg-amber-court transition-all duration-200" style="width: 0%"></div>
                </div>
                <p id="va-render-progress-text" class="text-[11px] font-mono text-slate-400">Preparing…</p>
              </div>
            </div>
          </div>

          <!-- Tab 3: Backup JSON -->
          <div id="va-panel-json" class="hidden space-y-3">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div class="p-3.5 rounded-lg bg-surface border border-border-subtle space-y-2">
                <div class="text-xs font-semibold text-slate-100">Download Cut Backup</div>
                <p class="text-[11px] text-slate-400">Export your cut list, timestamps, and tags as a local .json file.</p>
                <button id="va-btn-download-json" type="button" class="h-8 px-3 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-xs font-medium text-slate-100">Download .json</button>
              </div>
              <div class="p-3.5 rounded-lg bg-surface border border-border-subtle space-y-2">
                <div class="text-xs font-semibold text-slate-100">Import Cut Backup</div>
                <p class="text-[11px] text-slate-400">Restore a previously saved .json cut list for this video.</p>
                <label class="inline-flex items-center justify-center h-8 px-3 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-xs font-medium text-slate-100 cursor-pointer">
                  <span>Choose .json File</span>
                  <input id="va-import-json" type="file" accept="application/json,.json" class="hidden" />
                </label>
              </div>
            </div>
          </div>

          <p class="text-[11px] text-slate-500 border-t border-border-subtle pt-3">
            YouTube streams cannot be trimmed directly in the browser due to CORS/ToS restrictions. All cut metadata is stored locally in IndexedDB (0 bytes Supabase egress).
          </p>
        </div>
      </div>
    </div>
  </div>`;
}
