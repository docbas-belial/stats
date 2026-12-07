import { describe, it, expect, vi } from 'vitest';

vi.stubGlobal('window', { addEventListener: vi.fn() });
vi.stubGlobal('document', { addEventListener: vi.fn(), hidden: false });

const { collectOutboxBatch, mapWithConcurrency, nextBackoffDelay } = await import('../src/js/core/db.js');

describe('collectOutboxBatch', () => {
  it('merges upserts for the same table even when interleaved with other tables', () => {
    const outbox = [
      { op: 'upsert', store: 'game_events', rows: [{ id: 'e1', pts: 2 }] },
      { op: 'upsert', store: 'audit_log', rows: [{ id: 'a1' }] },
      { op: 'upsert', store: 'game_events', rows: [{ id: 'e2', pts: 3 }, { id: 'e1', pts: 3 }] },
      { op: 'upsert', store: 'audit_log', rows: [{ id: 'a2' }] },
    ];

    const firstBatch = collectOutboxBatch(outbox);
    expect(firstBatch.op).toBe('upsert');
    expect(firstBatch.store).toBe('game_events');
    expect(firstBatch.batch).toHaveLength(2);
    expect(firstBatch.payload).toEqual([
      { id: 'e1', pts: 3 },
      { id: 'e2', pts: 3 },
    ]);

    const sent = new Set(firstBatch.batch);
    const remaining = outbox.filter(o => !sent.has(o));
    const secondBatch = collectOutboxBatch(remaining);
    expect(secondBatch.op).toBe('upsert');
    expect(secondBatch.store).toBe('audit_log');
    expect(secondBatch.batch).toHaveLength(2);
    expect(secondBatch.payload).toEqual([{ id: 'a1' }, { id: 'a2' }]);
  });

  it('batches consecutive deletes for the same table and stops before same-table upsert', () => {
    const outbox = [
      { op: 'delete', store: 'player_match_stats', id: 'p1' },
      { op: 'delete', store: 'match_rosters', id: 'r1' },
      { op: 'delete', store: 'player_match_stats', ids: ['p2', 'p3', 'p1'] },
      { op: 'upsert', store: 'player_match_stats', rows: [{ id: 'p1', pts: 10 }] },
      { op: 'delete', store: 'player_match_stats', id: 'p4' },
    ];

    const batch = collectOutboxBatch(outbox);
    expect(batch.op).toBe('delete');
    expect(batch.store).toBe('player_match_stats');
    expect(batch.batch).toHaveLength(2);
    expect(batch.payload).toEqual(['p1', 'p2', 'p3']);
  });
});

describe('pull concurrency and backoff', () => {
  it('limits concurrent tasks to the configured ceiling while preserving order', async () => {
    let active = 0;
    let maxActive = 0;
    const items = ['a', 'b', 'c', 'd', 'e', 'f'];

    const results = await mapWithConcurrency(items, 2, async (item) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise(resolve => setTimeout(resolve, 10));
      active -= 1;
      return item.toUpperCase();
    });

    expect(maxActive).toBeLessThanOrEqual(2);
    expect(results).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
  });

  it('doubles backoff delay up to the 5 minute cap', () => {
    expect(nextBackoffDelay(15000)).toBe(30000);
    expect(nextBackoffDelay(30000)).toBe(60000);
    expect(nextBackoffDelay(60000)).toBe(120000);
    expect(nextBackoffDelay(240000)).toBe(300000);
    expect(nextBackoffDelay(300000)).toBe(300000);
  });
});
