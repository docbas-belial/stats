import { loadMatchMetaMap } from '../../../shared/utils/match-utils.js';
import { getFacetedFilterOptions, resolveAutoLevel, sortAgeGroups } from '../../../shared/ui/filter-options.js';
import { setActiveTeam, syncActiveTeam } from '../../../shared/ui/active-team.js';
import { iconReset, iconStats } from '../../../shared/ui/icons.js';
import { UI_FIELD_CLS, uiBadge, uiButton } from '../../../shared/ui/ui.js';
import {
  _escHtml,
  _saveBoxScoreFilters,
  _loadSavedBoxScoreFilters,
  _clearSavedBoxScoreFilters,
  _normalizePlayerBox,
  _sumPlayerBoxes,
} from './helpers.js';

let _renderBoxScoreHandler = null;

function _registerBoxScoreRenderer(fn) {
  _renderBoxScoreHandler = fn;
}

async function _callRenderBoxScore() {
  const fn = _renderBoxScoreHandler || (typeof window !== 'undefined' ? window.renderBoxScore : null);
  if (typeof fn === 'function') await fn();
}

async function backToBoxScoreList() {
  const saved = _loadSavedBoxScoreFilters();
  state.bsView = 'list';
  state.selectedMatchId = null;
  state.bsTab = 'boxscore';
  if (saved) Object.assign(state, saved);
  await navigate('boxscore');
  if (saved && !state.bsTeam && saved.bsTeam) {
    Object.assign(state, saved);
    await _callRenderBoxScore();
  }
}

async function resetBoxScoreFilters() {
  state.bsYear = '';
  state.bsCompetition = '';
  state.bsLevel = '';
  state.bsAgeGroup = '';
  state.bsGender = '';
  state.bsTeam = '';
  setActiveTeam('');
  _clearSavedBoxScoreFilters();
  await _callRenderBoxScore();
}

async function changeBoxScoreFilter(type, value) {
  if (type === 'year') state.bsYear = value;
  if (type === 'comp') state.bsCompetition = decodeURIComponent(value);
  if (type === 'level') {
    state.bsLevel = value;
    if (value !== 'Club') state.bsAgeGroup = '';
    state.bsGender = normalizeGenderForLevel(value, state.bsGender);
  }
  if (type === 'ageGroup') state.bsAgeGroup = value;
  if (type === 'gender') state.bsGender = value;
  if (type === 'team') state.bsTeam = setActiveTeam(value);
  _saveBoxScoreFilters();
  await _callRenderBoxScore();
}

