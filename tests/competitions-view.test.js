import { describe, it, expect } from 'vitest';
import {
  applyCompetitionFilterChange,
  buildCompetitionLeaders,
  competitionGroupLabel,
  computeCompetitionStandings,
  filterCompetitions,
  getCompetitionFilterOptions,
  groupMatchesByCompetition,
} from '../src/features/matches/competitions/index.js';

const match = (id, home, away, homeScore, awayScore, status = 'completed') => ({
  id,
  home_team: home,
  opponent: away,
  home_score: homeScore,
  away_score: awayScore,
  status,
});

describe('FIBA team standings', () => {
  it('computes PTS = 2W + 1L, PF, PA, differential, and ranks by PTS → +/- → PF', () => {
    const rows = computeCompetitionStandings([
      match('m1', 'Team A', 'Team C', 70, 60),
      match('m2', 'Team A', 'Team B', 65, 72),
      match('m3', 'Team B', 'Team D', 80, 55),
      match('m4', 'Team C', 'Team D', 60, 50),
      match('m5', 'Team A', 'Team D', 99, 99, 'scheduled'), // ignored
    ]);

    expect(rows.map(r => r.team)).toEqual(['Team B', 'Team A', 'Team C', 'Team D']);

    const byTeam = Object.fromEntries(rows.map(r => [r.team, r]));
    expect(byTeam['Team B']).toMatchObject({ gp: 2, w: 2, l: 0, pts: 4, pf: 152, pa: 120, diff: 32, rank: 1 });
    expect(byTeam['Team A']).toMatchObject({ gp: 2, w: 1, l: 1, pts: 3, pf: 135, pa: 132, diff: 3, rank: 2 });
    expect(byTeam['Team C']).toMatchObject({ gp: 2, w: 1, l: 1, pts: 3, pf: 120, pa: 120, diff: 0, rank: 3 });
    expect(byTeam['Team D']).toMatchObject({ gp: 2, w: 0, l: 2, pts: 2, pf: 105, pa: 140, diff: -35, rank: 4 });
  });

  it('uses point differential then points-for as tie-breakers', () => {
    const rows = computeCompetitionStandings([
      match('m1', 'Big Win', 'X', 100, 40),
      match('m2', 'Close Win', 'Y', 60, 50),
    ]);
    expect(rows.map(r => r.team)).toEqual(['Big Win', 'Close Win', 'Y', 'X']);
    expect(rows[0]).toMatchObject({ pts: 2, diff: 60 });
    expect(rows[1]).toMatchObject({ pts: 2, diff: 10 });
  });

  it('keeps standings of different competitions separate', () => {
    const matches = [
      { ...match('m1', 'Alpha', 'Beta', 70, 60), competition: 'League A' },
      { ...match('m2', 'Gamma', 'Delta', 80, 50), competition: 'League B' },
    ];
    const groups = groupMatchesByCompetition(matches, {
      m1: { competition: 'League A' },
      m2: { competition: 'League B' },
    });
    expect(groups.map(g => g.competition)).toEqual(['League A', 'League B']);
    expect(computeCompetitionStandings(groups[0].matches).map(r => r.team)).toEqual(['Alpha', 'Beta']);
    expect(computeCompetitionStandings(groups[1].matches).map(r => r.team)).toEqual(['Gamma', 'Delta']);
  });

  it('splits standings by competition name, level, gender, and Club age group', () => {
    const matches = [
      { ...match('m1', 'A1', 'A2', 70, 60), competition: 'Champion Hoops League' },
      { ...match('m2', 'B1', 'B2', 70, 60), competition: 'Champion Hoops League' },
      { ...match('m3', 'C1', 'C2', 70, 60), competition: 'Champion Hoops League' },
      { ...match('m4', 'D1', 'D2', 70, 60), competition: 'DBL U12' },
      { ...match('m5', 'E1', 'E2', 70, 60), competition: 'DBL U12' },
      { ...match('m6', 'F1', 'F2', 70, 60), competition: 'SD Cup' },
      { ...match('m7', 'G1', 'G2', 70, 60), competition: 'SD Cup' },
    ];
    const groups = groupMatchesByCompetition(matches, {
      m1: { competition: 'Champion Hoops League', level: 'Senior High School', gender: 'Putra', year: '2026' },
      m2: { competition: 'Champion Hoops League', level: 'Senior High School', gender: 'Putri', year: '2026' },
      m3: { competition: 'Champion Hoops League', level: 'Junior High School', gender: 'Putra', year: '2026' },
      m4: { competition: 'DBL U12', level: 'Club', gender: 'MIX', ageGroup: 'U12', year: '2026' },
      m5: { competition: 'DBL U12', level: 'Club', gender: 'MIX', ageGroup: 'U14', year: '2026' },
      // Age group is not part of the identity for non-Club levels.
      m6: { competition: 'SD Cup', level: 'Elementary', gender: 'Putra', ageGroup: 'U10', year: '2026' },
      m7: { competition: 'SD Cup', level: 'Elementary', gender: 'Putra', ageGroup: 'U12', year: '2026' },
    });

    expect(groups.map(g => competitionGroupLabel(g))).toEqual([
      'Champion Hoops League (Junior High School · Men)',
      'Champion Hoops League (Senior High School · Men)',
      'Champion Hoops League (Senior High School · Women)',
      'DBL U12 (Club · MIX · U12)',
      'DBL U12 (Club · MIX · U14)',
      'SD Cup (Elementary · Men)',
    ]);
    expect(groups.find(g => g.competition === 'SD Cup').matches).toHaveLength(2);
  });

  it('breaks a two-team tie by their head-to-head result before overall differential', () => {
    const rows = computeCompetitionStandings([
      match('m1', 'Team A', 'Team B', 70, 60),
      match('m2', 'Team X', 'Team A', 100, 50),
      match('m3', 'Team B', 'Team Y', 100, 50),
    ]);
    expect(rows.map(r => [r.team, r.pts])).toEqual([
      ['Team A', 3],
      ['Team B', 3],
      ['Team X', 2],
      ['Team Y', 1],
    ]);
    // Team B has the better overall differential, but Team A won the direct game.
    expect(rows[0]).toMatchObject({ diff: -40 });
    expect(rows[1]).toMatchObject({ diff: 40 });
  });

  it('applies the FIBA mini-table differential for a three-team tie', () => {
    const rows = computeCompetitionStandings([
      match('m1', 'Team A', 'Team B', 80, 70),
      match('m2', 'Team C', 'Team A', 90, 60),
      match('m3', 'Team B', 'Team C', 100, 60),
      match('m4', 'Team A', 'Team D', 150, 40),
      match('m5', 'Team B', 'Team D', 60, 59),
      match('m6', 'Team C', 'Team D', 60, 59),
    ]);
    expect(rows.map(r => r.team)).toEqual(['Team B', 'Team C', 'Team A', 'Team D']);
    expect(rows.slice(0, 3).map(r => r.pts)).toEqual([5, 5, 5]);
    // Overall differential would put A first, but the games between the tied
    // teams give B (+30) and C (-10) the edge over A (-20).
    expect(Object.fromEntries(rows.map(r => [r.team, r.diff]))).toMatchObject({
      'Team A': 90,
      'Team B': 31,
      'Team C': -9,
    });
  });
});

