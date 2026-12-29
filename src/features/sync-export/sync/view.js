import { formatGenderLabel } from '../../../shared/config/constants.js';
import { applyScheduleSnapshot } from '../competition-sync.js';
import { countCompetitionMatches, deleteCompetitionCascade } from '../../matches/competitions/delete.js';
import { iconSearch, iconClock, iconSync, iconCourt, iconSave, iconCheck, iconDownload, iconTrash } from '../../../shared/ui/icons.js';
import {
  _syncRuntime,
  _updateCompScheduleStats,
  _isCompAllMatchesDone,
  _formatMatchFailure,
  _renderSyncFailureBanner,
} from './state.js';
import {
  _normalizeGeniusCompUrl,
  _fetchGeniusDoc,
  _parseScheduleDoc,
} from './parser.js';
import { _syncSingleMatch } from './match-sync.js';
import { loadFotogritScheduleData, _syncSingleFotogritMatch } from './fotogrit.js';
import { _registerSyncRenderer } from './runner.js';

function setSyncSourceMode(mode) {
  const next = mode === 'fotogrit' ? 'fotogrit' : 'genius';
  if (_syncRuntime.sourceMode === next) return;
  _syncRuntime.sourceMode = next;
  _syncRuntime.selectedMatchIds.clear();
  _syncRuntime.teamFilter = '';
  _syncRuntime.categoryFilter = '';
  _syncRuntime.ageGroupFilter = '';
  _syncRuntime.genderFilter = '';
  renderSync();
}

function dismissSyncSummary() {
  _syncRuntime.lastSyncSummary = null;
  renderSync();
}

let _activeSyncContainer = null;

