import { describe, it, expect } from 'vitest';
import {
  parseTeamScoringBreakdown,
  hasTeamScoringBreakdown,
} from '../src/features/sync-export/competition-sync.js';
import { buildScoringBreakdown } from '../src/features/stats/team-analytics/data.js';

describe('parseTeamScoringBreakdown', () => {
  const sampleData = {
    tm: {
      '1': {
        name: 'Team A',
        tot_sPointsInThePaint: 36,
        tot_sPointsFromTurnovers: 6,
        tot_sPointsFastBreak: 9,
        tot_sPointsSecondChance: 11,
        tot_sBenchPoints: 20,
      },
      '2': {
        name: 'Team B',
        tot_sPointsInThePaint: 22,
        tot_sPointsFromTurnovers: 20,
        tot_sPointsFastBreak: 7,
        tot_sPointsSecondChance: 5,
        tot_sBenchPoints: 52,
      },
    },
  };

  it('parses all five scoring breakdown fields for home and away', () => {
    const rows = parseTeamScoringBreakdown(sampleData, {
      matchId: 'm-1',
      homeName: 'Spartan Jogja',
      awayName: 'Rivals',
    });

    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      id: 'm-1|home',
      match_id: 'm-1',
      team_id: 'home',
      team_name: 'Spartan Jogja',
      pts_paint: 36,
      pts_from_tov: 6,
      pts_fastbreak: 9,
      pts_second_chance: 11,
      pts_bench: 20,
    });
    expect(rows[1]).toMatchObject({
      id: 'm-1|away',
      match_id: 'm-1',
      team_id: 'away',
      team_name: 'Rivals',
      pts_paint: 22,
      pts_from_tov: 20,
      pts_fastbreak: 7,
      pts_second_chance: 5,
      pts_bench: 52,
    });
  });

  it('swaps tm 1 and tm 2 when swapped is true', () => {
    const rows = parseTeamScoringBreakdown(sampleData, {
      matchId: 'm-2',
      homeName: 'Rivals',
      awayName: 'Spartan Jogja',
      swapped: true,
    });

    expect(rows[0]).toMatchObject({ team_id: 'home', team_name: 'Rivals', pts_paint: 22, pts_bench: 52 });
    expect(rows[1]).toMatchObject({ team_id: 'away', team_name: 'Spartan Jogja', pts_paint: 36, pts_bench: 20 });
  });

  it('falls back to summing non-starter player points for pts_bench', () => {
    const data = {
      tm: {
        '1': {
          name: 'Home',
          tot_sPointsInThePaint: 18,
          pl: {
            p1: { starter: 1, sPoints: 14 },
            p2: { starter: 0, sPoints: 12 },
            p3: { starter: 0, sPoints: 8 },
          },
        },
        '2': {
          name: 'Away',
          tot_sPointsInThePaint: 10,
          pl: [
            { sPoints: 10 },
          ],
        },
      },
    };

    const rows = parseTeamScoringBreakdown(data, { matchId: 'm-3' });
    expect(rows[0].pts_bench).toBe(20);
    expect(rows[1].pts_bench).toBeNull();
  });

  it('returns empty array when data or scoring keys are missing', () => {
    expect(parseTeamScoringBreakdown(null, { matchId: 'm-4' })).toEqual([]);
    expect(parseTeamScoringBreakdown(sampleData, {})).toEqual([]);
    expect(parseTeamScoringBreakdown({ tm: { '1': { name: 'A' }, '2': { name: 'B' } } }, { matchId: 'm-4' })).toEqual([]);
  });
});

describe('hasTeamScoringBreakdown', () => {
  it('distinguishes empty/null rows from populated rows including zero', () => {
    expect(hasTeamScoringBreakdown([])).toBe(false);
    expect(hasTeamScoringBreakdown([{ pts_paint: null, pts_bench: null }])).toBe(false);
    expect(hasTeamScoringBreakdown([{ pts_paint: 0 }])).toBe(true);
  });
});

describe('buildScoringBreakdown', () => {
  it('aggregates across home and away views and ignores unsynced matches in averages', () => {
    const views = [
      { m: { id: 'm1' }, mySide: 'home', oppSide: 'away', myScore: 60 },
      { m: { id: 'm2' }, mySide: 'away', oppSide: 'home', myScore: 40 },
      { m: { id: 'm3' }, mySide: 'home', oppSide: 'away', myScore: 50 }, // unsynced
    ];
    const teamStatsList = [
      { match_id: 'm1', team_id: 'home', team_name: 'Spartan', pts_paint: 24, pts_from_tov: 12, pts_fastbreak: 10, pts_second_chance: 8, pts_bench: 16 },
      { match_id: 'm1', team_id: 'away', team_name: 'Opp 1', pts_paint: 20, pts_from_tov: 14, pts_fastbreak: 6, pts_second_chance: 8, pts_bench: 12 },
      { match_id: 'm2', team_id: 'home', team_name: 'Opp 2', pts_paint: 30, pts_from_tov: 10, pts_fastbreak: 14, pts_second_chance: 6, pts_bench: 18 },
      { match_id: 'm2', team_id: 'away', team_name: 'Spartan', pts_paint: 16, pts_from_tov: 8, pts_fastbreak: 10, pts_second_chance: 4, pts_bench: 14 },
    ];

    const res = buildScoringBreakdown(views, teamStatsList, 'Spartan');
    expect(res.trackedGp).toBe(2);
    expect(res.totalGp).toBe(3);

    const paint = res.cards.find(c => c.key === 'pts_paint');
    expect(paint).toMatchObject({
      label: 'Points in the Paint',
      teamAvg: '20.0',
      oppAvg: '25.0',
      teamTotal: 40,
      oppTotal: 50,
      share: '40.0%',
      better: false,
      hasData: true,
    });

    const fb = res.cards.find(c => c.key === 'pts_fastbreak');
    expect(fb).toMatchObject({
      teamAvg: '10.0',
      oppAvg: '10.0',
      barPct: 50,
      better: true,
    });
  });

  it('handles zero tracked games and team_name fallback', () => {
    const emptyRes = buildScoringBreakdown(
      [{ m: { id: 'm1' }, mySide: 'home', oppSide: 'away', myScore: 50 }],
      [],
      'Spartan',
    );
    expect(emptyRes.trackedGp).toBe(0);
    expect(emptyRes.cards.every(c => c.teamAvg === 'N/A' && c.oppAvg === 'N/A' && !c.hasData)).toBe(true);

    const fallbackRes = buildScoringBreakdown(
      [{ m: { id: 'm1' }, mySide: 'home', oppSide: 'away', myScore: 40 }],
      [
        { match_id: 'm1', team_name: 'Spartan', pts_paint: 20, pts_from_tov: 0, pts_fastbreak: 0, pts_second_chance: 0, pts_bench: 0 },
        { match_id: 'm1', team_name: 'Rivals', pts_paint: 10, pts_from_tov: 0, pts_fastbreak: 0, pts_second_chance: 0, pts_bench: 0 },
      ],
      'spartan',
    );
    const paint = fallbackRes.cards.find(c => c.key === 'pts_paint');
    expect(paint.teamAvg).toBe('20.0');
    expect(paint.oppAvg).toBe('10.0');
    expect(paint.better).toBe(true);
    const tov = fallbackRes.cards.find(c => c.key === 'pts_from_tov');
    expect(tov.barPct).toBe(50);
  });
});
