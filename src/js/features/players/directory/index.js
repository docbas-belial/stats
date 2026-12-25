import { state } from '../../../shared/config/state.js';
import { canWriteData } from '../../../app/auth.js';
import { BSM_CLUB_AGES, BSM_LEVELS, isMixGenderAllowed } from '../../../shared/config/constants.js';
import { setActiveTeam, syncActiveTeam } from '../../../shared/ui/active-team.js';
import { getFacetedFilterOptions, resolveAutoLevel, sortAgeGroups } from '../../../shared/ui/filter-options.js';
import { UI_FIELD_CLS, uiButton } from '../../../shared/ui/ui.js';
import { iconCard, iconLink, iconPlus, iconX } from '../../../shared/ui/icons.js';
import {
  _aggregateScopedEntries,
  _buildPlayerDirectoryData,
  _fmtMinutesAvg,
  _isLegacyOpponentOrphan,
  _persistPlayersFilters,
  _restorePlayersFiltersIfNeeded,
  encodeParam,
  safeHtml,
} from './data.js';
import { playerRow, renderPlayersGrid, showStatusPopup } from './grid.js';
import {
  deletePlayer as deletePlayerModal,
  showPlayerModal as openPlayerModal,
  syncPlayerFormMixGenderOption,
} from './modal.js';
import {
  copyShareField,
  downloadPlayerStatsJpg,
  openScoutingCardFromModal,
  refreshPlayerStatsView,
  setStatsModalCourtMode,
  showPlayerStats,
  togglePlayerShareEnabled,
  togglePlayerSharePanel,
} from './stats-modal.js';

let _playersStatMode = 'average'; // 'average' | 'total'
let _playersSortKey = 'number';   // 'number' | 'name' | 'gp' | 'min' | 'pts' | 'fgPct' | 'pm3' | 'ftPct' | 'orb' | 'drb' | 'trb' | 'ast' | 'stl' | 'blk' | 'tov' | 'pf' | 'eff'
let _playersSortDir = 'asc';      // 'asc' | 'desc'
let _filterPlayersTimer = null;

function _renderGridWithState(active, inactive, careerByPid = {}) {
  return renderPlayersGrid(active, inactive, careerByPid, {
    statMode: _playersStatMode,
    sortKey: _playersSortKey,
    sortDir: _playersSortDir,
  });
}

async function changePlayersStatMode(mode) {
  _playersStatMode = mode === 'total' ? 'total' : 'average';
  await filterPlayers();
}

async function sortPlayersBy(key) {
  if (_playersSortKey === key) {
    _playersSortDir = _playersSortDir === 'asc' ? 'desc' : 'asc';
  } else {
    _playersSortKey = key;
    // Default descending for performance stats, ascending for jersey # and name
    _playersSortDir = (key === 'number' || key === 'name') ? 'asc' : 'desc';
  }
  await filterPlayers();
}

function exportActivePlayersBoxScore() {
  _persistPlayersFilters();
  try {
    sessionStorage.setItem('ys_vrc_prefill_v1', JSON.stringify({
      year: state.playersYear || '',
      competition: state.playersComp || '',
      level: state.playersLevel || '',
      gender: state.playersGender || '',
      team: state.playersTeam && state.playersTeam !== '__no_match__' ? state.playersTeam : '',
      section: 'Box Score',
    }));
  } catch {
    // Ignore storage errors
  }
  navigate('export');
}