/** @param {HTMLElement | null} [targetEl] */
async function renderSync(targetEl = null) {
  if (targetEl) _activeSyncContainer = targetEl;
  const content = (_activeSyncContainer && _activeSyncContainer.isConnected)
    ? _activeSyncContainer
    : document.getElementById('content');
  if (!content) return;
  const [savedComps, seasons, gsMatchIndex, fgMatchIndex] = await Promise.all([
    getSetting('gs_competitions', []),
    txGetAll('seasons'),
    getSetting('gs_match_index', {}),
    getSetting('fg_match_index', {}),
  ]);
  const comps = Array.isArray(savedComps) ? savedComps : [];
  seasons.sort((a, b) => (b.start_year || 0) - (a.start_year || 0));

  const activeComp = comps.find(c => c.id === _syncRuntime.activeCompId) || comps[0] || null;
  if (activeComp && !_syncRuntime.activeCompId) _syncRuntime.activeCompId = activeComp.id;

  const sched = _syncRuntime.fetchedSchedule;
  const isFotogritMode = _syncRuntime.sourceMode === 'fotogrit';
  const matchIndex = sched?.source === 'fotogrit' ? (fgMatchIndex || {}) : (gsMatchIndex || {});
  const sourceBtnCls = active =>
    `inline-flex cursor-pointer items-center rounded-md px-3 py-1 text-xs font-semibold transition ${active
      ? 'bg-brand text-white'
      : 'text-slate-400 hover:text-white'}`;

  content.innerHTML = `
  <div class="flex flex-col gap-5">
  ${_renderSyncFailureBanner(_syncRuntime.lastSyncSummary)}
  <section class="rounded-xl border border-border-subtle bg-surface p-4 sm:px-5 sm:py-4">
    <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <div class="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">SYNC COMPETITIONS</div>
        <h1 class="mt-0.5 text-lg font-extrabold tracking-tight text-white sm:text-xl">${isFotogritMode ? 'Fotogrit Sync' : 'Genius Sports Sync'}</h1>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <div class="inline-flex rounded-lg border border-border-subtle bg-elevated p-0.5" role="group" aria-label="Sync source">
          <button type="button" class="${sourceBtnCls(!isFotogritMode)}" onclick="setSyncSourceMode('genius')">Genius Sports</button>
          <button type="button" class="${sourceBtnCls(isFotogritMode)}" onclick="setSyncSourceMode('fotogrit')">Fotogrit</button>
        </div>
        <span class="inline-flex w-fit items-center rounded-md border border-blue-500/30 bg-brand/15 px-2.5 py-1 text-xs font-semibold text-brand-light">${isFotogritMode ? 'Schedule · Box Score' : 'Box Score · Shot Chart'}</span>
      </div>
    </div>
    ${isFotogritMode ? `
    <div class="mt-3 grid grid-cols-1 items-end gap-3 border-t border-border-subtle/80 pt-3 md:grid-cols-[minmax(260px,1fr)_minmax(170px,220px)_auto]">
      <label class="flex flex-col gap-1.5">
        <span class="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Fotogrit Competition URL / Code</span>
        <input class="h-9 w-full rounded-lg border border-border-subtle bg-elevated px-3 text-[13px] text-slate-100 placeholder-slate-500 outline-none transition focus:border-brand" id="fg-comp-url" placeholder="https://basketball5x5.fotogrit.id/event-details?c=GC459&u=1&etab=schedule"
          value="${activeComp?.source === 'fotogrit' ? String(activeComp.url || '').replace(/"/g, '&quot;') : ''}">
      </label>
      <label class="flex flex-col gap-1.5">
        <span class="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Assign to Season</span>
        <select class="h-9 w-full rounded-lg border border-border-subtle bg-elevated px-3 text-[13px] text-slate-100 outline-none transition focus:border-brand" id="gs-comp-season">
          <option value="">Auto (Current)</option>
          ${seasons.map(s => `<option value="${s.id}" ${activeComp?.seasonId === s.id ? 'selected' : ''}>${s.name}</option>`).join('')}
        </select>
      </label>
      <button type="button" class="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-brand px-4 text-[13px] font-semibold text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50 md:w-auto" onclick="loadFotogritCompetition()" ${_syncRuntime.syncing ? 'disabled' : ''}>
        ${iconSearch(14)}<span>Load Fotogrit Schedule</span>
      </button>
    </div>
    <div class="mt-2.5 text-xs text-slate-400">
      Paste a Fotogrit event link (e.g. <code class="rounded bg-elevated px-1 py-0.5 text-slate-200">basketball5x5.fotogrit.id/event-details?c=GC459</code>) or just the code (<code class="rounded bg-elevated px-1 py-0.5 text-slate-200">GC459</code>).
    </div>` : `
    <div class="mt-3 grid grid-cols-1 items-end gap-3 border-t border-border-subtle/80 pt-3 md:grid-cols-[minmax(260px,1fr)_minmax(170px,220px)_auto]">
      <label class="flex flex-col gap-1.5">
        <span class="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Genius Sports Competition URL</span>
        <input class="h-9 w-full rounded-lg border border-border-subtle bg-elevated px-3 text-[13px] text-slate-100 placeholder-slate-500 outline-none transition focus:border-brand" id="gs-comp-url" placeholder="https://hosted.dcd.shared.geniussports.com/IBF/en/competition/49607/teams?"
          value="${activeComp && activeComp.source !== 'fotogrit' ? activeComp.url : ''}">
      </label>
      <label class="flex flex-col gap-1.5">
        <span class="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Assign to Season</span>
        <select class="h-9 w-full rounded-lg border border-border-subtle bg-elevated px-3 text-[13px] text-slate-100 outline-none transition focus:border-brand" id="gs-comp-season">
          <option value="">Auto (Current)</option>
          ${seasons.map(s => `<option value="${s.id}" ${activeComp?.seasonId === s.id ? 'selected' : ''}>${s.name}</option>`).join('')}
        </select>
      </label>
      <button type="button" class="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-brand px-4 text-[13px] font-semibold text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50 md:w-auto" onclick="loadGeniusCompetition()" ${_syncRuntime.syncing ? 'disabled' : ''}>
        ${iconSearch(14)}<span>Load Competition Schedule</span>
      </button>
    </div>
    <div class="mt-2.5 text-xs text-slate-400">
      Paste a competition link from <code class="rounded bg-elevated px-1 py-0.5 text-slate-200">hosted.dcd.shared.geniussports.com</code>. Only the selected competition will be fetched.
    </div>`}
  </section>

  ${comps.length ? (() => {
      const ongoingComps = comps.filter(c => (c.status || 'ongoing') === 'ongoing');
      const completedComps = comps.filter(c => c.status === 'completed');
      const filteredComps = _syncRuntime.compFilter === 'ongoing'
        ? ongoingComps
        : _syncRuntime.compFilter === 'completed'
          ? completedComps
          : comps;
      const isBusy = _syncRuntime.syncing || _syncRuntime.autoSyncing;
      return `
  <div class="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
    <div class="mb-3 flex flex-wrap items-center justify-between gap-2.5">
      <span class="text-sm font-bold text-slate-100">Saved Competitions (${comps.length})</span>
      <button type="button" class="inline-flex min-h-[32px] cursor-pointer items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50" onclick="syncOngoingCompetitions()" ${isBusy || ongoingComps.length === 0 ? 'disabled' : ''}>
        ${_syncRuntime.syncing && _syncRuntime.progressText ? `${iconClock(13)}<span>${_syncRuntime.progressText}</span>` : `${iconSync(13)}<span>Sync Ongoing Competitions (${ongoingComps.length})</span>`}
      </button>
    </div>
    <div class="mb-3 flex gap-1 overflow-x-auto border-b border-border-subtle">
      <button type="button" class="cursor-pointer border-b-2 px-4 py-2 text-[13px] whitespace-nowrap transition-colors ${_syncRuntime.compFilter === 'all' ? 'border-brand font-semibold text-brand-light' : 'border-transparent font-medium text-slate-400 hover:text-slate-100'}" onclick="setCompFilter('all')">All (${comps.length})</button>
      <button type="button" class="cursor-pointer border-b-2 px-4 py-2 text-[13px] whitespace-nowrap transition-colors ${_syncRuntime.compFilter === 'ongoing' ? 'border-brand font-semibold text-brand-light' : 'border-transparent font-medium text-slate-400 hover:text-slate-100'}" onclick="setCompFilter('ongoing')">Ongoing (${ongoingComps.length})</button>
      <button type="button" class="cursor-pointer border-b-2 px-4 py-2 text-[13px] whitespace-nowrap transition-colors ${_syncRuntime.compFilter === 'completed' ? 'border-brand font-semibold text-brand-light' : 'border-transparent font-medium text-slate-400 hover:text-slate-100'}" onclick="setCompFilter('completed')">Completed (${completedComps.length})</button>
    </div>
    ${filteredComps.length === 0 ? `<div class="py-2 text-[13px] text-slate-400">No competitions matching this filter.</div>` : `
    <div class="flex flex-wrap gap-2">
      ${filteredComps.map(c => {
        const compStatus = c.status || 'ongoing';
        const isCompleted = compStatus === 'completed';
        const hasCounts = (c.totalMatches || 0) > 0;
        const badgeText = isCompleted
          ? 'Completed'
          : (hasCounts ? `Ongoing · ${c.completedMatches ?? 0}/${c.totalMatches}` : 'Ongoing');
        const allDone = _isCompAllMatchesDone(c, sched);
        const isActive = activeComp?.id === c.id;
        return `
        <div class="inline-flex flex-wrap items-center gap-1.5 rounded-lg border px-3 py-1.5 ${isActive ? 'border-blue-500/60 bg-brand/15' : 'border-border-subtle bg-elevated'}">
          <span class="inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${c.source === 'fotogrit' ? 'border-amber-500/30 bg-amber-500/15 text-amber-court' : 'border-slate-600/40 bg-slate-700/40 text-slate-300'}">${c.source === 'fotogrit' ? 'FG' : 'GS'}</span>
          <button type="button" class="cursor-pointer rounded bg-transparent border-0 p-0 text-left text-[13px] font-semibold text-slate-100 hover:text-brand-light transition-colors" onclick="selectSavedCompetition('${c.id}')">${c.name}</button>
          <span class="inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${isCompleted ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300' : 'border-blue-500/30 bg-brand/15 text-brand-light'}">${badgeText}</span>
          ${allDone ? `<button type="button" class="cursor-pointer rounded-md border border-emerald-500/40 bg-emerald-600/20 px-2 py-0.5 text-[11px] font-semibold text-emerald-300 transition hover:bg-emerald-600/30" onclick="markCompCompleted('${c.id}')" title="All matches finished">All finishes, mark completed?</button>` : ''}
          <button type="button" class="inline-flex cursor-pointer items-center justify-center rounded-md border border-border-subtle bg-card px-1.5 py-1 text-[11px] text-slate-300 transition hover:border-red-500/60 hover:bg-red-500/15 hover:text-red-300" onclick="deleteSavedCompetition('${c.id}')" title="Delete competition and all matches" aria-label="Delete competition">${iconTrash(12)}</button>
        </div>`;
      }).join('')}
    </div>`}
  </div>`;
    })() : ''}

  ${sched ? _renderFetchedScheduleCard(sched, activeComp, matchIndex || {}) : `
  <div class="rounded-2xl border border-border-subtle bg-surface px-5 py-10 text-center">
    <div class="mx-auto mb-3.5 inline-flex h-12 w-12 items-center justify-center rounded-xl border border-border-subtle bg-elevated text-slate-300">${iconCourt(22)}</div>
    <div class="mb-1.5 text-base font-semibold text-slate-100">Select or Load a Competition</div>
    <div class="text-[13px] text-slate-400">
      Click <strong class="text-slate-200">Load Competition Schedule</strong> above to view matches and select data to sync.
    </div>
  </div>`}
  </div>`;
}

