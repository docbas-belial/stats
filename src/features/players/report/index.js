import { state } from '../../../shared/config/state.js';
import { formatGenderLabel, isMixGenderAllowed, normalizeGenderForLevel } from '../../../shared/config/constants.js';
import { escapeHtml } from '../../../shared/ui/ui.js';
import {
  filterMatchesByScope,
  filterMatchesByPlayer,
  aggregatePlayerStats,
  matchRecordKeys,
  pmsRowsByMatch,
  resolvePmsTeam,
  rowsForMatch,
} from '../../../shared/utils/match-utils.js';
import { buildPlayerReportData, computeAtRimFreq, derivePlayerArchetype } from '../report-cards/index.js';
import { getFacetedFilterOptions, resolveAutoLevel, sortAgeGroups } from '../../../shared/ui/filter-options.js';
import { getGlobalFilterScope, resetGlobalFilterScope, updateGlobalFilterScope } from '../../../shared/ui/active-team.js';
import {
  iconReset,
  iconCard,
  iconStats,
  iconDownload,
  iconUsers,
  iconTrophy,
  iconTarget,
} from '../../../shared/ui/icons.js';
import { renderDetailTab, renderRatingTab, renderRecapTab, renderTeamContributionTab } from './tabs.js';
import {
  _PR_CARD_FORMAT_KEY,
  _getSelectedCardFormat,
  closePlayerCardPreviewModal,
  exportPlayerReportJpg as runExportPlayerReportJpg,
  openPlayerCardPreviewModal as showPlayerCardPreviewModal,
} from './cards.js';
import {
  _getPlayerReportBaseData,
  _loadMatchShotsForScope,
  _prReportCache,
  _prRosterAggCache,
  _prScopedShotsCache,
} from './data.js';

let _playerCardCourtMode = 'dots'; // 'dots' | 'heatmap'
let _autoPickPlayer = false;
let _prAllTeamsMode = false;
let _latestPlayerReport = null;

