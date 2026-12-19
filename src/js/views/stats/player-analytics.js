import {
  loadMatchMetaMap,
  filterMatchesByScope,
  aggregatePlayerStats,
  dedupeMatchesBySourceId,
  computePlayerDerived,
  createEmptyBox,
  mergeBoxInto,
  fmtMinutesAvg,
  fmtMinutesTotal,
  fmtPctStr,
} from '../../core/match-utils.js';
import { isMixGenderAllowed, normalizeGenderForLevel } from '../../config/constants.js';
import { getFacetedFilterOptions } from '../../core/filter-options.js';
import { setActiveTeam, syncActiveTeam } from '../../core/active-team.js';
import { UI_FIELD_CLS, uiButton } from '../../core/ui.js';
import { openPlayerReport, closeModal } from '../../core/ui.js';
import { iconDownload, iconReset, iconUsers, iconX } from '../../core/icons.js';

// ============================================================
// PLAYER ANALYTICS (Multi-Team Advanced Efficiency & Splits)
// ============================================================

const PA_FILTER_STORAGE_KEY = 'ys_pa_filters_v1';

let _paViewMode = 'all';       // 'all' | 'shooting' | 'allaround'
let _paStatMode = 'average';   // 'average' | 'total'
let _paSortKey = 'number';     // 'number' | 'name' | 'gp' | 'min' | 'ppg' | 'fgPct' | 'p2Pct' | 'p3Pct' | 'ftPct' | 'trb' | 'rpg' | 'apg' | 'spg' | 'bpg' | 'tov' | 'astTov' | 'efgPct' | 'tsPct' | 'ppp' | 'eff'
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

