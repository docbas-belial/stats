import { aggregateTeamMatches, aggregatePlayerStats, loadMatchMetaMap, dedupeMatchesBySourceId } from '../../core/match-utils.js';
import { getFacetedFilterOptions } from '../../core/filter-options.js';
import { setActiveTeam, syncActiveTeam } from '../../core/active-team.js';

// ============================================================
// TEAM OVERVIEW / DASHBOARD (#team)
// ============================================================

const DASH_FILTER_STORAGE_KEY = 'ys_dash_filters_v1';

const safeHtml = value => (typeof escapeHtml === 'function'
  ? escapeHtml(value)
  : String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])));

function _persistDashboardFilters() {
  try {
    sessionStorage.setItem(DASH_FILTER_STORAGE_KEY, JSON.stringify({
      year: state.dashYear || '',
      competition: state.dashCompetition || '',
      level: state.dashLevel || '',
      ageGroup: state.dashAgeGroup || '',
      gender: state.dashGender || '',
      team: state.dashTeam || '',
    }));
  } catch {
    // Ignore storage errors in restricted environments
  }
}

function _restoreDashboardFiltersIfNeeded() {
  if (state.dashYear || state.dashCompetition || state.dashLevel || state.dashAgeGroup || state.dashGender || state.dashTeam) {
    return;
  }
  try {
    const raw = sessionStorage.getItem(DASH_FILTER_STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== 'object') return;
    state.dashYear = saved.year || '';
    state.dashCompetition = saved.competition || '';
    state.dashLevel = saved.level || '';
    state.dashAgeGroup = saved.ageGroup || '';
    state.dashGender = saved.gender || '';
    state.dashTeam = saved.team || '';
  } catch {
    // Ignore malformed session data
  }
}

async function changeDashboardFilter(type, value) {
  if (type === 'competition') state.dashCompetition = decodeURIComponent(value);
  if (type === 'level') {
    state.dashLevel = value;
    if (value !== 'Club') state.dashAgeGroup = '';
    state.dashGender = normalizeGenderForLevel(value, state.dashGender);
  }
  if (type === 'ageGroup') state.dashAgeGroup = value;
  if (type === 'year') state.dashYear = value;
  if (type === 'team') state.dashTeam = setActiveTeam(decodeURIComponent(value));
  if (type === 'gender') state.dashGender = value;
  _persistDashboardFilters();
  await renderDashboard();
}

async function clearDashboardFilters() {
  state.dashCompetition = '';
  state.dashLevel = '';
  state.dashAgeGroup = '';
  state.dashYear = '';
  state.dashTeam = '';
  setActiveTeam('');
  state.dashGender = '';
  _persistDashboardFilters();
  await renderDashboard();
}

function _inferMatchAgeGroup(m, gs) {
  if (gs?.ageGroup) return gs.ageGroup;
  if (m.ageGroup) return m.ageGroup;
  const hay = `${m.competition || ''} ${m.home_team || ''} ${m.opponent || ''}`;
  const hit = hay.match(/\bU(8|9|1[0-8])\b/i);
  return hit ? `U${hit[1]}` : '';
}

function _formatSigned(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '—';
  return `${n > 0 ? '+' : ''}${n.toFixed(1)}`;
}

