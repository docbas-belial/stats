import { describe, it, expect } from 'vitest';
import {
  percentileRank,
  percentileToRating,
  ratingToGrade,
  buildPlayerReportData,
} from '../src/js/services/player-report-cards.js';

describe('player-report-cards', () => {
  it('computes percentile rank, 40-99 rating scale, and letter grades', () => {
    expect(percentileRank(20, [5, 10, 15, 20])).toBe(75);
    expect(percentileToRating(0)).toBe(40);
    expect(percentileToRating(100)).toBe(99);
    expect(ratingToGrade(95)).toBe('A+');
    expect(ratingToGrade(86)).toBe('A-');
    expect(ratingToGrade(70)).toBe('C+');
  });

  it('builds complete 4-card player report data with team & event context', () => {
    const matches = [
      { id: 'm1', date: '2026-11-05', home_team: 'Surabaya', opponent: 'Malang', home_score: 54, away_score: 24, status: 'completed', competition: 'POPDA XV' },
      { id: 'm2', date: '2026-11-06', home_team: 'Surabaya', opponent: 'Jombang', home_score: 51, away_score: 13, status: 'completed', competition: 'POPDA XV' },
    ];
    const gsMap = {
      m1: {
        homeBox: [
          { name: 'Rayina', number: 21, minutes: 21.5, pts: 14, pm2: 4, pa2: 6, pm3: 1, pa3: 3, ftm: 3, fta: 4, orb: 4, drb: 3, ast: 0, stl: 4, blk: 1, tov: 2, pf: 0 },
          { name: 'Paola', number: 7, minutes: 20, pts: 8, pm2: 4, pa2: 8, pm3: 0, pa3: 1, ftm: 0, fta: 0, orb: 1, drb: 2, ast: 3, stl: 1, blk: 0, tov: 1, pf: 1 },
        ],
        awayBox: [
          { name: 'Opponent A', number: 10, minutes: 25, pts: 10, pm2: 4, pa2: 10, pm3: 0, pa3: 2, ftm: 2, fta: 4, orb: 1, drb: 3, ast: 1, stl: 1, blk: 0, tov: 4, pf: 2 },
        ],
      },
      m2: {
        homeBox: [
          { name: 'Rayina', number: 21, minutes: 22.75, pts: 11, pm2: 5, pa2: 10, pm3: 0, pa3: 1, ftm: 1, fta: 2, orb: 2, drb: 2, ast: 1, stl: 3, blk: 1, tov: 0, pf: 1 },
          { name: 'Paola', number: 7, minutes: 18, pts: 10, pm2: 5, pa2: 9, pm3: 0, pa3: 0, ftm: 0, fta: 2, orb: 0, drb: 3, ast: 2, stl: 2, blk: 0, tov: 2, pf: 2 },
        ],
        awayBox: [
          { name: 'Opponent B', number: 9, minutes: 20, pts: 6, pm2: 3, pa2: 9, pm3: 0, pa3: 3, ftm: 0, fta: 0, orb: 0, drb: 2, ast: 0, stl: 0, blk: 0, tov: 3, pf: 1 },
        ],
      },
    };

    const report = buildPlayerReportData({
      scopedMatches: matches,
      teamName: 'Surabaya',
      playerName: 'Rayina',
      gsMap,
    });

    expect(report).not.toBeNull();
    expect(report.player.gp).toBe(2);
    expect(report.player.winPct).toBe(100);
    expect(report.stats.pts).toBe(25);
    expect(report.stats.trb).toBe(11);
    expect(report.teamRanks.ppg).toBe(1);
    expect(report.share.pts).toBeCloseTo((25 / 43) * 100, 1);
    expect(report.stats.ratings.ovr).toBeGreaterThanOrEqual(40);
    expect(report.stats.ratings.ovr).toBeLessThanOrEqual(99);
    expect(report.gameRows).toHaveLength(2);
    expect(report.insights.cards).toHaveLength(4);
    expect(report.stageSplit).toBeNull();
  });
});
