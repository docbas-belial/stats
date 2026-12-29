import { describe, it, expect } from 'vitest';
import {
  buildPlayerMatchEntries,
  computePlayerScopeStats,
  renderPlayerStatsBodyHtml,
} from '../src/features/players/player-report.js';
import { _collectScopedPlayerOptions, _resolvePlayerTeamsInMatch } from '../src/features/players/report/index.js';
import { pmsRowsByMatch } from '../src/shared/utils/match-utils.js';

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

  it('collects player options across homeBox, awayBox, composite pmsMap, and rosters when All Teams is selected', () => {
    const options = _collectScopedPlayerOptions(
      [{ id: 'm1' }, { id: 'm2' }],
      {
        players: [
          { id: 'p2', name: 'Budi', number: 12 },
          { id: 'p3', name: 'Citra', number: 5 },
        ],
        gsMap: {
          m1: {
            homeBox: [{ name: 'Andi', number: 7 }],
            awayBox: [{ name: 'Raka', number: 9 }],
          },
        },
        pmsMap: {
          m2_p2: { match_id: 'm2', player_id: 'p2', pts: 10 },
        },
        rosters: [{ match_id: 'm2', player_id: 'p3' }],
      },
    );
    expect(options).toEqual([
      { name: 'Andi', number: 7 },
      { name: 'Raka', number: 9 },
      { name: 'Budi', number: 12 },
      { name: 'Citra', number: 5 },
    ]);
  });

  it('resolves only the team a player actually played for in each match (excludes opponents)', () => {
    const match1 = { id: 'm1', home_team: 'SPARTAN JOGJA', opponent: 'ASTRO BASKETBALL TEAM' };
    const match2 = { id: 'm2', home_team: 'CLS SURABAYA', opponent: 'SMP OLIFANT' };
    const pmsByMatch = pmsRowsByMatch({
      m2_p1: { match_id: 'm2', player_id: 'p1', team: 'away' },
    });
    const players = [{ id: 'p1', name: 'Jayden IMAM' }];
    const gsMap = {
      m1: {
        homeBox: [{ name: 'Jayden IMAM', number: 17 }],
        awayBox: [{ name: 'Opponent Kid', number: 4 }],
      },
    };
    expect(_resolvePlayerTeamsInMatch(match1, 'Jayden IMAM', { gsMap, players, pmsByMatch })).toEqual(['SPARTAN JOGJA']);
    expect(_resolvePlayerTeamsInMatch(match2, 'Jayden IMAM', { gsMap, players, pmsByMatch })).toEqual(['SMP OLIFANT']);
  });
});