function showPlayerAnalyticsFibaModal(idx) {
  const ctx = window._paCtx;
  if (!ctx || !ctx.rows[idx]) return;
  const { p, s } = ctx.rows[idx];
  const gp = s.gp || 0;

  const pct = (m, a) => (a > 0 ? `${((m / a) * 100).toFixed(1)}%` : '—');
  const avg = v => (gp > 0 ? (v / gp).toFixed(1) : '0.0');
  const eff = (s.pts + s.trb + s.ast + s.stl + s.blk) - (s.fga - s.fgm) - (s.fta - s.ftm) - s.tov;
  const efg = s.fga > 0 ? `${(((s.fgm + 0.5 * s.pm3) / s.fga) * 100).toFixed(1)}%` : '—';
  const ts = (s.fga + 0.44 * s.fta) > 0 ? `${((s.pts / (2 * (s.fga + 0.44 * s.fta))) * 100).toFixed(1)}%` : '—';
  const poss = s.fga + 0.44 * s.fta + s.tov;
  const ppp = poss > 0 ? (s.pts / poss).toFixed(2) : '—';
  const minTotal = fmtMinutesTotal(s.minsSum, s.minsGp > 0);
  const minAvg = fmtMinutesAvg(s.minsSum, s.minsGp);

  const bodyHtml = `
    <div class="text-xs text-slate-400 mb-3">
      ${ctx.team ? `<strong class="text-slate-200">${safeHtml(ctx.team)}</strong> · ` : ''}${gp} ${gp === 1 ? 'game' : 'games'}${ctx.scopeLabel ? ` · ${safeHtml(ctx.scopeLabel)}` : ''}
    </div>

    <div class="grid grid-cols-3 sm:grid-cols-6 gap-px bg-subtle rounded-[10px] overflow-hidden mb-3.5 border border-subtle">
      ${[
      ['MIN', minAvg],
      ['PTS', avg(s.pts)],
      ['REB', avg(s.trb)],
      ['AST', avg(s.ast)],
      ['STL', avg(s.stl)],
      ['EFF', gp > 0 ? (eff / gp).toFixed(1) : '—'],
    ].map(([k, v]) => `
        <div class="bg-elevated px-1.5 py-2.5 text-center">
          <div class="text-base font-extrabold text-brand-light font-mono tabular-nums">${v}</div>
          <div class="text-[10px] text-slate-400 uppercase tracking-wider mt-0.5">${k}</div>
        </div>`).join('')}
    </div>

    <div class="overflow-x-auto rounded-[10px] border border-border-subtle bg-surface mb-3">
      <table class="bs-tbl">
        <thead>
          <tr>
            <th>Split</th>
            <th>MIN</th>
            <th>PTS</th>
            <th>FGM/A</th><th>FG%</th>
            <th>2PM/A</th><th>2P%</th>
            <th>3PM/A</th><th>3P%</th>
            <th>FTM/A</th><th>FT%</th>
            <th>OREB</th><th>DREB</th><th>REB</th>
            <th>AST</th><th>TOV</th><th>STL</th><th>BLK</th><th>PF</th>
            <th>EFF</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="font-bold whitespace-nowrap">Total (${gp} GP)</td>
            <td class="td-num tabular-nums">${minTotal}</td>
            <td class="td-num tabular-nums font-bold text-white">${s.pts}</td>
            <td class="td-num tabular-nums">${s.fgm}/${s.fga}</td><td class="td-num tabular-nums">${pct(s.fgm, s.fga)}</td>
            <td class="td-num tabular-nums">${s.pm2}/${s.pa2}</td><td class="td-num tabular-nums">${pct(s.pm2, s.pa2)}</td>
            <td class="td-num tabular-nums">${s.pm3}/${s.pa3}</td><td class="td-num tabular-nums">${pct(s.pm3, s.pa3)}</td>
            <td class="td-num tabular-nums">${s.ftm}/${s.fta}</td><td class="td-num tabular-nums">${pct(s.ftm, s.fta)}</td>
            <td class="td-num tabular-nums">${s.orb}</td><td class="td-num tabular-nums">${s.drb}</td><td class="td-num tabular-nums font-semibold">${s.trb}</td>
            <td class="td-num tabular-nums">${s.ast}</td>
            <td class="td-num tabular-nums text-rose-400">${s.tov}</td>
            <td class="td-num tabular-nums">${s.stl}</td><td class="td-num tabular-nums">${s.blk}</td>
            <td class="td-num tabular-nums text-amber-court">${s.pf}</td>
            <td class="td-num tabular-nums font-bold ${eff >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${eff}</td>
          </tr>
          <tr>
            <td class="font-semibold whitespace-nowrap text-slate-400">Per Game</td>
            <td class="td-num tabular-nums">${minAvg}</td>
            <td class="td-num tabular-nums font-bold">${avg(s.pts)}</td>
            <td class="td-num tabular-nums">${avg(s.fgm)}/${avg(s.fga)}</td><td class="td-num tabular-nums">${pct(s.fgm, s.fga)}</td>
            <td class="td-num tabular-nums">${avg(s.pm2)}/${avg(s.pa2)}</td><td class="td-num tabular-nums">${pct(s.pm2, s.pa2)}</td>
            <td class="td-num tabular-nums">${avg(s.pm3)}/${avg(s.pa3)}</td><td class="td-num tabular-nums">${pct(s.pm3, s.pa3)}</td>
            <td class="td-num tabular-nums">${avg(s.ftm)}/${avg(s.fta)}</td><td class="td-num tabular-nums">${pct(s.ftm, s.fta)}</td>
            <td class="td-num tabular-nums">${avg(s.orb)}</td><td class="td-num tabular-nums">${avg(s.drb)}</td><td class="td-num tabular-nums">${avg(s.trb)}</td>
            <td class="td-num tabular-nums">${avg(s.ast)}</td>
            <td class="td-num tabular-nums">${avg(s.tov)}</td>
            <td class="td-num tabular-nums">${avg(s.stl)}</td><td class="td-num tabular-nums">${avg(s.blk)}</td>
            <td class="td-num tabular-nums">${avg(s.pf)}</td>
            <td class="td-num tabular-nums font-bold">${gp > 0 ? (eff / gp).toFixed(1) : '—'}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="flex gap-4 flex-wrap text-xs text-slate-400 tabular-nums">
      <span><strong class="text-slate-200">eFG%:</strong> ${efg}</span>
      <span><strong class="text-slate-200">TS%:</strong> ${ts}</span>
      <span><strong class="text-slate-200">PPP:</strong> ${ppp}</span>
    </div>`;

  const root = document.getElementById('modal-root');
  root.innerHTML = `
  <div class="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/75 p-4 backdrop-blur-xs" onclick="if(event.target===this)closeModal()">
    <div class="relative w-[95vw] max-w-[960px] max-h-[88vh] overflow-y-auto rounded-[14px] border border-slate-700 bg-surface p-6 text-slate-100 shadow-2xl" role="dialog" aria-modal="true">
      <div class="mb-5 flex items-center justify-between gap-3">
        <div>
          <div class="text-base font-bold text-slate-100">${p.number != null && p.number !== '' ? `#${safeHtml(p.number)} ` : ''}${safeHtml(p.name)} — FIBA Box Score</div>
        </div>
        <button type="button" class="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-slate-400 transition-colors hover:bg-elevated hover:text-slate-100" onclick="closeModal()" aria-label="Close modal">${iconX(16)}</button>
      </div>
      <div>${bodyHtml}</div>
      <div class="mt-5 flex justify-between gap-2 border-t border-border-subtle pt-4">
        ${uiButton({ label: 'Full Player Report', variant: 'primary', onclick: `openPlayerReportFromAnalytics(${idx})` })}
        ${uiButton({ label: 'Close', variant: 'secondary', onclick: 'closeModal()' })}
      </div>
    </div>
  </div>`;
}

let _paBaseCache = { rev: -1, data: null };

async function _getPlayerAnalyticsBaseData() {
  const rev = (typeof window !== 'undefined' && typeof window.getDbRevision === 'function')
    ? window.getDbRevision()
    : -1;
  if (rev >= 0 && _paBaseCache.rev === rev && _paBaseCache.data) {
    return _paBaseCache.data;
  }

  const [players, matches, rosters, pmsList] = await Promise.all([
    txGetAll('players'),
    txGetAll('matches'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
  ]);
  const rawDone = matches.filter(m => m.status === 'completed' || m.status === 'archived');
  if (!rawDone.length) {
    const empty = { empty: true, players, rosters, pmsMap: {}, gsMap: {}, metaByMatch: {}, done: [], filterRows: [] };
    if (rev >= 0) _paBaseCache = { rev, data: empty };
    return empty;
  }

  const { gsMap, metaByMatch } = await loadMatchMetaMap(rawDone, getSetting);
  const done = dedupeMatchesBySourceId(rawDone, gsMap, metaByMatch);
  const filterRows = done.flatMap(m => {
    const meta = metaByMatch[m.id] || {};
    const base = { year: meta.year || '', competition: meta.competition || m.competition || '', level: meta.level || m.level || '', gender: meta.gender || '' };
    return [...new Set([m.home_team, m.opponent].filter(Boolean))].map(team => ({ ...base, team }));
  });
  const pmsMap = Object.fromEntries(pmsList.map(s => [`${s.match_id}_${s.player_id}`, s]));

  const data = { empty: false, players, rosters, pmsMap, gsMap, metaByMatch, done, filterRows };
  if (rev >= 0) _paBaseCache = { rev, data };
  return data;
}

async function renderPlayerAnalytics() {
  _restorePlayerAnalyticsFiltersIfNeeded();
  syncActiveTeam('paTeam');

  const content = document.getElementById('content');
  const {
    empty, players, rosters, pmsMap, gsMap, metaByMatch, done, filterRows,
  } = await _getPlayerAnalyticsBaseData();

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

  const filterOptions = getFacetedFilterOptions(filterRows, { year: state.paYear, competition: state.paCompetition, level: state.paLevel, gender: state.paGender, team: state.paTeam });

  // Build available years & cascading competitions
  const years = filterOptions.year.sort((a, b) => b.localeCompare(a));
  if (state.paYear && !years.includes(state.paYear)) state.paYear = '';

  const comps = filterOptions.competition.sort((a, b) => a.localeCompare(b));
  if (state.paCompetition && !compSet.has(state.paCompetition)) state.paCompetition = '';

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
              ${BSM_CLUB_AGES.map(a => `<option value="${a}" ${state.paAgeGroup === a ? 'selected' : ''}>${a}</option>`).join('')}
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

  const aggList = aggregatePlayerStats(filteredMatches, {
    gsMap,
    players,
    rosters,
    pmsMap,
    teamFilter: state.paTeam,
  });

  const rows = aggList.map(s => {
    const profile = players.find(pl => s.id != null && String(pl.id) === String(s.id))
      || players.find(pl => s.name && String(pl.name || '').trim().toLowerCase() === String(s.name).trim().toLowerCase())
      || {};
    return {
      p: {
        id: profile.id || s.id || null,
        name: s.name || profile.name || 'Unknown',
        number: s.number ?? profile.number ?? null,
        position: profile.position || profile.pos || '',
      },
      s,
    };
  });

  const getSortVal = ({ p, s }) => {
    const gp = s.gp || 0;
    const isTotal = _paStatMode === 'total';
    const div = isTotal ? 1 : Math.max(1, gp);
    switch (_paSortKey) {
      case 'number': return (p.number == null || p.number === '') ? 999 : Number(p.number);
      case 'name': return String(p.name || '').toLowerCase();
      case 'gp': return gp;
      case 'min': return s.minsGp > 0 ? (isTotal ? s.minsSum : (s.minsSum / s.minsGp)) : -1;
      case 'ppg': return gp > 0 ? (s.pts / div) : -1;
      case 'fgPct': return s.fga > 0 ? (s.fgm / s.fga) : -1;
      case 'p2Pct': return s.pa2 > 0 ? (s.pm2 / s.pa2) : -1;
      case 'p3Pct': return s.pa3 > 0 ? (s.pm3 / s.pa3) : -1;
      case 'ftPct': return s.fta > 0 ? (s.ftm / s.fta) : -1;
      case 'trb': return gp > 0 ? (s.trb / div) : -1;
      case 'rpg': return gp > 0 ? (s.trb / div) : -1;
      case 'apg': return gp > 0 ? (s.ast / div) : -1;
      case 'spg': return gp > 0 ? (s.stl / div) : -1;
      case 'bpg': return gp > 0 ? (s.blk / div) : -1;
      case 'tov': return gp > 0 ? (s.tov / div) : -1;
      case 'astTov': return s.tov > 0 ? (s.ast / s.tov) : -1;
      case 'efgPct': return s.efgPctVal != null ? s.efgPctVal : -1;
      case 'tsPct': return s.tsPctVal != null ? s.tsPctVal : -1;
      case 'ppp': return s.pppVal != null ? s.pppVal : -1;
      case 'eff': return gp > 0 ? (s.eff / div) : -999;
      default: return (p.number == null || p.number === '') ? 999 : Number(p.number);
    }
  };

  rows.sort((a, b) => {
    const va = getSortVal(a);
    const vb = getSortVal(b);
    if (typeof va === 'string' && typeof vb === 'string') {
      return _paSortDir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
    }
    const diff = (Number(va) || 0) - (Number(vb) || 0);
    if (diff !== 0) return _paSortDir === 'asc' ? diff : -diff;
    const na = (a.p.number == null || a.p.number === '') ? Infinity : Number(a.p.number);
    const nb = (b.p.number == null || b.p.number === '') ? Infinity : Number(b.p.number);
    return na - nb || String(a.p.name).localeCompare(String(b.p.name));
  });

  // Compute Analytical Leaders Strip
  const activeRows = rows.filter(r => (r.s.gp || 0) > 0);
  const topScorer = [...activeRows].sort((a, b) => (b.s.pts / b.s.gp) - (a.s.pts / a.s.gp))[0] || null;
  const topEff = [...activeRows].sort((a, b) => (b.s.eff / b.s.gp) - (a.s.eff / a.s.gp))[0] || null;
  const qualifiedShooters = activeRows.filter(r => r.s.fga >= 3 && r.s.tsPctVal != null);
  const topTs = [...(qualifiedShooters.length ? qualifiedShooters : activeRows.filter(r => r.s.tsPctVal != null))]
    .sort((a, b) => (b.s.tsPctVal ?? -1) - (a.s.tsPctVal ?? -1))[0] || null;
  const topReb = [...activeRows].sort((a, b) => (b.s.trb / b.s.gp) - (a.s.trb / a.s.gp))[0] || null;
  const topAst = [...activeRows].sort((a, b) => (b.s.ast / b.s.gp) - (a.s.ast / a.s.gp))[0] || null;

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

  // Aggregate team totals across all displayed players
  const tot = createEmptyBox();
  for (const { s } of rows) {
    mergeBoxInto(tot, s);
  }
  if (tot.minsGp > 0) {
    tot.minsGp = filteredMatches.length;
  }
  computePlayerDerived(tot);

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
