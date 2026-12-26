import { beforeEach, describe, expect, it } from 'vitest';
import { PLAYS_STORAGE_KEY } from '../src/js/features/board/constants.js';
import {
  mergeBoardPlays,
  readSavedPlays,
  setBoardSyncUser,
  writeSavedPlays,
} from '../src/js/features/board/state.js';

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, val) => store.set(key, String(val)),
    removeItem: key => store.delete(key),
    clear: () => store.clear(),
  };
}

describe('board per-account storage & LWW merge', () => {
  beforeEach(() => {
    globalThis.localStorage = createMemoryStorage();
    setBoardSyncUser(null);
  });

  it('migrates legacy plays into the first signed-in account only', () => {
    localStorage.setItem(PLAYS_STORAGE_KEY, JSON.stringify([
      { id: 'legacy_1', name: 'Horns', courtMode: 'half', updatedAt: '2026-01-01T10:00:00.000Z' },
    ]));

    setBoardSyncUser('user_a');
    expect(readSavedPlays().map(p => p.id)).toEqual(['legacy_1']);
    expect(localStorage.getItem(PLAYS_STORAGE_KEY)).toBeNull();

    setBoardSyncUser('user_b');
    expect(readSavedPlays()).toEqual([]);
    writeSavedPlays([{ id: 'b_1', name: 'Zone', courtMode: 'half', updatedAt: '2026-01-02T10:00:00.000Z' }]);

    setBoardSyncUser('user_a');
    expect(readSavedPlays().map(p => p.id)).toEqual(['legacy_1']);
  });

  it('resolves conflicts with Last Write Wins and propagates deletions', () => {
    const localPlays = [
      { id: 'p1', name: 'Local Newer', courtMode: 'half', tokens: [], strokes: [], frames: [], updatedAt: '2026-01-02T12:00:00.000Z' },
      { id: 'p2', name: 'Local Older', courtMode: 'half', tokens: [], strokes: [], frames: [], updatedAt: '2026-01-01T08:00:00.000Z' },
      { id: 'p3', name: 'Local Only', courtMode: 'full', tokens: [], strokes: [], frames: [], updatedAt: '2026-01-02T09:00:00.000Z' },
    ];
    const remoteRows = [
      { id: 'p1', name: 'Remote Older', court_mode: 'half', data: { notes: '', tokens: [], strokes: [], frames: [] }, updated_at: '2026-01-01T12:00:00.000Z', deleted_at: null },
      { id: 'p2', name: 'Remote Newer', court_mode: 'full', data: { notes: 'win', tokens: [], strokes: [], frames: [] }, updated_at: '2026-01-02T10:00:00.000Z', deleted_at: null },
      { id: 'p4', name: 'Remote Deleted', court_mode: 'half', data: {}, updated_at: '2026-01-02T11:00:00.000Z', deleted_at: '2026-01-02T11:00:00.000Z' },
    ];
    const tombstones = {
      p5: '2026-01-02T13:00:00.000Z',
    };

    const res = mergeBoardPlays(localPlays, remoteRows, tombstones);
    expect(res.mergedPlays.map(p => [p.id, p.name])).toEqual([
      ['p1', 'Local Newer'],
      ['p2', 'Remote Newer'],
      ['p3', 'Local Only'],
    ]);
    expect(res.toPushUpserts.map(p => p.id).sort()).toEqual(['p1', 'p3']);
    expect(res.toPushDeletes.map(d => d.id)).toEqual(['p5']);
  });
});
