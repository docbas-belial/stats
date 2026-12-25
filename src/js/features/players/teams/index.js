import { normalizeGender } from '../../../shared/utils/match-utils.js';
import { getFacetedFilterOptions, resolveAutoLevel, sortAgeGroups } from '../../../shared/ui/filter-options.js';
import { setActiveTeam, syncActiveTeam } from '../../../shared/ui/active-team.js';
import { iconDownload, iconX } from '../../../shared/ui/icons.js';
import { UI_FIELD_CLS, uiButton } from '../../../shared/ui/ui.js';
import {
  getTeamMatchGender,
  getTeamMatchLevel,
  getTeamsBaseData,
  buildTeamProfileData,
} from './data.js';

// ============================================================
// TEAMS (#team — Team Profile, Competitions, Top 3 Performance)
// ============================================================

const TEAMS_FILTER_STORAGE_KEY = 'ys_teams_filters_v1';

const safeHtml = value => (typeof escapeHtml === 'function'
  ? escapeHtml(value)
  : String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])));

function _persistTeamsFilters() {
  try {
    sessionStorage.setItem(TEAMS_FILTER_STORAGE_KEY, JSON.stringify({
      year: state.teamsYear || '',
      comp: state.teamsComp || '',
      level: state.teamsLevel || '',
      ageGroup: state.teamsAgeGroup || '',
      gender: state.teamsGender || '',
      team: state.teamsTeam || '',
      metric: state.teamsMetric || 'total',
    }));
  } catch {
    // Ignore storage errors in restricted environments
  }
}

function _restoreTeamsFiltersIfNeeded() {
  if (state.teamsYear || state.teamsComp || state.teamsLevel || state.teamsAgeGroup || state.teamsGender || state.teamsTeam) {
    return;
  }
  try {
    const raw = sessionStorage.getItem(TEAMS_FILTER_STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== 'object') return;
    state.teamsYear = saved.year || '';
    state.teamsComp = saved.comp || '';
    state.teamsLevel = saved.level || '';
    state.teamsAgeGroup = saved.ageGroup || '';
    state.teamsGender = saved.gender || '';
    state.teamsTeam = saved.team || '';
    if (saved.metric) state.teamsMetric = saved.metric;
  } catch {
    // Ignore malformed session data
  }
}

async function changeTeamsFilter(type, value) {
  if (type === 'team') state.teamsTeam = setActiveTeam(decodeURIComponent(value));
  if (type === 'comp') state.teamsComp = decodeURIComponent(value);
  if (type === 'level') {
    state.teamsLevel = value;
    if (value !== 'Club') state.teamsAgeGroup = '';
    state.teamsGender = normalizeGenderForLevel(value, state.teamsGender);
  }
  if (type === 'ageGroup') state.teamsAgeGroup = value;
  if (type === 'year') state.teamsYear = value;
  if (type === 'gender') state.teamsGender = value;
  _persistTeamsFilters();
  await renderTeams();
}

async function clearTeamsFilters() {
  state.teamsTeam = '';
  setActiveTeam('');
  state.teamsComp = '';
  state.teamsLevel = '';
  state.teamsAgeGroup = '';
  state.teamsYear = '';
  state.teamsGender = '';
  _persistTeamsFilters();
  await renderTeams();
}

async function changeTeamsMetric(metric) {
  state.teamsMetric = metric === 'average' ? 'average' : 'total';
  _persistTeamsFilters();
  await renderTeams();
}

function exportActiveTeamReport() {
  _persistTeamsFilters();
  try {
    sessionStorage.setItem('ys_vrc_prefill_v1', JSON.stringify({
      year: state.teamsYear || '',
      competition: state.teamsComp || '',
      level: state.teamsLevel || '',
      gender: state.teamsGender || '',
      team: state.teamsTeam || '',
    }));
  } catch {
    // Ignore storage errors in restricted environments
  }
  navigate('export');
}