_registerSyncRenderer(renderSync);

function _renderFetchedScheduleCard(sched, activeComp, matchIndex) {
  const myTeamId = activeComp?.myTeamId || '';
  let list = sched.matches || [];

  if (_syncRuntime.statusFilter !== 'all') {
    list = list.filter(m => m.status === _syncRuntime.statusFilter);
  }
  if (_syncRuntime.categoryFilter) {
    list = list.filter(m => m.category === _syncRuntime.categoryFilter);
  }
  if (_syncRuntime.ageGroupFilter) {
    list = list.filter(m => m.ageGroup === _syncRuntime.ageGroupFilter);
  }
  if (_syncRuntime.genderFilter) {
    list = list.filter(m => m.gender === _syncRuntime.genderFilter);
  }
  if (_syncRuntime.teamFilter) {
    list = list.filter(m => m.homeTeamId === _syncRuntime.teamFilter || m.awayTeamId === _syncRuntime.teamFilter);
  }

  const defaultYear = activeComp?.year || (sched.matches?.[0]?.dateIso ? new Date(sched.matches[0].dateIso).getFullYear() : new Date().getFullYear());
  const yearsList = [2027, 2026, 2025, 2024, 2023, 2022];
  return `
  <div class="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
    <div class="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-[260px] flex-1">
        <div class="mb-2 flex flex-wrap items-center gap-2">
          <label for="gs-comp-name-edit" class="text-xs font-semibold text-slate-400">Competition Name:</label>
          <input class="h-8 w-full max-w-[240px] rounded-lg border border-border-subtle bg-elevated px-2.5 text-[13px] font-bold text-slate-100 placeholder-slate-500 outline-none focus:border-brand" id="gs-comp-name-edit" value="${(activeComp?.name || sched.compName).replace(/"/g, '&quot;')}"
            placeholder="e.g. DBL Yogyakarta 2026">
          <select class="h-8 min-w-[95px] rounded-lg border border-border-subtle bg-elevated px-2.5 text-xs text-slate-100 outline-none focus:border-brand" id="gs-comp-year" onchange="setCompMeta('year', this.value)">
            <option value="">Year</option>
            ${yearsList.map(y => `<option value="${y}" ${String(defaultYear) === String(y) ? 'selected' : ''}>${y}</option>`).join('')}
          </select>
          <select class="h-8 min-w-[160px] rounded-lg border border-border-subtle bg-elevated px-2.5 text-xs text-slate-100 outline-none focus:border-brand" id="gs-comp-level" onchange="setCompMeta('level', this.value)">
            <option value="" ${!activeComp?.level ? 'selected' : ''}>All Levels</option>
            ${BSM_LEVELS.map(lv => `<option value="${lv}" ${activeComp?.level === lv ? 'selected' : ''}>${lv}</option>`).join('')}
          </select>
          ${activeComp?.level === 'Club' ? `
            <select class="h-8 min-w-[105px] rounded-lg border border-border-subtle bg-elevated px-2.5 text-xs text-slate-100 outline-none focus:border-brand" id="gs-comp-age" onchange="setCompMeta('ageGroup', this.value)">
              <option value="" ${!activeComp?.ageGroup ? 'selected' : ''}>U8–U18</option>
              ${BSM_CLUB_AGES.map(a => `<option value="${a}" ${activeComp?.ageGroup === a ? 'selected' : ''}>${a}</option>`).join('')}
            </select>
          ` : ''}
          <select class="h-8 min-w-[125px] rounded-lg border border-border-subtle bg-elevated px-2.5 text-xs text-slate-100 outline-none focus:border-brand" id="gs-comp-gender" onchange="setCompGender(this.value)">
            <option value="" ${!activeComp?.gender ? 'selected' : ''}>All Genders</option>
            <option value="Putra" ${activeComp?.gender === 'Putra' ? 'selected' : ''}>Men</option>
            <option value="Putri" ${activeComp?.gender === 'Putri' ? 'selected' : ''}>Women</option>
            ${isMixGenderAllowed(activeComp?.level) ? `<option value="MIX" ${activeComp?.gender === 'MIX' ? 'selected' : ''}>MIX</option>` : ''}
          </select>
          <select class="h-8 min-w-[120px] rounded-lg border border-border-subtle bg-elevated px-2.5 text-xs text-slate-100 outline-none focus:border-brand" id="gs-comp-status" onchange="setCompMeta('status', this.value)" title="Competition Status">
            <option value="ongoing" ${(activeComp?.status || 'ongoing') === 'ongoing' ? 'selected' : ''}>Ongoing</option>
            <option value="completed" ${activeComp?.status === 'completed' ? 'selected' : ''}>Completed</option>
          </select>
          <button type="button" class="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-border-subtle bg-elevated px-3 text-xs font-semibold text-slate-100 transition hover:border-slate-600 hover:bg-card" onclick="saveGeniusCompName()">${iconSave(13)}<span>Save</span></button>
        </div>
        <div class="flex flex-wrap items-center gap-2 text-xs text-slate-400">
          <span>${sched.matches.length} matches found · ${sched.teams.length} teams</span>
          ${_isCompAllMatchesDone(activeComp, sched) ? `
            <button type="button" class="inline-flex cursor-pointer items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-600/20 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 transition hover:bg-emerald-600/30" onclick="markCompCompleted('${activeComp.id}')">
              ${iconCheck(12)}<span>All finishes, mark completed?</span>
            </button>` : ''}
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <label class="text-xs font-semibold text-slate-400">Focus Team (Optional):</label>
        <select class="h-8 min-w-[190px] rounded-lg border border-border-subtle bg-elevated px-2.5 text-xs text-slate-100 outline-none focus:border-brand" onchange="setCompMyTeam(this.value)">
          <option value="">As Scheduled (Multi-Team)</option>
          ${sched.teams.map(t => `<option value="${t.id}" ${myTeamId === t.id ? 'selected' : ''}>${t.name}</option>`).join('')}
        </select>
      </div>
    </div>

    <div class="mb-3 flex flex-wrap items-end justify-between gap-2">
      <div class="flex flex-wrap items-end gap-2">
        <div class="flex flex-wrap items-end gap-2">
          <label class="flex min-w-[130px] flex-col gap-1"><span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">Status</span>
            <select class="h-9 w-full rounded-lg border border-border-subtle bg-elevated px-3 text-[13px] text-slate-100 outline-none focus:border-brand" onchange="_syncRuntime.statusFilter=this.value;renderSync()">
              <option value="completed" ${_syncRuntime.statusFilter === 'completed' ? 'selected' : ''}>Completed</option>
              <option value="all" ${_syncRuntime.statusFilter === 'all' ? 'selected' : ''}>All Statuses</option>
              <option value="scheduled" ${_syncRuntime.statusFilter === 'scheduled' ? 'selected' : ''}>Scheduled</option>
            </select>
          </label>
          ${sched.ageGroups?.length ? `
          <label class="flex min-w-[115px] flex-col gap-1"><span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">Age Group</span>
            <select class="h-9 w-full rounded-lg border border-border-subtle bg-elevated px-3 text-[13px] text-slate-100 outline-none focus:border-brand" onchange="_syncRuntime.ageGroupFilter=this.value;renderSync()">
              <option value="">All Ages</option>
              ${sched.ageGroups.map(ag => `<option value="${ag}" ${_syncRuntime.ageGroupFilter === ag ? 'selected' : ''}>${ag}</option>`).join('')}
            </select>
          </label>` : ''}
          ${sched.genders?.length ? `
          <label class="flex min-w-[135px] flex-col gap-1"><span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">Gender</span>
            <select class="h-9 w-full rounded-lg border border-border-subtle bg-elevated px-3 text-[13px] text-slate-100 outline-none focus:border-brand" onchange="_syncRuntime.genderFilter=this.value;renderSync()">
              <option value="">All Genders</option>
              ${sched.genders.map(g => `<option value="${g}" ${_syncRuntime.genderFilter === g ? 'selected' : ''}>${formatGenderLabel(g)}</option>`).join('')}
            </select>
          </label>` : ''}
          ${sched.categories?.length ? `
          <label class="flex min-w-[140px] flex-col gap-1"><span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">Category</span>
            <select class="h-9 w-full rounded-lg border border-border-subtle bg-elevated px-3 text-[13px] text-slate-100 outline-none focus:border-brand" onchange="_syncRuntime.categoryFilter=this.value;renderSync()">
              <option value="">All Categories</option>
              ${sched.categories.map(cat => `<option value="${cat.replace(/"/g, '&quot;')}" ${_syncRuntime.categoryFilter === cat ? 'selected' : ''}>${cat}</option>`).join('')}
            </select>
          </label>` : ''}
          <label class="flex min-w-[160px] flex-col gap-1"><span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">Team</span>
            <select class="h-9 w-full rounded-lg border border-border-subtle bg-elevated px-3 text-[13px] text-slate-100 outline-none focus:border-brand" onchange="_syncRuntime.teamFilter=this.value;renderSync()">
              <option value="">All Teams</option>
              ${sched.teams.map(t => `<option value="${t.id}" ${_syncRuntime.teamFilter === t.id ? 'selected' : ''}>${t.name}</option>`).join('')}
            </select>
          </label>
        </div>
        <button type="button" class="inline-flex h-9 cursor-pointer items-center rounded-lg border border-border-subtle bg-elevated px-3 text-xs font-semibold text-slate-200 transition hover:border-slate-600 hover:bg-card" onclick="toggleSelectAllSyncMatches(true)">Select All (${list.length})</button>
        <button type="button" class="inline-flex h-9 cursor-pointer items-center rounded-lg border border-border-subtle bg-elevated px-3 text-xs font-semibold text-slate-200 transition hover:border-slate-600 hover:bg-card" onclick="toggleSelectAllSyncMatches(false)">Deselect All</button>
      </div>
      <button type="button" class="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-brand px-4 text-[13px] font-semibold text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50" onclick="executeGeniusSync()" ${_syncRuntime.syncing || _syncRuntime.selectedMatchIds.size === 0 ? 'disabled' : ''}>
        ${_syncRuntime.syncing ? `${iconClock(14)}<span>${_syncRuntime.progressText}</span>` : `${iconDownload(14)}<span>Sync Selected (${_syncRuntime.selectedMatchIds.size})</span>`}
      </button>
    </div>

    ${list.length === 0 ? `<div class="py-6 text-center text-[13px] text-slate-400">No matches match the selected filter.</div>` : `
    <div class="overflow-x-auto rounded-xl border border-border-subtle">
      <table class="w-full border-collapse text-left text-[13px]">
        <thead class="bg-elevated text-[11px] font-bold tracking-wider text-slate-400 uppercase">
          <tr>
            <th class="w-9 px-3 py-2.5"></th>
            <th class="px-3 py-2.5">Date</th>
            <th class="px-3 py-2.5">Home</th>
            <th class="px-3 py-2.5 text-right">Score</th>
            <th class="px-3 py-2.5">Away</th>
            <th class="px-3 py-2.5">Status</th>
            <th class="px-3 py-2.5">Sync</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-border-subtle">
          ${list.map(m => {
    const checked = _syncRuntime.selectedMatchIds.has(m.gsMatchId);
    const alreadyId = matchIndex[m.gsMatchId];
    const statusBadge = m.status === 'completed'
      ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
      : m.status === 'live'
        ? 'border-rose-500/30 bg-rose-500/15 text-rose-300'
        : 'border-slate-600/40 bg-slate-700/30 text-slate-300';
    return `<tr class="hover:bg-elevated/50">
              <td class="px-3 py-2.5"><input type="checkbox" class="h-4 w-4 accent-brand" ${checked ? 'checked' : ''} onchange="toggleSyncMatch('${m.gsMatchId}', this.checked)"></td>
              <td class="px-3 py-2.5 text-xs whitespace-nowrap text-slate-400">${m.rawDate || m.dateIso.split('T')[0]}</td>
              <td class="px-3 py-2.5 font-semibold text-slate-100">${m.homeName}</td>
              <td class="px-3 py-2.5 text-right font-bold text-slate-100 tabular-nums">${m.homeScore ?? '—'} – ${m.awayScore ?? '—'}</td>
              <td class="px-3 py-2.5 font-semibold text-slate-100">${m.awayName}</td>
              <td class="px-3 py-2.5"><span class="inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${statusBadge}">${m.status}</span></td>
              <td class="px-3 py-2.5">${alreadyId
        ? `<button type="button" class="inline-flex min-h-[28px] cursor-pointer items-center gap-1 rounded-md border border-border-subtle bg-elevated px-2.5 py-1 text-xs font-semibold text-emerald-300 transition hover:border-slate-600 hover:bg-card" onclick="openBoxScore('${alreadyId}')">${iconCheck(12)}<span>Saved</span></button>`
        : `<span class="text-xs text-slate-400">Not yet</span>`}</td>
            </tr>`;
  }).join('')}
        </tbody>
      </table>
    </div>`}
  </div>`;
}

