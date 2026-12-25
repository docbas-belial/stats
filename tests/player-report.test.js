import { describe, it, expect } from 'vitest';
import {
  buildPlayerMatchEntries,
  computePlayerScopeStats,
  renderPlayerStatsBodyHtml,
} from '../src/js/features/players/player-report.js';

describe('player-report service', () => {
  const player = { id: 'p1', name: 'Daniel Abimanyu SATRIANING', number: 9 };
  const completed = [
    {
      id: 'm1',
      date: '2026-02-10',
      competition: 'DBL Jogja',
      home_team: 'SMA KOLESE DE BRITTO',
      opponent: 'SMA B',
      status: 'completed',
    },
    {
      id: 'm2',
      date: '2025-11-05',
      competition: 'Preseason Cup',
      home_team: 'SMA C',
      opponent: 'SMA KOLESE DE BRITTO',
      status: 'archived',
    },
  ];

  it('builds entries from Genius Sports boxes without game events', () => {
    const gsMap = {
      m1: {
        homeTeamName: 'SMA KOLESE DE BRITTO',
        homeBox: [
          { name: 'Daniel Abimanyu SATRIANING', pts: 6, fgm: 2, fga: 5, pm3: 1, pa3: 2, ftm: 1, fta: 2, trb: 4, ast: 1, stl: 1, blk: 0, tov: 1, minutes: 15 },
          { name: 'Other Player', pts: 20, fgm: 8, fga: 12 },
        ],
      },
    };
    // game_events no longer used; entries derived from gsBox data and player_match_stats/rosters
    const entries = buildPlayerMatchEntries({
      player,
      completed,
      gsMap,
      // events removed - no longer passed to buildPlayerMatchEntries
      rosters: [],
      pmsMap: {},
    });

    // Without events, entries derived from gsBox only; p1 appears in m1 homeBox
    expect(entries).toHaveLength(1);
    expect(entries[0].team).toBe('SMA KOLESE DE BRITTO');
    // pts from gsBox: 6 (from Daniel) + 20 (from Other Player) but only Daniel's stats used for player p1
    expect(entries[0].row.pts).toBe(6);

    const allScope = computePlayerScopeStats(entries);
    expect(allScope.gp).toBe(1);
    expect(allScope.s.pts).toBe(6);
    expect(allScope.avg(allScope.s.pts)).toBe('6.0');

    const year2026 = computePlayerScopeStats(entries, '', '', '2026');
    expect(year2026.gp).toBe(1);
    expect(year2026.s.pts).toBe(6);
  });

  it('renders calibrated summary strips (SHOT SELECTION, PER-40 MIN, PLAYMAKING & ROLE) and clean labels', () => {
    const entries = [
      {
        m: { id: 'm1', date: '2026-02-10', competition: 'DBL Jogja' },
        team: 'SMA A',
        row: { pts: 12, fgm: 5, fga: 10, pa2: 6, pa3: 4, fta: 2, drb: 4, trb: 5, ast: 4, tov: 2, stl: 2, blk: 1, pf: 3, minutes: 20 },
      },
    ];
    const html = renderPlayerStatsBodyHtml(entries, '', '', '', { atRimFreq: 40, usgPctVal: 24.5 });
    expect(html).toContain('Stocks');
    expect(html).not.toContain('Stocks (STL + BLK)');
    expect(html).toContain('PER-40 MIN');
    expect(html).not.toContain('Per-40 Min (FIBA)');
    expect(html).toContain('SHOT SELECTION');
    expect(html).toContain('3PAr');
    expect(html).toContain('FTr');
    expect(html).toContain('At-Rim');
    expect(html).toContain('40%');
    expect(html).toContain('DRB/40');
    expect(html).toContain('STL/40');
    expect(html).toContain('BLK/40');
    expect(html).toContain('PLAYMAKING &amp; ROLE');
    expect(html).toContain('AST/40');
    expect(html).toContain('AST/TO');
    expect(html).toContain('USG%');
    expect(html).toContain('24.5%');
    // Personal Fouls appears before PLAYMAKING
    expect(html.indexOf('Personal Fouls')).toBeLessThan(html.indexOf('PLAYMAKING'));
  });
});
