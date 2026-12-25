import { loadMatchMetaMap, filterMatchesByScope, aggregateTeamMatches, dedupeMatchesBySourceId } from '../../shared/utils/match-utils.js';
import { isMixGenderAllowed, normalizeGenderForLevel } from '../../shared/config/constants.js';
import { UI_FIELD_CLS, escapeHtml, uiButton } from '../../shared/ui/ui.js';
import { iconDownload, iconReset, iconStats } from '../../shared/ui/icons.js';
import { buildTeamLineupData } from '../players/team-lineup.js';
import { getFacetedFilterOptions } from '../../shared/ui/filter-options.js';
import { setActiveTeam, syncActiveTeam } from '../../shared/ui/active-team.js';

const TA_FILTER_STORAGE_KEY = 'ys_ta_filters_v1';
const encodeParam = val => encodeURIComponent(String(val ?? '')).replace(/'/g, '%27');
let _taTab = 'metrics'; // 'metrics' | 'lineup'

function _persistTeamAnalyticsFilters() {
  try {
    sessionStorage.setItem(TA_FILTER_STORAGE_KEY, JSON.stringify({
      year: state.taYear || '',
      competition: state.taCompetition || '',
      level: state.taLevel || '',
      ageGroup: state.taAgeGroup || '',
      gender: state.taGender || '',
      team: state.taTeam || '',
    }));
  } catch {
    // Ignore storage errors in restricted environments
  }
}

function _restoreTeamAnalyticsFiltersIfNeeded() {
  if (state.taYear || state.taCompetition || state.taLevel || state.taAgeGroup || state.taGender || state.taTeam) {
    return;
  }
  try {
    const raw = sessionStorage.getItem(TA_FILTER_STORAGE_KEY) || sessionStorage.getItem('ys_teams_filters_v1');
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== 'object') return;
    state.taYear = saved.year || '';
    state.taCompetition = saved.competition || saved.comp || '';
    state.taLevel = saved.level || '';
    state.taAgeGroup = saved.ageGroup || '';
    state.taGender = saved.gender || '';
    state.taTeam = saved.team || '';
  } catch {
    // Ignore malformed session data
  }
}

async function changeTeamAnalyticsTab(tab) {
  _taTab = tab === 'lineup' ? 'lineup' : 'metrics';
  await renderAnalytics();
}

// ============================================================
// TEAM ANALYTICS (#team-analytics)
// ============================================================
async function changeTeamAnalyticsFilter(type, value) {
  if (type === 'comp') state.taCompetition = decodeURIComponent(value);
  if (type === 'level') {
    state.taLevel = value;
    if (value !== 'Club') state.taAgeGroup = '';
    state.taGender = normalizeGenderForLevel(value, state.taGender);
  }
  if (type === 'ageGroup') state.taAgeGroup = value;
  if (type === 'year') state.taYear = value;
  if (type === 'team') state.taTeam = setActiveTeam(decodeURIComponent(value));
  if (type === 'gender') state.taGender = value;
  _persistTeamAnalyticsFilters();
  await renderAnalytics();
}

async function clearTeamAnalyticsFilters() {
  state.taCompetition = '';
  state.taLevel = '';
  state.taAgeGroup = '';
  state.taYear = '';
  state.taTeam = '';
  setActiveTeam('');
  state.taGender = '';
  _persistTeamAnalyticsFilters();
  await renderAnalytics();
}

function exportActiveTeamAnalytics() {
  _persistTeamAnalyticsFilters();
  try {
    sessionStorage.setItem('ys_vrc_prefill_v1', JSON.stringify({
      year: state.taYear || '',
      competition: state.taCompetition || '',
      level: state.taLevel || '',
      ageGroup: state.taAgeGroup || '',
      gender: state.taGender || '',
      team: state.taTeam || '',
      section: 'Team Analytics',
    }));
  } catch {
    // Ignore storage errors in restricted environments
  }
  navigate('export');
}

let _taBaseCache = { rev: -1, data: null };

