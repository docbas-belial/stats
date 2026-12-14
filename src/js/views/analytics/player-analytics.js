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
import { openPlayerReport, closeModal } from '../../core/ui.js';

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

function ensurePlayerAnalyticsStyles() {
  if (document.getElementById('ys-pa-css')) return;
  const style = document.createElement('style');
  style.id = 'ys-pa-css';
  style.textContent = `
    .ys-pa-page { display: flex; flex-direction: column; gap: 16px; }
    .ys-pa-hero { padding: 22px 24px; }
    .ys-pa-hero-filters { margin-top: 16px; padding-top: 16px; gap: 12px; }
    .ys-pa-hero-filters select { height: 36px; padding: 0 12px; font-size: 13px; border-radius: 10px; }
    .ys-pa-section { padding: 20px 22px; }
    .ys-pa-sec-head { margin-bottom: 14px; }
    .ys-pa-kpi-grid { gap: 14px; }
    .ys-pa-tile { padding: 15px 18px; }
    .ys-pa-tile-val { margin-top: 6px; line-height: 1.15; }
    .ys-pa-tile-sub { margin-top: 6px; }
    .ys-pa-empty { padding: 44px 24px; }
    .ys-pa-quick { padding: 8px 14px; }
    .ys-pa-pill { padding: 6px 12px; }
    .ys-pa-table th {
      padding: 9px 8px !important; font-size: 10.5px !important; white-space: nowrap;
      cursor: pointer; user-select: none; transition: color 0.15s ease, background 0.15s ease;
    }
    .ys-pa-table th:hover { color: #ffffff; background: rgba(30, 41, 59, 0.9); }
    .ys-pa-table td { padding: 9px 8px !important; font-size: 12.5px !important; white-space: nowrap; }
    .ys-pa-table th.text-left,
    .ys-pa-table td.text-left { text-align: left !important; }
    .ys-pa-table th.text-center,
    .ys-pa-table td.text-center { text-align: center !important; }
    .ys-pa-sticky-col {
      position: sticky; left: 0; z-index: 2;
      background: #131c31;
      border-right: 1px solid #1e293b;
    }
    .ys-pa-table thead .ys-pa-sticky-col {
      background: #0f172a; z-index: 3;
    }
    .ys-pa-table tbody tr:hover .ys-pa-sticky-col {
      background: #172544;
    }
    .ys-pa-table tfoot .ys-pa-sticky-col {
      background: #0f172a;
    }
    .ys-pa-avatar {
      width: 30px; height: 30px; border-radius: 8px; flex-shrink: 0;
      display: inline-flex; align-items: center; justify-content: center;
      font-size: 11px; font-weight: 800; letter-spacing: 0.03em;
      background: rgba(37, 99, 235, 0.18); border: 1px solid rgba(59, 130, 246, 0.35);
      color: #93c5fd;
    }
    @media (max-width: 640px) {
      .ys-pa-hero, .ys-pa-section { padding: 16px; }
      .ys-pa-hero-filters { gap: 10px; }
    }
  `;
  document.head.append(style);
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
    <div style="font-size:12px;color:var(--text-muted);margin-bottom:12px">
      ${ctx.team ? `<strong>${safeHtml(ctx.team)}</strong> · ` : ''}${gp} ${gp === 1 ? 'game' : 'games'}${ctx.scopeLabel ? ` · ${safeHtml(ctx.scopeLabel)}` : ''}
    </div>

    <div style="display:grid;grid-template-columns:repeat(6,1fr);gap:1px;background:var(--border);border-radius:10px;overflow:hidden;margin-bottom:14px">
      ${[
      ['MIN', minAvg],
      ['PTS', avg(s.pts)],
      ['REB', avg(s.trb)],
      ['AST', avg(s.ast)],
      ['STL', avg(s.stl)],
      ['EFF', gp > 0 ? (eff / gp).toFixed(1) : '—'],
    ].map(([k, v]) => `
        <div style="background:var(--bg-elevated);padding:10px 6px;text-align:center">
          <div style="font-size:16px;font-weight:800;color:var(--accent-primary);font-variant-numeric:tabular-nums">${v}</div>
          <div style="font-size:10px;color:var(--text-muted);text-transform:uppercase;letter-spacing:.05em;margin-top:2px">${k}</div>
        </div>`).join('')}
    </div>

    <div class="tbl-wrap" style="margin-bottom:12px">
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
            <td style="font-weight:700;white-space:nowrap">Total (${gp} GP)</td>
            <td class="td-num" style="font-variant-numeric:tabular-nums">${minTotal}</td>
            <td class="td-num" style="font-weight:700;color:var(--text-primary)">${s.pts}</td>
            <td class="td-num">${s.fgm}/${s.fga}</td><td class="td-num">${pct(s.fgm, s.fga)}</td>
            <td class="td-num">${s.pm2}/${s.pa2}</td><td class="td-num">${pct(s.pm2, s.pa2)}</td>
            <td class="td-num">${s.pm3}/${s.pa3}</td><td class="td-num">${pct(s.pm3, s.pa3)}</td>
            <td class="td-num">${s.ftm}/${s.fta}</td><td class="td-num">${pct(s.ftm, s.fta)}</td>
            <td class="td-num">${s.orb}</td><td class="td-num">${s.drb}</td><td class="td-num" style="font-weight:600">${s.trb}</td>
            <td class="td-num">${s.ast}</td>
            <td class="td-num" style="color:var(--accent-danger)">${s.tov}</td>
            <td class="td-num">${s.stl}</td><td class="td-num">${s.blk}</td>
            <td class="td-num" style="color:var(--accent-warning)">${s.pf}</td>
            <td class="td-num" style="font-weight:700;color:${eff >= 0 ? 'var(--accent-success)' : 'var(--accent-danger)'}">${eff}</td>
          </tr>
          <tr>
            <td style="font-weight:600;white-space:nowrap;color:var(--text-muted)">Per Game</td>
            <td class="td-num" style="font-variant-numeric:tabular-nums">${minAvg}</td>
            <td class="td-num" style="font-weight:700">${avg(s.pts)}</td>
            <td class="td-num">${avg(s.fgm)}/${avg(s.fga)}</td><td class="td-num">${pct(s.fgm, s.fga)}</td>
            <td class="td-num">${avg(s.pm2)}/${avg(s.pa2)}</td><td class="td-num">${pct(s.pm2, s.pa2)}</td>
            <td class="td-num">${avg(s.pm3)}/${avg(s.pa3)}</td><td class="td-num">${pct(s.pm3, s.pa3)}</td>
            <td class="td-num">${avg(s.ftm)}/${avg(s.fta)}</td><td class="td-num">${pct(s.ftm, s.fta)}</td>
            <td class="td-num">${avg(s.orb)}</td><td class="td-num">${avg(s.drb)}</td><td class="td-num">${avg(s.trb)}</td>
            <td class="td-num">${avg(s.ast)}</td>
            <td class="td-num">${avg(s.tov)}</td>
            <td class="td-num">${avg(s.stl)}</td><td class="td-num">${avg(s.blk)}</td>
            <td class="td-num">${avg(s.pf)}</td>
            <td class="td-num" style="font-weight:700">${gp > 0 ? (eff / gp).toFixed(1) : '—'}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div style="display:flex;gap:16px;flex-wrap:wrap;font-size:12px;color:var(--text-muted)">
      <span><strong>eFG%:</strong> ${efg}</span>
      <span><strong>TS%:</strong> ${ts}</span>
      <span><strong>PPP:</strong> ${ppp}</span>
    </div>`;

  const root = document.getElementById('modal-root');
  root.innerHTML = `
  <div class="modal-overlay" onclick="if(event.target===this)closeModal()">
    <div class="modal" style="max-width:960px;width:95vw">
      <div class="modal-header">
        <div>
          <div class="modal-title">${p.number != null && p.number !== '' ? `#${safeHtml(p.number)} ` : ''}${safeHtml(p.name)} — FIBA Box Score</div>
        </div>
        <button class="modal-close" onclick="closeModal()">✕</button>
      </div>
      <div>${bodyHtml}</div>
      <div class="modal-footer" style="display:flex;justify-content:space-between;gap:8px">
        <button type="button" class="btn btn-primary" onclick="openPlayerReportFromAnalytics(${idx})">Full Player Report</button>
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Close</button>
      </div>
    </div>
  </div>`;
}

async function renderPlayerAnalytics() {
  ensurePlayerAnalyticsStyles();
  _restorePlayerAnalyticsFiltersIfNeeded();
  syncActiveTeam('paTeam');

  const content = document.getElementById('content');
  const [players, matches, rosters, pmsList] = await Promise.all([
    txGetAll('players'),
    txGetAll('matches'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
  ]);
  const rawDone = matches.filter(m => m.status === 'completed' || m.status === 'archived');

  if (!rawDone.length) {
    content.innerHTML = `<div class="ys-pa-page">
      <section class="ys-pa-empty rounded-2xl border border-slate-800 bg-[#0b1120] text-center">
        <div class="w-12 h-12 rounded-2xl bg-blue-600/15 border border-blue-500/30 text-blue-400 flex items-center justify-center" style="margin:0 auto 12px">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 00-3-3.87"/><path d="M16 3.13a4 4 0 010 7.75"/></svg>
        </div>
        <h2 class="text-base font-extrabold text-white" style="margin:0">No Completed Matches Yet</h2>
        <div class="text-xs text-slate-400" style="margin-top:4px">Record or sync completed matches first to unlock player efficiency &amp; shooting analytics.</div>
      </section>
    </div>`;
    return;
  }

  const { gsMap, metaByMatch } = await loadMatchMetaMap(rawDone, getSetting);
  const done = dedupeMatchesBySourceId(rawDone, gsMap, metaByMatch);
  const filterRows = done.flatMap(m => {
    const meta = metaByMatch[m.id] || {};
    const base = { year: meta.year || '', competition: meta.competition || m.competition || '', level: meta.level || m.level || '', gender: meta.gender || '' };
    return [...new Set([m.home_team, m.opponent].filter(Boolean))].map(team => ({ ...base, team }));
  });
  const filterOptions = getFacetedFilterOptions(filterRows, { year: state.paYear, competition: state.paCompetition, level: state.paLevel, gender: state.paGender, team: state.paTeam });
  const pmsMap = Object.fromEntries(pmsList.map(s => [`${s.match_id}_${s.player_id}`, s]));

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
    ? 'ys-pa-hero-filters grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6'
    : 'ys-pa-hero-filters grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5';

  const filterBar = `
    <section class="ys-pa-hero rounded-2xl border border-slate-800 bg-gradient-to-br from-[#0b1120] via-[#0e1629] to-[#090e1c] shadow-xl">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <span class="rounded-md bg-blue-600/20 border border-blue-500/40 text-blue-400 text-[10px] font-extrabold tracking-wider uppercase" style="padding:2px 8px">YOUR STATS</span>
            <span class="text-xs font-extrabold tracking-wider uppercase text-slate-300">PLAYER ANALYTICS</span>
            ${state.paTeam ? `<span class="rounded-full bg-slate-800/90 border border-slate-700 text-slate-300 text-[11px] font-bold font-mono" style="padding:2px 9px">${filteredMatches.length} ${filteredMatches.length === 1 ? 'Match' : 'Matches'}</span>` : ''}
          </div>
          <h1 class="text-2xl sm:text-3xl font-extrabold text-white tracking-tight" style="margin:6px 0 0">${safeHtml(state.paTeam || 'Player Analytics')}</h1>
          <div class="flex flex-wrap items-center gap-2 text-xs text-slate-400" style="margin-top:4px">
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
          ${state.paTeam ? `
            <button type="button" class="btn btn-primary btn-sm gap-1.5" onclick="exportActivePlayerAnalytics()">
              <svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V4"/></svg>
              <span>Export PNG / PDF</span>
            </button>
          ` : ''}
          ${hasFilters ? `
            <button type="button" class="btn btn-secondary btn-sm" onclick="clearPlayerAnalyticsFilters()">✕ Reset</button>
          ` : ''}
        </div>
      </div>

      <div class="${filterColumnsClass} ys-shared-filter-grid border-t border-slate-800/80">
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Year</span>
          <select class="form-select w-full" onchange="changePlayerAnalyticsFilter('year', this.value)">
            <option value="">All Years</option>
            ${years.map(y => `<option value="${y}" ${state.paYear === y ? 'selected' : ''}>${y}</option>`).join('')}
          </select>
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Competition</span>
          <select class="form-select w-full" onchange="changePlayerAnalyticsFilter('comp', this.value)">
            <option value="">All Competitions</option>
            ${comps.map(c => `<option value="${encodeParam(c)}" ${state.paCompetition === c ? 'selected' : ''}>${safeHtml(c)}</option>`).join('')}
          </select>
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Level</span>
          <select class="form-select w-full" onchange="changePlayerAnalyticsFilter('level', this.value)">
            <option value="">All Levels</option>
            ${availableLevels.map(lv => `<option value="${lv}" ${state.paLevel === lv ? 'selected' : ''}>${lv}</option>`).join('')}
          </select>
        </label>

        ${state.paLevel === 'Club' ? `
          <label class="flex flex-col gap-1.5">
            <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Age Group</span>
            <select class="form-select w-full" onchange="changePlayerAnalyticsFilter('ageGroup', this.value)">
              <option value="">U8–U18</option>
              ${BSM_CLUB_AGES.map(a => `<option value="${a}" ${state.paAgeGroup === a ? 'selected' : ''}>${a}</option>`).join('')}
            </select>
          </label>
        ` : ''}

        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Gender</span>
          <select class="form-select w-full" onchange="changePlayerAnalyticsFilter('gender', this.value)">
            <option value="">All Genders</option>
            ${availableGenders.map(g => `<option value="${g}" ${state.paGender === g ? 'selected' : ''}>${g === 'Putra' ? 'Men' : g === 'Putri' ? 'Women' : g}</option>`).join('')}
          </select>
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-blue-400">Team</span>
          <select class="form-select w-full" onchange="changePlayerAnalyticsFilter('team', this.value)">
            <option value="" ${!state.paTeam ? 'selected' : ''}>Select Team…</option>
            ${compTeams.map(t => `<option value="${encodeParam(t)}" ${state.paTeam === t ? 'selected' : ''}>${safeHtml(t)}</option>`).join('')}
          </select>
        </label>
      </div>
    </section>`;

  if (!state.paTeam) {
    content.innerHTML = `<div class="ys-pa-page">${filterBar}
      <section class="ys-pa-empty rounded-2xl border border-slate-800 bg-[#0b1120] text-center">
        <div class="w-12 h-12 rounded-2xl bg-blue-600/15 border border-blue-500/30 text-blue-400 flex items-center justify-center" style="margin:0 auto 12px">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 00-3-3.87"/><path d="M16 3.13a4 4 0 010 7.75"/></svg>
        </div>
        <h2 class="text-base sm:text-lg font-extrabold text-white" style="margin:0">Select a Team First</h2>
        <div class="text-xs sm:text-sm text-slate-400" style="margin:6px auto 0;max-width:460px">
          Choose a team from the filter bar above or tap one of the active teams below to inspect advanced shooting efficiency, TS%, PPP &amp; FIBA box scores.
        </div>
        ${quickPickTeams.length ? `
          <div class="flex flex-wrap items-center justify-center gap-2.5" style="margin-top:20px">
            ${quickPickTeams.map(([tm, count]) => `
              <div role="button" tabindex="0" onclick="changePlayerAnalyticsFilter('team', '${encodeParam(tm)}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();changePlayerAnalyticsFilter('team', '${encodeParam(tm)}');}" class="ys-pa-quick inline-flex items-center gap-2 rounded-xl bg-[#131c31] hover:bg-blue-600/20 border border-slate-700 hover:border-blue-500/50 text-xs font-bold text-slate-200 hover:text-white transition cursor-pointer">
                <span>${safeHtml(tm)}</span>
                <span class="rounded bg-slate-800 text-[10px] font-mono text-slate-400" style="padding:2px 6px">${count} GP</span>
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
    <section class="ys-pa-kpi-grid grid grid-cols-2 lg:grid-cols-4">
      <div class="ys-pa-tile rounded-xl bg-[#131c31] border border-slate-800">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Scoring Leader</div>
        <div class="ys-pa-tile-val text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-blue-400">${topScorer ? `${(topScorer.s.pts / topScorer.s.gp).toFixed(1)} PPG` : '—'}</div>
        <div class="ys-pa-tile-sub text-xs text-slate-300 truncate">${topScorer ? `${safeHtml(topScorer.p.name)} · ${topScorer.s.pts} PTS` : '—'}</div>
      </div>

      <div class="ys-pa-tile rounded-xl bg-[#131c31] border border-slate-800">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Efficiency Leader</div>
        <div class="ys-pa-tile-val text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-emerald-400">${topEff ? `${(topEff.s.eff / topEff.s.gp).toFixed(1)} EFF` : '—'}</div>
        <div class="ys-pa-tile-sub text-xs text-slate-300 truncate">${topEff ? `${safeHtml(topEff.p.name)} · ${topEff.s.gp} GP` : '—'}</div>
      </div>

      <div class="ys-pa-tile rounded-xl bg-[#131c31] border border-slate-800">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">True Shooting Leader</div>
        <div class="ys-pa-tile-val text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-cyan-400">${topTs && topTs.s.tsPctVal != null ? `${topTs.s.tsPctVal.toFixed(1)}% TS` : '—'}</div>
        <div class="ys-pa-tile-sub text-xs text-slate-300 truncate">${topTs ? `${safeHtml(topTs.p.name)}${topTs.s.efgPctVal != null ? ` · eFG ${topTs.s.efgPctVal.toFixed(1)}%` : ''}` : '—'}</div>
      </div>

      <div class="ys-pa-tile rounded-xl bg-[#131c31] border border-slate-800">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Glass &amp; Playmaking</div>
        <div class="ys-pa-tile-val text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-amber-400">${topReb ? `${(topReb.s.trb / topReb.s.gp).toFixed(1)} RPG` : '—'}</div>
        <div class="ys-pa-tile-sub text-xs text-slate-300 truncate">${topReb ? safeHtml(topReb.p.name) : '—'}${topAst && topAst.s.ast > 0 ? ` · AST: ${safeHtml(topAst.p.name)} (${(topAst.s.ast / topAst.s.gp).toFixed(1)})` : ''}</div>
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
    `<th class="text-${align} font-bold uppercase tracking-wider ${extraClass}" style="text-align:${align}" ${title ? `title="${title}"` : ''} onclick="sortPlayerAnalyticsBy('${key}')">${label}${sortIndicator(key)}</th>`;

  const headerCols = `
    ${thSort('number', '#', 'center', 'Jersey Number')}
    ${thSort('name', 'Player', 'left', 'Player Name', 'ys-pa-sticky-col')}
    ${thSort('gp', 'GP', 'center', 'Games Played')}
    ${showMinutes ? thSort('min', isTotal ? 'MIN' : 'MIN/G', 'center', isTotal ? 'Total Minutes' : 'Minutes Per Game') : ''}
    ${thSort('ppg', isTotal ? 'PTS' : 'PPG', 'center', isTotal ? 'Total Points' : 'Points Per Game')}
    ${showShooting ? `${thSort('fgPct', 'FG%', 'center', 'Field Goal Percentage')}${thSort('p2Pct', '2PT%', 'center', '2-Point Percentage')}${thSort('p3Pct', '3PT%', 'center', '3-Point Percentage')}${thSort('ftPct', 'FT%', 'center', 'Free Throw Percentage')}` : ''}
    ${showAllAround ? `${thSort('rpg', isTotal ? 'REB' : 'RPG', 'center', isTotal ? 'Total Rebounds' : 'Rebounds Per Game')}${thSort('apg', isTotal ? 'AST' : 'APG', 'center', isTotal ? 'Total Assists' : 'Assists Per Game')}${thSort('spg', isTotal ? 'STL' : 'SPG', 'center', isTotal ? 'Total Steals' : 'Steals Per Game')}${thSort('bpg', isTotal ? 'BLK' : 'BPG', 'center', isTotal ? 'Total Blocks' : 'Blocks Per Game')}${isTotal ? thSort('tov', 'TOV', 'center', 'Total Turnovers') : ''}${thSort('astTov', 'AST/TOV', 'center', 'Assist to Turnover Ratio')}` : ''}
    ${showShooting ? `${thSort('efgPct', 'eFG%', 'center', 'Effective Field Goal Percentage')}${thSort('tsPct', 'TS%', 'center', 'True Shooting Percentage')}${thSort('ppp', 'PPP', 'center', 'Points Per Possession')}` : ''}
    ${showAllAround ? `${thSort('eff', 'EFF', 'center', isTotal ? 'Total Efficiency' : 'Efficiency Per Game')}` : ''}`;

  const cells = (s, gpVal) => `
    <td class="text-center font-mono tabular-nums text-slate-300" style="text-align:center">${gpVal}</td>
    ${showMinutes ? `<td class="text-center font-mono tabular-nums text-slate-300" style="text-align:center">${isTotal ? fmtMinutesTotal(s.minsSum, s.minsGp > 0) : fmtMinutesAvg(s.minsSum, s.minsGp)}</td>` : ''}
    <td class="text-center font-mono tabular-nums font-bold text-blue-400" style="text-align:center">${fmtStat(s.pts, gpVal)}</td>
    ${showShooting ? `
      <td class="text-center font-mono tabular-nums text-slate-200" style="text-align:center">${fmtPctStr(s.fgm, s.fga)}</td>
      <td class="text-center font-mono tabular-nums text-slate-200" style="text-align:center">${fmtPctStr(s.pm2, s.pa2)}</td>
      <td class="text-center font-mono tabular-nums text-slate-200" style="text-align:center">${fmtPctStr(s.pm3, s.pa3)}</td>
      <td class="text-center font-mono tabular-nums text-slate-200" style="text-align:center">${fmtPctStr(s.ftm, s.fta)}</td>` : ''}
    ${showAllAround ? `
      <td class="text-center font-mono tabular-nums font-semibold text-slate-200" style="text-align:center">${fmtStat(s.trb, gpVal)}</td>
      <td class="text-center font-mono tabular-nums text-slate-200" style="text-align:center">${fmtStat(s.ast, gpVal)}</td>
      <td class="text-center font-mono tabular-nums text-slate-300" style="text-align:center">${fmtStat(s.stl, gpVal)}</td>
      <td class="text-center font-mono tabular-nums text-slate-300" style="text-align:center">${fmtStat(s.blk, gpVal)}</td>
      ${isTotal ? `<td class="text-center font-mono tabular-nums text-rose-400" style="text-align:center">${fmtStat(s.tov, gpVal)}</td>` : ''}
      <td class="text-center font-mono tabular-nums text-slate-300" style="text-align:center">${fmtAstTov(s)}</td>` : ''}
    ${showShooting ? `
      <td class="text-center font-mono tabular-nums font-semibold text-cyan-400" style="text-align:center">${fmtEfg(s)}</td>
      <td class="text-center font-mono tabular-nums font-semibold text-cyan-300" style="text-align:center">${fmtTs(s)}</td>
      <td class="text-center font-mono tabular-nums font-bold text-amber-400" style="text-align:center">${fmtPpp(s)}</td>` : ''}
    ${showAllAround ? `
      <td class="text-center font-mono tabular-nums font-bold ${s.eff >= 0 ? 'text-emerald-400' : 'text-rose-400'}" style="text-align:center">${fmtEffVal(s)}</td>` : ''}`;

  const scopeParts = [
    state.paYear,
    state.paCompetition,
    state.paLevel,
    state.paAgeGroup,
    state.paGender === 'Putra' ? 'Men' : state.paGender === 'Putri' ? 'Women' : state.paGender === 'MIX' ? 'MIX' : '',
  ].filter(Boolean);
  window._paCtx = { rows, team: state.paTeam, scopeLabel: scopeParts.join(' · ') };

  content.innerHTML = `<div class="ys-pa-page">${filterBar}
  ${leaderStripHtml}
  <section class="ys-pa-section rounded-2xl border border-slate-800 bg-[#0b1120]">
    <div class="ys-pa-sec-head flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <span class="text-xs font-extrabold uppercase tracking-wider text-slate-200">Player Efficiency &amp; Splits (${rows.length})</span>
        <span class="text-[11px] text-slate-500 hidden sm:inline">• Click row for FIBA box score · Click column header to sort</span>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <div class="inline-flex rounded-xl bg-[#131c31] border border-slate-800" style="padding:3px;gap:3px">
          <button type="button" class="ys-pa-pill rounded-lg text-xs font-semibold transition cursor-pointer ${!isTotal ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'}" onclick="changePlayerAnalyticsStatMode('average')">Per Game</button>
          <button type="button" class="ys-pa-pill rounded-lg text-xs font-semibold transition cursor-pointer ${isTotal ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'}" onclick="changePlayerAnalyticsStatMode('total')">Total</button>
        </div>

        <div class="inline-flex flex-wrap rounded-xl bg-[#131c31] border border-slate-800" style="padding:3px;gap:3px">
          <button type="button" class="ys-pa-pill rounded-lg text-xs font-semibold transition cursor-pointer ${mode === 'all' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'}" onclick="changePlayerAnalyticsViewMode('all')">All Stats</button>
          <button type="button" class="ys-pa-pill rounded-lg text-xs font-semibold transition cursor-pointer ${mode === 'shooting' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'}" onclick="changePlayerAnalyticsViewMode('shooting')">Shooting &amp; Efficiency</button>
          <button type="button" class="ys-pa-pill rounded-lg text-xs font-semibold transition cursor-pointer ${mode === 'allaround' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'}" onclick="changePlayerAnalyticsViewMode('allaround')">All-Around &amp; Defense</button>
        </div>
      </div>
    </div>

    ${rows.length ? `
    <div class="rounded-xl overflow-hidden border border-slate-800 bg-[#131c31]">
      <div class="overflow-x-auto">
        <table class="ys-pa-table w-full text-xs border-collapse">
          <thead>
            <tr class="bg-slate-900/80 text-slate-400 border-b border-slate-800">${headerCols}</tr>
          </thead>
          <tbody class="divide-y divide-slate-800/80">${rows.map(({ p, s }, idx) => {
    const initials = (p.name || '?').split(' ').map(part => part[0]).join('').slice(0, 2).toUpperCase();
    return `
            <tr class="hover:bg-blue-950/35 transition cursor-pointer" onclick="showPlayerAnalyticsFibaModal(${idx})" title="Click for full FIBA box score">
              <td class="text-center font-mono tabular-nums text-slate-400" style="text-align:center">${p.number != null && p.number !== '' ? safeHtml(p.number) : '—'}</td>
              <td class="text-left ys-pa-sticky-col" style="text-align:left">
                <div class="flex items-center gap-2.5 min-w-0">
                  <div class="ys-pa-avatar">${safeHtml(initials)}</div>
                  <div class="flex items-center gap-1.5 min-w-0">
                    <span class="font-semibold text-white truncate">${safeHtml(p.name)}</span>
                    ${p.position ? `<span class="rounded bg-slate-800 text-[10px] font-mono text-slate-300" style="padding:1px 5px">${safeHtml(p.position)}</span>` : ''}
                  </div>
                </div>
              </td>
              ${cells(s, s.gp)}
            </tr>`;
  }).join('')}
          </tbody>
          <tfoot class="border-t-2 border-slate-700 bg-slate-900/90 font-extrabold text-white">
            <tr>
              <td class="text-center font-mono text-slate-400">—</td>
              <td class="text-left ys-pa-sticky-col text-blue-300" style="text-align:left">TEAM TOTAL (${rows.length} PL)</td>
              ${cells(tot, filteredMatches.length)}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>` : `
    <div class="ys-pa-empty text-center">
      <div class="text-sm font-bold text-white">No player stats found for the selected filters</div>
      <div class="text-xs text-slate-400" style="margin-top:4px">Try adjusting the year, competition, level, or gender filters above.</div>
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
