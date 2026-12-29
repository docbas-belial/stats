import { BSM_CLUB_AGES, isMixGenderAllowed } from '../config/constants.js';
import { normalizeGender, normalizeMatchLevel } from '../utils/match-meta.js';

function normalizeFacetValue(field, value) {
  const raw = value == null ? '' : String(value).trim();
  if (!raw) return '';
  if (field === 'gender') return normalizeGender(raw, raw);
  if (field === 'level') return normalizeMatchLevel(raw, raw);
  return raw;
}

/** Return values available for each filter while holding the other active filters fixed. */
export function getFacetedFilterOptions(rows, filters, fields = ['year', 'competition', 'level', 'ageGroup', 'gender', 'team']) {
  const normFilters = {};
  for (const field of fields) normFilters[field] = normalizeFacetValue(field, filters?.[field]);

  const options = {};
  for (const field of fields) {
    const matching = rows.filter(row => fields.every(other => (
      other === field
      || !normFilters[other]
      || normalizeFacetValue(other, row[other]) === normFilters[other]
    )));
    options[field] = [...new Set(matching.map(row => normalizeFacetValue(field, row[field])).filter(Boolean))];
  }
  return options;
}

export function filterRowsBySelection(rows, filters, fields = ['year', 'competition', 'level', 'ageGroup', 'gender', 'team']) {
  const normFilters = {};
  for (const field of fields) normFilters[field] = normalizeFacetValue(field, filters?.[field]);
  return rows.filter(row => fields.every(field => (
    !normFilters[field] || normalizeFacetValue(field, row[field]) === normFilters[field]
  )));
}

/** Sort age groups in canonical U8-U18 order, placing any unknown labels after. */
export function sortAgeGroups(values = []) {
  const order = new Map(BSM_CLUB_AGES.map((age, idx) => [age, idx]));
  return [...values].sort((a, b) => {
    const ia = order.has(a) ? order.get(a) : 999;
    const ib = order.has(b) ? order.get(b) : 999;
    return ia !== ib ? ia - ib : String(a).localeCompare(String(b));
  });
}

/** Auto-select Level when a Team is active and only one Level exists for it. */
export function resolveAutoLevel(team, currentLevel, availableLevels = []) {
  if (team && !currentLevel && availableLevels.length === 1) {
    return availableLevels[0];
  }
  return currentLevel || '';
}

/** Keep active filters that remain valid for `nextTeam`; clear only incompatible ones. */
export function pruneScopeForTeam(rows, prevScope = {}, nextTeam = '') {
  const team = String(nextTeam || '').trim();
  const next = {
    year: String(prevScope.year || ''),
    competition: String(prevScope.competition || ''),
    level: normalizeFacetValue('level', prevScope.level),
    ageGroup: String(prevScope.ageGroup || ''),
    gender: normalizeFacetValue('gender', prevScope.gender),
    team,
  };
  if (!team || team === '__no_match__') return next;

  const teamRows = (rows || []).filter(row => normalizeFacetValue('team', row.team) === team);
  if (!teamRows.length) return next;

  for (const field of ['year', 'competition', 'level', 'ageGroup', 'gender']) {
    if (!next[field]) continue;
    const valid = teamRows.some(row => normalizeFacetValue(field, row[field]) === next[field]);
    if (!valid) next[field] = '';
  }

  if (!next.level) {
    const levels = [...new Set(teamRows.map(row => normalizeFacetValue('level', row.level)).filter(Boolean))];
    next.level = resolveAutoLevel(team, '', levels);
  }
  if (next.level !== 'Club') next.ageGroup = '';
  if (next.gender === 'MIX' && next.level && !isMixGenderAllowed(next.level)) next.gender = '';
  return next;
}
