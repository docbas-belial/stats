import { describe, it, expect } from 'vitest';
import {
  extractMatchYear,
  normalizeGender,
  normalizeMatchLevel,
  extractMatchAgeGroup,
  buildMatchMetaMap,
  filterMatchesByScope,
  aggregateTeamMatches,
  aggregatePlayerStats,
  filterMatchesByPlayer,
} from '../src/js/shared/utils/match-utils.js';

describe('match-utils', () => {
  it('extracts match year and ageGroup from gs_match_ or match fallback', () => {
    expect(extractMatchYear({ date: '2025-08-12' }, null)).toBe('2025');
    expect(extractMatchYear({ date: '2025-08-12' }, { year: 2024 })).toBe('2024');
    expect(extractMatchAgeGroup({ competition: 'Kejurda U16 Putra' }, null)).toBe('U16');
    expect(extractMatchAgeGroup({ competition: 'League', ageGroup: 'U14' }, null)).toBe('U14');
    expect(extractMatchAgeGroup({ competition: 'League', ageGroup: 'U14' }, { ageGroup: 'U18' })).toBe('U18');
    expect(extractMatchYear({ season: '2026/2027' }, null)).toBe('2026');
  });

  it('uses explicit competition season before the match calendar date', () => {
    const { metaByMatch } = buildMatchMetaMap([
      { id: 'm1', date: '2026-01-10', competition: 'League', home_team: 'A', opponent: 'B' },
    ], [null], [{ name: 'League', season: '2025/2026' }]);
    expect(metaByMatch.m1.year).toBe('2025');
  });

  it('normalizes Genius Sports gender labels without falling back to Women', () => {
    expect(normalizeGender('Men')).toBe('Putra');
    expect(normalizeGender('Male')).toBe('Putra');
    expect(normalizeGender('Boys')).toBe('Putra');
    expect(normalizeGender('Women')).toBe('Putri');
    expect(normalizeGender('Female')).toBe('Putri');
    expect(normalizeGender('unknown')).toBe('');
  });

  it('normalizes raw school level labels before filtering', () => {
    expect(normalizeMatchLevel('SMA')).toBe('Senior High School');
    expect(normalizeMatchLevel('High School')).toBe('Senior High School');
    expect(normalizeMatchLevel('DBL Yogyakarta Series')).toBe('Senior High School');
    const { metaByMatch } = buildMatchMetaMap([
      { id: 'm1', competition: 'DBL Yogyakarta Series', home_team: 'SMA OLIFANT', opponent: 'SMA A' },
    ], [{ level: 'High School', gender: 'Men', year: '2026' }]);
    expect(metaByMatch.m1).toMatchObject({ level: 'Senior High School', gender: 'Putra', year: '2026' });
  });

  it('filters matches by scope including Club ageGroup and gender', () => {
    const matches = [
      { id: 'm1', date: '2025-02-01', competition: 'DBL', home_team: 'SMA A', opponent: 'SMA B', status: 'completed' },
      { id: 'm2', date: '2025-03-01', competition: 'Kejurda', home_team: 'Club X', opponent: 'Club Y', status: 'completed' },
    ];
    const gsEntries = [
      { year: '2025', level: 'Senior High School', gender: 'Putra' },
      { year: '2025', level: 'Club', ageGroup: 'U16', gender: 'Putri' },
    ];
    const { metaByMatch } = buildMatchMetaMap(matches, gsEntries);

    expect(filterMatchesByScope(matches, metaByMatch, { level: 'Club', ageGroup: 'U16' }).map(m => m.id)).toEqual(['m2']);
    expect(filterMatchesByScope(matches, metaByMatch, { gender: 'Putra' }).map(m => m.id)).toEqual(['m1']);
  });

  it('matches normalized metadata values and numeric year filters', () => {
    const matches = [{ id: 'm1', home_team: 'Team A', opponent: 'Team B', competition: 'League' }];
    expect(filterMatchesByScope(matches, {
      m1: { year: 2025, level: 'Senior High School', gender: 'Men' },
    }, { year: '2025', level: 'SMA', gender: 'Putra' })).toEqual(matches);
  });

  it('resolves duplicate competition names through in-memory shot metadata', () => {
    const matches = [
      { id: 'm1', competition: 'DBL Yogyakarta Series', notes: 'Synced from Genius Sports (Match #4960701)' },
    ];
    const comps = [
      { name: 'DBL Yogyakarta Series', compId: '49609', gender: 'Putri', level: 'Senior High School' },
      { name: 'DBL Yogyakarta Series', compId: '49607', gender: 'Putra', level: 'Senior High School' },
    ];
    const { metaByMatch } = buildMatchMetaMap(
      matches,
      [null],
      comps,
      [{ gs_match_id: '4960701', competition_id: '49607' }],
      { '4960701': 'm1' },
    );
    expect(metaByMatch.m1).toMatchObject({ gender: 'Putra' });
  });

  it('falls back to competition metadata and name inference when gs_match_ is missing', () => {
    const matches = [
      { id: 'm1', date: '2026-01-10', competition: 'DBL Yogyakarta Series', home_team: 'SMA A', opponent: 'SMA B', status: 'completed' },
      { id: 'm2', date: '2026-01-12', competition: 'Bonding Development League U13', home_team: 'Club X Putri', opponent: 'Club Y', status: 'completed' },
    ];
    const compList = [
      { name: 'DBL Yogyakarta Series', level: 'Senior High School', gender: 'Putra', year: '2026' },
    ];
    const { metaByMatch } = buildMatchMetaMap(matches, [null, null], compList);

    expect(metaByMatch.m1).toEqual({ year: '2026', level: 'Senior High School', ageGroup: '', gender: 'Putra' });
    expect(metaByMatch.m2).toEqual({ year: '2026', level: 'Club', ageGroup: 'U13', gender: 'Putri' });
  });

  it('aggregates team and player stats across gs_match_ and player_match_stats sources', () => {
    const matches = [
      { id: 'm1', home_team: 'Team A', opponent: 'Team B', home_score: 60, away_score: 50, status: 'completed' },
      { id: 'm2', home_team: 'Team B', opponent: 'Team A', home_score: 45, away_score: 55, status: 'completed' },
    ];
    const gsMap = {
      m1: {
        homeBox: [{ name: 'Budi', number: 7, minutes: 30, pts: 20, pm2: 6, pa2: 10, pm3: 2, pa3: 4, ftm: 2, fta: 2, orb: 1, drb: 4, ast: 5, stl: 2, blk: 1, tov: 2, pf: 1 }],
        awayBox: [{ name: 'Andi', number: 10, minutes: 28, pts: 18, pm2: 6, pa2: 12, pm3: 2, pa3: 5, ftm: 0, fta: 0, orb: 2, drb: 3, ast: 3, stl: 1, blk: 0, tov: 3, pf: 2 }],
      },
      m2: null,
    };
    const players = [
      { id: 'p-budi', name: 'Budi', number: 7 },
      { id: 'p-andi', name: 'Andi', number: 10 },
    ];
    const pmsMap = {
      m2_p_budi: { match_id: 'm2', player_id: 'p-budi', team: 'away', pts: 3, pm3: 1, pa3: 1, ast: 1 },
      m2_p_andi: { match_id: 'm2', player_id: 'p-andi', team: 'home', pts: 2, pm2: 1, pa2: 1 },
    };

    const teamA = aggregateTeamMatches(matches, 'Team A', { gsMap, pmsMap });
    expect(teamA.gp).toBe(2);
    expect(teamA.wins).toBe(2);
    expect(teamA.losses).toBe(0);
    expect(teamA.ts.pts).toBe(23);
    expect(teamA.os.pts).toBe(20);

    const pStats = aggregatePlayerStats(matches, { gsMap, players, pmsMap });
    const budi = pStats.find(p => p.id === 'p-budi');
    expect(budi.gp).toBe(2);
    expect(budi.pts).toBe(23);
    expect(budi.ast).toBe(6);
    expect(budi.ppg).toBeCloseTo(11.5);
  });

  it('filters matches by player name and team across gs_match_ and player_match_stats', () => {
    const matches = [
      { id: 'm1', home_team: 'Team A', opponent: 'Team B', status: 'completed' },
      { id: 'm2', home_team: 'Team B', opponent: 'Team A', status: 'completed' },
      { id: 'm3', home_team: 'Team A', opponent: 'Team C', status: 'completed' },
    ];
    const gsMap = {
      m1: { homeBox: [{ name: 'Budi', pts: 10 }], awayBox: [{ name: 'Andi', pts: 8 }] },
      m2: null,
      m3: { homeBox: [{ name: 'Citra', pts: 12 }], awayBox: [] },
    };
    const players = [
      { id: 'p-budi', name: 'Budi' },
      { id: 'p-andi', name: 'Andi' },
    ];
    const pmsMap = {
      m2_p_budi: { match_id: 'm2', player_id: 'p-budi', team: 'away', pts: 6 },
    };

    expect(
      filterMatchesByPlayer(matches, { gsMap, players, pmsMap, teamFilter: 'Team A', playerName: 'Budi' }).map(m => m.id),
    ).toEqual(['m1', 'm2']);
    expect(
      filterMatchesByPlayer(matches, { gsMap, players, pmsMap, teamFilter: 'Team A', playerName: 'Andi' }).map(m => m.id),
    ).toEqual([]);
  });
});