async function loadGeniusCompetition() {
  const rawUrl = document.getElementById('gs-comp-url')?.value || '';
  const seasonId = document.getElementById('gs-comp-season')?.value || '';
  const parsed = _normalizeGeniusCompUrl(rawUrl);
  if (!parsed) {
    toast('Genius Sports competition URL is invalid', 'error');
    return;
  }

  try {
    toast('Fetching competition schedule…', 'info');
    const doc = await _fetchGeniusDoc(`${parsed.baseUrl}/schedule?`);
    const sched = _parseScheduleDoc(doc, parsed.baseUrl, parsed.compId);
    _syncRuntime.fetchedSchedule = sched;
    _syncRuntime.selectedMatchIds.clear();
    _syncRuntime.teamFilter = '';

    // Save to the saved competitions list
    const comps = (await getSetting('gs_competitions', [])) || [];
    let comp = comps.find(c => c.compId === parsed.compId);
    if (!comp) {
      comp = {
        id: uuid(),
        compId: parsed.compId,
        name: sched.compName,
        url: parsed.baseUrl,
        seasonId,
        myTeamId: '',
        // Always start Ongoing: the 7-day grace rule owns auto-completion.
        status: 'ongoing',
        createdAt: now(),
      };
      _updateCompScheduleStats(comp, sched.matches);
      comp.matches = sched.matches;
      comps.push(comp);
    } else {
      if (!comp.name) comp.name = sched.compName;
      sched.compName = comp.name;
      comp.url = parsed.baseUrl;
      if (seasonId) comp.seasonId = seasonId;
      _updateCompScheduleStats(comp, sched.matches);
      applyScheduleSnapshot(comp, sched.matches);
    }
    await setSetting('gs_competitions', comps);

    _syncRuntime.activeCompId = comp.id;

    toast(`Successfully loaded ${sched.matches.length} matches from ${comp.name}`, 'success');
    await renderSync();
  } catch (err) {
    console.error('[GS Sync]', err);
    toast('Failed to load competition: ' + err.message, 'error');
  }
}

