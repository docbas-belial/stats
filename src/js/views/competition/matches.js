import { state } from '../../config/state.js';
import {
  extractMatchYear,
  extractMatchAgeGroup,
  loadMatchMetaMap,
  filterMatchesByScope,
  normalizeGender,
} from '../../core/match-utils.js';
import { isMixGenderAllowed, normalizeGenderForLevel } from '../../config/constants.js';
import { getFacetedFilterOptions } from '../../core/filter-options.js';
import {
  iconCalendar,
  iconFilter,
  iconPlay,
  iconReset,
  iconStats,
  iconTrash,
} from '../../core/icons.js';
import { renderHeadToHeadTab } from './matches-h2h.js';
import { renderLeaderboardTab } from './matches-leaderboard.js';
import { UI_FIELD_CLS, UI_FORM_GROUP_CLS, UI_FORM_ROW_CLS, UI_LABEL_CLS, uiBadge, uiButton, uiEmptyState } from '../../core/ui.js';

// ============================================================
// MATCHES
// ============================================================
const _matchYear = extractMatchYear;
const _matchAgeGroup = extractMatchAgeGroup;
const _CATEGORY_KEYS = new Set(['regular', 'friendly', 'playoff', 'tournament']);

const MATCH_PAGE_SIZE = 40;

// Tab-local match center controls (not shared with H2H / Leaderboard)
const _matchUi = {
  search: '',
  team: '',
  status: 'all',
  result: '',
  limit: MATCH_PAGE_SIZE,
};

function _esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
}

function _genderLabel(g) {
  const norm = normalizeGender(g);
  if (norm === 'Putra') return 'Men';
  if (norm === 'Putri') return 'Women';
  if (norm === 'MIX') return 'MIX';
  return g || '';
}

function getGamesScope() {
  if (!state.gamesScope || typeof state.gamesScope !== 'object') {
    state.gamesScope = { year: '', competition: '', level: '', ageGroup: '', gender: '' };
  }
  return state.gamesScope;
}

function _scopeFilterArgs(scope, extra = {}) {
  const rawComp = scope.competition || '';
  const isCat = _CATEGORY_KEYS.has(rawComp);
  return {
    year: scope.year || '',
    competition: isCat ? '' : rawComp,
    category: isCat ? rawComp : '',
    level: scope.level || '',
    ageGroup: scope.ageGroup || '',
    gender: scope.gender || '',
    ...extra,
  };
}

const _SEG_BASE_CLS = 'h-7 cursor-pointer whitespace-nowrap rounded-[7px] border-0 px-2.5 text-xs font-bold transition-colors';
const _SEG_ACTIVE_CLS = ['active', 'bg-brand', 'text-white'];
const _SEG_INACTIVE_CLS = ['bg-transparent', 'text-slate-400', 'hover:text-slate-200'];

function _segBtnClass(isActive) {
  return `${_SEG_BASE_CLS} ${(isActive ? _SEG_ACTIVE_CLS : _SEG_INACTIVE_CLS).join(' ')}`;
}

function _renderScopePromptCard(helperText) {
  return uiEmptyState({
    icon: iconFilter(24),
    title: 'Select a Competition or Filter Above',
    description: helperText,
  });
}

function _hasActiveScope(scope) {
  return Boolean(scope.year || scope.competition || scope.level || scope.ageGroup || scope.gender);
}

function _formatScopeBadge(scope) {
  const parts = [];
  if (scope.year) parts.push(scope.year);
  if (scope.competition) {
    parts.push(_CATEGORY_KEYS.has(scope.competition)
      ? scope.competition[0].toUpperCase() + scope.competition.slice(1)
      : scope.competition);
  }
  if (scope.level) parts.push(scope.level);
  if (scope.level === 'Club' && scope.ageGroup) parts.push(scope.ageGroup);
  if (scope.gender) parts.push(_genderLabel(scope.gender));
  return parts.length ? parts.join(' · ') : 'All Matches';
}

function _gamesTabBarHtml(activeTab) {
  const tabs = [
    ['matches', 'Matches'],
    ['h2h', 'Head-to-Head'],
    ['leaderboard', 'Competition Leaderboard'],
  ];
  return `<div class="flex gap-1 border-b border-border-subtle mb-5 overflow-x-auto" role="tablist">
    ${tabs.map(([id, label]) => `
      <button type="button" class="cursor-pointer border-b-2 px-4 py-2.5 text-[13px] whitespace-nowrap transition-colors ${activeTab === id ? 'border-brand font-semibold text-brand-light' : 'border-transparent font-medium text-slate-400 hover:text-slate-100'}" role="tab" aria-selected="${activeTab === id}" onclick="switchGamesTab('${id}')">${label}</button>
    `).join('')}
  </div>`;
}

