import { state } from '../../config/state.js';
import {
  BSM_LEVELS,
  BSM_CLUB_AGES,
  isMixGenderAllowed,
  normalizeGenderForLevel,
} from '../../config/constants.js';
import {
  loadMatchMetaMap,
  filterMatchesByScope,
  aggregatePlayerStats,
} from '../../core/match-utils.js';
import { computeScheduleCounts } from '../../services/competition-sync.js';

// ============================================================
// COMPETITIONS — Ongoing sync, FIBA standings & tournament leaders
// ============================================================

const _runtime = {
  syncingCompId: null,
  syncingAll: false,
};

function ensureCompetitionsStyles() {
  if (document.getElementById('ys-comps-page-css')) return;
  if (!document.head || !document.createElement) return;
  const style = document.createElement('style');
  style.id = 'ys-comps-page-css';
  style.textContent = `
    .ys-comps-page { display: flex; flex-direction: column; gap: 16px; }
    .ys-comps-hero { padding: 22px 24px; border: 1px solid #1e293b; border-radius: 16px; background: linear-gradient(135deg, #0b1120, #0e1629 55%, #090e1c); }
    .ys-comps-filter-grid { margin-top: 16px; padding-top: 16px; gap: 12px; }
    .ys-comps-filter-grid select { height: 36px; padding: 0 12px; font-size: 13px; border-radius: 10px; }
    .ys-comps-page > .card, .ys-comps-page .card { background: #0b1120; border-color: #1e293b; border-radius: 16px; }
    .ys-comps-page .ys-comps-empty { padding: 44px 24px !important; }
    @media (max-width: 640px) {
      .ys-comps-hero { padding: 16px; }
      .ys-comps-filter-grid { gap: 10px; }
    }
  `;
  document.head.append(style);
}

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
    ? 'ys-comps-filter-grid grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
    : 'ys-comps-filter-grid grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4';
  return `
  <section class="ys-comps-hero">
    <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div>
        <div class="flex flex-wrap items-center gap-2">
          <span class="rounded-md bg-blue-600/20 border border-blue-500/40 text-blue-400 text-[10px] font-extrabold tracking-wider uppercase" style="padding:2px 8px">YOUR STATS</span>
          <span class="text-xs font-extrabold tracking-wider uppercase text-slate-300">LIVE COMPETITIONS</span>
        </div>
        <h1 class="text-2xl sm:text-3xl font-extrabold text-white tracking-tight" style="margin:6px 0 0">Competition Center</h1>
        <div class="text-xs text-slate-400" style="margin-top:4px">Track schedules, standings and player leaders</div>
      </div>
      <span class="text-xs text-slate-400">${ongoingCount} ongoing · ${matchCount} matches in scope</span>
    </div>
    <div class="${filterColumnsClass} ys-shared-filter-grid border-t border-slate-800/80">
      <label class="flex flex-col gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Year</span>
        <select class="form-select w-full" onchange="setCompetitionFilter('year', this.value)" aria-label="Year">
        <option value="">All Years</option>
        ${years.map(y => `<option value="${_esc(y)}" ${filters.year === y ? 'selected' : ''}>${_esc(y)}</option>`).join('')}
        </select>
      </label>
      <label class="flex flex-col gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Competition</span>
        <select class="form-select w-full" onchange="setCompetitionFilter('competition', this.value)" aria-label="Competition">
        <option value="">All Competitions</option>
        ${competitions.map(c => `<option value="${_esc(c)}" ${filters.competition === c ? 'selected' : ''}>${_esc(c)}</option>`).join('')}
        </select>
      </label>
      <label class="flex flex-col gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Level</span>
        <select class="form-select w-full" onchange="setCompetitionFilter('level', this.value)" aria-label="Level">
        <option value="">All Levels</option>
        ${BSM_LEVELS.map(lv => `<option value="${_esc(lv)}" ${filters.level === lv ? 'selected' : ''}>${_esc(lv)}</option>`).join('')}
        </select>
      </label>
      ${options.showAgeGroup ? `
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Age Group</span>
          <select class="form-select w-full" onchange="setCompetitionFilter('ageGroup', this.value)" aria-label="Age Group">
          <option value="">All U8–U18</option>
          ${BSM_CLUB_AGES.map(age => `<option value="${_esc(age)}" ${filters.ageGroup === age ? 'selected' : ''}>${_esc(age)}</option>`).join('')}
          </select>
        </label>` : ''}
      <label class="flex flex-col gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Gender</span>
        <select class="form-select w-full" onchange="setCompetitionFilter('gender', this.value)" aria-label="Gender">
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
    <div class="card empty-state ys-comps-empty text-center">
      <div class="empty-state-icon">🏀</div>
      <div class="empty-state-title">No ongoing competitions</div>
      <div style="font-size:13px;color:var(--text-muted);margin-top:4px">Add a competition from the Sync Competitions page to start tracking its schedule.</div>
    </div>`;
  }

  return `<div class="grid-3" style="margin-bottom:16px">
    ${competitions.map(comp => {
      const counts = computeScheduleCounts(comp.matches || []);
      const total = counts.total || comp.totalMatches || 0;
      const completed = counts.total ? counts.completed : (comp.completedMatches || 0);
      const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
      const isSyncing = _runtime.syncingCompId === comp.id;
      const disabled = isSyncing || _runtime.syncingAll || _runtime.syncingCompId != null;
      return `
      <div class="card" style="padding:14px 16px">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px">
          <div style="min-width:0">
            <div style="font-size:14px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${_esc(comp.name || comp.compId)}</div>
            <div style="font-size:11px;color:var(--text-muted);margin-top:2px">
              ${_esc([comp.level, comp.ageGroup, comp.gender, comp.year].filter(Boolean).join(' · ') || 'No metadata')}
            </div>
          </div>
          <span class="badge badge-blue" style="flex-shrink:0">Ongoing</span>
        </div>
        <div style="margin-top:12px;display:flex;justify-content:space-between;align-items:baseline">
          <span style="font-size:12px;color:var(--text-muted)">Match progress</span>
          <span style="font-size:13px;font-weight:700">${completed}/${total} completed</span>
        </div>
        <div class="progress-bar" style="height:5px;margin:6px 0 10px">
          <div class="progress-fill" style="width:${pct}%"></div>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <span style="font-size:11px;color:var(--text-muted)">🕒 ${_esc(_formatSynced(comp.lastSyncedAt || comp.lastCheckedAt))}</span>
          <button type="button" class="btn ${isSyncing ? 'btn-secondary' : 'btn-primary'} btn-sm"
            onclick="syncCompetitionNow('${_esc(comp.id)}')" ${disabled ? 'disabled' : ''}>
            ${isSyncing ? '⏳ Syncing…' : '🔄 Sync Now'}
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
    if (!rows.length) return `<div class="text-muted" style="font-size:13px;padding:10px 0">${emptyText}</div>`;
    return `
    <div class="tbl-wrap"><table>
      <thead><tr><th>Date</th><th>Competition</th><th>Home</th><th>Score</th><th>Away</th><th>Status</th></tr></thead>
      <tbody>
        ${rows.slice(0, 8).map(m => `
          <tr>
            <td style="font-size:12px;color:var(--text-muted);white-space:nowrap">${_esc(_formatMatchDate(m.dateIso))}</td>
            <td class="td-muted" style="font-size:12px">${_esc(m.compName)}</td>
            <td style="font-weight:600">${_esc(m.homeName || 'Home')}</td>
            <td class="td-num" style="font-weight:700">${m.homeScore ?? '—'} – ${m.awayScore ?? '—'}</td>
            <td style="font-weight:600">${_esc(m.awayName || 'Away')}</td>
            <td><span class="badge ${m.status === 'completed' ? 'badge-green' : m.status === 'live' ? 'badge-red' : 'badge-blue'}">${_esc(m.status)}</span></td>
          </tr>`).join('')}
      </tbody>
    </table></div>`;
  };

  return `
  <div class="card" style="margin-bottom:16px">
    <div class="card-header"><span class="card-title">🗓️ Upcoming & Live Matches</span><span class="badge badge-blue">${upcoming.length}</span></div>
    ${renderRows(upcoming, 'No scheduled matches for this filter.')}
  </div>
  <div class="card" style="margin-bottom:16px">
    <div class="card-header"><span class="card-title">✅ Recent Results</span><span class="badge badge-green">${recent.length}</span></div>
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
    <div class="card" style="margin-bottom:16px">
      <div class="card-header"><span class="card-title">🏅 Team Standings</span></div>
      <div class="empty-state" style="padding:28px 20px;text-align:center">
        <div class="empty-state-title">No game results yet</div>
        <div style="font-size:13px;color:var(--text-muted);margin-top:4px">Standings appear once a completed match has a score.</div>
      </div>
    </div>`;
  }

  const showYear = new Set(groups.map(group => group.year).filter(Boolean)).size > 1;

  return groups.map(group => `
  <div class="card" style="margin-bottom:16px">
    <div class="card-header">
      <span class="card-title">🏅 ${_esc(competitionGroupLabel(group))}${showYear && group.year ? ` · ${_esc(group.year)}` : ''}</span>
    </div>
    <div class="tbl-wrap"><table>
      <thead><tr><th>Rank</th><th>Team</th><th>GP</th><th>W</th><th>L</th><th>PTS</th><th>PF</th><th>PA</th><th>+/-</th></tr></thead>
      <tbody>
        ${group.standings.map(row => `
          <tr>
            <td style="font-weight:700;color:${row.rank <= 3 ? 'var(--accent-primary)' : 'var(--text-muted)'}">${row.rank}</td>
            <td style="font-weight:600">${_esc(row.team)}</td>
            <td class="td-num">${row.gp}</td>
            <td class="td-num">${row.w}</td>
            <td class="td-num">${row.l}</td>
            <td class="td-num" style="font-weight:700">${row.pts}</td>
            <td class="td-num">${row.pf}</td>
            <td class="td-num">${row.pa}</td>
            <td class="td-num" style="font-weight:700;color:${row.diff > 0 ? 'var(--accent-success-text)' : row.diff < 0 ? 'var(--accent-danger-text)' : 'var(--text-muted)'}">${row.diff > 0 ? '+' : ''}${row.diff}</td>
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
  <div class="card" style="margin-bottom:16px">
    <div class="card-header" style="flex-wrap:wrap;gap:10px">
      <span class="card-title">🔥 Top Performances</span>
      <div style="display:flex;align-items:center;gap:8px">
        <label style="font-size:12px;color:var(--text-muted)">Min. games</label>
        <select class="form-select" style="width:auto;min-width:90px" onchange="setCompetitionMinGp(this.value)" aria-label="Minimum games played">
          ${gpOptions.map(n => `<option value="${n}" ${n === minGp ? 'selected' : ''}>${n} GP</option>`).join('')}
        </select>
      </div>
    </div>
    ${hasRows ? `
      <div class="grid-3">
        ${groups.map(group => `
          <div class="stat-tile" style="padding:12px 14px;min-width:0;overflow:hidden">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
              <span class="badge badge-blue">${group.label}</span>
              <span style="font-size:11px;color:var(--text-muted);white-space:nowrap">${group.title} / game</span>
            </div>
            ${group.rows.length ? group.rows.map((p, idx) => `
              <div style="display:flex;align-items:baseline;gap:8px;padding:4px 0;border-top:${idx === 0 ? 'none' : '1px solid var(--border-subtle, rgba(255,255,255,.08))'}">
                <span style="width:16px;font-size:11px;color:var(--text-muted);flex-shrink:0">${idx + 1}</span>
                <span style="flex:1;min-width:0;overflow:hidden">
                  <button type="button" onclick="openCompetitionPlayerReport('${_enc(p.name)}', '${_enc(p.team || '')}')"
                    style="display:block;max-width:100%;background:none;border:none;padding:0;color:var(--accent-primary-text);font:inherit;font-weight:600;font-size:13px;cursor:pointer;text-align:left;text-decoration:underline;text-decoration-color:rgba(96,165,250,.35);text-underline-offset:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${_esc(p.name)}</button>
                  <span style="display:block;font-size:10px;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${_esc(p.team || '—')} · ${p.gp} GP</span>
                </span>
                <span style="font-size:14px;font-weight:700;font-variant-numeric:tabular-nums;flex-shrink:0">${p.valueText}</span>
              </div>`).join('') : `<div class="text-muted" style="font-size:12px;padding:6px 0">No qualified players.</div>`}
          </div>`).join('')}
      </div>` : `
      <div class="empty-state" style="padding:28px 20px;text-align:center">
        <div class="empty-state-title">No Top Performer data yet</div>
        <div style="font-size:13px;color:var(--text-muted);margin-top:4px">Sync competition box scores or lower the minimum games to see leaders.</div>
      </div>`}
  </div>`;
}

function _syncAllOngoing() {
  return import('../system/sync.js').then(m => m.syncOngoingCompetitions());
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
    const mod = await import('../system/sync.js');
    const res = await mod.syncCompetitionNow(compId);
    if (res?.skipped === 'offline') {
      toast('Device is offline', 'error');
    } else if (res?.skipped === 'busy') {
      toast('Another sync is already running', 'info');
    } else if (res?.skipped === 'not_found') {
      toast('Competition not found', 'error');
    } else if (res?.synced > 0) {
      toast(`✅ ${res.comp?.name || 'Competition'}: ${res.synced} match(es) synced`, 'success');
    } else if (res?.autoCompleted) {
      toast(`✅ ${res.comp?.name || 'Competition'} auto-completed`, 'success');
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
  ensureCompetitionsStyles();
  const content = document.getElementById('content');
  const actions = document.getElementById('topbar-actions');
  if (actions) {
    actions.innerHTML = `
      <button type="button" class="btn btn-primary" onclick="syncAllOngoingCompetitions()"
        ${_runtime.syncingAll ? 'disabled' : ''}>
        ${_runtime.syncingAll ? '⏳ Syncing All…' : '🔄 Sync All Ongoing'}
      </button>`;
  }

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
  const completed = scoped.filter(m => m.status === 'completed' || m.status === 'archived');
  const pmsMap = Object.fromEntries((pmsList || []).map(s => [`${s.match_id}_${s.player_id}`, s]));
  const playersAgg = aggregatePlayerStats(completed, {
    gsMap,
    players: players || [],
    rosters: rosters || [],
    pmsMap,
    defaultTeamName,
  });

  content.innerHTML = `<div class="ys-comps-page">
    ${_renderFilterBar(years, [...optionNames].sort((a, b) => a.localeCompare(b)), filters, ongoing.length, scoped.length)}
    <h2 class="text-base font-extrabold text-white" style="margin:0">Ongoing Competitions</h2>
    ${_renderOngoingCards(ongoing)}
    ${_renderScheduleSection(ongoing)}
    ${_renderStandings(completed, metaByMatch)}
    ${_renderLeaders(playersAgg)}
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