function _updatePlayersHeroMeta() {
  const titleEl = document.getElementById('ys-pl-hero-title');
  const subEl = document.getElementById('ys-pl-hero-sub');
  const resetBtn = document.getElementById('ys-pl-reset-btn');
  const filtersGrid = document.getElementById('ys-pl-filters-grid');

  const teamLabel = state.playersTeam === '__no_match__'
    ? 'New Roster (Not Yet Playing)'
    : (state.playersTeam || 'Player Directory');

  if (titleEl) titleEl.textContent = teamLabel;

  if (subEl) {
    const parts = [];
    if (state.playersComp) parts.push(state.playersComp);
    if (state.playersLevel) {
      parts.push(state.playersLevel === 'Club' && state.playersAgeGroup
        ? `Club (${state.playersAgeGroup})`
        : state.playersLevel);
    }
    if (state.playersGender) {
      parts.push(state.playersGender === 'Putra' ? 'Men' : state.playersGender === 'Putri' ? 'Women' : state.playersGender);
    }
    if (state.playersYear) parts.push(state.playersYear);

    subEl.textContent = parts.length
      ? parts.join(' • ')
      : 'Filter by year, competition, level, gender & team or search players across all rosters';
  }

  const hasFilters = Boolean(
    state.playersSearch ||
    state.playersYear ||
    state.playersComp ||
    state.playersLevel ||
    state.playersAgeGroup ||
    state.playersGender ||
    state.playersTeam
  );
  if (resetBtn) {
    resetBtn.style.display = hasFilters ? 'inline-flex' : 'none';
  }
  if (filtersGrid) {
    filtersGrid.className = state.playersLevel === 'Club'
      ? 'mt-4 pt-4 gap-3 ys-shared-filter-grid grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 border-t border-border-subtle/80'
      : 'mt-4 pt-4 gap-3 ys-shared-filter-grid grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 border-t border-border-subtle/80';
  }
}

async function clearPlayersFilters() {
  state.playersSearch = '';
  state.playersYear = '';
  state.playersComp = '';
  state.playersLevel = '';
  state.playersAgeGroup = '';
  state.playersGender = '';
  state.playersTeam = '';
  setActiveTeam('');

  const searchEl = document.getElementById('player-search');
  const yearEl = document.getElementById('player-year-filter');
  const compEl = document.getElementById('player-comp-filter');
  const levelEl = document.getElementById('player-level-filter');
  const ageEl = document.getElementById('player-age-filter');
  const genderEl = document.getElementById('player-gender-filter');
  const teamEl = document.getElementById('player-team-filter');

  if (searchEl) searchEl.value = '';
  if (yearEl) yearEl.value = '';
  if (compEl) compEl.value = '';
  if (levelEl) levelEl.value = '';
  if (ageEl) ageEl.value = '';
  if (genderEl) genderEl.value = '';
  if (teamEl) teamEl.value = '';

  _persistPlayersFilters();
  await filterPlayers();
}

async function quickPickPlayersTeam(encodedTeam) {
  const teamName = decodeURIComponent(encodedTeam);
  const teamEl = document.getElementById('player-team-filter');
  if (!teamEl) return;

  if (teamName === '__no_match__') {
    teamEl.value = '__no_match__';
    await filterPlayers();
    return;
  }

  teamEl.value = teamName;
  await filterPlayers();
}

