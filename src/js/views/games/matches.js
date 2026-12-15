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
import { renderHeadToHeadTab } from './matches-h2h.js';
import { renderLeaderboardTab } from './matches-leaderboard.js';

// ============================================================
// MATCHES
// ============================================================
const _matchYear = extractMatchYear;
const _matchAgeGroup = extractMatchAgeGroup;
const _CATEGORY_KEYS = new Set(['regular', 'friendly', 'playoff', 'tournament']);

// Tab-local match center controls (not shared with H2H / Leaderboard)
const _matchUi = {
  search: '',
  team: '',
  status: 'all',
  result: '',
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

const _FILTER_PROMPT_ICON = `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>`;
const _ICON_STATS = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4"/><path d="M12 16h4"/><path d="M8 11h.01"/><path d="M8 16h.01"/></svg>`;
const _ICON_TRASH = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>`;

function _renderScopePromptCard(helperText) {
  return `<div class="empty-state ys-matches-empty text-center" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px">
    <div style="width:48px;height:48px;border-radius:14px;border:1px solid #1e293b;background:rgba(30,41,59,.45);color:#64748b;display:inline-flex;align-items:center;justify-content:center;margin-bottom:4px">${_FILTER_PROMPT_ICON}</div>
    <div class="empty-state-title">Select a Competition or Filter Above</div>
    <div style="font-size:13px;color:var(--text-muted)">${_esc(helperText)}</div>
  </div>`;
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

function ensureMatchesStyles() {
  if (document.getElementById('ys-matches-page-css')) return;
  if (!document.head || !document.createElement) return;
  const style = document.createElement('style');
  style.id = 'ys-matches-page-css';
  style.textContent = `
    .ys-matches-page { display: flex; flex-direction: column; gap: 16px; }
    .ys-shared-scope-card { padding: 14px 18px; border: 1px solid #1e293b; border-bottom: none; border-radius: 16px 16px 0 0; background: #0b1120; margin-bottom: 0; }
    .ys-shared-scope-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px 12px; align-items: end; margin-top: 10px; padding-top: 10px; border-top: 1px solid rgba(30,41,59,.7); }
    .ys-shared-scope-grid select, .ys-matches-filters input, .ys-matches-filters select { height: 36px; padding: 0 12px; font-size: 13px; border-radius: 10px; }
    .ys-segmented { display: inline-flex; align-items: center; gap: 2px; padding: 3px; border-radius: 10px; border: 1px solid #334155; background: rgba(15,23,42,.85); height: 36px; }
    .ys-seg-btn { border: none; background: transparent; color: #94a3b8; font-size: 12px; font-weight: 700; padding: 0 11px; height: 28px; border-radius: 7px; cursor: pointer; transition: background .15s, color .15s; white-space: nowrap; }
    .ys-seg-btn:hover { color: #e2e8f0; }
    .ys-seg-btn.active { background: #2563eb; color: #fff; }
    .ys-matches-hero { padding: 12px 18px 14px; border: 1px solid #1e293b; border-top: 1px solid rgba(30,41,59,.7); border-radius: 0 0 16px 16px; background: #0d1424; margin-bottom: 0; }
    .ys-matches-filters { gap: 12px; align-items: end; }
    .ys-matches-icon-btn { display: inline-flex; align-items: center; justify-content: center; padding: 0 7px; min-width: 28px; }
    .ys-matches-summary-strip { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
    .ys-matches-results { border: 1px solid #1e293b; border-radius: 16px; background: #0b1120; overflow: hidden; }
    .ys-matches-results table th { padding: 10px 14px !important; font-size: 11px !important; }
    .ys-matches-results table td { padding: 10px 14px !important; font-size: 13px !important; }
    .ys-matches-results tr.ys-row-clickable { cursor: pointer; }
    .ys-matches-results tr.ys-row-clickable:hover { background: rgba(59,130,246,.07); }
    .ys-matches-empty { padding: 44px 24px; }
    .ys-games-subtab-page { display: flex; flex-direction: column; gap: 16px; }
    .ys-games-hero { padding: 12px 18px 14px; border: 1px solid #1e293b; border-top: 1px solid rgba(30,41,59,.7); border-radius: 0 0 16px 16px; background: #0d1424; }
    .ys-games-subtab-page .card { background: #0b1120; border-color: #1e293b; border-radius: 16px; }
    .ys-games-selector-panel { padding: 20px 22px; border: 1px solid #1e293b; border-radius: 16px; background: #0b1120; }
    .ys-h2h-team-grid { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: end; gap: 12px; }
    .ys-h2h-vs-col { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; padding-bottom: 2px; }
    .ys-h2h-swap-btn { width: 34px; height: 34px; border-radius: 999px; border: 1px solid #334155; background: #0f172a; color: #e2e8f0; font-size: 15px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; transition: border-color .15s, background .15s, color .15s; }
    .ys-h2h-swap-btn:hover { border-color: #3b82f6; background: rgba(37,99,235,.2); color: #fff; }
    .ys-tape-banner { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 16px; padding: 18px 22px; border-radius: 16px; border: 1px solid #1e293b; background: linear-gradient(135deg, rgba(37,99,235,.14), rgba(11,17,32,.96) 50%, rgba(16,185,129,.12)); }
    .ys-lb-sticky-col { position: sticky; left: 0; z-index: 2; background: #0b1120; }
    thead .ys-lb-sticky-col { z-index: 3; background: #0f172a; }
    tbody tr:hover .ys-lb-sticky-col { background: #131c31; }
    @media (max-width: 768px) {
      .ys-matches-summary-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    @media (max-width: 640px) {
      .ys-matches-hero, .ys-shared-scope-card, .ys-games-hero, .ys-games-selector-panel { padding: 14px; }
      .ys-matches-results table th, .ys-matches-results table td { padding: 8px 10px !important; }
      .ys-h2h-team-grid { grid-template-columns: minmax(0, 1fr); }
      .ys-h2h-vs-col { flex-direction: row; padding: 0; }
      .ys-tape-banner { grid-template-columns: minmax(0, 1fr); text-align: center; }
    }
  `;
  document.head.append(style);
}

function _gamesTabBarHtml(activeTab) {
  const tabs = [
    ['matches', 'Matches'],
    ['h2h', 'Head-to-Head'],
    ['leaderboard', 'Competition Leaderboard'],
  ];
  return `<div class="tab-bar" role="tablist">
    ${tabs.map(([id, label]) => `
      <div class="tab ${activeTab === id ? 'active' : ''}" role="tab" aria-selected="${activeTab === id}" onclick="switchGamesTab('${id}')">${label}</div>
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
    <section class="ys-shared-scope-card" id="games-shared-scope">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-[10px] font-bold tracking-wider uppercase text-slate-400">FILTER</span>
          <span class="badge ${hasScope ? 'badge-blue' : 'badge-gray'}" id="games-scope-summary">${_esc(activeBadge)}</span>
        </div>
        ${hasScope ? `<button type="button" class="btn btn-secondary btn-sm" onclick="resetGamesScope()">↺ Reset</button>` : ''}
      </div>
      <div class="ys-shared-scope-grid">
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Year</span>
          <select class="form-select w-full" id="games-scope-year" onchange="setGamesScopeField('year', this.value)">
            <option value="">All Years</option>
            ${years.map(y => `<option value="${_esc(y)}" ${scope.year === y ? 'selected' : ''}>${_esc(y)}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Competition</span>
          <select class="form-select w-full" id="games-scope-comp" onchange="setGamesScopeField('competition', this.value)">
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
          <select class="form-select w-full" id="games-scope-level" onchange="setGamesScopeField('level', this.value)">
            <option value="">All Levels</option>
            ${levels.map(lv => `<option value="${_esc(lv)}" ${scope.level === lv ? 'selected' : ''}>${_esc(lv)}</option>`).join('')}
          </select>
        </label>
        ${scope.level === 'Club' ? `
          <label class="flex flex-col gap-1.5">
            <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Age Group</span>
            <select class="form-select w-full" id="games-scope-age" onchange="setGamesScopeField('ageGroup', this.value)">
              <option value="">All U8–U18</option>
              ${BSM_CLUB_AGES.map(a => `<option value="${_esc(a)}" ${scope.ageGroup === a ? 'selected' : ''}>${_esc(a)}</option>`).join('')}
            </select>
          </label>` : ''}
        <div class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Gender</span>
          <div class="ys-segmented" role="group" aria-label="Gender Filter">
            ${genderPills.map(([val, label]) => `
              <button type="button" class="ys-seg-btn ${activeGender === val ? 'active' : ''}" onclick="setGamesScopeField('gender', '${val}')">${label}</button>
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
    <section class="ys-matches-hero">
      <div class="ys-matches-filters grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Search</span>
          <input class="form-input w-full" id="match-search" value="${_esc(_matchUi.search)}" placeholder="Team or competition…" oninput="filterMatches()">
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-blue-400">Team</span>
          <select class="form-select w-full" id="match-team-filter" onchange="filterMatches()">
            <option value="">All Teams</option>
            ${teams.map(t => `<option value="${_esc(t)}" ${_matchUi.team === t ? 'selected' : ''}>${_esc(t)}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Status</span>
          <select class="form-select w-full" id="match-status-filter" onchange="filterMatches()">
            <option value="all" ${_matchUi.status === 'all' ? 'selected' : ''}>All Statuses</option>
            <option value="scheduled" ${_matchUi.status === 'scheduled' ? 'selected' : ''}>Scheduled</option>
            <option value="live" ${_matchUi.status === 'live' ? 'selected' : ''}>Live</option>
            <option value="completed" ${_matchUi.status === 'completed' ? 'selected' : ''}>Completed</option>
          </select>
        </label>
        <div class="flex flex-col gap-1.5" id="match-result-col" style="${_matchUi.team ? '' : 'display:none'}">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Result</span>
          <div class="ys-segmented" id="match-result-filter-wrap" role="group" aria-label="Result Filter">
            ${resultPills.map(([val, label]) => `
              <button type="button" class="ys-seg-btn ${_matchUi.result === val ? 'active' : ''}" data-result-pill="${val}" onclick="setMatchResultFilter('${val}')">${label}</button>
            `).join('')}
          </div>
        </div>
      </div>
      <div id="match-count-label" class="text-xs text-slate-400" style="margin-top:8px;text-align:right;min-height:16px"></div>
    </section>
    <div id="matches-summary-strip"></div>
    <div class="tbl-wrap ys-matches-results" id="matches-table-wrap"></div>`;
}

function setMatchResultFilter(val) {
  _matchUi.result = val;
  if (document.querySelectorAll) {
    document.querySelectorAll('[data-result-pill]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-result-pill') === val);
    });
  }
  filterMatches();
}

async function renderMatches() {
  ensureMatchesStyles();
  const content = document.getElementById('content');
  document.getElementById('topbar-actions').innerHTML = `<button class="btn btn-primary" onclick="showNewMatchModal()">+ New Match</button>`;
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
    content.innerHTML = `${tabBar}${sharedScopeBar}<div id="games-tab-content" class="ys-games-subtab-page">${body}</div>`;
    return;
  }

  content.innerHTML = `${tabBar}${sharedScopeBar}<div id="games-tab-content" class="ys-matches-page">${_renderMatchesTabShell(matches, metaByMatch)}</div>`;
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
  const diffColor = diffVal > 0 ? 'var(--accent-success)' : diffVal < 0 ? '#f87171' : 'var(--text-primary)';

  return `<div class="ys-matches-summary-strip">
    <div class="stat-tile stat-tile-accent">
      <div class="stat-tile-label">Record (W–L)</div>
      <div class="stat-tile-value">${wins}–${losses}</div>
      <div style="font-size:11px;color:var(--text-muted);margin-top:2px">${winPct}% win rate · ${gp} GP</div>
    </div>
    <div class="stat-tile">
      <div class="stat-tile-label">Avg PTS</div>
      <div class="stat-tile-value">${avgFor}</div>
      <div style="font-size:11px;color:var(--text-muted);margin-top:2px">${ptsFor} total</div>
    </div>
    <div class="stat-tile">
      <div class="stat-tile-label">Avg OPP PTS</div>
      <div class="stat-tile-value">${avgOpp}</div>
      <div style="font-size:11px;color:var(--text-muted);margin-top:2px">${ptsOpp} total</div>
    </div>
    <div class="stat-tile">
      <div class="stat-tile-label">Point Diff +/-</div>
      <div class="stat-tile-value" style="color:${diffColor}">${diffStr}</div>
      <div style="font-size:11px;color:var(--text-muted);margin-top:2px">per game</div>
    </div>
  </div>`;
}

function renderMatchesTable(matches, metaByMatch = {}, selectedTeam = '') {
  if (!matches.length) return `<div class="empty-state ys-matches-empty text-center"><div class="empty-state-icon">🗒️</div><div class="empty-state-title">No matches found</div><div>Try adjusting filters or add a new match.</div></div>`;

  return `<table><thead><tr>
    <th>Date</th><th>Matchup</th><th>Competition</th><th>Level</th><th>Score</th><th>Status</th><th>Actions</th>
  </tr></thead>
  <tbody>${matches.map(m => {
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
    const rowAttr = canOpenBox ? `class="ys-row-clickable" onclick="viewBoxScore('${_esc(m.id)}')"` : '';
    return `<tr ${rowAttr}>
      <td style="white-space:nowrap">${m.date ? _esc(m.date.split('T')[0]) : '—'}</td>
      <td style="font-weight:600">${_esc(matchup)}</td>
      <td class="td-muted">${_esc(meta.competition || m.competition || '—')}</td>
      <td class="td-muted" style="font-size:12px">${_esc(lvLabel)}</td>
      <td style="white-space:nowrap">
        <span style="font-weight:700;font-variant-numeric:tabular-nums">${myScore ?? '—'}–${oppScore ?? '—'}</span>
        ${selectedTeam && m.status === 'completed' ? `<span class="badge ${win ? 'badge-green' : loss ? 'badge-red' : 'badge-gray'}" style="margin-left:4px">${win ? 'W' : loss ? 'L' : 'D'}</span>` : ''}
      </td>
      <td><span class="badge ${m.status === 'live' ? 'badge-red' : m.status === 'completed' ? 'badge-green' : m.status === 'scheduled' ? 'badge-blue' : 'badge-gray'}">${_esc(m.status)}</span></td>
      <td onclick="event.stopPropagation()">
        <div style="display:flex;gap:4px;flex-wrap:nowrap;white-space:nowrap">
          ${m.status === 'scheduled' ? `<button class="btn btn-sm" style="background:rgba(239,68,68,.15);color:#f87171;border:1px solid rgba(239,68,68,.3)" onclick="event.stopPropagation();startLiveMatch('${_esc(m.id)}')">▶</button>` : ''}
          <button class="btn btn-secondary btn-sm ys-matches-icon-btn" style="background:rgba(245,158,11,.15);color:#fbbf24;border:1px solid rgba(245,158,11,.3)" onclick="event.stopPropagation();showManualStatsModal('${_esc(m.id)}')" title="Input Stats" aria-label="Input Stats">${_ICON_STATS}</button>
          ${m.status === 'completed' || m.status === 'live' ? `<button class="btn btn-secondary btn-sm" onclick="event.stopPropagation();viewBoxScore('${_esc(m.id)}')">Box</button>` : ''}
          <button class="btn btn-secondary btn-sm" onclick="event.stopPropagation();showNewMatchModal('${_esc(m.id)}')">Edit</button>
          <button class="btn btn-danger btn-sm ys-matches-icon-btn" onclick="event.stopPropagation();deleteMatch('${_esc(m.id)}','${(m.opponent || '').replace(/'/g, "\\'")}','${m.date?.split('T')[0] || ''}')" title="Delete match" aria-label="Delete match">${_ICON_TRASH}</button>
        </div>
      </td>
    </tr>`;
  }).join('')}</tbody></table>`;
}

async function filterMatches() {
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
    resultCol.style.display = team ? '' : 'none';
    if (!team && document.querySelectorAll) {
      document.querySelectorAll('[data-result-pill]').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-result-pill') === '');
      });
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
    <div class="form-row">
      <div class="form-group"><label class="form-label">Date & Time</label>
        <input class="form-input" id="m-date" type="datetime-local" value="${m?.date?.slice(0, 16) || new Date().toISOString().slice(0, 16)}"></div>
      <div class="form-group"><label class="form-label">Opponent *</label>
        <input class="form-input" id="m-opp" value="${m?.opponent || ''}" placeholder="Opponent team name"></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Competition</label>
        <input class="form-input" id="m-comp" value="${m?.competition || ''}" placeholder="e.g. NBL, Friendly"></div>
      <div class="form-group"><label class="form-label">Season</label>
        <select class="form-select" id="m-season">
          <option value="">No season</option>
          ${seasons.map(s => `<option value="${s.id}" ${(m?.season_id === s.id || (id == null && currentSeason?.id === s.id)) ? 'selected' : ''}>${s.name}</option>`).join('')}
        </select></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Venue</label>
        <input class="form-input" id="m-venue" value="${m?.venue || ''}" placeholder="Gym / arena name"></div>
      <div class="form-group"><label class="form-label">Category</label>
        <select class="form-select" id="m-cat">
          <option value="regular" ${m?.category === 'regular' ? 'selected' : ''}>Regular Season</option>
          <option value="friendly" ${m?.category === 'friendly' ? 'selected' : ''}>Friendly</option>
          <option value="playoff" ${m?.category === 'playoff' ? 'selected' : ''}>Playoff</option>
          <option value="tournament" ${m?.category === 'tournament' ? 'selected' : ''}>Tournament</option>
        </select></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Quarter Duration (min)</label>
        <input class="form-input" id="m-qdur" type="number" value="${m?.quarter_duration || 10}" min="5" max="15"></div>
      <div class="form-group"><label class="form-label">Status</label>
        <select class="form-select" id="m-status">
          <option value="scheduled" ${m?.status === 'scheduled' || !m ? 'selected' : ''}>Scheduled</option>
          <option value="completed" ${m?.status === 'completed' ? 'selected' : ''}>Completed</option>
        </select></div>
    </div>
    ${m?.status === 'completed' || m?.status === 'live' ? `
    <div class="form-row">
      <div class="form-group"><label class="form-label">Home Score (Us)</label>
        <input class="form-input" id="m-hscore" type="number" value="${m?.home_score ?? ''}"></div>
      <div class="form-group"><label class="form-label">Away Score (Opp)</label>
        <input class="form-input" id="m-ascore" type="number" value="${m?.away_score ?? ''}"></div>
    </div>` : ''}
    <div class="form-group"><label class="form-label">Notes</label>
      <textarea class="form-textarea" id="m-notes">${m?.notes || ''}</textarea></div>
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
  filterMatches,
  deleteMatch,
  showNewMatchModal,
  startLiveMatch,
  openBoxScore,
  viewBoxScore,
});
export { renderMatches, getGamesScope, setGamesScopeField, resetGamesScope };
