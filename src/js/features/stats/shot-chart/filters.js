import { getFacetedFilterOptions, resolveAutoLevel, sortAgeGroups } from '../../../shared/ui/filter-options.js';
import { setActiveTeam } from '../../../shared/ui/active-team.js';
import { filterGlobalShotChart } from './canvas.js';

function _syncShotChartMixGenderOption(level) {
  const sel = document.getElementById('gsc-gender');
  if (!sel || typeof sel.querySelector !== 'function') return;
  const opt = sel.querySelector('option[value="MIX"]');
  if (isMixGenderAllowed(level)) {
    if (!opt && typeof sel.insertAdjacentHTML === 'function') {
      sel.insertAdjacentHTML('beforeend', '<option value="MIX">MIX</option>');
    }
  } else if (opt) {
    const wasMix = sel.value === 'MIX';
    opt.remove();
    if (wasMix) sel.value = '';
  }
}

function onGlobalShotChartLevelChange() {
  const lv = document.getElementById('gsc-level')?.value || '';
  const ageEl = document.getElementById('gsc-age');
  const ageWrap = document.getElementById('gsc-age-filter-wrap');
  if (ageWrap) ageWrap.style.display = lv === 'Club' ? '' : 'none';
  if (ageEl && lv !== 'Club') ageEl.value = '';
  _syncShotChartMixGenderOption(lv);
  onGlobalShotChartScopeChange();
}

