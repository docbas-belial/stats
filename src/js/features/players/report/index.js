import { state } from '../../../shared/config/state.js';
import { BSM_CLUB_AGES, normalizeGenderForLevel } from '../../../shared/config/constants.js';
import { escapeHtml } from '../../../shared/ui/ui.js';
import { filterMatchesByScope, filterMatchesByPlayer, aggregatePlayerStats } from '../../../shared/utils/match-utils.js';
import { buildPlayerReportData, computeAtRimFreq, derivePlayerArchetype } from '../player-report-cards.js';
import { getFacetedFilterOptions, resolveAutoLevel, sortAgeGroups } from '../../../shared/ui/filter-options.js';
import { setActiveTeam, syncActiveTeam } from '../../../shared/ui/active-team.js';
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
let _latestPlayerReport = null;

function changePlayerCardFormat(fmt) {
  state.prCardFormat = fmt === 'scouting-16x9' ? 'scouting-16x9' : 'pro-4x5';
  try {
    localStorage.setItem(_PR_CARD_FORMAT_KEY, state.prCardFormat);
  } catch (_) { }
  const modal = document.getElementById('ys-pr-card-preview-modal');
  if (modal) openPlayerCardPreviewModal();
}

function changePlayerCardCourtMode(mode) {
  _playerCardCourtMode = mode === 'heatmap' ? 'heatmap' : 'dots';
  const modal = document.getElementById('ys-pr-card-preview-modal');
  if (modal) openPlayerCardPreviewModal();
}

function openPlayerCardPreviewModal() {
  showPlayerCardPreviewModal(_latestPlayerReport, _playerCardCourtMode);
}

async function exportPlayerReportJpg(formatOverride) {
  return runExportPlayerReportJpg(_latestPlayerReport, formatOverride, _playerCardCourtMode);
}

async function resetPlayerReportFilters() {
  state.prYear = '';
  state.prCompetition = '';
  state.prLevel = '';
  state.prAgeGroup = '';
  state.prGender = '';
  state.prTeam = '';
  setActiveTeam('');
  state.prPlayer = '';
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
    state.prTeam = setActiveTeam(nextTeam);
    if (nextTeam) {
      state.prPlayer = '';
      _autoPickPlayer = true;
    } else {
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
      const container = document.querySelector('#content > div');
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

function _collectScopedPlayerOptions(scoped, { gsMap, players, pmsMap }) {
  const playerById = new Map((players || []).map(p => [p.id, p]));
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
  for (const m of scoped) {
    const pmsRows = pmsMap[m.id] || [];
    if (pmsRows.length) {
      for (const r of pmsRows) {
        const p = playerById.get(r.player_id);
        addOption(r.player_name || p?.name, r.player_number ?? p?.number ?? null);
      }
    } else {
      const gs = gsMap[m.id];
      for (const gp of gs?.players || []) {
        addOption(gp.name, gp.number ?? gp.jersey_number ?? null);
      }
    }
  }
  return [...byName.values()];
}

export async function renderPlayerReportPage() {
  syncActiveTeam('prTeam');
  const content = document.getElementById('content');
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
    state.prPlayer = '';
    setActiveTeam('');
  }
  if (!state.prTeam && teams.length === 1) {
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
      : _collectScopedPlayerOptions(scoped, { gsMap, players, pmsMap });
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
        : [...new Set([m.home_team, m.opponent].filter(Boolean))];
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

  const hasActiveFilter = Boolean(
    state.prYear || state.prCompetition || state.prLevel || state.prAgeGroup || state.prGender || state.prTeam || state.prPlayer,
  );
  const selectedCardFmt = _getSelectedCardFormat();

  const filterColumnsClass = state.prLevel === 'Club'
    ? 'mt-4 pt-4 gap-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 border-t border-border-subtle'
    : 'mt-4 pt-4 gap-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 border-t border-border-subtle';
  const selectClass = 'h-9 px-3 text-[13px] rounded-[10px] bg-elevated border border-border-subtle text-slate-100 w-full focus:outline-none focus:border-brand disabled:opacity-50';
  const filterBar = `
    <section class="p-4 sm:px-5 sm:py-4 rounded-xl border border-border-subtle bg-surface">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <span class="px-2 py-0.5 rounded-md bg-blue-600/20 border border-blue-500/40 text-brand-light text-[10px] font-extrabold tracking-wider uppercase">YOUR STATS</span>
            <span class="text-xs font-extrabold tracking-wider uppercase text-slate-300">PLAYER REPORT</span>
          </div>
          <h1 class="text-lg sm:text-xl font-extrabold text-white tracking-tight mt-1 mb-0">Player Performance</h1>
          <div class="text-xs text-slate-400 mt-0.5">Filter by season, competition, team &amp; player</div>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          ${hasActiveFilter ? `<button type="button" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-elevated hover:bg-card border border-border-subtle text-slate-200 transition-colors" onclick="resetPlayerReportFilters()">${iconReset(14)} Reset Filters</button>` : ''}
          ${state.prPlayer ? `
            <div class="inline-flex items-center gap-2 flex-wrap">
              <select class="h-8 px-2.5 text-xs font-bold rounded-lg bg-elevated border border-border-subtle text-slate-200 focus:outline-none focus:border-brand" aria-label="Player Card Format" onchange="changePlayerCardFormat(this.value)">
                <option value="pro-4x5" ${selectedCardFmt === 'pro-4x5' ? 'selected' : ''}>Pro Card (4:5 IG)</option>
                <option value="scouting-16x9" ${selectedCardFmt === 'scouting-16x9' ? 'selected' : ''}>Scouting Sheet (16:9)</option>
              </select>
              <button type="button" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-elevated hover:bg-card border border-border-subtle text-slate-200 transition-colors" onclick="openPlayerCardPreviewModal()">${iconCard(14)} Preview</button>
              <button type="button" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-brand hover:bg-blue-500 text-white transition-colors" onclick="exportPlayerReportJpg()">${iconDownload(14)} Download JPG</button>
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
          <select class="${selectClass}" onchange="changePlayerReportFilter('level', this.value)">
            <option value="">All Levels</option>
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
            ${availableGenders.map(g => `<option value="${g}" ${state.prGender === g ? 'selected' : ''}>${g === 'Putra' ? 'Men' : g === 'Putri' ? 'Women' : g}</option>`).join('')}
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
            <option value="">— Select Player —</option>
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

Object.assign(window, {
  resetPlayerReportFilters,
  changePlayerReportFilter,
  changePlayerReportTab,
  changePlayerCardFormat,
  changePlayerCardCourtMode,
  openPlayerCardPreviewModal,
  closePlayerCardPreviewModal,
  exportPlayerReportJpg,
  renderPlayerReportPage,
});
