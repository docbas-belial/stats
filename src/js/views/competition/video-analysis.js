// ============================================================
// VIDEO ANALYSIS VIEW (YouTube IFrame + Local Cut List)
// ============================================================
import { idbGet, idbSet } from '../../core/db.js';
import {
  iconClock,
  iconCopy,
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
} from '../../core/icons.js';
import { escapeHtml, toast } from '../../core/ui.js';
import { exportLocalMp4Clips } from '../../services/video-export.js';
import {
  TELESTRATOR_COLORS,
  TELESTRATOR_TOOLS,
  TELESTRATOR_VIEWBOX_H,
  TELESTRATOR_VIEWBOX_W,
  buildAnnotationBadgeLabel,
  getAnnotationsForCut,
  getCirclePositionAtTime,
  getToolIconSvg,
  hitTestAnnotation,
  renderTelestratorSvgMarkup,
  replaceCircleKeyframesFrom,
  upsertCircleKeyframe,
} from '../../services/video-telestrator.js';
import { trackLocalPlayer } from '../../services/video-tracker.js';
import { trackLocalPlayerWithAI } from '../../services/video-ai-tracker.js';

const IDB_VIDEO_KEY = 'bsm_video_analysis_v1';
const IDB_VIDEO_HANDLES_KEY = 'bsm_video_handles_v1';

const TAG_OPTIONS = [
  'Set Play', 'PnR', 'Hand Off', 'Transition', 'Transition Offense', 'Transition Defense',
  'BLOB', 'SLOB', '2PT', '3PT', 'FT', 'OREB', 'DREB', 'Defense', 'Turnover', 'Foul', 'Highlight',
];

const TIMELINE_ZOOM_LEVELS = [1, 2, 4, 8, 10, 15, 20, 30];

const TAG_BADGE_CLASSES = {
  'Set Play': 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  PnR: 'bg-amber-court/15 text-amber-court border-amber-court/30',
  'Hand Off': 'bg-orange-500/15 text-orange-300 border-orange-500/30',
  Transition: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  'Transition Offense': 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  'Transition Defense': 'bg-cyan-600/15 text-cyan-300 border-cyan-600/30',
  BLOB: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
  SLOB: 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30',
  '2PT': 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
  '3PT': 'bg-brand-light/15 text-brand-light border-brand-light/30',
  FT: 'bg-lime-500/15 text-lime-300 border-lime-500/30',
  OREB: 'bg-amber-400/15 text-amber-300 border-amber-400/30',
  DREB: 'bg-teal-500/15 text-teal-300 border-teal-500/30',
  Defense: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30',
  Turnover: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
  Foul: 'bg-red-500/15 text-red-300 border-red-500/30',
  Rebound: 'bg-amber-400/15 text-amber-300 border-amber-400/30',
  Highlight: 'bg-yellow-400/15 text-yellow-300 border-yellow-400/30',
};

const MARKER_COLORS = {
  'Set Play': '#7dd3fc',
  PnR: '#f59e0b',
  'Hand Off': '#fb923c',
  Transition: '#10b981',
  'Transition Offense': '#34d399',
  'Transition Defense': '#22d3ee',
  BLOB: '#a78bfa',
  SLOB: '#e879f9',
  '2PT': '#22d3ee',
  '3PT': '#38bdf8',
  FT: '#a3e635',
  OREB: '#fbbf24',
  DREB: '#2dd4bf',
  Defense: '#818cf8',
  Turnover: '#fb7185',
  Foul: '#f87171',
  Rebound: '#fbbf24',
  Highlight: '#fde047',
};

/** Parse a 11-char YouTube video ID from standard, short, live, embed, or shorts URLs. */
export function parseYouTubeId(url) {
  if (!url || typeof url !== 'string') return null;
  const clean = url.trim();
  const patterns = [
    /(?:youtube\.com\/watch\?(?:.*&)?v=)([a-zA-Z0-9_-]{11})/,
    /(?:youtu\.be\/)([a-zA-Z0-9_-]{11})/,
    /(?:youtube\.com\/live\/)([a-zA-Z0-9_-]{11})/,
    /(?:youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})/,
    /(?:youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/,
  ];
  for (const p of patterns) {
    const m = clean.match(p);
    if (m && m[1]) return m[1];
  }
  return null;
}

/** Format seconds as MM:SS. */
export function fmtTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

/** Format seconds as MM:SS.d for tenths-of-second display. */
export function fmtTimeFull(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  const d = Math.floor((s - Math.floor(s)) * 10);
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}.${d}`;
}

/** Format seconds as HH:MM:SS for ffmpeg timestamps. */
export function fmtFFmpegTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

/** Build a PowerShell yt-dlp + ffmpeg export script for the selected cuts. */
export function buildExportScript({ youtubeUrl, selectedCuts, exportRes = '1080p', exportMode = 'merge' }) {
  const url = (youtubeUrl || '').trim() || 'https://www.youtube.com/watch?v=VIDEO_ID';
  const resScale = exportRes === '720p' ? '1280:720' : '1920:1080';
  const heightLimit = exportRes === '720p' ? '720' : '1080';
  const lines = [
    `# Your Stats - Export Script (${exportRes} 60 FPS)`,
    '# Requires yt-dlp and ffmpeg on your Windows PATH',
    '',
    `yt-dlp -f "bestvideo[height<=${heightLimit}][ext=mp4]+bestaudio[ext=m4a]/best" --merge-output-format mp4 -o "source_match.mp4" "${url}"`,
    '',
  ];

  if (!selectedCuts || !selectedCuts.length) {
    lines.push('# No cuts selected for export.');
    return lines.join('\n');
  }

  const clipFiles = [];
  selectedCuts.forEach((c, idx) => {
    const safeTag = String(c.tag || 'clip').replace(/[^a-zA-Z0-9_-]/g, '');
    const safeJersey = String(c.jersey || '0').replace(/[^a-zA-Z0-9_-]/g, '');
    const outName = `cut_${String(idx + 1).padStart(2, '0')}_no${safeJersey}_${safeTag}.mp4`;
    clipFiles.push(outName);
    lines.push(
      `ffmpeg -y -ss ${fmtFFmpegTime(c.start)} -to ${fmtFFmpegTime(c.end)} -i "source_match.mp4" -vf "scale=${resScale}:force_original_aspect_ratio=decrease,pad=${resScale}:(ow-iw)/2:(oh-ih)/2" -r 60 -c:v libx264 -pix_fmt yuv420p -preset fast -crf 20 -c:a aac -movflags +faststart "${outName}"`,
    );
  });

  if (exportMode === 'merge' && clipFiles.length > 1) {
    lines.push('');
    lines.push('# Merge all exported clips into a single MP4');
    const concatEntries = clipFiles.map(name => `file '${name}'`).join('`n');
    lines.push(`"${concatEntries}" | Set-Content -Path "concat_list.txt" -Encoding ASCII`);
    lines.push(`ffmpeg -y -f concat -safe 0 -i "concat_list.txt" -c copy -movflags +faststart "yourstats_export_${exportRes}_60fps.mp4"`);
  }

  return lines.join('\n');
}

let _cleanupActiveView = null;

