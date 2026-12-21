import { state } from '../config/state.js';
import { isPageAllowed } from './auth.js';
import { _renderSyncStatus, getSetting } from './db.js';

// ============================================================
// HTML ESCAPING
// ============================================================
export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ============================================================
// MODAL SYSTEM
// ============================================================
let _modalEscHandler = null;

export function showModal(title, bodyHtml, onConfirm, confirmLabel = 'Save') {
  const root = document.getElementById('modal-root');
  root.innerHTML = `
  <div class="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/80 p-4" onclick="if(event.target===this)closeModal()">
    <div class="relative w-full max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl border border-border-subtle bg-card p-5 text-slate-100 shadow-2xl" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
      <div class="mb-4 flex items-center justify-between gap-3 border-b border-border-subtle pb-3">
        <div class="min-w-0 truncate text-base font-bold text-slate-100">${escapeHtml(title)}</div>
        <button type="button" class="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md border border-transparent bg-transparent text-slate-400 transition-colors hover:bg-elevated hover:text-slate-100" onclick="closeModal()" aria-label="Close modal">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>
        </button>
      </div>
      <div id="modal-body">${bodyHtml}</div>
      <div class="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle pt-4">
        <button type="button" class="inline-flex cursor-pointer items-center justify-center rounded-lg border border-border-subtle bg-elevated px-3.5 py-2 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-800" onclick="closeModal()">Cancel</button>
        ${onConfirm ? `<button type="button" class="inline-flex cursor-pointer items-center justify-center rounded-lg border border-transparent bg-brand px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500" onclick="window._modalConfirm()">${escapeHtml(confirmLabel)}</button>` : `<button type="button" class="inline-flex cursor-pointer items-center justify-center rounded-lg border border-border-subtle bg-elevated px-3.5 py-2 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-800" onclick="closeModal()">${escapeHtml(confirmLabel)}</button>`}
      </div>
    </div>
  </div>`;
  window._modalConfirm = onConfirm;
  if (_modalEscHandler) document.removeEventListener('keydown', _modalEscHandler);
  _modalEscHandler = (e) => {
    if (e.key === 'Escape') closeModal();
  };
  document.addEventListener('keydown', _modalEscHandler);
}

export function closeModal() {
  document.getElementById('modal-root').innerHTML = '';
  window._modalConfirm = null;
  if (_modalEscHandler) {
    document.removeEventListener('keydown', _modalEscHandler);
    _modalEscHandler = null;
  }
}

// ============================================================
// TOAST
// ============================================================
export function toast(msg, type = 'info') {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  const toneBorder = type === 'success'
    ? 'border-emerald-500/40'
    : type === 'error'
      ? 'border-red-500/40'
      : type === 'warning'
        ? 'border-amber-court/40'
        : 'border-brand/40';
  const toneIcon = type === 'success'
    ? 'text-emerald-400'
    : type === 'error'
      ? 'text-red-400'
      : type === 'warning'
        ? 'text-amber-court'
        : 'text-brand-light';
  el.className = `pointer-events-auto flex items-start gap-2.5 rounded-lg border bg-card px-3.5 py-2.5 text-[13px] font-medium text-slate-100 shadow-xl transition-opacity duration-300 ${toneBorder}`;
  const icons = {
    success: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>',
    error: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M15 9l-6 6M9 9l6 6"/></svg>',
    warning: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><path d="M12 9v4M12 17h.01"/></svg>',
    info: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/></svg>',
  };
  el.innerHTML = `<span class="${toneIcon} mt-px inline-flex shrink-0 items-center">${icons[type] || icons.info}</span><span class="min-w-0 leading-snug">${escapeHtml(msg)}</span>`;
  container.appendChild(el);
  setTimeout(() => {
    el.classList.add('opacity-0');
    setTimeout(() => el.remove(), 300);
  }, 3500);
}

// ============================================================
// MOBILE SIDEBAR DRAWER
// ============================================================
let _sidebarEscHandler = null;

