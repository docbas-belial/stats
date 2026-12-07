import { state } from '../config/state.js';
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
  <div class="modal-overlay" onclick="if(event.target===this)closeModal()">
    <div class="modal" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
      <div class="modal-header">
        <div class="modal-title">${escapeHtml(title)}</div>
        <button class="modal-close" onclick="closeModal()" aria-label="Close modal">✕</button>
      </div>
      <div id="modal-body">${bodyHtml}</div>
      <div class="modal-footer">
        <button class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        ${onConfirm ? `<button class="btn btn-primary" onclick="window._modalConfirm()">${escapeHtml(confirmLabel)}</button>` : `<button class="btn btn-secondary" onclick="closeModal()">${escapeHtml(confirmLabel)}</button>`}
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
  el.className = `toast toast-${type}`;
  const icons = { success: '✓', error: '✕', warning: '⚠', info: 'ℹ' };
  const color = type === 'success'
    ? 'var(--accent-success)'
    : type === 'error'
      ? 'var(--accent-danger)'
      : type === 'warning'
        ? 'var(--accent-warning)'
        : 'var(--accent-primary)';
  el.innerHTML = `<span style="color:${color}">${icons[type] || '•'}</span><span>${escapeHtml(msg)}</span>`;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity .3s';
    setTimeout(() => el.remove(), 300);
  }, 3500);
}

// ============================================================
// MOBILE SIDEBAR DRAWER
// ============================================================
export function toggleSidebar(forceOpen) {
  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  if (!sidebar) return;
  const open = typeof forceOpen === 'boolean' ? forceOpen : !sidebar.classList.contains('open');
  sidebar.classList.toggle('open', open);
  if (backdrop) backdrop.classList.toggle('open', open);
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
export const PAGES = [
  { id: 'dashboard', label: 'Dashboard', icon: '⬛', section: 'Overview' },
  { id: 'players', label: 'Players', icon: '👤', section: 'Roster' },
  { id: 'teams', label: 'Teams', icon: '🛡️', section: 'Roster' },
  { id: 'matches', label: 'Matches', icon: '🗒️', section: 'Games' },
  { id: 'live', label: 'Live Tracker', icon: '🔴', section: 'Games' },
  { id: 'boxscore', label: 'Box Score', icon: '📊', section: 'Stats' },
  { id: 'shotchart', label: 'Shooting Chart', icon: '🎯', section: 'Stats' },
  { id: 'analytics', label: 'Team Analytics', icon: '📈', section: 'Stats' },
  { id: 'player-analytics', label: 'Player Analytics', icon: '🏃', section: 'Stats' },
  { id: 'history', label: 'Game History', icon: '📚', section: 'Reports' },
  { id: 'reports', label: 'Reports & Export', icon: '📤', section: 'Reports' },
  { id: 'backup', label: 'Backup & Restore', icon: '💾', section: 'System' },
  { id: 'sync', label: 'Sync Competitions', icon: '🔄', section: 'System' },
  { id: 'settings', label: 'Settings', icon: '⚙️', section: 'System' },
];

export function buildNav() {
  const nav = document.getElementById('nav-menu');
  let lastSection = '';
  nav.innerHTML = PAGES.map(p => {
    let sectionHtml = '';
    if (p.section !== lastSection) {
      sectionHtml = `<div class="nav-section">${p.section}</div>`;
      lastSection = p.section;
    }
    return `${sectionHtml}<div class="nav-item" onclick="navigateFromMenu('${p.id}')" data-page="${p.id}">
      <span>${p.icon}</span><span>${p.label}</span></div>`;
  }).join('');
}

export async function navigateFromMenu(pageId) {
  if (pageId === 'boxscore') state.bsView = 'list';
  toggleSidebar(false);
  await navigate(pageId);
}

export async function navigate(pageId) {
  state.currentPage = pageId;
  document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
  const el = document.querySelector(`[data-page="${pageId}"]`);
  if (el) el.classList.add('active');
  const page = PAGES.find(p => p.id === pageId);
  document.getElementById('page-title').textContent = page?.label || pageId;
  document.getElementById('topbar-actions').innerHTML = '';
  await renderPage(pageId);
}

export async function openBoxScore(matchId) {
  state.selectedMatchId = matchId;
  state.bsView = 'detail';
  await navigate('boxscore');
}

export async function viewBoxScore(matchId) {
  await openBoxScore(matchId);
}

export async function showManualStatsModal(matchId) {
  const m = await import('../views/games/manual-stats.js');
  return m.showManualStatsModal(matchId);
}

const VIEW_LOADERS = {
  dashboard: () => import('../views/overview/dashboard.js').then(m => m.renderDashboard()),
  players: () => import('../views/roster/players.js').then(m => m.renderPlayers()),
  teams: () => import('../views/roster/teams.js').then(m => m.renderTeams()),
  matches: () => import('../views/games/matches.js').then(m => m.renderMatches()),
  live: () => import('../views/games/live.js').then(m => m.renderLive()),
  boxscore: () => import('../views/games/boxscore.js').then(m => m.renderBoxScore()),
  shotchart: () => import('../views/analytics/shot-chart.js').then(m => m.renderShotChartPage()),
  analytics: () => import('../views/analytics/team-analytics.js').then(m => m.renderAnalytics()),
  'player-analytics': () => import('../views/analytics/player-analytics.js').then(m => m.renderPlayerAnalytics()),
  history: () => import('../views/reports/history.js').then(m => m.renderHistory()),
  reports: () => import('../views/reports/export.js').then(m => m.renderReports()),
  backup: () => import('../views/system/backup.js').then(m => m.renderBackup()),
  sync: () => import('../views/system/sync.js').then(m => m.renderSync()),
  settings: () => import('../views/system/settings.js').then(m => m.renderSettings()),
};

export async function renderPage(pageId) {
  const content = document.getElementById('content');
  const loader = VIEW_LOADERS[pageId];
  if (!loader) {
    content.innerHTML = '<div class="empty-state"><div class="empty-state-title">Page not found</div></div>';
    return;
  }
  try {
    await loader();
  } catch (err) {
    console.error(`[BSM] Failed to load page "${pageId}":`, err);
    content.innerHTML = `
      <div class="card" style="max-width:460px;margin:32px auto;text-align:center;padding:28px">
        <div style="font-size:16px;font-weight:700;color:var(--text-primary);margin-bottom:8px">Failed to load page</div>
        <div style="font-size:13px;color:var(--text-secondary);margin-bottom:16px">${escapeHtml(err?.message || 'Check your connection and try again.')}</div>
        <button class="btn btn-primary" onclick="navigate('${escapeHtml(pageId)}')">Retry</button>
      </div>`;
  }
}
