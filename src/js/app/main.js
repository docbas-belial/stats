import { SCHEMA_VERSION } from '../shared/config/constants.js';
import { state } from '../shared/config/state.js';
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
} from '../shared/db/index.js';
import { canWriteData, getAuthSession, getUserRole, isAdminRole, signOutUser } from './auth.js';
import { buildNav, initHistory, navigate, parseLocationHash } from './router.js';
import { toast, updateStatusBar } from '../shared/ui/ui.js';

const AUTO_SYNC_INTERVAL_MS = 30 * 60 * 1000;
let _bootstrapped = false;

/** Schedule non-critical startup work after first paint/idle to reduce TBT. */
function runWhenIdle(fn, timeout = 1500) {
  if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(() => fn(), { timeout });
  } else {
    setTimeout(fn, 250);
  }
}

function showUserBadge(user) {
  const row = document.getElementById('auth-user-row');
  const emailEl = document.getElementById('auth-user-email');
  const roleEl = document.getElementById('auth-user-role');
  const role = getUserRole(user);
  state.userRole = role;
  if (!row || !emailEl) return;
  if (user?.email) {
    emailEl.textContent = user.email;
    emailEl.title = user.email;
    if (roleEl) {
      roleEl.textContent = role === 'admin' ? 'Admin' : 'User';
      roleEl.className = role === 'admin'
        ? 'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide bg-amber-court/20 text-amber-court'
        : 'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide bg-slate-700/80 text-slate-300';
    }
    row.classList.remove('hidden');
    row.classList.add('flex');
  } else {
    row.classList.add('hidden');
    row.classList.remove('flex');
  }
}

async function showLoginGate() {
  const dbInit = document.getElementById('db-init');
  const appEl = document.getElementById('app');
  const authEl = document.getElementById('auth-screen');
  if (dbInit) dbInit.style.display = 'none';
  if (appEl) appEl.style.display = 'none';
  if (!authEl) return;
  authEl.classList.remove('hidden');
  const { renderLoginScreen } = await import('./login.js');
  renderLoginScreen(authEl, {
    onSuccess: async (user) => {
      authEl.classList.add('hidden');
      authEl.innerHTML = '';
      if (dbInit) dbInit.style.display = 'flex';
      showUserBadge(user);
      await bootAuthenticatedApp();
    },
  });
}

export async function signOutApp() {
  try {
    await signOutUser();
    showUserBadge(null);
    await showLoginGate();
    toast('Signed out', 'info');
  } catch (err) {
    toast(err?.message || 'Failed to sign out', 'error');
  }
}
if (typeof window !== 'undefined') window.signOutApp = signOutApp;

function triggerCompetitionAutoSync() {
  if (!isAdminRole()) return;
  import('../features/sync-export/sync/index.js')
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
    const { renderSharedPlayerReport } = await import('../features/players/share-player.js');
    await renderSharedPlayerReport(shareToken);
    return;
  }

  const storagePromise = _loadFromStorage();

  try {
    await _initSupabase();
    if (isSupabaseEnabled()) {
      const { session, user } = await getAuthSession();
      if (!session) {
        await showLoginGate();
        return;
      }
      showUserBadge(user);
    }
  } catch (err) {
    console.warn('[BSM] Auth gate check failed:', err);
  }

  await bootAuthenticatedApp(storagePromise);
}

async function bootAuthenticatedApp(storagePromise = null) {
  const progressEl = document.getElementById('init-progress');
  const statusEl   = document.getElementById('init-status');

  const setProgress = (pct, msg) => {
    if (progressEl) progressEl.style.width = pct + '%';
    if (statusEl)   statusEl.textContent = msg;
  };

  try {
    setProgress(20, 'Loading local cache…');

    // 1) Load local cache first (already started in parallel during auth check)
    let hadData = await (storagePromise || _loadFromStorage());
    let pullOk = true;

    // 2) If local cache is empty, initialize Supabase and pull data before opening UI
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
    // Avoid writing defaults before reading the server so existing cloud data is not overwritten
    const safeToInit = !useSupabase || hadData || pullOk;

    setProgress(75, 'Checking settings…');
    if (safeToInit && canWriteData()) {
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
    if (!_bootstrapped) {
      _bootstrapped = true;
      initHistory();
      buildNav();
      // 4) Lightweight auto-check for ongoing Genius Sports competitions
      //    (deferred to idle + every 30 minutes, throttled by the same cooldown)
      runWhenIdle(() => triggerCompetitionAutoSync(), 2000);
      setInterval(() => {
        if (navigator.onLine) triggerCompetitionAutoSync();
      }, AUTO_SYNC_INTERVAL_MS);
    } else {
      buildNav();
    }
    await navigate(initialRoute.pageId, { historyMode: 'replace' });
    await updateStatusBar();

    runWhenIdle(() => {
      _initSupabase().then(() => {
        if (isSupabaseEnabled()) {
          updateStatusBar();
          _bgSync();
        }
      });
    }, 1500);
    runWhenIdle(() => {
      if (!canWriteData()) return;
      import('../features/sync-export/merge.js')
        .then(m => m.autoMergeObviousDuplicates?.())
        .catch(e => console.warn('[BSM] Auto-merge skipped:', e));
    }, 5000);

  } catch (err) {
    console.error('[BSM] Init error:', err);
    if (statusEl) statusEl.textContent = 'Error — ' + err.message;
    if (progressEl) progressEl.style.background = '#ef4444';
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
