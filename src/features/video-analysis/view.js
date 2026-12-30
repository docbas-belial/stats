// ============================================================
// VIDEO ANALYSIS VIEW — ENTRY & CONTROLLER WIRING
// ============================================================
import { TELESTRATOR_COLORS } from './video-telestrator.js';
import { createCourtController } from './court-calibration.js';
import { createExportController } from './export.js';
import { createPlayerController } from './player.js';
import { loadVideoAnalysisStore, persistLocal } from './storage.js';
import { createTelestratorController } from './telestrator.js';
import { buildVideoAnalysisHTML } from './template.js';
import { createTimelineController } from './timeline.js';

let _cleanupActiveView = null;
let _renderGeneration = 0;

/** Clean up active Video Analysis listeners, loops, and media resources. */
export function cleanupVideoAnalysis() {
  _renderGeneration += 1;
  if (_cleanupActiveView) {
    _cleanupActiveView();
    _cleanupActiveView = null;
  }
}

/**
 * Render the Video Analysis studio view inside targetEl or #content.
 * @param {HTMLElement | null} [targetEl]
 */
export async function renderVideoAnalysis(targetEl = null) {
  cleanupVideoAnalysis();
  const gen = _renderGeneration;

  const content = targetEl || document.getElementById('content');
  if (!content) return;
  const topbarActions = document.getElementById('topbar-actions');
  if (topbarActions) topbarActions.innerHTML = '';

  const store = await loadVideoAnalysisStore();
  if (gen !== _renderGeneration || !content.isConnected) return;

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
    exportRes: store.exportRes,
    exportMode: store.exportMode,
    annotateMode: false,
    annotateTool: 'circle',
    annotateColor: TELESTRATOR_COLORS[0].id,
    annotateDuration: 4,
    annotateJersey: '',
    annotateName: '',
    annotateRole: 'offense',
    annotateText: '',
    selectedAnnId: null,
    isTracking: false,
    courtMode: false,
    showMinimap: false,
    cutsByVideo: store.cutsByVideo,
    annotationsByVideo: store.annotationsByVideo,
    calibrationsByVideo: store.calibrationsByVideo,
    linkedMatchByVideo: store.linkedMatchByVideo,
    history: store.history,
  };

  content.innerHTML = buildVideoAnalysisHTML(vaState);

  const $ = id => document.getElementById(id);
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

  const ctx = {
    $,
    state: vaState,
    getCuts,
    setCuts,
    getAnnotations,
    setAnnotations,
    persistLocal: () => persistLocal(vaState),
  };

  const timeline = createTimelineController(ctx);
  const player = createPlayerController(ctx);
  const telestrator = createTelestratorController(ctx);
  const court = createCourtController(ctx);
  const exporter = createExportController(ctx);

  Object.assign(ctx, {
    isDraggingTimeline: timeline.isDraggingTimeline,
    updateTimeUI: timeline.updateTimeUI,
    updateRangeUI: timeline.updateRangeUI,
    updateActiveClipChip: timeline.updateActiveClipChip,
    highlightActiveCutByTime: timeline.highlightActiveCutByTime,
    renderTimelineTicks: timeline.renderTimelineTicks,
    renderTimelineMarkers: timeline.renderTimelineMarkers,
    renderCutList: timeline.renderCutList,
    setViewMode: player.setViewMode,
    getLiveCurrentTime: player.getLiveCurrentTime,
    clearFreezeHold: player.clearFreezeHold,
    getActiveFreezeId: player.getActiveFreezeId,
    seekTo: player.seekTo,
    togglePlay: player.togglePlay,
    playCut: player.playCut,
    pausePlaybackNow: player.pausePlaybackNow,
    loadLocalVideoFile: player.loadLocalVideoFile,
    loadYouTubeVideo: player.loadYouTubeVideo,
    renderTelestratorOverlay: telestrator.renderTelestratorOverlay,
    updateAnnotateToolbarUI: telestrator.updateAnnotateToolbarUI,
    setAnnotateMode: telestrator.setAnnotateMode,
    renderCourtOverlay: court.renderCourtOverlay,
    updateCourtToolbarUI: court.updateCourtToolbarUI,
    setCourtMode: court.setCourtMode,
    getCalibration: court.getCalibration,
    updateExportUI: exporter.updateExportUI,
  });

  const cleanupTimeline = timeline.bindEvents();
  const cleanupPlayer = player.bindEvents();
  const cleanupTelestrator = telestrator.bindEvents();
  const cleanupCourt = court.bindEvents();
  exporter.bindEvents();

  const onKeyDown = (e) => {
    if (!document.getElementById('va-root')) return;
    const activeTag = document.activeElement?.tagName.toLowerCase() || '';
    if (activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select') return;
    if (vaState.viewMode !== 'active') return;
    if (!$('va-export-modal').classList.contains('hidden') || !$('va-edit-modal').classList.contains('hidden')) {
      if (e.key === 'Escape') {
        exporter.closeExportModal();
        timeline.closeEditModal();
      }
      return;
    }

    if (e.key === 'Escape' && vaState.courtMode) {
      court.setCourtMode(false);
      return;
    }

    if (e.code === 'Space') {
      e.preventDefault();
      player.togglePlay();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      player.seekTo(vaState.currentTime - 5);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      player.seekTo(vaState.currentTime + 5);
    } else if (e.key.toLowerCase() === 'i') {
      e.preventDefault();
      $('va-btn-in').click();
    } else if (e.key.toLowerCase() === 'o') {
      e.preventDefault();
      $('va-btn-out').click();
    } else if (e.key.toLowerCase() === 's') {
      e.preventDefault();
      timeline.saveNewCut();
    } else if (e.key.toLowerCase() === 'm') {
      e.preventDefault();
      vaState.isMuted = !vaState.isMuted;
      player.applyMuteState();
    } else if (e.key.toLowerCase() === 'a') {
      e.preventDefault();
      telestrator.setAnnotateMode(!vaState.annotateMode);
    }
  };
  window.addEventListener('keydown', onKeyDown);

  _cleanupActiveView = () => {
    window.removeEventListener('keydown', onKeyDown);
    cleanupCourt?.();
    cleanupTelestrator?.();
    cleanupTimeline?.();
    cleanupPlayer?.();
  };

  // Initial render: always start empty until user loads a video or selects from history
  player.setViewMode('empty');
  timeline.renderTimelineTicks();
  timeline.renderTimelineMarkers();
  timeline.renderCutList();
  timeline.updateRangeUI();
  timeline.updateTimeUI();
  player.startLoop();
}

export * from './constants.js';