async function _buildAllCareerReportForExport(playerName) {
  const cleanName = String(playerName || '').trim();
  if (!cleanName) return _latestPlayerReport;
  const { completed, gsMap, players, rosters, pmsMap } = await _getPlayerReportBaseData();
  const careerReport = buildPlayerReportData({
    scopedMatches: completed,
    teamName: '',
    playerName: cleanName,
    gsMap,
    players,
    rosters,
    pmsMap,
  });
  if (!careerReport) return _latestPlayerReport;

  const careerMatchIds = new Set(completed.map(m => String(m.id || '')).filter(Boolean));
  const careerGsIds = new Set(
    completed.map(m => {
      const gs = gsMap[m.id];
      const raw = m?.gs_match_id ?? m?.external_id ?? gs?.gsMatchId ?? gs?.matchId ?? '';
      if (raw !== '' && raw != null) return String(raw).trim();
      const hit = String(m?.id || '').match(/(\d{5,})$/);
      return hit ? hit[1] : '';
    }).filter(Boolean),
  );
  const { eventShots } = await _loadMatchShotsForScope(careerGsIds, careerMatchIds);
  const normName = str => String(str || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const targetPlayer = normName(careerReport.player.name);
  const playerTeamSet = new Set(
    (careerReport.gameRows || []).map(g => normName(g.team)).filter(Boolean),
  );

  careerReport.eventShots = eventShots;
  careerReport.playerShots = eventShots.filter(s => {
    const st = normName(s.team_name);
    if (st && playerTeamSet.size > 0 && ![...playerTeamSet].some(t => st === t || st.includes(t) || t.includes(st))) {
      return false;
    }
    return normName(s.player_name) === targetPlayer;
  });
  return careerReport;
}

function changePlayerCardFormat(fmt) {
  const next = (fmt === 'scouting-16x9' || fmt === 'career-png') ? fmt : 'pro-4x5';
  state.prCardFormat = next;
  try {
    localStorage.setItem(_PR_CARD_FORMAT_KEY, next);
  } catch (_) { }
  const dlBtn = document.getElementById('pr-download-btn');
  if (dlBtn) {
    dlBtn.innerHTML = `${iconDownload(14)} ${next === 'career-png' ? 'Download PNG' : 'Download JPG'}`;
  }
  const modal = document.getElementById('ys-pr-card-preview-modal');
  if (modal) void openPlayerCardPreviewModal();
}

function changePlayerCardCourtMode(mode) {
  _playerCardCourtMode = mode === 'heatmap' ? 'heatmap' : 'dots';
  const modal = document.getElementById('ys-pr-card-preview-modal');
  if (modal) void openPlayerCardPreviewModal();
}

async function openPlayerCardPreviewModal() {
  const fmt = _getSelectedCardFormat();
  const report = fmt === 'career-png'
    ? await _buildAllCareerReportForExport(state.prPlayer)
    : _latestPlayerReport;
  showPlayerCardPreviewModal(report, _playerCardCourtMode);
}

async function exportPlayerReportJpg(formatOverride) {
  const fmt = formatOverride || _getSelectedCardFormat();
  const report = fmt === 'career-png'
    ? await _buildAllCareerReportForExport(state.prPlayer)
    : _latestPlayerReport;
  return runExportPlayerReportJpg(report, fmt, _playerCardCourtMode);
}

async function resetPlayerReportFilters() {
  state.prYear = '';
  state.prCompetition = '';
  state.prLevel = '';
  state.prAgeGroup = '';
  state.prGender = '';
  state.prTeam = '';
  _prAllTeamsMode = false;
  resetGlobalFilterScope();
  state.prPlayer = '';
  await renderPlayerReportPage();
}

export async function viewPlayerCareerMatches() {
  state.prYear = '';
  state.prCompetition = '';
  state.prLevel = '';
  state.prAgeGroup = '';
  state.prGender = '';
  state.prTeam = '';
  _prAllTeamsMode = true;
  await renderPlayerReportPage();
}

async function changePlayerReportFilter(type, value) {
  if (type === 'year') state.prYear = value;
  if (type === 'comp') state.prCompetition = decodeURIComponent(value);
  if (type === 'level') {
    state.prLevel = value;
    if (value !== 'Club') state.prAgeGroup = '';
    state.prGender = normalizeGenderForLevel(value, state.prGender);
  }
  if (type === 'ageGroup') state.prAgeGroup = value;
  if (type === 'gender') state.prGender = value;
  if (type === 'team') {
    const nextTeam = decodeURIComponent(value);
    if (nextTeam) {
      _prAllTeamsMode = false;
      state.prTeam = nextTeam;
      updateGlobalFilterScope({ team: nextTeam });
      // Keep the selected player when narrowing to one of their own teams; otherwise auto-pick.
      if (!state.prPlayer) _autoPickPlayer = true;
    } else {
      _prAllTeamsMode = true;
      state.prTeam = '';
      _autoPickPlayer = false;
    }
  }
  if (type === 'player') state.prPlayer = decodeURIComponent(value);
  if ((type === 'player' && state.prPlayer) || (type === 'team' && state.prTeam)) {
    const loaderHtml = '<div class="rounded-2xl border border-border-subtle bg-surface px-6 py-12 flex items-center justify-center"><div class="loading"><div class="spinner"></div> Loading player report…</div></div>';
    const exportRoot = document.getElementById('pr-export-root');
    if (exportRoot) {
      exportRoot.innerHTML = loaderHtml;
    } else {
      const container = _activePrContainer?.querySelector?.('[data-pr-page]') || document.querySelector('[data-pr-page]');
      if (container && container.lastElementChild) {
        container.lastElementChild.outerHTML = loaderHtml;
      }
    }
    await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
  }
  await renderPlayerReportPage();
}

function _renderPlayerReportTabBody(report, activeTab) {
  if (activeTab === 'detail') return renderDetailTab(report);
  if (activeTab === 'team') return renderTeamContributionTab(report);
  if (activeTab === 'rating') return renderRatingTab(report);
  return renderRecapTab(report);
}

async function changePlayerReportTab(tab) {
  state.prTab = tab;
  const bodyEl = document.getElementById('pr-tab-body');
  if (_latestPlayerReport && bodyEl) {
    const activeTab = ['detail', 'team', 'rating', 'recap'].includes(tab) ? tab : 'detail';
    document.querySelectorAll('[data-pr-tab]').forEach(btn => {
      const isActive = btn.getAttribute('data-pr-tab') === activeTab;
      btn.className = `inline-flex items-center gap-1.5 px-[13px] py-[7px] rounded-[9px] text-[12.5px] font-bold whitespace-nowrap cursor-pointer border transition-all ${isActive ? 'text-blue-300 bg-brand/20 border-blue-500/45' : 'text-slate-400 bg-transparent border-transparent hover:text-slate-50 hover:bg-slate-800/65'}`;
    });
    bodyEl.innerHTML = _renderPlayerReportTabBody(_latestPlayerReport, activeTab);
    return;
  }
  await renderPlayerReportPage();
}

export function _collectScopedPlayerOptions(scoped, { gsMap = {}, players = [], rosters = [], pmsMap = {} } = {}) {
  const playerById = new Map((players || []).map(p => [String(p.id), p]));
  const pmsByMatch = pmsRowsByMatch(pmsMap);
  const byName = new Map();
  const addOption = (name, number = null) => {
    const clean = String(name || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    const existing = byName.get(key);
    if (!existing) {
      byName.set(key, { name: clean, number: number ?? null });
    } else if (existing.number == null && number != null) {
      existing.number = number;
    }
  };
  for (const m of scoped || []) {
    const gs = gsMap[m.id];
    const hasGsBoxes = Boolean(gs && (gs.homeBox?.length || gs.awayBox?.length));
    if (hasGsBoxes) {
      for (const box of [gs.homeBox, gs.awayBox]) {
        for (const row of box || []) {
          const pid = String(row.player_id ?? row.playerId ?? row.id ?? '');
          const p = pid ? playerById.get(pid) : null;
          addOption(p?.name || row.name, row.number ?? row.player_number ?? p?.number ?? null);
        }
      }
    }
    for (const r of rowsForMatch(pmsByMatch, m, gs)) {
      const p = r.player_id != null ? playerById.get(String(r.player_id)) : null;
      addOption(p?.name || r.player_name || r.name, r.player_number ?? r.number ?? p?.number ?? null);
    }
    const keys = matchRecordKeys(m, gs);
    for (const r of rosters || []) {
      if (!r.player_id || !keys.includes(String(r.match_id))) continue;
      const p = playerById.get(String(r.player_id));
      if (p) addOption(p.name, p.number ?? null);
    }
  }
  return [...byName.values()];
}

export function _resolvePlayerTeamsInMatch(m, playerName, { gsMap = {}, players = [], rosters = [], pmsByMatch = new Map(), defaultTeamName = 'My Team' } = {}) {
  const target = String(playerName || '').trim().toLowerCase();
  if (!target || !m) return [];
  const playerById = new Map((players || []).map(p => [String(p.id), p]));
  const teams = new Set();
  const gs = gsMap[m.id];

  const rowMatchesPlayer = (row) => {
    const pid = String(row?.player_id ?? row?.playerId ?? row?.id ?? '');
    const p = pid ? playerById.get(pid) : null;
    const resolved = String(p?.name || row?.player_name || row?.name || '').trim().toLowerCase();
    return resolved === target;
  };

  if (gs && (gs.homeBox?.length || gs.awayBox?.length)) {
    if ((gs.homeBox || []).some(rowMatchesPlayer) && m.home_team) teams.add(m.home_team);
    if ((gs.awayBox || []).some(rowMatchesPlayer) && m.opponent) teams.add(m.opponent);
  }

  const keys = matchRecordKeys(m, gs);
  for (const rec of rowsForMatch(pmsByMatch, m, gs)) {
    if (!rowMatchesPlayer(rec)) continue;
    const roster = (rosters || []).find(r => keys.includes(String(r.match_id)) && String(r.player_id || '') === String(rec.player_id || ''));
    const team = resolvePmsTeam(m, rec, roster, defaultTeamName);
    if (team) teams.add(team);
  }

  for (const r of rosters || []) {
    if (!r.player_id || !keys.includes(String(r.match_id))) continue;
    const p = playerById.get(String(r.player_id));
    if (!p || String(p.name || '').trim().toLowerCase() !== target) continue;
    const team = resolvePmsTeam(m, null, r, defaultTeamName);
    if (team) teams.add(team);
  }

  return [...teams];
}

let _activePrContainer = null;

/** @param {HTMLElement | null} [targetEl] */
export async function renderPlayerReportPage(targetEl = null) {
  if (targetEl) {
    _activePrContainer = targetEl;
    _prAllTeamsMode = Boolean(state.prPlayer && !state.prTeam);
    if (!state.prPlayer) {
      const global = getGlobalFilterScope();
      state.prYear = global.year || state.prYear || '';
      state.prCompetition = global.competition || state.prCompetition || '';
      state.prLevel = global.level || state.prLevel || '';
      state.prAgeGroup = global.ageGroup || state.prAgeGroup || '';
      state.prGender = global.gender || state.prGender || '';
      state.prTeam = global.team || state.prTeam || '';
    }
  }
  const content = (_activePrContainer && _activePrContainer.isConnected)
    ? _activePrContainer
    : document.getElementById('content');
  if (!content) return;
  if (content && !content.querySelector('[data-pr-page]')) {
    content.innerHTML = `<div data-pr-page="true" class="flex flex-col gap-5">
      <section class="p-4 sm:px-5 sm:py-4 rounded-xl border border-border-subtle bg-surface animate-pulse">
        <div class="h-4 w-32 rounded bg-elevated mb-2"></div>
        <div class="h-6 w-48 rounded bg-elevated"></div>
      </section>
    </div>`;
    await new Promise(r => setTimeout(r, 0));
  }
  const {
    empty, players, rosters, pmsMap, gsMap, metaByMatch, reportMatches, filterRows,
  } = await _getPlayerReportBaseData();

  if (empty) {
    content.innerHTML = `<div class="flex flex-col gap-5"><section class="px-6 py-11 rounded-2xl border border-border-subtle bg-surface text-center"><div class="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-elevated border border-border-subtle text-brand-light mb-3">${iconStats(24)}</div><div class="text-base font-bold text-slate-100">No completed matches yet</div></section></div>`;
    return;
  }

  const filterOptions = getFacetedFilterOptions(filterRows, {
    year: state.prYear,
    competition: state.prCompetition,
    level: state.prLevel,
    ageGroup: state.prLevel === 'Club' ? state.prAgeGroup : '',
    gender: state.prGender,
    team: state.prTeam,
  });

  state.prLevel = resolveAutoLevel(state.prTeam, state.prLevel, filterOptions.level);
  const years = filterOptions.year.sort((a, b) => b.localeCompare(a));
  if (state.prYear && !years.includes(state.prYear)) state.prYear = '';

  const preCompScoped = filterMatchesByScope(reportMatches, metaByMatch, {
    year: state.prYear,
    level: state.prLevel,
    ageGroup: state.prAgeGroup,
    gender: state.prGender,
  });
  const comps = filterOptions.competition.sort((a, b) => a.localeCompare(b));
  if (state.prCompetition && !comps.includes(state.prCompetition)) {
    state.prCompetition = '';
  }

  const scoped = filterMatchesByScope(preCompScoped, metaByMatch, {
    competition: state.prCompetition,
  });

  const teams = filterOptions.team.sort((a, b) => a.localeCompare(b));
  let availableYears = years;
  let availableComps = comps;
  let availableLevels = filterOptions.level;
  let availableAges = sortAgeGroups(filterOptions.ageGroup);
  if (state.prLevel === 'Club' && state.prAgeGroup && !availableAges.includes(state.prAgeGroup)) {
    state.prAgeGroup = '';
  }
  let availableGenders = filterOptions.gender;
  let availableTeams = teams;
  if (state.prTeam && !teams.includes(state.prTeam)) {
    state.prTeam = '';
  }
  if (!state.prTeam && teams.length === 1 && !state.prPlayer && !_prAllTeamsMode) {
    state.prTeam = teams[0];
    _autoPickPlayer = true;
  }

  const rev = (typeof window !== 'undefined' && typeof window.getDbRevision === 'function')
    ? window.getDbRevision()
    : -1;
  const rosterAggKey = `${rev}:${state.prYear}|${state.prCompetition}|${state.prLevel}|${state.prAgeGroup}|${state.prGender}|${state.prTeam}`;
  let rawTeamPlayers;
  if (rev >= 0 && _prRosterAggCache.key === rosterAggKey && _prRosterAggCache.rows) {
    rawTeamPlayers = _prRosterAggCache.rows;
  } else {
    rawTeamPlayers = state.prTeam
      ? aggregatePlayerStats(
        scoped.filter(m => m.home_team === state.prTeam || m.opponent === state.prTeam),
        { gsMap, players, rosters, pmsMap, teamFilter: state.prTeam },
      )
      : _collectScopedPlayerOptions(scoped, { gsMap, players, rosters, pmsMap });
    if (rev >= 0) {
      _prRosterAggCache.key = rosterAggKey;
      _prRosterAggCache.rows = rawTeamPlayers;
    }
  }
  const teamPlayersByName = new Map();
  for (const p of rawTeamPlayers) {
    const key = String(p.name || '').trim().toLowerCase();
    if (key && !teamPlayersByName.has(key)) teamPlayersByName.set(key, p);
  }
  const teamPlayers = [...teamPlayersByName.values()].sort((a, b) => a.name.localeCompare(b.name));

  if (state.prPlayer && !teamPlayers.some(p => p.name.toLowerCase() === state.prPlayer.toLowerCase())) {
    state.prPlayer = '';
  }
  if (!state.prPlayer && _autoPickPlayer && teamPlayers.length) {
    state.prPlayer = [...teamPlayers].sort((a, b) => b.effPg - a.effPg)[0].name;
  }
  _autoPickPlayer = false;

  if (state.prPlayer) {
    const pmsByMatch = pmsRowsByMatch(pmsMap);
    const playerMatches = filterMatchesByPlayer(reportMatches, {
      gsMap,
      players,
      rosters,
      pmsMap,
      teamFilter: state.prTeam,
      playerName: state.prPlayer,
    });
    const playerFilterRows = playerMatches.flatMap(m => {
      const meta = metaByMatch[m.id] || {};
      const base = {
        year: meta.year || '',
        competition: meta.competition || m.competition || '',
        level: meta.level || m.level || '',
        ageGroup: meta.ageGroup || '',
        gender: meta.gender || '',
      };
      const rowTeams = state.prTeam
        ? [state.prTeam]
        : _resolvePlayerTeamsInMatch(m, state.prPlayer, { gsMap, players, rosters, pmsByMatch });
      return rowTeams.map(team => ({ ...base, team }));
    });
    const playerFilterOptions = getFacetedFilterOptions(playerFilterRows, {
      year: state.prYear,
      competition: state.prCompetition,
      level: state.prLevel,
      ageGroup: state.prLevel === 'Club' ? state.prAgeGroup : '',
      gender: state.prGender,
      team: state.prTeam,
    });
    availableYears = playerFilterOptions.year.sort((a, b) => b.localeCompare(a));
    availableComps = playerFilterOptions.competition.sort((a, b) => a.localeCompare(b));
    availableLevels = playerFilterOptions.level;
    availableAges = sortAgeGroups(playerFilterOptions.ageGroup);
    availableGenders = playerFilterOptions.gender;
    if (!state.prTeam) {
      availableTeams = playerFilterOptions.team.sort((a, b) => a.localeCompare(b));
    }
  }

  const hasScopeFilter = Boolean(
    state.prYear || state.prCompetition || state.prLevel || state.prAgeGroup || state.prGender || state.prTeam,
  );
  const hasActiveFilter = Boolean(hasScopeFilter || state.prPlayer);
  const selectedCardFmt = _getSelectedCardFormat();

  const isLevelLocked = Boolean(state.prTeam) && availableLevels.length === 1;
  const genderOptions = isMixGenderAllowed(state.prLevel) && !availableGenders.includes('MIX')
    ? [...availableGenders, 'MIX']
    : availableGenders;
  const filterColumnsClass = state.prLevel === 'Club'
    ? 'mt-4 pt-4 gap-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 border-t border-border-subtle'
    : 'mt-4 pt-4 gap-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 border-t border-border-subtle';
  const selectClass = 'h-9 px-3 text-[13px] rounded-[10px] bg-elevated border border-border-subtle text-slate-100 w-full focus:outline-none focus:border-brand disabled:opacity-50';
  const filterBar = `
    <section class="p-4 sm:px-5 sm:py-4 rounded-xl border border-border-subtle bg-surface">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div class="text-[11px] font-semibold tracking-wider uppercase text-zinc-400">PLAYER REPORT</div>
          <h1 class="text-lg sm:text-xl font-extrabold text-white tracking-tight mt-0.5 mb-0">Player Performance</h1>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          ${state.prPlayer && hasScopeFilter ? `<button type="button" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-brand/15 hover:bg-brand/25 border border-brand/40 text-brand-light transition-colors cursor-pointer" onclick="viewPlayerCareerMatches()">All Matches (Career)</button>` : ''}
          ${hasActiveFilter ? `<button type="button" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-elevated hover:bg-card border border-border-subtle text-slate-200 transition-colors cursor-pointer" onclick="resetPlayerReportFilters()">${iconReset(14)} Reset Filters</button>` : ''}
          ${state.prPlayer ? `
            <div class="inline-flex items-center gap-2 flex-wrap">
              <select class="h-8 px-2.5 text-xs font-bold rounded-lg bg-elevated border border-border-subtle text-slate-200 focus:outline-none focus:border-brand" aria-label="Player Card Format" onchange="changePlayerCardFormat(this.value)">
                <option value="pro-4x5" ${selectedCardFmt === 'pro-4x5' ? 'selected' : ''}>Pro Card (4:5 IG)</option>
                <option value="scouting-16x9" ${selectedCardFmt === 'scouting-16x9' ? 'selected' : ''}>Scouting Sheet (16:9)</option>
                <option value="career-png" ${selectedCardFmt === 'career-png' ? 'selected' : ''}>All Career Sheet (PNG)</option>
              </select>
              <button type="button" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-elevated hover:bg-card border border-border-subtle text-slate-200 transition-colors" onclick="openPlayerCardPreviewModal()">${iconCard(14)} Preview</button>
              <button id="pr-download-btn" type="button" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-brand hover:bg-blue-500 text-white transition-colors" onclick="exportPlayerReportJpg()">${iconDownload(14)} ${selectedCardFmt === 'career-png' ? 'Download PNG' : 'Download JPG'}</button>
            </div>` : ''}
        </div>
      </div>

      <div class="${filterColumnsClass}">
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Year</span>
          <select class="${selectClass}" onchange="changePlayerReportFilter('year', this.value)">
            <option value="">All Years</option>
            ${availableYears.map(y => `<option value="${y}" ${state.prYear === y ? 'selected' : ''}>${y}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Competition</span>
          <select class="${selectClass}" onchange="changePlayerReportFilter('comp', this.value)">
            <option value="">All Competitions</option>
            ${availableComps.map(c => `<option value="${encodeURIComponent(c)}" ${state.prCompetition === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Level</span>
          <select class="${selectClass}" ${isLevelLocked ? 'disabled title="Fixed level for the selected team"' : ''} onchange="changePlayerReportFilter('level', this.value)">
            ${isLevelLocked ? '' : '<option value="">All Levels</option>'}
            ${availableLevels.map(lv => `<option value="${lv}" ${state.prLevel === lv ? 'selected' : ''}>${lv}</option>`).join('')}
          </select>
        </label>
        ${state.prLevel === 'Club' ? `
          <label class="flex flex-col gap-1.5">
            <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Age Group</span>
            <select class="${selectClass}" onchange="changePlayerReportFilter('ageGroup', this.value)">
              <option value="">All U8–U18</option>
              ${availableAges.map(a => `<option value="${a}" ${state.prAgeGroup === a ? 'selected' : ''}>${a}</option>`).join('')}
            </select>
          </label>` : ''}
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Gender</span>
          <select class="${selectClass}" onchange="changePlayerReportFilter('gender', this.value)">
            <option value="">All Genders</option>
            ${genderOptions.map(g => `<option value="${g}" ${state.prGender === g ? 'selected' : ''}>${formatGenderLabel(g)}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-brand-light">Team</span>
          <select class="${selectClass}" onchange="changePlayerReportFilter('team', this.value)">
            <option value="">All Teams</option>
            ${availableTeams.map(t => `<option value="${encodeURIComponent(t)}" ${state.prTeam === t ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-brand-light">Player</span>
          <select class="${selectClass}" onchange="changePlayerReportFilter('player', this.value)" ${!teamPlayers.length ? 'disabled' : ''}>
            <option value="">Select Player</option>
            ${teamPlayers.map(p => `<option value="${encodeURIComponent(p.name)}" ${state.prPlayer.toLowerCase() === p.name.toLowerCase() ? 'selected' : ''}>${p.number != null ? `#${p.number} ` : ''}${escapeHtml(p.name)}</option>`).join('')}
          </select>
        </label>
      </div>
    </section>`;

  if (!state.prPlayer) {
    _latestPlayerReport = null;
    content.innerHTML = `<div data-pr-page="true" class="flex flex-col gap-5">${filterBar}
      <section class="px-6 py-11 rounded-2xl border border-border-subtle bg-surface text-center">
        <div class="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-elevated border border-border-subtle text-brand-light mb-3">${iconUsers(24)}</div>
        <div class="text-base font-bold text-slate-100">Select Team or Player</div>
        <div class="text-[13px] text-slate-400 mt-1">Choose a team to filter its roster, or pick any player directly to view all their games.</div>
      </section></div>`;
    return;
  }

  const scopeKey = `${rev}:${state.prYear}|${state.prCompetition}|${state.prLevel}|${state.prAgeGroup}|${state.prGender}|${state.prTeam}`;
  const playerCacheKey = `${scopeKey}|${String(state.prPlayer || '').trim().toLowerCase()}`;
  if (rev >= 0 && _prReportCache.has(playerCacheKey)) {
    const cachedReport = _prReportCache.get(playerCacheKey);
    _latestPlayerReport = cachedReport;
    const tabs = [
      ['detail', `${iconStats(14)} Performance Detail`],
      ['team', `${iconUsers(14)} Team Contribution`],
      ['rating', `${iconTrophy(14)} Player Rating`],
      ['recap', `${iconTarget(14)} Recap & Insights`],
    ];
    const activeTab = tabs.some(([id]) => id === state.prTab) ? state.prTab : 'detail';
    const body = _renderPlayerReportTabBody(cachedReport, activeTab);
    const ovrVal = cachedReport.stats?.ratings?.ovr;
    content.innerHTML = `<div data-pr-page="true" class="flex flex-col gap-5">${filterBar}
    <div id="pr-export-root">
      <div class="mb-4 p-4 sm:px-5 sm:py-4 border border-border-subtle rounded-2xl bg-surface flex justify-between items-center flex-wrap gap-3.5">
        <div style="display:flex;align-items:center;gap:12px;min-width:0">
          <div class="inline-flex items-center justify-center min-w-[44px] h-11 px-2.5 rounded-xl bg-brand/16 border border-blue-500/40 text-blue-400 font-mono text-base font-extrabold shrink-0">${cachedReport.player.number != null ? `#${cachedReport.player.number}` : 'PL'}</div>
          <div style="min-width:0">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <span style="font-size:19px;font-weight:900;color:#f8fafc;line-height:1.2">${escapeHtml(cachedReport.player.name)}</span>
              ${ovrVal != null ? `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 font-mono text-[11px] font-extrabold">OVR ${ovrVal}</span>` : ''}
            </div>
            <div style="font-size:12px;color:#94a3b8;margin-top:3px">
              <strong style="color:#cbd5e1">${escapeHtml(cachedReport.player.team)}</strong>${state.prCompetition ? ` · ${escapeHtml(state.prCompetition)}` : ''}${state.prYear ? ` · ${escapeHtml(state.prYear)}` : ''} · ${cachedReport.player.gp} GP
            </div>
          </div>
        </div>
        <div class="inline-flex items-center gap-1.5 p-1 rounded-xl bg-[#131c31] border border-border-subtle max-w-full overflow-x-auto" role="tablist" data-export-ignore="true">
          ${tabs.map(([id, label]) => `
            <button type="button" data-pr-tab="${id}" class="inline-flex items-center gap-1.5 px-[13px] py-[7px] rounded-[9px] text-[12.5px] font-bold whitespace-nowrap cursor-pointer border transition-all ${activeTab === id ? 'text-blue-300 bg-brand/20 border-blue-500/45' : 'text-slate-400 bg-transparent border-transparent hover:text-slate-50 hover:bg-slate-800/65'}" onclick="changePlayerReportTab('${id}')">${label}</button>
          `).join('')}
        </div>
      </div>
      <div id="pr-tab-body">${body}</div>
    </div></div>`;
    return;
  }

  const report = buildPlayerReportData({
    scopedMatches: scoped,
    teamName: state.prTeam,
    playerName: state.prPlayer,
    gsMap,
    players,
    rosters,
    pmsMap,
  });

  if (!report) {
    _latestPlayerReport = null;
    content.innerHTML = `<div class="flex flex-col gap-5">${filterBar}<section class="px-6 py-11 rounded-2xl border border-border-subtle bg-surface text-center"><div class="text-base font-bold text-slate-100">No player data found for the selected filters</div></section></div>`;
    return;
  }

  const scopedMatchIds = new Set(scoped.map(m => String(m.id || '')).filter(Boolean));
  const scopedGsIds = new Set(
    scoped.map(m => {
      const gs = gsMap[m.id];
      const raw = m?.gs_match_id ?? m?.external_id ?? gs?.gsMatchId ?? gs?.matchId ?? '';
      if (raw !== '' && raw != null) return String(raw).trim();
      const hit = String(m?.id || '').match(/(\d{5,})$/);
      return hit ? hit[1] : '';
    }).filter(Boolean),
  );
  const { eventShots: fetchedShots, totalCount } = await _loadMatchShotsForScope(scopedGsIds, scopedMatchIds);

  const scopedShotsKey = `${scopeKey}:${totalCount}`;
  let eventShots;
  if (_prScopedShotsCache.key === scopedShotsKey && _prScopedShotsCache.rows) {
    eventShots = _prScopedShotsCache.rows;
  } else {
    eventShots = fetchedShots;
    _prScopedShotsCache.key = scopedShotsKey;
    _prScopedShotsCache.rows = eventShots;
  }
  const normName = str => String(str || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const targetTeam = normName(state.prTeam);
  const targetPlayer = normName(report.player.name);
  const targetNo = report.player.number != null ? String(report.player.number).trim() : '';

  report.eventShots = eventShots;
  report.playerShots = eventShots.filter(s => {
    const st = normName(s.team_name);
    if (st && targetTeam && st !== targetTeam && !st.includes(targetTeam) && !targetTeam.includes(st)) return false;
    if (targetTeam && targetNo && s.player_number != null && String(s.player_number).trim() === targetNo) return true;
    return normName(s.player_name) === targetPlayer;
  });
  if (report.stats?.hybrid) {
    report.stats.hybrid.atRimFreq = computeAtRimFreq(report.playerShots, report.stats.pa2, report.stats.fga);
    report.stats.archetype = derivePlayerArchetype(report.stats);
  }
  _latestPlayerReport = report;
  if (rev >= 0) {
    if (_prReportCache.size >= 20) _prReportCache.delete(_prReportCache.keys().next().value);
    _prReportCache.set(playerCacheKey, report);
  }

  const tabs = [
    ['detail', `${iconStats(14)} Performance Detail`],
    ['team', `${iconUsers(14)} Team Contribution`],
    ['rating', `${iconTrophy(14)} Player Rating`],
    ['recap', `${iconTarget(14)} Recap & Insights`],
  ];
  const activeTab = tabs.some(([id]) => id === state.prTab) ? state.prTab : 'detail';

  const body = _renderPlayerReportTabBody(report, activeTab);

  const ovrVal = report.stats?.ratings?.ovr;

  content.innerHTML = `<div data-pr-page="true" class="flex flex-col gap-5">${filterBar}
    <div id="pr-export-root">
      <div class="mb-4 p-4 sm:px-5 sm:py-4 border border-border-subtle rounded-2xl bg-surface flex justify-between items-center flex-wrap gap-3.5">
        <div style="display:flex;align-items:center;gap:12px;min-width:0">
          <div class="inline-flex items-center justify-center min-w-[44px] h-11 px-2.5 rounded-xl bg-brand/16 border border-blue-500/40 text-blue-400 font-mono text-base font-extrabold shrink-0">${report.player.number != null ? `#${report.player.number}` : 'PL'}</div>
          <div style="min-width:0">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <span style="font-size:19px;font-weight:900;color:#f8fafc;line-height:1.2">${escapeHtml(report.player.name)}</span>
              ${ovrVal != null ? `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 font-mono text-[11px] font-extrabold">OVR ${ovrVal}</span>` : ''}
            </div>
            <div style="font-size:12px;color:#94a3b8;margin-top:3px">
              <strong style="color:#cbd5e1">${escapeHtml(report.player.team)}</strong>${state.prCompetition ? ` · ${escapeHtml(state.prCompetition)}` : ''}${state.prYear ? ` · ${escapeHtml(state.prYear)}` : ''} · ${report.player.gp} GP
            </div>
          </div>
        </div>
        <div class="inline-flex items-center gap-1.5 p-1 rounded-xl bg-[#131c31] border border-border-subtle max-w-full overflow-x-auto" role="tablist" data-export-ignore="true">
          ${tabs.map(([id, label]) => `
            <button type="button" data-pr-tab="${id}" class="inline-flex items-center gap-1.5 px-[13px] py-[7px] rounded-[9px] text-[12.5px] font-bold whitespace-nowrap cursor-pointer border transition-all ${activeTab === id ? 'text-blue-300 bg-brand/20 border-blue-500/45' : 'text-slate-400 bg-transparent border-transparent hover:text-slate-50 hover:bg-slate-800/65'}" onclick="changePlayerReportTab('${id}')">${label}</button>
          `).join('')}
        </div>
      </div>
      <div id="pr-tab-body">${body}</div>
    </div></div>`;
}

if (typeof window !== 'undefined') {
  Object.assign(window, {
    resetPlayerReportFilters,
    viewPlayerCareerMatches,
    changePlayerReportFilter,
    changePlayerReportTab,
    changePlayerCardFormat,
    changePlayerCardCourtMode,
    openPlayerCardPreviewModal,
    closePlayerCardPreviewModal,
    exportPlayerReportJpg,
    renderPlayerReportPage,
  });
}
