// ============================================================
// VIDEO ANALYSIS — LOCAL INDEXEDDB STORAGE & FILE HANDLES
// ============================================================
import { idbGet, idbSet } from '../../shared/db/index.js';
import { IDB_VIDEO_HANDLES_KEY, IDB_VIDEO_KEY } from './constants.js';

/** Load persisted cuts, annotations, and history from IndexedDB, migrating legacy keys. */
export async function loadVideoAnalysisStore() {
  const stored = (await idbGet(IDB_VIDEO_KEY)) || {};
  const cutsByVideo = stored.cutsByVideo && typeof stored.cutsByVideo === 'object' ? { ...stored.cutsByVideo } : {};
  const annotationsByVideo = stored.annotationsByVideo && typeof stored.annotationsByVideo === 'object' ? { ...stored.annotationsByVideo } : {};
  const calibrationsByVideo = stored.calibrationsByVideo && typeof stored.calibrationsByVideo === 'object' ? { ...stored.calibrationsByVideo } : {};
  const linkedMatchByVideo = stored.linkedMatchByVideo && typeof stored.linkedMatchByVideo === 'object' ? { ...stored.linkedMatchByVideo } : {};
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

  return {
    exportRes: stored.exportRes === '720p' ? '720p' : '1080p',
    exportMode: stored.exportMode === 'split' ? 'split' : 'merge',
    cutsByVideo,
    annotationsByVideo,
    calibrationsByVideo,
    linkedMatchByVideo,
    history,
  };
}

/** Upsert the currently loaded video into vaState.history and refresh the counter badge. */
export function upsertCurrentHistory(vaState) {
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

/** Persist Video Analysis state locally to IndexedDB (0 bytes on Supabase). */
export function persistLocal(vaState) {
  upsertCurrentHistory(vaState);
  idbSet(IDB_VIDEO_KEY, {
    exportRes: vaState.exportRes,
    exportMode: vaState.exportMode,
    cutsByVideo: vaState.cutsByVideo,
    annotationsByVideo: vaState.annotationsByVideo,
    calibrationsByVideo: vaState.calibrationsByVideo || {},
    linkedMatchByVideo: vaState.linkedMatchByVideo || {},
    history: vaState.history,
  });
}

/** Store a FileSystemFileHandle in IndexedDB for reopening local videos without re-browsing. */
export async function saveLocalFileHandle(key, handle) {
  if (!key || !handle) return;
  try {
    const handles = (await idbGet(IDB_VIDEO_HANDLES_KEY)) || {};
    handles[key] = handle;
    await idbSet(IDB_VIDEO_HANDLES_KEY, handles);
  } catch { /* ignore if browser cannot clone FileSystemFileHandle */ }
}

/** Retrieve a saved FileSystemFileHandle from IndexedDB. */
export async function getLocalFileHandle(key) {
  if (!key) return null;
  try {
    const handles = (await idbGet(IDB_VIDEO_HANDLES_KEY)) || {};
    return handles[key] || null;
  } catch {
    return null;
  }
}

/** Remove a saved FileSystemFileHandle from IndexedDB. */
export async function deleteLocalFileHandle(key) {
  if (!key) return;
  try {
    const handles = (await idbGet(IDB_VIDEO_HANDLES_KEY)) || {};
    if (handles[key]) {
      delete handles[key];
      await idbSet(IDB_VIDEO_HANDLES_KEY, handles);
    }
  } catch { /* ignore */ }
}