async function setCompGender(gender) {
  await setCompMeta('gender', gender);
}

async function setCompMeta(field, value) {
  const comps = (await getSetting('gs_competitions', [])) || [];
  const comp = comps.find(c => c.id === _syncRuntime.activeCompId);
  if (comp) {
    comp[field] = value;
    if (field === 'level') {
      if (value !== 'Club') comp.ageGroup = '';
      comp.gender = normalizeGenderForLevel(value, comp.gender);
    }
    await setSetting('gs_competitions', comps);

    if (field === 'level' || field === 'status') await renderSync();
  }
}

async function setCompFilter(filter) {
  _syncRuntime.compFilter = ['all', 'ongoing', 'completed'].includes(filter) ? filter : 'all';
  await renderSync();
}

async function markCompCompleted(compId) {
  const comps = (await getSetting('gs_competitions', [])) || [];
  const comp = comps.find(c => c.id === compId);
  if (!comp) return;
  comp.status = 'completed';
  await setSetting('gs_competitions', comps);
  toast(`Competition "${comp.name}" marked Completed`, 'success');
  await renderSync();
}

async function loadFotogritCompetition() {
  const rawUrl = document.getElementById('fg-comp-url')?.value || '';
  const seasonId = document.getElementById('gs-comp-season')?.value || '';
  try {
    toast('Fetching Fotogrit event schedule…', 'info');
    const sched = await loadFotogritScheduleData(rawUrl);
    _syncRuntime.sourceMode = 'fotogrit';
    _syncRuntime.fetchedSchedule = sched;
    _syncRuntime.selectedMatchIds.clear();
    _syncRuntime.teamFilter = '';
    _syncRuntime.categoryFilter = '';
    _syncRuntime.ageGroupFilter = '';
    _syncRuntime.genderFilter = '';

    const comps = (await getSetting('gs_competitions', [])) || [];
    let comp = comps.find(c => c.compId === sched.compId && c.source === 'fotogrit');
    if (!comp) {
      comp = {
        id: uuid(),
        source: 'fotogrit',
        compId: sched.compId,
        groupId: sched.groupId,
        name: sched.compName,
        url: sched.compUrl,
        seasonId,
        myTeamId: '',
        status: 'ongoing',
        createdAt: now(),
      };
      _updateCompScheduleStats(comp, sched.matches);
      comp.matches = sched.matches;
      comps.push(comp);
    } else {
      if (!comp.name) comp.name = sched.compName;
      sched.compName = comp.name;
      comp.url = sched.compUrl;
      if (seasonId) comp.seasonId = seasonId;
      _updateCompScheduleStats(comp, sched.matches);
      applyScheduleSnapshot(comp, sched.matches);
    }
    await setSetting('gs_competitions', comps);
    _syncRuntime.activeCompId = comp.id;

    toast(`Loaded ${sched.matches.length} matches from ${comp.name}`, 'success');
    await renderSync();
  } catch (err) {
    console.error('[Fotogrit Sync]', err);
    toast('Failed to load Fotogrit event: ' + err.message, 'error');
  }
}

