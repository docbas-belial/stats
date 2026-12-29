import { useCallback, useState } from 'react';
import { normalizeGenderForLevel } from '@/shared/config/constants.js';
import {
  getGlobalFilterScope,
  resetGlobalFilterScope,
  updateGlobalFilterScope,
} from '@/shared/ui/active-team.js';
import type { ClubAgeGroup, FilterScope, Gender, Level } from '@/types';

const EMPTY_SCOPE: FilterScope = {
  year: '',
  competition: '',
  level: '',
  ageGroup: '',
  gender: '',
  team: '',
};

interface UseFilterScopeOptions {
  storageKey?: string;
  initialScope?: Partial<FilterScope>;
  syncGlobal?: boolean;
  onScopeChange?: (next: FilterScope) => void;
}

function readStoredScope(storageKey?: string): Partial<FilterScope> {
  if (!storageKey || typeof sessionStorage === 'undefined') return {};
  try {
    const raw = sessionStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return {
      year: typeof parsed.year === 'string' ? parsed.year : '',
      competition: typeof parsed.competition === 'string'
        ? parsed.competition
        : (typeof parsed.comp === 'string' ? parsed.comp : ''),
      level: typeof parsed.level === 'string' ? (parsed.level as Level | '') : '',
      ageGroup: typeof parsed.ageGroup === 'string' ? (parsed.ageGroup as ClubAgeGroup | '') : '',
      gender: typeof parsed.gender === 'string' ? (parsed.gender as Gender | '') : '',
      team: typeof parsed.team === 'string' ? parsed.team : '',
    };
  } catch {
    return {};
  }
}

function pickNonEmpty(source?: Partial<FilterScope>): Partial<FilterScope> {
  if (!source) return {};
  const picked: Partial<FilterScope> = {};
  if (source.year) picked.year = source.year;
  if (source.competition) picked.competition = source.competition;
  if (source.level) picked.level = source.level;
  if (source.ageGroup) picked.ageGroup = source.ageGroup;
  if (source.gender) picked.gender = source.gender;
  if (source.team) picked.team = source.team;
  return picked;
}

export function writeStoredScope(storageKey: string | undefined, scope: FilterScope, extra?: Record<string, unknown>) {
  if (!storageKey || typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(storageKey, JSON.stringify({
      year: scope.year || '',
      competition: scope.competition || '',
      comp: scope.competition || '',
      level: scope.level || '',
      ageGroup: scope.ageGroup || '',
      gender: scope.gender || '',
      team: scope.team || '',
      ...extra,
    }));
  } catch {
    // Ignore storage errors in restricted environments
  }
}

function clearStoredScope(storageKey?: string) {
  if (!storageKey || typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.removeItem(storageKey);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function useFilterScope(options: UseFilterScopeOptions = {}) {
  const { storageKey, initialScope, syncGlobal = true, onScopeChange } = options;

  const [scope, setScopeState] = useState<FilterScope>(() => {
    const stored = readStoredScope(storageKey);
    const global = syncGlobal ? (getGlobalFilterScope() as Partial<FilterScope>) : {};
    // Preserve session-persisted values: only non-empty fallbacks from memory can fill gaps.
    return {
      ...EMPTY_SCOPE,
      ...pickNonEmpty(initialScope),
      ...pickNonEmpty(stored),
      ...pickNonEmpty(global),
    };
  });

  const updateField = useCallback(<K extends keyof FilterScope>(field: K, value: FilterScope[K]) => {
    setScopeState(prev => {
      const next: FilterScope = { ...prev, [field]: value };
      if (field === 'level') {
        const nextLevel = String(value || '');
        if (nextLevel !== 'Club') next.ageGroup = '';
        next.gender = normalizeGenderForLevel(nextLevel, next.gender) as Gender | '';
      }
      if (syncGlobal) updateGlobalFilterScope(next);
      writeStoredScope(storageKey, next);
      onScopeChange?.(next);
      return next;
    });
  }, [onScopeChange, storageKey, syncGlobal]);

  const setScope = useCallback((updater: FilterScope | ((prev: FilterScope) => FilterScope)) => {
    setScopeState(prev => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      if (syncGlobal) updateGlobalFilterScope(next);
      writeStoredScope(storageKey, next);
      onScopeChange?.(next);
      return next;
    });
  }, [onScopeChange, storageKey, syncGlobal]);

  const reset = useCallback(() => {
    const next: FilterScope = { ...EMPTY_SCOPE };
    setScopeState(next);
    if (syncGlobal) resetGlobalFilterScope();
    clearStoredScope(storageKey);
    onScopeChange?.(next);
  }, [onScopeChange, storageKey, syncGlobal]);

  const hasFilters = Boolean(
    scope.year || scope.competition || scope.level || scope.ageGroup || scope.gender || scope.team,
  );

  return {
    scope,
    setScope,
    updateField,
    reset,
    hasFilters,
  };
}