async function renderDashboard() {
  const content = document.getElementById('content');
  _restoreDashboardFiltersIfNeeded();
  syncActiveTeam('dashTeam');

  const [matches, players, rosters, pmsList] = await Promise.all([
    txGetAll('matches'),
    txGetAll('players'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
  ]);
  const pmsMap = Object.fromEntries(pmsList.map(s => [`${s.match_id}_${s.player_id}`, s]));

  const allCompleted = matches.filter(m => m.status === 'completed' || m.status === 'archived');
  const { gsMap: gsByMatch, metaByMatch } = await loadMatchMetaMap(allCompleted, getSetting);
  const uniqueCompleted = dedupeMatchesBySourceId(allCompleted, gsByMatch, metaByMatch);

  const genderByMatch = Object.fromEntries(uniqueCompleted.map(m => [m.id, metaByMatch[m.id]?.gender || '']));
  const levelByMatch = Object.fromEntries(uniqueCompleted.map(m => [m.id, metaByMatch[m.id]?.level || m.level || '']));
  const ageGroupByMatch = Object.fromEntries(uniqueCompleted.map(m => [m.id, metaByMatch[m.id]?.ageGroup || _inferMatchAgeGroup(m, gsByMatch[m.id])]));
  const yearByMatch = Object.fromEntries(uniqueCompleted.map(m => [m.id, metaByMatch[m.id]?.year || (m.date || '').slice(0, 4) || '']));

  const filterRows = uniqueCompleted.flatMap(m => {
    const competition = metaByMatch[m.id]?.competition || m.competition || '';
    const base = { year: yearByMatch[m.id], competition, level: levelByMatch[m.id], gender: genderByMatch[m.id] };
    return [...new Set([m.home_team, m.opponent].filter(Boolean))].map(team => ({ ...base, team }));
  });
  const filterOptions = getFacetedFilterOptions(filterRows, {
    year: state.dashYear, competition: state.dashCompetition, level: state.dashLevel,
    gender: state.dashGender, team: state.dashTeam,
  });

  // Collect all available years & competitions from completed matches
  const compSet = new Set();
  const yearSet = new Set();
  for (const m of uniqueCompleted) {
    const competition = metaByMatch[m.id]?.competition || m.competition;
    if (competition) compSet.add(competition);
    if (yearByMatch[m.id]) yearSet.add(yearByMatch[m.id]);
  }
  const allYears = filterOptions.year.sort((a, b) => b.localeCompare(a));
  if (state.dashYear && !allYears.includes(state.dashYear)) state.dashYear = '';

  // Cascading scope: Year -> Competition -> Level -> Age Group -> Gender -> Team
  let scoped = uniqueCompleted;
  if (state.dashYear) {
    scoped = scoped.filter(m => yearByMatch[m.id] === state.dashYear);
  }

  const scopedCompSet = new Set();
  for (const m of scoped) {
    const competition = metaByMatch[m.id]?.competition || m.competition;
    if (competition) scopedCompSet.add(competition);
  }
  const availableCompetitions = filterOptions.competition.sort((a, b) => a.localeCompare(b));
  if (state.dashCompetition && !availableCompetitions.includes(state.dashCompetition)) {
    state.dashCompetition = '';
  }

  if (state.dashCompetition) {
    scoped = scoped.filter(m => (metaByMatch[m.id]?.competition || m.competition) === state.dashCompetition);
  }
  if (state.dashLevel) {
    scoped = scoped.filter(m => levelByMatch[m.id] === state.dashLevel);
  }
  if (state.dashLevel === 'Club' && state.dashAgeGroup) {
    scoped = scoped.filter(m => ageGroupByMatch[m.id] === state.dashAgeGroup);
  }
  if (state.dashGender) {
    scoped = scoped.filter(m => genderByMatch[m.id] === state.dashGender);
  }

  // Unique teams from scoped matches
  const teamMatchCounts = new Map();
  for (const m of scoped) {
    if (m.home_team) teamMatchCounts.set(m.home_team, (teamMatchCounts.get(m.home_team) || 0) + 1);
    if (m.opponent) teamMatchCounts.set(m.opponent, (teamMatchCounts.get(m.opponent) || 0) + 1);
  }
  const availableTeams = filterOptions.team.sort((a, b) => a.localeCompare(b));
  const quickPickTeams = [...teamMatchCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 6);

  const defaultTeamName = await getSetting('team_name', 'My Team');

  if (state.dashTeam && !teamMatchCounts.has(state.dashTeam)) {
    state.dashTeam = '';
  }
  const selectedTeam = state.dashTeam;
  const availableLevels = filterOptions.level;
  const availableGenders = filterOptions.gender;

  const filtered = selectedTeam
    ? scoped.filter(m => m.home_team === selectedTeam || m.opponent === selectedTeam)
    : [];

  // Read score & side from selected team's perspective
  const matchView = m => {
    const isAwayTarget = Boolean(selectedTeam && m.opponent === selectedTeam && m.home_team !== selectedTeam);
    return {
      myScore: isAwayTarget ? m.away_score : m.home_score,
      oppScore: isAwayTarget ? m.home_score : m.away_score,
      oppLabel: isAwayTarget ? (m.home_team || 'Home') : m.opponent,
      mySide: isAwayTarget ? 'away' : 'home',
      oppSide: isAwayTarget ? 'home' : 'away',
    };
  };

  const views = filtered.map(m => ({ m, ...matchView(m) }));
  const scoredViews = views.filter(v => v.myScore !== null && v.oppScore !== null);
  const wins = scoredViews.filter(v => Number(v.myScore) > Number(v.oppScore));
  const losses = scoredViews.filter(v => Number(v.myScore) < Number(v.oppScore));

  const totalPts = scoredViews.reduce((a, v) => a + (Number(v.myScore) || 0), 0);
  const totalOppPts = scoredViews.reduce((a, v) => a + (Number(v.oppScore) || 0), 0);
  const avgPts = scoredViews.length ? (totalPts / scoredViews.length).toFixed(1) : '—';
  const avgOpp = scoredViews.length ? (totalOppPts / scoredViews.length).toFixed(1) : '—';
  const avgDiff = scoredViews.length ? _formatSigned((totalPts - totalOppPts) / scoredViews.length) : '—';
  const winRate = scoredViews.length ? `${((wins.length / scoredViews.length) * 100).toFixed(1)}%` : '0.0%';

  // Chronological & Last 5 matches
  const sortedFiltered = [...views].sort((a, b) => new Date(a.m.date || 0) - new Date(b.m.date || 0));
  const last5 = sortedFiltered.slice(-5).reverse();
  const recentForm = last5.map(v => ((Number(v.myScore) || 0) > (Number(v.oppScore) || 0) ? 'W' : 'L')).join('-') || '—';

  // Team advanced metrics + Top 3 Performers
  let offRtg = '—';
  let defRtg = '—';
  let netRtg = '—';
  let fourFactors = [];
  let topPerformers = [];

  if (selectedTeam && filtered.length) {
    const agg = aggregateTeamMatches(filtered, selectedTeam, {
      gsMap: gsByMatch,
      defaultTeamName,
      rosters,
      pmsMap,
    });
    offRtg = agg.adv.offRtg ?? '—';
    defRtg = agg.adv.defRtg ?? '—';
    netRtg = _formatSigned(agg.adv.netRtg);

    const fmtPct = val => (Number.isFinite(Number(val)) ? `${Number(val).toFixed(1)}%` : '—');
    const clampBar = val => (Number.isFinite(Number(val)) ? Math.max(10, Math.min(96, Number(val))) : 0);
    fourFactors = [
      { label: 'eFG%', val: fmtPct(agg.adv.efgPct), opp: fmtPct(agg.advOpp.efgPct), bar: clampBar(agg.adv.efgPct), sub: 'Effective Field Goal %' },
      { label: 'TOV%', val: fmtPct(agg.adv.tovPct), opp: fmtPct(agg.advOpp.tovPct), bar: clampBar(100 - Number(agg.adv.tovPct || 0)), sub: 'Turnover Rate (Lower is Better)' },
      { label: 'ORB%', val: fmtPct(agg.adv.orbPct), opp: fmtPct(agg.advOpp.orbPct), bar: clampBar(agg.adv.orbPct), sub: 'Offensive Rebound %' },
      { label: 'FTR', val: fmtPct(agg.adv.ftRate), opp: fmtPct(agg.advOpp.ftRate), bar: clampBar(Number(agg.adv.ftRate || 0) * 1.6), sub: 'Free Throw Rate (FTA / FGA)' },
    ];

    const playerAgg = aggregatePlayerStats(filtered, {
      gsMap: gsByMatch,
      players,
      rosters,
      pmsMap,
      teamFilter: selectedTeam,
      defaultTeamName,
    }).filter(p => (p.gp || 0) > 0);

    const enrichPlayer = p => {
      const profile = players.find(pl => p.id != null && String(pl.id) === String(p.id))
        || players.find(pl => p.name && pl.name.trim().toLowerCase() === String(p.name).trim().toLowerCase())
        || {};
      const gp = Math.max(1, Number(p.gp) || 1);
      const pct = (m, a) => (a ? `${((m / a) * 100).toFixed(1)}%` : '—');
      return {
        name: p.name || profile.name || `Player #${p.number || '—'}`,
        no: p.number ?? profile.number ?? '—',
        pos: profile.position || profile.pos || '',
        gp,
        effPg: Number(p.effPg ?? ((p.eff || 0) / gp)),
        ppg: Number(p.ppg ?? ((p.pts || 0) / gp)),
        rpg: Number(p.rpg ?? ((p.trb || 0) / gp)),
        apg: Number(p.apg ?? ((p.ast || 0) / gp)),
        orbPg: Number(p.orb || 0) / gp,
        drbPg: Number(p.drb || 0) / gp,
        bpg: Number(p.blk || 0) / gp,
        fgPct: pct(p.fgm, p.fga),
        p3Pct: pct(p.pm3, p.pa3),
        ftPct: pct(p.ftm, p.fta),
      };
    };

    const enriched = playerAgg.map(enrichPlayer);
    const pickBest = key => [...enriched].sort((a, b) => b[key] - a[key])[0];
    const bestEff = pickBest('effPg');
    const bestPts = pickBest('ppg');
    const bestReb = pickBest('rpg');

    topPerformers = [
      bestEff && {
        role: 'Highest EFF / G',
        player: bestEff.name,
        meta: `#${bestEff.no}${bestEff.pos ? ` • ${bestEff.pos}` : ''} • ${bestEff.gp} GP`,
        main: `${bestEff.effPg.toFixed(1)} EFF/G`,
        sub: `${bestEff.ppg.toFixed(1)} PTS • ${bestEff.rpg.toFixed(1)} REB • ${bestEff.apg.toFixed(1)} AST`,
      },
      bestPts && {
        role: 'Top Scorer (PTS / G)',
        player: bestPts.name,
        meta: `#${bestPts.no}${bestPts.pos ? ` • ${bestPts.pos}` : ''} • ${bestPts.gp} GP`,
        main: `${bestPts.ppg.toFixed(1)} PTS/G`,
        sub: `${bestPts.fgPct} FG • ${bestPts.p3Pct} 3P • ${bestPts.ftPct} FT`,
      },
      bestReb && {
        role: 'Top Rebounder (REB / G)',
        player: bestReb.name,
        meta: `#${bestReb.no}${bestReb.pos ? ` • ${bestReb.pos}` : ''} • ${bestReb.gp} GP`,
        main: `${bestReb.rpg.toFixed(1)} REB/G`,
        sub: `${bestReb.orbPg.toFixed(1)} ORB • ${bestReb.drbPg.toFixed(1)} DRB • ${bestReb.bpg.toFixed(1)} BLK`,
      },
    ].filter(Boolean);
  }

  // Count active players belonging to the selected team
  const activePlayers = players.filter(p => p.status === 'active');
  const activeById = new Map(activePlayers.map(p => [p.id, p]));
  const activeByName = new Map();
  for (const p of activePlayers) {
    const k = String(p.name || '').trim().toLowerCase();
    if (k && !activeByName.has(k)) activeByName.set(k, p.id);
  }
  const teamPlayerIds = new Set();
  for (const v of views) {
    const m = v.m;
    const gs = gsByMatch[m.id];
    if (gs && (gs.homeBox?.length || gs.awayBox?.length)) {
      const box = v.mySide === 'away' ? gs.awayBox : gs.homeBox;
      for (const row of (box || [])) {
        const pid = activeByName.get(String(row.name || '').trim().toLowerCase());
        if (pid) teamPlayerIds.add(pid);
      }
    } else {
      for (const r of rosters) {
        if (r.match_id === m.id && r.player_id && activeById.has(r.player_id)) {
          teamPlayerIds.add(r.player_id);
        }
      }
    }
  }
  const teamActivePlayersCount = teamPlayerIds.size;

  const lastBackup = await getSetting('last_backup');
  const displayTitle = selectedTeam || defaultTeamName;
  const hasSecondaryFilters = Boolean(state.dashCompetition || state.dashLevel || state.dashAgeGroup || state.dashYear || state.dashTeam || state.dashGender);
  const netPositive = netRtg !== '—' && parseFloat(netRtg) >= 0;

  const quickActionButtons = `
    <button type="button" class="btn btn-primary w-full justify-start gap-2.5" onclick="navigate('video-analysis')">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3" fill="currentColor"/><path d="M16.24 7.76a6 6 0 010 8.49m-8.48-.01a6 6 0 010-8.49"/></svg>
      <span>Start Live Game</span>
    </button>
    <button type="button" class="btn btn-secondary w-full justify-start gap-2.5" onclick="showNewMatchModal()">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
      <span>Schedule Match</span>
    </button>
    <button type="button" class="btn btn-secondary w-full justify-start gap-2.5" onclick="navigate('matches')">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
      <span>Input Stats Manual</span>
    </button>
    <button type="button" class="btn btn-secondary w-full justify-start gap-2.5" onclick="navigate('players')">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>
      <span>Manage Players</span>
    </button>
    <button type="button" class="btn btn-secondary w-full justify-start gap-2.5" onclick="navigate('export')">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>
      <span>Export PNG / PDF</span>
    </button>`;

  const filterColumnsClass = state.dashLevel === 'Club'
    ? 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5'
    : 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5';

  content.innerHTML = `
  <div class="space-y-4">
    <!-- Hero Header & Integrated Scope Filters -->
    <section class="rounded-2xl border border-slate-800 bg-gradient-to-br from-[#0b1120] via-[#0e1629] to-[#090e1c] p-5 sm:p-6 shadow-xl">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <span class="px-2 py-0.5 rounded-md bg-blue-600/20 border border-blue-500/40 text-blue-400 text-[10px] font-extrabold tracking-wider uppercase">YOUR STATS</span>
            <span class="text-xs font-extrabold tracking-wider uppercase text-slate-300">TEAM OVERVIEW</span>
            ${selectedTeam ? `<span class="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 text-[11px] font-bold">${wins.length}W – ${losses.length}L</span>` : ''}
          </div>
          <h1 class="text-2xl sm:text-3xl font-extrabold text-white tracking-tight mt-1.5">${safeHtml(displayTitle)}</h1>
          <div class="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-1">
            ${selectedTeam ? `
              <span class="font-semibold text-slate-200">${safeHtml(state.dashCompetition || 'All Competitions')}</span>
              <span>•</span>
              <span>${filtered.length} ${filtered.length === 1 ? 'Match' : 'Matches'}</span>
              <span>•</span>
              <span>${teamActivePlayersCount} Active Players</span>
            ` : `
              <span>Select a team below to inspect live KPIs, top performers, four factors &amp; match logs</span>
            `}
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          ${selectedTeam ? `
            <button type="button" class="btn btn-primary btn-sm gap-1.5" onclick="navigate('export')">
              <svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V4"/></svg>
              <span>Export Card</span>
            </button>
          ` : ''}
          ${hasSecondaryFilters ? `
            <button type="button" class="btn btn-secondary btn-sm" onclick="clearDashboardFilters()" title="Reset all filters">Reset Filters</button>
          ` : ''}
        </div>
      </div>

      <!-- Cascading Filter Bar -->
      <div class="${filterColumnsClass} ys-shared-filter-grid mt-4 pt-4 border-t border-slate-800/80">
        <label class="flex flex-col gap-1">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Year</span>
          <select class="form-select w-full" id="dash-year-filter" onchange="changeDashboardFilter('year', this.value)">
            <option value="">All Years</option>
            ${allYears.map(y => `<option value="${y}" ${state.dashYear === y ? 'selected' : ''}>${y}</option>`).join('')}
          </select>
        </label>

        <label class="flex flex-col gap-1">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Competition</span>
          <select class="form-select w-full" id="dash-comp-filter" onchange="changeDashboardFilter('competition', this.value)">
            <option value="">All Competitions</option>
            ${availableCompetitions.map(c => `<option value="${encodeURIComponent(c)}" ${state.dashCompetition === c ? 'selected' : ''}>${safeHtml(c)}</option>`).join('')}
          </select>
        </label>

        <label class="flex flex-col gap-1">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Level</span>
          <select class="form-select w-full" id="dash-level-filter" onchange="changeDashboardFilter('level', this.value)">
            <option value="">All Levels</option>
            ${availableLevels.map(lv => `<option value="${lv}" ${state.dashLevel === lv ? 'selected' : ''}>${lv}</option>`).join('')}
          </select>
        </label>

        ${state.dashLevel === 'Club' ? `
          <label class="flex flex-col gap-1">
            <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Age Group</span>
            <select class="form-select w-full" id="dash-age-filter" onchange="changeDashboardFilter('ageGroup', this.value)">
              <option value="">All U8–U18</option>
              ${BSM_CLUB_AGES.map(age => `<option value="${age}" ${state.dashAgeGroup === age ? 'selected' : ''}>${age}</option>`).join('')}
            </select>
          </label>
        ` : ''}

        <label class="flex flex-col gap-1">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Gender</span>
          <select class="form-select w-full" id="dash-gender-filter" onchange="changeDashboardFilter('gender', this.value)">
            <option value="">All Genders</option>
            ${availableGenders.map(g => `<option value="${safeHtml(g)}" ${state.dashGender === g ? 'selected' : ''}>${g === 'Putra' ? 'Men' : g === 'Putri' ? 'Women' : safeHtml(g)}</option>`).join('')}
          </select>
        </label>

        <label class="flex flex-col gap-1">
          <span class="text-[10px] font-bold uppercase tracking-wider text-blue-400">Team</span>
          <select class="form-select w-full" id="dash-team-filter" onchange="changeDashboardFilter('team', this.value)">
            <option value="" ${!selectedTeam ? 'selected' : ''}>Select Team…</option>
            ${availableTeams.map(tm => `<option value="${encodeURIComponent(tm)}" ${selectedTeam === tm ? 'selected' : ''}>${safeHtml(tm)}</option>`).join('')}
          </select>
        </label>
      </div>
    </section>

    ${!selectedTeam ? `
      <!-- Empty State + One-Tap Team Quick Pick -->
      <section class="rounded-2xl border border-slate-800 bg-[#0b1120] p-6 sm:p-8 text-center">
        <div class="w-12 h-12 rounded-2xl bg-blue-600/15 border border-blue-500/30 text-blue-400 flex items-center justify-center mx-auto mb-3">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 000 18M12 3a14 14 0 010 18"/></svg>
        </div>
        <h2 class="text-base sm:text-lg font-extrabold text-white">Select a Team to View Analytics</h2>
        <p class="text-xs sm:text-sm text-slate-400 max-w-md mx-auto mt-1">
          Choose any team from the filter bar above or tap one of the active teams below to load its season dashboard.
        </p>

        ${quickPickTeams.length ? `
          <div class="mt-5 flex flex-wrap items-center justify-center gap-2">
            ${quickPickTeams.map(([tm, count]) => `
              <button type="button" onclick="changeDashboardFilter('team', '${encodeURIComponent(tm)}')" class="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#131c31] hover:bg-blue-600/20 border border-slate-700 hover:border-blue-500/50 text-xs font-bold text-slate-200 hover:text-white transition cursor-pointer">
                <span>${safeHtml(tm)}</span>
                <span class="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] font-mono text-slate-400">${count} GP</span>
              </button>
            `).join('')}
          </div>
        ` : ''}
      </section>

      <section class="rounded-2xl border border-slate-800 bg-[#0b1120] p-5">
        <div class="text-xs font-bold uppercase tracking-wider text-slate-300 mb-3">Quick Actions</div>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          ${quickActionButtons}
        </div>
      </section>
    ` : `
      <!-- 1. Primary 4 KPI Cards (Matches #export visual style) -->
      <section class="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div class="rounded-xl bg-[#131c31] border border-slate-800 p-4">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Record</div>
          <div class="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-emerald-400 mt-1">${wins.length}–${losses.length}</div>
          <div class="text-xs text-slate-400 mt-1">${winRate} Win (${scoredViews.length} GP)</div>
        </div>

        <div class="rounded-xl bg-[#131c31] border border-slate-800 p-4">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Points Per Game</div>
          <div class="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-white mt-1">${avgPts}</div>
          <div class="text-xs text-slate-400 mt-1">${totalPts} Total Points</div>
        </div>

        <div class="rounded-xl bg-[#131c31] border border-slate-800 p-4">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Opponent PPG</div>
          <div class="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-blue-400 mt-1">${avgOpp}</div>
          <div class="text-xs text-slate-400 mt-1">${totalOppPts} Allowed • Diff ${avgDiff}</div>
        </div>

        <div class="rounded-xl bg-[#131c31] border border-slate-800 p-4">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Net Rating</div>
          <div class="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums ${netPositive ? 'text-amber-400' : 'text-rose-400'} mt-1">${netRtg}</div>
          <div class="text-xs text-slate-400 mt-1">${offRtg} ORtg / ${defRtg} DRtg</div>
        </div>
      </section>

      <!-- 2. Last 5 Matches Strip (Interactive -> Click to open Box Score) -->
      <section class="rounded-2xl border border-slate-800 bg-[#0b1120] p-4 sm:p-5">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div class="flex items-center gap-2">
            <span class="text-xs font-extrabold uppercase tracking-wider text-slate-200">Last 5 Matches</span>
            <span class="text-[11px] text-slate-500 hidden sm:inline">• Tap match to open box score</span>
          </div>
          <span class="text-xs font-mono text-slate-400">Recent Form: <strong class="text-slate-200">${recentForm}</strong></span>
        </div>

        ${last5.length === 0 ? `
          <div class="text-xs text-slate-400 text-center py-6">No completed matches found for the selected filter.</div>
        ` : `
          <div class="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
            ${last5.map(v => {
    const m = v.m;
    const win = (Number(v.myScore) || 0) > (Number(v.oppScore) || 0);
    const dateLabel = m.date && !Number.isNaN(Date.parse(m.date))
      ? new Date(m.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
      : '—';
    return `
                <button type="button" onclick="openBoxScore('${m.id}')" class="rounded-xl bg-[#131c31] border border-slate-800 hover:border-blue-500/60 p-3 flex sm:flex-col items-center sm:items-stretch justify-between gap-2 text-left transition cursor-pointer">
                  <div class="flex items-center justify-between gap-2">
                    <span class="px-2 py-0.5 rounded text-[10px] font-extrabold ${win ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'}">${win ? 'W' : 'L'}</span>
                    <span class="text-[11px] font-mono text-slate-400">${dateLabel}</span>
                  </div>
                  <div class="text-xs font-semibold text-slate-200 truncate" title="${safeHtml(v.oppLabel)}">${safeHtml(v.oppLabel)}</div>
                  <div class="text-sm font-extrabold font-mono tabular-nums text-white">${v.myScore ?? '—'} - ${v.oppScore ?? '—'}</div>
                </button>
              `;
  }).join('')}
          </div>
        `}
      </section>

      <!-- 3. Top 3 Performers -->
      ${topPerformers.length ? `
        <section class="rounded-2xl border border-slate-800 bg-[#0b1120] p-4 sm:p-5">
          <div class="flex items-center justify-between mb-3">
            <span class="text-xs font-extrabold uppercase tracking-wider text-slate-200">Top 3 Performers</span>
            <button type="button" onclick="navigate('player-analytics')" class="text-xs font-semibold text-blue-400 hover:text-blue-300 cursor-pointer">Full Player Stats →</button>
          </div>
          <div class="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            ${topPerformers.map(p => `
              <div class="rounded-xl bg-[#131c31] border border-slate-800 p-4">
                <div class="text-[10px] font-extrabold uppercase tracking-wider text-blue-400">${safeHtml(p.role)}</div>
                <div class="text-base font-bold text-white mt-1 truncate" title="${safeHtml(p.player)}">${safeHtml(p.player)}</div>
                <div class="text-xs font-mono text-slate-400">${safeHtml(p.meta)}</div>
                <div class="text-xl font-extrabold font-mono tabular-nums text-emerald-400 mt-3">${safeHtml(p.main)}</div>
                <div class="text-xs font-mono text-slate-300 mt-0.5">${safeHtml(p.sub)}</div>
              </div>
            `).join('')}
          </div>
        </section>
      ` : ''}

      <!-- 4. FIBA Four Factors Snapshot -->
      ${fourFactors.length ? `
        <section class="rounded-2xl border border-slate-800 bg-[#0b1120] p-4 sm:p-5">
          <div class="flex items-center justify-between mb-3">
            <span class="text-xs font-extrabold uppercase tracking-wider text-slate-200">FIBA Four Factors</span>
            <button type="button" onclick="navigate('team-analytics')" class="text-xs font-semibold text-blue-400 hover:text-blue-300 cursor-pointer">Deep Team Analytics →</button>
          </div>
          <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
            ${fourFactors.map(f => `
              <div class="rounded-xl bg-[#131c31] border border-slate-800 p-3.5">
                <div class="flex items-center justify-between">
                  <span class="text-xs font-extrabold text-blue-400">${safeHtml(f.label)}</span>
                  <span class="text-[11px] font-mono text-slate-400">Opp ${safeHtml(f.opp)}</span>
                </div>
                <div class="text-2xl font-extrabold font-mono tabular-nums text-white mt-1">${safeHtml(f.val)}</div>
                <div class="w-full h-1.5 rounded-full bg-slate-800 mt-2 overflow-hidden">
                  <div class="h-full rounded-full bg-blue-600" style="width:${f.bar}%"></div>
                </div>
                <div class="text-[11px] text-slate-400 mt-1.5">${safeHtml(f.sub)}</div>
              </div>
            `).join('')}
          </div>
        </section>
      ` : ''}

      <!-- 5. Tournament / Match Log Recap + Quick Actions -->
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <section class="lg:col-span-2 rounded-2xl border border-slate-800 bg-[#0b1120] p-4 sm:p-5">
          <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <div class="text-xs font-extrabold uppercase tracking-wider text-slate-200">Match Log &amp; Margin Recap</div>
              <div class="text-xs text-slate-400 mt-0.5">${safeHtml(selectedTeam)}${state.dashCompetition ? ` • ${safeHtml(state.dashCompetition)}` : ''} • ${sortedFiltered.length} ${sortedFiltered.length === 1 ? 'Match' : 'Matches'}</div>
            </div>
            <div class="text-right">
              <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400">${losses.length === 0 && wins.length > 0 ? 'UNDEFEATED' : `WIN RATE ${winRate}`}</div>
              <div class="text-lg font-extrabold font-mono text-blue-400">${wins.length}–${losses.length}</div>
            </div>
          </div>

          ${sortedFiltered.length ? (() => {
      const maxAbsMargin = Math.max(10, ...sortedFiltered.map(v => Math.abs((Number(v.myScore) || 0) - (Number(v.oppScore) || 0))));
      return `
              <div class="flex flex-col gap-2">
                ${sortedFiltered.map((v, idx) => {
        const m = v.m;
        const diff = (Number(v.myScore) || 0) - (Number(v.oppScore) || 0);
        const win = diff > 0;
        const barPct = Math.max(5, Math.min(100, (Math.abs(diff) / maxAbsMargin) * 100));
        const gameTag = m.round_label || `G${idx + 1}`;
        const compLabel = metaByMatch[m.id]?.competition || m.competition;
        return `
                    <button type="button" onclick="openBoxScore('${m.id}')" class="grid grid-cols-[46px_minmax(110px,1.4fr)_72px_minmax(60px,1fr)_64px] items-center gap-2.5 w-full text-left px-3 py-2.5 rounded-xl bg-[#131c31] border border-slate-800 hover:border-blue-500/60 transition cursor-pointer">
                      <span class="text-[11px] font-extrabold font-mono text-blue-400 bg-blue-500/15 px-1.5 py-0.5 rounded text-center truncate">${safeHtml(gameTag)}</span>
                      <div class="min-w-0">
                        <div class="text-xs sm:text-sm font-bold text-white truncate">${safeHtml(v.oppLabel)}</div>
                        <div class="text-[11px] text-slate-400 truncate">${m.date ? m.date.split('T')[0] : ''}${compLabel ? ` • ${safeHtml(compLabel)}` : ''}</div>
                      </div>
                      <div class="text-xs sm:text-sm font-extrabold font-mono tabular-nums text-center text-slate-100 whitespace-nowrap">${v.myScore ?? '—'}–${v.oppScore ?? '—'}</div>
                      <div class="h-2 bg-slate-800 rounded-full overflow-hidden">
                        <div class="h-full rounded-full ${win ? 'bg-emerald-500' : 'bg-rose-500'}" style="width:${barPct.toFixed(1)}%"></div>
                      </div>
                      <span class="text-xs font-extrabold font-mono tabular-nums text-right whitespace-nowrap ${win ? 'text-emerald-400' : 'text-rose-400'}">${win ? 'W' : 'L'} ${diff > 0 ? `+${diff}` : diff}</span>
                    </button>
                  `;
      }).join('')}
              </div>
            `;
    })() : '<div class="text-xs text-slate-400 text-center py-6">No matches recorded.</div>'}
        </section>

        <div class="flex flex-col gap-4">
          <section class="rounded-2xl border border-slate-800 bg-[#0b1120] p-4 sm:p-5">
            <div class="text-xs font-extrabold uppercase tracking-wider text-slate-200 mb-3">Quick Actions</div>
            <div class="flex flex-col gap-2">
              ${quickActionButtons}
            </div>
          </section>

          <section class="rounded-2xl border border-slate-800 bg-[#0b1120] p-4 sm:p-5">
            <div class="flex items-center justify-between mb-3">
              <span class="text-xs font-extrabold uppercase tracking-wider text-slate-200">System Status</span>
              <span class="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 text-[10px] font-bold uppercase">Operational</span>
            </div>
            <div class="space-y-2.5 text-xs">
              <div class="flex items-center justify-between">
                <span class="text-slate-400">Database</span>
                <span class="font-semibold text-slate-200">IndexedDB (Persistent)</span>
              </div>
              <div class="flex items-center justify-between">
                <span class="text-slate-400">Last Backup</span>
                <span class="font-mono text-slate-200">${lastBackup ? new Date(lastBackup).toLocaleDateString() : 'Never'}</span>
              </div>
              <div class="flex items-center justify-between">
                <span class="text-slate-400">Roster Pool</span>
                <span class="font-mono text-slate-200">${players.length} (${activePlayers.length} active)</span>
              </div>
            </div>
          </section>
        </div>
      </div>
    `}
  </div>`;
}

Object.assign(window, {
  changeDashboardFilter,
  clearDashboardFilters,
  _inferMatchAgeGroup,
  renderDashboard,
});
export { renderDashboard };