async function _getTeamAnalyticsBaseData() {
  const rev = (typeof window !== 'undefined' && typeof window.getDbRevision === 'function')
    ? window.getDbRevision()
    : -1;
  if (rev >= 0 && _taBaseCache.rev === rev && _taBaseCache.data) {
    return _taBaseCache.data;
  }

  const [matches, players, rosters, pmsList, defaultTeamName] = await Promise.all([
    txGetAll('matches'),
    txGetAll('players'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
    getSetting('team_name', 'My Team'),
  ]);
  const rawCompleted = matches.filter(m => m.status === 'completed' || m.status === 'archived');
  if (!rawCompleted.length) {
    const empty = { empty: true, players, rosters, pmsList, defaultTeamName, gsMap: {}, metaByMatch: {}, completed: [], filterRows: [] };
    if (rev >= 0) _taBaseCache = { rev, data: empty };
    return empty;
  }

  const { gsMap, metaByMatch } = await loadMatchMetaMap(rawCompleted, getSetting);
  const completed = dedupeMatchesBySourceId(rawCompleted, gsMap, metaByMatch);
  const filterRows = completed.flatMap(m => {
    const meta = metaByMatch[m.id] || {};
    const base = { year: meta.year || '', competition: meta.competition || m.competition || '', level: meta.level || m.level || '', gender: meta.gender || '' };
    return [...new Set([m.home_team, m.opponent].filter(Boolean))].map(team => ({ ...base, team }));
  });

  const data = { empty: false, players, rosters, pmsList, defaultTeamName, gsMap, metaByMatch, completed, filterRows };
  if (rev >= 0) _taBaseCache = { rev, data };
  return data;
}

async function renderAnalytics() {
  const content = document.getElementById('content');
  _restoreTeamAnalyticsFiltersIfNeeded();
  syncActiveTeam('taTeam');

  const {
    empty, players, rosters, pmsList, defaultTeamName, gsMap, metaByMatch, completed, filterRows,
  } = await _getTeamAnalyticsBaseData();

  if (empty) {
    content.innerHTML = `<div class="flex flex-col gap-5"><section class="px-6 py-11 rounded-2xl border border-subtle bg-surface text-center"><div class="w-12 h-12 rounded-2xl bg-brand/15 border border-brand/30 text-brand-light flex items-center justify-center mx-auto mb-3">${iconStats(24)}</div><h2 class="text-base font-extrabold text-white m-0">No Completed Matches</h2><div class="text-xs text-slate-400 mt-1">Record or sync completed matches first to unlock team analytics.</div></section></div>`;
    return;
  }

  const filterOptions = getFacetedFilterOptions(filterRows, { year: state.taYear, competition: state.taCompetition, level: state.taLevel, gender: state.taGender, team: state.taTeam });

  // List of years & cascading competitions from deduplicated completed matches
  const years = filterOptions.year.sort((a, b) => b.localeCompare(a));
  if (state.taYear && !years.includes(state.taYear)) state.taYear = '';

  const comps = filterOptions.competition.sort((a, b) => a.localeCompare(b));

  if (state.taCompetition && !compSet.has(state.taCompetition)) state.taCompetition = '';

  // Scope matches before building available Team options
  const scoped = filterMatchesByScope(completed, metaByMatch, {
    competition: state.taCompetition,
    level: state.taLevel,
    ageGroup: state.taAgeGroup,
    year: state.taYear,
    gender: state.taGender,
  });

  const teamMatchCounts = new Map();
  for (const m of scoped) {
    if (m.home_team) teamMatchCounts.set(m.home_team, (teamMatchCounts.get(m.home_team) || 0) + 1);
    if (m.opponent) teamMatchCounts.set(m.opponent, (teamMatchCounts.get(m.opponent) || 0) + 1);
  }
  const teams = filterOptions.team.sort((a, b) => a.localeCompare(b));
  const availableLevels = filterOptions.level;
  const availableGenders = filterOptions.gender;
  const quickPickTeams = [...teamMatchCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 6);

  if (state.taTeam && !teamMatchCounts.has(state.taTeam)) {
    state.taTeam = '';
  }

  const selectedTeam = state.taTeam;
  const filtered = selectedTeam
    ? scoped.filter(m => String(m.home_team || '').trim().toLowerCase() === String(selectedTeam).trim().toLowerCase()
      || String(m.opponent || '').trim().toLowerCase() === String(selectedTeam).trim().toLowerCase())
    : [];

  const pmsMap = Object.fromEntries(pmsList.map(s => [`${s.match_id}_${s.player_id}`, s]));
  const agg = aggregateTeamMatches(filtered, selectedTeam, {
    gsMap,
    defaultTeamName,
    rosters,
    pmsMap,
  });
  const { ts, gp, adv, advOpp, oppPpg, views } = agg;

  const wins = views.filter(v => (v.myScore ?? 0) > (v.oppScore ?? 0)).length;
  const losses = views.filter(v => (v.myScore ?? 0) < (v.oppScore ?? 0)).length;

  const teamLevelSet = new Set();
  const teamGenderSet = new Set();
  for (const m of filtered) {
    const lv = metaByMatch[m.id]?.level || m.level;
    const gd = metaByMatch[m.id]?.gender;
    if (lv) teamLevelSet.add(lv);
    if (gd) teamGenderSet.add(gd);
  }
  const subtitleLevel = state.taLevel || ([...teamLevelSet].join(' / ') || 'All Levels');
  const subtitleGender = state.taGender || ([...teamGenderSet].join(' / ') || 'All Genders');

  const drbPct = adv.drbPct === 'N/A' && agg.drbPct === 'N/A' ? 'N/A' : `${agg.drbPct}%`;
  const spg = gp > 0 ? (ts.stl / gp).toFixed(1) : 'N/A';
  const bpg = gp > 0 ? (ts.blk / gp).toFixed(1) : 'N/A';
  const pfPg = gp > 0 ? (ts.pf / gp).toFixed(1) : 'N/A';

  const readyToShow = Boolean(selectedTeam);
  const hasFilters = Boolean(selectedTeam || state.taCompetition || state.taLevel || state.taAgeGroup || state.taYear || state.taGender);
  const lineupData = (readyToShow && filtered.length && _taTab === 'lineup')
    ? buildTeamLineupData({
      matches: filtered,
      teamName: selectedTeam,
      gsMap,
      players,
      rosters,
      pmsMap,
    })
    : null;

  const filterColumnsClass = state.taLevel === 'Club'
    ? 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5'
    : 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5';

  const netRtgNum = Number(adv.netRtg);
  const netRtgLabel = Number.isFinite(netRtgNum) ? `${netRtgNum > 0 ? '+' : ''}${netRtgNum.toFixed(1)}` : adv.netRtg;
  const netPositive = Number.isFinite(netRtgNum) ? netRtgNum >= 0 : true;

  // Shooting breakdown rows
  const safeGp = Math.max(1, gp);
  const totalPts = ts.pts || 0;
  const pctStr = (made, att) => (att > 0 ? `${((made / att) * 100).toFixed(1)}%` : 'N/A');
  const shootingRows = [
    {
      label: '2-Point Field Goals',
      madeAtt: `${ts.pm2} / ${ts.pa2}`,
      pct: pctStr(ts.pm2, ts.pa2),
      total: ts.pm2 * 2,
      perGame: `${((ts.pm2 * 2) / safeGp).toFixed(1)} PPG`,
      share: totalPts ? `${(((ts.pm2 * 2) / totalPts) * 100).toFixed(1)}%` : '0.0%',
    },
    {
      label: '3-Point Field Goals',
      madeAtt: `${ts.pm3} / ${ts.pa3}`,
      pct: pctStr(ts.pm3, ts.pa3),
      total: ts.pm3 * 3,
      perGame: `${((ts.pm3 * 3) / safeGp).toFixed(1)} PPG`,
      share: totalPts ? `${(((ts.pm3 * 3) / totalPts) * 100).toFixed(1)}%` : '0.0%',
    },
    {
      label: 'Free Throws',
      madeAtt: `${ts.ftm} / ${ts.fta}`,
      pct: pctStr(ts.ftm, ts.fta),
      total: ts.ftm,
      perGame: `${(ts.ftm / safeGp).toFixed(1)} PPG`,
      share: totalPts ? `${((ts.ftm / totalPts) * 100).toFixed(1)}%` : '0.0%',
    },
  ];

  // Dean Oliver's Four Factors cards
  const clampBar = v => (Number.isFinite(Number(v)) ? Math.max(10, Math.min(96, Number(v))) : 0);
  const fourFactorCards = [
    {
      label: 'eFG%',
      title: 'Effective Field Goal %',
      teamVal: adv.efgPct !== 'N/A' ? `${adv.efgPct}%` : 'N/A',
      oppVal: advOpp.efgPct !== 'N/A' ? `${advOpp.efgPct}%` : 'N/A',
      pct: clampBar(adv.efgPct),
      better: Number(adv.efgPct) >= Number(advOpp.efgPct),
    },
    {
      label: 'TOV%',
      title: 'Turnover Rate (Lower is Better)',
      teamVal: adv.tovPct !== 'N/A' ? `${adv.tovPct}%` : 'N/A',
      oppVal: advOpp.tovPct !== 'N/A' ? `${advOpp.tovPct}%` : 'N/A',
      pct: clampBar(100 - Number(adv.tovPct || 0)),
      better: Number(adv.tovPct) <= Number(advOpp.tovPct),
    },
    {
      label: 'ORB%',
      title: 'Offensive Rebound %',
      teamVal: adv.orbPct !== 'N/A' ? `${adv.orbPct}%` : 'N/A',
      oppVal: advOpp.orbPct !== 'N/A' ? `${advOpp.orbPct}%` : 'N/A',
      pct: clampBar(adv.orbPct),
      better: Number(adv.orbPct) >= Number(advOpp.orbPct),
    },
    {
      label: 'FTR',
      title: 'Free Throw Rate (FTA / FGA)',
      teamVal: adv.ftRate !== 'N/A' && Number.isFinite(Number(adv.ftRate)) ? `${Number(adv.ftRate).toFixed(1)}%` : 'N/A',
      oppVal: advOpp.ftRate !== 'N/A' && Number.isFinite(Number(advOpp.ftRate)) ? `${Number(advOpp.ftRate).toFixed(1)}%` : 'N/A',
      pct: clampBar(Number(adv.ftRate || 0) * 1.6),
      better: Number(adv.ftRate) >= Number(advOpp.ftRate),
    },
  ];

  content.innerHTML = `<div class="flex flex-col gap-5">
    <!-- Hero Header & Cascading Filter Bar -->
    <section class="p-4 sm:px-5 sm:py-4 rounded-xl border border-subtle bg-surface">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <span class="px-2 py-0.5 rounded-md bg-brand/20 border border-brand/40 text-brand-light text-[10px] font-extrabold tracking-wider uppercase">YOUR STATS</span>
            <span class="text-xs font-extrabold tracking-wider uppercase text-slate-300">TEAM ANALYTICS</span>
            ${readyToShow ? `<span class="px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 text-[11px] font-bold font-mono tabular-nums">${wins}–${losses}</span>` : ''}
          </div>
          <h1 class="text-lg sm:text-xl font-extrabold text-white tracking-tight mt-1 mb-0">${escapeHtml(selectedTeam || 'Team Analytics')}</h1>
          <div class="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-1">
            ${readyToShow ? `
              <span class="font-semibold text-slate-200">${escapeHtml(state.taCompetition || 'All Competitions')}</span>
              <span>•</span>
              <span>${escapeHtml(subtitleLevel)}</span>
              <span>•</span>
              <span>${escapeHtml(subtitleGender)}</span>
              <span>•</span>
              <span class="font-mono text-slate-300">${filtered.length} ${filtered.length === 1 ? 'Match' : 'Matches'}</span>
            ` : `
              <span>Select a team below to inspect efficiency ratings, Dean Oliver's Four Factors, shooting splits &amp; lineups</span>
            `}
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          ${readyToShow ? uiButton({ label: 'Export PNG / PDF', icon: iconDownload(14), variant: 'primary', size: 'sm', onclick: 'exportActiveTeamAnalytics()' }) : ''}
          ${hasFilters ? uiButton({ label: 'Reset', icon: iconReset(14), variant: 'secondary', size: 'sm', onclick: 'clearTeamAnalyticsFilters()' }) : ''}
        </div>
      </div>

      <div class="mt-4 pt-4 gap-3 ${filterColumnsClass} ys-shared-filter-grid border-t border-subtle/80">
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Year</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="changeTeamAnalyticsFilter('year', this.value)">
            <option value="">All Years</option>
            ${years.map(y => `<option value="${y}" ${state.taYear === y ? 'selected' : ''}>${y}</option>`).join('')}
          </select>
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Competition</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="changeTeamAnalyticsFilter('comp', this.value)">
            <option value="">All Competitions</option>
            ${comps.map(c => `<option value="${encodeParam(c)}" ${state.taCompetition === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
          </select>
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Level</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="changeTeamAnalyticsFilter('level', this.value)">
            <option value="">All Levels</option>
            ${availableLevels.map(lv => `<option value="${lv}" ${state.taLevel === lv ? 'selected' : ''}>${lv}</option>`).join('')}
          </select>
        </label>

        ${state.taLevel === 'Club' ? `
          <label class="flex flex-col gap-1.5">
            <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Age Group</span>
            <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="changeTeamAnalyticsFilter('ageGroup', this.value)">
              <option value="">All U8–U18</option>
              ${BSM_CLUB_AGES.map(a => `<option value="${a}" ${state.taAgeGroup === a ? 'selected' : ''}>${a}</option>`).join('')}
            </select>
          </label>
        ` : ''}

        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Gender</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="changeTeamAnalyticsFilter('gender', this.value)">
            <option value="">All Genders</option>
            ${availableGenders.map(g => `<option value="${g}" ${state.taGender === g ? 'selected' : ''}>${g === 'Putra' ? 'Men' : g === 'Putri' ? 'Women' : g}</option>`).join('')}
          </select>
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-brand-light">Team</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="changeTeamAnalyticsFilter('team', this.value)">
            <option value="" ${!selectedTeam ? 'selected' : ''}>Select Team…</option>
            ${teams.map(t => `<option value="${encodeParam(t)}" ${selectedTeam === t ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('')}
          </select>
        </label>
      </div>
    </section>

    ${!readyToShow ? `
      <section class="px-6 py-11 rounded-2xl border border-subtle bg-surface text-center">
        <div class="w-12 h-12 rounded-2xl bg-brand/15 border border-brand/30 text-brand-light flex items-center justify-center mx-auto mb-3">
          ${iconStats(24)}
        </div>
        <h2 class="text-base sm:text-lg font-extrabold text-white m-0">Select a Team First</h2>
        <div class="text-xs sm:text-sm text-slate-400 mt-1.5 mx-auto max-w-[460px]">
          Choose a team from the filter bar above or tap one of the active teams below to inspect Four Factors, defensive metrics &amp; lineups.
        </div>
        ${quickPickTeams.length ? `
          <div class="flex flex-wrap items-center justify-center gap-2.5 mt-5">
            ${quickPickTeams.map(([tm, count]) => `
              <div role="button" tabindex="0" onclick="changeTeamAnalyticsFilter('team', '${encodeParam(tm)}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();changeTeamAnalyticsFilter('team', '${encodeParam(tm)}');}" class="px-3.5 py-2 inline-flex items-center gap-2 rounded-xl bg-elevated hover:bg-brand/20 border border-subtle hover:border-brand/50 text-xs font-bold text-slate-200 hover:text-white transition cursor-pointer">
                <span>${escapeHtml(tm)}</span>
                <span class="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] font-mono text-slate-400">${count} GP</span>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </section>
    ` : !filtered.length ? `
      <section class="px-6 py-11 rounded-2xl border border-subtle bg-surface text-center">
        <div class="text-sm font-bold text-white">No matches match the selected filters</div>
        <div class="text-xs text-slate-400 mt-1">Try clearing one of the filters above to broaden the match scope.</div>
      </section>
    ` : `
      <!-- Mode Subtabs -->
      <div class="flex items-center justify-between flex-wrap gap-3">
        <div class="inline-flex rounded-xl bg-surface border border-subtle p-1 gap-1">
          <div role="button" tabindex="0" class="px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${_taTab === 'metrics' ? 'bg-brand text-white shadow' : 'text-slate-400 hover:text-white'}" onclick="changeTeamAnalyticsTab('metrics')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();changeTeamAnalyticsTab('metrics');}">Team Metrics</div>
          <div role="button" tabindex="0" class="px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${_taTab === 'lineup' ? 'bg-brand text-white shadow' : 'text-slate-400 hover:text-white'}" onclick="changeTeamAnalyticsTab('lineup')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();changeTeamAnalyticsTab('lineup');}">Lineup &amp; Best 5</div>
        </div>
        <span class="text-xs font-mono text-slate-400">Scope: <strong class="text-slate-200">${gp} ${gp === 1 ? 'Game' : 'Games'}</strong></span>
      </div>

      ${_taTab === 'lineup' ? renderTeamLineupSection(lineupData, selectedTeam) : `
        <!-- 1. Efficiency & Tempo KPI Tiles -->
        <section class="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div class="px-4.5 py-4 rounded-xl bg-elevated border border-subtle">
            <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Off Rating</div>
            <div class="mt-1.5 leading-tight text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-emerald-400">${adv.offRtg}</div>
            <div class="mt-1.5 text-xs text-slate-400">Points per 100 possessions</div>
          </div>

          <div class="px-4.5 py-4 rounded-xl bg-elevated border border-subtle">
            <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Def Rating</div>
            <div class="mt-1.5 leading-tight text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-brand-light">${adv.defRtg}</div>
            <div class="mt-1.5 text-xs text-slate-400">Opponent pts per 100 poss.</div>
          </div>

          <div class="px-4.5 py-4 rounded-xl bg-elevated border border-subtle">
            <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Net Rating</div>
            <div class="mt-1.5 leading-tight text-2xl sm:text-3xl font-extrabold font-mono tabular-nums ${netPositive ? 'text-amber-court' : 'text-rose-400'}">${netRtgLabel}</div>
            <div class="mt-1.5 text-xs text-slate-400">Off Rating − Def Rating</div>
          </div>

          <div class="px-4.5 py-4 rounded-xl bg-elevated border border-subtle">
            <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Pace</div>
            <div class="mt-1.5 leading-tight text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-purple-400">${adv.pace}</div>
            <div class="mt-1.5 text-xs text-slate-400">Possessions per 40 min</div>
          </div>
        </section>

        <!-- 2. Four Factors -->
        <section class="p-4 sm:px-5.5 sm:py-5 rounded-2xl border border-subtle bg-surface">
          <div class="mb-3.5 flex flex-wrap items-center justify-between gap-2">
            <span class="text-xs font-extrabold uppercase tracking-wider text-slate-200">Four Factors</span>
            <span class="text-[11px] font-mono text-slate-400">${escapeHtml(selectedTeam)} vs Opponents</span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            ${fourFactorCards.map(f => `
              <div class="p-4 rounded-xl bg-elevated border border-subtle">
                <div class="flex items-center justify-between">
                  <span class="text-xs font-extrabold text-brand-light">${f.label}</span>
                  <span class="text-[11px] font-mono tabular-nums text-slate-400">Opp <strong class="text-slate-200">${f.oppVal}</strong></span>
                </div>
                <div class="text-2xl font-extrabold font-mono tabular-nums text-white mt-1.5">${f.teamVal}</div>
                <div class="w-full h-1.5 mt-2.5 rounded-full bg-slate-800 overflow-hidden">
                  <div class="h-full rounded-full ${f.better ? 'bg-brand' : 'bg-amber-court'}" style="width:${f.pct}%"></div>
                </div>
                <div class="text-[11px] text-slate-400 mt-2">${f.title}</div>
              </div>
            `).join('')}
          </div>
        </section>

        <!-- 3. Shooting Breakdown & Efficiency -->
        <section class="p-4 sm:px-5.5 sm:py-5 rounded-2xl border border-subtle bg-surface">
          <div class="mb-3.5 flex flex-wrap items-center justify-between gap-3">
            <span class="text-xs font-extrabold uppercase tracking-wider text-slate-200">Shooting Breakdown &amp; Efficiency</span>
            <div class="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
              <span class="px-2.5 py-1 rounded-lg bg-elevated border border-subtle text-slate-300">FG% <strong class="text-white">${pctStr(ts.fgm, ts.fga)}</strong></span>
              <span class="px-2.5 py-1 rounded-lg bg-elevated border border-subtle text-slate-300">eFG% <strong class="text-brand-light">${adv.efgPct !== 'N/A' ? `${adv.efgPct}%` : 'N/A'}</strong></span>
              <span class="px-2.5 py-1 rounded-lg bg-elevated border border-subtle text-slate-300">TS% <strong class="text-emerald-400">${adv.tsPct !== 'N/A' ? `${adv.tsPct}%` : 'N/A'}</strong></span>
            </div>
          </div>

          <div class="rounded-xl overflow-hidden border border-subtle bg-elevated">
            <div class="overflow-x-auto">
              <table class="w-full text-xs border-collapse">
                <thead>
                  <tr class="bg-slate-900/70 text-slate-400 border-b border-subtle">
                    <th class="px-3.5 py-2.5 text-[11px] text-left font-bold uppercase tracking-wider">Category</th>
                    <th class="px-3.5 py-2.5 text-[11px] text-center font-bold uppercase tracking-wider">Made / Att</th>
                    <th class="px-3.5 py-2.5 text-[11px] text-center font-bold uppercase tracking-wider">Accuracy</th>
                    <th class="px-3.5 py-2.5 text-[11px] text-center font-bold uppercase tracking-wider">Total PTS</th>
                    <th class="px-3.5 py-2.5 text-[11px] text-center font-bold uppercase tracking-wider">Per Game</th>
                    <th class="px-3.5 py-2.5 text-[11px] text-center font-bold uppercase tracking-wider">Pts Share</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-subtle/80">
                  ${shootingRows.map(r => `
                    <tr>
                      <td class="px-3.5 py-2.5 text-[13px] text-left font-semibold text-white">${r.label}</td>
                      <td class="px-3.5 py-2.5 text-[13px] text-center font-mono tabular-nums text-slate-300">${r.madeAtt}</td>
                      <td class="px-3.5 py-2.5 text-[13px] text-center font-mono tabular-nums font-bold text-brand-light">${r.pct}</td>
                      <td class="px-3.5 py-2.5 text-[13px] text-center font-mono tabular-nums font-bold text-white">${r.total}</td>
                      <td class="px-3.5 py-2.5 text-[13px] text-center font-mono tabular-nums font-semibold text-emerald-400">${r.perGame}</td>
                      <td class="px-3.5 py-2.5 text-[13px] text-center font-mono tabular-nums text-slate-400">${r.share}</td>
                    </tr>
                  `).join('')}
                </tbody>
                <tfoot class="border-t border-subtle bg-slate-900/60">
                  <tr>
                    <td class="px-3.5 py-2.5 text-[13px] text-left font-bold text-slate-200">Total Scoring (All FG + FT)</td>
                    <td class="px-3.5 py-2.5 text-[13px] text-center font-mono tabular-nums text-slate-300">${ts.fgm} / ${ts.fga} FG</td>
                    <td class="px-3.5 py-2.5 text-[13px] text-center font-mono tabular-nums font-bold text-brand-light">${pctStr(ts.fgm, ts.fga)}</td>
                    <td class="px-3.5 py-2.5 text-[13px] text-center font-mono tabular-nums font-extrabold text-white">${totalPts}</td>
                    <td class="px-3.5 py-2.5 text-[13px] text-center font-mono tabular-nums font-bold text-emerald-400">${(totalPts / safeGp).toFixed(1)} PPG</td>
                    <td class="px-3.5 py-2.5 text-[13px] text-center font-mono tabular-nums text-slate-300">${totalPts ? '100.0%' : '0.0%'}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </section>

        <!-- 4. Team Defense -->
        <section class="p-4 sm:px-5.5 sm:py-5 rounded-2xl border border-subtle bg-surface">
          <div class="mb-3.5 flex items-center justify-between gap-2">
            <span class="text-xs font-extrabold uppercase tracking-wider text-slate-200">Team Defense</span>
            <span class="text-[11px] font-mono text-slate-400">${gp} ${gp === 1 ? 'Match' : 'Matches'}</span>
          </div>
          <div class="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3">
            ${[
        ['Def Rating', adv.defRtg, 'Pts allowed / 100 poss.', 'text-brand-light'],
        ['Opp PPG', oppPpg, 'Opponent pts / game', 'text-white'],
        ['Opp eFG%', advOpp.efgPct !== 'N/A' ? `${advOpp.efgPct}%` : 'N/A', 'Opponent shooting eff.', 'text-white'],
        ['Forced TOV%', advOpp.tovPct !== 'N/A' ? `${advOpp.tovPct}%` : 'N/A', 'Opp turnovers / play', 'text-emerald-400'],
        ['DRB%', drbPct, 'Team DRB / (DRB + Opp ORB)', 'text-emerald-400'],
        ['Opp FT Rate', advOpp.ftRate, 'Opp FTA / Opp FGA', 'text-amber-court'],
        ['SPG', spg, 'Steals per game', 'text-cyan-400'],
        ['BPG', bpg, 'Blocks per game', 'text-purple-400'],
        ['PF/G', pfPg, 'Personal fouls / game', 'text-rose-400'],
      ].map(([label, val, sub, color]) => `
              <div class="px-3.5 py-3 rounded-xl bg-elevated border border-subtle">
                <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400">${label}</div>
                <div class="text-xl font-extrabold font-mono tabular-nums my-1 ${color}">${val}</div>
                <div class="text-[11px] text-slate-400">${sub}</div>
              </div>
            `).join('')}
          </div>
        </section>

        <!-- 5. Game-by-Game Results (Clickable to open Box Score) -->
        <section class="p-4 sm:px-5.5 sm:py-5 rounded-2xl border border-subtle bg-surface">
          <div class="mb-3.5 flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <span class="text-xs font-extrabold uppercase tracking-wider text-slate-200">Game-by-Game Results</span>
              <span class="text-[11px] text-slate-500 hidden sm:inline">• Click any row to inspect box score</span>
            </div>
            <span class="text-[11px] font-mono text-slate-400">Latest ${Math.min(15, views.length)} of ${views.length}</span>
          </div>

          <div class="rounded-xl overflow-hidden border border-subtle bg-elevated">
            <div class="overflow-x-auto">
              <table class="w-full text-xs border-collapse">
                <thead>
                  <tr class="bg-slate-900/70 text-slate-400 border-b border-subtle">
                    <th class="px-3.5 py-2.5 text-[11px] text-left font-bold uppercase tracking-wider">Date</th>
                    <th class="px-3.5 py-2.5 text-[11px] text-left font-bold uppercase tracking-wider">Opponent</th>
                    <th class="px-3.5 py-2.5 text-[11px] text-center font-bold uppercase tracking-wider">${escapeHtml(selectedTeam)}</th>
                    <th class="px-3.5 py-2.5 text-[11px] text-center font-bold uppercase tracking-wider">Opp</th>
                    <th class="px-3.5 py-2.5 text-[11px] text-center font-bold uppercase tracking-wider">Margin</th>
                    <th class="px-3.5 py-2.5 text-[11px] text-center font-bold uppercase tracking-wider">Result</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-subtle/80">
                  ${views.slice().sort((a, b) => new Date(b.m.date || 0) - new Date(a.m.date || 0)).slice(0, 15).map(v => {
        const m = v.m;
        const diff = (v.myScore ?? 0) - (v.oppScore ?? 0);
        const win = diff > 0;
        const compLabel = metaByMatch[m.id]?.competition || m.competition;
        return `
                      <tr class="hover:bg-blue-950/35 transition cursor-pointer" onclick="openBoxScore('${m.id}')">
                        <td class="px-3.5 py-2.5 text-[13px] text-left font-mono text-slate-400 whitespace-nowrap">${m.date?.split('T')[0] || '—'}</td>
                        <td class="px-3.5 py-2.5 text-[13px] text-left font-semibold text-white">
                          <div>vs ${escapeHtml(v.oppLabel)}</div>
                          ${!state.taCompetition && compLabel ? `<div class="text-[11px] font-normal text-slate-400">${escapeHtml(compLabel)}</div>` : ''}
                        </td>
                        <td class="px-3.5 py-2.5 text-[13px] text-center font-mono tabular-nums font-bold text-white">${v.myScore ?? '—'}</td>
                        <td class="px-3.5 py-2.5 text-[13px] text-center font-mono tabular-nums text-slate-300">${v.oppScore ?? '—'}</td>
                        <td class="px-3.5 py-2.5 text-[13px] text-center font-mono tabular-nums font-bold ${diff > 0 ? 'text-emerald-400' : 'text-rose-400'}">${diff > 0 ? `+${diff}` : diff}</td>
                        <td class="px-3.5 py-2.5 text-[13px] text-center">
                          <span class="px-2 py-0.5 rounded text-[10px] font-extrabold ${win ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'}">${win ? 'W' : 'L'}</span>
                        </td>
                      </tr>
                    `;
      }).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      `}
    `}
  </div>`;
}

function renderTop5Column(title, list, scoreKey, accentColor, subFn) {
  const maxVal = Math.max(1, ...list.map(p => Math.abs(p[scoreKey] || 0)));
  return `
    <div class="p-4 sm:px-5.5 sm:py-5 rounded-2xl border border-subtle bg-surface">
      <div class="mb-3.5">
        <span class="text-xs font-extrabold uppercase tracking-wider text-slate-200">${title}</span>
      </div>
      <div class="flex flex-col gap-3">
        ${list.map((p, idx) => {
    const val = p[scoreKey] ?? 0;
    const pct = Math.max(8, Math.min(100, (Math.max(0, val) / maxVal) * 100));
    const clickAttr = p.id ? `class="cursor-pointer" onclick="if(typeof showPlayerStats==='function')showPlayerStats('${escapeHtml(String(p.id))}')"` : '';
    return `
            <div ${clickAttr}>
              <div class="flex justify-between items-baseline gap-2 mb-1">
                <div class="min-w-0 flex items-baseline gap-1.5">
                  <span class="font-mono text-xs font-black" style="color:${accentColor}">${idx + 1}.</span>
                  <span class="text-[13px] font-bold text-slate-50 whitespace-nowrap overflow-hidden text-ellipsis">${escapeHtml(p.name)}</span>
                  ${p.number != null ? `<span class="font-mono text-slate-400 text-[11px]">#${p.number}</span>` : ''}
                </div>
                <span class="font-mono tabular-nums text-sm font-extrabold" style="color:${accentColor}">${val.toFixed(1)}</span>
              </div>
              <div class="bg-slate-800 h-1.5 rounded-full overflow-hidden mb-1">
                <div class="h-full rounded-full" style="width:${pct.toFixed(1)}%;background:${accentColor}"></div>
              </div>
              <div class="font-mono text-slate-400 text-[11px]">${subFn(p)}</div>
            </div>`;
  }).join('')}
      </div>
    </div>`;
}

function renderCourtDiagram(starting5, balance) {
  // Standard 2-3 basketball formation (2 guards on the 3-point arc, 3 frontcourt right in front of the rim)
  const coords = {
    PG: [475, 470],
    SG: [1025, 470],
    SF: [270, 915],
    C: [750, 915],
    PF: [1230, 915],
  };
  const getFirstName = fullName => {
    const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '—';
    const first = parts[0].replace(/\./g, '').length === 1 && parts[1] ? parts[1] : parts[0];
    return first.slice(0, 11);
  };
  const offTotal = Math.max(1, balance.offAvg + balance.defAvg);
  const offPct = (balance.offAvg / offTotal) * 100;
  return `
    <div class="p-4 sm:px-5.5 sm:py-5 rounded-2xl border border-subtle bg-surface flex flex-col justify-between gap-3.5">
      <div>
        <span class="text-xs font-extrabold uppercase tracking-wider text-slate-200">Starting 5 · Balance</span>
      </div>
      <svg viewBox="0 0 1500 1260" class="w-full max-w-[460px] mx-auto block bg-[#0c1426] border border-subtle rounded-xl" xmlns="http://www.w3.org/2000/svg">
        <!-- Court Base & Outer Boundary -->
        <rect x="0" y="0" width="1500" height="1260" fill="#0c1426"/>
        <rect x="4" y="4" width="1492" height="1252" rx="12" fill="none" stroke="#33507d" stroke-width="6"/>

        <!-- Half-Court Center Circle (Top) -->
        <path d="M 570 4 A 180 180 0 0 0 930 4" fill="#111d36" fill-opacity="0.45" stroke="#33507d" stroke-width="5"/>

        <!-- Painted Key / Lane (4.90m x 5.80m) -->
        <rect x="505" y="676" width="490" height="580" fill="#111d36" fill-opacity="0.72" stroke="#33507d" stroke-width="5"/>

        <!-- FIBA Lane Rebound Tick Marks -->
        <line x1="487" y1="1081" x2="505" y2="1081" stroke="#33507d" stroke-width="5"/>
        <line x1="995" y1="1081" x2="1013" y2="1081" stroke="#33507d" stroke-width="5"/>
        <rect x="487" y="996" width="18" height="40" fill="#33507d"/>
        <rect x="995" y="996" width="18" height="40" fill="#33507d"/>
        <line x1="487" y1="911" x2="505" y2="911" stroke="#33507d" stroke-width="5"/>
        <line x1="995" y1="911" x2="1013" y2="911" stroke="#33507d" stroke-width="5"/>
        <line x1="487" y1="826" x2="505" y2="826" stroke="#33507d" stroke-width="5"/>
        <line x1="995" y1="826" x2="1013" y2="826" stroke="#33507d" stroke-width="5"/>

        <!-- Free-Throw Circle (Solid Top, Dashed Bottom) -->
        <path d="M 570 676 A 180 180 0 0 1 930 676" fill="none" stroke="#33507d" stroke-width="5"/>
        <path d="M 570 676 A 180 180 0 0 0 930 676" fill="none" stroke="#33507d" stroke-width="4" stroke-dasharray="18 14"/>

        <!-- FIBA 3-Point Line (6.75m Arc + 0.90m Sideline Corners) -->
        <path d="M 90 1256 L 90 957 A 675 675 0 0 1 1410 957 L 1410 1256" fill="none" stroke="#33507d" stroke-width="6"/>

        <!-- No-Charge Semi-Circle (1.25m Radius) -->
        <path d="M 625 1098.5 A 125 125 0 0 1 875 1098.5" fill="none" stroke="#33507d" stroke-width="5"/>
        <line x1="625" y1="1098.5" x2="625" y2="1136" stroke="#33507d" stroke-width="4"/>
        <line x1="875" y1="1098.5" x2="875" y2="1136" stroke="#33507d" stroke-width="4"/>

        <!-- Backboard & Rim (FIBA Amber Accent) -->
        <line x1="660" y1="1136" x2="840" y2="1136" stroke="#f59e0b" stroke-width="11" stroke-linecap="round"/>
        <line x1="750" y1="1136" x2="750" y2="1121" stroke="#f59e0b" stroke-width="6"/>
        <circle cx="750" cy="1098.5" r="22.5" fill="none" stroke="#f59e0b" stroke-width="7"/>

        <!-- Starting 5 Player Markers (2-3 Alignment) -->
        ${starting5.map(({ slot, player }) => {
    const [cx, cy] = coords[slot] || [750, 620];
    const numText = player?.number != null ? String(player.number) : slot;
    const firstName = player ? getFirstName(player.name) : '—';
    return `
            <g>
              <circle cx="${cx}" cy="${cy}" r="60" fill="#2563eb" stroke="#f8fafc" stroke-width="6"/>
              <text x="${cx}" y="${cy}" dy="0.35em" text-anchor="middle" fill="#ffffff" font-family="JetBrains Mono, monospace" font-size="46" font-weight="800">${escapeHtml(numText)}</text>
              <rect x="${cx - 152}" y="${cy + 72}" width="304" height="82" rx="16" fill="#09101f" fill-opacity="0.9" stroke="#1e293b" stroke-width="3"/>
              <text x="${cx}" y="${cy + 110}" text-anchor="middle" fill="#f8fafc" font-family="Inter, sans-serif" font-size="35" font-weight="700">${escapeHtml(firstName)}</text>
              <text x="${cx}" y="${cy + 142}" text-anchor="middle" fill="#93c5fd" font-family="JetBrains Mono, monospace" font-size="26" font-weight="700" letter-spacing="2">${slot}</text>
            </g>`;
  }).join('')}
      </svg>
      <div class="flex flex-col gap-2 text-xs">
        <div class="flex justify-between items-center">
          <span class="text-slate-400 font-bold text-[11px] tracking-wider">OFFENSE AVG</span>
          <strong class="font-mono tabular-nums text-brand-light">${balance.offAvg}</strong>
        </div>
        <div class="bg-slate-800 h-2 rounded-full overflow-hidden flex">
          <div class="bg-brand" style="width:${offPct.toFixed(1)}%"></div>
          <div class="bg-emerald-500" style="width:${(100 - offPct).toFixed(1)}%"></div>
        </div>
        <div class="flex justify-between items-center">
          <span class="text-slate-400 font-bold text-[11px] tracking-wider">DEFENSE AVG</span>
          <strong class="font-mono tabular-nums text-emerald-400">${balance.defAvg}</strong>
        </div>
      </div>
    </div>`;
}

function renderTeamLineupSection(data, teamName) {
  if (!data) {
    return `<section class="px-6 py-11 rounded-2xl border border-subtle bg-surface text-center"><div class="text-sm font-bold text-white">No player lineup data available for ${escapeHtml(teamName)}</div></section>`;
  }
  return `
    <div class="text-xs font-mono text-slate-400">
      Normalized <strong class="text-slate-200">${escapeHtml(data.basisLabel)}</strong> • ${data.playerCount} qualified players
    </div>
    <div class="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-3.5">
      ${renderTop5Column('Top 5 Offense', data.topOffense, 'offScore', '#60a5fa', p => `${p.pts20} PTS · ${p.ast20} AST · ${p.fgPctVal != null ? `${p.fgPctVal.toFixed(0)}% FG` : '—'}`)}
      ${renderTop5Column('Top 5 Defense', data.topDefense, 'defScore', '#34d399', p => `${p.stl20} STL · ${p.blk20} BLK · ${p.reb20} REB`)}
      ${renderTop5Column('Top 5 Overall', data.topOverall, 'ovrScore', '#fbbf24', p => `EFF ${p.eff} total · ${p.gp} GP`)}
    </div>

    <div class="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-4">
      <div class="flex flex-col gap-3.5">
        <section class="p-4 sm:px-5.5 sm:py-5 rounded-2xl border border-subtle bg-surface">
          <div class="mb-3.5"><span class="text-xs font-extrabold uppercase tracking-wider text-slate-200">Main Defense Lineup</span></div>
          <div class="flex flex-col gap-2">
            ${data.mainDefense.map(p => `
              <div class="px-3 py-2 rounded-xl bg-elevated border border-subtle flex items-center justify-between text-xs ${p.id ? 'cursor-pointer hover:border-brand/50 transition' : ''}" ${p.id ? `onclick="if(typeof showPlayerStats==='function')showPlayerStats('${escapeHtml(String(p.id))}')"` : ''}>
                <span class="text-white font-semibold"><strong class="font-mono text-slate-400">${p.number != null ? `#${p.number} ` : ''}</strong>${escapeHtml(p.name)}</span>
                <span class="font-mono tabular-nums text-[11px] text-emerald-400 font-bold">${escapeHtml(p.position || '—')} · ${p.defScore}</span>
              </div>`).join('')}
          </div>
        </section>
        <section class="p-4 sm:px-5.5 sm:py-5 rounded-2xl border border-subtle bg-surface">
          <div class="mb-3.5"><span class="text-xs font-extrabold uppercase tracking-wider text-slate-200">Main Offense Lineup</span></div>
          <div class="flex flex-col gap-2">
            ${data.mainOffense.map(p => `
              <div class="px-3 py-2 rounded-xl bg-elevated border border-subtle flex items-center justify-between text-xs ${p.id ? 'cursor-pointer hover:border-brand/50 transition' : ''}" ${p.id ? `onclick="if(typeof showPlayerStats==='function')showPlayerStats('${escapeHtml(String(p.id))}')"` : ''}>
                <span class="text-white font-semibold"><strong class="font-mono text-slate-400">${p.number != null ? `#${p.number} ` : ''}</strong>${escapeHtml(p.name)}</span>
                <span class="font-mono tabular-nums text-[11px] text-brand-light font-bold">${escapeHtml(p.position || '—')} · ${p.offScore}</span>
              </div>`).join('')}
          </div>
        </section>
      </div>
      ${renderCourtDiagram(data.starting5, data.balance)}
    </div>`;
}

Object.assign(window, {
  changeTeamAnalyticsFilter,
  changeTeamAnalyticsTab,
  clearTeamAnalyticsFilters,
  exportActiveTeamAnalytics,
  renderAnalytics,
});
export { renderAnalytics };
