import { describe, it, expect, vi } from 'vitest';

vi.mock('../src/js/shared/db/index.js', () => ({
  _renderSyncStatus: vi.fn(),
  getSetting: vi.fn(),
  isSupabaseEnabled: () => false,
  getSupabaseClient: () => null,
}));

import { PAGES, parseLocationHash, buildRouteHash, buildRouteState } from '../src/js/app/router.js';
import { buildPresetTokens } from '../src/js/features/board/index.js';
import {
  aggregateScrimmagePlayers,
  buildTeamEvaluation,
  buildTop3Rankings,
  filterScrimmageMatches,
  sumScrimmageStats,
} from '../src/js/features/scrimmage/data.js';
import {
  _normalizeFotogritEventUrl,
  _parseFotogritSchedule,
  _splitFotogritBoxByTeam,
} from '../src/js/features/sync-export/sync/fotogrit.js';

describe('New features: board, scrimmage, fotogrit', () => {
  it('places board at the bottom of Overview and scrimmage as its own route', () => {
    const overviewPages = PAGES.filter(p => p.section === 'Overview');
    expect(overviewPages[overviewPages.length - 1].id).toBe('board');
    expect(PAGES.some(p => p.id === 'scrimmage')).toBe(true);

    expect(parseLocationHash('#board')).toMatchObject({ pageId: 'board' });
    expect(parseLocationHash('#scrimmage')).toMatchObject({ pageId: 'scrimmage' });
    expect(buildRouteHash(buildRouteState('board'))).toBe('#board');
    expect(buildRouteHash(buildRouteState('scrimmage'))).toBe('#scrimmage');
  });

  it('builds FIBA-bounded strategy board presets', () => {
    const fiveOut = buildPresetTokens('half', '5out');
    expect(fiveOut.length).toBe(6);
    for (const t of fiveOut) {
      expect(t.x).toBeGreaterThanOrEqual(0);
      expect(t.x).toBeLessThanOrEqual(1500);
      expect(t.y).toBeGreaterThanOrEqual(0);
      expect(t.y).toBeLessThanOrEqual(1400);
    }

    const trans = buildPresetTokens('full', 'transition');
    expect(trans.length).toBe(11);
    for (const t of trans) {
      expect(t.x).toBeGreaterThanOrEqual(0);
      expect(t.x).toBeLessThanOrEqual(2800);
      expect(t.y).toBeGreaterThanOrEqual(0);
      expect(t.y).toBeLessThanOrEqual(1500);
    }

    expect(buildPresetTokens('half', 'empty')).toEqual([]);
  });

  it('filters and aggregates scrimmage stats, evaluation, and top 3 rankings', () => {
    const matches = [
      { id: 'm1', category: 'regular', date: '2026-10-01', home_score: 70, away_score: 60 },
      { id: 's1', category: 'scrimmage', date: '2026-10-05', home_score: 80, away_score: 65 },
      { id: 's2', category: 'scrimmage', date: '2026-10-08', home_score: 60, away_score: 68 },
    ];
    const scrims = filterScrimmageMatches(matches);
    expect(scrims.map(m => m.id)).toEqual(['s2', 's1']);

    const players = [
      { id: 'p1', name: 'Raka', number: 4 },
      { id: 'p2', name: 'Dito', number: 7 },
      { id: 'p3', name: 'Bima', number: 12 },
    ];
    const pms = [
      { match_id: 's1', player_id: 'p1', pm2: 4, pa2: 6, pm3: 2, pa3: 4, ftm: 2, fta: 2, orb: 1, drb: 3, ast: 5, stl: 2, blk: 0, tov: 1, pf: 2 },
      { match_id: 's1', player_id: 'p2', pm2: 3, pa2: 5, pm3: 1, pa3: 3, ftm: 0, fta: 0, orb: 2, drb: 6, ast: 2, stl: 1, blk: 1, tov: 2, pf: 1 },
      { match_id: 's2', player_id: 'p3', pm2: 5, pa2: 8, pm3: 0, pa3: 1, ftm: 1, fta: 2, orb: 3, drb: 5, ast: 1, stl: 0, blk: 2, tov: 2, pf: 3 },
    ];

    const totals = sumScrimmageStats(pms);
    expect(totals.pts).toBe(16 + 9 + 11);
    expect(totals.trb).toBe(4 + 8 + 8);

    const rows = aggregateScrimmagePlayers(scrims, pms, players);
    expect(rows[0].name).toBe('Raka');
    expect(rows[0].pts).toBe(16);

    const evalData = buildTeamEvaluation(scrims, totals);
    expect(evalData.wins).toBe(1);
    expect(evalData.losses).toBe(1);
    expect(evalData.efgPct).toBeGreaterThan(0);

    const top3 = buildTop3Rankings(rows, 'total');
    const ptsGroup = top3.find(g => g.key === 'pts');
    expect(ptsGroup.leaders.map(l => l.name)).toEqual(['Raka', 'Bima', 'Dito']);
  });

  it('parses Fotogrit event URLs, codes, schedules, and roster box scores', () => {
    expect(_normalizeFotogritEventUrl('https://basketball5x5.fotogrit.id/event-details?c=GC459&u=1&etab=schedule')).toEqual({
      code: 'GC459',
      groupId: '459',
      pageUrl: 'https://basketball5x5.fotogrit.id/event-details?c=GC459&u=1&etab=schedule',
    });
    expect(_normalizeFotogritEventUrl('GC459')?.groupId).toBe('459');
    expect(_normalizeFotogritEventUrl('https://example.com/event-details?c=GC459')).toBeNull();
    expect(_normalizeFotogritEventUrl('')).toBeNull();

    const sched = _parseFotogritSchedule(
      { data: { event_group_name: 'SEHATI CUP 2026' } },
      {
        data: [
          {
            event_id: 12960,
            event_code: 'EC12960',
            event_date_start: '2026-12-24',
            event_time_start: '18:00',
            event_location: 'Sahabat Arena',
            event_city: 'Semarang',
            team_a_id: 6374,
            team_b_id: 6402,
            team_a_name: 'The Lion Surabaya',
            team_b_name: 'Pasific Caesar Surabaya',
            team_a_score: 95,
            team_b_score: 47,
            match_category_name: 'KU 16 Male',
            game_status: 'Final',
            period: 'Final',
          },
        ],
      },
      { code: 'GC459', groupId: '459', pageUrl: 'https://basketball5x5.fotogrit.id/event-details?c=GC459&u=1&etab=schedule' },
    );

    expect(sched.source).toBe('fotogrit');
    expect(sched.compName).toBe('SEHATI CUP 2026');
    expect(sched.categories).toEqual(['KU 16 Male']);
    expect(sched.ageGroups).toEqual(['U16']);
    expect(sched.genders).toEqual(['Putra']);
    expect(sched.teams).toHaveLength(2);
    expect(sched.matches[0]).toMatchObject({
      gsMatchId: '12960',
      homeName: 'The Lion Surabaya',
      awayName: 'Pasific Caesar Surabaya',
      homeScore: 95,
      awayScore: 47,
      status: 'completed',
      category: 'KU 16 Male',
      ageGroup: 'U16',
      gender: 'Putra',
    });

    const split = _splitFotogritBoxByTeam(
      {
        data: [
          { team_id: 6374, player_name: 'Arjun', jersey_number: 9, two_points_made: 4, two_points_attempted: 6, three_points_made: 1, three_points_attempted: 2, free_throws_made: 2, free_throws_attempted: 2, offensive_rebounds: 1, defensive_rebounds: 3, assists: 4, steals: 1, blocks: 0, turnovers: 2, personal_fouls: 1 },
          { team_id: 6402, player_name: 'Budi', jersey_number: 11, points: 10, minutes_played: 986, field_goals_made: 4, field_goals_attempted: 8, three_points_made: 2, three_points_attempted: 3 },
        ],
      },
      '6374',
      '6402',
      'The Lion Surabaya',
      'Pasific Caesar Surabaya',
    );
    expect(split.homePlayers).toHaveLength(1);
    expect(split.homePlayers[0].pts).toBe(13);
    expect(split.homePlayers[0].trb).toBe(4);
    expect(split.awayPlayers).toHaveLength(1);
    expect(split.awayPlayers[0].name).toBe('Budi');
    expect(split.awayPlayers[0].minsText).toBe('16:26');
    expect(split.awayPlayers[0].pm2).toBe(2);
    expect(split.awayPlayers[0].pa2).toBe(5);
  });
});
