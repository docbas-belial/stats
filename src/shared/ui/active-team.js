import { normalizeGenderForLevel } from '../config/constants.js';
import { state } from '../config/state.js';

const SCOPE_FIELDS = ['year', 'competition', 'level', 'ageGroup', 'gender', 'team'];
const TEAM_STATE_KEYS = ['teamsTeam', 'bsTeam', 'taTeam', 'paTeam', 'prTeam', 'playersTeam'];
const LEGACY_PAGE_STORAGE_KEYS = [
  'ys_teams_filters_v1',
  'ys_bs_filters',
  'ys_ta_filters_v1',
  'ys_pa_filters_v1',
  'ys_players_filters_v1',
];
const PAGE_STATE_MAP = {
  year: ['teamsYear', 'bsYear', 'taYear', 'paYear', 'playersYear', 'competitionsYear'],
  competition: ['teamsComp', 'bsCompetition', 'taCompetition', 'paCompetition', 'playersComp', 'competitionsCompetition'],
  level: ['teamsLevel', 'bsLevel', 'taLevel', 'paLevel', 'playersLevel', 'competitionsLevel'],
  ageGroup: ['teamsAgeGroup', 'bsAgeGroup', 'taAgeGroup', 'paAgeGroup', 'playersAgeGroup', 'competitionsAgeGroup'],
  gender: ['teamsGender', 'bsGender', 'taGender', 'paGender', 'playersGender', 'competitionsGender'],
  team: TEAM_STATE_KEYS,
};

const GLOBAL_STORAGE_KEY = 'ys_global_filter_v1';
const STORAGE_KEY = 'ys_active_team_v1';

const EMPTY_SCOPE = {
  year: '',
  competition: '',
  level: '',
  ageGroup: '',
  gender: '',
  team: '',
};

function readInitialGlobalScope() {
  const scope = { ...EMPTY_SCOPE };
  try {
    const raw = sessionStorage.getItem(GLOBAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        for (const field of SCOPE_FIELDS) {
          const val = parsed[field] ?? (field === 'competition' ? parsed.comp : '');
          if (typeof val === 'string') scope[field] = val;
        }
      }
    }
    if (!scope.team) {
      scope.team = sessionStorage.getItem(STORAGE_KEY) || '';
    }
  } catch {
    // Storage may be unavailable.
  }
  return scope;
}

let globalScope = readInitialGlobalScope();

function persistGlobalScope() {
  try {
    const hasAny = SCOPE_FIELDS.some(field => Boolean(globalScope[field]));
    if (hasAny) {
      sessionStorage.setItem(GLOBAL_STORAGE_KEY, JSON.stringify(globalScope));
    } else {
      sessionStorage.removeItem(GLOBAL_STORAGE_KEY);
    }
    if (globalScope.team) {
      sessionStorage.setItem(STORAGE_KEY, globalScope.team);
    } else {
      sessionStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Keep the in-memory selection.
  }
}

function mirrorScopeToState(fields = SCOPE_FIELDS) {
  for (const field of fields) {
    const keys = PAGE_STATE_MAP[field] || [];
    for (const key of keys) {
      state[key] = globalScope[field] || '';
    }
  }
}

export function getGlobalFilterScope() {
  return { ...globalScope };
}

export function updateGlobalFilterScope(patch = {}) {
  if (!patch || typeof patch !== 'object') return getGlobalFilterScope();
  const changed = [];
  const next = { ...globalScope };

  for (const field of SCOPE_FIELDS) {
    if (!(field in patch)) continue;
    const raw = String(patch[field] ?? '');
    // Keep internal sentinel values out of the shared global team.
    if (field === 'team' && raw === '__no_match__') continue;
    next[field] = raw;
    changed.push(field);
  }

  if (changed.includes('level')) {
    if (next.level !== 'Club') {
      next.ageGroup = '';
      if (!changed.includes('ageGroup')) changed.push('ageGroup');
    }
    const normalizedGender = normalizeGenderForLevel(next.level, next.gender);
    if (normalizedGender !== next.gender) {
      next.gender = normalizedGender;
      if (!changed.includes('gender')) changed.push('gender');
    }
  }

  globalScope = next;
  mirrorScopeToState(changed);
  persistGlobalScope();
  return getGlobalFilterScope();
}

export function resetGlobalFilterScope() {
  globalScope = { ...EMPTY_SCOPE };
  mirrorScopeToState(SCOPE_FIELDS);
  state.prYear = '';
  state.prCompetition = '';
  state.prLevel = '';
  state.prAgeGroup = '';
  state.prGender = '';
  state.prPlayer = '';
  if (state.gamesScope && typeof state.gamesScope === 'object') {
    state.gamesScope = { year: '', competition: '', level: '', ageGroup: '', gender: '' };
  }
  try {
    sessionStorage.removeItem(GLOBAL_STORAGE_KEY);
    sessionStorage.removeItem(STORAGE_KEY);
    for (const key of LEGACY_PAGE_STORAGE_KEYS) sessionStorage.removeItem(key);
  } catch {
    // Keep the in-memory reset.
  }
  return getGlobalFilterScope();
}

export function syncActiveTeam(sourceKey) {
  if (!globalScope.team && sourceKey && state[sourceKey]) {
    globalScope.team = String(state[sourceKey]);
  }
  if (globalScope.team) {
    for (const key of TEAM_STATE_KEYS) state[key] = globalScope.team;
  }
  persistGlobalScope();
  return globalScope.team;
}

export function setActiveTeam(team) {
  const nextTeam = String(team || '');
  if (nextTeam === '__no_match__') return globalScope.team;
  globalScope = { ...globalScope, team: nextTeam };
  for (const key of TEAM_STATE_KEYS) state[key] = nextTeam;
  persistGlobalScope();
  return nextTeam;
}
