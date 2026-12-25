// ============================================================
// VIDEO ANALYSIS — PLAYER, PLAYBACK LOOP & HISTORY CONTROLLER
// ============================================================
import { idbSet } from '../../shared/db/index.js';
import { iconClock, iconPlay, iconTrash } from '../../shared/ui/icons.js';
import { escapeHtml, toast } from '../../shared/ui/ui.js';
import { IDB_VIDEO_KEY, fmtTime, formatHistoryDate, parseYouTubeId } from './constants.js';
import { deleteLocalFileHandle, getLocalFileHandle, saveLocalFileHandle } from './storage.js';

/** Create video playback, YouTube/Local loader, freeze-frame loop, and history controller. */
export function createPlayerController(ctx) {
  const { $, state: vaState, getCuts, getAnnotations, persistLocal } = ctx;

  let ytPlayer = null;
  let rafId = null;
  let lastFrameTs = null;
  let seekLockUntil = 0;
  let activeFreezeState = null; // { id, untilMs }
  let lastFreezeTriggeredId = null;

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

  function getLiveCurrentTime() {
    if (performance.now() < seekLockUntil) return vaState.currentTime;
    if (vaState.localFile) {
      const videoEl = $('va-local-video');
      return videoEl ? (videoEl.currentTime || 0) : vaState.currentTime;
    }
    if (vaState.youtubeId && ytPlayer && typeof ytPlayer.getCurrentTime === 'function') {
      return ytPlayer.getCurrentTime() || 0;
    }
    return vaState.currentTime;
  }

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
    ctx.updateTimeUI?.();
    ctx.highlightActiveCutByTime?.();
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
    ctx.updateActiveClipChip?.(cut);
    ctx.renderCutList?.();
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
      'error',
    );
  }

  function syncYTDuration(player) {
    const dur = player && typeof player.getDuration === 'function' ? player.getDuration() : 0;
    if (dur && dur > 0 && Math.abs(dur - vaState.duration) > 0.5) {
      vaState.duration = dur;
      $('va-time-tot').textContent = fmtTime(dur);
      ctx.renderTimelineTicks?.();
      ctx.renderTimelineMarkers?.();
      ctx.updateRangeUI?.();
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
    ctx.updateRangeUI?.();
    updatePlayButtonUI();
    ctx.renderTimelineTicks?.();
    ctx.renderTimelineMarkers?.();
    ctx.renderCutList?.();
    toast(`Loaded local video: ${file.name}`, 'success');
  }

  function loadYouTubeVideo(videoId) {
    hideYouTubeErrorOverlay();
    vaState.inPoint = null;
    vaState.outPoint = null;
    ctx.updateRangeUI?.();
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

    ctx.renderTimelineTicks?.();
    ctx.renderTimelineMarkers?.();
    ctx.renderCutList?.();
    persistLocal();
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
    ctx.setAnnotateMode?.(false);
    ctx.updateRangeUI?.();
    updatePlayButtonUI();
    ctx.renderTimelineTicks?.();
    ctx.renderTimelineMarkers?.();
    ctx.renderCutList?.();
    ctx.renderTelestratorOverlay?.();
    toast(`Restored ${(vaState.cutsByVideo[entry.videoKey] || []).length} clips. Click Re-open to load video.`, 'info');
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
        ctx.updateActiveClipChip?.(next);
        ctx.renderCutList?.();
        return;
      }
    }

    pausePlaybackNow();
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
    const ft = Math.max(0, Number(hit.startTime) || 0);
    const durMs = Math.max(1000, (Number(hit.freezeDuration) || 3) * 1000);
    pausePlaybackNow();
    vaState.currentTime = ft;
    if (vaState.localFile) {
      const videoEl = $('va-local-video');
      if (videoEl && Math.abs((videoEl.currentTime || 0) - ft) > 0.02) {
        videoEl.currentTime = ft;
      }
    }
    ctx.updateTimeUI?.();
    ctx.renderTelestratorOverlay?.();
    activeFreezeState = { id: hit.id, untilMs: performance.now() + durMs };
    const chip = document.getElementById('va-freeze-chip');
    const chipText = document.getElementById('va-freeze-chip-text');
    if (chip && chipText) {
      chip.classList.remove('hidden');
      chipText.textContent = `FREEZE ${(durMs / 1000).toFixed(1)}s`;
    }
    return true;
  }

  function syncStreamClock(live) {
    const dragging = ctx.isDraggingTimeline?.() ?? false;
    if (!vaState.isPlaying && (dragging || Math.abs(live - vaState.currentTime) <= 0.2)) return;
    const prevT = vaState.currentTime;
    vaState.currentTime = live;
    ctx.updateTimeUI?.();
    if (vaState.isPlaying && !checkFreezeFrames(prevT, live)) {
      checkClipAutoStopAndNext();
    }
    ctx.highlightActiveCutByTime?.();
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
          syncStreamClock(videoEl.currentTime || 0);
        }
      } else if (vaState.youtubeId && ytPlayer && typeof ytPlayer.getCurrentTime === 'function') {
        if (performance.now() >= seekLockUntil) {
          syncStreamClock(ytPlayer.getCurrentTime() || 0);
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
          ctx.updateTimeUI?.();
          if (!checkFreezeFrames(prevT, vaState.currentTime)) checkClipAutoStopAndNext();
          ctx.highlightActiveCutByTime?.();
        }
        lastFrameTs = now;
      } else {
        lastFrameTs = null;
      }
    }
    rafId = requestAnimationFrame(tick);
  }

  function startLoop() {
    rafId = requestAnimationFrame(tick);
  }

  function bindEvents() {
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
        ctx.renderTimelineTicks?.();
        ctx.renderTimelineMarkers?.();
        ctx.updateRangeUI?.();
      }
    });
    localVideoEl.addEventListener('ended', () => {
      vaState.isPlaying = false;
      updatePlayButtonUI();
    });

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

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (vaState.localObjectUrl) {
        URL.revokeObjectURL(vaState.localObjectUrl);
        vaState.localObjectUrl = null;
      }
      if (ytPlayer && typeof ytPlayer.destroy === 'function') {
        try { ytPlayer.destroy(); } catch { /* ignore */ }
      }
    };
  }

  return {
    setViewMode,
    applyMuteState,
    getLiveCurrentTime,
    clearFreezeHold,
    getActiveFreezeId: () => activeFreezeState?.id || null,
    seekTo,
    togglePlay,
    playCut,
    pausePlaybackNow,
    loadLocalVideoFile,
    loadYouTubeVideo,
    startLoop,
    bindEvents,
  };
}
