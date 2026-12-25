import { state } from '../../shared/config/state.js';
import {
  BSM_LEVELS,
  BSM_CLUB_AGES,
  isMixGenderAllowed,
  normalizeGenderForLevel,
} from '../../shared/config/constants.js';
import {
  loadMatchMetaMap,
  filterMatchesByScope,
  aggregatePlayerStats,
} from '../../shared/utils/match-utils.js';
import { computeScheduleCounts } from '../sync-export/competition-sync.js';
import {
  iconCalendar,
  iconCheck,
  iconClock,
  iconFlame,
  iconSync,
  iconTrophy,
} from '../../shared/ui/icons.js';
import { UI_FIELD_CLS, uiBadge } from '../../shared/ui/ui.js';

// ============================================================
// COMPETITIONS — Ongoing sync, FIBA standings & tournament leaders
// ============================================================

const _runtime = {
  syncingCompId: null,
  syncingAll: false,
};

export const LEADER_CATEGORIES = [
  { id: 'pts', label: 'PTS', title: 'Points', key: 'ppg', fmt: p => p.ppg.toFixed(1) },
  { id: 'reb', label: 'REB', title: 'Rebounds', key: 'rpg', fmt: p => p.rpg.toFixed(1) },
  { id: 'ast', label: 'AST', title: 'Assists', key: 'apg', fmt: p => p.apg.toFixed(1) },
  { id: 'stl', label: 'STL', title: 'Steals', key: 'spg', fmt: p => p.spg.toFixed(1) },
  { id: 'blk', label: 'BLK', title: 'Blocks', key: 'bpg', fmt: p => p.bpg.toFixed(1) },
  { id: 'eff', label: 'EFF', title: 'Efficiency', key: 'effPg', fmt: p => p.effPg.toFixed(1) },
];

