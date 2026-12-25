import { describe, it, expect } from 'vitest';
import { buildTeamLineupData } from '../src/js/features/players/team-lineup.js';

describe('team-lineup', () => {
  it('builds Top 5 Offense/Defense/Overall and Starting 5 court slots per 20 minutes', () => {
    const matches = [
      { id: 'm1', home_team: 'Surabaya', opponent: 'Malang', status: 'completed' },
      { id: 'm2', home_team: 'Surabaya', opponent: 'Kediri', status: 'completed' },
    ];
    const players = [
      { id: 'p1', name: 'Mahambera', number: 11, position: 'PG' },
      { id: 'p2', name: 'Wijaya', number: 32, position: 'SG' },
      { id: 'p3', name: 'Abdillah', number: 20, position: 'SF' },
      { id: 'p4', name: 'Indratma', number: 47, position: 'PF' },
      { id: 'p5', name: 'Halzar', number: 9, position: 'C' },
      { id: 'p6', name: 'Kharisma', number: 7, position: 'PF' },
    ];
    const gsMap = {
      m1: {
        homeBox: [
          { name: 'Mahambera', number: 11, minutes: 20, pts: 10, pm2: 4, pa2: 7, pm3: 0, pa3: 1, ftm: 2, fta: 2, orb: 1, drb: 2, ast: 6, stl: 2, blk: 0, tov: 1, pf: 1 },
          { name: 'Wijaya', number: 32, minutes: 20, pts: 18, pm2: 6, pa2: 10, pm3: 2, pa3: 4, ftm: 0, fta: 0, orb: 1, drb: 1, ast: 2, stl: 1, blk: 0, tov: 2, pf: 2 },
          { name: 'Abdillah', number: 20, minutes: 20, pts: 12, pm2: 5, pa2: 8, pm3: 0, pa3: 1, ftm: 2, fta: 2, orb: 2, drb: 6, ast: 2, stl: 4, blk: 3, tov: 1, pf: 1 },
          { name: 'Indratma', number: 47, minutes: 20, pts: 11, pm2: 5, pa2: 9, pm3: 0, pa3: 0, ftm: 1, fta: 2, orb: 3, drb: 5, ast: 1, stl: 3, blk: 2, tov: 1, pf: 2 },
          { name: 'Halzar', number: 9, minutes: 20, pts: 9, pm2: 4, pa2: 7, pm3: 0, pa3: 0, ftm: 1, fta: 2, orb: 2, drb: 4, ast: 0, stl: 1, blk: 2, tov: 1, pf: 1 },
          { name: 'Kharisma', number: 7, minutes: 10, pts: 4, pm2: 2, pa2: 4, pm3: 0, pa3: 0, ftm: 0, fta: 0, orb: 0, drb: 1, ast: 0, stl: 0, blk: 0, tov: 1, pf: 1 },
        ],
        awayBox: [],
      },
      m2: { homeBox: [], awayBox: [] },
    };

    const res = buildTeamLineupData({ matches, teamName: 'Surabaya', gsMap, players });
    expect(res).not.toBeNull();
    expect(res.basisLabel).toBe('Per 20 Min Played');
    expect(res.topOffense).toHaveLength(5);
    expect(res.topDefense).toHaveLength(5);
    expect(res.topOverall).toHaveLength(5);
    expect(res.topOffense[0].name).toBe('Wijaya');
    expect(res.topDefense[0].name).toBe('Abdillah');
    expect(res.starting5.map(s => s.slot)).toEqual(['PG', 'SG', 'SF', 'PF', 'C']);
    expect(res.balance.offAvg).toBeGreaterThan(0);
    expect(res.balance.defAvg).toBeGreaterThan(0);
  });
});