describe('FIBA official leaders (per game)', () => {
  const players = [
    { name: 'Alpha', team: 'A', gp: 3, ppg: 20, rpg: 5, apg: 4, spg: 1, bpg: 0.3, effPg: 18 },
    { name: 'Bravo', team: 'B', gp: 3, ppg: 15, rpg: 12, apg: 2, spg: 2, bpg: 0.5, effPg: 24 },
    { name: 'Charlie', team: 'C', gp: 1, ppg: 40, rpg: 15, apg: 10, spg: 5, bpg: 4, effPg: 50 },
    { name: 'Delta', team: 'D', gp: 2, ppg: 10, rpg: 6, apg: 8, spg: 3, bpg: 1, effPg: 16 },
  ];

  it('ranks every category per game and respects the minimum games filter', () => {
    const groups = buildCompetitionLeaders(players, { minGp: 2 });
    const byId = Object.fromEntries(groups.map(g => [g.id, g]));

    expect(byId.pts.rows.map(p => p.name)).toEqual(['Alpha', 'Bravo', 'Delta']);
    expect(byId.reb.rows.map(p => p.name)).toEqual(['Bravo', 'Delta', 'Alpha']);
    expect(byId.ast.rows.map(p => p.name)).toEqual(['Delta', 'Alpha', 'Bravo']);
    expect(byId.stl.rows.map(p => p.name)).toEqual(['Delta', 'Bravo', 'Alpha']);
    expect(byId.blk.rows.map(p => p.name)).toEqual(['Delta', 'Bravo', 'Alpha']);

    // Charlie has the highest raw stats but only 1 GP, so he is excluded at min 2.
    expect(byId.eff.rows[0].name).toBe('Bravo');
    expect(byId.eff.rows[0].valueText).toBe('24.0');
    expect(byId.eff.rows.some(p => p.name === 'Charlie')).toBe(false);
  });

  it('includes all six FIBA categories in stable order', () => {
    const groups = buildCompetitionLeaders(players, { minGp: 1 });
    expect(groups.map(g => g.label)).toEqual(['PTS', 'REB', 'AST', 'STL', 'BLK', 'EFF']);
    expect(groups.find(g => g.id === 'eff').rows[0].name).toBe('Charlie');
  });

  it('ranks by season totals when mode is total', () => {
    const totalPlayers = [
      { name: 'Alpha', team: 'A', gp: 3, pts: 60, trb: 15, ast: 12, stl: 3, blk: 1, eff: 54, ppg: 20, rpg: 5, apg: 4, spg: 1, bpg: 0.3, effPg: 18 },
      { name: 'Bravo', team: 'B', gp: 1, pts: 30, trb: 10, ast: 5, stl: 2, blk: 2, eff: 30, ppg: 30, rpg: 10, apg: 5, spg: 2, bpg: 2, effPg: 30 },
    ];
    const groups = buildCompetitionLeaders(totalPlayers, { minGp: 1, mode: 'total' });
    const byId = Object.fromEntries(groups.map(g => [g.id, g]));

    expect(byId.pts.rows.map(p => p.name)).toEqual(['Alpha', 'Bravo']);
    expect(byId.pts.rows[0].valueText).toBe('60');
    expect(byId.reb.rows[0].valueText).toBe('15');
    expect(byId.blk.rows.map(p => p.name)).toEqual(['Bravo', 'Alpha']);
    expect(byId.eff.rows[0].valueText).toBe('54');
  });
});

