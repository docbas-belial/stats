import { SCHEMA_VERSION } from '../config/constants.js';
import { state } from '../config/state.js';
import {
  _initSupabase,
  _loadFromStorage,
  _pullAll,
  _bgSync,
  _scheduleFlush,
  isSupabaseEnabled,
  getMem,
  getSetting,
  setSetting,
} from './db.js';
import { buildNav, initHistory, navigate, parseLocationHash, updateStatusBar } from './ui.js';
import { autoMergeObviousDuplicates } from '../services/merge.js';

const AUTO_SYNC_INTERVAL_MS = 30 * 60 * 1000;

function triggerCompetitionAutoSync() {
  import('../views/system/sync.js')
    .then(m => m.autoSyncOngoingCompetitions?.())
    .catch(e => console.warn('[BSM] Auto-sync ongoing skipped:', e));
}

function getShareTokenFromLocation() {
  const params = new URLSearchParams(window.location.search);
  const queryToken = params.get('share');
  if (queryToken) return queryToken.trim();
  const hashMatch = window.location.hash.match(/^#share\/([a-zA-Z0-9_-]+)$/);
  return hashMatch ? hashMatch[1] : null;
}

// ============================================================
// INIT
// ============================================================
export async function initApp() {
  const shareToken = getShareTokenFromLocation();
  if (shareToken) {
    const dbInit = document.getElementById('db-init');
    const appEl = document.getElementById('app');
    if (dbInit) dbInit.style.display = 'none';
    if (appEl) appEl.style.display = 'none';
    const { renderSharedPlayerReport } = await import('../views/public/share-player.js');
    await renderSharedPlayerReport(shareToken);
    return;
  }

  const progressEl = document.getElementById('init-progress');
  const statusEl   = document.getElementById('init-status');

  const setProgress = (pct, msg) => {
    if (progressEl) progressEl.style.width = pct + '%';
    if (statusEl)   statusEl.textContent = msg;
  };

  try {
    setProgress(20, 'Loading local cache…');

    // 1) Muat cache lokal dulu (instan dari IndexedDB / localStorage)
    let hadData = await _loadFromStorage();
    let pullOk = true;

    // 2) Jika cache kosong, baru init Supabase & tarik data sebelum membuka UI
    if (!hadData) {
      setProgress(35, 'Connecting to cloud…');
      await _initSupabase();
      if (isSupabaseEnabled()) {
        setProgress(50, 'Downloading data…');
        pullOk = await _pullAll();
        hadData = Object.keys(getMem().players).length > 0;
      }
    }
    const useSupabase = isSupabaseEnabled();
    // Jangan tulis nilai default kalau belum bisa membaca server (hindari menimpa data asli)
    const safeToInit = !useSupabase || hadData || pullOk;

    setProgress(75, 'Checking settings…');
    if (safeToInit) {
      const teamName = await getSetting('team_name');
      if (!teamName) await setSetting('team_name', 'My Team');
      if ((await getSetting('schema_version')) !== SCHEMA_VERSION) await setSetting('schema_version', SCHEMA_VERSION);
      if ((await getSetting('app_version')) !== '1.0.0') await setSetting('app_version', '1.0.0');
    }

    setProgress(100, 'Ready!');
    state.dbReady = true;

    document.getElementById('db-init').style.display = 'none';
    document.getElementById('app').style.display     = 'flex';

    const initialRoute = parseLocationHash();
    if (initialRoute.pageId === 'boxscore') {
      state.bsView = initialRoute.bsView;
      state.selectedMatchId = initialRoute.selectedMatchId;
    }
    initHistory();
    buildNav();
    await navigate(initialRoute.pageId, { historyMode: 'replace' });
    await updateStatusBar();

    if (typeof autoMergeObviousDuplicates === 'function') {
      autoMergeObviousDuplicates().catch(e => console.warn('[BSM] Auto-merge skipped:', e));
    }

    // 3) Init & sync Supabase di latar belakang setelah UI tampil
    _initSupabase().then(() => {
      if (isSupabaseEnabled()) {
        updateStatusBar();
        _bgSync();
      }
    });

    // 4) Auto-check ringan kompetisi Genius Sports yang masih Ongoing
    //    (startup + online + every 30 minutes, throttled by the same cooldown)
    triggerCompetitionAutoSync();
    setInterval(() => {
      if (navigator.onLine) triggerCompetitionAutoSync();
    }, AUTO_SYNC_INTERVAL_MS);

  } catch (err) {
    console.error('[BSM] Init error:', err);
    if (statusEl) statusEl.textContent = 'Error — ' + err.message;
    if (progressEl) progressEl.style.background = 'var(--accent-danger)';
    setTimeout(async () => {
      state.dbReady = true;
      document.getElementById('db-init').style.display = 'none';
      document.getElementById('app').style.display     = 'flex';
      const initialRoute = parseLocationHash();
      if (initialRoute.pageId === 'boxscore') {
        state.bsView = initialRoute.bsView;
        state.selectedMatchId = initialRoute.selectedMatchId;
      }
      initHistory();
      buildNav();
      await navigate(initialRoute.pageId, { historyMode: 'replace' });
    }, 800);
  }
}

// ---- Listen for online/offline ----
window.addEventListener('online', () => {
  updateStatusBar();
  _bgSync();
  _scheduleFlush(0);
  triggerCompetitionAutoSync();
});
window.addEventListener('offline', () => { updateStatusBar(); });

// ---- Boot ----
if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', () => initApp());
} else {
  initApp();
}