export function toggleSidebar(forceOpen) {
  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  const toggleBtn = document.getElementById('sidebar-toggle-btn');
  if (!sidebar) return;
  const open = typeof forceOpen === 'boolean' ? forceOpen : !sidebar.classList.contains('open');
  sidebar.classList.toggle('open', open);
  sidebar.classList.toggle('translate-x-0', open);
  sidebar.classList.toggle('-translate-x-full', !open);
  if (backdrop) {
    backdrop.classList.toggle('open', open);
    backdrop.classList.toggle('hidden', !open);
  }
  if (toggleBtn) toggleBtn.setAttribute('aria-expanded', String(open));

  if (open) {
    if (_sidebarEscHandler) document.removeEventListener('keydown', _sidebarEscHandler);
    _sidebarEscHandler = (e) => {
      if (e.key === 'Escape') {
        toggleSidebar(false);
        toggleBtn?.focus();
      }
    };
    document.addEventListener('keydown', _sidebarEscHandler);
  } else if (_sidebarEscHandler) {
    document.removeEventListener('keydown', _sidebarEscHandler);
    _sidebarEscHandler = null;
  }
}

// ============================================================
// STATUS BAR
// ============================================================
export async function updateStatusBar() {
  const backupDot = document.getElementById('dot-backup');
  const backupStatus = document.getElementById('status-backup');
  const offlineDot = document.getElementById('dot-offline');
  const offlineStatus = document.getElementById('status-offline');

  _renderSyncStatus();

  const lastBackup = await getSetting('last_backup');
  if (lastBackup) {
    const ago = Math.floor((Date.now() - new Date(lastBackup)) / 1000 / 60);
    backupDot.className = ago > 1440 ? 'status-dot warn' : 'status-dot ok';
    backupStatus.textContent = ago < 60 ? `Backup ${ago}m ago` : `Backup ${Math.floor(ago / 60)}h ago`;
  } else {
    backupDot.className = 'status-dot warn';
    backupStatus.textContent = 'No backup yet';
  }

  const online = navigator.onLine;
  offlineDot.className = online ? 'status-dot ok' : 'status-dot warn';
  offlineStatus.textContent = online ? 'Online' : 'Offline';
}

// ============================================================
// NAVIGATION (with lazy-loaded route modules)
// ============================================================
const NAV_ICONS = {
  dashboard: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>',
  players: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"/></svg>',
  teams: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
  matches: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
  live: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3" fill="currentColor"/><path d="M16.24 7.76a6 6 0 010 8.49m-8.48-.01a6 6 0 010-8.49m11.31-2.82a10 10 0 010 14.14m-14.14 0a10 10 0 010-14.14"/></svg>',
  competitions: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v4a5 5 0 01-10 0V4z"/><path d="M7 6H4a1 1 0 00-1 1c0 2.5 1.8 4.5 4 5M17 6h3a1 1 0 011 1c0 2.5-1.8 4.5-4 5"/></svg>',
  boxscore: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3h18v18H3z"/><path d="M3 9h18M9 21V9"/></svg>',
  shotchart: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2"/></svg>',
  analytics: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3v18h18"/><path d="M18 17V9M13 17V5M8 17v-3"/></svg>',
  'player-analytics': '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>',
  'player-report': '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/><path d="M16 13H8M16 17H8M10 9H8"/></svg>',
  history: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  reports: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>',
  backup: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.66 3.58 3 8 3s8-1.34 8-3V5"/><path d="M4 11v6c0 1.66 3.58 3 8 3s8-1.34 8-3v-6"/></svg>',
  sync: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 00-15.5-6.36L3 8"/><path d="M3 3v5h5M3 12a9 9 0 0015.5 6.36L21 16"/><path d="M21 21v-5h-5"/></svg>',
  settings: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 01-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>',
};

NAV_ICONS.team = NAV_ICONS.teams;
NAV_ICONS['live-competition'] = NAV_ICONS.competitions;
NAV_ICONS['video-analysis'] = NAV_ICONS.live;
NAV_ICONS['team-analytics'] = NAV_ICONS.analytics;
NAV_ICONS.export = NAV_ICONS.reports;