function _renderHeroHeader({
  selectedTeam, subtitleLevel, subtitleGender, hasFilters, filterColumnsClass,
  allYears, allComps, availableLevels, availableAges, availableGenders, allTeams,
}) {
  return `
  <section class="rounded-xl border border-border-subtle bg-surface p-4 sm:px-5 sm:py-4">
    <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div>
        <div class="flex flex-wrap items-center gap-2">
          <span class="px-2 py-0.5 rounded-md bg-brand/20 border border-brand/40 text-brand-light text-[10px] font-extrabold tracking-wider uppercase">YOUR STATS</span>
          <span class="text-xs font-extrabold tracking-wider uppercase text-slate-300">TEAM PROFILE</span>
        </div>
        <h1 class="text-lg sm:text-xl font-extrabold text-white tracking-tight mt-1 mb-0">${safeHtml(selectedTeam || 'Team Overview')}</h1>
        <div class="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-1">
          ${selectedTeam ? `
            <span class="font-semibold text-slate-200">${safeHtml(state.teamsComp || 'All Competitions')}</span>
            <span>•</span>
            <span>${safeHtml(subtitleLevel)}</span>
            <span>•</span>
            <span>${safeHtml(subtitleGender)}</span>
          ` : `
            <span>Select a team below to view competitions, roster depth, win-loss record &amp; Top 3 team performance</span>
          `}
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        ${selectedTeam ? uiButton({ label: 'Export PNG / PDF', icon: iconDownload(14), variant: 'primary', size: 'sm', onclick: 'exportActiveTeamReport()' }) : ''}
        ${hasFilters ? uiButton({ label: 'Reset', icon: iconX(14), variant: 'secondary', size: 'sm', onclick: 'clearTeamsFilters()' }) : ''}
      </div>
    </div>

    <div class="mt-3 pt-3 gap-2.5 sm:gap-3 ${filterColumnsClass} ys-shared-filter-grid border-t border-border-subtle/80">
      <label class="flex flex-col gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Year</span>
        <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="teams-year-filter" onchange="changeTeamsFilter('year', this.value)">
          <option value="">All Years</option>
          ${allYears.map(y => `<option value="${y}" ${state.teamsYear === y ? 'selected' : ''}>${y}</option>`).join('')}
        </select>
      </label>

      <label class="flex flex-col gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Competition</span>
        <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="teams-comp-filter" onchange="changeTeamsFilter('comp', this.value)">
          <option value="">All Competitions</option>
          ${allComps.map(c => `<option value="${encodeURIComponent(c)}" ${state.teamsComp === c ? 'selected' : ''}>${safeHtml(c)}</option>`).join('')}
        </select>
      </label>

      <label class="flex flex-col gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Level</span>
        <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="teams-level-filter" onchange="changeTeamsFilter('level', this.value)">
          <option value="">All Levels</option>
          ${availableLevels.map(lv => `<option value="${lv}" ${state.teamsLevel === lv ? 'selected' : ''}>${lv}</option>`).join('')}
        </select>
      </label>

      ${state.teamsLevel === 'Club' ? `
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Age Group</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="teams-age-filter" onchange="changeTeamsFilter('ageGroup', this.value)">
            <option value="">All U8–U18</option>
            ${availableAges.map(a => `<option value="${a}" ${state.teamsAgeGroup === a ? 'selected' : ''}>${a}</option>`).join('')}
          </select>
        </label>
      ` : ''}

      <label class="flex flex-col gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Gender</span>
        <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="teams-gender-filter" onchange="changeTeamsFilter('gender', this.value)">
          <option value="">All Genders</option>
          ${availableGenders.map(g => `<option value="${g}" ${state.teamsGender === g ? 'selected' : ''}>${g === 'Putra' ? 'Men' : g === 'Putri' ? 'Women' : g}</option>`).join('')}
          ${isMixGenderAllowed(state.teamsLevel) ? `<option value="MIX" ${state.teamsGender === 'MIX' ? 'selected' : ''}>MIX</option>` : ''}
        </select>
      </label>

      <label class="flex flex-col gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wider text-brand-light">Team</span>
        <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="teams-team-filter" onchange="changeTeamsFilter('team', this.value)">
          <option value="" ${!selectedTeam ? 'selected' : ''}>Select Team…</option>
          ${allTeams.map(tm => `<option value="${encodeURIComponent(tm)}" ${selectedTeam === tm ? 'selected' : ''}>${safeHtml(tm)}</option>`).join('')}
        </select>
      </label>
    </div>
  </section>`;
}