// Initial Box Score view: full filter bar + match list after selecting a team
async function renderBoxScoreList(allMatches) {
  syncActiveTeam('bsTeam');
  const savedFilters = _loadSavedBoxScoreFilters();
  if (savedFilters && !state.bsTeam && !state.bsCompetition && !state.bsYear && !state.bsLevel && !state.bsGender) {
    Object.assign(state, savedFilters);
  }
  const content = document.getElementById('content');
  document.getElementById('topbar-actions').innerHTML = '';
  const [teamName, { gsMap, metaByMatch }] = await Promise.all([
    getSetting('team_name', 'My Team'),
    loadMatchMetaMap(allMatches, getSetting),
  ]);
  const genderByMatch = Object.fromEntries(allMatches.map(m => [m.id, metaByMatch[m.id]?.gender || '']));
  const levelByMatch = Object.fromEntries(allMatches.map(m => [m.id, metaByMatch[m.id]?.level || m.level || '']));
  const ageByMatch = Object.fromEntries(allMatches.map(m => [m.id, metaByMatch[m.id]?.ageGroup || m.ageGroup || '']));
  const yearByMatch = Object.fromEntries(allMatches.map(m => [m.id, metaByMatch[m.id]?.year || '']));

  const filterRows = allMatches.flatMap(m => {
    const competition = metaByMatch[m.id]?.competition || m.competition || '';
    const base = {
      year: yearByMatch[m.id],
      competition,
      level: levelByMatch[m.id],
      ageGroup: ageByMatch[m.id],
      gender: genderByMatch[m.id],
    };
    return [...new Set([m.home_team, m.opponent].filter(Boolean))].map(team => ({ ...base, team }));
  });
  const filterOptions = getFacetedFilterOptions(filterRows, {
    year: state.bsYear,
    competition: state.bsCompetition,
    level: state.bsLevel,
    ageGroup: state.bsLevel === 'Club' ? state.bsAgeGroup : '',
    gender: state.bsGender,
    team: state.bsTeam,
  });
  state.bsLevel = resolveAutoLevel(state.bsTeam, state.bsLevel, filterOptions.level);
  const availableAges = sortAgeGroups(filterOptions.ageGroup);
  if (state.bsLevel === 'Club' && state.bsAgeGroup && !availableAges.includes(state.bsAgeGroup)) {
    state.bsAgeGroup = '';
  }

  const compSet = new Set();
  const yearSet = new Set();
  for (const m of allMatches) {
    const competition = metaByMatch[m.id]?.competition || m.competition;
    if (competition) compSet.add(competition);
    if (yearByMatch[m.id]) yearSet.add(yearByMatch[m.id]);
  }
  const comps = filterOptions.competition.sort((a, b) => a.localeCompare(b));
  const years = filterOptions.year.sort((a, b) => b.localeCompare(a));

  if (state.bsYear && !yearSet.has(state.bsYear)) state.bsYear = '';
  if (state.bsCompetition && !compSet.has(state.bsCompetition)) state.bsCompetition = '';

  let scoped = allMatches;
  if (state.bsYear) scoped = scoped.filter(m => yearByMatch[m.id] === state.bsYear);
  if (state.bsCompetition) scoped = scoped.filter(m => (metaByMatch[m.id]?.competition || m.competition) === state.bsCompetition);
  if (state.bsLevel) scoped = scoped.filter(m => levelByMatch[m.id] === state.bsLevel);
  if (state.bsLevel === 'Club' && state.bsAgeGroup) scoped = scoped.filter(m => ageByMatch[m.id] === state.bsAgeGroup);
  if (state.bsGender) scoped = scoped.filter(m => genderByMatch[m.id] === state.bsGender);

  const teamSet = new Set(filterOptions.team);
  for (const m of scoped) {
    if (m.home_team) teamSet.add(m.home_team);
    if (m.opponent) teamSet.add(m.opponent);
  }
  const teams = [...teamSet].sort((a, b) => a.localeCompare(b));
  const availableLevels = filterOptions.level;
  const availableGenders = filterOptions.gender;
  if (state.bsTeam && !teamSet.has(state.bsTeam)) state.bsTeam = '';

  const list = state.bsTeam
    ? scoped.filter(m => m.home_team === state.bsTeam || m.opponent === state.bsTeam)
    : [];

  const hasActiveFilter = Boolean(state.bsYear || state.bsCompetition || state.bsLevel || state.bsAgeGroup || state.bsGender || state.bsTeam);

  const cards = list.map(m => {
    const gs = gsMap[m.id];
    const homeBox = gs?.homeBox || [];
    const awayBox = gs?.awayBox || [];
    const hs = homeBox.length ? _sumPlayerBoxes(homeBox.map(_normalizePlayerBox)).pts : m.home_score;
    const as = (m.opp_stats || awayBox.length)
      ? (m.opp_stats ? _normalizePlayerBox(m.opp_stats).pts : _sumPlayerBoxes(awayBox.map(_normalizePlayerBox)).pts)
      : m.away_score;
    const homeDisplay = m.home_team || teamName;
    const isHomeSelected = state.bsTeam === homeDisplay;
    const isAwaySelected = state.bsTeam === m.opponent;

    let resCode = '';
    if (hs != null && as != null && (isHomeSelected || isAwaySelected)) {
      const selScore = isHomeSelected ? hs : as;
      const oppScore = isHomeSelected ? as : hs;
      resCode = selScore > oppScore ? 'W' : (selScore < oppScore ? 'L' : 'D');
    }
    const resBadge = resCode
      ? `<span class="inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-md font-mono text-[10px] font-extrabold tracking-wider border ${resCode === 'W' ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/35' : resCode === 'L' ? 'bg-rose-500/15 text-rose-400 border-rose-500/35' : 'bg-slate-400/15 text-slate-300 border-slate-400/30'}">${resCode}</span>`
      : '';

    const win = hs != null && as != null ? (hs > as ? 'home' : as > hs ? 'away' : '') : '';
    const sc = (v, side) => `<span class="${win && win !== side ? 'text-slate-500' : 'text-white'}">${v ?? '—'}</span>`;
    return `<div class="cursor-pointer bg-elevated border border-border-subtle rounded-[14px] px-4 py-3.5 transition-all duration-150 hover:border-brand/60 hover:bg-elevated/90 hover:-translate-y-0.5" onclick="openBoxScore('${m.id}')">
      <div class="flex justify-between items-center gap-2 text-xs text-slate-400">
        <span>${m.date ? m.date.split('T')[0] : '—'}${m.venue ? ' · ' + _escHtml(m.venue) : ''}</span>
        <span class="inline-flex items-center gap-1.5">
          ${resBadge}
          ${m.status === 'live' ? uiBadge('LIVE', { tone: 'danger' }) : (m.competition ? `<span class="text-slate-300 font-semibold">${_escHtml(m.competition)}</span>` : '')}
        </span>
      </div>
      <div class="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 mt-2">
        <div class="text-right font-bold text-sm ${isHomeSelected ? 'text-brand-light' : 'text-slate-300'}">${_escHtml(homeDisplay)}</div>
        <div class="font-mono text-2xl font-extrabold tabular-nums whitespace-nowrap">${sc(hs, 'home')} <span class="text-slate-500 font-medium">–</span> ${sc(as, 'away')}</div>
        <div class="text-left font-bold text-sm ${isAwaySelected ? 'text-rose-400' : 'text-slate-300'}">${_escHtml(m.opponent)}</div>
      </div>
    </div>`;
  }).join('');

  const filterColumnsClass = state.bsLevel === 'Club'
    ? 'mt-4 pt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-2.5 sm:gap-3 border-t border-border-subtle/80'
    : 'mt-4 pt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-5 gap-2.5 sm:gap-3 border-t border-border-subtle/80';
  content.innerHTML = `
    <div class="flex flex-col gap-5">
      <section class="p-4 sm:px-6 sm:py-5 rounded-2xl border border-border-subtle bg-gradient-to-br from-surface via-card to-surface shadow-xl">
        <div class="flex flex-wrap items-start justify-between gap-2.5">
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <span class="rounded-md bg-brand/20 border border-brand/40 text-brand-light text-[10px] font-extrabold tracking-wider uppercase px-2 py-0.5">YOUR STATS</span>
              <span class="text-xs font-extrabold tracking-wider uppercase text-slate-300">BOX SCORE</span>
            </div>
            <h1 class="mt-1.5 text-2xl sm:text-3xl font-extrabold text-white tracking-tight">Match Box Score</h1>
            <div class="mt-1 text-xs text-slate-400">${state.bsTeam ? `${_escHtml(state.bsTeam)} · ${list.length} ${list.length === 1 ? 'match' : 'matches'}` : 'Filter matches by season, competition, level, gender &amp; team'}</div>
          </div>
          ${hasActiveFilter ? uiButton({ label: 'Reset Filters', icon: iconReset(13), variant: 'secondary', size: 'sm', onclick: 'resetBoxScoreFilters()' }) : ''}
        </div>
        <div class="${filterColumnsClass}">
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Year</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="changeBoxScoreFilter('year', this.value)">
          <option value="">All Years</option>
          ${years.map(y => `<option value="${y}" ${state.bsYear === y ? 'selected' : ''}>${y}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Competition</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="changeBoxScoreFilter('comp', this.value)">
          <option value="">All Competitions</option>
          ${comps.map(c => `<option value="${encodeURIComponent(c)}" ${state.bsCompetition === c ? 'selected' : ''}>${_escHtml(c)}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Level</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="changeBoxScoreFilter('level', this.value)">
          <option value="">All Levels</option>
          ${availableLevels.map(lv => `<option value="${lv}" ${state.bsLevel === lv ? 'selected' : ''}>${lv}</option>`).join('')}
          </select>
        </label>
        ${state.bsLevel === 'Club' ? `
          <label class="flex flex-col gap-1.5">
            <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Age Group</span>
            <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="changeBoxScoreFilter('ageGroup', this.value)">
            <option value="">U8–U18</option>
            ${availableAges.map(a => `<option value="${a}" ${state.bsAgeGroup === a ? 'selected' : ''}>${a}</option>`).join('')}
            </select>
          </label>
        ` : ''}
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Gender</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="changeBoxScoreFilter('gender', this.value)">
          <option value="">All Genders</option>
          ${availableGenders.map(g => `<option value="${_escHtml(g)}" ${state.bsGender === g ? 'selected' : ''}>${g === 'Putra' ? 'Men' : g === 'Putri' ? 'Women' : _escHtml(g)}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-brand-light">Team</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="changeBoxScoreFilter('team', this.value)">
          <option value="" ${!state.bsTeam ? 'selected' : ''}>— Select Team —</option>
          ${teams.map(t => `<option value="${_escHtml(t)}" ${state.bsTeam === t ? 'selected' : ''}>${_escHtml(t)}</option>`).join('')}
          </select>
        </label>
      </div>
      </section>
    ${!state.bsTeam ? `
      <section class="px-6 py-11 rounded-2xl border border-border-subtle bg-surface text-center flex flex-col items-center justify-center">
        <div class="mb-2 text-brand-light">${iconStats(28)}</div>
        <div class="text-base font-bold text-slate-100">Select a Team First</div>
        <div class="mt-1 text-[13px] text-slate-400">Choose a team from the filter above to view match box scores.</div>
      </section>
    ` : (list.length
      ? `<div class="flex flex-col gap-2.5">${cards}</div>`
      : `<section class="px-6 py-11 rounded-2xl border border-border-subtle bg-surface text-center"><div class="text-base font-bold text-slate-100">No matches match the selected filters</div></section>`)}
  </div>`;
}

async function changeBoxScoreMatch(id) {
  _saveBoxScoreFilters();
  state.selectedMatchId = id;
  state.bsView = 'detail';
  state.bsTab = 'boxscore';
  await navigate('boxscore');
}

export {
  _registerBoxScoreRenderer,
  backToBoxScoreList,
  resetBoxScoreFilters,
  changeBoxScoreFilter,
  renderBoxScoreList,
  changeBoxScoreMatch,
};