function _esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function _enc(s) {
  return encodeURIComponent(String(s ?? '')).replace(/'/g, '%27');
}

function _dateValue(value) {
  const ts = Date.parse(value || '');
  return Number.isFinite(ts) ? ts : null;
}

export function getCompetitionFilterOptions(level = '') {
  return {
    showAgeGroup: level === 'Club',
    genders: isMixGenderAllowed(level) ? ['Putra', 'Putri', 'MIX'] : ['Putra', 'Putri'],
  };
}

export function applyCompetitionFilterChange(filters = {}, field, value) {
  const next = { ...filters, [field]: value };
  if (field === 'level') {
    if (value !== 'Club') next.ageGroup = '';
    next.gender = normalizeGenderForLevel(value, next.gender);
  }
  if (field === 'ageGroup' && next.level !== 'Club') next.ageGroup = '';
  return next;
}

function _competitionYear(comp) {
  if (comp?.year) return String(comp.year);
  const times = (comp?.matches || []).map(m => _dateValue(m.dateIso || m.date)).filter(v => v != null);
  if (!times.length) return '';
  return String(new Date(Math.max(...times)).getFullYear());
}

export function filterCompetitions(competitions = [], filters = {}) {
  return competitions.filter(comp => {
    if (filters.status && (comp.status || 'ongoing') !== filters.status) return false;
    if (filters.year && _competitionYear(comp) !== String(filters.year)) return false;
    if (filters.competition && comp.name !== filters.competition) return false;
    if (filters.level && (comp.level || '') !== filters.level) return false;
    if (filters.level === 'Club' && filters.ageGroup && (comp.ageGroup || '') !== filters.ageGroup) return false;
    if (filters.gender && (comp.gender || '') !== filters.gender) return false;
    return true;
  });
}

function _emptyStandingRow(team) {
  return { team, gp: 0, w: 0, l: 0, pf: 0, pa: 0 };
}

// FIBA classification for the teams tied on classification points:
// 1) win/loss record in the games between them,
// 2) point difference in those games,
// 3) points scored in those games.
function _miniTable(results, teams) {
  const groupTeams = new Set(teams);
  const stats = new Map(teams.map(team => [team, { w: 0, l: 0, pf: 0, pa: 0 }]));
  for (const r of results) {
    if (!groupTeams.has(r.home) || !groupTeams.has(r.away)) continue;
    const home = stats.get(r.home);
    const away = stats.get(r.away);
    home.pf += r.homeScore;
    home.pa += r.awayScore;
    away.pf += r.awayScore;
    away.pa += r.homeScore;
    if (r.homeScore > r.awayScore) {
      home.w += 1;
      away.l += 1;
    } else if (r.awayScore > r.homeScore) {
      away.w += 1;
      home.l += 1;
    }
  }
  return stats;
}

export function computeCompetitionStandings(matches = []) {
  const table = new Map();
  const results = [];
  const ensure = team => {
    if (!table.has(team)) table.set(team, _emptyStandingRow(team));
    return table.get(team);
  };

  for (const m of matches) {
    if (m.status !== 'completed' && m.status !== 'archived') continue;
    const homeScore = Number(m.home_score);
    const awayScore = Number(m.away_score);
    if (!Number.isFinite(homeScore) || !Number.isFinite(awayScore)) continue;
    const homeName = m.home_team || 'Home';
    const awayName = m.opponent || 'Away';
    if (homeName === awayName) continue;

    const home = ensure(homeName);
    const away = ensure(awayName);
    home.gp += 1;
    away.gp += 1;
    home.pf += homeScore;
    home.pa += awayScore;
    away.pf += awayScore;
    away.pa += homeScore;
    if (homeScore > awayScore) {
      home.w += 1;
      away.l += 1;
    } else if (awayScore > homeScore) {
      away.w += 1;
      home.l += 1;
    }
    results.push({ home: homeName, away: awayName, homeScore, awayScore });
  }

  const rows = [...table.values()]
    .map(row => ({
      ...row,
      pts: 2 * row.w + row.l,
      diff: row.pf - row.pa,
    }))
    .sort((a, b) => b.pts - a.pts || a.team.localeCompare(b.team));

  const ranked = [];
  let index = 0;
  while (index < rows.length) {
    let end = index + 1;
    while (end < rows.length && rows[end].pts === rows[index].pts) end += 1;
    const tied = rows.slice(index, end);
    if (tied.length > 1) {
      const mini = _miniTable(results, tied.map(row => row.team));
      tied.sort((a, b) => {
        const ma = mini.get(a.team);
        const mb = mini.get(b.team);
        return mb.w - ma.w
          || (mb.pf - mb.pa) - (ma.pf - ma.pa)
          || mb.pf - ma.pf
          || b.diff - a.diff
          || b.pf - a.pf
          || a.team.localeCompare(b.team);
      });
    }
    ranked.push(...tied);
    index = end;
  }

  return ranked.map((row, i) => ({ ...row, rank: i + 1 }));
}

export function buildCompetitionLeaders(playersAgg = [], { minGp = 1, limit = 5 } = {}) {
  const eligible = playersAgg.filter(p => (p.gp || 0) >= minGp);
  return LEADER_CATEGORIES.map(category => {
    const rows = [...eligible]
      .sort((a, b) => (
        (b[category.key] || 0) - (a[category.key] || 0)
        || (b.gp || 0) - (a.gp || 0)
        || a.name.localeCompare(b.name)
      ))
      .slice(0, limit)
      .map(p => ({ ...p, valueText: category.fmt(p) }));
    return { ...category, rows };
  });
}

function _readFilters() {
  return {
    year: state.competitionsYear || '',
    competition: state.competitionsCompetition || '',
    level: state.competitionsLevel || '',
    ageGroup: state.competitionsAgeGroup || '',
    gender: state.competitionsGender || '',
  };
}

function _writeFilters(filters) {
  state.competitionsYear = filters.year || '';
  state.competitionsCompetition = filters.competition || '';
  state.competitionsLevel = filters.level || '';
  state.competitionsAgeGroup = filters.ageGroup || '';
  state.competitionsGender = filters.gender || '';
}

export function setCompetitionFilter(field, value) {
  const next = applyCompetitionFilterChange(_readFilters(), field, value);
  _writeFilters(next);
  return renderCompetitions();
}

export function setCompetitionMinGp(value) {
  const n = parseInt(value, 10);
  state.competitionsMinGp = Number.isFinite(n) && n > 0 ? n : 1;
  return renderCompetitions();
}

function _formatSynced(value) {
  const ts = _dateValue(value);
  if (ts == null) return 'Never synced';
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (diffMin < 1) return 'Synced just now';
  if (diffMin < 60) return `${diffMin} min ago`;
  if (diffMin < 1440) return `${Math.floor(diffMin / 60)} hr ago`;
  return `${Math.floor(diffMin / 1440)} days ago`;
}

function _formatMatchDate(value) {
  const ts = _dateValue(value);
  if (ts == null) return '—';
  return new Date(ts).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function _scopeMatches(matches, metaByMatch, filters) {
  return filterMatchesByScope(matches, metaByMatch, {
    year: filters.year,
    competition: filters.competition,
    level: filters.level,
    ageGroup: filters.ageGroup,
    gender: filters.gender,
  });
}

function _renderFilterBar(years, competitions, filters, ongoingCount, matchCount) {
  const options = getCompetitionFilterOptions(filters.level);
  const filterColumnsClass = options.showAgeGroup
    ? 'mt-3 pt-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3 border-t border-border-subtle/80'
    : 'mt-3 pt-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-3 border-t border-border-subtle/80';
  return `
  <section class="p-4 sm:px-5 sm:py-4 border border-border-subtle rounded-xl bg-surface">
    <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div>
        <div class="flex flex-wrap items-center gap-2">
          <span class="rounded-md bg-brand/20 border border-brand/40 text-brand-light text-[10px] font-extrabold tracking-wider uppercase px-2 py-0.5">YOUR STATS</span>
          <span class="text-xs font-extrabold tracking-wider uppercase text-slate-300">LIVE COMPETITIONS</span>
        </div>
        <h1 class="mt-1 text-lg sm:text-xl font-extrabold text-white tracking-tight">Competition Center</h1>
        <div class="mt-0.5 text-xs text-slate-400">Track schedules, standings and player leaders</div>
      </div>
      <div class="flex flex-wrap items-center gap-3">
        <span class="text-xs text-slate-400 tabular-nums">${ongoingCount} ongoing · ${matchCount} matches in scope</span>
        <button type="button" class="inline-flex items-center justify-center font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed bg-brand hover:bg-blue-500 text-white border border-transparent px-3 py-1.5 text-xs gap-1.5 rounded-lg" onclick="syncAllOngoingCompetitions()"
          ${_runtime.syncingAll ? 'disabled' : ''}>
          ${_runtime.syncingAll ? `${iconClock(14)} Syncing All…` : `${iconSync(14)} Sync All Ongoing`}
        </button>
      </div>
    </div>
    <div class="${filterColumnsClass}">
      <label class="flex flex-col gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Year</span>
        <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="setCompetitionFilter('year', this.value)" aria-label="Year">
        <option value="">All Years</option>
        ${years.map(y => `<option value="${_esc(y)}" ${filters.year === y ? 'selected' : ''}>${_esc(y)}</option>`).join('')}
        </select>
      </label>
      <label class="flex flex-col gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Competition</span>
        <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="setCompetitionFilter('competition', this.value)" aria-label="Competition">
        <option value="">All Competitions</option>
        ${competitions.map(c => `<option value="${_esc(c)}" ${filters.competition === c ? 'selected' : ''}>${_esc(c)}</option>`).join('')}
        </select>
      </label>
      <label class="flex flex-col gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Level</span>
        <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="setCompetitionFilter('level', this.value)" aria-label="Level">
        <option value="">All Levels</option>
        ${BSM_LEVELS.map(lv => `<option value="${_esc(lv)}" ${filters.level === lv ? 'selected' : ''}>${_esc(lv)}</option>`).join('')}
        </select>
      </label>
      ${options.showAgeGroup ? `
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Age Group</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="setCompetitionFilter('ageGroup', this.value)" aria-label="Age Group">
          <option value="">All U8–U18</option>
          ${BSM_CLUB_AGES.map(age => `<option value="${_esc(age)}" ${filters.ageGroup === age ? 'selected' : ''}>${_esc(age)}</option>`).join('')}
          </select>
        </label>` : ''}
      <label class="flex flex-col gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Gender</span>
        <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="setCompetitionFilter('gender', this.value)" aria-label="Gender">
        <option value="">All Genders</option>
        <option value="Putra" ${filters.gender === 'Putra' ? 'selected' : ''}>Men</option>
        <option value="Putri" ${filters.gender === 'Putri' ? 'selected' : ''}>Women</option>
        ${options.genders.includes('MIX') ? `<option value="MIX" ${filters.gender === 'MIX' ? 'selected' : ''}>MIX</option>` : ''}
        </select>
      </label>
    </div>
  </section>`;
}

function _renderOngoingCards(competitions) {
  if (!competitions.length) {
    return `
    <div class="rounded-2xl border border-border-subtle bg-surface px-6 py-11 text-center flex flex-col items-center justify-center">
      <div class="mb-2 text-brand-light">${iconTrophy(28)}</div>
      <div class="text-base font-bold text-slate-100">No ongoing competitions</div>
      <div class="mt-1 text-[13px] text-slate-400">Add a competition from the Sync Competitions page to start tracking its schedule.</div>
    </div>`;
  }

  return `<div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
    ${competitions.map(comp => {
      const counts = computeScheduleCounts(comp.matches || []);
      const total = counts.total || comp.totalMatches || 0;
      const completed = counts.total ? counts.completed : (comp.completedMatches || 0);
      const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
      const isSyncing = _runtime.syncingCompId === comp.id;
      const disabled = isSyncing || _runtime.syncingAll || _runtime.syncingCompId != null;
      return `
      <div class="rounded-2xl border border-border-subtle bg-surface px-4 py-3.5">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="text-sm font-bold text-slate-100 truncate">${_esc(comp.name || comp.compId)}</div>
            <div class="mt-0.5 text-[11px] text-slate-400">
              ${_esc([comp.level, comp.ageGroup, comp.gender, comp.year].filter(Boolean).join(' · ') || 'No metadata')}
            </div>
          </div>
          ${uiBadge('Ongoing', { tone: 'brand', className: 'shrink-0' })}
        </div>
        <div class="mt-3 flex items-baseline justify-between">
          <span class="text-xs text-slate-400">Match progress</span>
          <span class="text-[13px] font-bold text-slate-100 tabular-nums">${completed}/${total} completed</span>
        </div>
        <div class="h-1.5 w-full rounded-full bg-elevated overflow-hidden my-2">
          <div class="h-full rounded-full bg-brand transition-all" style="width:${pct}%"></div>
        </div>
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <span class="inline-flex items-center gap-1 text-[11px] text-slate-400">${iconClock(12)} ${_esc(_formatSynced(comp.lastSyncedAt || comp.lastCheckedAt))}</span>
          <button type="button" class="inline-flex items-center justify-center font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed px-2.5 py-1 text-xs gap-1.5 rounded-md ${isSyncing ? 'bg-elevated hover:bg-slate-800 text-slate-100 border border-border-subtle' : 'bg-brand hover:bg-blue-500 text-white border border-transparent'}"
            onclick="syncCompetitionNow('${_esc(comp.id)}')" ${disabled ? 'disabled' : ''}>
            ${isSyncing ? `${iconClock(13)} Syncing…` : `${iconSync(13)} Sync Now`}
          </button>
        </div>
      </div>`;
    }).join('')}
  </div>`;
}

function _renderScheduleSection(competitions) {
  const upcoming = [];
  const recent = [];
  for (const comp of competitions) {
    for (const m of comp.matches || []) {
      const row = { ...m, compName: comp.name || comp.compId };
      if (m.status === 'scheduled' || m.status === 'live') upcoming.push(row);
      else if (m.status === 'completed') recent.push(row);
    }
  }
  upcoming.sort((a, b) => {
    if ((a.status === 'live') !== (b.status === 'live')) return a.status === 'live' ? -1 : 1;
    return (_dateValue(a.dateIso) ?? Infinity) - (_dateValue(b.dateIso) ?? Infinity);
  });
  recent.sort((a, b) => (_dateValue(b.dateIso) ?? 0) - (_dateValue(a.dateIso) ?? 0));

  const renderRows = (rows, emptyText) => {
    if (!rows.length) return `<div class="py-2.5 text-[13px] text-slate-400">${emptyText}</div>`;
    return `
    <div class="overflow-x-auto rounded-[10px] border border-border-subtle bg-surface"><table class="w-full border-collapse text-xs tabular-nums">
      <thead><tr class="border-b border-border-subtle text-left text-[10.5px] uppercase tracking-wider text-slate-400"><th class="py-2 pr-3">Date</th><th class="py-2 px-3">Competition</th><th class="py-2 px-3">Home</th><th class="py-2 px-3 text-right">Score</th><th class="py-2 px-3">Away</th><th class="py-2 pl-3">Status</th></tr></thead>
      <tbody>
        ${rows.slice(0, 8).map(m => `
          <tr class="border-b border-border-subtle/60 hover:bg-elevated/40">
            <td class="py-2 pr-3 text-slate-400 whitespace-nowrap">${_esc(_formatMatchDate(m.dateIso))}</td>
            <td class="py-2 px-3 text-slate-400">${_esc(m.compName)}</td>
            <td class="py-2 px-3 font-semibold text-slate-100">${_esc(m.homeName || 'Home')}</td>
            <td class="py-2 px-3 text-right font-bold font-mono text-white whitespace-nowrap">${m.homeScore ?? '—'} – ${m.awayScore ?? '—'}</td>
            <td class="py-2 px-3 font-semibold text-slate-100">${_esc(m.awayName || 'Away')}</td>
            <td class="py-2 pl-3">${uiBadge(m.status, { tone: m.status === 'completed' ? 'success' : m.status === 'live' ? 'danger' : 'brand' })}</td>
          </tr>`).join('')}
      </tbody>
    </table></div>`;
  };

  return `
  <div class="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
    <div class="mb-3 flex items-center justify-between gap-2">
      <span class="inline-flex items-center gap-2 text-sm font-extrabold text-white">${iconCalendar(16)} Upcoming &amp; Live Matches</span>
      ${uiBadge(String(upcoming.length), { tone: 'brand' })}
    </div>
    ${renderRows(upcoming, 'No scheduled matches for this filter.')}
  </div>
  <div class="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
    <div class="mb-3 flex items-center justify-between gap-2">
      <span class="inline-flex items-center gap-2 text-sm font-extrabold text-white">${iconCheck(16)} Recent Results</span>
      ${uiBadge(String(recent.length), { tone: 'success' })}
    </div>
    ${renderRows(recent, 'No completed matches for this filter.')}
  </div>`;
}

export function groupMatchesByCompetition(matches = [], metaByMatch = {}) {
  const groups = new Map();
  for (const m of matches) {
    const meta = metaByMatch?.[m.id] || {};
    const competition = meta.competition || m.competition || 'Other';
    const level = meta.level || '';
    const gender = meta.gender || '';
    // U8–U18 only distinguishes Club competitions.
    const ageGroup = level === 'Club' ? (meta.ageGroup || '') : '';
    const year = meta.year || '';
    const key = [year, competition, level, gender, ageGroup].join('|');
    if (!groups.has(key)) {
      groups.set(key, { key, competition, level, gender, ageGroup, year, matches: [] });
    }
    groups.get(key).matches.push(m);
  }
  return [...groups.values()].sort((a, b) => (
    a.competition.localeCompare(b.competition)
    || a.level.localeCompare(b.level)
    || a.gender.localeCompare(b.gender)
    || a.ageGroup.localeCompare(b.ageGroup)
    || a.year.localeCompare(b.year)
  ));
}

export function competitionGroupLabel(group) {
  const meta = [group?.level, group?.gender, group?.ageGroup].filter(Boolean);
  const name = group?.competition || 'Other';
  return meta.length ? `${name} — ${meta.join(' · ')}` : name;
}

function _renderStandings(matches, metaByMatch) {
  const groups = groupMatchesByCompetition(matches, metaByMatch)
    .map(group => ({ ...group, standings: computeCompetitionStandings(group.matches) }))
    .filter(group => group.standings.length > 0);

  if (!groups.length) {
    return `
    <div class="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
      <div class="mb-3 flex items-center justify-between gap-2">
        <span class="inline-flex items-center gap-2 text-sm font-extrabold text-white">${iconTrophy(16)} Team Standings</span>
      </div>
      <div class="py-7 px-5 text-center">
        <div class="text-sm font-bold text-slate-200">No game results yet</div>
        <div class="mt-1 text-[13px] text-slate-400">Standings appear once a completed match has a score.</div>
      </div>
    </div>`;
  }

  const showYear = new Set(groups.map(group => group.year).filter(Boolean)).size > 1;

  return groups.map(group => `
  <div class="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
    <div class="mb-3 flex items-center justify-between gap-2">
      <span class="inline-flex items-center gap-2 text-sm font-extrabold text-white">${iconTrophy(16)} ${_esc(competitionGroupLabel(group))}${showYear && group.year ? ` · ${_esc(group.year)}` : ''}</span>
    </div>
    <div class="overflow-x-auto rounded-[10px] border border-border-subtle bg-surface"><table class="w-full border-collapse text-xs tabular-nums">
      <thead><tr class="border-b border-border-subtle text-left text-[10.5px] uppercase tracking-wider text-slate-400"><th class="py-2 pr-2">Rank</th><th class="py-2 px-3">Team</th><th class="py-2 px-2 text-right">GP</th><th class="py-2 px-2 text-right">W</th><th class="py-2 px-2 text-right">L</th><th class="py-2 px-2 text-right">PTS</th><th class="py-2 px-2 text-right">PF</th><th class="py-2 px-2 text-right">PA</th><th class="py-2 pl-2 text-right">+/-</th></tr></thead>
      <tbody>
        ${group.standings.map(row => `
          <tr class="border-b border-border-subtle/60 hover:bg-elevated/40">
            <td class="py-2 pr-2 font-bold ${row.rank <= 3 ? 'text-brand-light' : 'text-slate-400'}">${row.rank}</td>
            <td class="py-2 px-3 font-semibold text-slate-100">${_esc(row.team)}</td>
            <td class="py-2 px-2 text-right font-mono">${row.gp}</td>
            <td class="py-2 px-2 text-right font-mono">${row.w}</td>
            <td class="py-2 px-2 text-right font-mono">${row.l}</td>
            <td class="py-2 px-2 text-right font-mono font-bold text-white">${row.pts}</td>
            <td class="py-2 px-2 text-right font-mono">${row.pf}</td>
            <td class="py-2 px-2 text-right font-mono">${row.pa}</td>
            <td class="py-2 pl-2 text-right font-mono font-bold ${row.diff > 0 ? 'text-emerald-400' : row.diff < 0 ? 'text-rose-400' : 'text-slate-400'}">${row.diff > 0 ? '+' : ''}${row.diff}</td>
          </tr>`).join('')}
      </tbody>
    </table></div>
  </div>`).join('');
}

function _renderLeaders(playersAgg) {
  const maxGp = playersAgg.reduce((max, p) => Math.max(max, p.gp || 0), 0);
  const selectedMin = Math.max(1, parseInt(state.competitionsMinGp, 10) || 1);
  const minGp = Math.min(selectedMin, Math.max(1, maxGp));
  const groups = buildCompetitionLeaders(playersAgg, { minGp });
  const gpOptions = [...new Set([1, 2, 3, 5, 10].filter(n => n <= Math.max(1, maxGp)))];
  if (!gpOptions.includes(minGp)) gpOptions.push(minGp);
  gpOptions.sort((a, b) => a - b);

  const hasRows = groups.some(group => group.rows.length > 0);

  return `
  <div class="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
    <div class="mb-3 flex flex-wrap items-center justify-between gap-2.5">
      <span class="inline-flex items-center gap-2 text-sm font-extrabold text-white">${iconFlame(16)} Top Performances</span>
      <div class="flex items-center gap-2">
        <label class="text-xs text-slate-400">Min. games</label>
        <select class="${UI_FIELD_CLS} !w-auto min-w-[90px] !min-h-0 h-8 !px-2.5 text-xs rounded-lg" onchange="setCompetitionMinGp(this.value)" aria-label="Minimum games played">
          ${gpOptions.map(n => `<option value="${n}" ${n === minGp ? 'selected' : ''}>${n} GP</option>`).join('')}
        </select>
      </div>
    </div>
    ${hasRows ? `
      <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        ${groups.map(group => `
          <div class="rounded-xl border border-border-subtle bg-elevated px-3.5 py-3 min-w-0 overflow-hidden">
            <div class="mb-2 flex items-center justify-between gap-2">
              ${uiBadge(group.label, { tone: 'brand' })}
              <span class="text-[11px] text-slate-400 whitespace-nowrap">${group.title} / game</span>
            </div>
            ${group.rows.length ? group.rows.map((p, idx) => `
              <div class="flex items-baseline gap-2 py-1 ${idx === 0 ? '' : 'border-t border-border-subtle/70'}">
                <span class="w-4 text-[11px] text-slate-400 shrink-0 tabular-nums">${idx + 1}</span>
                <span class="flex-1 min-w-0 overflow-hidden">
                  <button type="button" onclick="openCompetitionPlayerReport('${_enc(p.name)}', '${_enc(p.team || '')}')"
                    class="block max-w-full bg-transparent border-0 p-0 text-brand-light font-semibold text-[13px] cursor-pointer text-left underline decoration-brand-light/35 underline-offset-[3px] truncate hover:text-white">${_esc(p.name)}</button>
                  <span class="block text-[10px] text-slate-400 truncate">${_esc(p.team || '—')} · ${p.gp} GP</span>
                </span>
                <span class="text-sm font-bold text-white tabular-nums shrink-0 font-mono">${p.valueText}</span>
              </div>`).join('') : `<div class="py-1.5 text-xs text-slate-400">No qualified players.</div>`}
          </div>`).join('')}
      </div>` : `
      <div class="py-7 px-5 text-center">
        <div class="text-sm font-bold text-slate-200">No Top Performer data yet</div>
        <div class="mt-1 text-[13px] text-slate-400">Sync competition box scores or lower the minimum games to see leaders.</div>
      </div>`}
  </div>`;
}

function _syncAllOngoing() {
  return import('../sync-export/sync/index.js').then(m => m.syncOngoingCompetitions());
}

async function syncAllOngoingCompetitions() {
  if (_runtime.syncingAll || _runtime.syncingCompId != null) return;
  _runtime.syncingAll = true;
  await renderCompetitions();
  try {
    await _syncAllOngoing();
  } catch (err) {
    console.error('[BSM] Sync all ongoing failed:', err);
    toast('Failed to sync all competitions: ' + (err?.message || err), 'error');
  } finally {
    _runtime.syncingAll = false;
    await renderCompetitions();
  }
}

async function syncCompetitionNow(compId) {
  if (_runtime.syncingCompId != null || _runtime.syncingAll) return;
  _runtime.syncingCompId = compId;
  await renderCompetitions();
  try {
    const mod = await import('../sync-export/sync/index.js');
    const res = await mod.syncCompetitionNow(compId);
    if (res?.skipped === 'offline') {
      toast('Device is offline', 'error');
    } else if (res?.skipped === 'busy') {
      toast('Another sync is already running', 'info');
    } else if (res?.skipped === 'not_found') {
      toast('Competition not found', 'error');
    } else if (res?.synced > 0) {
      toast(`${res.comp?.name || 'Competition'}: ${res.synced} match(es) synced`, 'success');
    } else if (res?.autoCompleted) {
      toast(`${res.comp?.name || 'Competition'} auto-completed`, 'success');
    } else if ((res?.newScheduleMatches || 0) + (res?.updatedScheduleMatches || 0) > 0) {
      toast(`${res.comp?.name || 'Competition'} schedule updated`, 'success');
    } else {
      toast('Competition is already up to date', 'info');
    }
  } catch (err) {
    console.error('[BSM] Sync competition failed:', err);
    toast('Competition sync failed: ' + (err?.message || err), 'error');
  } finally {
    _runtime.syncingCompId = null;
    await renderCompetitions();
  }
}

async function openCompetitionPlayerReport(encodedName, encodedTeam) {
  const playerName = decodeURIComponent(encodedName || '');
  const team = decodeURIComponent(encodedTeam || '');
  if (typeof openPlayerReport !== 'function') {
    toast('Player report is not available', 'error');
    return;
  }
  await openPlayerReport({
    year: state.competitionsYear,
    competition: state.competitionsCompetition,
    level: state.competitionsLevel,
    ageGroup: state.competitionsAgeGroup,
    gender: state.competitionsGender,
    team,
    playerName,
    tab: 'detail',
  });
}

export async function renderCompetitions() {
  const content = document.getElementById('content');
  const actions = document.getElementById('topbar-actions');
  if (actions) actions.innerHTML = '';

  const [competitions, matches, players, rosters, pmsList, defaultTeamName] = await Promise.all([
    getSetting('gs_competitions', []),
    txGetAll('matches'),
    txGetAll('players'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
    getSetting('team_name', 'My Team'),
  ]);

  const comps = Array.isArray(competitions) ? competitions : [];
  const allMatches = matches || [];
  const { gsMap, metaByMatch } = await loadMatchMetaMap(allMatches, getSetting);

  const optionNames = new Set();
  for (const m of allMatches) {
    const name = metaByMatch[m.id]?.competition || m.competition;
    if (name) optionNames.add(name);
  }
  for (const c of comps) if (c.name) optionNames.add(c.name);
  const years = [...new Set([
    ...allMatches.map(m => metaByMatch[m.id]?.year).filter(Boolean),
    ...comps.map(_competitionYear).filter(Boolean),
  ])].sort((a, b) => b.localeCompare(a));

  const filters = _readFilters();
  if (filters.year && !years.includes(filters.year)) filters.year = '';
  if (filters.competition && !optionNames.has(filters.competition)) filters.competition = '';
  if (filters.level && !BSM_LEVELS.includes(filters.level)) filters.level = '';
  if (filters.level !== 'Club') filters.ageGroup = '';
  if (!getCompetitionFilterOptions(filters.level).genders.includes(filters.gender)) filters.gender = '';
  _writeFilters(filters);

  const ongoing = filterCompetitions(comps, { ...filters, status: 'ongoing' });
  const scoped = _scopeMatches(allMatches, metaByMatch, filters);
  const hasFilter = Boolean(filters.year || filters.competition || filters.level || filters.ageGroup || filters.gender);
  const completed = hasFilter
    ? scoped.filter(m => m.status === 'completed' || m.status === 'archived')
    : [];
  const pmsMap = hasFilter
    ? Object.fromEntries((pmsList || []).map(s => [`${s.match_id}_${s.player_id}`, s]))
    : {};
  const playersAgg = hasFilter
    ? aggregatePlayerStats(completed, {
        gsMap,
        players: players || [],
        rosters: rosters || [],
        pmsMap,
        defaultTeamName,
      })
    : [];

  const tablesHtml = hasFilter
    ? `${_renderStandings(completed, metaByMatch)}
       ${_renderLeaders(playersAgg)}`
    : `<div class="rounded-2xl border border-border-subtle bg-surface px-6 py-10 text-center flex flex-col items-center justify-center">
        <div class="mb-2 text-brand-light">${iconTrophy(26)}</div>
        <div class="text-sm font-bold text-slate-100">Select a filter to view standings &amp; leaders</div>
        <div class="mt-1 text-xs text-slate-400">Choose a Year, Competition, Level, or Gender above to load standings tables and player leaders.</div>
      </div>`;

  content.innerHTML = `<div class="flex flex-col gap-5">
    ${_renderFilterBar(years, [...optionNames].sort((a, b) => a.localeCompare(b)), filters, ongoing.length, scoped.length)}
    <h2 class="m-0 text-base font-extrabold text-white">Ongoing Competitions</h2>
    ${_renderOngoingCards(ongoing)}
    ${_renderScheduleSection(ongoing)}
    ${tablesHtml}
  </div>`;
}

if (typeof window !== 'undefined') {
  Object.assign(window, {
    renderCompetitions,
    syncCompetitionNow,
    syncAllOngoingCompetitions,
    setCompetitionFilter,
    setCompetitionMinGp,
    openCompetitionPlayerReport,
  });
}

export {
  syncCompetitionNow as syncCompetitionFromView,
  syncAllOngoingCompetitions,
};
