import { formatGenderLabel } from '../../../shared/config/constants.js';
import { getFacetedFilterOptions, pruneScopeForTeam, resolveAutoLevel, sortAgeGroups } from '../../../shared/ui/filter-options.js';
import { resetGlobalFilterScope, updateGlobalFilterScope } from '../../../shared/ui/active-team.js';
import { filterGlobalShotChart } from './canvas.js';

const _escOpt = value => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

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
  onGlobalShotChartScopeChange(true);
}

function onGlobalShotChartScopeChange(persistGlobal = false) {
  const allShots = window._globalShotChartData || [];
  const compF = document.getElementById('gsc-comp')?.value || '';
  let levelF = document.getElementById('gsc-level')?.value || '';
  const ageF = document.getElementById('gsc-age')?.value || '';
  const yearF = document.getElementById('gsc-year')?.value || '';
  const teamF = document.getElementById('gsc-team')?.value || '';
  const genderF = document.getElementById('gsc-gender')?.value || '';
  const matchF = document.getElementById('gsc-match')?.value || '';
  if (persistGlobal) {
    updateGlobalFilterScope({
      year: yearF,
      competition: compF,
      level: levelF,
      ageGroup: levelF === 'Club' ? ageF : '',
      gender: genderF,
      team: teamF,
    });
  }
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
  const syncFacet = (id, field, selected, label, display = value => value, customValues = null, locked = false) => {
    const select = document.getElementById(id);
    if (!select) return;
    const values = customValues || facetOptions[field].sort((a, b) => a.localeCompare(b));
    const active = values.includes(selected) ? selected : '';
    select.innerHTML = (locked ? '' : `<option value="">${_escOpt(label)}</option>`) + values.map(value => `<option value="${_escOpt(value)}" ${active === value ? 'selected' : ''}>${_escOpt(display(value))}</option>`).join('');
    if (selected && active !== selected && !(field === 'gender' && selected === 'MIX' && isMixGenderAllowed(levelF))) {
      select.value = '';
    }
    select.disabled = locked;
    if (locked) select.title = 'Fixed level for the selected team';
    else if (select.removeAttribute) select.removeAttribute('title');
  };
  const isLevelLocked = Boolean(teamF) && facetOptions.level.length === 1;
  syncFacet('gsc-year', 'year', yearF, 'All Years');
  syncFacet('gsc-comp', 'competition', compF, 'All Competitions');
  syncFacet('gsc-level', 'level', levelF, 'All Levels', value => value, null, isLevelLocked);
  if (levelF === 'Club') {
    syncFacet('gsc-age', 'ageGroup', ageF, 'All U8–U18', value => value, sortAgeGroups(facetOptions.ageGroup));
  }
  syncFacet('gsc-gender', 'gender', genderF, 'All Genders', formatGenderLabel);
  _syncShotChartMixGenderOption(levelF);
  syncFacet('gsc-team', 'team', teamF, 'All Teams');

  const activeTeam = teamSel ? teamSel.value : teamF;
  const scopedByTeam = [];
  for (const s of allShots) {
    if (compF && s.competition !== compF) continue;
    if (levelF && s.level !== levelF) continue;
    if (levelF === 'Club' && ageF && s.ageGroup !== ageF) continue;
    if (yearF && s.year !== yearF) continue;
    if (genderF && s.gender !== genderF) continue;
    if (activeTeam && s.teamName !== activeTeam) continue;
    scopedByTeam.push(s);
  }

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
      matchOpts.map(mt => `<option value="${_escOpt(mt.id)}" ${activeMatch === mt.id ? 'selected' : ''}>${_escOpt(mt.label)}</option>`).join('');
  }

  const scoped = activeMatch
    ? scopedByTeam.filter(s => String(s.matchId || '') === activeMatch)
    : scopedByTeam;

  if (playerSel) {
    const prev = playerSel.value;
    const players = [...new Set(scoped.map(s => s.playerName).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    playerSel.innerHTML = `<option value="">All Players (${players.length})</option>` +
      players.map(p => `<option value="${_escOpt(p)}" ${prev === p ? 'selected' : ''}>${_escOpt(p)}</option>`).join('');
  }

  filterGlobalShotChart();
}

function onGlobalShotChartTeamChange(team) {
  const allShots = window._globalShotChartData || [];
  const cached = window._shotChartCache;
  const facetRows = cached?.normalizedShots === allShots && Array.isArray(cached.facetRows)
    ? cached.facetRows
    : allShots.map(s => ({ year: s.year || '', competition: s.competition || '', level: s.level || '', ageGroup: s.ageGroup || '', gender: s.gender || '', team: s.teamName || '' }));
  const next = pruneScopeForTeam(facetRows, {
    year: document.getElementById('gsc-year')?.value || '',
    competition: document.getElementById('gsc-comp')?.value || '',
    level: document.getElementById('gsc-level')?.value || '',
    ageGroup: document.getElementById('gsc-age')?.value || '',
    gender: document.getElementById('gsc-gender')?.value || '',
    team,
  }, team);
  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  setVal('gsc-year', next.year);
  setVal('gsc-comp', next.competition);
  setVal('gsc-level', next.level);
  setVal('gsc-age', next.ageGroup);
  setVal('gsc-gender', next.gender);
  setVal('gsc-team', next.team);
  const ageWrap = document.getElementById('gsc-age-filter-wrap');
  if (ageWrap) ageWrap.style.display = next.level === 'Club' ? '' : 'none';
  _syncShotChartMixGenderOption(next.level);
  updateGlobalFilterScope(next);
  onGlobalShotChartScopeChange(false);
}

function resetGlobalShotChartFilters() {
  resetGlobalFilterScope();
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
  onGlobalShotChartScopeChange(false);
}

export {
  _syncShotChartMixGenderOption,
  onGlobalShotChartLevelChange,
  onGlobalShotChartScopeChange,
  onGlobalShotChartTeamChange,
  resetGlobalShotChartFilters,
};