async function saveGeniusCompName(silent = false) {
  const newName = document.getElementById('gs-comp-name-edit')?.value?.trim();
  const genderVal = document.getElementById('gs-comp-gender')?.value || '';
  const levelVal = document.getElementById('gs-comp-level')?.value || '';
  const ageVal = levelVal === 'Club' ? (document.getElementById('gs-comp-age')?.value || '') : '';
  const yearVal = document.getElementById('gs-comp-year')?.value || '';
  const statusVal = document.getElementById('gs-comp-status')?.value || '';
  if (!newName) {
    if (!silent) toast('Competition name cannot be empty', 'error');
    return null;
  }
  const comps = (await getSetting('gs_competitions', [])) || [];
  const comp = comps.find(c => c.id === _syncRuntime.activeCompId);
  if (comp) {
    comp.name = newName;
    comp.gender = genderVal;
    comp.level = levelVal;
    comp.ageGroup = ageVal;
    comp.year = yearVal;
    if (statusVal === 'ongoing' || statusVal === 'completed') comp.status = statusVal;
    await setSetting('gs_competitions', comps);
  }
  if (_syncRuntime.fetchedSchedule) {
    _syncRuntime.fetchedSchedule.compName = newName;
  }
  // Also update matches and players synced from this competition
  if (comp?.compId) {
    const matchIndex = (await getSetting('gs_match_index', {})) || {};
    const localIds = Object.values(matchIndex);
    const allPlayers = (genderVal || levelVal) ? await txGetAll('players') : [];
    const playerByName = Object.fromEntries(allPlayers.map(p => [String(p.name || '').trim().toLowerCase(), p]));
    let updatedCount = 0;
    for (const mid of localIds) {
      const gs = await getSetting(`gs_match_${mid}`, null);
      if (gs && String(gs.compId) === String(comp.compId)) {
        if (gs.gender !== genderVal || gs.level !== levelVal || (gs.ageGroup || '') !== ageVal || gs.year !== yearVal) {
          gs.gender = genderVal;
          gs.level = levelVal;
          gs.ageGroup = ageVal;
          gs.year = yearVal;
          await setSetting(`gs_match_${mid}`, gs);
        }
        if (genderVal || levelVal) {
          for (const bp of [...(gs.homeBox || []), ...(gs.awayBox || [])]) {
            const pRec = playerByName[String(bp.name || '').trim().toLowerCase()];
            if (pRec) {
              let pChanged = false;
              if (genderVal && !pRec.gender) { pRec.gender = genderVal; pChanged = true; }
              if (levelVal && !pRec.level) { pRec.level = levelVal; pChanged = true; }
              if (pChanged) {
                pRec.updated_at = now();
                await txPut('players', pRec);
              }
            }
          }
        }
        const m = await txGet('matches', mid);
        if (m && m.competition !== newName) {
          m.competition = newName;
          m.updated_at = now();
          await txPut('matches', m);
          updatedCount++;
        }
      }
    }
    if (!silent) {
      toast(updatedCount > 0 ? `Competition saved & ${updatedCount} matches updated` : 'Competition settings saved', 'success');
      await renderSync();
    }
  } else if (!silent) {
    toast('Competition settings saved', 'success');
    await renderSync();
  }
  return newName;
}