export const PAGES = [
  { id: 'team', label: 'Team', section: 'Overview' },
  { id: 'players', label: 'Players', section: 'Overview' },
  { id: 'player-report', label: 'Player Report', section: 'Overview' },
  { id: 'live-competition', label: 'Live Competition', section: 'Competition' },
  { id: 'matches', label: 'Matches', section: 'Competition' },
  { id: 'video-analysis', label: 'Video Analysis', section: 'Competition' },
  { id: 'boxscore', label: 'Box Score', section: 'Stats' },
  { id: 'team-analytics', label: 'Team Analytics', section: 'Stats' },
  { id: 'player-analytics', label: 'Player Analytics', section: 'Stats' },
  { id: 'shotchart', label: 'Shooting Chart', section: 'Stats' },
  { id: 'export', label: 'Report & Export', section: 'System' },
  { id: 'sync', label: 'Sync Competitions', section: 'System' },
  { id: 'settings', label: 'Settings', section: 'System' },
];

const LEGACY_ROUTES = {
  dashboard: 'team', teams: 'team', competitions: 'live-competition',
  livetracker: 'video-analysis', live: 'video-analysis',
  history: 'matches', 'game-history': 'matches', backup: 'settings',
};

const NAV_ACTIVE_CLASSES = ['active', 'bg-brand/15', 'text-brand-light', 'border-brand/30', 'font-semibold'];
const NAV_INACTIVE_CLASSES = ['bg-transparent', 'border-transparent', 'text-slate-400', 'font-medium', 'hover:bg-slate-800/60', 'hover:text-slate-100', 'appearance-none'];

export function buildNav() {
  const nav = document.getElementById('nav-menu');
  let lastSection = '';
  const visiblePages = PAGES.filter(p => isPageAllowed(p.id, state.userRole));
  nav.innerHTML = visiblePages.map(p => {
    let sectionHtml = '';
    if (p.section !== lastSection) {
      sectionHtml = `<div class="px-2.5 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-400 first:pt-1">${p.section}</div>`;
      lastSection = p.section;
    }
    const iconSvg = NAV_ICONS[p.id] || '';
    return `${sectionHtml}<button type="button" class="nav-item appearance-none flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2.5 text-left text-[13px] transition-colors duration-150 md:min-h-[38px] md:px-2.5 md:py-2 ${NAV_INACTIVE_CLASSES.join(' ')}" onclick="navigateFromMenu('${p.id}')" data-page="${p.id}">
      <span class="inline-flex h-4 w-4 shrink-0 items-center justify-center opacity-90">${iconSvg}</span><span>${p.label}</span></button>`;
  }).join('');
}

export async function navigateFromMenu(pageId) {
  if (pageId === 'boxscore') {
    state.bsView = 'list';
    state.selectedMatchId = null;
  }
  toggleSidebar(false);
  await navigate(pageId);
}

export function buildRouteState(pageId) {
  const candidate = PAGES.some(p => p.id === pageId) ? pageId : 'team';
  const validPageId = isPageAllowed(candidate, state.userRole) ? candidate : 'team';
  const isBoxScoreDetail = validPageId === 'boxscore' && state.bsView === 'detail' && Boolean(state.selectedMatchId);
  return {
    pageId: validPageId,
    bsView: isBoxScoreDetail ? 'detail' : 'list',
    selectedMatchId: isBoxScoreDetail ? state.selectedMatchId : null,
    settingsTab: validPageId === 'settings' && state.settingsTab === 'backup' ? 'backup' : 'general',
  };
}

export function buildRouteHash(routeState) {
  if (routeState.pageId === 'boxscore' && routeState.bsView === 'detail' && routeState.selectedMatchId) {
    return `#boxscore?match=${encodeURIComponent(routeState.selectedMatchId)}`;
  }
  if (routeState.pageId === 'settings' && routeState.settingsTab === 'backup') {
    return '#settings?tab=backup';
  }
  return `#${routeState.pageId}`;
}

