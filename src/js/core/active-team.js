import { state } from '../config/state.js';

const TEAM_STATE_KEYS = ['dashTeam', 'teamsTeam', 'bsTeam', 'taTeam', 'paTeam', 'prTeam', 'playersTeam'];
const STORAGE_KEY = 'ys_active_team_v1';
let activeTeam = '';
try { activeTeam = sessionStorage.getItem(STORAGE_KEY) || ''; } catch { /* Storage may be unavailable. */ }

export function syncActiveTeam(sourceKey) {
  if (!activeTeam && state[sourceKey]) activeTeam = String(state[sourceKey]);
  if (activeTeam) {
    const pageFilters = {
      dashTeam: ['dashYear', 'dashCompetition', 'dashLevel', 'dashAgeGroup', 'dashGender'],
      teamsTeam: ['teamsYear', 'teamsComp', 'teamsLevel', 'teamsAgeGroup', 'teamsGender'],
      bsTeam: ['bsYear', 'bsCompetition', 'bsLevel', 'bsAgeGroup', 'bsGender'],
      taTeam: ['taYear', 'taCompetition', 'taLevel', 'taAgeGroup', 'taGender'],
      paTeam: ['paYear', 'paCompetition', 'paLevel', 'paAgeGroup', 'paGender'],
      prTeam: ['prYear', 'prCompetition', 'prLevel', 'prAgeGroup', 'prGender', 'prPlayer'],
      playersTeam: ['playersYear', 'playersComp', 'playersLevel', 'playersAgeGroup', 'playersGender'],
    };
    if (sourceKey && state[sourceKey] && state[sourceKey] !== activeTeam) {
      for (const key of pageFilters[sourceKey] || []) state[key] = '';
    }
    for (const key of TEAM_STATE_KEYS) state[key] = activeTeam;
  }
  try { sessionStorage.setItem(STORAGE_KEY, activeTeam); } catch { /* Keep the in-memory selection. */ }
  return activeTeam;
}

export function setActiveTeam(team) {
  activeTeam = String(team || '');
  if (activeTeam) {
    for (const key of ['dashYear', 'dashCompetition', 'dashLevel', 'dashAgeGroup', 'dashGender',
      'teamsYear', 'teamsComp', 'teamsLevel', 'teamsAgeGroup', 'teamsGender',
      'bsYear', 'bsCompetition', 'bsLevel', 'bsAgeGroup', 'bsGender',
      'taYear', 'taCompetition', 'taLevel', 'taAgeGroup', 'taGender',
      'paYear', 'paCompetition', 'paLevel', 'paAgeGroup', 'paGender',
      'prYear', 'prCompetition', 'prLevel', 'prAgeGroup', 'prGender', 'prPlayer',
      'playersYear', 'playersComp', 'playersLevel', 'playersAgeGroup', 'playersGender']) state[key] = '';
  }
  for (const key of TEAM_STATE_KEYS) state[key] = activeTeam;
  try {
    if (activeTeam) {
      sessionStorage.setItem(STORAGE_KEY, activeTeam);
      for (const key of ['ys_dash_filters_v1', 'ys_teams_filters_v1', 'ys_bs_filters', 'ys_ta_filters_v1', 'ys_pa_filters_v1', 'ys_players_filters_v1']) sessionStorage.removeItem(key);
    }
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch { /* Keep the in-memory selection. */ }
  return activeTeam;
}