function onGlobalShotChartScopeChange() {
  const allShots = window._globalShotChartData || [];
  const compF = document.getElementById('gsc-comp')?.value || '';
  let levelF = document.getElementById('gsc-level')?.value || '';
  const ageF = document.getElementById('gsc-age')?.value || '';
  const yearF = document.getElementById('gsc-year')?.value || '';
  const teamF = document.getElementById('gsc-team')?.value || '';
  const genderF = document.getElementById('gsc-gender')?.value || '';
  const matchF = document.getElementById('gsc-match')?.value || '';
  const teamSel = document.getElementById('gsc-team');
  const matchSel = document.getElementById('gsc-match');
  const playerSel = document.getElementById('gsc-player');

  const cached = window._shotChartCache;
  const facetRows = cached?.normalizedShots === allShots && Array.isArray(cached.facetRows)
    ? cached.facetRows
    : allShots.map(s => ({ year: s.year || '', competition: s.competition || '', level: s.level || '', ageGroup: s.ageGroup || '', gender: s.gender || '', team: s.teamName || '' }));
  const facetOptions = getFacetedFilterOptions(facetRows, {
    year: yearF,
    competition: compF,
    level: levelF,
    ageGroup: levelF === 'Club' ? ageF : '',
    gender: genderF,
    team: teamF,
  });
  const nextLevel = resolveAutoLevel(teamF, levelF, facetOptions.level);
  if (nextLevel && nextLevel !== levelF) {
    levelF = nextLevel;
    const ageWrap = document.getElementById('gsc-age-filter-wrap');
    if (ageWrap) ageWrap.style.display = levelF === 'Club' ? '' : 'none';
    _syncShotChartMixGenderOption(levelF);
  }
  const syncFacet = (id, field, selected, label, display = value => value, customValues = null) => {
    const select = document.getElementById(id);
    if (!select) return;
    const values = customValues || facetOptions[field].sort((a, b) => a.localeCompare(b));
    const active = values.includes(selected) ? selected : '';
    select.innerHTML = `<option value="">${label}</option>` + values.map(value => `<option value="${String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}" ${active === value ? 'selected' : ''}>${display(value)}</option>`).join('');
    if (selected && active !== selected) select.value = '';
  };
  syncFacet('gsc-year', 'year', yearF, 'All Years');
  syncFacet('gsc-comp', 'competition', compF, 'All Competitions');
  syncFacet('gsc-level', 'level', levelF, 'All Levels');
  if (levelF === 'Club') {
    syncFacet('gsc-age', 'ageGroup', ageF, 'All U8–U18', value => value, sortAgeGroups(facetOptions.ageGroup));
  }
  syncFacet('gsc-gender', 'gender', genderF, 'All Genders', value => value === 'Putra' ? 'Men' : value === 'Putri' ? 'Women' : value);
  syncFacet('gsc-team', 'team', teamF, 'All Teams');

  let scopedNoTeam = allShots;
  if (compF) scopedNoTeam = scopedNoTeam.filter(s => s.competition === compF);
  if (levelF) scopedNoTeam = scopedNoTeam.filter(s => s.level === levelF);
  if (levelF === 'Club' && ageF) scopedNoTeam = scopedNoTeam.filter(s => s.ageGroup === ageF);
  if (yearF) scopedNoTeam = scopedNoTeam.filter(s => s.year === yearF);
  if (genderF) scopedNoTeam = scopedNoTeam.filter(s => s.gender === genderF);

  let activeTeam = teamF;
  if (teamSel) {
    const teams = [...new Set(scopedNoTeam.map(s => s.teamName).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    if (activeTeam && !teams.includes(activeTeam)) activeTeam = '';
    teamSel.innerHTML = `<option value="">All Teams</option>` +
      teams.map(t => `<option value="${t.replace(/"/g, '&quot;')}" ${activeTeam === t ? 'selected' : ''}>${t}</option>`).join('');
  }

  const scopedByTeam = activeTeam ? scopedNoTeam.filter(s => s.teamName === activeTeam) : scopedNoTeam;

  let activeMatch = matchF;
  if (matchSel) {
    const matchMap = new Map();
    for (const s of scopedByTeam) {
      const mid = String(s.matchId || '');
      if (!mid || matchMap.has(mid)) continue;
      const matchup = `${s.homeName || 'Home'} vs ${s.awayName || 'Away'}`;
      const label = [s.date, matchup].filter(Boolean).join(' · ');
      matchMap.set(mid, { id: mid, date: s.date || '', label });
    }
    const matchOpts = [...matchMap.values()].sort((a, b) => b.date.localeCompare(a.date));
    if (activeMatch && !matchMap.has(activeMatch)) activeMatch = '';
    matchSel.innerHTML = `<option value="">All Matches (${matchOpts.length})</option>` +
      matchOpts.map(mt => `<option value="${mt.id.replace(/"/g, '&quot;')}" ${activeMatch === mt.id ? 'selected' : ''}>${mt.label}</option>`).join('');
  }

  const scoped = activeMatch
    ? scopedByTeam.filter(s => String(s.matchId || '') === activeMatch)
    : scopedByTeam;

  if (playerSel) {
    const prev = playerSel.value;
    const players = [...new Set(scoped.map(s => s.playerName).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    playerSel.innerHTML = `<option value="">All Players (${players.length})</option>` +
      players.map(p => `<option value="${p.replace(/"/g, '&quot;')}" ${prev === p ? 'selected' : ''}>${p}</option>`).join('');
  }

  filterGlobalShotChart();
}

function onGlobalShotChartTeamChange(team) {
  setActiveTeam(team);
  onGlobalShotChartScopeChange();
}

function resetGlobalShotChartFilters() {
  setActiveTeam('');
  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  setVal('gsc-comp', '');
  setVal('gsc-level', '');
  setVal('gsc-age', '');
  const ageWrap = document.getElementById('gsc-age-filter-wrap');
  if (ageWrap) ageWrap.style.display = 'none';
  setVal('gsc-year', '');
  setVal('gsc-team', '');
  setVal('gsc-gender', '');
  setVal('gsc-match', '');
  setVal('gsc-player', '');
  setVal('gsc-period', '');
  setVal('gsc-result', '');
  onGlobalShotChartScopeChange();
}

export {
  _syncShotChartMixGenderOption,
  onGlobalShotChartLevelChange,
  onGlobalShotChartScopeChange,
  onGlobalShotChartTeamChange,
  resetGlobalShotChartFilters,
};