async function renderPlayers() {
  _restorePlayersFiltersIfNeeded();
  syncActiveTeam('playersTeam');

  const content = document.getElementById('content');
  const actionsEl = document.getElementById('topbar-actions');
  if (actionsEl) actionsEl.innerHTML = '';

  content.innerHTML = '<div class="loading"><div class="spinner"></div> Loading…</div>';

  const data = await _buildPlayerDirectoryData();
  window._playerDirCache = data;

  const { players, allTeams, allComps, allYears } = data;
  players.sort((a, b) => (a.number ?? 999) - (b.number ?? 999) || String(a.name).localeCompare(String(b.name)));

  if (state.playersYear && !allYears.includes(state.playersYear)) state.playersYear = '';
  if (state.playersComp && !allComps.includes(state.playersComp)) state.playersComp = '';
  if (state.playersLevel !== 'Club') state.playersAgeGroup = '';

  const escAttr = s => String(s ?? '').replace(/"/g, '&quot;');
  const filterColumnsClass = state.playersLevel === 'Club'
    ? 'mt-4 pt-4 gap-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7'
    : 'mt-4 pt-4 gap-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6';

  content.innerHTML = `<div class="flex flex-col gap-5">
    <!-- Hero Header & Cascading Filter Bar -->
    <section class="rounded-xl border border-border-subtle bg-surface p-4 sm:px-5 sm:py-4">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <span class="px-2 py-0.5 rounded-md bg-brand/20 border border-brand/40 text-brand-light text-[10px] font-extrabold tracking-wider uppercase">YOUR STATS</span>
            <span class="text-xs font-extrabold tracking-wider uppercase text-slate-300">PLAYERS</span>
            <span class="px-2.5 py-0.5 rounded-full bg-elevated border border-border-subtle text-slate-300 text-[11px] font-bold font-mono tabular-nums">${players.length} Total</span>
          </div>
          <h1 id="ys-pl-hero-title" class="text-lg sm:text-xl font-extrabold text-white tracking-tight mt-1 mb-0">Player Directory</h1>
          <div id="ys-pl-hero-sub" class="text-xs text-slate-400 mt-0.5">
            Filter by year, competition, level, gender &amp; team or search players across all rosters
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          ${state.playersTeam && state.playersTeam !== '__no_match__' ? uiButton({ label: 'Export Roster', icon: iconCard(14), variant: 'secondary', size: 'sm', attrs: 'title="Export Roster Box Score PNG / PDF"', onclick: 'exportActivePlayersBoxScore()' }) : ''}
          ${canWriteData() ? uiButton({ label: 'Merge Teams', icon: iconLink(14), variant: 'secondary', size: 'sm', attrs: 'title="Merge duplicate team/school names"', onclick: 'showMergeTeamsModal()' }) : ''}
          ${canWriteData() ? uiButton({ label: 'Merge Players', icon: iconLink(14), variant: 'secondary', size: 'sm', attrs: 'title="Merge duplicate player records"', onclick: 'showMergePlayersModal()' }) : ''}
          ${canWriteData() ? uiButton({ label: 'Add Player', icon: iconPlus(14), variant: 'primary', size: 'sm', onclick: 'showPlayerModal()' }) : ''}
          ${uiButton({ label: 'Reset', icon: iconX(14), variant: 'secondary', size: 'sm', attrs: 'id="ys-pl-reset-btn" style="display:none"', onclick: 'clearPlayersFilters()' })}
        </div>
      </div>

      <div id="ys-pl-filters-grid" class="${filterColumnsClass} ys-shared-filter-grid border-t border-border-subtle/80">
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Search</span>
          <input class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="player-search" placeholder="Name or #…" value="${escAttr(state.playersSearch || '')}" oninput="debouncedFilterPlayers()">
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Year</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="player-year-filter" onchange="filterPlayers()">
            <option value="">All Years</option>
            ${allYears.map(y => `<option value="${escAttr(y)}" ${state.playersYear === y ? 'selected' : ''}>${safeHtml(y)}</option>`).join('')}
          </select>
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Competition</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="player-comp-filter" onchange="filterPlayers()">
            <option value="">All Competitions</option>
            ${allComps.map(c => `<option value="${escAttr(c)}" ${state.playersComp === c ? 'selected' : ''}>${safeHtml(c)}</option>`).join('')}
          </select>
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Level</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="player-level-filter" onchange="filterPlayers()">
            <option value="">All Levels</option>
            ${BSM_LEVELS.map(lv => `<option value="${lv}" ${state.playersLevel === lv ? 'selected' : ''}>${lv}</option>`).join('')}
          </select>
        </label>

        <label id="player-age-filter-wrap" class="flex flex-col gap-1.5" style="${state.playersLevel === 'Club' ? '' : 'display:none'}">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Age Group</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="player-age-filter" onchange="filterPlayers()" style="${state.playersLevel === 'Club' ? '' : 'display:none'}">
            <option value="">U8–U18</option>
            ${BSM_CLUB_AGES.map(a => `<option value="${a}" ${state.playersAgeGroup === a ? 'selected' : ''}>${a}</option>`).join('')}
          </select>
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Gender</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="player-gender-filter" onchange="filterPlayers()">
            <option value="">All Genders</option>
            <option value="Putra" ${state.playersGender === 'Putra' ? 'selected' : ''}>Men</option>
            <option value="Putri" ${state.playersGender === 'Putri' ? 'selected' : ''}>Women</option>
            ${isMixGenderAllowed(state.playersLevel) ? `<option value="MIX" ${state.playersGender === 'MIX' ? 'selected' : ''}>MIX</option>` : ''}
          </select>
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-brand-light">Team</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="player-team-filter" onchange="filterPlayers()">
            <option value="">— Select Team —</option>
            <option value="__no_match__" ${state.playersTeam === '__no_match__' ? 'selected' : ''}>Not Yet Playing (New Roster)</option>
            ${allTeams.map(t => `<option value="${escAttr(t)}" ${state.playersTeam === t ? 'selected' : ''}>${safeHtml(t)}</option>`).join('')}
          </select>
        </label>
      </div>
    </section>

    <div id="players-grid"></div>
  </div>`;

  await filterPlayers();
}

async function setPlayerStatus(id, newStatus) {
  document.getElementById('status-popup')?.remove();
  const player = await txGet('players', id);
  if (!player || player.status === newStatus) return;
  player.status = newStatus;
  player.updated_at = now();
  await txPut('players', player);
  await audit('player', id, newStatus, {});
  toast(`${player.name} → ${newStatus}`, 'success');
  await filterPlayers();
}

function debouncedFilterPlayers() {
  clearTimeout(_filterPlayersTimer);
  _filterPlayersTimer = setTimeout(() => {
    filterPlayers();
  }, 200);
}

async function filterPlayers() {
  const searchRaw = document.getElementById('player-search')?.value || '';
  const search = searchRaw.toLowerCase();
  const year = document.getElementById('player-year-filter')?.value || '';
  const comp = document.getElementById('player-comp-filter')?.value || '';
  const level = document.getElementById('player-level-filter')?.value || '';
  const ageEl = document.getElementById('player-age-filter');
  const ageWrap = document.getElementById('player-age-filter-wrap');
  const ageGroup = level === 'Club' ? (ageEl?.value || '') : '';
  if (ageEl) {
    if (ageEl.style) ageEl.style.display = level === 'Club' ? '' : 'none';
    if (level !== 'Club') ageEl.value = '';
  }
  if (ageWrap?.style) {
    ageWrap.style.display = level === 'Club' ? '' : 'none';
  }
  const genderEl = document.getElementById('player-gender-filter');
  if (genderEl && typeof genderEl.querySelector === 'function') {
    const mixOpt = genderEl.querySelector('option[value="MIX"]');
    if (isMixGenderAllowed(level)) {
      if (!mixOpt && typeof genderEl.insertAdjacentHTML === 'function') {
        genderEl.insertAdjacentHTML('beforeend', '<option value="MIX">MIX</option>');
      }
    } else if (mixOpt) {
      const wasMix = genderEl.value === 'MIX';
      mixOpt.remove();
      if (wasMix) genderEl.value = '';
    }
  }
  const gender = genderEl?.value || '';
  const teamEl = document.getElementById('player-team-filter');
  let team = teamEl?.value || '';

  const data = window._playerDirCache || await _buildPlayerDirectoryData();
  const careerByPid = data.careerByPid;

  const facetRows = data.players.flatMap(p => (careerByPid[p.id]?.entries || []).map(e => ({
    year: e.year || '', competition: e.competition || '', level: e.level || '', ageGroup: e.ageGroup || '', gender: e.gender || '', team: e.team || '',
  })));
  const facetOptions = getFacetedFilterOptions(facetRows, {
    year, competition: comp, level, ageGroup: level === 'Club' ? ageGroup : '', gender, team: team === '__no_match__' ? '' : team,
  });
  const levelEl = document.getElementById('player-level-filter');
  const nextLevel = resolveAutoLevel(team === '__no_match__' ? '' : team, level, facetOptions.level);
  if (levelEl && nextLevel && nextLevel !== level) {
    levelEl.value = nextLevel;
    return filterPlayers();
  }
  let staleFacet = false;
  const refreshFacet = (id, field, selected, label, customValues) => {
    const select = document.getElementById(id);
    if (!select) return;
    const values = customValues || facetOptions[field].sort((a, b) => a.localeCompare(b));
    const active = values.includes(selected) ? selected : '';
    if (selected && !active) { select.value = ''; staleFacet = true; }
    select.innerHTML = `<option value="">${label}</option>` + values.map(value => `<option value="${String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}" ${active === value ? 'selected' : ''}>${value === 'Putra' ? 'Men' : value === 'Putri' ? 'Women' : safeHtml(value)}</option>`).join('');
  };
  refreshFacet('player-year-filter', 'year', year, 'All Years');
  refreshFacet('player-comp-filter', 'competition', comp, 'All Competitions');
  refreshFacet('player-level-filter', 'level', level, 'All Levels');
  if (level === 'Club') {
    refreshFacet('player-age-filter', 'ageGroup', ageGroup, 'U8–U18', sortAgeGroups(facetOptions.ageGroup));
  }
  refreshFacet('player-gender-filter', 'gender', gender, 'All Genders');
  if (staleFacet) return filterPlayers();

  // Cascade Team options based on selected Year, Competition, Level, Age Group, and Gender
  const teamPlayerCounts = new Map();
  const scopedTeamsSet = new Set();
  for (const p of data.players) {
    const entries = careerByPid[p.id]?.entries;
    if (!entries) continue;
    const seenTeamsForPlayer = new Set();
    for (const e of entries) {
      if (year && e.year !== year) continue;
      if (comp && e.competition !== comp) continue;
      if (level && e.level !== level) continue;
      if (level === 'Club' && ageGroup && e.ageGroup !== ageGroup) continue;
      if (gender && e.gender !== gender) continue;
      if (e.team) {
        scopedTeamsSet.add(e.team);
        seenTeamsForPlayer.add(e.team);
      }
    }
    for (const t of seenTeamsForPlayer) {
      teamPlayerCounts.set(t, (teamPlayerCounts.get(t) || 0) + 1);
    }
  }

  if (teamEl) {
    const scopedTeams = [...scopedTeamsSet].sort((a, b) => a.localeCompare(b));
    if (team && team !== '__no_match__' && !scopedTeamsSet.has(team)) team = '';
    teamEl.innerHTML = `<option value="">— Select Team —</option>` +
      `<option value="__no_match__" ${team === '__no_match__' ? 'selected' : ''}>Not Yet Playing (New Roster)</option>` +
      scopedTeams.map(t => `<option value="${t.replace(/"/g, '&quot;')}" ${team === t ? 'selected' : ''}>${safeHtml(t)}</option>`).join('');
  }

  // Persist filter choices in state & sessionStorage
  if (team === '__no_match__') state.playersTeam = '';
  else if (team !== state.playersTeam) state.playersTeam = setActiveTeam(team);
  else state.playersTeam = syncActiveTeam('playersTeam');
  state.playersSearch = searchRaw;
  state.playersYear = year;
  state.playersComp = comp;
  state.playersLevel = level;
  state.playersAgeGroup = ageGroup;
  state.playersGender = gender;
  _persistPlayersFilters();
  _updatePlayersHeroMeta();

  const matchesSearch = p => !search || (p.name || '').toLowerCase().includes(search) || (p.number + '').includes(search);
  const matchesUnplayedMeta = p =>
    (!level || !p.level || p.level === level) &&
    (!gender || !p.gender || p.gender === gender);

  if (team === '__no_match__') {
    const unplayed = data.players.filter(p =>
      !_isLegacyOpponentOrphan(p, careerByPid) &&
      !(careerByPid[p.id]?.entries?.length) &&
      matchesSearch(p) &&
      matchesUnplayedMeta(p)
    );
    unplayed.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    document.getElementById('players-grid').innerHTML = _renderGridWithState(
      unplayed.filter(p => p.status === 'active'),
      unplayed.filter(p => p.status !== 'active'),
      {}
    );
    return;
  }

  if (team) {
    const scopedStatsByPid = {};
    const players = [];
    for (const p of data.players) {
      if (!matchesSearch(p)) continue;
      const scoped = _aggregateScopedEntries(careerByPid[p.id]?.entries, { year, comp, level, ageGroup, gender, team });
      if (!scoped) continue;
      scopedStatsByPid[p.id] = scoped;
      players.push(p);
    }
    players.sort((a, b) => (a.number ?? 999) - (b.number ?? 999) || String(a.name).localeCompare(String(b.name)));

    document.getElementById('players-grid').innerHTML = _renderGridWithState(
      players.filter(p => p.status === 'active'),
      players.filter(p => p.status !== 'active'),
      scopedStatsByPid
    );
    return;
  }

  if (search) {
    const scopedStatsByPid = {};
    const players = [];
    for (const p of data.players) {
      if (!matchesSearch(p)) continue;
      const entries = careerByPid[p.id]?.entries;
      if (entries?.length) {
        const scoped = _aggregateScopedEntries(entries, { year, comp, level, ageGroup, gender, team });
        if (!scoped) continue;
        scopedStatsByPid[p.id] = scoped;
        players.push(p);
      } else if (!year && !comp && !ageGroup && !team && !_isLegacyOpponentOrphan(p, careerByPid) && matchesUnplayedMeta(p)) {
        players.push(p);
      }
    }
    players.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    document.getElementById('players-grid').innerHTML = _renderGridWithState(
      players.filter(p => p.status === 'active'),
      players.filter(p => p.status !== 'active'),
      scopedStatsByPid
    );
    return;
  }

  const unplayed = (!year && !comp && !ageGroup)
    ? data.players
      .filter(p => !_isLegacyOpponentOrphan(p, careerByPid) && !(careerByPid[p.id]?.entries?.length) && matchesUnplayedMeta(p))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)))
    : [];

  const quickPickTeams = [...teamPlayerCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 6);

  document.getElementById('players-grid').innerHTML = `
    <section class="rounded-2xl border border-border-subtle bg-surface px-6 py-11 text-center ${unplayed.length ? 'mb-5' : ''}">
      <div class="w-12 h-12 rounded-2xl bg-brand/15 border border-brand/30 text-brand-light flex items-center justify-center mx-auto mb-3">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 000 18M12 3a14 14 0 010 18"/></svg>
      </div>
      <h2 class="text-base sm:text-lg font-extrabold text-white m-0">Select a Team to View Players</h2>
      <div class="text-xs sm:text-sm text-slate-400 mt-1.5 mx-auto max-w-[460px]">
        Choose a team from the filter bar above, search by player name, or tap one of the active teams below.
      </div>
      ${quickPickTeams.length ? `
        <div class="flex flex-wrap items-center justify-center gap-2.5 mt-5">
          ${quickPickTeams.map(([tm, count]) => `
            <div role="button" tabindex="0" onclick="quickPickPlayersTeam('${encodeParam(tm)}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();quickPickPlayersTeam('${encodeParam(tm)}');}" class="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-card hover:bg-brand/20 border border-border-subtle hover:border-brand/50 text-xs font-bold text-slate-200 hover:text-white transition cursor-pointer">
              <span>${safeHtml(tm)}</span>
              <span class="px-1.5 py-0.5 rounded bg-elevated text-[10px] font-mono tabular-nums text-slate-400">${count} PL</span>
            </div>
          `).join('')}
        </div>
      ` : ''}
    </section>
    ${unplayed.length ? `
      <div class="mb-2 text-[11px] font-extrabold text-slate-400 uppercase tracking-[0.06em]">
        Not Yet Playing / New Roster (${unplayed.length})
      </div>
      ${_renderGridWithState(
    unplayed.filter(p => p.status === 'active'),
    unplayed.filter(p => p.status !== 'active'),
    {}
  )}
    ` : ''}`;
}

function showPlayerModal(id = null) {
  return openPlayerModal(id, renderPlayers);
}

function deletePlayer(id) {
  return deletePlayerModal(id, renderPlayers);
}

Object.assign(window, {
  _fmtMinutesAvg,
  _buildPlayerDirectoryData,
  renderPlayers,
  clearPlayersFilters,
  quickPickPlayersTeam,
  changePlayersStatMode,
  sortPlayersBy,
  exportActivePlayersBoxScore,
  renderPlayersGrid: _renderGridWithState,
  playerRow,
  showStatusPopup,
  setPlayerStatus,
  filterPlayers,
  debouncedFilterPlayers,
  showPlayerModal,
  syncPlayerFormMixGenderOption,
  deletePlayer,
  showPlayerStats,
  refreshPlayerStatsView,
  setStatsModalCourtMode,
  openScoutingCardFromModal,
  togglePlayerSharePanel,
  togglePlayerShareEnabled,
  copyShareField,
  downloadPlayerStatsJpg,
});

export { renderPlayers, _buildPlayerDirectoryData, filterPlayers, _aggregateScopedEntries };