async function selectSavedCompetition(compId) {
  const comps = (await getSetting('gs_competitions', [])) || [];
  const comp = comps.find(c => c.id === compId);
  if (!comp) return;
  _syncRuntime.activeCompId = comp.id;
  if (comp.source === 'fotogrit') {
    _syncRuntime.sourceMode = 'fotogrit';
    await renderSync();
    const input = document.getElementById('fg-comp-url');
    if (input) input.value = comp.url || comp.compId;
    await loadFotogritCompetition();
    return;
  }
  _syncRuntime.sourceMode = 'genius';
  await renderSync();
  const input = document.getElementById('gs-comp-url');
  if (input) input.value = comp.url;
  await loadGeniusCompetition();
}

async function deleteSavedCompetition(compId) {
  const { comp, matchCount } = await countCompetitionMatches(compId);
  if (!comp) return;
  const label = comp.name || comp.compId || compId;
  const ok = confirm(
    `Delete competition "${label}"?\n\nThis will permanently delete ${matchCount} match(es) and all related rosters, player stats, team stats, period scores, events, and shot charts.\n\nPlayer profiles will remain intact.\n\nContinue?`,
  );
  if (!ok) return;

  const res = await deleteCompetitionCascade(compId);
  if (!res?.deleted) {
    toast('Competition not found', 'error');
    return;
  }
  if (_syncRuntime.activeCompId === compId) {
    _syncRuntime.activeCompId = res.remainingComps?.[0]?.id || null;
    _syncRuntime.fetchedSchedule = null;
  }
  toast(`Deleted "${label}" and ${res.deletedMatches} match(es).`, 'success');
  await renderSync();
}

