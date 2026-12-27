import { describe, it, expect } from 'vitest';
import {
  countCompetitionMatches,
  deleteCompetitionCascade,
  findCompetitionMatches,
} from '../src/js/features/matches/competitions/delete.js';

function createMemoryDeps(seed = {}) {
  const stores = {
    players: seed.players || [],
    matches: seed.matches || [],
    match_rosters: seed.match_rosters || [],
    player_match_stats: seed.player_match_stats || [],
    team_match_stats: seed.team_match_stats || [],
    period_scores: seed.period_scores || [],
    game_events: seed.game_events || [],
    match_shots: seed.match_shots || [],
  };
  const settings = new Map(Object.entries(seed.settings || {}));
  const audits = [];

  return {
    stores,
    settings,
    audits,
    deps: {
      txGetAll: async (store, field, value) => {
        const list = stores[store] || [];
        if (field !== undefined && value !== undefined) {
          return list.filter(r => r[field] === value);
        }
        return list.slice();
      },
      txMultiDelete: async (store, ids) => {
        const idSet = new Set(ids);
        if (store === 'settings') {
          for (const key of ids) settings.delete(key);
          return;
        }
        stores[store] = (stores[store] || []).filter(r => !idSet.has(r.id));
      },
      getSetting: async (key, def = null) => (settings.has(key) ? settings.get(key) : def),
      setSetting: async (key, value) => {
        settings.set(key, value);
      },
      audit: async (entityType, entityId, action, data) => {
        audits.push({ entityType, entityId, action, data });
      },
    },
  };
}

describe('findCompetitionMatches', () => {
  it('matches by competition_id, schedule index maps, and legacy name without conflicting id', () => {
    const comp = {
      id: 'comp-1',
      compId: 'gs-100',
      name: 'DBL U12',
      matches: [{ gsMatchId: '9001' }, { fgMatchId: 'fg-77' }],
    };
    const matches = [
      { id: 'm1', competition_id: 'comp-1', competition: 'DBL U12' },
      { id: 'm2', competition: 'Other label' }, // via gs_match_index
      { id: 'm3', competition: 'FG label' }, // via fg_match_index
      { id: 'm4', competition: 'DBL U12' }, // legacy name fallback (no competition_id)
      { id: 'm5', competition_id: 'comp-2', competition: 'DBL U12' }, // same name, DIFFERENT id -> excluded
      { id: 'm6', competition_id: 'comp-2', competition: 'Other Cup' },
    ];

    const matched = findCompetitionMatches(comp, {
      matches,
      gsMatchIndex: { '9001': 'm2' },
      fgMatchIndex: { 'fg-77': 'm3' },
      gsMap: {
        m5: { competition_id: 'comp-2', competition: 'DBL U12' },
      },
    });

    expect(matched.map(m => m.id)).toEqual(['m1', 'm2', 'm3', 'm4']);
  });
});

