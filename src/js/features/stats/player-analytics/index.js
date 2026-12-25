import {
  filterMatchesByScope,
  fmtMinutesAvg,
  fmtMinutesTotal,
  fmtPctStr,
} from '../../../shared/utils/match-utils.js';
import { normalizeGenderForLevel } from '../../../shared/config/constants.js';
import { getFacetedFilterOptions, resolveAutoLevel, sortAgeGroups } from '../../../shared/ui/filter-options.js';
import { setActiveTeam, syncActiveTeam } from '../../../shared/ui/active-team.js';
import { UI_FIELD_CLS, uiButton, closeModal } from '../../../shared/ui/ui.js';
import { openPlayerReport } from '../../../app/router.js';
import { iconDownload, iconReset, iconUsers } from '../../../shared/ui/icons.js';
import { getPlayerAnalyticsBaseData, buildPlayerAnalyticsRows } from './data.js';
import { showPlayerAnalyticsFibaModal } from './modal.js';

// ============================================================
// PLAYER ANALYTICS (Multi-Team Advanced Efficiency & Splits)
// ============================================================

const PA_FILTER_STORAGE_KEY = 'ys_pa_filters_v1';

let _paViewMode = 'all';       // 'all' | 'shooting' | 'allaround'
let _paStatMode = 'average';   // 'average' | 'total'
let _paSortKey = 'number';
let _paSortDir = 'asc';        // 'asc' | 'desc'

const safeHtml = value => (typeof escapeHtml === 'function'
  ? escapeHtml(value)
  : String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])));

const encodeParam = val => encodeURIComponent(String(val ?? '')).replace(/'/g, '%27');

function safeDecode(val) {
  const str = String(val ?? '');
  try {
    return decodeURIComponent(str);
  } catch {
    return str;
  }
}

function _persistPlayerAnalyticsFilters() {
  try {
    sessionStorage.setItem(PA_FILTER_STORAGE_KEY, JSON.stringify({
      year: state.paYear || '',
      competition: state.paCompetition || '',
      level: state.paLevel || '',
      ageGroup: state.paAgeGroup || '',
      gender: state.paGender || '',
      team: state.paTeam || '',
    }));
  } catch {
    // Ignore storage errors in restricted environments
  }
}

function _restorePlayerAnalyticsFiltersIfNeeded() {
  if (state.paYear || state.paCompetition || state.paLevel || state.paAgeGroup || state.paGender || state.paTeam) {
    return;
  }
  try {
    const raw = sessionStorage.getItem(PA_FILTER_STORAGE_KEY) || sessionStorage.getItem('ys_teams_filters_v1');
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== 'object') return;
    state.paYear = saved.year || '';
    state.paCompetition = saved.competition || saved.comp || '';
    state.paLevel = saved.level || '';
    state.paAgeGroup = saved.ageGroup || '';
    state.paGender = saved.gender || '';
    state.paTeam = saved.team || '';
  } catch {
    // Ignore malformed session data
  }
}

function changePlayerAnalyticsViewMode(mode) {
  _paViewMode = ['all', 'shooting', 'allaround'].includes(mode) ? mode : 'all';
  renderPlayerAnalytics();
}

function changePlayerAnalyticsStatMode(mode) {
  _paStatMode = mode === 'total' ? 'total' : 'average';
  renderPlayerAnalytics();
}

function exportActivePlayerAnalytics() {
  _persistPlayerAnalyticsFilters();
  try {
    sessionStorage.setItem('ys_vrc_prefill_v1', JSON.stringify({
      year: state.paYear || '',
      competition: state.paCompetition || '',
      level: state.paLevel || '',
      ageGroup: state.paAgeGroup || '',
      gender: state.paGender || '',
      team: state.paTeam || '',
      section: 'Player Analytics',
    }));
  } catch {
    // Ignore storage errors in restricted environments
  }
  navigate('export');
}

async function sortPlayerAnalyticsBy(key) {
  if (_paSortKey === key) {
    _paSortDir = _paSortDir === 'asc' ? 'desc' : 'asc';
  } else {
    _paSortKey = key;
    _paSortDir = (key === 'number' || key === 'name') ? 'asc' : 'desc';
  }
  await renderPlayerAnalytics();
}

