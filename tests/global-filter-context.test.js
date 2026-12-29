import { describe, it, expect, beforeEach, vi } from 'vitest';
import { pruneScopeForTeam } from '../src/shared/ui/filter-options.js';

describe('global filter context & keep-valid team switching', () => {
  const sampleRows = [
    { year: '2026', competition: 'Champion Hoops', level: 'Club', ageGroup: 'U16', gender: 'Putra', team: 'SPARTAN JOGJA' },
    { year: '2025', competition: 'Youth League', level: 'Club', ageGroup: 'U14', gender: 'Putra', team: 'SPARTAN JOGJA' },
    { year: '2026', competition: 'DBL Jogja', level: 'Senior High School', ageGroup: '', gender: 'Putri', team: 'SMA A' },
  ];

  it('keeps compatible filters when selecting a team and auto-resolves its single level', () => {
    const next = pruneScopeForTeam(
      sampleRows,
      { year: '2026', competition: 'Champion Hoops', level: '', ageGroup: '', gender: 'Men', team: '' },
      'SPARTAN JOGJA',
    );
    expect(next).toEqual({
      year: '2026',
      competition: 'Champion Hoops',
      level: 'Club',
      ageGroup: '',
      gender: 'Putra',
      team: 'SPARTAN JOGJA',
    });
  });

  it('clears only incompatible fields when switching teams', () => {
    const next = pruneScopeForTeam(
      sampleRows,
      { year: '2026', competition: 'Champion Hoops', level: 'Club', ageGroup: 'U16', gender: 'Putra', team: 'SPARTAN JOGJA' },
      'SMA A',
    );
    expect(next).toEqual({
      year: '2026',
      competition: '',
      level: 'Senior High School',
      ageGroup: '',
      gender: '',
      team: 'SMA A',
    });
  });

  it('preserves other filters when clearing the team selection', () => {
    const next = pruneScopeForTeam(
      sampleRows,
      { year: '2026', competition: 'Champion Hoops', level: 'Club', ageGroup: 'U16', gender: 'Putra', team: 'SPARTAN JOGJA' },
      '',
    );
    expect(next.competition).toBe('Champion Hoops');
    expect(next.year).toBe('2026');
    expect(next.team).toBe('');
  });

  describe('active-team global scope store', () => {
    let store;

    beforeEach(async () => {
      vi.resetModules();
      store = new Map();
      vi.stubGlobal('sessionStorage', {
        getItem: key => (store.has(key) ? store.get(key) : null),
        setItem: (key, val) => { store.set(key, String(val)); },
        removeItem: key => { store.delete(key); },
      });
    });

    it('persists full scope, does not wipe other filters on setActiveTeam, and ignores __no_match__', async () => {
      const mod = await import('../src/shared/ui/active-team.js');
      mod.updateGlobalFilterScope({
        year: '2026',
        competition: 'Champion Hoops',
        level: 'Club',
        ageGroup: 'U16',
        gender: 'Putra',
      });
      mod.setActiveTeam('SPARTAN JOGJA');
      expect(mod.getGlobalFilterScope()).toEqual({
        year: '2026',
        competition: 'Champion Hoops',
        level: 'Club',
        ageGroup: 'U16',
        gender: 'Putra',
        team: 'SPARTAN JOGJA',
      });

      // Sentinel value must not overwrite global team.
      mod.setActiveTeam('__no_match__');
      expect(mod.getGlobalFilterScope().team).toBe('SPARTAN JOGJA');

      // Reset clears both memory and sessionStorage.
      mod.resetGlobalFilterScope();
      expect(mod.getGlobalFilterScope()).toEqual({
        year: '',
        competition: '',
        level: '',
        ageGroup: '',
        gender: '',
        team: '',
      });
      expect(store.size).toBe(0);
    });

    it('normalizes ageGroup and MIX gender when global level changes', async () => {
      const mod = await import('../src/shared/ui/active-team.js');
      mod.updateGlobalFilterScope({ level: 'Club', ageGroup: 'U12', gender: 'MIX' });
      mod.updateGlobalFilterScope({ level: 'Senior High School' });
      expect(mod.getGlobalFilterScope()).toMatchObject({
        level: 'Senior High School',
        ageGroup: '',
        gender: '',
      });
    });
  });
});
