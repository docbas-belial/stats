import { state } from '../../../shared/config/state.js';
import {
  extractMatchYear,
  extractMatchAgeGroup,
  normalizeGender,
} from '../../../shared/utils/match-utils.js';
import { canWriteData } from '../../../app/auth.js';
import { isMixGenderAllowed } from '../../../shared/config/constants.js';
import { getFacetedFilterOptions, sortAgeGroups } from '../../../shared/ui/filter-options.js';
import { iconFilter, iconReset } from '../../../shared/ui/icons.js';
import { UI_FIELD_CLS, uiBadge, uiButton, uiEmptyState } from '../../../shared/ui/ui.js';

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
      ageGroup: meta.ageGroup || _matchAgeGroup(m) || '',
      gender: normalizeGender(meta.gender || ''),
    };
    return [...new Set([m.home_team, m.opponent].filter(Boolean))].map(team => ({ ...base, team }));
  });

  const selectedComp = _CATEGORY_KEYS.has(scope.competition) ? '' : scope.competition;
  const facets = getFacetedFilterOptions(facetRows, {
    year: scope.year,
    competition: selectedComp,
    level: scope.level,
    ageGroup: scope.level === 'Club' ? scope.ageGroup : '',
    gender: normalizeGender(scope.gender),
  });

  const years = [...new Set(facets.year)].sort((a, b) => b.localeCompare(a));
  const comps = [...new Set(facets.competition)].sort((a, b) => a.localeCompare(b));
  const levels = facets.level.length ? facets.level : [...BSM_LEVELS];
  const ageGroups = sortAgeGroups(facets.ageGroup);
  if (scope.level === 'Club' && scope.ageGroup && !ageGroups.includes(scope.ageGroup)) {
    scope.ageGroup = '';
  }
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
          ${canWriteData() ? uiButton({ label: '+ New Match', variant: 'primary', size: 'sm', onclick: 'showNewMatchModal()' }) : ''}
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
              ${ageGroups.map(a => `<option value="${_esc(a)}" ${scope.ageGroup === a ? 'selected' : ''}>${_esc(a)}</option>`).join('')}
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

export {
  _matchYear,
  _matchAgeGroup,
  _CATEGORY_KEYS,
  MATCH_PAGE_SIZE,
  _matchUi,
  _esc,
  _genderLabel,
  getGamesScope,
  _scopeFilterArgs,
  _SEG_BASE_CLS,
  _SEG_ACTIVE_CLS,
  _SEG_INACTIVE_CLS,
  _segBtnClass,
  _renderScopePromptCard,
  _hasActiveScope,
  _formatScopeBadge,
  _gamesTabBarHtml,
  _renderSharedScopeBar,
  _ensureGamesCtx,
};