function _renderPerformanceCategory(category, teamPlayersList, topMetric) {
  const value = p => category[topMetric](p);
  const topPlayers = [...teamPlayersList]
    .filter(p => p.gp > 0 && (!category.fg || p.fga > 0))
    .sort((a, b) => value(b) - value(a))
    .slice(0, 3);

  return `
  <div class="min-w-0 rounded-xl bg-card border border-border-subtle px-4 py-3.5">
    <div class="mb-2.5 flex items-center justify-between">
      <span class="text-xs font-extrabold uppercase tracking-wider ${category.accent}">${category.label}</span>
      <span class="text-[10px] font-mono uppercase text-slate-500">${topMetric === 'average' ? 'Per Game' : 'Total'}</span>
    </div>
    ${topPlayers.length ? `
      <div class="divide-y divide-border-subtle/80">
        ${topPlayers.map((p, idx) => `
          <div class="py-1.5 flex items-center justify-between gap-2 min-w-0 ${p.id ? 'cursor-pointer hover:text-brand-light transition' : ''}" ${p.id ? `onclick="showPlayerStats('${p.id}')"` : ''}>
            <span class="min-w-0 flex-1 flex items-center gap-1.5 text-xs font-medium text-slate-200">
              <span class="font-mono text-slate-500 shrink-0">${idx + 1}.</span>
              <span class="truncate">${safeHtml(p.name)}</span>
              <span class="shrink-0 rounded bg-elevated px-1.5 py-px text-[10px] font-mono tabular-nums text-slate-400">${p.gp} GP</span>
            </span>
            <span class="text-xs font-extrabold font-mono tabular-nums text-white whitespace-nowrap">
              ${category.fg ? `${value(p).toFixed(1)}% <span class="font-normal text-slate-400">(${p.fgm}/${p.fga})</span>` : value(p).toFixed(1)}
            </span>
          </div>
        `).join('')}
      </div>
    ` : '<div class="text-xs text-slate-500 py-2">No data</div>'}
  </div>`;
}

