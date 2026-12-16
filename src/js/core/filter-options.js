/** Return values available for each filter while holding the other active filters fixed. */
export function getFacetedFilterOptions(rows, filters, fields = ['year', 'competition', 'level', 'gender', 'team']) {
  const options = {};
  for (const field of fields) {
    const matching = rows.filter(row => fields.every(other => other === field || !filters[other] || String(row[other] ?? '') === String(filters[other])));
    options[field] = [...new Set(matching.map(row => row[field]).filter(value => value != null && value !== '').map(String))];
  }
  return options;
}

export function filterRowsBySelection(rows, filters, fields = ['year', 'competition', 'level', 'gender', 'team']) {
  return rows.filter(row => fields.every(field => !filters[field] || String(row[field] ?? '') === String(filters[field])));
}
