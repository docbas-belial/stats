import {
  formatGenderLabel,
  isMixGenderAllowed,
  normalizeGenderForLevel,
} from '../../../shared/config/constants.js';

export const LEADER_CATEGORIES = [
  { id: 'pts', label: 'PTS', title: 'Points', key: 'ppg', totalKey: 'pts', fmt: p => p.ppg.toFixed(1) },
  { id: 'reb', label: 'REB', title: 'Rebounds', key: 'rpg', totalKey: 'trb', fmt: p => p.rpg.toFixed(1) },
  { id: 'ast', label: 'AST', title: 'Assists', key: 'apg', totalKey: 'ast', fmt: p => p.apg.toFixed(1) },
  { id: 'stl', label: 'STL', title: 'Steals', key: 'spg', totalKey: 'stl', fmt: p => p.spg.toFixed(1) },
  { id: 'blk', label: 'BLK', title: 'Blocks', key: 'bpg', totalKey: 'blk', fmt: p => p.bpg.toFixed(1) },
  { id: 'eff', label: 'EFF', title: 'Efficiency', key: 'effPg', totalKey: 'eff', fmt: p => p.effPg.toFixed(1) },
];

export function dateValue(value) {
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

export function competitionYear(comp) {
  if (comp?.year) return String(comp.year);
  const times = (comp?.matches || []).map(m => dateValue(m.dateIso || m.date)).filter(v => v != null);
  if (!times.length) return '';
  return String(new Date(Math.max(...times)).getFullYear());
}

export function filterCompetitions(competitions = [], filters = {}) {
  return competitions.filter(comp => {
    if (filters.status && (comp.status || 'ongoing') !== filters.status) return false;
    if (filters.year && competitionYear(comp) !== String(filters.year)) return false;
    if (filters.competition && comp.name !== filters.competition) return false;
    if (filters.level && (comp.level || '') !== filters.level) return false;
    if (filters.level === 'Club' && filters.ageGroup && (comp.ageGroup || comp.age_group || '') !== filters.ageGroup) return false;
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

export function buildCompetitionLeaders(playersAgg = [], { minGp = 1, limit = 5, mode = 'average' } = {}) {
  const isTotal = mode === 'total';
  const eligible = playersAgg.filter(p => (p.gp || 0) >= minGp);
  return LEADER_CATEGORIES.map(category => {
    const statKey = isTotal ? category.totalKey : category.key;
    const rows = [...eligible]
      .sort((a, b) => (
        (Number(b[statKey]) || 0) - (Number(a[statKey]) || 0)
        || (b.gp || 0) - (a.gp || 0)
        || a.name.localeCompare(b.name)
      ))
      .slice(0, limit)
      .map(p => ({
        ...p,
        valueText: isTotal ? String(Math.round(Number(p[statKey]) || 0)) : category.fmt(p),
      }));
    return { ...category, rows };
  });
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
  const meta = [group?.level, formatGenderLabel(group?.gender), group?.ageGroup].filter(Boolean);
  const name = group?.competition || 'Other';
  return meta.length ? `${name} (${meta.join(' · ')})` : name;
}
