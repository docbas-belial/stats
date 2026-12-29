import { describe, it, expect } from 'vitest';
import {
  buildReviewRowsFromScan,
  matchScannedPlayerToRoster,
  normalizeScannedPlayerRow,
} from '../src/features/scrimmage/scan.js';
import {
  aggregateScrimmagePlayers,
  buildTeamEvaluation,
  buildTop3Rankings,
  filterScrimmageSessions,
  filterScrimmageShots,
  sumScrimmageStats,
  toLocalDateTimeInput,
  validateScrimmageStatRow,
} from '../src/features/scrimmage/data.js';

describe('Scrimmage redesign helpers', () => {
  it('formats local datetime input without throwing or drifting to UTC format', () => {
    const sample = new Date(2026, 11, 29, 17, 41);
    expect(toLocalDateTimeInput(sample)).toBe('2026-12-29T17:41');
  });

  it('filters isolated scrimmage sessions by category, gender, years, and session_type', () => {
    const sessions = [
      { id: 's1', date: '2026-10-01', category: 'Club', gender: 'Putra', years: 2026, session_type: 'scrimmage' },
      { id: 's2', date: '2026-10-10', category: 'Club', gender: 'MIX', years: 2026, session_type: 'internal' },
      { id: 's3', date: '2025-09-01', category: 'Elementary', gender: 'Putri', years: 2025, session_type: 'scrimmage' },
    ];
    expect(filterScrimmageSessions(sessions, { category: 'Club' }).map(s => s.id)).toEqual(['s2', 's1']);
    expect(filterScrimmageSessions(sessions, { gender: 'MIX' }).map(s => s.id)).toEqual(['s2']);
    expect(filterScrimmageSessions(sessions, { years: '2025' }).map(s => s.id)).toEqual(['s3']);
    expect(filterScrimmageSessions(sessions, { sessionType: 'internal' }).map(s => s.id)).toEqual(['s2']);
  });

  it('filters shots accurately by team side, period, and player_id / player_name', () => {
    const shots = [
      { id: '1', team_side: 'home', period: 1, player_id: 'p1', player_name: 'Raka', made: true },
      { id: '2', team_side: 'away', period: 1, player_id: null, player_name: 'Guest', made: false },
      { id: '3', team_side: 'home', period: 2, player_id: 'p2', player_name: 'Dito', made: true },
    ];
    expect(filterScrimmageShots(shots, { teamSide: 'home' }).map(s => s.id)).toEqual(['1', '3']);
    expect(filterScrimmageShots(shots, { teamSide: 'home', period: 2 }).map(s => s.id)).toEqual(['3']);
    expect(filterScrimmageShots(shots, { playerKey: 'p1' }).map(s => s.id)).toEqual(['1']);
    expect(filterScrimmageShots(shots, { playerKey: 'Guest' }).map(s => s.id)).toEqual(['2']);
  });

  it('validates made <= attempted constraints on stat rows', () => {
    expect(validateScrimmageStatRow({ pm2: 3, pa2: 2, pm3: 1, pa3: 3, ftm: 2, fta: 1 })).toEqual([
      '2PM > 2PA',
      'FTM > FTA',
    ]);
    expect(validateScrimmageStatRow({ pm2: 3, pa2: 5, pm3: 1, pa3: 2, ftm: 2, fta: 2 })).toEqual([]);
  });

  it('aggregates home/away sides separately and preserves guest players', () => {
    const sessions = [{ id: 's1', home_score: 20, away_score: 10 }];
    const players = [{ id: 'p1', name: 'Raka', number: 4 }];
    const rows = [
      { session_id: 's1', team_side: 'home', player_id: 'p1', player_name: 'Raka', pm2: 4, pa2: 6, pm3: 0, pa3: 0, ftm: 0, fta: 0 },
      { session_id: 's1', team_side: 'home', player_id: null, player_name: 'Trial Guy', jersey_number: '99', pm2: 2, pa2: 3, pm3: 1, pa3: 2, ftm: 0, fta: 0 },
      { session_id: 's1', team_side: 'away', player_id: null, player_name: 'Opp Star', pm2: 5, pa2: 7, pm3: 0, pa3: 0, ftm: 0, fta: 0 },
    ];
    const homeAgg = aggregateScrimmagePlayers(sessions, rows, players, { teamSide: 'home' });
    expect(homeAgg).toHaveLength(2);
    expect(homeAgg.find(p => p.name === 'Trial Guy')?.isGuest).toBe(true);
    expect(homeAgg.find(p => p.name === 'Opp Star')).toBeUndefined();

    const awayAgg = aggregateScrimmagePlayers(sessions, rows, players, { teamSide: 'away' });
    expect(awayAgg).toHaveLength(1);
    expect(awayAgg[0].name).toBe('Opp Star');
  });

  it('keeps explicit 0 recorded score and guards ratings when possessions < 5', () => {
    const sessions = [{ id: 's1', home_score: 0, away_score: 20 }];
    const tinyTotals = sumScrimmageStats([{ pm2: 1, pa2: 2, tov: 0, orb: 0, fta: 0 }]);
    const evalData = buildTeamEvaluation(sessions, tinyTotals);
    expect(evalData.hasRecordedScore).toBe(true);
    expect(evalData.ptsFor).toBe(0);
    expect(evalData.losses).toBe(1);
    expect(evalData.offRtg).toBeNull();
    expect(evalData.defRtg).toBeNull();
    expect(evalData.insights.some(i => i.text.includes('differs from recorded score'))).toBe(true);
  });

  it('ranks fewest turnovers first (LOW TO)', () => {
    const rows = [
      { playerId: '1', name: 'High TO', gp: 1, pts: 10, fga: 5, fgPctVal: 50, trb: 2, ast: 1, tov: 5, tpg: 5, ppg: 10, rpg: 2, apg: 1, effTotal: 5, effAvg: 5 },
      { playerId: '2', name: 'Safe Hands', gp: 1, pts: 8, fga: 5, fgPctVal: 50, trb: 2, ast: 3, tov: 0, tpg: 0, ppg: 8, rpg: 2, apg: 3, effTotal: 10, effAvg: 10 },
    ];
    const rankings = buildTop3Rankings(rows, 'total');
    const toGroup = rankings.find(r => r.key === 'tov');
    expect(toGroup?.label).toBe('LOW TO');
    expect(toGroup?.leaders.map(l => l.name)).toEqual(['Safe Hands', 'High TO']);
  });

  it('computes 2P = FG - 3P and DRB = TRB - ORB fallbacks for scanned rows', () => {
    const row = normalizeScannedPlayerRow({
      jersey_number: '#7',
      name: 'Budi Santoso',
      fgm: 5,
      fga: 10,
      pm3: 2,
      pa3: 4,
      ftm: 1,
      fta: 2,
      orb: 2,
      trb: 7,
      ast: 3,
      pts: 13,
    });
    expect(row.jersey_number).toBe('7');
    expect(row.pm2).toBe(3);
    expect(row.pa2).toBe(6);
    expect(row.drb).toBe(5);
    expect(row.scannedPts).toBe(13);
  });

  it('auto-matches scanned players to roster without reusing the same player ID', () => {
    const roster = [
      { id: 'p1', name: 'Raka Pratama', number: 4 },
      { id: 'p2', name: 'Dito Wijaya', number: 7 },
    ];
    expect(matchScannedPlayerToRoster({ player_name: 'Raka Pratama', jersey_number: '4' }, roster)).toEqual({
      player_id: 'p1',
      matchType: 'exact_name',
    });
    expect(matchScannedPlayerToRoster({ player_name: 'Dito', jersey_number: '7' }, roster)).toEqual({
      player_id: 'p2',
      matchType: 'number_name',
    });
    expect(matchScannedPlayerToRoster({ player_name: 'Unknown Guest', jersey_number: '99' }, roster)).toEqual({
      player_id: null,
      matchType: 'unmatched',
    });

    let seq = 0;
    const review = buildReviewRowsFromScan(
      [
        { name: 'Raka Pratama', jersey_number: '4', pm2: 2, pa2: 3 },
        { name: 'Raka Pratama', jersey_number: '4', pm2: 1, pa2: 2 },
      ],
      roster,
      () => `r${++seq}`,
    );
    expect(review[0].player_id).toBe('p1');
    expect(review[1].player_id).toBeNull();
  });
});