describe('deleteCompetitionCascade', () => {
  it('deletes the competition and all related match data while preserving players and other competitions', async () => {
    const mem = createMemoryDeps({
      players: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
      ],
      matches: [
        { id: 'm1', competition_id: 'comp-a', competition: 'Cup A' },
        { id: 'm2', competition: 'Cup A' }, // legacy match via name
        { id: 'm3', competition_id: 'comp-b', competition: 'Cup B' },
      ],
      match_rosters: [
        { id: 'r1', match_id: 'm1', player_id: 'p1' },
        { id: 'r2', match_id: 'm2', player_id: 'p2' },
        { id: 'r3', match_id: 'm3', player_id: 'p1' },
      ],
      player_match_stats: [
        { id: 'pms1', match_id: 'm1', player_id: 'p1', pts: 20 },
        { id: 'pms2', match_id: 'm3', player_id: 'p1', pts: 15 },
      ],
      team_match_stats: [
        { id: 'tms1', match_id: 'm1', pts: 70 },
        { id: 'tms2', match_id: 'm3', pts: 60 },
      ],
      period_scores: [
        { id: 'ps1', match_id: 'm1', period: 1 },
        { id: 'ps2', match_id: 'm3', period: 1 },
      ],
      game_events: [
        { id: 'ev1', match_id: 'm2' },
        { id: 'ev2', match_id: 'm3' },
      ],
      match_shots: [
        { id: 's1', competition_id: 'comp-a', gs_match_id: '101' },
        { id: 's2', competition_id: '', gs_match_id: '102' }, // matched via gs_match_index
        { id: 's3', competition_id: 'comp-b', gs_match_id: '201' },
      ],
      settings: {
        gs_competitions: [
          { id: 'comp-a', compId: 'gs-a', name: 'Cup A', matches: [{ gsMatchId: '101' }] },
          { id: 'comp-b', compId: 'gs-b', name: 'Cup B', matches: [{ gsMatchId: '201' }] },
        ],
        gs_match_m1: { competition_id: 'comp-a', gs_match_id: '101' },
        gs_match_m2: { competition: 'Cup A', gs_match_id: '102' },
        gs_match_m3: { competition_id: 'comp-b', gs_match_id: '201' },
        gs_match_index: { '101': 'm1', '102': 'm2', '201': 'm3' },
        fg_match_index: { 'fg-1': 'm1', 'fg-2': 'm3' },
      },
    });

    const counted = await countCompetitionMatches('comp-a', mem.deps);
    expect(counted.matchCount).toBe(2);

    const res = await deleteCompetitionCascade('comp-a', mem.deps);
    expect(res).toMatchObject({
      deleted: true,
      deletedMatches: 2,
      deletedRosters: 2,
      deletedPlayerStats: 1,
      deletedTeamStats: 1,
      deletedPeriodScores: 1,
      deletedEvents: 1,
      deletedShots: 2,
    });

    // Deleted competition & its data are gone
    expect(mem.settings.get('gs_competitions').map(c => c.id)).toEqual(['comp-b']);
    expect(mem.stores.matches.map(m => m.id)).toEqual(['m3']);
    expect(mem.stores.match_rosters.map(r => r.id)).toEqual(['r3']);
    expect(mem.stores.player_match_stats.map(s => s.id)).toEqual(['pms2']);
    expect(mem.stores.team_match_stats.map(s => s.id)).toEqual(['tms2']);
    expect(mem.stores.period_scores.map(p => p.id)).toEqual(['ps2']);
    expect(mem.stores.game_events.map(e => e.id)).toEqual(['ev2']);
    expect(mem.stores.match_shots.map(s => s.id)).toEqual(['s3']);

    // Settings cleaned up
    expect(mem.settings.has('gs_match_m1')).toBe(false);
    expect(mem.settings.has('gs_match_m2')).toBe(false);
    expect(mem.settings.has('gs_match_m3')).toBe(true);
    expect(mem.settings.get('gs_match_index')).toEqual({ '201': 'm3' });
    expect(mem.settings.get('fg_match_index')).toEqual({ 'fg-2': 'm3' });

    // Player master records untouched
    expect(mem.stores.players.map(p => p.id)).toEqual(['p1', 'p2']);

    // Audit recorded
    expect(mem.audits).toHaveLength(1);
    expect(mem.audits[0]).toMatchObject({
      entityType: 'competition',
      entityId: 'comp-a',
      action: 'delete',
    });
  });

  it('returns not_found when competition id does not exist', async () => {
    const mem = createMemoryDeps({ settings: { gs_competitions: [] } });
    const res = await deleteCompetitionCascade('missing', mem.deps);
    expect(res).toEqual({ deleted: false, reason: 'not_found' });
  });

  it('deletes unloaded match_shots directly in Supabase scoped to the deleted competition', async () => {
    const remoteDeletes = [];
    const fakeSb = {
      from: (table) => ({
        delete: () => ({
          in: async (col, vals) => {
            remoteDeletes.push({ table, col, vals });
            return { error: null };
          },
        }),
      }),
    };
    const mem = createMemoryDeps({
      matches: [{ id: 'm1', competition_id: 'comp-a', competition: 'Cup A' }],
      settings: {
        gs_competitions: [
          { id: 'comp-a', compId: 'gs-a', name: 'Cup A', matches: [{ gsMatchId: '101' }] },
          { id: 'comp-b', compId: 'gs-b', name: 'Cup B', matches: [{ gsMatchId: '201' }] },
        ],
        gs_match_index: { '101': 'm1' },
      },
    });

    const res = await deleteCompetitionCascade('comp-a', {
      ...mem.deps,
      getSupabaseClient: () => fakeSb,
    });

    expect(res.deleted).toBe(true);
    expect(remoteDeletes).toEqual([
      { table: 'match_shots', col: 'competition_id', vals: ['comp-a', 'gs-a'] },
      { table: 'match_shots', col: 'gs_match_id', vals: ['101'] },
    ]);
  });
});