async function setCompMyTeam(teamId) {
  const comps = (await getSetting('gs_competitions', [])) || [];
  const comp = comps.find(c => c.id === _syncRuntime.activeCompId);
  if (comp) {
    comp.myTeamId = teamId;
    await setSetting('gs_competitions', comps);
  }
  await renderSync();
}

function toggleSyncMatch(gsMatchId, checked) {
  if (checked) _syncRuntime.selectedMatchIds.add(gsMatchId);
  else _syncRuntime.selectedMatchIds.delete(gsMatchId);
  renderSync();
}

function toggleSelectAllSyncMatches(selectAll) {
  const sched = _syncRuntime.fetchedSchedule;
  if (!sched) return;
  let list = sched.matches || [];
  if (_syncRuntime.statusFilter !== 'all') list = list.filter(m => m.status === _syncRuntime.statusFilter);
  if (_syncRuntime.categoryFilter) list = list.filter(m => m.category === _syncRuntime.categoryFilter);
  if (_syncRuntime.ageGroupFilter) list = list.filter(m => m.ageGroup === _syncRuntime.ageGroupFilter);
  if (_syncRuntime.genderFilter) list = list.filter(m => m.gender === _syncRuntime.genderFilter);
  if (_syncRuntime.teamFilter) list = list.filter(m => m.homeTeamId === _syncRuntime.teamFilter || m.awayTeamId === _syncRuntime.teamFilter);

  if (selectAll) list.forEach(m => _syncRuntime.selectedMatchIds.add(m.gsMatchId));
  else list.forEach(m => _syncRuntime.selectedMatchIds.delete(m.gsMatchId));
  renderSync();
}

async function executeGeniusSync() {
  const sched = _syncRuntime.fetchedSchedule;
  if (!sched || _syncRuntime.selectedMatchIds.size === 0 || _syncRuntime.syncing) return;

  // Save the competition name being edited before sync starts
  const editedName = await saveGeniusCompName(true);

  const genderVal = document.getElementById('gs-comp-gender')?.value || '';
  const levelVal = document.getElementById('gs-comp-level')?.value || '';
  const ageVal = levelVal === 'Club' ? (document.getElementById('gs-comp-age')?.value || '') : '';
  const yearVal = document.getElementById('gs-comp-year')?.value || '';
  const comps = (await getSetting('gs_competitions', [])) || [];
  const comp = comps.find(c => c.id === _syncRuntime.activeCompId) || {
    compId: sched.compId,
    name: editedName || sched.compName,
    gender: genderVal,
    level: levelVal,
    ageGroup: ageVal,
    year: yearVal,
    seasonId: '',
    myTeamId: '',
  };
  if (editedName) comp.name = editedName;
  comp.gender = genderVal;
  comp.level = levelVal;
  comp.ageGroup = ageVal;
  comp.year = yearVal;

  const targets = sched.matches.filter(m => _syncRuntime.selectedMatchIds.has(m.gsMatchId));
  _syncRuntime.syncing = true;
  _syncRuntime.lastSyncSummary = null;
  let done = 0, failed = 0;
  const failedMatches = [];

  const isFotogrit = sched.source === 'fotogrit';
  for (const m of targets) {
    _syncRuntime.progressText = `${done + 1}/${targets.length}...`;
    await renderSync();
    try {
      if (isFotogrit) await _syncSingleFotogritMatch(comp, m);
      else await _syncSingleMatch(comp, m);
      done++;
    } catch (err) {
      console.error(isFotogrit ? '[Fotogrit Sync Match Error]' : '[GS Sync Match Error]', m.gsMatchId, err);
      failed++;
      failedMatches.push(_formatMatchFailure(m, err, comp.name || sched.compName || ''));
    }
  }

  _syncRuntime.syncing = false;
  _syncRuntime.progressText = '';
  _syncRuntime.selectedMatchIds.clear();
  _syncRuntime.lastSyncSummary = failed > 0
    ? { source: 'manual', done, failed, failedMatches }
    : null;

  if (failed === 0) toast(`Successfully synced ${done} matches (Box Score & Shot Chart)!`, 'success');
  else toast(`Sync finished: ${done} done, ${failed} failed.`, 'warning');

  await renderSync();
}

export {
  setSyncSourceMode,
  dismissSyncSummary,
  renderSync,
  _renderFetchedScheduleCard,
  loadGeniusCompetition,
  loadFotogritCompetition,
  setCompGender,
  setCompMeta,
  setCompFilter,
  markCompCompleted,
  saveGeniusCompName,
  selectSavedCompetition,
  deleteSavedCompetition,
  setCompMyTeam,
  toggleSyncMatch,
  toggleSelectAllSyncMatches,
  executeGeniusSync,
};
