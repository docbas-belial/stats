import { state } from '../../../shared/config/state.js';
import { loadMatchMetaMap } from '../../../shared/utils/match-utils.js';
import { normalizeGenderForLevel } from '../../../shared/config/constants.js';
import { renderHeadToHeadTab } from './h2h.js';
import { renderLeaderboardTab } from './leaderboard.js';
import {
  _matchYear,
  _matchAgeGroup,
  _matchUi,
  getGamesScope,
  _gamesTabBarHtml,
  _renderSharedScopeBar,
  _ensureGamesCtx,
} from './scope.js';
import {
  _renderMatchesTabShell,
  setMatchResultFilter,
  updateMatchCountLabel,
  renderMatchesTable,
  loadMoreMatches,
  filterMatches,
} from './list.js';
import {
  _registerMatchesRenderer,
  deleteMatch,
  showNewMatchModal,
  startLiveMatch,
  openBoxScore,
  viewBoxScore,
} from './modal.js';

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

_registerMatchesRenderer(renderMatches);

function onMatchLevelChange() {
  const lv = document.getElementById('games-scope-level')?.value || '';
  setGamesScopeField('level', lv);
}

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