export function parseLocationHash(hash = typeof window !== 'undefined' ? window.location.hash : '') {
  const raw = String(hash || '').replace(/^#/, '');
  const [pagePart, queryPart = ''] = raw.split('?');
  const pageId = LEGACY_ROUTES[pagePart] || (PAGES.some(p => p.id === pagePart) ? pagePart : 'team');
  if (pageId === 'settings') {
    state.settingsTab = pagePart === 'backup' || new URLSearchParams(queryPart).get('tab') === 'backup' ? 'backup' : 'general';
  }
  if (pageId === 'boxscore') {
    const params = new URLSearchParams(queryPart);
    const matchId = params.get('match');
    if (matchId) {
      return { pageId: 'boxscore', bsView: 'detail', selectedMatchId: matchId };
    }
  }
  return { pageId, bsView: 'list', selectedMatchId: null };
}

function isSameHistoryState(current, next) {
  return Boolean(current)
    && current.pageId === next.pageId
    && current.bsView === next.bsView
    && current.selectedMatchId === next.selectedMatchId
    && (current.settingsTab || 'general') === (next.settingsTab || 'general');
}

function syncBrowserHistory(routeState, historyMode) {
  if (historyMode === 'none' || typeof window === 'undefined' || !window.history) return;
  const targetHash = buildRouteHash(routeState);
  if (historyMode === 'replace') {
    window.history.replaceState(routeState, '', targetHash);
    return;
  }
  if (window.location.hash === targetHash && isSameHistoryState(window.history.state, routeState)) {
    window.history.replaceState(routeState, '', targetHash);
    return;
  }
  window.history.pushState(routeState, '', targetHash);
}

let _historyInitialized = false;

export function initHistory() {
  if (_historyInitialized || typeof window === 'undefined') return;
  _historyInitialized = true;
  window.addEventListener('popstate', async (event) => {
    const nextRoute = event.state?.pageId
      ? {
          pageId: PAGES.some(p => p.id === event.state.pageId) ? event.state.pageId : 'team',
          bsView: event.state.bsView === 'detail' && event.state.selectedMatchId ? 'detail' : 'list',
          selectedMatchId: event.state.bsView === 'detail' ? event.state.selectedMatchId || null : null,
          settingsTab: event.state.settingsTab === 'backup' ? 'backup' : 'general',
        }
      : parseLocationHash(window.location.hash);

    closeModal();
    toggleSidebar(false);

    if (nextRoute.pageId === 'settings') state.settingsTab = nextRoute.settingsTab || 'general';
    if (nextRoute.pageId === 'boxscore') {
      state.bsView = nextRoute.bsView;
      state.selectedMatchId = nextRoute.selectedMatchId;
    } else {
      state.bsView = 'list';
      state.selectedMatchId = null;
    }

    await navigate(nextRoute.pageId, { historyMode: 'none' });
  });
}

export async function navigate(pageId, options = {}) {
  const historyMode = options.historyMode || 'push';
  const isKnownPage = PAGES.some(p => p.id === pageId);
  if (isKnownPage && !isPageAllowed(pageId, state.userRole)) {
    toast('Access restricted to administrators.', 'error');
  }
  const routeState = buildRouteState(pageId);
  const resolvedPageId = routeState.pageId;

  syncBrowserHistory(routeState, historyMode);

  state.currentPage = resolvedPageId;
  document.querySelectorAll('.nav-item').forEach(el => {
    el.classList.remove(...NAV_ACTIVE_CLASSES);
    el.classList.add(...NAV_INACTIVE_CLASSES);
    el.removeAttribute('aria-current');
  });
  const el = document.querySelector(`[data-page="${resolvedPageId}"]`);
  if (el) {
    el.classList.remove(...NAV_INACTIVE_CLASSES);
    el.classList.add(...NAV_ACTIVE_CLASSES);
    el.setAttribute('aria-current', 'page');
  }
  const page = PAGES.find(p => p.id === resolvedPageId);
  document.getElementById('page-title').textContent = page?.label || resolvedPageId;
  document.getElementById('topbar-actions').innerHTML = '';
  await renderPage(resolvedPageId);
}

export async function openBoxScore(matchId) {
  state.selectedMatchId = matchId;
  state.bsView = 'detail';
  await navigate('boxscore');
}

export async function viewBoxScore(matchId) {
  await openBoxScore(matchId);
}

export async function openPlayerReport({
  year = '',
  competition = '',
  level = '',
  ageGroup = '',
  gender = '',
  team = '',
  playerName = '',
  tab = 'detail',
} = {}) {
  state.prYear = year;
  state.prCompetition = competition;
  state.prLevel = level;
  state.prAgeGroup = ageGroup;
  state.prGender = gender;
  state.prTeam = team;
  state.prPlayer = playerName;
  state.prTab = tab || 'detail';
  await navigate('player-report');
}

export async function showManualStatsModal(matchId) {
  const m = await import('../views/competition/manual-stats.js');
  return m.showManualStatsModal(matchId);
}

const VIEW_LOADERS = {
  team: () => import('../views/overview/teams.js').then(m => m.renderTeams()),
  players: () => import('../views/overview/players.js').then(m => m.renderPlayers()),
  matches: () => import('../views/competition/matches.js').then(m => m.renderMatches()),
  'live-competition': () => import('../views/competition/competitions.js').then(m => m.renderCompetitions()),
  'video-analysis': () => import('../views/competition/video-analysis.js').then(m => m.renderVideoAnalysis()),
  boxscore: () => import('../views/stats/boxscore.js').then(m => m.renderBoxScore()),
  shotchart: () => import('../views/stats/shot-chart.js').then(m => m.renderShotChartPage()),
  'team-analytics': () => import('../views/stats/team-analytics.js').then(m => m.renderAnalytics()),
  'player-analytics': () => import('../views/stats/player-analytics.js').then(m => m.renderPlayerAnalytics()),
  'player-report': () => import('../views/overview/player-report-view.js').then(m => m.renderPlayerReportPage()),
  export: () => import('../views/system/export.js').then(m => m.renderReports()),
  sync: () => import('../views/system/sync.js').then(m => m.renderSync()),
  settings: () => import('../views/system/settings.js').then(m => m.renderSettings()),
};

export async function renderPage(pageId) {
  const content = document.getElementById('content');
  const loader = VIEW_LOADERS[pageId];
  if (!loader) {
    content.innerHTML = uiEmptyState({ title: 'Page not found' });
    return;
  }
  try {
    await loader();
  } catch (err) {
    console.error(`[BSM] Failed to load page "${pageId}":`, err);
    content.innerHTML = `
      <div class="${UI_CARD_CLS} max-w-[460px] mx-auto my-8 text-center p-7">
        <div class="text-base font-bold text-slate-100 mb-2">Failed to load page</div>
        <div class="text-[13px] text-slate-400 mb-4">${escapeHtml(err?.message || 'Check your connection and try again.')}</div>
        ${uiButton({ label: 'Retry', variant: 'primary', onclick: `navigate('${escapeHtml(pageId)}')` })}
      </div>`;
  }
}

// ============================================================
// REUSABLE TAILWIND UI HELPERS
// ============================================================
export const UI_FIELD_CLS = 'w-full min-h-[38px] rounded-[7px] border border-border-subtle bg-elevated px-3 py-[7px] text-[13px] text-slate-100 outline-none transition-[border-color,box-shadow] focus:border-brand focus:ring-2 focus:ring-brand/25';
export const UI_LABEL_CLS = 'block text-xs font-semibold text-slate-300 mb-1.5';
export const UI_FORM_GROUP_CLS = 'mb-3.5';
export const UI_FORM_ROW_CLS = 'grid grid-cols-1 sm:grid-cols-2 gap-3';
export const UI_CARD_CLS = 'bg-card border border-border-subtle rounded-[10px] p-4 sm:p-5 shadow-sm';
export const UI_CARD_HEADER_CLS = 'flex items-center justify-between gap-3 mb-3.5';
export const UI_CARD_TITLE_CLS = 'text-xs font-semibold text-slate-400 tracking-wider uppercase';

const UI_BUTTON_VARIANTS = {
  primary: 'bg-brand hover:bg-blue-500 text-white border border-transparent',
  secondary: 'bg-elevated hover:bg-slate-800 text-slate-100 border border-border-subtle',
  ghost: 'bg-transparent hover:bg-elevated text-slate-300 border border-transparent',
  danger: 'bg-red-600/90 hover:bg-red-500 text-white border border-transparent',
  success: 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30',
};

const UI_BUTTON_SIZES = {
  sm: 'px-2.5 py-1 text-xs gap-1.5 rounded-md',
  md: 'px-3.5 py-2 text-sm gap-2 rounded-lg',
  lg: 'px-4 py-2.5 text-sm gap-2 rounded-lg',
};

/**
 * Render a styled Tailwind button HTML string.
 * @param {object} options
 * @param {string} options.label - Visible button text.
 * @param {string} [options.icon=''] - Optional trusted inline SVG icon HTML.
 * @param {'primary'|'secondary'|'ghost'|'danger'|'success'} [options.variant='secondary']
 * @param {'sm'|'md'|'lg'} [options.size='md']
 * @param {string} [options.type='button']
 * @param {string} [options.onclick='']
 * @param {string} [options.className='']
 * @param {string} [options.attrs=''] - Extra raw HTML attributes.
 * @param {boolean} [options.disabled=false]
 * @returns {string}
 */
export function uiButton({
  label,
  icon = '',
  variant = 'secondary',
  size = 'md',
  type = 'button',
  onclick = '',
  className = '',
  attrs = '',
  disabled = false,
} = {}) {
  const variantCls = UI_BUTTON_VARIANTS[variant] || UI_BUTTON_VARIANTS.secondary;
  const sizeCls = UI_BUTTON_SIZES[size] || UI_BUTTON_SIZES.md;
  const onclickAttr = onclick ? ` onclick="${escapeHtml(onclick)}"` : '';
  const disabledAttr = disabled ? ' disabled' : '';
  const extraAttrs = attrs ? ` ${attrs}` : '';
  return `<button type="${escapeHtml(type)}" class="inline-flex items-center justify-center font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${variantCls} ${sizeCls} ${escapeHtml(className)}"${onclickAttr}${disabledAttr}${extraAttrs}>${icon}<span>${escapeHtml(label)}</span></button>`;
}

const UI_BADGE_TONES = {
  neutral: 'bg-elevated text-slate-300 border-border-subtle',
  brand: 'bg-brand/15 text-brand-light border-brand/30',
  amber: 'bg-amber-court/15 text-amber-court border-amber-court/30',
  success: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  danger: 'bg-red-500/15 text-red-400 border-red-500/30',
};

/**
 * Render a compact Tailwind pill badge HTML string.
 * @param {string} label - Visible badge text.
 * @param {object} [options]
 * @param {'neutral'|'brand'|'amber'|'success'|'danger'} [options.tone='neutral']
 * @param {string} [options.icon=''] - Optional trusted inline SVG icon HTML.
 * @param {string} [options.className='']
 * @returns {string}
 */
export function uiBadge(label, { tone = 'neutral', icon = '', className = '' } = {}) {
  const toneCls = UI_BADGE_TONES[tone] || UI_BADGE_TONES.neutral;
  return `<span class="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-full border whitespace-nowrap ${toneCls} ${escapeHtml(className)}">${icon}<span>${escapeHtml(label)}</span></span>`;
}

/**
 * Render a Tailwind card container HTML string.
 * @param {string} bodyHtml - Trusted HTML content inside the card.
 * @param {object} [options]
 * @param {string} [options.title=''] - Optional escaped header title.
 * @param {string} [options.subtitle=''] - Optional escaped header subtitle.
 * @param {string} [options.actionsHtml=''] - Optional trusted right-aligned header HTML.
 * @param {string} [options.className='']
 * @param {string} [options.bodyClassName='']
 * @returns {string}
 */
export function uiCard(bodyHtml, {
  title = '',
  subtitle = '',
  actionsHtml = '',
  className = '',
  bodyClassName = 'p-4',
} = {}) {
  const hasHeader = Boolean(title || subtitle || actionsHtml);
  const headerHtml = hasHeader
    ? `<div class="flex items-center justify-between gap-3 px-4 py-3 border-b border-border-subtle">
        <div class="min-w-0">
          ${title ? `<h3 class="text-sm font-semibold text-slate-100 truncate">${escapeHtml(title)}</h3>` : ''}
          ${subtitle ? `<p class="text-xs text-slate-400 truncate mt-0.5">${escapeHtml(subtitle)}</p>` : ''}
        </div>
        ${actionsHtml ? `<div class="flex items-center gap-2 shrink-0">${actionsHtml}</div>` : ''}
      </div>`
    : '';
  return `<div class="bg-card border border-border-subtle rounded-xl ${escapeHtml(className)}">${headerHtml}<div class="${escapeHtml(bodyClassName)}">${bodyHtml}</div></div>`;
}

/**
 * Render a Tailwind empty state block HTML string.
 * @param {object} options
 * @param {string} options.title - Short empty state heading.
 * @param {string} [options.description=''] - Optional supporting copy.
 * @param {string} [options.icon=''] - Optional trusted inline SVG icon HTML.
 * @param {string} [options.actionHtml=''] - Optional trusted CTA HTML.
 * @param {string} [options.className='']
 * @returns {string}
 */
export function uiEmptyState({
  title,
  description = '',
  icon = '',
  actionHtml = '',
  className = '',
} = {}) {
  return `<div class="flex flex-col items-center justify-center text-center py-10 px-4 ${escapeHtml(className)}">
    ${icon ? `<div class="inline-flex items-center justify-center w-10 h-10 rounded-full bg-elevated border border-border-subtle text-slate-400 mb-3">${icon}</div>` : ''}
    <div class="text-sm font-semibold text-slate-200">${escapeHtml(title)}</div>
    ${description ? `<div class="text-xs text-slate-400 mt-1 max-w-sm">${escapeHtml(description)}</div>` : ''}
    ${actionHtml ? `<div class="mt-4">${actionHtml}</div>` : ''}
  </div>`;
}

/**
 * Render a segmented pill switcher HTML string.
 * @param {Array<{value: string, label: string, icon?: string, onclick?: string}>} items
 * @param {string} activeValue - Currently active item value.
 * @param {object} [options]
 * @param {string} [options.onSelect=''] - Optional JS handler name called with item value.
 * @param {string} [options.ariaLabel='Options']
 * @param {string} [options.className='']
 * @returns {string}
 */
export function uiSegmentedPills(items = [], activeValue = '', {
  onSelect = '',
  ariaLabel = 'Options',
  className = '',
} = {}) {
  const buttons = items.map(item => {
    const isActive = item.value === activeValue;
    const activeCls = isActive
      ? 'bg-brand text-white shadow-sm'
      : 'text-slate-300 hover:text-white hover:bg-elevated/80';
    const handler = item.onclick || (onSelect ? `${onSelect}('${escapeHtml(item.value)}')` : '');
    const onclickAttr = handler ? ` onclick="${escapeHtml(handler)}"` : '';
    return `<button type="button" role="tab" aria-selected="${isActive ? 'true' : 'false'}" data-value="${escapeHtml(item.value)}" class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${activeCls}"${onclickAttr}>${item.icon || ''}<span>${escapeHtml(item.label)}</span></button>`;
  }).join('');
  return `<div role="tablist" aria-label="${escapeHtml(ariaLabel)}" class="inline-flex items-center gap-1 p-1 rounded-lg bg-surface border border-border-subtle ${escapeHtml(className)}">${buttons}</div>`;
}
