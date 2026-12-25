import { describe, it, expect } from 'vitest';
import {
  percentileRank,
  percentileToRating,
  ratingToGrade,
  applyBayesianShrinkage,
  computeAtRimFreq,
  derivePlayerArchetype,
  buildPlayerReportData,
} from '../src/js/features/players/player-report-cards.js';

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
    expect(report.stats.hybrid.usgPctVal).toBeGreaterThan(0);
    expect(report.stats.hybrid.astToRatio).toBeCloseTo(1 / 2, 2);
    expect(report.stats.hybrid.ftr).toBeCloseTo(6 / 20, 2);
    expect(report.stats.hybrid.threePar).toBeCloseTo(4 / 20, 2);
    expect(report.stats.hybrid.ptsPer40).toBeGreaterThan(0);
    expect(report.stats.archetype).toBeTruthy();
    expect(report.stats.archetype.startsWith('+')).toBe(false);
  });

  it('applies Bayesian shrinkage to prevent low-minute rating inflation', () => {
    const lowMin = applyBayesianShrinkage(98, 5, 35);
    const highMin = applyBayesianShrinkage(98, 140, 35);
    expect(lowMin).toBeLessThan(60);
    expect(highMin).toBeGreaterThan(85);
    expect(applyBayesianShrinkage(80, 0, 35)).toBe(50);
  });

  it('computes At-Rim Freq from shot coordinates and falls back to 2PA/FGA', () => {
    expect(computeAtRimFreq([], 8, 10)).toBeCloseTo(80, 1);
    expect(computeAtRimFreq([], 0, 0)).toBeNull();

    // Basket at (750, 1242.5) -> nx=5.625, ny=50 maps near rim; nx=25, ny=50 is perimeter
    const shots = [
      { nx: 5.6, ny: 50, made: true, shotDesc: '2PT' },
      { nx: 5.6, ny: 50, made: false, shotDesc: '2PT' },
      { nx: 25, ny: 50, made: true, shotDesc: '3PT' },
    ];
    expect(computeAtRimFreq(shots, 2, 3)).toBeCloseTo((2 / 3) * 100, 1);
  });

  it('derives clean archetype tags without leading plus signs', () => {
    const arch = derivePlayerArchetype({
      percentiles: { scoring: 75, playmaking: 78, defense: 50, rebound: 40, efficiency: 60 },
      ratings: { finishing: 72, shooting: 70 },
      hybrid: { usgPctVal: 25, astToRatio: 2.1, threePar: 0.3, atRimFreq: 40 },
    });
    expect(arch).toBe('PRIMARY CREATOR');
    expect(arch.startsWith('+')).toBe(false);
  });

  it('builds player report across all teams when teamName is omitted', () => {
    const matches = [
      { id: 'm1', date: '2025-01-10', home_team: 'Team A', opponent: 'Team B', home_score: 70, away_score: 60, status: 'completed' },
      { id: 'm2', date: '2026-02-15', home_team: 'Team C', opponent: 'Team D', home_score: 55, away_score: 62, status: 'completed' },
    ];
    const gsMap = {
      m1: { homeBox: [{ name: 'Raka Pratama', number: 7, minutes: 25, pts: 18, pm2: 6, pa2: 10, ast: 4, drb: 3 }], awayBox: [] },
      m2: { homeBox: [{ name: 'Raka Pratama', number: 7, minutes: 30, pts: 12, pm2: 4, pa2: 8, ast: 2, drb: 5 }], awayBox: [] },
    };

    const report = buildPlayerReportData({
      scopedMatches: matches,
      teamName: '',
      playerName: 'Raka Pratama',
      gsMap,
    });

    expect(report).not.toBeNull();
    expect(report.player.gp).toBe(2);
    expect(report.gameRows).toHaveLength(2);
    expect(report.player.team).toBe('Team A / Team C');
  });

  it('does not match an opposing player by jersey number when teamName is omitted', () => {
    const matches = [
      { id: 'm5', date: '2026-12-26', home_team: 'SIDOARJO BASKETBALL', opponent: 'HEROES SURABAYA', home_score: 52, away_score: 49, status: 'completed' },
    ];
    const gsMap = {
      m5: {
        homeBox: [{ name: 'Budi Santoso', number: 7, minutes: 28, pts: 16, pm2: 6, pa2: 10, ast: 3, drb: 4 }],
        awayBox: [{ name: 'Lawannya Budi', number: 7, minutes: 32, pts: 4, pm2: 2, pa2: 12, ast: 1, drb: 2 }],
      },
    };

    const report = buildPlayerReportData({
      scopedMatches: matches,
      teamName: '',
      playerName: 'Budi Santoso',
      playerObj: { name: 'Budi Santoso', number: 7, team: 'SIDOARJO BASKETBALL' },
      gsMap,
    });

    expect(report).not.toBeNull();
    expect(report.gameRows).toHaveLength(1);
    expect(report.gameRows[0].opponent).toBe('HEROES SURABAYA');
    expect(report.gameRows[0].pts).toBe(16);
  });

  it('surfaces hot and cold shooting zones in insights when shot coordinates exist', () => {
    const matches = [
      { id: 'm1', date: '2026-11-05', home_team: 'Surabaya', opponent: 'Malang', home_score: 54, away_score: 24, status: 'completed' },
    ];
    const gsMap = {
      m1: {
        homeBox: [{ name: 'Rayina', number: 21, minutes: 24, pts: 15, pm2: 4, pa2: 5, pm3: 2, pa3: 5, ftm: 1, fta: 2, orb: 1, drb: 3, ast: 2, stl: 1, blk: 0, tov: 1, pf: 1 }],
        awayBox: [],
      },
    };
    const playerShots = [
      // Restricted paint: 4/4 (100% -> hot)
      { nx: 5.6, ny: 50, made: true, shotDesc: '2PT' },
      { nx: 5.6, ny: 50, made: true, shotDesc: '2PT' },
      { nx: 5.6, ny: 50, made: true, shotDesc: '2PT' },
      { nx: 5.6, ny: 50, made: true, shotDesc: '2PT' },
      // Left corner 3: 0/4 (0% -> cold)
      { nx: 4.0, ny: 96, made: false, shotDesc: '3PT' },
      { nx: 4.0, ny: 96, made: false, shotDesc: '3PT' },
      { nx: 4.0, ny: 96, made: false, shotDesc: '3PT' },
      { nx: 4.0, ny: 96, made: false, shotDesc: '3PT' },
    ];

    const report = buildPlayerReportData({
      scopedMatches: matches,
      teamName: 'Surabaya',
      playerName: 'Rayina',
      gsMap,
      playerShots,
    });

    expect(report.insights.shotZones.hot?.id).toBe('restricted_paint');
    expect(report.insights.shotZones.cold?.id).toBe('left_corner_3');
    expect(report.insights.verdictDesc).toContain('Hot zone:');
  });
});