describe('Competitions filters', () => {
  it('shows U8–U18 only for Club and exposes MIX only for Club/Elementary', () => {
    expect(getCompetitionFilterOptions('Club')).toEqual({
      showAgeGroup: true,
      genders: ['Putra', 'Putri', 'MIX'],
    });
    expect(getCompetitionFilterOptions('Elementary')).toEqual({
      showAgeGroup: false,
      genders: ['Putra', 'Putri', 'MIX'],
    });
    expect(getCompetitionFilterOptions('Senior High School')).toEqual({
      showAgeGroup: false,
      genders: ['Putra', 'Putri'],
    });
  });

  it('resets age group and MIX cleanly when level changes', () => {
    const club = { level: 'Club', ageGroup: 'U12', gender: 'MIX' };
    expect(applyCompetitionFilterChange(club, 'level', 'Senior High School')).toMatchObject({
      level: 'Senior High School',
      ageGroup: '',
      gender: '',
    });
    expect(applyCompetitionFilterChange(club, 'level', 'Elementary')).toMatchObject({
      level: 'Elementary',
      ageGroup: '',
      gender: 'MIX',
    });
    expect(applyCompetitionFilterChange(club, 'ageGroup', 'U16')).toMatchObject({
      ageGroup: 'U16',
    });
  });

  it('scopes competitions by year, name, level, Club age group, and gender', () => {
    const competitions = [
      { id: 'c1', name: 'DBL U12', year: 2026, level: 'Club', ageGroup: 'U12', gender: 'MIX', status: 'ongoing' },
      { id: 'c2', name: 'DBL U16', year: 2025, level: 'Club', ageGroup: 'U16', gender: 'Putra', status: 'ongoing' },
      { id: 'c3', name: 'School Cup', year: 2026, level: 'Senior High School', ageGroup: '', gender: 'Putri', status: 'completed' },
    ];

    expect(filterCompetitions(competitions, { year: '2026', status: 'ongoing' }).map(c => c.id)).toEqual(['c1']);
    expect(filterCompetitions(competitions, { level: 'Club', ageGroup: 'U16' }).map(c => c.id)).toEqual(['c2']);
    expect(filterCompetitions(competitions, { gender: 'MIX' }).map(c => c.id)).toEqual(['c1']);
    expect(filterCompetitions(competitions, { competition: 'School Cup' }).map(c => c.id)).toEqual(['c3']);
  });

  it('matches Club competitions when age group uses snake_case age_group', () => {
    const competitions = [
      { id: 'c1', name: 'Club Cup', year: 2026, level: 'Club', age_group: 'U14', gender: 'Putra', status: 'ongoing' },
    ];
    expect(filterCompetitions(competitions, { level: 'Club', ageGroup: 'U14' }).map(c => c.id)).toEqual(['c1']);
    expect(filterCompetitions(competitions, { level: 'Club', ageGroup: 'U16' })).toEqual([]);
  });
});