/** Render the Video Analysis studio view inside #content. */
export async function renderVideoAnalysis() {
  if (_cleanupActiveView) {
    _cleanupActiveView();
    _cleanupActiveView = null;
  }

  const content = document.getElementById('content');
  const topbarActions = document.getElementById('topbar-actions');
  if (topbarActions) topbarActions.innerHTML = '';

  // Load persisted local state from IndexedDB (0 bytes on Supabase)
  const stored = (await idbGet(IDB_VIDEO_KEY)) || {};
  const cutsByVideo = stored.cutsByVideo && typeof stored.cutsByVideo === 'object' ? { ...stored.cutsByVideo } : {};
  const annotationsByVideo = stored.annotationsByVideo && typeof stored.annotationsByVideo === 'object' ? { ...stored.annotationsByVideo } : {};
  const history = stored.history && typeof stored.history === 'object' ? { ...stored.history } : {};

  // Migrate any legacy cutsByVideo keys (except old 'demo') into history
  for (const [k, list] of Object.entries(cutsByVideo)) {
    if (k === 'demo' || !Array.isArray(list) || !list.length || history[k]) continue;
    if (k.startsWith('local:')) {
      const parts = k.split(':');
      const size = Number(parts.pop()) || 0;
      const fileName = parts.slice(1).join(':') || 'Local Video';
      history[k] = {
        videoKey: k,
        sourceType: 'local',
        title: fileName,
        youtubeUrl: '',
        youtubeId: '',
        fileName,
        fileSize: size,
        updatedAt: new Date().toISOString(),
      };
    } else {
      history[k] = {
        videoKey: k,
        sourceType: 'youtube',
        title: `YouTube (${k})`,
        youtubeUrl: `https://www.youtube.com/watch?v=${k}`,
        youtubeId: k,
        fileName: '',
        fileSize: 0,
        updatedAt: new Date().toISOString(),
      };
    }
  }

  const vaState = {
    viewMode: 'empty', // 'active' | 'empty' | 'history'
    youtubeUrl: '',
    youtubeId: null,
    localFile: null,
    localObjectUrl: null,
    isExportingMp4: false,
    videoKey: null,
    isPlaying: false,
    isMuted: false,
    currentTime: 0,
    duration: 0,
    playbackRate: 1,
    timelineZoom: 1,
    inPoint: null,
    outPoint: null,
    autoPlayList: false,
    loopClip: false,
    activeClipId: null,
    filterTag: 'ALL',
    filterJersey: '',
    exportRes: stored.exportRes === '720p' ? '720p' : '1080p',
    exportMode: stored.exportMode === 'split' ? 'split' : 'merge',
    annotateMode: false,
    annotateTool: 'circle',
    annotateColor: TELESTRATOR_COLORS[0].id,
    annotateDuration: 4,
    annotateJersey: '',
    selectedAnnId: null,
    isTracking: false,
    cutsByVideo,
    annotationsByVideo,
    history,
  };

  const getCuts = () => (vaState.videoKey ? vaState.cutsByVideo[vaState.videoKey] || [] : []);
  const setCuts = (next) => {
    if (!vaState.videoKey) return;
    vaState.cutsByVideo[vaState.videoKey] = next;
  };
  const getAnnotations = () => (vaState.videoKey ? vaState.annotationsByVideo[vaState.videoKey] || [] : []);
  const setAnnotations = (next) => {
    if (!vaState.videoKey) return;
    vaState.annotationsByVideo[vaState.videoKey] = next;
  };

  function upsertCurrentHistory() {
    const key = vaState.videoKey;
    if (!key || key === 'demo') return;
    const prev = vaState.history[key] || {};
    if (vaState.localFile) {
      vaState.history[key] = {
        videoKey: key,
        sourceType: 'local',
        title: vaState.localFile.name,
        youtubeUrl: '',
        youtubeId: '',
        fileName: vaState.localFile.name,
        fileSize: vaState.localFile.size,
        updatedAt: new Date().toISOString(),
      };
    } else if (vaState.youtubeId) {
      vaState.history[key] = {
        videoKey: key,
        sourceType: 'youtube',
        title: prev.title && !prev.title.startsWith('YouTube (') ? prev.title : (vaState.youtubeUrl || `YouTube (${vaState.youtubeId})`),
        youtubeUrl: vaState.youtubeUrl || prev.youtubeUrl || `https://www.youtube.com/watch?v=${vaState.youtubeId}`,
        youtubeId: vaState.youtubeId,
        fileName: '',
        fileSize: 0,
        updatedAt: new Date().toISOString(),
      };
    } else if (prev.videoKey) {
      vaState.history[key] = { ...prev, updatedAt: new Date().toISOString() };
    }
    const countEl = document.getElementById('va-history-count');
    if (countEl) countEl.textContent = String(Object.keys(vaState.history).length);
  }

  function persistLocal() {
    upsertCurrentHistory();
    idbSet(IDB_VIDEO_KEY, {
      exportRes: vaState.exportRes,
      exportMode: vaState.exportMode,
      cutsByVideo: vaState.cutsByVideo,
      annotationsByVideo: vaState.annotationsByVideo,
      history: vaState.history,
    });
  }

  async function saveLocalFileHandle(key, handle) {
    if (!key || !handle) return;
    try {
      const handles = (await idbGet(IDB_VIDEO_HANDLES_KEY)) || {};
      handles[key] = handle;
      await idbSet(IDB_VIDEO_HANDLES_KEY, handles);
    } catch { /* ignore if browser cannot clone FileSystemFileHandle */ }
  }

  async function getLocalFileHandle(key) {
    if (!key) return null;
    try {
      const handles = (await idbGet(IDB_VIDEO_HANDLES_KEY)) || {};
      return handles[key] || null;
    } catch {
      return null;
    }
  }

  async function deleteLocalFileHandle(key) {
    if (!key) return;
    try {
      const handles = (await idbGet(IDB_VIDEO_HANDLES_KEY)) || {};
      if (handles[key]) {
        delete handles[key];
        await idbSet(IDB_VIDEO_HANDLES_KEY, handles);
      }
    } catch { /* ignore */ }
  }

  const tagOptionsHtml = TAG_OPTIONS.map(t => `<option value="${t}">${t}</option>`).join('');

  content.innerHTML = `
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

          <!-- Floating Annotate Mini-Toolbar -->
          <div
            id="va-annotate-bar"
            class="hidden absolute top-2.5 left-1/2 -translate-x-1/2 z-20 max-w-[96%] flex flex-wrap items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-slate-950/92 border border-border-subtle shadow-lg"
          >
            <div class="flex items-center gap-0.5 pr-1.5 border-r border-border-subtle">
              ${TELESTRATOR_TOOLS.map(tool => `
                <button
                  type="button"
                  data-va-tool="${tool.id}"
                  title="${tool.label}"
                  class="va-ann-tool-btn h-7 px-2 rounded text-[11px] font-medium inline-flex items-center gap-1 transition-colors ${
                    tool.id === 'circle'
                      ? 'bg-amber-court text-slate-950 font-semibold'
                      : 'text-slate-300 hover:bg-elevated hover:text-slate-100'
                  }"
                >
                  ${getToolIconSvg(tool.id, 13)}
                  <span class="hidden sm:inline">${tool.label}</span>
                </button>
              `).join('')}
            </div>
            <div class="flex items-center gap-1 px-1 border-r border-border-subtle">
              ${TELESTRATOR_COLORS.map((c, idx) => `
                <button
                  type="button"
                  data-va-color="${c.id}"
                  title="${c.label}"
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
            <div class="inline-flex items-center h-7 rounded bg-surface border border-border-subtle px-1.5 gap-0.5" title="Custom Freeze &amp; Sign duration (1s–60s)">
              <input
                id="va-ann-dur"
                type="number"
                min="1"
                max="60"
                step="0.5"
                value="4"
                aria-label="Freeze and sign duration in seconds"
                class="w-10 bg-transparent text-[11px] font-mono text-center text-slate-100 focus:outline-none"
              />
              <span class="text-[10px] font-mono text-slate-400 select-none">s</span>
            </div>
            <button
              id="va-btn-ann-freeze"
              type="button"
              title="Pause & add Freeze Frame for selected duration"
              class="h-7 px-2 rounded bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-[11px] font-medium text-cyan-300 inline-flex items-center gap-1 transition-colors"
            >
              ${getToolIconSvg('freeze', 12)}
              <span>Freeze</span>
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
              id="va-btn-ann-undo"
              type="button"
              title="Undo last annotation"
              class="h-7 px-2 rounded bg-elevated hover:bg-slate-800 border border-border-subtle text-[11px] text-slate-200 inline-flex items-center gap-1 transition-colors"
            >
              ${iconReset(12)}
              <span class="hidden md:inline">Undo</span>
            </button>
            <button
              id="va-btn-ann-delete"
              type="button"
              title="Delete selected annotation"
              class="hidden h-7 px-2 rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-[11px] text-rose-300 inline-flex items-center gap-1 transition-colors"
            >
              ${iconTrash(12)}
              <span>Del</span>
            </button>
            <button
              id="va-btn-ann-clear"
              type="button"
              title="Clear all annotations on this video"
              class="h-7 px-2 rounded bg-elevated hover:bg-rose-500/20 border border-border-subtle text-[11px] text-slate-300 hover:text-rose-300 inline-flex items-center gap-1 transition-colors"
            >
              ${iconTrash(12)}
            </button>
            <button
              id="va-btn-ann-done"
              type="button"
              title="Exit Annotate mode (A)"
              class="h-7 px-2 rounded bg-amber-court/15 hover:bg-amber-court/25 border border-amber-court/40 text-[11px] font-medium text-amber-court transition-colors"
            >
              Done
            </button>
          </div>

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
                <input id="va-in-input" type="text" placeholder="--:--" title="Custom IN time (MM:SS or seconds)" class="w-12 bg-transparent text-center text-slate-100 placeholder:text-slate-500 focus:outline-none focus:bg-elevated rounded px-0.5" />
                <span class="text-slate-500">→</span>
                <input id="va-out-input" type="text" placeholder="--:--" title="Custom OUT time (MM:SS or seconds)" class="w-12 bg-transparent text-center text-slate-100 placeholder:text-slate-500 focus:outline-none focus:bg-elevated rounded px-0.5" />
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
      <aside class="w-full lg:w-[360px] shrink-0 bg-card border border-border-subtle rounded-xl flex flex-col lg:max-h-[calc(100vh-140px)]">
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

  const $ = id => document.getElementById(id);

  let ytPlayer = null;
  let rafId = null;
  let lastFrameTs = null;
  let isDraggingTimeline = false;
  let seekLockUntil = 0;

  function setViewMode(mode) {
    vaState.viewMode = mode;
    $('va-empty-view').classList.toggle('hidden', mode !== 'empty');
    $('va-history-view').classList.toggle('hidden', mode !== 'history');
    $('va-workspace').classList.toggle('hidden', mode !== 'active');
    const histBtn = $('va-btn-history');
    if (histBtn) {
      histBtn.className = mode === 'history'
        ? 'h-8 px-3 rounded-md bg-amber-court/15 border border-amber-court/40 text-xs font-medium text-amber-court transition-colors whitespace-nowrap inline-flex items-center gap-1.5'
        : 'h-8 px-3 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-xs font-medium text-slate-200 transition-colors whitespace-nowrap inline-flex items-center gap-1.5';
    }
    if (mode === 'history') renderHistoryList();
  }

  function formatHistoryDate(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '-';
    return d.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function renderHistoryList() {
    const listEl = $('va-history-list');
    const countEl = $('va-history-count');
    const entries = Object.values(vaState.history || {}).sort((a, b) =>
      String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')),
    );
    if (countEl) countEl.textContent = String(entries.length);

    if (!entries.length) {
      listEl.innerHTML = `
        <div class="col-span-full py-12 text-center space-y-2">
          <div class="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-elevated border border-border-subtle text-slate-400">
            ${iconClock(18)}
          </div>
          <p class="text-xs font-medium text-slate-200">No analyzed videos yet</p>
          <p class="text-[11px] text-slate-400">Load a YouTube link or local video file to start building your history.</p>
        </div>`;
      return;
    }

    listEl.innerHTML = entries
      .map((entry) => {
        const cuts = vaState.cutsByVideo[entry.videoKey] || [];
        const totalSec = cuts.reduce((acc, c) => acc + Math.max(0, (c.end || 0) - (c.start || 0)), 0);
        const isYt = entry.sourceType === 'youtube';
        const badgeCls = isYt
          ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
          : 'bg-sky-500/15 text-sky-300 border-sky-500/30';
        const badgeLabel = isYt ? 'YouTube' : 'Local File';
        const sizeText = !isYt && entry.fileSize ? ` · ${(entry.fileSize / (1024 * 1024)).toFixed(1)} MB` : '';
        return `
          <article class="rounded-xl bg-surface/80 border border-border-subtle p-3.5 flex flex-col justify-between gap-3">
            <div class="space-y-1.5 min-w-0">
              <div class="flex items-center justify-between gap-2">
                <span class="inline-flex items-center px-2 py-0.5 rounded border text-[10px] font-medium ${badgeCls}">
                  ${badgeLabel}
                </span>
                <span class="text-[10px] font-mono text-slate-400">${escapeHtml(formatHistoryDate(entry.updatedAt))}</span>
              </div>
              <h3 class="text-xs font-semibold text-slate-100 truncate" title="${escapeHtml(entry.title || entry.videoKey)}">
                ${escapeHtml(entry.title || entry.videoKey)}
              </h3>
              <p class="text-[11px] font-mono text-slate-400">
                ${cuts.length} clip${cuts.length === 1 ? '' : 's'} · ${fmtTime(totalSec)}${sizeText}
              </p>
            </div>
            <div class="flex items-center justify-end gap-2 pt-2 border-t border-border-subtle">
              <button
                type="button"
                data-history-action="delete"
                data-key="${escapeHtml(entry.videoKey)}"
                class="h-7 px-2.5 rounded-md bg-elevated hover:bg-rose-500/20 border border-border-subtle text-[11px] font-medium text-slate-300 hover:text-rose-300 transition-colors inline-flex items-center gap-1"
              >
                ${iconTrash(12)}
                <span>Delete</span>
              </button>
              <button
                type="button"
                data-history-action="open"
                data-key="${escapeHtml(entry.videoKey)}"
                class="h-7 px-3 rounded-md bg-amber-court hover:bg-amber-400 text-[11px] font-semibold text-slate-950 transition-colors inline-flex items-center gap-1"
              >
                ${iconPlay(12)}
                <span>Open</span>
              </button>
            </div>
          </article>`;
      })
      .join('');
  }

  async function pickLocalVideoFile() {
    if (typeof window.showOpenFilePicker === 'function') {
      try {
        const [handle] = await window.showOpenFilePicker({
          types: [{ description: 'Video files', accept: { 'video/*': ['.mp4', '.mov', '.mkv', '.webm', '.m4v'] } }],
          multiple: false,
        });
        if (!handle) return;
        const file = await handle.getFile();
        const key = `local:${file.name}:${file.size}`;
        await saveLocalFileHandle(key, handle);
        loadLocalVideoFile(file);
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
    $('va-toolbar-local-file')?.click();
  }

  async function reopenPendingLocalFile() {
    const key = vaState.videoKey;
    if (key) {
      const handle = await getLocalFileHandle(key);
      if (handle) {
        try {
          let perm = typeof handle.queryPermission === 'function'
            ? await handle.queryPermission({ mode: 'read' })
            : 'granted';
          if (perm !== 'granted' && typeof handle.requestPermission === 'function') {
            perm = await handle.requestPermission({ mode: 'read' });
          }
          if (perm === 'granted') {
            const file = await handle.getFile();
            loadLocalVideoFile(file);
            return;
          }
        } catch { /* fall back to picker below */ }
      }
    }
    await pickLocalVideoFile();
  }

  async function openHistoryEntry(key) {
    const entry = vaState.history[key];
    if (!entry) return;
    if (entry.sourceType === 'youtube' && entry.youtubeId) {
      const url = entry.youtubeUrl || `https://www.youtube.com/watch?v=${entry.youtubeId}`;
      vaState.youtubeUrl = url;
      $('va-yt-input').value = url;
      setViewMode('active');
      loadYouTubeVideo(entry.youtubeId);
      persistLocal();
      toast('Loaded video from history', 'success');
      return;
    }

    // Try auto-restoring via saved FileSystemFileHandle if permission is already granted
    const handle = await getLocalFileHandle(key);
    if (handle && typeof handle.queryPermission === 'function') {
      try {
        const perm = await handle.queryPermission({ mode: 'read' });
        if (perm === 'granted') {
          const file = await handle.getFile();
          loadLocalVideoFile(file);
          return;
        }
      } catch { /* fall back to manual 1-click re-open */ }
    }

    // Local file entry: restore saved cuts and prompt user to re-open in 1 click
    if (vaState.localObjectUrl) {
      URL.revokeObjectURL(vaState.localObjectUrl);
      vaState.localObjectUrl = null;
    }
    if (ytPlayer && typeof ytPlayer.pauseVideo === 'function') {
      try { ytPlayer.pauseVideo(); } catch { /* ignore */ }
    }
    vaState.youtubeId = null;
    vaState.youtubeUrl = '';
    $('va-yt-input').value = '';
    vaState.localFile = null;
    vaState.videoKey = entry.videoKey;
    vaState.activeClipId = null;
    vaState.currentTime = 0;
    vaState.isPlaying = false;
    vaState.inPoint = null;
    vaState.outPoint = null;
    const localVideoEl = $('va-local-video');
    if (localVideoEl) {
      localVideoEl.pause();
      localVideoEl.removeAttribute('src');
      localVideoEl.classList.add('hidden');
    }
    const targetName = entry.fileName || entry.title || 'local video';
    $('va-yt-wrapper').classList.add('hidden');
    $('va-no-source-stage').classList.remove('hidden');
    $('va-no-source-title').textContent = `${targetName} needs permission to reload`;
    $('va-no-source-desc').textContent = handle
      ? 'Browser refreshed or paused access. Click below to re-open the video in 1 click.'
      : 'Select your local video file to resume playback and MP4 export.';
    $('va-btn-reopen-label').textContent = handle ? `Re-open ${targetName}` : `Select ${targetName}`;
    $('va-local-mp4-status').textContent = `Re-select "${targetName}" via Local File to play or export MP4.`;
    $('va-btn-render-mp4').disabled = true;

    setViewMode('active');
    setAnnotateMode(false);
    updateRangeUI();
    updatePlayButtonUI();
    renderTimelineTicks();
    renderTimelineMarkers();
    renderCutList();
    renderTelestratorOverlay();
    toast(`Restored ${(vaState.cutsByVideo[entry.videoKey] || []).length} clips. Click Re-open to load video.`, 'info');
  }

  function updatePlayButtonUI() {
    $('va-icon-play').classList.toggle('hidden', vaState.isPlaying);
    $('va-icon-pause').classList.toggle('hidden', !vaState.isPlaying);
  }

  function updateMuteButtonUI() {
    const btn = $('va-btn-mute');
    if (!btn) return;
    $('va-icon-vol')?.classList.toggle('hidden', vaState.isMuted);
    $('va-icon-muted')?.classList.toggle('hidden', !vaState.isMuted);
    btn.setAttribute('aria-pressed', String(vaState.isMuted));
    btn.className = vaState.isMuted
      ? 'h-8 px-2.5 rounded-md bg-rose-500/15 border border-rose-500/40 text-xs font-medium text-rose-300 transition-colors inline-flex items-center gap-1.5'
      : 'h-8 px-2.5 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-xs font-medium text-slate-200 transition-colors inline-flex items-center gap-1.5';
  }

  function applyMuteState() {
    const videoEl = $('va-local-video');
    if (videoEl) videoEl.muted = vaState.isMuted;
    if (vaState.youtubeId && ytPlayer) {
      try {
        if (vaState.isMuted && typeof ytPlayer.mute === 'function') ytPlayer.mute();
        else if (!vaState.isMuted && typeof ytPlayer.unMute === 'function') ytPlayer.unMute();
      } catch { /* ignore */ }
    }
    updateMuteButtonUI();
  }

  let previewAnnotation = null;

  function renderTelestratorOverlay() {
    const svg = document.getElementById('va-telestrator-svg');
    if (!svg) return;
    const selectedId = vaState.annotateMode ? vaState.selectedAnnId : null;
    svg.innerHTML = renderTelestratorSvgMarkup(getAnnotations(), vaState.currentTime, previewAnnotation, selectedId);
  }

  function updateAnnotateToolbarUI() {
    document.querySelectorAll('.va-ann-tool-btn').forEach((btn) => {
      const active = btn.dataset.vaTool === vaState.annotateTool;
      btn.className = active
        ? 'va-ann-tool-btn h-7 px-2 rounded text-[11px] font-semibold inline-flex items-center gap-1 transition-colors bg-amber-court text-slate-950'
        : 'va-ann-tool-btn h-7 px-2 rounded text-[11px] font-medium inline-flex items-center gap-1 transition-colors text-slate-300 hover:bg-elevated hover:text-slate-100';
    });
    document.querySelectorAll('.va-ann-color-btn').forEach((btn) => {
      const active = btn.dataset.vaColor === vaState.annotateColor;
      btn.className = active
        ? 'va-ann-color-btn w-4 h-4 rounded-full border transition-transform border-white scale-110 ring-1 ring-white/60'
        : 'va-ann-color-btn w-4 h-4 rounded-full border transition-transform border-slate-600 hover:scale-110';
    });
    const jerseyEl = document.getElementById('va-ann-jersey');
    if (jerseyEl) {
      jerseyEl.classList.toggle('hidden', vaState.annotateTool !== 'circle');
    }
    const delBtn = document.getElementById('va-btn-ann-delete');
    if (delBtn) {
      const hasSelected = Boolean(vaState.selectedAnnId && getAnnotations().some(a => a.id === vaState.selectedAnnId));
      delBtn.classList.toggle('hidden', !hasSelected);
    }
    const trackBtn = document.getElementById('va-btn-ann-track');
    if (trackBtn) {
      const selAnn = getAnnotations().find(a => a.id === vaState.selectedAnnId);
      const isCircleSelected = selAnn?.type === 'circle';
      trackBtn.classList.toggle('hidden', !isCircleSelected && !vaState.isTracking);
      if (vaState.isTracking) {
        trackBtn.className = 'h-7 px-2 rounded bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/50 text-[11px] font-semibold text-rose-300 inline-flex items-center gap-1 transition-colors';
      } else {
        trackBtn.textContent = 'Auto-Track';
        trackBtn.className = vaState.localFile
          ? 'h-7 px-2 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-[11px] font-medium text-sky-300 inline-flex items-center gap-1 transition-colors'
          : 'h-7 px-2 rounded bg-elevated border border-border-subtle text-[11px] font-medium text-slate-500 inline-flex items-center gap-1 transition-colors';
      }
    }
    const svg = document.getElementById('va-telestrator-svg');
    if (svg && vaState.annotateMode) {
      svg.classList.toggle('cursor-crosshair', vaState.annotateTool !== 'select');
      svg.classList.toggle('cursor-default', vaState.annotateTool === 'select');
    }
  }

  function setAnnotateMode(enabled) {
    vaState.annotateMode = Boolean(enabled);
    if (!vaState.annotateMode) {
      vaState.selectedAnnId = null;
    }
    const btn = document.getElementById('va-btn-annotate');
    const bar = document.getElementById('va-annotate-bar');
    const svg = document.getElementById('va-telestrator-svg');
    if (btn) {
      btn.setAttribute('aria-pressed', String(vaState.annotateMode));
      btn.className = vaState.annotateMode
        ? 'h-8 px-2.5 rounded-md bg-amber-court text-slate-950 text-xs font-semibold transition-colors inline-flex items-center gap-1.5'
        : 'h-8 px-2.5 rounded-md bg-elevated hover:bg-slate-800 border border-border-subtle text-xs font-medium text-slate-200 transition-colors inline-flex items-center gap-1.5';
    }
    if (bar) bar.classList.toggle('hidden', !vaState.annotateMode);
    if (svg) {
      svg.classList.toggle('pointer-events-none', !vaState.annotateMode);
      svg.classList.toggle('pointer-events-auto', vaState.annotateMode);
    }
    if (vaState.annotateMode) updateAnnotateToolbarUI();
    renderTelestratorOverlay();
  }

  function updateTimeUI() {
    $('va-time-cur').textContent = fmtTime(vaState.currentTime);
    $('va-time-tot').textContent = fmtTime(vaState.duration);
    const pct = vaState.duration > 0 ? (vaState.currentTime / vaState.duration) * 100 : 0;
    $('va-timeline-playhead').style.left = `${Math.min(100, Math.max(0, pct))}%`;
    renderTelestratorOverlay();
  }

  function parseTimeInput(raw) {
    const clean = String(raw || '').trim();
    if (!clean) return null;
    if (/^\d+(\.\d+)?$/.test(clean)) return Math.max(0, parseFloat(clean));
    const parts = clean.split(':').map(Number);
    if (parts.some(n => Number.isNaN(n) || n < 0)) return null;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return null;
  }

  function getLiveCurrentTime() {
    if (performance.now() < seekLockUntil) {
      return vaState.currentTime;
    }
    if (vaState.localFile) {
      const videoEl = $('va-local-video');
      return videoEl ? (videoEl.currentTime || 0) : vaState.currentTime;
    }
    if (vaState.youtubeId && ytPlayer && typeof ytPlayer.getCurrentTime === 'function') {
      return ytPlayer.getCurrentTime() || 0;
    }
    return vaState.currentTime;
  }

  function updateRangeUI() {
    const hasIn = vaState.inPoint !== null && vaState.inPoint !== undefined;
    const hasOut = vaState.outPoint !== null && vaState.outPoint !== undefined;
    const inInput = $('va-in-input');
    const outInput = $('va-out-input');
    const durEl = $('va-range-dur');
    const clearBtn = $('va-btn-clear-range');
    if (clearBtn) {
      const hasAny = hasIn || hasOut;
      clearBtn.classList.toggle('hidden', !hasAny);
      clearBtn.classList.toggle('inline-flex', hasAny);
    }
    if (inInput && document.activeElement !== inInput) {
      inInput.value = hasIn ? fmtTime(vaState.inPoint) : '';
    }
    if (outInput && document.activeElement !== outInput) {
      outInput.value = hasOut ? fmtTime(vaState.outPoint) : '';
    }
    if (!hasIn || !hasOut) {
      if (durEl) durEl.textContent = '0s';
      $('va-timeline-selection').style.left = '0%';
      $('va-timeline-selection').style.width = '0%';
      return;
    }
    const start = Math.min(vaState.inPoint, vaState.outPoint);
    const end = Math.max(vaState.inPoint, vaState.outPoint);
    const dur = Math.max(0, Math.round(end - start));
    if (durEl) durEl.textContent = `${dur}s`;

    if (vaState.duration > 0) {
      const left = (start / vaState.duration) * 100;
      const width = ((end - start) / vaState.duration) * 100;
      const selEl = $('va-timeline-selection');
      selEl.style.left = `${left}%`;
      selEl.style.width = `${Math.max(0.05, width)}%`;
      selEl.style.minWidth = '4px';
    }
  }

  function updateActiveClipChip(cut) {
    const chip = $('va-active-chip');
    const text = $('va-active-chip-text');
    if (!cut) {
      chip.classList.add('hidden');
      return;
    }
    chip.classList.remove('hidden');
    const jerseyLabel = !cut.jersey || cut.jersey === '-' ? '-' : `#${cut.jersey}`;
    text.textContent = `${jerseyLabel} · ${cut.tag} · ${fmtTime(cut.start)} - ${fmtTime(cut.end)}`;
  }

  function highlightActiveCutByTime() {
    const hit = getCuts().find(c => vaState.currentTime >= c.start && vaState.currentTime <= c.end);
    const newId = hit ? hit.id : null;
    if (newId !== vaState.activeClipId) {
      vaState.activeClipId = newId;
      updateActiveClipChip(hit || null);
      renderCutList();
    }
  }

  let activeFreezeState = null; // { id, untilMs, resumeAtMs }
  let lastFreezeTriggeredId = null;

  function clearFreezeHold() {
    activeFreezeState = null;
    const chip = document.getElementById('va-freeze-chip');
    if (chip) chip.classList.add('hidden');
  }

  function seekTo(sec) {
    clearFreezeHold();
    lastFreezeTriggeredId = null;
    const target = Math.max(0, Math.min(vaState.duration, sec));
    vaState.currentTime = target;
    seekLockUntil = performance.now() + 800;
    if (vaState.localFile) {
      const videoEl = $('va-local-video');
      if (videoEl && Number.isFinite(target)) videoEl.currentTime = target;
    } else if (vaState.youtubeId && ytPlayer && typeof ytPlayer.seekTo === 'function') {
      ytPlayer.seekTo(target, true);
    }
    updateTimeUI();
    highlightActiveCutByTime();
  }

  function togglePlay() {
    if (vaState.localFile) {
      const videoEl = $('va-local-video');
      if (!videoEl) return;
      if (videoEl.paused) {
        videoEl.play().catch(() => {});
        vaState.isPlaying = true;
      } else {
        videoEl.pause();
        vaState.isPlaying = false;
      }
      updatePlayButtonUI();
    } else if (vaState.youtubeId && ytPlayer && typeof ytPlayer.getPlayerState === 'function') {
      if (vaState.isPlaying) ytPlayer.pauseVideo();
      else ytPlayer.playVideo();
    } else {
      vaState.isPlaying = !vaState.isPlaying;
      lastFrameTs = performance.now();
      updatePlayButtonUI();
    }
  }

  function playCut(cutId) {
    const cut = getCuts().find(c => c.id === cutId);
    if (!cut) return;
    vaState.activeClipId = cut.id;
    seekTo(cut.start);
    if (!vaState.isPlaying) togglePlay();
    updateActiveClipChip(cut);
    renderCutList();
  }

  function getMaxTimelineZoom() {
    const dur = Math.max(1, vaState.duration || 0);
    return Math.max(30, Math.ceil(dur));
  }

  function getTimelineZoomSteps() {
    const maxZoom = getMaxTimelineZoom();
    const steps = [...TIMELINE_ZOOM_LEVELS];
    let z = 60;
    while (z < maxZoom) {
      steps.push(z);
      z *= 2;
    }
    if (steps[steps.length - 1] !== maxZoom) steps.push(maxZoom);
    return steps.filter(s => s <= maxZoom);
  }

  function setTimelineZoom(nextZoom) {
    const maxZoom = getMaxTimelineZoom();
    const zoom = Math.max(1, Math.min(maxZoom, Number(nextZoom) || 1));
    vaState.timelineZoom = zoom;
    const track = $('va-timeline-track');
    const scrollEl = $('va-timeline-scroll');
    if (track) track.style.width = `${zoom * 100}%`;
    if ($('va-zoom-level')) {
      const winSec = vaState.duration > 0 ? vaState.duration / zoom : 0;
      $('va-zoom-level').textContent = (winSec > 0 && winSec <= 10)
        ? `${winSec.toFixed(1).replace(/\.0$/, '')}s`
        : `${zoom}x`;
    }
    if ($('va-zoom-out')) $('va-zoom-out').disabled = zoom <= 1;
    if ($('va-zoom-in')) $('va-zoom-in').disabled = zoom >= maxZoom;
    if (scrollEl && track && vaState.duration > 0) {
      if (zoom === 1) {
        scrollEl.scrollLeft = 0;
      } else {
        const playheadX = (vaState.currentTime / vaState.duration) * track.clientWidth;
        scrollEl.scrollLeft = Math.max(0, playheadX - scrollEl.clientWidth / 2);
      }
    }
    renderTimelineTicks();
  }

  function renderTimelineTicks() {
    const container = $('va-timeline-ticks');
    if (!container) return;
    container.innerHTML = '';
    const dur = Math.max(1, vaState.duration || 0);
    const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1200, 1800, 3600];
    const zoom = vaState.timelineZoom || 1;
    const scrollEl = $('va-timeline-scroll');
    const track = $('va-timeline-track');

    let visStart = 0;
    let visEnd = dur;
    if (scrollEl && track && track.clientWidth > 0 && scrollEl.clientWidth > 0) {
      visStart = Math.max(0, (scrollEl.scrollLeft / track.clientWidth) * dur);
      visEnd = Math.min(dur, ((scrollEl.scrollLeft + scrollEl.clientWidth) / track.clientWidth) * dur);
    }
    const visDuration = Math.max(0.5, visEnd - visStart || dur / zoom);
    const stepSec = steps.find(s => visDuration / s <= 10) || 3600;
    const firstTick = Math.max(0, Math.floor(visStart / stepSec) * stepSec);
    const lastTick = Math.min(dur, Math.ceil((visEnd + stepSec) / stepSec) * stepSec);

    for (let t = firstTick; t <= lastTick + 0.001; t += stepSec) {
      const pct = (t / dur) * 100;
      if (pct > 99.5 && t > 0) continue;
      const tickEl = document.createElement('div');
      tickEl.className = 'absolute bottom-0 top-0 border-l border-border-subtle/50 flex items-end pointer-events-none';
      tickEl.style.left = `${pct}%`;
      tickEl.innerHTML = `<span class="font-mono text-[10px] text-slate-500 pl-1.5 pb-1 select-none">${fmtTime(Math.round(t))}</span>`;
      container.appendChild(tickEl);
    }
  }

  function renderTimelineMarkers() {
    const container = $('va-timeline-markers');
    container.innerHTML = '';
    const cuts = getCuts();
    if (vaState.duration > 0) {
      cuts.forEach((cut) => {
        const start = Math.max(0, Math.min(vaState.duration, Number(cut.start) || 0));
        const end = Math.max(start, Math.min(vaState.duration, Number(cut.end) || 0));
        const left = (start / vaState.duration) * 100;
        const width = ((end - start) / vaState.duration) * 100;
        const marker = document.createElement('button');
        marker.type = 'button';
        marker.title = `#${cut.jersey} · ${cut.tag} (${fmtTime(cut.start)}–${fmtTime(cut.end)})`;
        marker.className = 'absolute top-0 h-5 rounded-sm opacity-85 hover:opacity-100 transition-opacity border border-slate-950/50';
        marker.style.left = `${left}%`;
        marker.style.width = `${width}%`;
        marker.style.minWidth = '4px';
        marker.style.backgroundColor = MARKER_COLORS[cut.tag] || '#f59e0b';
        marker.addEventListener('click', (e) => {
          e.stopPropagation();
          playCut(cut.id);
        });
        container.appendChild(marker);
      });
    }
    $('va-timeline-count').textContent = `${cuts.length} marker${cuts.length === 1 ? '' : 's'}`;
  }

  function getFilteredCuts() {
    return getCuts().filter((cut) => {
      if (vaState.filterTag !== 'ALL' && cut.tag !== vaState.filterTag) return false;
      if (vaState.filterJersey.trim() !== '') {
        const q = vaState.filterJersey.replace('#', '').trim();
        if (!String(cut.jersey).includes(q)) return false;
      }
      return true;
    });
  }

  function renderCutList() {
    const cuts = getCuts();
    const filtered = getFilteredCuts();
    const container = $('va-cut-list');

    $('va-cut-badge').textContent = String(cuts.length);
    $('va-filter-info').textContent = `${filtered.length} of ${cuts.length} cuts`;

    if (!filtered.length) {
      container.innerHTML = '<div class="py-10 text-center text-xs text-slate-500">No cuts match the current filter.</div>';
    } else {
      const allAnnotations = getAnnotations();
      container.innerHTML = filtered
        .map((cut) => {
          const isActive = cut.id === vaState.activeClipId;
          const badgeCls = TAG_BADGE_CLASSES[cut.tag] || 'bg-slate-800 text-slate-300 border-slate-700';
          const dur = Math.max(0, Math.round(cut.end - cut.start));
          const cutAnns = getAnnotationsForCut(allAnnotations, cut);
          const annBadgesHtml = cutAnns.length
            ? `<div class="flex flex-wrap items-center gap-1 pt-1 border-t border-border-subtle/50">
                ${cutAnns.map(ann => `
                  <span class="inline-flex items-center rounded bg-elevated border ${
                    vaState.selectedAnnId === ann.id ? 'border-amber-court/70' : 'border-border-subtle'
                  } text-[10px] text-slate-200 overflow-hidden">
                    <button
                      type="button"
                      data-action="jump-ann"
                      data-id="${escapeHtml(cut.id)}"
                      data-ann-id="${escapeHtml(ann.id)}"
                      title="Jump to ${escapeHtml(buildAnnotationBadgeLabel(ann))} at ${fmtTime(ann.startTime)}"
                      class="inline-flex items-center gap-1 px-1.5 py-0.5 hover:bg-slate-700/80 transition-colors"
                    >
                      <span class="inline-flex shrink-0" style="color:${escapeHtml(ann.color || '#f59e0b')}">${getToolIconSvg(ann.type, 11)}</span>
                      <span>${escapeHtml(buildAnnotationBadgeLabel(ann))}</span>
                      <span class="font-mono text-[9px] text-slate-400">${fmtTime(ann.startTime)}</span>
                    </button>
                    <button
                      type="button"
                      data-action="del-ann"
                      data-id="${escapeHtml(cut.id)}"
                      data-ann-id="${escapeHtml(ann.id)}"
                      aria-label="Delete ${escapeHtml(buildAnnotationBadgeLabel(ann))}"
                      title="Delete ${escapeHtml(buildAnnotationBadgeLabel(ann))}"
                      class="inline-flex items-center justify-center px-1 py-0.5 text-slate-400 hover:text-rose-400 hover:bg-rose-500/15 transition-colors border-l border-border-subtle/60"
                    >${iconX(10)}</button>
                  </span>
                `).join('')}
              </div>`
            : '';
          return `
            <article
              data-id="${escapeHtml(cut.id)}"
              class="va-cut-card group rounded-lg border transition-colors p-2.5 cursor-pointer ${
                isActive
                  ? 'bg-elevated border-border-subtle border-l-2 border-l-amber-court'
                  : 'bg-surface/70 hover:bg-elevated/70 border-border-subtle'
              }"
            >
              <div class="flex items-start gap-2">
                <input
                  type="checkbox"
                  data-action="toggle-check"
                  data-id="${escapeHtml(cut.id)}"
                  ${cut.selected ? 'checked' : ''}
                  class="mt-1 w-3.5 h-3.5 rounded border-border-subtle bg-surface accent-amber-500 cursor-pointer shrink-0"
                />
                <div class="flex-1 min-w-0 space-y-1.5">
                  <div class="flex items-center justify-between gap-2">
                    <div class="flex items-center gap-1.5 min-w-0">
                      <span class="font-mono inline-flex items-center justify-center min-w-[28px] h-5 px-1.5 rounded bg-elevated border border-border-subtle text-[11px] font-semibold text-slate-100 shrink-0">
                        ${!cut.jersey || cut.jersey === '-' ? '-' : `#${escapeHtml(cut.jersey)}`}
                      </span>
                      <span class="text-xs font-medium text-slate-100 truncate">${escapeHtml(cut.note || cut.tag)}</span>
                    </div>
                    <span class="inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-medium shrink-0 ${badgeCls}">
                      ${escapeHtml(cut.tag)}
                    </span>
                  </div>

                  <div class="flex items-center justify-between gap-2">
                    <div class="font-mono text-[11px] text-slate-400 tabular-nums">
                      ${fmtTime(cut.start)}–${fmtTime(cut.end)}
                      <span class="text-slate-600 mx-1">·</span>
                      <span class="text-slate-300">${dur}s</span>
                    </div>
                    <div class="flex items-center gap-1 opacity-80 group-hover:opacity-100">
                      <button type="button" data-action="play" data-id="${escapeHtml(cut.id)}" title="Play cut" class="p-1 rounded hover:bg-slate-700/70 text-slate-300 hover:text-amber-court transition-colors">${iconPlay(13)}</button>
                      <button type="button" data-action="edit" data-id="${escapeHtml(cut.id)}" title="Edit cut" class="p-1 rounded hover:bg-slate-700/70 text-slate-400 hover:text-slate-100 transition-colors">${iconEdit(13)}</button>
                      <button type="button" data-action="delete" data-id="${escapeHtml(cut.id)}" title="Delete cut" class="p-1 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 transition-colors">${iconTrash(13)}</button>
                    </div>
                  </div>
                  ${annBadgesHtml}
                </div>
              </div>
            </article>`;
        })
        .join('');
    }

    $('va-select-all').checked = filtered.length > 0 && filtered.every(c => c.selected);
    const selectedCuts = cuts.filter(c => c.selected);
    const totalSec = selectedCuts.reduce((acc, c) => acc + Math.max(0, c.end - c.start), 0);
    $('va-footer-summary').textContent = `${selectedCuts.length} selected · Total ${fmtTime(totalSec)}`;
  }

  function syncYTDuration(player) {
    const dur = player && typeof player.getDuration === 'function' ? player.getDuration() : 0;
    if (dur && dur > 0 && Math.abs(dur - vaState.duration) > 0.5) {
      vaState.duration = dur;
      $('va-time-tot').textContent = fmtTime(dur);
      renderTimelineTicks();
      renderTimelineMarkers();
      updateRangeUI();
    }
  }

  function createYTPlayer(videoId) {
    if (!window.YT || !window.YT.Player) return;
    if (vaState.localObjectUrl) {
      URL.revokeObjectURL(vaState.localObjectUrl);
      vaState.localObjectUrl = null;
    }
    if (ytPlayer && typeof ytPlayer.destroy === 'function') {
      try { ytPlayer.destroy(); } catch { /* ignore */ }
    }
    ytPlayer = new window.YT.Player('va-yt-player', {
      videoId,
      playerVars: { rel: 0, modestbranding: 1, playsinline: 1 },
      events: {
        onReady: (e) => {
          syncYTDuration(e.target);
          e.target.setPlaybackRate(vaState.playbackRate);
          if (vaState.isMuted) e.target.mute();
          else e.target.unMute();
        },
        onStateChange: (e) => {
          syncYTDuration(e.target);
          if (e.data === window.YT.PlayerState.PLAYING) {
            vaState.isPlaying = true;
          } else if (e.data === window.YT.PlayerState.PAUSED || e.data === window.YT.PlayerState.ENDED) {
            vaState.isPlaying = false;
          }
          updatePlayButtonUI();
        },
        onError: (e) => {
          vaState.isPlaying = false;
          updatePlayButtonUI();
          showYouTubeErrorOverlay(e.data, videoId);
        },
      },
    });
  }

  function loadLocalVideoFile(file) {
    if (!file) return;
    if (vaState.localObjectUrl) {
      URL.revokeObjectURL(vaState.localObjectUrl);
      vaState.localObjectUrl = null;
    }
    if (ytPlayer && typeof ytPlayer.pauseVideo === 'function') {
      try { ytPlayer.pauseVideo(); } catch { /* ignore */ }
    }
    vaState.youtubeId = null;
    vaState.localFile = file;
    vaState.videoKey = `local:${file.name}:${file.size}`;
    if (!Array.isArray(vaState.cutsByVideo[vaState.videoKey])) {
      vaState.cutsByVideo[vaState.videoKey] = [];
    }
    vaState.activeClipId = null;
    vaState.currentTime = 0;
    vaState.isPlaying = false;

    const url = URL.createObjectURL(file);
    vaState.localObjectUrl = url;
    const videoEl = $('va-local-video');
    videoEl.src = url;
    videoEl.playbackRate = vaState.playbackRate;
    videoEl.muted = vaState.isMuted;

    $('va-no-source-stage').classList.add('hidden');
    $('va-yt-wrapper').classList.add('hidden');
    videoEl.classList.remove('hidden');

    const mb = (file.size / (1024 * 1024)).toFixed(1);
    $('va-local-mp4-status').textContent = `Ready: ${file.name} (${mb} MB)`;
    $('va-btn-render-mp4').disabled = false;

    vaState.inPoint = null;
    vaState.outPoint = null;
    persistLocal();
    setViewMode('active');
    updateRangeUI();
    updatePlayButtonUI();
    renderTimelineTicks();
    renderTimelineMarkers();
    renderCutList();
    toast(`Loaded local video: ${file.name}`, 'success');
  }

  function hideYouTubeErrorOverlay() {
    $('va-yt-error-overlay')?.classList.add('hidden');
  }

  function showYouTubeErrorOverlay(code, videoId) {
    const overlay = $('va-yt-error-overlay');
    if (!overlay) return;
    const isEmbedBlocked = code === 101 || code === 150;
    const isMissing = code === 100;
    $('va-yt-err-title').textContent = isEmbedBlocked
      ? 'Embedding Disabled by Video Owner'
      : isMissing
        ? 'Video Unavailable or Private'
        : 'YouTube Playback Error';
    $('va-yt-err-desc').textContent = isEmbedBlocked
      ? 'YouTube blocked playback on external sites for this video. Download it locally with yt-dlp and open it via Local File to edit and export clips in-app.'
      : isMissing
        ? 'This YouTube video is private, removed, or unavailable. Try another link or open a local video file.'
        : `YouTube player reported error code ${code}. Try another link or open a local video file.`;
    overlay.dataset.videoId = videoId || vaState.youtubeId || '';
    overlay.classList.remove('hidden');
    toast(
      isEmbedBlocked
        ? 'YouTube blocked embedding for this video. Use Local File or another video.'
        : 'YouTube video could not be played.',
      'error'
    );
  }

  function loadYouTubeVideo(videoId) {
    hideYouTubeErrorOverlay();
    vaState.inPoint = null;
    vaState.outPoint = null;
    updateRangeUI();
    if (vaState.localObjectUrl) {
      URL.revokeObjectURL(vaState.localObjectUrl);
      vaState.localObjectUrl = null;
    }
    vaState.localFile = null;
    const localVideoEl = $('va-local-video');
    if (localVideoEl) {
      localVideoEl.pause();
      localVideoEl.removeAttribute('src');
      localVideoEl.classList.add('hidden');
    }
    vaState.youtubeId = videoId;
    vaState.videoKey = videoId;
    if (!Array.isArray(vaState.cutsByVideo[videoId])) {
      vaState.cutsByVideo[videoId] = [];
    }
    $('va-no-source-stage').classList.add('hidden');
    $('va-yt-wrapper').classList.remove('hidden');

    if (window.YT && window.YT.Player) {
      if (ytPlayer && typeof ytPlayer.loadVideoById === 'function') {
        ytPlayer.loadVideoById(videoId);
        applyMuteState();
      } else {
        createYTPlayer(videoId);
      }
    } else {
      const prevReady = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        if (typeof prevReady === 'function') prevReady();
        if (document.getElementById('va-yt-player')) createYTPlayer(videoId);
      };
      if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
        const tag = document.createElement('script');
        tag.src = 'https://www.youtube.com/iframe_api';
        document.head.appendChild(tag);
      }
    }

    renderTimelineTicks();
    renderTimelineMarkers();
    renderCutList();
    persistLocal();
  }

  function saveNewCut() {
    if (vaState.inPoint === null || vaState.outPoint === null) {
      toast('Set both IN and OUT points first.', 'error');
      return;
    }
    const start = Math.min(vaState.inPoint, vaState.outPoint);
    const end = Math.max(vaState.inPoint, vaState.outPoint);
    if (end - start < 1) {
      toast('Cut duration must be at least 1 second.', 'error');
      return;
    }
    const jersey = $('va-input-jersey').value.trim() || '-';
    const tag = $('va-input-tag').value;
    const jerseyLabel = jersey === '-' ? '' : `#${jersey} · `;
    const note = $('va-input-note').value.trim() || `${jerseyLabel}${tag}`;
    const next = [
      ...getCuts(),
      {
        id: `c_${Date.now()}`,
        jersey,
        tag,
        note,
        start: Math.round(start * 10) / 10,
        end: Math.round(end * 10) / 10,
        selected: true,
      },
    ].sort((a, b) => a.start - b.start);

    setCuts(next);
    vaState.inPoint = null;
    vaState.outPoint = null;
    updateRangeUI();
    $('va-input-note').value = '';
    persistLocal();
    renderCutList();
    renderTimelineMarkers();
    toast(`Saved cut (${jersey === '-' ? '-' : `#${jersey}`} · ${tag})`, 'success');
  }

  function updateExportUI() {
    const cuts = getCuts();
    const selected = cuts.filter(c => c.selected);
    const totalSec = selected.reduce((acc, c) => acc + Math.max(0, c.end - c.start), 0);
    const mbPerSec = vaState.exportRes === '1080p' ? 1.25 : 0.625;
    const estMb = selected.length ? Math.max(1, Math.round(totalSec * mbPerSec)) : 0;
    $('va-export-summary').textContent = `${selected.length} of ${cuts.length} selected · Total ${fmtTime(totalSec)} · Est. ~${estMb} MB`;

    $('va-res-720').className = vaState.exportRes === '720p'
      ? 'h-8 rounded text-xs font-mono font-semibold bg-amber-court text-slate-950 transition-colors'
      : 'h-8 rounded text-xs font-mono font-medium text-slate-400 hover:text-slate-100 transition-colors';
    $('va-res-1080').className = vaState.exportRes === '1080p'
      ? 'h-8 rounded text-xs font-mono font-semibold bg-amber-court text-slate-950 transition-colors'
      : 'h-8 rounded text-xs font-mono font-medium text-slate-400 hover:text-slate-100 transition-colors';

    $('va-mode-merge').className = vaState.exportMode === 'merge'
      ? 'h-8 rounded text-xs font-medium bg-elevated text-slate-100 transition-colors'
      : 'h-8 rounded text-xs font-medium text-slate-400 hover:text-slate-100 transition-colors';
    $('va-mode-split').className = vaState.exportMode === 'split'
      ? 'h-8 rounded text-xs font-medium bg-elevated text-slate-100 transition-colors'
      : 'h-8 rounded text-xs font-medium text-slate-400 hover:text-slate-100 transition-colors';

    $('va-script-output').textContent = buildExportScript({
      youtubeUrl: vaState.youtubeUrl,
      selectedCuts: selected,
      exportRes: vaState.exportRes,
      exportMode: vaState.exportMode,
    });
  }

  function downloadJsonBackup() {
    const selected = getCuts().filter(c => c.selected);
    if (!selected.length) {
      toast('Select at least one cut to export.', 'error');
      return;
    }
    persistLocal();
    const allAnnotations = getAnnotations();
    const matchingAnnotations = allAnnotations.filter((ann) =>
      selected.some(c => (Number(ann.startTime) || 0) <= c.end && (Number(ann.endTime) || 0) >= c.start),
    );
    const payload = {
      app: 'Your Stats — Video Analysis',
      exportedAt: new Date().toISOString(),
      youtubeUrl: vaState.youtubeUrl,
      cuts: selected,
      annotations: matchingAnnotations,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `yourstats-cuts-${Date.now()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast(`Downloaded ${selected.length} selected cut${selected.length > 1 ? 's' : ''} (.json)`, 'success');
  }

  function checkClipAutoStopAndNext() {
    if (!vaState.activeClipId) return;
    const cuts = getCuts();
    const currentCut = cuts.find(c => c.id === vaState.activeClipId);
    if (!currentCut || vaState.currentTime < currentCut.end) return;

    if (vaState.loopClip) {
      seekTo(currentCut.start);
      return;
    }

    if (vaState.autoPlayList) {
      const checked = cuts.filter(c => c.selected);
      const idx = checked.findIndex(c => c.id === currentCut.id);
      const next = idx >= 0 && idx < checked.length - 1 ? checked[idx + 1] : null;
      if (next) {
        vaState.activeClipId = next.id;
        seekTo(next.start);
        updateActiveClipChip(next);
        renderCutList();
        return;
      }
    }

    if (vaState.localFile) {
      const videoEl = $('va-local-video');
      if (videoEl) videoEl.pause();
      vaState.isPlaying = false;
      updatePlayButtonUI();
    } else if (vaState.youtubeId && ytPlayer && typeof ytPlayer.pauseVideo === 'function') {
      ytPlayer.pauseVideo();
    } else {
      vaState.isPlaying = false;
      updatePlayButtonUI();
    }
  }

  function pausePlaybackNow() {
    if (vaState.localFile) {
      const videoEl = $('va-local-video');
      if (videoEl && !videoEl.paused) videoEl.pause();
    } else if (vaState.youtubeId && ytPlayer && typeof ytPlayer.pauseVideo === 'function') {
      try { ytPlayer.pauseVideo(); } catch { /* ignore */ }
    }
    vaState.isPlaying = false;
    updatePlayButtonUI();
  }

  function resumePlaybackNow() {
    if (vaState.localFile) {
      const videoEl = $('va-local-video');
      if (videoEl && videoEl.paused) videoEl.play().catch(() => {});
    } else if (vaState.youtubeId && ytPlayer && typeof ytPlayer.playVideo === 'function') {
      try { ytPlayer.playVideo(); } catch { /* ignore */ }
    }
    vaState.isPlaying = true;
    updatePlayButtonUI();
  }

  function checkFreezeFrames(prevT, nextT) {
    if (activeFreezeState || nextT <= prevT) return false;
    const freezes = getAnnotations().filter(a => a.type === 'freeze');
    const hit = freezes.find((f) => {
      const ft = Number(f.startTime) || 0;
      return f.id !== lastFreezeTriggeredId && prevT <= ft + 0.08 && nextT >= ft;
    });
    if (!hit) return false;
    lastFreezeTriggeredId = hit.id;
    const durMs = Math.max(1000, (Number(hit.freezeDuration) || 3) * 1000);
    pausePlaybackNow();
    activeFreezeState = { id: hit.id, untilMs: performance.now() + durMs };
    const chip = document.getElementById('va-freeze-chip');
    const chipText = document.getElementById('va-freeze-chip-text');
    if (chip && chipText) {
      chip.classList.remove('hidden');
      chipText.textContent = `FREEZE ${(durMs / 1000).toFixed(1)}s`;
    }
    return true;
  }

  function tick(now) {
    if (!document.getElementById('va-root')) return;
    if (vaState.viewMode === 'active') {
      if (activeFreezeState) {
        if (vaState.isPlaying) {
          clearFreezeHold();
        } else {
          const remMs = activeFreezeState.untilMs - performance.now();
          if (remMs <= 0) {
            clearFreezeHold();
            resumePlaybackNow();
          } else {
            const chipText = document.getElementById('va-freeze-chip-text');
            if (chipText) chipText.textContent = `FREEZE ${(remMs / 1000).toFixed(1)}s`;
          }
        }
      } else if (vaState.localFile) {
        const videoEl = $('va-local-video');
        if (videoEl && performance.now() >= seekLockUntil) {
          const live = videoEl.currentTime || 0;
          if (vaState.isPlaying || (!isDraggingTimeline && Math.abs(live - vaState.currentTime) > 0.2)) {
            const prevT = vaState.currentTime;
            vaState.currentTime = live;
            updateTimeUI();
            if (vaState.isPlaying) {
              if (!checkFreezeFrames(prevT, live)) checkClipAutoStopAndNext();
            }
            highlightActiveCutByTime();
          }
        }
      } else if (vaState.youtubeId && ytPlayer && typeof ytPlayer.getCurrentTime === 'function') {
        if (performance.now() >= seekLockUntil) {
          const live = ytPlayer.getCurrentTime() || 0;
          if (vaState.isPlaying || (!isDraggingTimeline && Math.abs(live - vaState.currentTime) > 0.2)) {
            const prevT = vaState.currentTime;
            vaState.currentTime = live;
            updateTimeUI();
            if (vaState.isPlaying) {
              if (!checkFreezeFrames(prevT, live)) checkClipAutoStopAndNext();
            }
            highlightActiveCutByTime();
          }
        }
      } else if (vaState.isPlaying) {
        if (lastFrameTs !== null) {
          const dt = (now - lastFrameTs) / 1000;
          const prevT = vaState.currentTime;
          vaState.currentTime += dt * vaState.playbackRate;
          if (vaState.currentTime >= vaState.duration) {
            vaState.currentTime = vaState.duration;
            vaState.isPlaying = false;
            updatePlayButtonUI();
          }
          updateTimeUI();
          if (!checkFreezeFrames(prevT, vaState.currentTime)) checkClipAutoStopAndNext();
          highlightActiveCutByTime();
        }
        lastFrameTs = now;
      } else {
        lastFrameTs = null;
      }
    }
    rafId = requestAnimationFrame(tick);
  }

  // Bind UI events
  $('va-btn-focus-yt').addEventListener('click', () => $('va-yt-input').focus());
  $('va-btn-toolbar-local').addEventListener('click', pickLocalVideoFile);
  $('va-btn-empty-local').addEventListener('click', pickLocalVideoFile);
  $('va-btn-reopen-local').addEventListener('click', reopenPendingLocalFile);
  $('va-btn-empty-history').addEventListener('click', () => setViewMode('history'));
  $('va-btn-history').addEventListener('click', () => {
    if (vaState.viewMode === 'history') {
      setViewMode(vaState.videoKey ? 'active' : 'empty');
    } else {
      setViewMode('history');
    }
  });
  $('va-btn-history-back').addEventListener('click', () => {
    setViewMode(vaState.videoKey ? 'active' : 'empty');
  });
  $('va-history-list').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-history-action]');
    if (!btn) return;
    const { historyAction, key } = btn.dataset;
    if (!key) return;
    if (historyAction === 'open') {
      openHistoryEntry(key);
    } else if (historyAction === 'delete') {
      delete vaState.history[key];
      delete vaState.cutsByVideo[key];
      delete vaState.annotationsByVideo[key];
      deleteLocalFileHandle(key);
      if (vaState.videoKey === key) {
        vaState.videoKey = null;
        vaState.youtubeId = null;
        vaState.youtubeUrl = '';
        vaState.localFile = null;
        $('va-yt-input').value = '';
      }
      idbSet(IDB_VIDEO_KEY, {
        exportRes: vaState.exportRes,
        exportMode: vaState.exportMode,
        cutsByVideo: vaState.cutsByVideo,
        annotationsByVideo: vaState.annotationsByVideo,
        history: vaState.history,
      });
      renderHistoryList();
      toast('Removed video from history', 'info');
    }
  });

  $('va-yt-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const url = $('va-yt-input').value.trim();
    const id = parseYouTubeId(url);
    if (!id) {
      toast('Invalid YouTube URL.', 'error');
      return;
    }
    vaState.youtubeUrl = url;
    setViewMode('active');
    loadYouTubeVideo(id);
    persistLocal();
    toast('YouTube video loaded', 'success');
  });

  $('va-btn-play').addEventListener('click', togglePlay);
  $('va-btn-back5').addEventListener('click', () => seekTo(vaState.currentTime - 5));
  $('va-btn-back1').addEventListener('click', () => seekTo(vaState.currentTime - 1));
  $('va-btn-fwd1').addEventListener('click', () => seekTo(vaState.currentTime + 1));
  $('va-btn-fwd5').addEventListener('click', () => seekTo(vaState.currentTime + 5));
  $('va-speed').addEventListener('change', (e) => {
    vaState.playbackRate = parseFloat(e.target.value) || 1;
    if (vaState.localFile) {
      const videoEl = $('va-local-video');
      if (videoEl) videoEl.playbackRate = vaState.playbackRate;
    } else if (vaState.youtubeId && ytPlayer && typeof ytPlayer.setPlaybackRate === 'function') {
      ytPlayer.setPlaybackRate(vaState.playbackRate);
    }
  });
  $('va-btn-mute').addEventListener('click', () => {
    vaState.isMuted = !vaState.isMuted;
    applyMuteState();
  });

  $('va-toolbar-local-file').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) loadLocalVideoFile(file);
  });

  const localVideoEl = $('va-local-video');
  localVideoEl.addEventListener('loadedmetadata', () => {
    if (Number.isFinite(localVideoEl.duration) && localVideoEl.duration > 0) {
      vaState.duration = localVideoEl.duration;
      $('va-time-tot').textContent = fmtTime(vaState.duration);
      renderTimelineTicks();
      renderTimelineMarkers();
      updateRangeUI();
    }
  });
  localVideoEl.addEventListener('ended', () => {
    vaState.isPlaying = false;
    updatePlayButtonUI();
  });

  $('va-btn-in').addEventListener('click', () => {
    const t = Math.round(getLiveCurrentTime() * 10) / 10;
    vaState.currentTime = t;
    vaState.inPoint = t;
    updateTimeUI();
    updateRangeUI();
    toast(`IN set at ${fmtTime(t)}`, 'info');
  });
  $('va-btn-out').addEventListener('click', () => {
    const t = Math.round(getLiveCurrentTime() * 10) / 10;
    vaState.currentTime = t;
    if (vaState.inPoint !== null && t <= vaState.inPoint) {
      updateTimeUI();
      toast('OUT must be after IN. Move forward or click Clear.', 'error');
      return;
    }
    vaState.outPoint = t;
    updateTimeUI();
    updateRangeUI();
    toast(`OUT set at ${fmtTime(t)}`, 'info');
  });
  const bindCustomTimeInput = (inputId, field) => {
    const el = $(inputId);
    if (!el) return;
    const apply = () => {
      const val = el.value.trim();
      if (!val) {
        vaState[field] = null;
        updateRangeUI();
        return;
      }
      const parsed = parseTimeInput(val);
      if (parsed === null) {
        toast('Use MM:SS or seconds (e.g. 12:30)', 'error');
        updateRangeUI();
        return;
      }
      vaState[field] = Math.min(vaState.duration || parsed, Math.round(parsed * 10) / 10);
      updateRangeUI();
    };
    el.addEventListener('change', apply);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        el.blur();
      }
    });
  };
  bindCustomTimeInput('va-in-input', 'inPoint');
  bindCustomTimeInput('va-out-input', 'outPoint');
  $('va-btn-save-cut').addEventListener('click', saveNewCut);
  $('va-btn-clear-range')?.addEventListener('click', () => {
    vaState.inPoint = null;
    vaState.outPoint = null;
    updateRangeUI();
    toast('IN/OUT cleared', 'info');
  });
  $('va-zoom-out')?.addEventListener('click', () => {
    const steps = getTimelineZoomSteps();
    const prev = [...steps].reverse().find(s => s < vaState.timelineZoom);
    if (prev != null) setTimelineZoom(prev);
  });
  $('va-zoom-in')?.addEventListener('click', () => {
    const steps = getTimelineZoomSteps();
    const next = steps.find(s => s > vaState.timelineZoom);
    if (next != null) setTimelineZoom(next);
  });
  let tickScrollRaf = 0;
  $('va-timeline-scroll')?.addEventListener('scroll', () => {
    if (vaState.timelineZoom <= 1 || tickScrollRaf) return;
    tickScrollRaf = requestAnimationFrame(() => {
      tickScrollRaf = 0;
      renderTimelineTicks();
    });
  }, { passive: true });

  const scrubFromEvent = (e) => {
    const track = $('va-timeline-track');
    if (!track) return;
    const rect = track.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    seekTo(pct * vaState.duration);
  };
  $('va-timeline-track').addEventListener('mousedown', (e) => {
    isDraggingTimeline = true;
    scrubFromEvent(e);
  });

  const onMouseMove = (e) => {
    if (isDraggingTimeline) scrubFromEvent(e);
  };
  const onMouseUp = () => {
    isDraggingTimeline = false;
  };
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);

  $('va-btn-loop').addEventListener('click', () => {
    vaState.loopClip = !vaState.loopClip;
    const btn = $('va-btn-loop');
    btn.setAttribute('aria-pressed', String(vaState.loopClip));
    btn.className = vaState.loopClip
      ? 'h-6 px-2 rounded-md bg-amber-court/15 border border-amber-court/40 text-[11px] font-medium text-amber-court transition-colors'
      : 'h-6 px-2 rounded-md bg-surface border border-border-subtle text-[11px] text-slate-400 hover:text-slate-100 transition-colors';
    toast(vaState.loopClip ? 'Loop Clip enabled' : 'Loop Clip disabled', 'info');
  });

  $('va-btn-autoplay').addEventListener('click', () => {
    vaState.autoPlayList = !vaState.autoPlayList;
    $('va-btn-autoplay').setAttribute('aria-pressed', String(vaState.autoPlayList));
    $('va-autoplay-track').className = vaState.autoPlayList
      ? 'relative inline-flex h-4 w-7 items-center rounded-full bg-amber-court transition-colors'
      : 'relative inline-flex h-4 w-7 items-center rounded-full bg-slate-700 transition-colors';
    $('va-autoplay-thumb').className = vaState.autoPlayList
      ? 'inline-block h-3 w-3 transform rounded-full bg-white translate-x-3.5 transition-transform'
      : 'inline-block h-3 w-3 transform rounded-full bg-white translate-x-0.5 transition-transform';
    toast(vaState.autoPlayList ? 'Auto-Play List enabled' : 'Auto-Play List disabled', 'info');
  });

  $('va-filter-tag').addEventListener('change', (e) => {
    vaState.filterTag = e.target.value;
    renderCutList();
  });
  $('va-filter-jersey').addEventListener('input', (e) => {
    vaState.filterJersey = e.target.value;
    renderCutList();
  });
  $('va-select-all').addEventListener('change', (e) => {
    const checked = e.target.checked;
    const visibleIds = new Set(getFilteredCuts().map(c => c.id));
    setCuts(getCuts().map(c => (visibleIds.has(c.id) ? { ...c, selected: checked } : c)));
    persistLocal();
    renderCutList();
  });

  $('va-cut-list').addEventListener('click', (e) => {
    const actionEl = e.target.closest('[data-action]');
    if (actionEl) {
      e.stopPropagation();
      const { action, id } = actionEl.dataset;
      if (action === 'toggle-check') {
        setCuts(getCuts().map(c => (c.id === id ? { ...c, selected: actionEl.checked } : c)));
        persistLocal();
        renderCutList();
      } else if (action === 'play') {
        playCut(id);
      } else if (action === 'jump-ann') {
        const annId = actionEl.dataset.annId;
        const ann = getAnnotations().find(a => a.id === annId);
        if (ann) {
          vaState.activeClipId = id;
          vaState.selectedAnnId = ann.id;
          seekTo(Number(ann.startTime) || 0);
          const cut = getCuts().find(c => c.id === id);
          if (cut) updateActiveClipChip(cut);
          updateAnnotateToolbarUI();
          renderCutList();
          renderTelestratorOverlay();
        }
      } else if (action === 'del-ann') {
        const annId = actionEl.dataset.annId;
        if (annId) {
          setAnnotations(getAnnotations().filter(a => a.id !== annId));
          if (vaState.selectedAnnId === annId) vaState.selectedAnnId = null;
          clearFreezeHold();
          persistLocal();
          updateAnnotateToolbarUI();
          renderCutList();
          renderTelestratorOverlay();
          toast('Annotation deleted', 'info');
        }
      } else if (action === 'edit') {
        const cut = getCuts().find(c => c.id === id);
        if (!cut) return;
        $('va-edit-id').value = cut.id;
        $('va-edit-jersey').value = !cut.jersey || cut.jersey === '-' ? '' : cut.jersey;
        $('va-edit-tag').value = cut.tag;
        $('va-edit-note').value = cut.note;
        $('va-edit-modal').classList.remove('hidden');
      } else if (action === 'delete') {
        setCuts(getCuts().filter(c => c.id !== id));
        if (vaState.activeClipId === id) {
          vaState.activeClipId = null;
          updateActiveClipChip(null);
        }
        persistLocal();
        renderCutList();
        renderTimelineMarkers();
        toast('Cut deleted', 'info');
      }
      return;
    }
    const card = e.target.closest('.va-cut-card');
    if (card?.dataset.id) playCut(card.dataset.id);
  });

  const closeEditModal = () => $('va-edit-modal').classList.add('hidden');
  $('va-yt-err-dismiss')?.addEventListener('click', hideYouTubeErrorOverlay);
  $('va-yt-err-local')?.addEventListener('click', () => {
    $('va-toolbar-local-file')?.click();
  });
  $('va-yt-err-copy')?.addEventListener('click', async () => {
    const vid = $('va-yt-error-overlay')?.dataset.videoId || vaState.youtubeId || '';
    const url = vaState.youtubeUrl || (vid ? `https://www.youtube.com/watch?v=${vid}` : '');
    const cmd = `yt-dlp -f "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]" "${url}"`;
    try {
      await navigator.clipboard.writeText(cmd);
      toast('yt-dlp command copied to clipboard', 'success');
    } catch {
      toast('Failed to copy command. Copy manually from console.', 'error');
    }
  });
  $('va-btn-close-edit').addEventListener('click', closeEditModal);
  $('va-btn-cancel-edit').addEventListener('click', closeEditModal);
  $('va-edit-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const id = $('va-edit-id').value;
    const next = getCuts().map(c => (c.id === id
      ? {
          ...c,
          jersey: $('va-edit-jersey').value.trim() || '-',
          tag: $('va-edit-tag').value,
          note: $('va-edit-note').value.trim(),
        }
      : c));
    setCuts(next);
    persistLocal();
    renderCutList();
    renderTimelineMarkers();
    closeEditModal();
    toast('Cut updated', 'success');
  });

  const switchExportTab = (tab) => {
    document.querySelectorAll('.va-export-tab').forEach((b) => {
      b.className = b.dataset.vaTab === tab
        ? 'va-export-tab px-3 py-2 text-xs font-medium border-b-2 border-amber-court text-slate-100 whitespace-nowrap flex items-center gap-1.5'
        : 'va-export-tab px-3 py-2 text-xs font-medium border-b-2 border-transparent text-slate-400 hover:text-slate-200 whitespace-nowrap flex items-center gap-1.5';
    });
    $('va-panel-script').classList.toggle('hidden', tab !== 'script');
    $('va-panel-local').classList.toggle('hidden', tab !== 'local');
    $('va-panel-json').classList.toggle('hidden', tab !== 'json');
  };

  const openExportModal = () => {
    updateExportUI();
    if (vaState.localFile) {
      const mb = (vaState.localFile.size / (1024 * 1024)).toFixed(1);
      $('va-local-mp4-status').textContent = `Ready: ${vaState.localFile.name} (${mb} MB)`;
      $('va-btn-render-mp4').disabled = vaState.isExportingMp4;
      switchExportTab('local');
    } else {
      switchExportTab('script');
    }
    $('va-export-modal').classList.remove('hidden');
  };
  const closeExportModal = () => $('va-export-modal').classList.add('hidden');

  $('va-btn-export-top').addEventListener('click', openExportModal);
  $('va-btn-export-footer').addEventListener('click', openExportModal);
  $('va-btn-close-export').addEventListener('click', closeExportModal);
  $('va-btn-save-json').addEventListener('click', downloadJsonBackup);
  $('va-btn-download-json').addEventListener('click', downloadJsonBackup);

  $('va-res-720').addEventListener('click', () => {
    vaState.exportRes = '720p';
    persistLocal();
    updateExportUI();
  });
  $('va-res-1080').addEventListener('click', () => {
    vaState.exportRes = '1080p';
    persistLocal();
    updateExportUI();
  });
  $('va-mode-merge').addEventListener('click', () => {
    vaState.exportMode = 'merge';
    persistLocal();
    updateExportUI();
  });
  $('va-mode-split').addEventListener('click', () => {
    vaState.exportMode = 'split';
    persistLocal();
    updateExportUI();
  });

  document.querySelectorAll('.va-export-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchExportTab(btn.dataset.vaTab));
  });

  $('va-btn-copy-script').addEventListener('click', async () => {
    const text = $('va-script-output').textContent || '';
    try {
      await navigator.clipboard.writeText(text);
      toast('PowerShell script copied', 'success');
    } catch {
      toast('Could not copy script to clipboard.', 'error');
    }
  });

  $('va-btn-download-ps1').addEventListener('click', () => {
    const text = $('va-script-output').textContent || '';
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `yourstats-export-${vaState.exportRes}-60fps.ps1`;
    a.click();
    URL.revokeObjectURL(url);
    toast('Downloaded PowerShell export script (.ps1)', 'success');
  });

  $('va-local-mp4').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) {
      loadLocalVideoFile(file);
    }
  });

  $('va-btn-render-mp4').addEventListener('click', async () => {
    if (vaState.isExportingMp4) return;
    if (!vaState.localFile) {
      toast('Please choose a local video file first.', 'error');
      return;
    }
    const selectedCuts = getCuts().filter(c => c.selected);
    if (!selectedCuts.length) {
      toast('Select at least one cut to export.', 'error');
      return;
    }

    vaState.isExportingMp4 = true;
    $('va-btn-render-mp4').disabled = true;
    $('va-render-progress-wrap').classList.remove('hidden');
    const barEl = $('va-render-progress-bar');
    const textEl = $('va-render-progress-text');

    try {
      const outputs = await exportLocalMp4Clips({
        file: vaState.localFile,
        cuts: selectedCuts,
        annotations: getAnnotations(),
        exportRes: vaState.exportRes,
        exportMode: vaState.exportMode,
        onProgress: ({ message, percent, rawProgress }) => {
          if (typeof percent === 'number') barEl.style.width = `${percent}%`;
          if (message) textEl.textContent = message;
          else if (typeof rawProgress === 'number') {
            textEl.textContent = `Encoding… ${Math.round(rawProgress * 100)}%`;
          }
        },
      });

      for (let i = 0; i < outputs.length; i++) {
        const item = outputs[i];
        const dlUrl = URL.createObjectURL(item.blob);
        const a = document.createElement('a');
        a.href = dlUrl;
        a.download = item.filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(dlUrl), 10000);
        if (i < outputs.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 250));
        }
      }
      toast(`Exported ${outputs.length} MP4 file${outputs.length > 1 ? 's' : ''}`, 'success');
    } catch (err) {
      textEl.textContent = `Export failed: ${err?.message || 'Unknown error'}`;
      toast(err?.message || 'MP4 export failed.', 'error');
    } finally {
      vaState.isExportingMp4 = false;
      $('va-btn-render-mp4').disabled = !vaState.localFile;
    }
  });

  $('va-import-json').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result));
        if (Array.isArray(data.cuts)) {
          setCuts(data.cuts);
          if (Array.isArray(data.annotations)) {
            setAnnotations(data.annotations);
          }
          persistLocal();
          renderCutList();
          renderTimelineMarkers();
          renderTelestratorOverlay();
          updateExportUI();
          toast(`Imported ${data.cuts.length} cuts`, 'success');
        } else {
          toast('Invalid JSON backup format.', 'error');
        }
      } catch {
        toast('Failed to read JSON file.', 'error');
      }
    };
    reader.readAsText(file);
  });

  const onKeyDown = (e) => {
    if (!document.getElementById('va-root')) return;
    const activeTag = document.activeElement?.tagName.toLowerCase() || '';
    if (activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select') return;
    if (vaState.viewMode !== 'active') return;
    if (!$('va-export-modal').classList.contains('hidden') || !$('va-edit-modal').classList.contains('hidden')) {
      if (e.key === 'Escape') {
        closeExportModal();
        closeEditModal();
      }
      return;
    }

    if (e.code === 'Space') {
      e.preventDefault();
      togglePlay();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      seekTo(vaState.currentTime - 5);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      seekTo(vaState.currentTime + 5);
    } else if (e.key.toLowerCase() === 'i') {
      e.preventDefault();
      $('va-btn-in').click();
    } else if (e.key.toLowerCase() === 'o') {
      e.preventDefault();
      $('va-btn-out').click();
    } else if (e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveNewCut();
    } else if (e.key.toLowerCase() === 'm') {
      e.preventDefault();
      vaState.isMuted = !vaState.isMuted;
      applyMuteState();
    } else if (e.key.toLowerCase() === 'a') {
      e.preventDefault();
      setAnnotateMode(!vaState.annotateMode);
    }
  };
  window.addEventListener('keydown', onKeyDown);

  // Telestrator Annotate toolbar & canvas pointer drawing
  $('va-btn-annotate')?.addEventListener('click', () => setAnnotateMode(!vaState.annotateMode));
  $('va-btn-ann-done')?.addEventListener('click', () => setAnnotateMode(false));

  $('va-annotate-bar')?.addEventListener('click', (e) => {
    const toolBtn = e.target.closest('[data-va-tool]');
    if (toolBtn) {
      vaState.annotateTool = toolBtn.dataset.vaTool;
      updateAnnotateToolbarUI();
      return;
    }
    const colorBtn = e.target.closest('[data-va-color]');
    if (colorBtn) {
      vaState.annotateColor = colorBtn.dataset.vaColor;
      updateAnnotateToolbarUI();
    }
  });

  $('va-ann-jersey')?.addEventListener('input', (e) => {
    vaState.annotateJersey = e.target.value.replace(/[^0-9]/g, '').slice(0, 3);
    e.target.value = vaState.annotateJersey;
  });

  const SIGN_TOOL_TYPES = new Set(['dribble', 'cut', 'pass', 'handoff', 'screen', 'box']);

  const syncDurationInput = (raw) => {
    const clamped = Math.min(60, Math.max(1, Math.round((Number(raw) || 4) * 2) / 2));
    vaState.annotateDuration = clamped;
    return clamped;
  };

  $('va-ann-dur')?.addEventListener('input', (e) => {
    if (e.target.value === '') return;
    syncDurationInput(e.target.value);
  });
  $('va-ann-dur')?.addEventListener('change', (e) => {
    const val = syncDurationInput(e.target.value);
    e.target.value = String(val);
  });

  $('va-btn-ann-freeze')?.addEventListener('click', () => {
    if (!vaState.videoKey) return;
    pausePlaybackNow();
    const freezeTime = Math.max(0, Math.floor(vaState.currentTime * 100) / 100);
    const dur = syncDurationInput($('va-ann-dur')?.value ?? vaState.annotateDuration);
    if ($('va-ann-dur')) $('va-ann-dur').value = String(dur);
    const freezeAnn = {
      id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type: 'freeze',
      color: '#38bdf8',
      startTime: freezeTime,
      endTime: freezeTime,
      freezeDuration: dur,
    };
    const updatedAnns = getAnnotations().map((a) => {
      if (!SIGN_TOOL_TYPES.has(a.type)) return a;
      if (Math.abs((Number(a.startTime) || 0) - freezeTime) <= 0.5) {
        const maxEnd = vaState.duration > 0 ? vaState.duration : (Number(a.startTime) || 0) + dur;
        return {
          ...a,
          endTime: Math.min(maxEnd, Math.round(((Number(a.startTime) || 0) + dur) * 100) / 100),
        };
      }
      return a;
    });
    setAnnotations([...updatedAnns, freezeAnn]);
    persistLocal();
    renderCutList();
    renderTelestratorOverlay();
    toast(`Freeze frame added (${dur}s at ${fmtTime(freezeTime)})`, 'success');
  });

  let trackAbortController = null;

  $('va-btn-ann-track')?.addEventListener('click', async () => {
    if (vaState.isTracking) {
      trackAbortController?.abort();
      return;
    }
    if (!vaState.localFile) {
      toast('Auto-Track is only available for Local Video files.', 'error');
      return;
    }
    const targetAnn = getAnnotations().find(a => a.id === vaState.selectedAnnId && a.type === 'circle');
    if (!targetAnn) {
      toast('Select or draw a Player Circle first.', 'info');
      return;
    }
    const videoEl = $('va-local-video');
    if (!videoEl || !videoEl.duration) {
      toast('Local video is not ready yet.', 'error');
      return;
    }

    const startT = Math.max(0, Math.floor(vaState.currentTime * 100) / 100);
    const startPos = getCirclePositionAtTime(targetAnn, startT);
    const trackDuration = Math.max(1, Number(vaState.annotateDuration) || 4);

    vaState.isTracking = true;
    trackAbortController = new AbortController();
    const trackBtn = $('va-btn-ann-track');
    if (trackBtn) trackBtn.textContent = 'AI Init...';
    updateAnnotateToolbarUI();

    // Preserve keyframes before `startT` and replace from `startT` onward ("Re-Track from Here").
    setAnnotations(getAnnotations().map(a =>
      (a.id === targetAnn.id ? replaceCircleKeyframesFrom(a, startT, []) : a),
    ));

    const applyTrackedKeyframe = (kf) => {
      setAnnotations(getAnnotations().map(a =>
        (a.id === targetAnn.id ? upsertCircleKeyframe(a, kf.t, kf.x, kf.y) : a),
      ));
      renderTelestratorOverlay();
    };

    try {
      const aiResult = await trackLocalPlayerWithAI({
        videoEl,
        startX: startPos.x,
        startY: startPos.y,
        startTime: startT,
        maxDurationSec: trackDuration,
        stepSec: 0.07,
        signal: trackAbortController.signal,
        onModelProgress: (progress) => {
          if (!trackBtn || !vaState.isTracking || progress?.fromCache) return;
          trackBtn.textContent = progress?.ratio != null
            ? `AI ${Math.round(progress.ratio * 100)}%`
            : 'AI Load...';
        },
        onKeyframe: applyTrackedKeyframe,
        onProgress: (ratio) => {
          const pct = Math.round((Number(ratio) || 0) * 100);
          if (trackBtn && vaState.isTracking) trackBtn.textContent = `Stop ${pct}%`;
        },
      });
      setAnnotations(getAnnotations().map(a =>
        (a.id === targetAnn.id ? replaceCircleKeyframesFrom(a, startT, aiResult.keyframes) : a),
      ));
      renderTelestratorOverlay();
      persistLocal();
      renderCutList();
      const modeLabel = (aiResult.provider || 'wasm').toUpperCase();
      if (aiResult.trackedCount <= 1) {
        toast(`AI locked start position only (${modeLabel}). Try placing the circle directly under the player's feet.`, 'info');
      } else {
        toast(`AI tracked ${aiResult.trackedCount} keyframes (${modeLabel}). Drag any point to adjust.`, 'success');
      }
    } catch (aiErr) {
      if (aiErr?.name === 'AbortError') {
        persistLocal();
        renderCutList();
        toast('Auto-Track stopped. Partial keyframes saved.', 'info');
      } else {
        console.warn('[Auto-Track AI fallback]', aiErr);
        try {
          const reason = aiErr?.message ? ` (${aiErr.message})` : '';
          toast(`AI tracker unavailable${reason}; switching to basic pixel tracking.`, 'info');
          if (trackBtn && vaState.isTracking) trackBtn.textContent = 'Stop 0%';
          const kfs = await trackLocalPlayer({
            videoEl,
            startX: startPos.x,
            startY: startPos.y,
            startTime: startT,
            maxDurationSec: trackDuration,
            stepSec: 0.2,
            signal: trackAbortController.signal,
            onKeyframe: applyTrackedKeyframe,
            onProgress: (pct) => {
              if (trackBtn && vaState.isTracking) trackBtn.textContent = `Stop ${pct}%`;
            },
          });
          persistLocal();
          renderCutList();
          toast(`Tracked ${kfs.length} keyframes (basic). Drag any point to adjust.`, 'success');
        } catch (fallbackErr) {
          if (fallbackErr?.name === 'AbortError') {
            persistLocal();
            renderCutList();
            toast('Auto-Track stopped. Partial keyframes saved.', 'info');
          } else {
            toast(fallbackErr?.message || aiErr?.message || 'Auto-Track failed.', 'error');
          }
        }
      }
    } finally {
      vaState.isTracking = false;
      trackAbortController = null;
      vaState.annotateTool = 'select';
      seekTo(startT);
      updateAnnotateToolbarUI();
      renderTelestratorOverlay();
    }
  });

  $('va-btn-ann-undo')?.addEventListener('click', () => {
    const list = getAnnotations();
    if (!list.length) return;
    const removed = list[list.length - 1];
    if (vaState.selectedAnnId === removed.id) vaState.selectedAnnId = null;
    setAnnotations(list.slice(0, -1));
    persistLocal();
    updateAnnotateToolbarUI();
    renderTelestratorOverlay();
    renderCutList();
    toast('Removed last annotation', 'info');
  });

  $('va-btn-ann-delete')?.addEventListener('click', () => {
    if (!vaState.selectedAnnId) return;
    setAnnotations(getAnnotations().filter(a => a.id !== vaState.selectedAnnId));
    vaState.selectedAnnId = null;
    persistLocal();
    updateAnnotateToolbarUI();
    renderTelestratorOverlay();
    renderCutList();
    toast('Deleted selected annotation', 'info');
  });

  $('va-btn-ann-clear')?.addEventListener('click', () => {
    const list = getAnnotations();
    if (!list.length) return;
    vaState.selectedAnnId = null;
    setAnnotations([]);
    persistLocal();
    updateAnnotateToolbarUI();
    renderTelestratorOverlay();
    renderCutList();
    toast('Cleared all annotations for this video', 'info');
  });

  const svgOverlayEl = $('va-telestrator-svg');
  let drawStartPct = null;
  let activeHandleDrag = null; // { annId, handle: 'center' | 'p1' | 'p2' | 'curve' }

  const getSvgPctPoint = (evt) => {
    const rect = svgOverlayEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: 0, y: 0 };
    const x = Math.max(0, Math.min(100, ((evt.clientX - rect.left) / rect.width) * 100));
    const y = Math.max(0, Math.min(100, ((evt.clientY - rect.top) / rect.height) * 100));
    return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
  };

  svgOverlayEl?.addEventListener('pointerdown', (e) => {
    if (!vaState.annotateMode || !vaState.videoKey) return;
    if (e.button !== 0) return;
    e.preventDefault();
    svgOverlayEl.setPointerCapture?.(e.pointerId);
    const pt = getSvgPctPoint(e);

    // 1. Check if user grabbed an edit handle on the currently selected annotation
    const handleEl = e.target.closest?.('[data-va-handle]');
    if (handleEl && vaState.selectedAnnId) {
      activeHandleDrag = { annId: vaState.selectedAnnId, handle: handleEl.dataset.vaHandle };
      return;
    }

    // 2. If Select tool is active, hit-test existing annotations
    if (vaState.annotateTool === 'select') {
      const hit = hitTestAnnotation(getAnnotations(), pt.x, pt.y, vaState.currentTime);
      vaState.selectedAnnId = hit ? hit.id : null;
      updateAnnotateToolbarUI();
      if (hit && hit.type === 'circle') {
        activeHandleDrag = { annId: hit.id, handle: 'center' };
      }
      renderTelestratorOverlay();
      return;
    }

    // 3. Otherwise start drawing a new annotation
    drawStartPct = pt;
    const startTime = Math.max(0, Math.floor(vaState.currentTime * 100) / 100);
    const nearbyFreeze = SIGN_TOOL_TYPES.has(vaState.annotateTool)
      ? getAnnotations().find(a => a.type === 'freeze' && Math.abs((Number(a.startTime) || 0) - startTime) <= 0.5)
      : null;
    const effectiveDur = nearbyFreeze
      ? Math.max(1, Number(nearbyFreeze.freezeDuration) || vaState.annotateDuration)
      : vaState.annotateDuration;
    const maxEnd = vaState.duration > 0 ? vaState.duration : startTime + effectiveDur;
    const endTime = Math.min(maxEnd, Math.round((startTime + effectiveDur) * 100) / 100);

    if (vaState.annotateTool === 'circle') {
      previewAnnotation = {
        id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: 'circle',
        color: vaState.annotateColor,
        jersey: vaState.annotateJersey,
        startTime,
        endTime,
        x: pt.x,
        y: pt.y,
        rx: 2.8,
        ry: 1.9,
      };
    } else {
      previewAnnotation = {
        id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: vaState.annotateTool,
        color: vaState.annotateColor,
        startTime,
        endTime,
        x1: pt.x,
        y1: pt.y,
        x2: pt.x,
        y2: pt.y,
      };
    }
    renderTelestratorOverlay();
  });

  svgOverlayEl?.addEventListener('pointermove', (e) => {
    if (activeHandleDrag) {
      const pt = getSvgPctPoint(e);
      const { annId, handle } = activeHandleDrag;
      const next = getAnnotations().map((ann) => {
        if (ann.id !== annId) return ann;
        if (handle === 'center' && ann.type === 'circle') {
          const hasKfs = Array.isArray(ann.keyframes) && ann.keyframes.length > 0;
          if (hasKfs || Math.abs(vaState.currentTime - (Number(ann.startTime) || 0)) >= 0.2) {
            return upsertCircleKeyframe(ann, vaState.currentTime, pt.x, pt.y);
          }
          return { ...ann, x: pt.x, y: pt.y };
        }
        if (handle === 'p1') return { ...ann, x1: pt.x, y1: pt.y };
        if (handle === 'p2') return { ...ann, x2: pt.x, y2: pt.y };
        if (handle === 'curve') return { ...ann, cx: pt.x, cy: pt.y };
        return ann;
      });
      setAnnotations(next);
      renderTelestratorOverlay();
      return;
    }

    if (!drawStartPct || !previewAnnotation) return;
    const pt = getSvgPctPoint(e);
    if (previewAnnotation.type === 'circle') {
      const dist = Math.hypot(pt.x - drawStartPct.x, pt.y - drawStartPct.y);
      if (dist > 1) {
        previewAnnotation.rx = Math.max(2.0, Math.min(12, Math.abs(pt.x - drawStartPct.x)));
        previewAnnotation.ry = Math.max(1.3, Math.min(8, previewAnnotation.rx * 0.65));
      }
    } else {
      previewAnnotation.x2 = pt.x;
      previewAnnotation.y2 = pt.y;
    }
    renderTelestratorOverlay();
  });

  const finishAnnotationDraw = () => {
    if (activeHandleDrag) {
      activeHandleDrag = null;
      persistLocal();
      renderCutList();
      renderTelestratorOverlay();
      return;
    }
    if (!drawStartPct || !previewAnnotation) return;
    const committed = previewAnnotation;
    drawStartPct = null;
    previewAnnotation = null;
    const isValidLine =
      committed.type === 'circle' ||
      Math.hypot((committed.x2 || 0) - (committed.x1 || 0), (committed.y2 || 0) - (committed.y1 || 0)) >= 1.5;

    if (isValidLine) {
      vaState.selectedAnnId = committed.id;
      setAnnotations([...getAnnotations(), committed]);
      persistLocal();
      updateAnnotateToolbarUI();
      renderCutList();
    }
    renderTelestratorOverlay();
  };

  svgOverlayEl?.addEventListener('pointerup', finishAnnotationDraw);
  svgOverlayEl?.addEventListener('pointercancel', () => {
    activeHandleDrag = null;
    drawStartPct = null;
    previewAnnotation = null;
    renderTelestratorOverlay();
  });

  _cleanupActiveView = () => {
    trackAbortController?.abort();
    if (rafId !== null) cancelAnimationFrame(rafId);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    window.removeEventListener('keydown', onKeyDown);
    if (vaState.localObjectUrl) {
      URL.revokeObjectURL(vaState.localObjectUrl);
      vaState.localObjectUrl = null;
    }
    if (ytPlayer && typeof ytPlayer.destroy === 'function') {
      try { ytPlayer.destroy(); } catch { /* ignore */ }
    }
  };

  // Initial render: always start empty until user loads a video or selects from history
  setViewMode('empty');
  renderTimelineTicks();
  renderTimelineMarkers();
  renderCutList();
  updateRangeUI();
  updateTimeUI();
  rafId = requestAnimationFrame(tick);
}