function _renderSharedScopeBar(allMatches, metaByMatch) {
  const scope = getGamesScope();
  const facetRows = allMatches.flatMap(m => {
    const meta = metaByMatch[m.id] || {};
    const base = {
      year: meta.year || extractMatchYear(m) || '',
      competition: meta.competition || m.competition || '',
      level: meta.level || m.level || '',
      gender: normalizeGender(meta.gender || ''),
    };
    return [...new Set([m.home_team, m.opponent].filter(Boolean))].map(team => ({ ...base, team }));
  });

  const selectedComp = _CATEGORY_KEYS.has(scope.competition) ? '' : scope.competition;
  const facets = getFacetedFilterOptions(facetRows, {
    year: scope.year,
    competition: selectedComp,
    level: scope.level,
    gender: normalizeGender(scope.gender),
  });

  const years = [...new Set(facets.year)].sort((a, b) => b.localeCompare(a));
  const comps = [...new Set(facets.competition)].sort((a, b) => a.localeCompare(b));
  const levels = facets.level.length ? facets.level : [...BSM_LEVELS];
  const activeGender = normalizeGender(scope.gender);
  const mixAllowed = isMixGenderAllowed(scope.level);
  const activeBadge = _formatScopeBadge(scope);
  const hasScope = _hasActiveScope(scope);

  const genderPills = [
    ['', 'All'],
    ['Putra', 'Men'],
    ['Putri', 'Women'],
    ...(mixAllowed ? [['MIX', 'MIX']] : []),
  ];

  return `
    <section class="mb-5 rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5" id="games-shared-scope">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-[10px] font-bold tracking-wider uppercase text-slate-400">FILTER</span>
          ${uiBadge(activeBadge, { tone: hasScope ? 'brand' : 'neutral' })}
        </div>
        <div class="flex flex-wrap items-center gap-2">
          ${hasScope ? uiButton({ label: 'Reset', icon: iconReset(13), variant: 'secondary', size: 'sm', onclick: 'resetGamesScope()' }) : ''}
          ${uiButton({ label: '+ New Match', variant: 'primary', size: 'sm', onclick: 'showNewMatchModal()' })}
        </div>
      </div>
      <div class="mt-2.5 grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] items-end gap-x-3 gap-y-2.5 border-t border-border-subtle/70 pt-2.5">
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Year</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="games-scope-year" onchange="setGamesScopeField('year', this.value)">
            <option value="">All Years</option>
            ${years.map(y => `<option value="${_esc(y)}" ${scope.year === y ? 'selected' : ''}>${_esc(y)}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Competition</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="games-scope-comp" onchange="setGamesScopeField('competition', this.value)">
            <option value="">All Competitions</option>
            ${comps.map(c => `<option value="${_esc(c)}" ${scope.competition === c ? 'selected' : ''}>${_esc(c)}</option>`).join('')}
            <option value="regular" ${scope.competition === 'regular' ? 'selected' : ''}>Regular Season</option>
            <option value="friendly" ${scope.competition === 'friendly' ? 'selected' : ''}>Friendly</option>
            <option value="playoff" ${scope.competition === 'playoff' ? 'selected' : ''}>Playoff</option>
            <option value="tournament" ${scope.competition === 'tournament' ? 'selected' : ''}>Tournament</option>
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Level</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="games-scope-level" onchange="setGamesScopeField('level', this.value)">
            <option value="">All Levels</option>
            ${levels.map(lv => `<option value="${_esc(lv)}" ${scope.level === lv ? 'selected' : ''}>${_esc(lv)}</option>`).join('')}
          </select>
        </label>
        ${scope.level === 'Club' ? `
          <label class="flex flex-col gap-1.5">
            <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Age Group</span>
            <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="games-scope-age" onchange="setGamesScopeField('ageGroup', this.value)">
              <option value="">All U8–U18</option>
              ${BSM_CLUB_AGES.map(a => `<option value="${_esc(a)}" ${scope.ageGroup === a ? 'selected' : ''}>${_esc(a)}</option>`).join('')}
            </select>
          </label>` : ''}
        <div class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Gender</span>
          <div class="inline-flex h-9 items-center gap-0.5 rounded-[10px] border border-border-subtle bg-elevated/85 p-0.5" role="group" aria-label="Gender Filter">
            ${genderPills.map(([val, label]) => `
              <button type="button" class="${_segBtnClass(activeGender === val)}" onclick="setGamesScopeField('gender', '${val}')">${label}</button>
            `).join('')}
          </div>
        </div>
      </div>
    </section>`;
}

async function _ensureGamesCtx(matches, gsMap, metaByMatch) {
  if (window._gamesCtx && window._gamesCtx.matches === matches) return window._gamesCtx;
  const [players, rosters, pmsList, defaultTeamName] = await Promise.all([
    txGetAll('players'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
    getSetting('team_name', 'My Team'),
  ]);
  const completed = matches.filter(m => m.status === 'completed' || m.status === 'archived');
  const pmsMap = Object.fromEntries(pmsList.map(s => [`${s.match_id}_${s.player_id}`, s]));
  window._gamesCtx = {
    matches,
    completed,
    gsMap,
    metaByMatch,
    players,
    rosters,
    pmsMap,
    defaultTeamName,
  };
  return window._gamesCtx;
}

async function switchGamesTab(tabId) {
  state.gamesTab = tabId;
  await renderMatches();
}

function setGamesScopeField(field, value) {
  const scope = getGamesScope();
  scope[field] = value;
  if (field === 'level') {
    if (value !== 'Club') scope.ageGroup = '';
    scope.gender = normalizeGenderForLevel(value, scope.gender);
  }
  _rerenderCurrentGamesView();
}

function resetGamesScope() {
  state.gamesScope = { year: '', competition: '', level: '', ageGroup: '', gender: '' };
  _matchUi.team = '';
  _matchUi.search = '';
  _matchUi.status = 'all';
  _matchUi.result = '';
  _rerenderCurrentGamesView();
}

function _rerenderCurrentGamesView() {
  const allMatches = window._allMatches || [];
  const metaByMatch = window._matchMeta || {};
  const scopeWrap = document.getElementById('games-shared-scope');
  if (scopeWrap) {
    scopeWrap.outerHTML = _renderSharedScopeBar(allMatches, metaByMatch);
  }

  const activeTab = state.gamesTab || 'matches';
  const container = document.getElementById('games-tab-content');
  if (!container) return;

  if (activeTab === 'h2h' && window._gamesCtx) {
    container.innerHTML = renderHeadToHeadTab(window._gamesCtx);
  } else if (activeTab === 'leaderboard' && window._gamesCtx) {
    container.innerHTML = renderLeaderboardTab(window._gamesCtx);
  } else {
    container.innerHTML = _renderMatchesTabShell(allMatches, metaByMatch);
    filterMatches();
  }
}

function _renderMatchesTabShell(allMatches, metaByMatch) {
  const scope = getGamesScope();
  const scoped = filterMatchesByScope(allMatches, metaByMatch, _scopeFilterArgs(scope));
  const tSet = new Set();
  for (const m of scoped) {
    if (m.home_team) tSet.add(m.home_team);
    if (m.opponent) tSet.add(m.opponent);
  }
  const teams = [...tSet].sort((a, b) => a.localeCompare(b));
  if (_matchUi.team && !tSet.has(_matchUi.team)) _matchUi.team = '';

  const resultPills = [
    ['', 'All'],
    ['W', 'W'],
    ['L', 'L'],
  ];

  return `
    <section class="rounded-2xl border border-border-subtle bg-card p-4 sm:p-5">
      <div class="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Search</span>
          <input class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="match-search" value="${_esc(_matchUi.search)}" placeholder="Team or competition…" oninput="filterMatches()">
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-brand-light">Team</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="match-team-filter" onchange="filterMatches()">
            <option value="">All Teams</option>
            ${teams.map(t => `<option value="${_esc(t)}" ${_matchUi.team === t ? 'selected' : ''}>${_esc(t)}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Status</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="match-status-filter" onchange="filterMatches()">
            <option value="all" ${_matchUi.status === 'all' ? 'selected' : ''}>All Statuses</option>
            <option value="scheduled" ${_matchUi.status === 'scheduled' ? 'selected' : ''}>Scheduled</option>
            <option value="live" ${_matchUi.status === 'live' ? 'selected' : ''}>Live</option>
            <option value="completed" ${_matchUi.status === 'completed' ? 'selected' : ''}>Completed</option>
          </select>
        </label>
        <div class="flex flex-col gap-1.5 ${_matchUi.team ? '' : 'hidden'}" id="match-result-col">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Result</span>
          <div class="inline-flex h-9 items-center gap-0.5 rounded-[10px] border border-border-subtle bg-elevated/85 p-0.5" id="match-result-filter-wrap" role="group" aria-label="Result Filter">
            ${resultPills.map(([val, label]) => `
              <button type="button" class="${_segBtnClass(_matchUi.result === val)}" data-result-pill="${val}" onclick="setMatchResultFilter('${val}')">${label}</button>
            `).join('')}
          </div>
        </div>
      </div>
      <div id="match-count-label" class="mt-2 min-h-4 text-right text-xs text-slate-400"></div>
    </section>
    <div id="matches-summary-strip"></div>
    <div class="overflow-x-auto overflow-hidden rounded-2xl border border-border-subtle bg-surface" id="matches-table-wrap"></div>`;
}

function _syncResultPillClasses(val) {
  if (!document.querySelectorAll) return;
  document.querySelectorAll('[data-result-pill]').forEach(btn => {
    const active = btn.getAttribute('data-result-pill') === val;
    btn.classList.remove(..._SEG_ACTIVE_CLS, ..._SEG_INACTIVE_CLS);
    btn.classList.add(...(active ? _SEG_ACTIVE_CLS : _SEG_INACTIVE_CLS));
  });
}

function setMatchResultFilter(val) {
  _matchUi.result = val;
  _syncResultPillClasses(val);
  filterMatches();
}

async function renderMatches() {
  const content = document.getElementById('content');
  const topbarActions = document.getElementById('topbar-actions');
  if (topbarActions) topbarActions.innerHTML = '';
  const matches = await txGetAll('matches');
  matches.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

  const { gsMap, metaByMatch } = await loadMatchMetaMap(matches, getSetting);
  window._allMatches = matches;
  window._matchMeta = metaByMatch;
  window._gamesCtx = null;

  const activeTab = state.gamesTab || 'matches';
  const tabBar = _gamesTabBarHtml(activeTab);
  const sharedScopeBar = _renderSharedScopeBar(matches, metaByMatch);

  if (activeTab === 'h2h' || activeTab === 'leaderboard') {
    const ctx = await _ensureGamesCtx(matches, gsMap, metaByMatch);
    const body = activeTab === 'h2h' ? renderHeadToHeadTab(ctx) : renderLeaderboardTab(ctx);
    content.innerHTML = `${tabBar}${sharedScopeBar}<div id="games-tab-content" class="flex flex-col gap-5">${body}</div>`;
    return;
  }

  content.innerHTML = `${tabBar}${sharedScopeBar}<div id="games-tab-content" class="flex flex-col gap-5">${_renderMatchesTabShell(matches, metaByMatch)}</div>`;
  await filterMatches();
}

function onMatchLevelChange() {
  const lv = document.getElementById('games-scope-level')?.value || '';
  setGamesScopeField('level', lv);
}

function updateMatchCountLabel(n, total = null) {
  const el = document.getElementById('match-count-label');
  if (!el) return;
  if (total != null && total > n) {
    el.textContent = `Showing latest ${n} of ${total} matches`;
  } else {
    el.textContent = `Showing ${n} ${n === 1 ? 'match' : 'matches'}`;
  }
}

function _renderSummaryStrip(matches, selectedTeam) {
  const scored = matches.filter(m => m.home_score != null && m.away_score != null && (m.status === 'completed' || m.status === 'archived'));
  if (!scored.length) return '';
  let wins = 0;
  let losses = 0;
  let ptsFor = 0;
  let ptsOpp = 0;
  for (const m of scored) {
    const isAway = Boolean(selectedTeam && m.opponent === selectedTeam && m.home_team !== selectedTeam);
    const my = Number(isAway ? m.away_score : m.home_score);
    const opp = Number(isAway ? m.home_score : m.away_score);
    if (!Number.isFinite(my) || !Number.isFinite(opp)) continue;
    ptsFor += my;
    ptsOpp += opp;
    if (my > opp) wins++;
    else if (my < opp) losses++;
  }
  const gp = scored.length;
  const winPct = wins + losses > 0 ? ((wins / (wins + losses)) * 100).toFixed(1) : '0.0';
  const avgFor = (ptsFor / gp).toFixed(1);
  const avgOpp = (ptsOpp / gp).toFixed(1);
  const diffVal = (ptsFor - ptsOpp) / gp;
  const diffStr = `${diffVal >= 0 ? '+' : ''}${diffVal.toFixed(1)}`;
  const diffColor = diffVal > 0 ? 'text-emerald-400' : diffVal < 0 ? 'text-red-400' : 'text-slate-100';

  return `<div class="grid grid-cols-2 gap-3 md:grid-cols-4">
    <div class="rounded-[10px] border border-border-subtle bg-card px-[18px] py-4 shadow-sm">
      <div class="mb-2 text-[11px] font-semibold uppercase tracking-[0.05em] text-slate-400">Record (W–L)</div>
      <div class="text-[28px] font-extrabold leading-[1.1] tabular-nums text-blue-400">${wins}–${losses}</div>
      <div class="mt-0.5 text-[11px] text-slate-400">${winPct}% win rate · ${gp} GP</div>
    </div>
    <div class="rounded-[10px] border border-border-subtle bg-card px-[18px] py-4 shadow-sm">
      <div class="mb-2 text-[11px] font-semibold uppercase tracking-[0.05em] text-slate-400">Avg PTS</div>
      <div class="text-[28px] font-extrabold leading-[1.1] tabular-nums text-slate-100">${avgFor}</div>
      <div class="mt-0.5 text-[11px] text-slate-400">${ptsFor} total</div>
    </div>
    <div class="rounded-[10px] border border-border-subtle bg-card px-[18px] py-4 shadow-sm">
      <div class="mb-2 text-[11px] font-semibold uppercase tracking-[0.05em] text-slate-400">Avg OPP PTS</div>
      <div class="text-[28px] font-extrabold leading-[1.1] tabular-nums text-slate-100">${avgOpp}</div>
      <div class="mt-0.5 text-[11px] text-slate-400">${ptsOpp} total</div>
    </div>
    <div class="rounded-[10px] border border-border-subtle bg-card px-[18px] py-4 shadow-sm">
      <div class="mb-2 text-[11px] font-semibold uppercase tracking-[0.05em] text-slate-400">Point Diff +/-</div>
      <div class="text-[28px] font-extrabold leading-[1.1] tabular-nums ${diffColor}">${diffStr}</div>
      <div class="mt-0.5 text-[11px] text-slate-400">per game</div>
    </div>
  </div>`;
}

function renderMatchesTable(matches, metaByMatch = {}, selectedTeam = '') {
  if (!matches.length) {
    return uiEmptyState({
      icon: iconCalendar(22),
      title: 'No matches found',
      description: 'Try adjusting filters or add a new match.',
    });
  }

  const thCls = 'px-2.5 py-2 text-[11px] sm:px-3.5 sm:py-2.5';
  const tdCls = 'px-2.5 py-2 text-[13px] sm:px-3.5 sm:py-2.5';
  const limit = _matchUi.limit || MATCH_PAGE_SIZE;
  const visible = matches.slice(0, limit);
  const remaining = matches.length - visible.length;

  return `<table><thead><tr>
    <th class="${thCls}">Date</th><th class="${thCls}">Matchup</th><th class="${thCls}">Competition</th><th class="${thCls}">Level</th><th class="${thCls}">Score</th><th class="${thCls}">Status</th><th class="${thCls}">Actions</th>
  </tr></thead>
  <tbody>${visible.map(m => {
    const isAway = Boolean(selectedTeam && m.opponent === selectedTeam && m.home_team !== selectedTeam);
    const myScore = isAway ? m.away_score : m.home_score;
    const oppScore = isAway ? m.home_score : m.away_score;
    const win = myScore != null && oppScore != null && myScore > oppScore;
    const loss = myScore != null && oppScore != null && myScore < oppScore;
    const matchup = selectedTeam
      ? `vs ${(isAway ? m.home_team : m.opponent) || '—'}`
      : (m.home_team ? `${m.home_team} vs ${m.opponent || '—'}` : (m.opponent || '—'));
    const meta = metaByMatch[m.id] || {};
    const genderLabel = _genderLabel(meta.gender);
    const lvLabel = [meta.level, meta.ageGroup, genderLabel].filter(Boolean).join(' · ') || '—';
    const canOpenBox = m.status === 'completed' || m.status === 'live' || m.status === 'archived';
    const rowAttr = canOpenBox ? `class="cursor-pointer transition-colors hover:bg-brand/10" onclick="viewBoxScore('${_esc(m.id)}')"` : '';
    return `<tr ${rowAttr}>
      <td class="${tdCls} whitespace-nowrap">${m.date ? _esc(m.date.split('T')[0]) : '—'}</td>
      <td class="${tdCls} font-semibold">${_esc(matchup)}</td>
      <td class="${tdCls} td-muted">${_esc(meta.competition || m.competition || '—')}</td>
      <td class="${tdCls} td-muted text-xs">${_esc(lvLabel)}</td>
      <td class="${tdCls} whitespace-nowrap">
        <span class="font-bold tabular-nums">${myScore ?? '—'}–${oppScore ?? '—'}</span>
        ${selectedTeam && m.status === 'completed' ? uiBadge(win ? 'W' : loss ? 'L' : 'D', { tone: win ? 'success' : loss ? 'danger' : 'neutral', className: 'ml-1' }) : ''}
      </td>
      <td class="${tdCls}">${uiBadge(m.status, { tone: m.status === 'live' ? 'danger' : m.status === 'completed' ? 'success' : m.status === 'scheduled' ? 'brand' : 'neutral' })}</td>
      <td class="${tdCls}" onclick="event.stopPropagation()">
        <div class="flex flex-nowrap gap-1 whitespace-nowrap">
          ${m.status === 'scheduled' ? `<button type="button" class="inline-flex min-w-[28px] cursor-pointer items-center justify-center rounded-md border border-red-500/30 bg-red-500/15 px-1.5 py-1 text-xs font-medium text-red-400 transition-colors hover:bg-red-500/25" onclick="event.stopPropagation();startLiveMatch('${_esc(m.id)}')" title="Start Live Match" aria-label="Start Live Match">${iconPlay(13)}</button>` : ''}
          <button type="button" class="inline-flex min-w-[28px] cursor-pointer items-center justify-center rounded-md border border-amber-court/30 bg-amber-court/15 px-1.5 py-1 text-xs font-medium text-amber-court transition-colors hover:bg-amber-court/25" onclick="event.stopPropagation();showManualStatsModal('${_esc(m.id)}')" title="Input Stats" aria-label="Input Stats">${iconStats(14)}</button>
          ${m.status === 'completed' || m.status === 'live' ? uiButton({ label: 'Box', variant: 'secondary', size: 'sm', onclick: `event.stopPropagation();viewBoxScore('${_esc(m.id)}')` }) : ''}
          ${uiButton({ label: 'Edit', variant: 'secondary', size: 'sm', onclick: `event.stopPropagation();showNewMatchModal('${_esc(m.id)}')` })}
          <button type="button" class="inline-flex min-w-[28px] cursor-pointer items-center justify-center rounded-md border border-transparent bg-red-600/90 px-1.5 py-1 text-xs font-medium text-white transition-colors hover:bg-red-500" onclick="event.stopPropagation();deleteMatch('${_esc(m.id)}','${(m.opponent || '').replace(/'/g, "\\'")}','${m.date?.split('T')[0] || ''}')" title="Delete match" aria-label="Delete match">${iconTrash(14)}</button>
        </div>
      </td>
    </tr>`;
  }).join('')}</tbody></table>${remaining > 0 ? `
    <div class="flex items-center justify-center gap-2 border-t border-border-subtle px-3 py-3">
      ${uiButton({ label: `Show ${Math.min(MATCH_PAGE_SIZE, remaining)} more (${remaining} left)`, variant: 'secondary', size: 'sm', onclick: 'loadMoreMatches()' })}
    </div>` : ''}`;
}

async function loadMoreMatches() {
  _matchUi.limit += MATCH_PAGE_SIZE;
  await filterMatches({ keepLimit: true });
}

async function filterMatches(opts = {}) {
  if (!opts?.keepLimit) _matchUi.limit = MATCH_PAGE_SIZE;
  const scope = getGamesScope();
  const searchEl = document.getElementById('match-search');
  const teamEl = document.getElementById('match-team-filter');
  const statusEl = document.getElementById('match-status-filter');

  if (searchEl) _matchUi.search = searchEl.value || '';
  if (teamEl) _matchUi.team = teamEl.value || '';
  if (statusEl) _matchUi.status = statusEl.value || 'all';

  const search = _matchUi.search.toLowerCase();
  let team = _matchUi.team;
  const status = _matchUi.status;

  const allMatches = window._allMatches || [];
  const metaMap = window._matchMeta || {};

  // Cascade Team options from active shared scope
  if (teamEl) {
    const scopedForTeams = filterMatchesByScope(allMatches, metaMap, _scopeFilterArgs(scope));
    const tSet = new Set();
    for (const m of scopedForTeams) {
      if (m.home_team) tSet.add(m.home_team);
      if (m.opponent) tSet.add(m.opponent);
    }
    const scopedTeams = [...tSet].sort((a, b) => a.localeCompare(b));
    if (team && !tSet.has(team)) {
      team = '';
      _matchUi.team = '';
    }
    teamEl.innerHTML = `<option value="">All Teams</option>` +
      scopedTeams.map(t => `<option value="${_esc(t)}" ${team === t ? 'selected' : ''}>${_esc(t)}</option>`).join('');
  }

  // Show Result column only when a specific Team is selected
  if (!team && _matchUi.result) _matchUi.result = '';
  const resultCol = document.getElementById('match-result-col');
  if (resultCol) {
    resultCol.classList.toggle('hidden', !team);
    if (!team) {
      _syncResultPillClasses('');
    }
  }

  const anyFilterActive = Boolean(_hasActiveScope(scope) || search || team);
  const summaryEl = document.getElementById('matches-summary-strip');
  const tableWrap = document.getElementById('matches-table-wrap');

  if (!anyFilterActive) {
    if (summaryEl) summaryEl.innerHTML = '';
    if (tableWrap) {
      tableWrap.innerHTML = _renderScopePromptCard('Choose a competition, year, level, gender, or team to view matches.');
    }
    const countEl = document.getElementById('match-count-label');
    if (countEl) countEl.textContent = '';
    return;
  }

  const result = team ? _matchUi.result : '';
  let matches = filterMatchesByScope(allMatches, metaMap, _scopeFilterArgs(scope, {
    search,
    team,
    status,
  }));

  if (team && (result === 'W' || result === 'L')) {
    matches = matches.filter(m => {
      const isAway = Boolean(team && m.opponent === team && m.home_team !== team);
      const myScore = isAway ? m.away_score : m.home_score;
      const oppScore = isAway ? m.home_score : m.away_score;
      if (myScore == null || oppScore == null) return false;
      return result === 'W' ? myScore > oppScore : myScore < oppScore;
    });
  }

  if (summaryEl) {
    summaryEl.innerHTML = team ? _renderSummaryStrip(matches, team) : '';
  }

  if (tableWrap) {
    tableWrap.innerHTML = renderMatchesTable(matches, metaMap, team);
  }
  updateMatchCountLabel(matches.length);
}

async function deleteMatch(matchId, opponent, date) {
  if (!confirm(`Delete the match vs ${opponent} (${date || '?'})?\n\nAll events, roster entries, and match stats will also be permanently deleted.\n\nContinue?`)) return;

  // Delete related records (game_events no longer stored)
  const [rosters] = await Promise.all([
    txGetAll('match_rosters', 'match_id', matchId),
  ]);
  for (const r of rosters) await txDelete('match_rosters', r.id);
  await txDelete('matches', matchId);
  await audit('match', matchId, 'delete', { opponent, date });

  toast(`Match vs ${opponent} deleted.`, 'success');

  window._allMatches = (window._allMatches || []).filter(m => m.id !== matchId);
  await filterMatches();
}

async function showNewMatchModal(id = null) {
  let m = id ? await txGet('matches', id) : null;
  const seasons = await txGetAll('seasons');
  const currentSeason = seasons.find(s => s.is_current);
  showModal(`${id ? 'Edit' : 'Schedule'} Match`, `
    <div class="${UI_FORM_ROW_CLS}">
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Date & Time</label>
        <input class="${UI_FIELD_CLS}" id="m-date" type="datetime-local" value="${m?.date?.slice(0, 16) || new Date().toISOString().slice(0, 16)}"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Opponent *</label>
        <input class="${UI_FIELD_CLS}" id="m-opp" value="${m?.opponent || ''}" placeholder="Opponent team name"></div>
    </div>
    <div class="${UI_FORM_ROW_CLS}">
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Competition</label>
        <input class="${UI_FIELD_CLS}" id="m-comp" value="${m?.competition || ''}" placeholder="e.g. NBL, Friendly"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Season</label>
        <select class="${UI_FIELD_CLS}" id="m-season">
          <option value="">No season</option>
          ${seasons.map(s => `<option value="${s.id}" ${(m?.season_id === s.id || (id == null && currentSeason?.id === s.id)) ? 'selected' : ''}>${s.name}</option>`).join('')}
        </select></div>
    </div>
    <div class="${UI_FORM_ROW_CLS}">
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Venue</label>
        <input class="${UI_FIELD_CLS}" id="m-venue" value="${m?.venue || ''}" placeholder="Gym / arena name"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Category</label>
        <select class="${UI_FIELD_CLS}" id="m-cat">
          <option value="regular" ${m?.category === 'regular' ? 'selected' : ''}>Regular Season</option>
          <option value="friendly" ${m?.category === 'friendly' ? 'selected' : ''}>Friendly</option>
          <option value="playoff" ${m?.category === 'playoff' ? 'selected' : ''}>Playoff</option>
          <option value="tournament" ${m?.category === 'tournament' ? 'selected' : ''}>Tournament</option>
        </select></div>
    </div>
    <div class="${UI_FORM_ROW_CLS}">
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Quarter Duration (min)</label>
        <input class="${UI_FIELD_CLS}" id="m-qdur" type="number" value="${m?.quarter_duration || 10}" min="5" max="15"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Status</label>
        <select class="${UI_FIELD_CLS}" id="m-status">
          <option value="scheduled" ${m?.status === 'scheduled' || !m ? 'selected' : ''}>Scheduled</option>
          <option value="completed" ${m?.status === 'completed' ? 'selected' : ''}>Completed</option>
        </select></div>
    </div>
    ${m?.status === 'completed' || m?.status === 'live' ? `
    <div class="${UI_FORM_ROW_CLS}">
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Home Score (Us)</label>
        <input class="${UI_FIELD_CLS}" id="m-hscore" type="number" value="${m?.home_score ?? ''}"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Away Score (Opp)</label>
        <input class="${UI_FIELD_CLS}" id="m-ascore" type="number" value="${m?.away_score ?? ''}"></div>
    </div>` : ''}
    <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Notes</label>
      <textarea class="${UI_FIELD_CLS} min-h-[84px] resize-y" id="m-notes">${m?.notes || ''}</textarea></div>
  `, async () => {
    const opponent = document.getElementById('m-opp').value.trim();
    if (!opponent) { toast('Opponent name required', 'error'); return false; }
    const teamName = await getSetting('team_name', 'My Team');
    const obj = {
      id: id || uuid(),
      date: document.getElementById('m-date').value || now(),
      home_team: teamName,
      opponent,
      competition: document.getElementById('m-comp').value || null,
      season_id: document.getElementById('m-season').value || null,
      venue: document.getElementById('m-venue').value || null,
      category: document.getElementById('m-cat').value || 'regular',
      quarter_duration: parseInt(document.getElementById('m-qdur').value) || 10,
      status: document.getElementById('m-status').value || 'scheduled',
      home_score: parseInt(document.getElementById('m-hscore')?.value) ?? null,
      away_score: parseInt(document.getElementById('m-ascore')?.value) ?? null,
      notes: document.getElementById('m-notes').value || null,
      created_at: m?.created_at || now(),
      updated_at: now(),
    };
    if (isNaN(obj.home_score)) obj.home_score = null;
    if (isNaN(obj.away_score)) obj.away_score = null;
    await txPut('matches', obj);
    await audit('match', obj.id, id ? 'update' : 'create', { opponent });
    toast(`Match ${id ? 'updated' : 'scheduled'}`, 'success');
    closeModal();
    await renderMatches();
  });
}

async function startLiveMatch(matchId) {
  state.liveMatch = await txGet('matches', matchId);
  if (!state.liveMatch) return;
  state.liveMatch.status = 'live';
  state.liveMatch.current_period = state.liveMatch.current_period || 1;
  await txPut('matches', state.liveMatch);
  await navigate('video-analysis');
}

async function openBoxScore(matchId) {
  state.selectedMatchId = matchId;
  state.bsView = 'detail';
  await navigate('boxscore');
}
async function viewBoxScore(matchId) { await openBoxScore(matchId); }

Object.assign(window, {
  _matchYear,
  _matchAgeGroup,
  getGamesScope,
  setGamesScopeField,
  resetGamesScope,
  setMatchResultFilter,
  switchGamesTab,
  renderMatches,
  onMatchLevelChange,
  updateMatchCountLabel,
  renderMatchesTable,
  loadMoreMatches,
  filterMatches,
  deleteMatch,
  showNewMatchModal,
  startLiveMatch,
  openBoxScore,
  viewBoxScore,
});
export { renderMatches, getGamesScope, setGamesScopeField, resetGamesScope };
