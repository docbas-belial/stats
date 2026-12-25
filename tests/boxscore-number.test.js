import { describe, it, expect, beforeEach, vi } from 'vitest';

describe('boxscore per-match jersey number (setPlayerNumber)', () => {
  let state;
  let rosters;
  let players;
  let events;
  let toasts;
  let audits;

  beforeEach(async () => {
    vi.resetModules();
    toasts = [];
    audits = [];

    players = [
      { id: 'p1', name: 'Budi', number: 7, status: 'active' },
      { id: 'p2', name: 'Andi', number: 7, status: 'active' }, // different team/match, same legacy number
      { id: 'p3', name: 'Candra', number: 11, status: 'active' },
    ];

    // Match m1 has p1 and p3; Match m2 has p2
    rosters = [
      { id: 'r1', match_id: 'm1', player_id: 'p1', number: 7 },
      { id: 'r2', match_id: 'm1', player_id: 'p3', number: 11 },
      { id: 'r3', match_id: 'm2', player_id: 'p2', number: 7 },
    ];
    events = [];

    const stateMod = await import('../src/js/shared/config/state.js');
    state = stateMod.state;
    state.selectedMatchId = 'm1';
    state.bsView = 'detail';

    vi.stubGlobal('state', state);
    vi.stubGlobal('window', {});
    vi.stubGlobal('document', {
      getElementById: () => ({ innerHTML: '' }),
    });
    vi.stubGlobal('toast', (msg, type) => toasts.push({ msg, type }));
    vi.stubGlobal('audit', async (...args) => audits.push(args));
    vi.stubGlobal('uuid', () => 'new-uuid');
    vi.stubGlobal('now', () => '2026-01-01T00:00:00.000Z');
    vi.stubGlobal('calcBoxScore', () => ({
      pts: 0, fgm: 0, fga: 0, pm2: 0, pa2: 0, pm3: 0, pa3: 0,
      ftm: 0, fta: 0, orb: 0, drb: 0, trb: 0, ast: 0, tov: 0, stl: 0, blk: 0, pf: 0,
    }));
    vi.stubGlobal('calcTeamBoxScore', () => ({
      pts: 0, fgm: 0, fga: 0, pm2: 0, pa2: 0, pm3: 0, pa3: 0,
      ftm: 0, fta: 0, orb: 0, drb: 0, trb: 0, ast: 0, tov: 0, stl: 0, blk: 0, pf: 0,
    }));
    vi.stubGlobal('getSetting', async (_k, fallback = null) => fallback);
    vi.stubGlobal('txGet', async (store, id) => {
      if (store === 'players') return players.find(p => p.id === id) || null;
      if (store === 'matches') return { id: 'm1', status: 'completed', home_team: 'Home', opponent: 'Away', home_score: 0 };
      return null;
    });
    vi.stubGlobal('txGetAll', async (store, _idx, val) => {
      if (store === 'players') return players;
      if (store === 'matches') return [{ id: 'm1', status: 'completed', home_team: 'Home', opponent: 'Away', home_score: 0 }];
      if (store === 'match_rosters') return val ? rosters.filter(r => r.match_id === val) : rosters;
      if (store === 'game_events') return events;
      if (store === 'player_match_stats') return [];
      return [];
    });
    vi.stubGlobal('txPut', async (store, obj) => {
      if (store === 'match_rosters') {
        const idx = rosters.findIndex(r => r.id === obj.id);
        if (idx >= 0) rosters[idx] = obj;
        else rosters.push(obj);
      } else if (store === 'players') {
        const idx = players.findIndex(p => p.id === obj.id);
        if (idx >= 0) players[idx] = obj;
      }
    });

    await import('../src/js/features/stats/boxscore/index.js');
  });

  it('rejects duplicate number within the same match roster', async () => {
    await window.setPlayerNumber('p3', '7');
    expect(toasts.some(t => t.type === 'error' && t.msg.includes('Number 7 is already assigned to Budi'))).toBe(true);
    expect(rosters.find(r => r.id === 'r2').number).toBe(11);
  });

  it('allows same number worn by a player in a different match/team and saves to match_rosters', async () => {
    // p3 in m1 wants #99; even if someone in m2 had #99, it is allowed
    rosters.find(r => r.id === 'r3').number = 99;
    await window.setPlayerNumber('p3', '99');

    expect(toasts.filter(t => t.type === 'error')).toHaveLength(0);
    expect(rosters.find(r => r.id === 'r2').number).toBe(99);
    // Global players table record for p3 is untouched
    expect(players.find(p => p.id === 'p3').number).toBe(11);
  });
});
