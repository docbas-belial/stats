import { describe, it, expect } from 'vitest';
import { calcBoxScore, calcTeamBoxScore, calcAdvanced, fmtPct, fmtStat } from '../src/js/shared/utils/stats.js';

describe('stats engine', () => {
  it('calculates player box score accurately and ignores voided events', () => {
    const events = [
      { player_id: 'p1', team: 'home', type: '2PM', voided: false },
      { player_id: 'p1', team: 'home', type: '2PA', voided: false },
      { player_id: 'p1', team: 'home', type: '3PM', voided: false },
      { player_id: 'p1', team: 'home', type: 'FTM', voided: false },
      { player_id: 'p1', team: 'home', type: 'FTA', voided: false },
      { player_id: 'p1', team: 'home', type: 'ORB', voided: false },
      { player_id: 'p1', team: 'home', type: 'DRB', voided: false },
      { player_id: 'p1', team: 'home', type: 'AST', voided: false },
      { player_id: 'p1', team: 'home', type: '2PM', voided: true },
      { player_id: 'p2', team: 'home', type: '3PM', voided: false },
    ];

    const box = calcBoxScore(events, 'p1');
    expect(box.pts).toBe(6);
    expect(box.fgm).toBe(2);
    expect(box.fga).toBe(3);
    expect(box.fgPct).toBe('66.7');
    expect(box.pm2).toBe(1);
    expect(box.pa2).toBe(2);
    expect(box.pm3).toBe(1);
    expect(box.pa3).toBe(1);
    expect(box.ftm).toBe(1);
    expect(box.fta).toBe(2);
    expect(box.ftPct).toBe('50.0');
    expect(box.trb).toBe(2);
    expect(box.ast).toBe(1);
  });

  it('calculates team box score by side', () => {
    const events = [
      { team: 'home', type: '3PM', voided: false },
      { team: 'away', type: '2PM', voided: false },
      { team: 'home', type: 'TOV', voided: false },
    ];
    const home = calcTeamBoxScore(events, 'home');
    expect(home.pts).toBe(3);
    expect(home.tov).toBe(1);
    expect(home.fgm).toBe(1);
  });

  it('calculates True Shooting % using PTS / (2 * (FGA + 0.44 * FTA))', () => {
    const teamStats = { pts: 20, fgm: 8, fga: 10, pm3: 2, pa3: 4, ftm: 2, fta: 2, orb: 2, drb: 8, ast: 5, tov: 2, pf: 3 };
    const oppStats  = { pts: 15, drb: 6, orb: 1, tov: 4, fga: 12, fta: 2, ftm: 1 };
    const adv = calcAdvanced(teamStats, oppStats, 40);

    // 20 / (2 * (10 + 0.44 * 2)) = 20 / 21.76 = 91.9%
    expect(adv.tsPct).toBe('91.9');
    // eFG% = (8 + 0.5 * 2) / 10 = 90.0%
    expect(adv.efgPct).toBe('90.0');
    expect(adv.astTov).toBe('2.50');
  });

  it('formats percentages and nullable stats', () => {
    expect(fmtPct('N/A')).toBe('N/A');
    expect(fmtPct('55.0')).toBe('55.0%');
    expect(fmtStat(null)).toBe('—');
    expect(fmtStat(0)).toBe(0);
  });
});