async function changePlayerAnalyticsFilter(type, value) {
  if (type === 'year') state.paYear = value;
  if (type === 'comp') state.paCompetition = safeDecode(value);
  if (type === 'level') {
    state.paLevel = value;
    if (value !== 'Club') state.paAgeGroup = '';
    state.paGender = normalizeGenderForLevel(value, state.paGender);
  }
  if (type === 'ageGroup') state.paAgeGroup = value;
  if (type === 'gender') state.paGender = value;
  if (type === 'team') state.paTeam = setActiveTeam(safeDecode(value));
  _persistPlayerAnalyticsFilters();
  await renderPlayerAnalytics();
}

async function clearPlayerAnalyticsFilters() {
  state.paYear = '';
  state.paCompetition = '';
  state.paLevel = '';
  state.paAgeGroup = '';
  state.paGender = '';
  state.paTeam = '';
  setActiveTeam('');
  _persistPlayerAnalyticsFilters();
  await renderPlayerAnalytics();
}

async function renderPlayerAnalytics() {
  _restorePlayerAnalyticsFiltersIfNeeded();
  syncActiveTeam('paTeam');

  const content = document.getElementById('content');
  const {
    empty, players, rosters, pmsMap, gsMap, metaByMatch, done, filterRows,
  } = await getPlayerAnalyticsBaseData();

  if (empty) {
    content.innerHTML = `<div class="flex flex-col gap-5">
      <section class="px-6 py-11 rounded-2xl border border-subtle bg-surface text-center">
        <div class="w-12 h-12 rounded-2xl bg-brand/15 border border-brand/30 text-brand-light flex items-center justify-center mx-auto mb-3">
          ${iconUsers(24)}
        </div>
        <h2 class="text-base font-extrabold text-white m-0">No Completed Matches Yet</h2>
        <div class="text-xs text-slate-400 mt-1">Record or sync completed matches first to unlock player efficiency &amp; shooting analytics.</div>
      </section>
    </div>`;
    return;
  }

  const filterOptions = getFacetedFilterOptions(filterRows, {
    year: state.paYear,
    competition: state.paCompetition,
    level: state.paLevel,
    ageGroup: state.paLevel === 'Club' ? state.paAgeGroup : '',
    gender: state.paGender,
    team: state.paTeam,
  });

  const years = filterOptions.year.sort((a, b) => b.localeCompare(a));
  if (state.paYear && !years.includes(state.paYear)) state.paYear = '';

  const comps = filterOptions.competition.sort((a, b) => a.localeCompare(b));
  if (state.paCompetition && !comps.includes(state.paCompetition)) state.paCompetition = '';

  state.paLevel = resolveAutoLevel(state.paTeam, state.paLevel, filterOptions.level);
  const availableAges = sortAgeGroups(filterOptions.ageGroup);
  if (state.paLevel === 'Club' && state.paAgeGroup && !availableAges.includes(state.paAgeGroup)) {
    state.paAgeGroup = '';
  }

  const scoped = filterMatchesByScope(done, metaByMatch, {
    year: state.paYear,
    competition: state.paCompetition,
    level: state.paLevel,
    ageGroup: state.paAgeGroup,
    gender: state.paGender,
  });

  const teamMatchCounts = new Map();
  for (const m of scoped) {
    if (m.home_team) teamMatchCounts.set(m.home_team, (teamMatchCounts.get(m.home_team) || 0) + 1);
    if (m.opponent) teamMatchCounts.set(m.opponent, (teamMatchCounts.get(m.opponent) || 0) + 1);
  }
  const compTeams = filterOptions.team.sort((a, b) => a.localeCompare(b));
  const availableLevels = filterOptions.level;
  const availableGenders = filterOptions.gender;
  const quickPickTeams = [...teamMatchCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 6);

  if (state.paTeam && !teamMatchCounts.has(state.paTeam)) {
    state.paTeam = '';
  }

  const targetTeamLower = String(state.paTeam || '').trim().toLowerCase();
  const filteredMatches = state.paTeam
    ? scoped.filter(
      m => String(m.home_team || '').trim().toLowerCase() === targetTeamLower
        || String(m.opponent || '').trim().toLowerCase() === targetTeamLower
    )
    : [];

  const teamLevelSet = new Set();
  const teamGenderSet = new Set();
  for (const m of filteredMatches) {
    const lv = metaByMatch[m.id]?.level || m.level;
    const gd = metaByMatch[m.id]?.gender;
    if (lv) teamLevelSet.add(lv);
    if (gd) teamGenderSet.add(gd);
  }
  const subtitleLevel = state.paLevel || ([...teamLevelSet].join(' / ') || 'All Levels');
  const subtitleGender = state.paGender
    ? (state.paGender === 'Putra' ? 'Men' : state.paGender === 'Putri' ? 'Women' : state.paGender)
    : ([...teamGenderSet].map(g => (g === 'Putra' ? 'Men' : g === 'Putri' ? 'Women' : g)).join(' / ') || 'All Genders');

  const hasFilters = Boolean(
    state.paYear || state.paCompetition || state.paLevel || state.paAgeGroup || state.paGender || state.paTeam
  );

  const filterColumnsClass = state.paLevel === 'Club'
    ? 'mt-3 pt-3 gap-2.5 sm:gap-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6'
    : 'mt-3 pt-3 gap-2.5 sm:gap-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5';

  const filterBar = `
    <section class="p-4 sm:px-5 sm:py-4 rounded-xl border border-subtle bg-surface">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <span class="px-2 py-0.5 rounded-md bg-brand/20 border border-brand/40 text-brand-light text-[10px] font-extrabold tracking-wider uppercase">YOUR STATS</span>
            <span class="text-xs font-extrabold tracking-wider uppercase text-slate-300">PLAYER ANALYTICS</span>
            ${state.paTeam ? `<span class="px-2.5 py-0.5 rounded-full bg-slate-800/90 border border-subtle text-slate-300 text-[11px] font-bold font-mono tabular-nums">${filteredMatches.length} ${filteredMatches.length === 1 ? 'Match' : 'Matches'}</span>` : ''}
          </div>
          <h1 class="text-lg sm:text-xl font-extrabold text-white tracking-tight mt-1 mb-0">${safeHtml(state.paTeam || 'Player Analytics')}</h1>
          <div class="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-1">
            ${state.paTeam ? `
              <span class="font-semibold text-slate-200">${safeHtml(state.paCompetition || 'All Competitions')}</span>
              <span>•</span>
              <span>${safeHtml(subtitleLevel)}</span>
              <span>•</span>
              <span>${safeHtml(subtitleGender)}</span>
            ` : `
              <span>Compare player efficiency, shooting splits, TS%, PPP &amp; FIBA box scores across teams</span>
            `}
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          ${state.paTeam ? uiButton({ label: 'Export PNG / PDF', icon: iconDownload(14), variant: 'primary', size: 'sm', onclick: 'exportActivePlayerAnalytics()' }) : ''}
          ${hasFilters ? uiButton({ label: 'Reset', icon: iconReset(14), variant: 'secondary', size: 'sm', onclick: 'clearPlayerAnalyticsFilters()' }) : ''}
        </div>
      </div>

      <div class="${filterColumnsClass} ys-shared-filter-grid border-t border-subtle/80">
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Year</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="changePlayerAnalyticsFilter('year', this.value)">
            <option value="">All Years</option>
            ${years.map(y => `<option value="${y}" ${state.paYear === y ? 'selected' : ''}>${y}</option>`).join('')}
          </select>
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Competition</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="changePlayerAnalyticsFilter('comp', this.value)">
            <option value="">All Competitions</option>
            ${comps.map(c => `<option value="${encodeParam(c)}" ${state.paCompetition === c ? 'selected' : ''}>${safeHtml(c)}</option>`).join('')}
          </select>
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Level</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="changePlayerAnalyticsFilter('level', this.value)">
            <option value="">All Levels</option>
            ${availableLevels.map(lv => `<option value="${lv}" ${state.paLevel === lv ? 'selected' : ''}>${lv}</option>`).join('')}
          </select>
        </label>

        ${state.paLevel === 'Club' ? `
          <label class="flex flex-col gap-1.5">
            <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Age Group</span>
            <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="changePlayerAnalyticsFilter('ageGroup', this.value)">
              <option value="">U8–U18</option>
              ${availableAges.map(a => `<option value="${a}" ${state.paAgeGroup === a ? 'selected' : ''}>${a}</option>`).join('')}
            </select>
          </label>
        ` : ''}

        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Gender</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="changePlayerAnalyticsFilter('gender', this.value)">
            <option value="">All Genders</option>
            ${availableGenders.map(g => `<option value="${g}" ${state.paGender === g ? 'selected' : ''}>${g === 'Putra' ? 'Men' : g === 'Putri' ? 'Women' : g}</option>`).join('')}
          </select>
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-brand-light">Team</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="changePlayerAnalyticsFilter('team', this.value)">
            <option value="" ${!state.paTeam ? 'selected' : ''}>Select Team…</option>
            ${compTeams.map(t => `<option value="${encodeParam(t)}" ${state.paTeam === t ? 'selected' : ''}>${safeHtml(t)}</option>`).join('')}
          </select>
        </label>
      </div>
    </section>`;

  if (!state.paTeam) {
    content.innerHTML = `<div class="flex flex-col gap-5">${filterBar}
      <section class="px-6 py-11 rounded-2xl border border-subtle bg-surface text-center">
        <div class="w-12 h-12 rounded-2xl bg-brand/15 border border-brand/30 text-brand-light flex items-center justify-center mx-auto mb-3">
          ${iconUsers(24)}
        </div>
        <h2 class="text-base sm:text-lg font-extrabold text-white m-0">Select a Team First</h2>
        <div class="text-xs sm:text-sm text-slate-400 mt-1.5 mx-auto max-w-[460px]">
          Choose a team from the filter bar above or tap one of the active teams below to inspect advanced shooting efficiency, TS%, PPP &amp; FIBA box scores.
        </div>
        ${quickPickTeams.length ? `
          <div class="flex flex-wrap items-center justify-center gap-2.5 mt-5">
            ${quickPickTeams.map(([tm, count]) => `
              <div role="button" tabindex="0" onclick="changePlayerAnalyticsFilter('team', '${encodeParam(tm)}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();changePlayerAnalyticsFilter('team', '${encodeParam(tm)}');}" class="px-3.5 py-2 inline-flex items-center gap-2 rounded-xl bg-elevated hover:bg-brand/20 border border-subtle hover:border-brand/50 text-xs font-bold text-slate-200 hover:text-white transition cursor-pointer">
                <span>${safeHtml(tm)}</span>
                <span class="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] font-mono text-slate-400">${count} GP</span>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </section>
    </div>`;
    return;
  }

  const {
    rows, activeRows, topScorer, topEff, topTs, topReb, topAst, tot,
  } = buildPlayerAnalyticsRows({
    filteredMatches,
    gsMap,
    players,
    rosters,
    pmsMap,
    team: state.paTeam,
    sortKey: _paSortKey,
    sortDir: _paSortDir,
    statMode: _paStatMode,
  });

  const leaderStripHtml = activeRows.length ? `
    <section class="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
      <div class="px-4.5 py-4 rounded-xl bg-elevated border border-subtle">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Scoring Leader</div>
        <div class="mt-1.5 leading-tight text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-brand-light">${topScorer ? `${(topScorer.s.pts / topScorer.s.gp).toFixed(1)} PPG` : '—'}</div>
        <div class="mt-1.5 text-xs text-slate-300 truncate">${topScorer ? `${safeHtml(topScorer.p.name)} · ${topScorer.s.pts} PTS` : '—'}</div>
      </div>

      <div class="px-4.5 py-4 rounded-xl bg-elevated border border-subtle">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Efficiency Leader</div>
        <div class="mt-1.5 leading-tight text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-emerald-400">${topEff ? `${(topEff.s.eff / topEff.s.gp).toFixed(1)} EFF` : '—'}</div>
        <div class="mt-1.5 text-xs text-slate-300 truncate">${topEff ? `${safeHtml(topEff.p.name)} · ${topEff.s.gp} GP` : '—'}</div>
      </div>

      <div class="px-4.5 py-4 rounded-xl bg-elevated border border-subtle">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">True Shooting Leader</div>
        <div class="mt-1.5 leading-tight text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-cyan-400">${topTs && topTs.s.tsPctVal != null ? `${topTs.s.tsPctVal.toFixed(1)}% TS` : '—'}</div>
        <div class="mt-1.5 text-xs text-slate-300 truncate">${topTs ? `${safeHtml(topTs.p.name)}${topTs.s.efgPctVal != null ? ` · eFG ${topTs.s.efgPctVal.toFixed(1)}%` : ''}` : '—'}</div>
      </div>

      <div class="px-4.5 py-4 rounded-xl bg-elevated border border-subtle">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Glass &amp; Playmaking</div>
        <div class="mt-1.5 leading-tight text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-amber-court">${topReb ? `${(topReb.s.trb / topReb.s.gp).toFixed(1)} RPG` : '—'}</div>
        <div class="mt-1.5 text-xs text-slate-300 truncate">${topReb ? safeHtml(topReb.p.name) : '—'}${topAst && topAst.s.ast > 0 ? ` · AST: ${safeHtml(topAst.p.name)} (${(topAst.s.ast / topAst.s.gp).toFixed(1)})` : ''}</div>
      </div>
    </section>` : '';

  const isTotal = _paStatMode === 'total';
  const fmtStat = (v, gpVal) => {
    if (isTotal) return String(Math.round(Number(v) || 0));
    return gpVal > 0 ? (v / gpVal).toFixed(1) : '0.0';
  };
  const fmtAstTov = s => (s.tov > 0 ? (s.ast / s.tov).toFixed(2) : '—');
  const fmtEffVal = s => {
    if (isTotal) return String(Math.round(Number(s.eff) || 0));
    return s.gp > 0 ? (s.eff / s.gp).toFixed(1) : '—';
  };
  const fmtEfg = s => (s.efgPctVal != null ? `${s.efgPctVal.toFixed(1)}%` : '—');
  const fmtTs = s => (s.tsPctVal != null ? `${s.tsPctVal.toFixed(1)}%` : '—');
  const fmtPpp = s => (s.pppVal != null ? s.pppVal.toFixed(2) : '—');

  const mode = _paViewMode;
  const showMinutes = mode === 'all';
  const showShooting = mode === 'all' || mode === 'shooting';
  const showAllAround = mode === 'all' || mode === 'allaround';

  const sortIndicator = key => (_paSortKey === key ? (_paSortDir === 'asc' ? ' ▲' : ' ▼') : '');
  const thSort = (key, label, align = 'center', title = '', extraClass = '') =>
    `<th class="px-2 py-2.5 text-[10.5px] whitespace-nowrap cursor-pointer select-none transition-colors hover:text-white hover:bg-slate-800/90 text-${align} font-bold uppercase tracking-wider ${extraClass}" ${title ? `title="${title}"` : ''} onclick="sortPlayerAnalyticsBy('${key}')">${label}${sortIndicator(key)}</th>`;

  const headerCols = `
    ${thSort('number', '#', 'center', 'Jersey Number')}
    ${thSort('name', 'Player', 'left', 'Player Name', 'sticky left-0 z-[3] bg-slate-900 border-r border-subtle')}
    ${thSort('gp', 'GP', 'center', 'Games Played')}
    ${showMinutes ? thSort('min', isTotal ? 'MIN' : 'MIN/G', 'center', isTotal ? 'Total Minutes' : 'Minutes Per Game') : ''}
    ${thSort('ppg', isTotal ? 'PTS' : 'PPG', 'center', isTotal ? 'Total Points' : 'Points Per Game')}
    ${showShooting ? `${thSort('fgPct', 'FG%', 'center', 'Field Goal Percentage')}${thSort('p2Pct', '2PT%', 'center', '2-Point Percentage')}${thSort('p3Pct', '3PT%', 'center', '3-Point Percentage')}${thSort('ftPct', 'FT%', 'center', 'Free Throw Percentage')}` : ''}
    ${showAllAround ? `${thSort('rpg', isTotal ? 'REB' : 'RPG', 'center', isTotal ? 'Total Rebounds' : 'Rebounds Per Game')}${thSort('apg', isTotal ? 'AST' : 'APG', 'center', isTotal ? 'Total Assists' : 'Assists Per Game')}${thSort('spg', isTotal ? 'STL' : 'SPG', 'center', isTotal ? 'Total Steals' : 'Steals Per Game')}${thSort('bpg', isTotal ? 'BLK' : 'BPG', 'center', isTotal ? 'Total Blocks' : 'Blocks Per Game')}${isTotal ? thSort('tov', 'TOV', 'center', 'Total Turnovers') : ''}${thSort('astTov', 'AST/TOV', 'center', 'Assist to Turnover Ratio')}` : ''}
    ${showShooting ? `${thSort('efgPct', 'eFG%', 'center', 'Effective Field Goal Percentage')}${thSort('tsPct', 'TS%', 'center', 'True Shooting Percentage')}${thSort('ppp', 'PPP', 'center', 'Points Per Possession')}` : ''}
    ${showAllAround ? `${thSort('eff', 'EFF', 'center', isTotal ? 'Total Efficiency' : 'Efficiency Per Game')}` : ''}`;

  const tdBase = 'px-2 py-2.5 text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums';
  const cells = (s, gpVal) => `
    <td class="${tdBase} text-slate-300">${gpVal}</td>
    ${showMinutes ? `<td class="${tdBase} text-slate-300">${isTotal ? fmtMinutesTotal(s.minsSum, s.minsGp > 0) : fmtMinutesAvg(s.minsSum, s.minsGp)}</td>` : ''}
    <td class="${tdBase} font-bold text-brand-light">${fmtStat(s.pts, gpVal)}</td>
    ${showShooting ? `
      <td class="${tdBase} text-slate-200">${fmtPctStr(s.fgm, s.fga)}</td>
      <td class="${tdBase} text-slate-200">${fmtPctStr(s.pm2, s.pa2)}</td>
      <td class="${tdBase} text-slate-200">${fmtPctStr(s.pm3, s.pa3)}</td>
      <td class="${tdBase} text-slate-200">${fmtPctStr(s.ftm, s.fta)}</td>` : ''}
    ${showAllAround ? `
      <td class="${tdBase} font-semibold text-slate-200">${fmtStat(s.trb, gpVal)}</td>
      <td class="${tdBase} text-slate-200">${fmtStat(s.ast, gpVal)}</td>
      <td class="${tdBase} text-slate-300">${fmtStat(s.stl, gpVal)}</td>
      <td class="${tdBase} text-slate-300">${fmtStat(s.blk, gpVal)}</td>
      ${isTotal ? `<td class="${tdBase} text-rose-400">${fmtStat(s.tov, gpVal)}</td>` : ''}
      <td class="${tdBase} text-slate-300">${fmtAstTov(s)}</td>` : ''}
    ${showShooting ? `
      <td class="${tdBase} font-semibold text-cyan-400">${fmtEfg(s)}</td>
      <td class="${tdBase} font-semibold text-cyan-300">${fmtTs(s)}</td>
      <td class="${tdBase} font-bold text-amber-court">${fmtPpp(s)}</td>` : ''}
    ${showAllAround ? `
      <td class="${tdBase} font-bold ${s.eff >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${fmtEffVal(s)}</td>` : ''}`;

  const scopeParts = [
    state.paYear,
    state.paCompetition,
    state.paLevel,
    state.paAgeGroup,
    state.paGender === 'Putra' ? 'Men' : state.paGender === 'Putri' ? 'Women' : state.paGender === 'MIX' ? 'MIX' : '',
  ].filter(Boolean);
  window._paCtx = { rows, team: state.paTeam, scopeLabel: scopeParts.join(' · ') };

  content.innerHTML = `<div class="flex flex-col gap-5">${filterBar}
  ${leaderStripHtml}
  <section class="p-4 sm:px-5.5 sm:py-5 rounded-2xl border border-subtle bg-surface">
    <div class="mb-3.5 flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <span class="text-xs font-extrabold uppercase tracking-wider text-slate-200">Player Efficiency &amp; Splits (${rows.length})</span>
        <span class="text-[11px] text-slate-500 hidden sm:inline">• Click row for FIBA box score · Click column header to sort</span>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <div class="inline-flex rounded-xl bg-elevated border border-subtle p-1 gap-1">
          <button type="button" class="px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${!isTotal ? 'bg-brand text-white shadow' : 'text-slate-400 hover:text-white'}" onclick="changePlayerAnalyticsStatMode('average')">Per Game</button>
          <button type="button" class="px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${isTotal ? 'bg-brand text-white shadow' : 'text-slate-400 hover:text-white'}" onclick="changePlayerAnalyticsStatMode('total')">Total</button>
        </div>

        <div class="inline-flex flex-wrap rounded-xl bg-elevated border border-subtle p-1 gap-1">
          <button type="button" class="px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${mode === 'all' ? 'bg-brand text-white shadow' : 'text-slate-400 hover:text-white'}" onclick="changePlayerAnalyticsViewMode('all')">All Stats</button>
          <button type="button" class="px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${mode === 'shooting' ? 'bg-brand text-white shadow' : 'text-slate-400 hover:text-white'}" onclick="changePlayerAnalyticsViewMode('shooting')">Shooting &amp; Efficiency</button>
          <button type="button" class="px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${mode === 'allaround' ? 'bg-brand text-white shadow' : 'text-slate-400 hover:text-white'}" onclick="changePlayerAnalyticsViewMode('allaround')">All-Around &amp; Defense</button>
        </div>
      </div>
    </div>

    ${rows.length ? `
    <div class="rounded-xl overflow-hidden border border-subtle bg-elevated">
      <div class="overflow-x-auto">
        <table class="w-full text-xs border-collapse">
          <thead>
            <tr class="bg-slate-900/80 text-slate-400 border-b border-subtle">${headerCols}</tr>
          </thead>
          <tbody class="divide-y divide-subtle/80">${rows.map(({ p, s }, idx) => {
    const initials = (p.name || '?').split(' ').map(part => part[0]).join('').slice(0, 2).toUpperCase();
    return `
            <tr class="group hover:bg-blue-950/35 transition cursor-pointer" onclick="showPlayerAnalyticsFibaModal(${idx})" title="Click for full FIBA box score">
              <td class="px-2 py-2.5 text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums text-slate-400">${p.number != null && p.number !== '' ? safeHtml(p.number) : '—'}</td>
              <td class="px-2 py-2.5 text-[12.5px] whitespace-nowrap text-left sticky left-0 z-[2] bg-elevated group-hover:bg-blue-950/80 border-r border-subtle transition-colors">
                <div class="flex items-center gap-2.5 min-w-0">
                  <div class="w-[30px] h-[30px] rounded-lg shrink-0 inline-flex items-center justify-center text-[11px] font-extrabold tracking-wider bg-brand/20 border border-brand/35 text-brand-light">${safeHtml(initials)}</div>
                  <div class="flex items-center gap-1.5 min-w-0">
                    <span class="font-semibold text-white truncate">${safeHtml(p.name)}</span>
                    ${p.position ? `<span class="px-1.5 py-px rounded bg-slate-800 text-[10px] font-mono text-slate-300">${safeHtml(p.position)}</span>` : ''}
                  </div>
                </div>
              </td>
              ${cells(s, s.gp)}
            </tr>`;
  }).join('')}
          </tbody>
          <tfoot class="border-t-2 border-subtle bg-slate-900/90 font-extrabold text-white">
            <tr>
              <td class="px-2 py-2.5 text-[12.5px] whitespace-nowrap text-center font-mono text-slate-400">—</td>
              <td class="px-2 py-2.5 text-[12.5px] whitespace-nowrap text-left sticky left-0 z-[2] bg-slate-900 border-r border-subtle text-brand-light">TEAM TOTAL (${rows.length} PL)</td>
              ${cells(tot, filteredMatches.length)}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>` : `
    <div class="px-6 py-11 text-center">
      <div class="text-sm font-bold text-white">No player stats found for the selected filters</div>
      <div class="text-xs text-slate-400 mt-1">Try adjusting the year, competition, level, or gender filters above.</div>
    </div>`}
  </section></div>`;
}

function openPlayerReportFromAnalytics(idx) {
  const ctx = window._paCtx;
  const row = ctx?.rows?.[idx];
  if (!row) return;
  closeModal();
  openPlayerReport({
    year: state.paYear,
    competition: state.paCompetition,
    level: state.paLevel,
    ageGroup: state.paAgeGroup,
    gender: state.paGender,
    team: state.paTeam,
    playerName: row.p.name,
    tab: 'detail',
  });
}

Object.assign(window, {
  changePlayerAnalyticsViewMode,
  changePlayerAnalyticsStatMode,
  exportActivePlayerAnalytics,
  sortPlayerAnalyticsBy,
  changePlayerAnalyticsFilter,
  clearPlayerAnalyticsFilters,
  showPlayerAnalyticsFibaModal,
  openPlayerReportFromAnalytics,
  renderPlayerAnalytics,
});

export { renderPlayerAnalytics };
