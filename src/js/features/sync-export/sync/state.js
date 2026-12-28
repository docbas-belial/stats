import {
  computeScheduleCounts,
  detectCompStatus,
  selectMatchesToSync,
} from '../competition-sync.js';
import { iconAlert } from '../../../../shared/ui/icons.js';

const AUTO_SYNC_SETTING_KEY = 'gs_last_auto_sync_at';

const _syncRuntime = {
  activeCompId: null,
  fetchedSchedule: null, // { compId, compUrl, compName, teams: [], matches: [] }
  selectedMatchIds: new Set(),
  teamFilter: '',
  categoryFilter: '',
  ageGroupFilter: '',
  genderFilter: '',
  statusFilter: 'completed',
  compFilter: 'all', // 'all' | 'ongoing' | 'completed'
  sourceMode: 'genius', // 'genius' | 'fotogrit'
  syncing: false,
  autoSyncing: false,
  autoSyncChecked: false,
  progressText: '',
  lastSyncSummary: null,
};

function _computeScheduleCounts(matches = []) {
  return computeScheduleCounts(matches);
}

function _detectCompStatus(matches = []) {
  return detectCompStatus(matches);
}

function _updateCompScheduleStats(comp, matches = []) {
  if (!comp) return comp;
  const counts = _computeScheduleCounts(matches);
  comp.totalMatches = counts.total;
  comp.completedMatches = counts.completed;
  comp.scheduledMatches = counts.scheduled;
  comp.liveMatches = counts.live;
  comp.lastCheckedAt = now();
  // Keep Ongoing even when every fetched match is completed. A freshly
  // published playoff/final schedule must still be picked up later.
  if (!comp.status) comp.status = 'ongoing';
  return comp;
}

function _isCompAllMatchesDone(comp, sched = null) {
  if (!comp || (comp.status || 'ongoing') !== 'ongoing') return false;
  if (sched && String(sched.compId) === String(comp.compId)) {
    return _computeScheduleCounts(sched.matches).allCompleted;
  }
  return (comp.totalMatches || 0) > 0
    && (comp.scheduledMatches || 0) === 0
    && (comp.liveMatches || 0) === 0
    && (comp.completedMatches || 0) >= comp.totalMatches;
}

async function _findMatchesToAutoSync(schedMatches = [], matchIndex = {}, getLocalMatchFn = id => txGet('matches', id)) {
  return selectMatchesToSync(schedMatches, matchIndex, getLocalMatchFn);
}

function _scheduleCloudFlush(changed) {
  if (changed && typeof isSupabaseEnabled === 'function' && isSupabaseEnabled() && typeof _scheduleFlush === 'function') {
    _scheduleFlush(0);
  }
}

function _escapeSyncHtml(str) {
  if (typeof escapeHtml === 'function') return escapeHtml(str);
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function _formatMatchFailure(m, err, compName = '') {
  const label = `${m?.homeName || 'Home'} vs ${m?.awayName || 'Away'}`;
  const rawMsg = err?.message || String(err || 'Unknown error');
  const shortMsg = rawMsg.length > 180 ? `${rawMsg.slice(0, 177)}...` : rawMsg;
  return {
    matchId: m?.gsMatchId || '',
    compName: compName || '',
    label,
    error: shortMsg,
  };
}

function _renderSyncFailureBanner(summary) {
  if (!summary || !summary.failed || !Array.isArray(summary.failedMatches) || summary.failedMatches.length === 0) {
    return '';
  }
  const sourceLabel = summary.source === 'ongoing' ? 'Sync Ongoing' : 'Sync Match';
  return `
  <div class="mb-5 rounded-2xl border border-border-subtle border-l-4 border-l-rose-500 bg-surface p-4 sm:p-5" id="gs-sync-failure-banner">
    <div class="mb-2 flex flex-wrap items-center justify-between gap-2.5">
      <div class="flex flex-wrap items-center gap-2">
        <span class="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-300">${iconAlert(13)}<span>${summary.failed} Match Failed</span></span>
        <span class="text-[13px] font-bold text-slate-100">${sourceLabel}: ${summary.done} done, ${summary.failed} failed</span>
      </div>
      <button type="button" class="inline-flex min-h-[30px] cursor-pointer items-center rounded-md border border-border-subtle bg-elevated px-2.5 py-1 text-xs font-semibold text-slate-200 transition hover:border-slate-600 hover:bg-card" onclick="dismissSyncSummary()">Dismiss</button>
    </div>
    <ul class="m-0 flex flex-col gap-1 pl-4 text-xs text-slate-300">
      ${summary.failedMatches.map(item => `
        <li>
          <strong class="text-slate-100">${_escapeSyncHtml(item.label)}</strong>${item.compName ? ` <span class="text-slate-400">(${_escapeSyncHtml(item.compName)})</span>` : ''}:
          <span class="text-rose-400">${_escapeSyncHtml(item.error)}</span>
        </li>
      `).join('')}
    </ul>
  </div>`;
}

export {
  AUTO_SYNC_SETTING_KEY,
  _syncRuntime,
  _computeScheduleCounts,
  _detectCompStatus,
  _updateCompScheduleStats,
  _isCompAllMatchesDone,
  _findMatchesToAutoSync,
  _scheduleCloudFlush,
  _escapeSyncHtml,
  _formatMatchFailure,
  _renderSyncFailureBanner,
};
