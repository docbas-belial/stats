import { BSM_CLUB_AGES } from '../config/constants.js';

/** Return values available for each filter while holding the other active filters fixed. */
export function getFacetedFilterOptions(rows, filters, fields = ['year', 'competition', 'level', 'ageGroup', 'gender', 'team']) {
  const options = {};
  for (const field of fields) {
    const matching = rows.filter(row => fields.every(other => other === field || !filters[other] || String(row[other] ?? '') === String(filters[other])));
    options[field] = [...new Set(matching.map(row => row[field]).filter(value => value != null && value !== '').map(String))];
  }
  return options;
}

export function filterRowsBySelection(rows, filters, fields = ['year', 'competition', 'level', 'ageGroup', 'gender', 'team']) {
  return rows.filter(row => fields.every(field => !filters[field] || String(row[field] ?? '') === String(filters[field])));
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
