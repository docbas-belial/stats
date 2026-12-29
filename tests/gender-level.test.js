import { describe, it, expect } from 'vitest';
import {
  BSM_LEVELS,
  BSM_CLUB_AGES,
  BSM_GENDERS,
  BSM_MIX_LEVELS,
  formatGenderLabel,
  isMixGenderAllowed,
  normalizeGenderForLevel,
} from '../src/shared/config/constants.js';
import { getFacetedFilterOptions } from '../src/shared/ui/filter-options.js';
import { inferMatchLevel, extractMatchAgeGroup } from '../src/shared/utils/match-utils.js';

describe('level and gender configuration', () => {
  it('lists levels in school-tier order', () => {
    expect(BSM_LEVELS).toEqual([
      'Elementary',
      'Junior High School',
      'Senior High School',
      'Universitas',
      'Club',
    ]);
  });

  it('expands Club age groups to U8–U18', () => {
    expect(BSM_CLUB_AGES).toEqual([
      'U8', 'U9', 'U10', 'U11', 'U12', 'U13', 'U14', 'U15', 'U16', 'U17', 'U18',
    ]);
  });

  it('registers MIX as a gender option', () => {
    expect(BSM_GENDERS).toContain('MIX');
  });

  it('allows MIX only for Club and Elementary', () => {
    expect(BSM_MIX_LEVELS).toEqual(['Club', 'Elementary']);
    expect(isMixGenderAllowed('Club')).toBe(true);
    expect(isMixGenderAllowed('Elementary')).toBe(true);
    for (const level of ['Junior High School', 'Senior High School', 'Universitas', '', 'Other']) {
      expect(isMixGenderAllowed(level)).toBe(false);
    }
  });

  it('resets MIX when the selected level does not support it', () => {
    expect(normalizeGenderForLevel('Club', 'MIX')).toBe('MIX');
    expect(normalizeGenderForLevel('Elementary', 'MIX')).toBe('MIX');
    expect(normalizeGenderForLevel('Senior High School', 'MIX')).toBe('');
    expect(normalizeGenderForLevel('Senior High School', 'MIX', 'Putra')).toBe('Putra');
    expect(normalizeGenderForLevel('Universitas', 'Putri')).toBe('Putri');
    expect(normalizeGenderForLevel('Club', 'Putra')).toBe('Putra');
  });

  it('formats gender values consistently as Men, Women, and MIX', () => {
    expect(formatGenderLabel('Putra')).toBe('Men');
    expect(formatGenderLabel('Male')).toBe('Men');
    expect(formatGenderLabel('Men')).toBe('Men');
    expect(formatGenderLabel('Putri')).toBe('Women');
    expect(formatGenderLabel('Female')).toBe('Women');
    expect(formatGenderLabel('MIX')).toBe('MIX');
    expect(formatGenderLabel('')).toBe('');
  });

  it('normalizes gender and level aliases in faceted filter options', () => {
    const rows = [
      { year: '2026', competition: 'Cup A', level: 'SMA', ageGroup: '', gender: 'Men', team: 'Team A' },
      { year: '2026', competition: 'Cup A', level: 'Senior High School', ageGroup: '', gender: 'Putra', team: 'Team B' },
    ];
    const facets = getFacetedFilterOptions(rows, { level: 'Senior High School', gender: 'Men' });
    expect(facets.level).toEqual(['Senior High School']);
    expect(facets.gender).toEqual(['Putra']);
    expect(facets.team).toEqual(['Team A', 'Team B']);
  });
});

describe('match level and age inference', () => {
  it('detects Elementary from SD, ELEMENTARY, and SEKOLAH DASAR', () => {
    expect(inferMatchLevel({ competition: 'SD Cup 2026' })).toBe('Elementary');
    expect(inferMatchLevel({ competition: 'Elementary League' })).toBe('Elementary');
    expect(inferMatchLevel({ competition: 'Sekolah Dasar Championship' })).toBe('Elementary');
  });

  it('uses strict word boundaries for SD', () => {
    expect(inferMatchLevel({ competition: 'SDM Cup' })).toBe('');
    expect(inferMatchLevel({ competition: 'SDB Championship' })).toBe('');
  });

  it('infers Club from U8–U18 age tags', () => {
    expect(inferMatchLevel({ competition: 'U8 Championship' })).toBe('Club');
    expect(inferMatchLevel({ competition: 'U12 Championship' })).toBe('Club');
    expect(inferMatchLevel({ competition: 'U18 Championship' })).toBe('Club');
  });

  it('extracts U8–U18 age groups from competition names', () => {
    expect(extractMatchAgeGroup({ competition: 'League U8' }, null)).toBe('U8');
    expect(extractMatchAgeGroup({ competition: 'League U10' }, null)).toBe('U10');
    expect(extractMatchAgeGroup({ competition: 'League U18' }, null)).toBe('U18');
  });
});