async function renderTeams() {
  const content = document.getElementById('content');
  _restoreTeamsFiltersIfNeeded();
  syncActiveTeam('teamsTeam');

  const baseData = await getTeamsBaseData();
  const { gsByMatch, metaByMatch, uniqueCompleted, filterRows, getMatchCompetition } = baseData;
  const filterOptions = getFacetedFilterOptions(filterRows, {
    year: state.teamsYear,
    competition: state.teamsComp,
    level: state.teamsLevel,
    ageGroup: state.teamsLevel === 'Club' ? state.teamsAgeGroup : '',
    gender: normalizeGender(state.teamsGender),
    team: state.teamsTeam,
  });
  state.teamsLevel = resolveAutoLevel(state.teamsTeam, state.teamsLevel, filterOptions.level);
  const availableAges = sortAgeGroups(filterOptions.ageGroup);
  if (state.teamsLevel === 'Club' && state.teamsAgeGroup && !availableAges.includes(state.teamsAgeGroup)) {
    state.teamsAgeGroup = '';
  }

  const yearByMatch = {};
  const levelByMatch = {};
  const ageByMatch = {};
  const compSet = new Set();
  const yearSet = new Set();
  const teamMatchCounts = new Map();

  for (const m of uniqueCompleted) {
    const gs = gsByMatch[m.id];
    const compMeta = getMatchCompetition(m, gs);
    const yr = metaByMatch[m.id]?.year || (m.date || '').slice(0, 4) || '';
    const lv = metaByMatch[m.id]?.level || getTeamMatchLevel(m, gs, compMeta);
    const ag = metaByMatch[m.id]?.ageGroup || gs?.ageGroup || m.ageGroup || '';
    const gd = metaByMatch[m.id]?.gender || getTeamMatchGender(m, gs, compMeta);
    yearByMatch[m.id] = yr;
    levelByMatch[m.id] = lv;
    ageByMatch[m.id] = ag;

    const competition = metaByMatch[m.id]?.competition || m.competition;
    if (competition) compSet.add(competition);
    if (yr) yearSet.add(yr);

    if (state.teamsLevel && lv !== state.teamsLevel) continue;
    if (state.teamsLevel === 'Club' && state.teamsAgeGroup && ag !== state.teamsAgeGroup) continue;
    if (state.teamsYear && yr !== state.teamsYear) continue;
    if (state.teamsComp && competition !== state.teamsComp) continue;
    if (state.teamsGender && normalizeGender(gd) !== normalizeGender(state.teamsGender)) continue;

    if (m.home_team) teamMatchCounts.set(m.home_team, (teamMatchCounts.get(m.home_team) || 0) + 1);
    if (m.opponent) teamMatchCounts.set(m.opponent, (teamMatchCounts.get(m.opponent) || 0) + 1);
  }

  const allComps = filterOptions.competition.sort((a, b) => a.localeCompare(b));
  const allYears = filterOptions.year.sort((a, b) => b.localeCompare(a));
  const allTeams = filterOptions.team.sort((a, b) => a.localeCompare(b));
  const availableLevels = filterOptions.level;
  const availableGenders = filterOptions.gender;
  const quickPickTeams = [...teamMatchCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 6);

  if (state.teamsComp && !compSet.has(state.teamsComp)) state.teamsComp = '';
  if (state.teamsYear && !yearSet.has(state.teamsYear)) state.teamsYear = '';
  if (state.teamsTeam && !teamMatchCounts.has(state.teamsTeam)) state.teamsTeam = '';
  const selectedTeam = state.teamsTeam;

  let teamMatches = [];
  if (selectedTeam) {
    teamMatches = uniqueCompleted.filter(m => String(m.home_team || '').trim().toLowerCase() === String(selectedTeam).trim().toLowerCase()
      || String(m.opponent || '').trim().toLowerCase() === String(selectedTeam).trim().toLowerCase());
    if (state.teamsLevel) teamMatches = teamMatches.filter(m => levelByMatch[m.id] === state.teamsLevel);
    if (state.teamsLevel === 'Club' && state.teamsAgeGroup) teamMatches = teamMatches.filter(m => ageByMatch[m.id] === state.teamsAgeGroup);
    if (state.teamsYear) teamMatches = teamMatches.filter(m => yearByMatch[m.id] === state.teamsYear);
    if (state.teamsComp) teamMatches = teamMatches.filter(m => (metaByMatch[m.id]?.competition || m.competition) === state.teamsComp);
    if (state.teamsGender) teamMatches = teamMatches.filter(m => normalizeGender(metaByMatch[m.id]?.gender) === normalizeGender(state.teamsGender));
  }

  const teamLevelSet = new Set();
  const teamGenderSet = new Set();
  for (const m of teamMatches) {
    const lv = levelByMatch[m.id];
    const gd = normalizeGender(metaByMatch[m.id]?.gender);
    if (lv) teamLevelSet.add(lv);
    if (gd) teamGenderSet.add(gd);
  }
  const subtitleLevel = state.teamsLevel || ([...teamLevelSet].join(' / ') || 'All Levels');
  const subtitleGender = state.teamsGender || ([...teamGenderSet].join(' / ') || 'All Genders');
  const hasFilters = Boolean(selectedTeam || state.teamsComp || state.teamsLevel || state.teamsAgeGroup || state.teamsYear || state.teamsGender);
  const filterColumnsClass = state.teamsLevel === 'Club'
    ? 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5'
    : 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5';

  const heroHeader = _renderHeroHeader({
    selectedTeam, subtitleLevel, subtitleGender, hasFilters, filterColumnsClass,
    allYears, allComps, availableLevels, availableAges, availableGenders, allTeams,
  });

  if (!selectedTeam) {
    content.innerHTML = `<div class="flex flex-col gap-5">${heroHeader}
    <section class="rounded-2xl border border-border-subtle bg-surface px-6 py-11 text-center">
      <div class="w-12 h-12 rounded-2xl bg-brand/15 border border-brand/30 text-brand-light flex items-center justify-center mx-auto mb-3">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
      </div>
      <h2 class="text-base sm:text-lg font-extrabold text-white m-0">Select a Team First</h2>
      <div class="text-xs sm:text-sm text-slate-400 mt-1.5 mx-auto max-w-[460px]">
        Choose a team from the filter bar above or tap one of the active teams below to inspect its full profile and performance leaders.
      </div>
      ${quickPickTeams.length ? `
        <div class="flex flex-wrap items-center justify-center gap-2.5 mt-5">
          ${quickPickTeams.map(([tm, count]) => `
            <div role="button" tabindex="0" onclick="changeTeamsFilter('team', '${encodeURIComponent(tm)}')" onkeydown="if(event.key==='Enter'||event.key===' ')changeTeamsFilter('team', '${encodeURIComponent(tm)}')" class="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-card hover:bg-brand/20 border border-border-subtle hover:border-brand/50 text-xs font-bold text-slate-200 hover:text-white transition cursor-pointer">
              <span>${safeHtml(tm)}</span>
              <span class="px-1.5 py-0.5 rounded bg-elevated text-[10px] font-mono tabular-nums text-slate-400">${count} GP</span>
            </div>
          `).join('')}
        </div>
      ` : ''}
    </section></div>`;
    return;
  }

  const {
    views, wins, losses, winRate, avgPts, avgOpp, diffNum, avgDiff,
    last5, recentForm, offRtg, defRtg, netRtg, netRtgPositive, efgPct,
    compList, teamPlayersList,
  } = await buildTeamProfileData(selectedTeam, teamMatches, baseData);

  const topMetric = state.teamsMetric === 'average' ? 'average' : 'total';
  const performanceCategories = [
    { label: 'PTS', accent: 'text-emerald-400', total: p => p.pts, average: p => p.ppg },
    { label: 'FG%', accent: 'text-blue-400', total: p => p.fgPctVal, average: p => p.fgPctVal, fg: true },
    { label: 'REB', accent: 'text-amber-400', total: p => p.trb, average: p => p.rpg },
    { label: 'AST', accent: 'text-purple-400', total: p => p.ast, average: p => p.ast / p.gp },
    { label: 'TO', accent: 'text-rose-400', total: p => p.tov, average: p => p.tov / p.gp },
    { label: 'EFF', accent: 'text-cyan-400', total: p => p.effTotal, average: p => p.effAvg },
  ];

  content.innerHTML = `<div class="flex flex-col gap-5">${heroHeader}
    <section class="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
      <div class="rounded-xl bg-card border border-border-subtle px-4.5 py-4">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Total Players</div>
        <div class="mt-1.5 leading-[1.15] text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-brand-light">${teamPlayersList.length}</div>
        <div class="mt-1.5 text-xs text-slate-400">Players on active roster</div>
      </div>

      <div class="rounded-xl bg-card border border-border-subtle px-4.5 py-4">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Competitions</div>
        <div class="mt-1.5 leading-[1.15] text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-purple-400">${compList.length}</div>
        <div class="mt-1.5 text-xs text-slate-400">${views.length} total matches</div>
      </div>

      <div class="rounded-xl bg-card border border-border-subtle px-4.5 py-4">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Record</div>
        <div class="mt-1.5 leading-[1.15] text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-emerald-400">${wins}–${losses}</div>
        <div class="mt-1.5 text-xs text-slate-400">Win Rate: ${winRate}</div>
      </div>

      <div class="rounded-xl bg-card border border-border-subtle px-4.5 py-4">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Avg Points</div>
        <div class="mt-1.5 leading-[1.15] text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-amber-court">${avgPts}</div>
        <div class="mt-1.5 text-xs text-slate-400">Opp: ${avgOpp} PPG • Diff <span class="font-mono font-bold tabular-nums ${diffNum != null && diffNum >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${avgDiff}</span></div>
      </div>
    </section>

    <section class="rounded-2xl border border-border-subtle bg-surface px-5.5 py-5">
      <div class="mb-3.5 flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <span class="text-xs font-extrabold uppercase tracking-wider text-slate-200">Last 5 Matches</span>
          <span class="text-[11px] text-slate-500 hidden sm:inline">• Click any match to inspect box score</span>
        </div>
        <span class="text-xs font-mono text-slate-400">Recent Form: <strong class="text-slate-200">${recentForm}</strong></span>
      </div>

      ${last5.length ? `
        <div class="grid grid-cols-1 sm:grid-cols-5 gap-3">
          ${last5.map(v => {
    const win = (v.myScore || 0) > (v.oppScore || 0);
    const dateLabel = v.m.date && !Number.isNaN(Date.parse(v.m.date))
      ? new Date(v.m.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
      : '—';
    return `
              <div role="button" tabindex="0" onclick="openBoxScore('${v.m.id}')" onkeydown="if(event.key==='Enter'||event.key===' ')openBoxScore('${v.m.id}')" class="px-3.5 py-3 gap-1.5 rounded-xl bg-card border border-border-subtle hover:border-brand/60 flex sm:flex-col items-center sm:items-stretch justify-between text-left transition cursor-pointer">
                <div class="flex items-center justify-between gap-2">
                  <span class="px-2 py-0.5 rounded text-[10px] font-extrabold ${win ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'}">${win ? 'W' : 'L'}</span>
                  <span class="text-[11px] font-mono text-slate-400">${dateLabel}</span>
                </div>
                <div class="text-xs font-semibold text-slate-200 truncate" title="${safeHtml(v.oppLabel)}">${safeHtml(v.oppLabel)}</div>
                <div class="text-sm font-extrabold font-mono tabular-nums text-white">${v.myScore ?? '—'} - ${v.oppScore ?? '—'}</div>
              </div>
            `;
  }).join('')}
        </div>
      ` : '<div class="text-xs text-slate-400 text-center py-6">No completed matches in this scope.</div>'}
    </section>

    <section class="rounded-2xl border border-border-subtle bg-surface px-5.5 py-5">
      <div class="mb-3.5 flex flex-wrap items-center justify-between gap-2">
        <span class="text-xs font-extrabold uppercase tracking-wider text-slate-200">Top 3 Team Performance</span>
        <div class="inline-flex rounded-xl bg-card border border-border-subtle p-1 gap-1">
          <div role="button" tabindex="0" class="px-3.5 py-[5px] rounded-lg text-xs font-semibold transition cursor-pointer ${topMetric === 'total' ? 'bg-brand text-white shadow' : 'text-slate-400 hover:text-white'}" onclick="changeTeamsMetric('total')">Total</div>
          <div role="button" tabindex="0" class="px-3.5 py-[5px] rounded-lg text-xs font-semibold transition cursor-pointer ${topMetric === 'average' ? 'bg-brand text-white shadow' : 'text-slate-400 hover:text-white'}" onclick="changeTeamsMetric('average')">Average</div>
        </div>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        ${performanceCategories.map(cat => _renderPerformanceCategory(cat, teamPlayersList, topMetric)).join('')}
      </div>
    </section>

    <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <section class="rounded-2xl border border-border-subtle bg-surface px-5.5 py-5">
        <div class="mb-3.5 flex items-center justify-between gap-2">
          <span class="text-xs font-extrabold uppercase tracking-wider text-slate-200">Efficiency Snapshot</span>
          <span class="text-[10px] font-mono text-slate-500">Per 100 Poss</span>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div class="rounded-xl bg-card border border-border-subtle px-4 py-3.5">
            <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Off Rating</div>
            <div class="mt-1.5 leading-[1.15] text-2xl font-extrabold font-mono tabular-nums text-emerald-400">${offRtg}</div>
          </div>
          <div class="rounded-xl bg-card border border-border-subtle px-4 py-3.5">
            <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Def Rating</div>
            <div class="mt-1.5 leading-[1.15] text-2xl font-extrabold font-mono tabular-nums text-brand-light">${defRtg}</div>
          </div>
          <div class="rounded-xl bg-card border border-border-subtle px-4 py-3.5">
            <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Net Rating</div>
            <div class="mt-1.5 leading-[1.15] text-2xl font-extrabold font-mono tabular-nums ${netRtgPositive ? 'text-amber-court' : 'text-rose-400'}">${netRtg}</div>
          </div>
          <div class="rounded-xl bg-card border border-border-subtle px-4 py-3.5">
            <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Effective FG%</div>
            <div class="mt-1.5 leading-[1.15] text-2xl font-extrabold font-mono tabular-nums text-white">${efgPct}</div>
          </div>
        </div>
      </section>

      <section class="lg:col-span-2 rounded-2xl border border-border-subtle bg-surface px-5.5 py-5">
        <div class="mb-3.5 flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="text-xs font-extrabold uppercase tracking-wider text-slate-200">Competitions</span>
            <span class="text-[11px] text-slate-500 hidden sm:inline">• Click row to filter competition</span>
          </div>
          ${state.teamsComp ? `
            <div role="button" tabindex="0" onclick="changeTeamsFilter('comp', '')" class="px-2.5 py-[3px] rounded-lg bg-brand/20 border border-brand/40 text-brand-light hover:text-white text-[11px] font-semibold cursor-pointer">Show All Competitions</div>
          ` : ''}
        </div>
        ${compList.length === 0 ? '<div class="text-xs text-slate-400 text-center py-6">No competitions yet</div>' : `
          <div class="rounded-xl overflow-hidden border border-border-subtle bg-card">
            <div class="overflow-x-auto">
              <table class="w-full text-xs border-collapse">
                <thead>
                  <tr class="bg-surface/70 text-slate-400 border-b border-border-subtle">
                    <th class="px-3.5 py-2.5 text-[11px] text-left font-bold uppercase tracking-wider">Competition</th>
                    <th class="px-3.5 py-2.5 text-[11px] text-left font-bold uppercase tracking-wider">Level</th>
                    <th class="px-3.5 py-2.5 text-[11px] text-center font-bold uppercase tracking-wider">GP</th>
                    <th class="px-3.5 py-2.5 text-[11px] text-center font-bold uppercase tracking-wider">W–L</th>
                    <th class="px-3.5 py-2.5 text-[11px] text-center font-bold uppercase tracking-wider">PPG</th>
                    <th class="px-3.5 py-2.5 text-[11px] text-center font-bold uppercase tracking-wider">Opp PPG</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-border-subtle/80">
                  ${compList.map(c => `
                    <tr onclick="changeTeamsFilter('comp', '${encodeURIComponent(c.name)}')" class="hover:bg-elevated/70 transition cursor-pointer ${state.teamsComp === c.name ? 'bg-brand/15' : ''}">
                      <td class="px-3.5 py-[11px] text-[13px] font-semibold text-white">
                        <span class="inline-flex items-center gap-1.5">
                          <span>${safeHtml(c.name)}</span>
                          <span class="text-brand-light text-[11px]">→</span>
                        </span>
                      </td>
                      <td class="px-3.5 py-[11px] text-[13px] text-slate-400">${safeHtml(c.level)}${c.gender !== '—' ? ` · ${safeHtml(c.gender)}` : ''}</td>
                      <td class="px-3.5 py-[11px] text-[13px] text-center font-mono tabular-nums text-slate-200">${c.gp}</td>
                      <td class="px-3.5 py-[11px] text-[13px] text-center font-mono tabular-nums font-bold text-emerald-400">${c.w}–${c.l}</td>
                      <td class="px-3.5 py-[11px] text-[13px] text-center font-mono tabular-nums font-semibold text-white">${(c.pts / c.gp).toFixed(1)}</td>
                      <td class="px-3.5 py-[11px] text-[13px] text-center font-mono tabular-nums text-slate-400">${(c.oppPts / c.gp).toFixed(1)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        `}
      </section>
    </div>
  </div>`;
}

Object.assign(window, {
  changeTeamsFilter,
  clearTeamsFilters,
  changeTeamsMetric,
  exportActiveTeamReport,
  renderTeams,
});

export { renderTeams };
