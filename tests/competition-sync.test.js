import { describe, it, expect, vi } from 'vitest';
import {
  AUTO_COMPLETE_GRACE_DAYS,
  AUTO_SYNC_COOLDOWN_MS,
  applyScheduleSnapshot,
  computeScheduleCounts,
  hasCompletionGraceElapsed,
  isAutoSyncCoolingDown,
  mergeScheduleMatches,
  runCompetitionSync,
  selectMatchesToSync,
  shouldAutoCompleteCompetition,
} from '../src/js/features/sync-export/competition-sync.js';

const completed = (id, dateIso, homeScore = 80, awayScore = 70) => ({
  gsMatchId: id,
  status: 'completed',
  dateIso,
  homeName: 'Home',
  awayName: 'Away',
  homeScore,
  awayScore,
});

const scheduled = (id, dateIso) => ({
  gsMatchId: id,
  status: 'scheduled',
  dateIso,
  homeName: 'Home',
  awayName: 'Away',
  homeScore: null,
  awayScore: null,
});

describe('Smart competition completion (7-day grace)', () => {
  it('keeps a competition Ongoing while all matches are completed inside the grace period', () => {
    const comp = {
      id: 'c1',
      status: 'ongoing',
      matches: [
        completed('g1', '2026-03-01T10:00:00.000Z'),
        completed('g2', '2026-03-05T10:00:00.000Z'),
      ],
    };
    const nowMs = Date.parse('2026-03-09T10:00:00.000Z'); // 4 days after latest

    const snapshot = applyScheduleSnapshot(comp, comp.matches, nowMs);

    expect(snapshot.counts).toEqual({ total: 2, completed: 2, scheduled: 0, live: 0, allCompleted: true });
    expect(snapshot.autoCompleted).toBe(false);
    expect(comp.status).toBe('ongoing');
    expect(hasCompletionGraceElapsed(comp.matches, nowMs)).toBe(false);
  });

  it('imports newly published semifinal/final matches without duplicates and keeps them Ongoing', () => {
    const comp = {
      id: 'c1',
      status: 'ongoing',
      matches: [
        completed('g1', '2026-03-01T10:00:00.000Z'),
        completed('g2', '2026-03-05T10:00:00.000Z'),
      ],
    };
    const nowMs = Date.parse('2026-03-06T10:00:00.000Z');
    const fetched = [
      ...comp.matches,
      scheduled('sf1', '2026-03-07T10:00:00.000Z'),
      scheduled('final', '2026-03-08T10:00:00.000Z'),
    ];

    const first = applyScheduleSnapshot(comp, fetched, nowMs);
    expect(first.newMatches.map(m => m.gsMatchId)).toEqual(['sf1', 'final']);
    expect(comp.matches).toHaveLength(4);
    expect(comp.status).toBe('ongoing');

    const second = applyScheduleSnapshot(comp, fetched, nowMs);
    expect(second.newMatches).toHaveLength(0);
    expect(second.updatedMatches).toHaveLength(0);
    expect(comp.matches).toHaveLength(4);
    expect(new Set(comp.matches.map(m => m.gsMatchId)).size).toBe(4);
  });

  it('auto-transitions to Completed only after 7 days with every match completed', () => {
    const matches = [
      completed('g1', '2026-03-01T10:00:00.000Z'),
      completed('g2', '2026-03-03T10:00:00.000Z'),
    ];
    const comp = { id: 'c1', status: 'ongoing', matches };

    const dayBefore = Date.parse('2026-03-09T23:59:59.000Z');
    expect(shouldAutoCompleteCompetition(comp, matches, dayBefore)).toBe(false);

    const atGraceEnd = Date.parse('2026-03-10T10:00:00.000Z');
    expect(AUTO_COMPLETE_GRACE_DAYS).toBe(7);
    const snapshot = applyScheduleSnapshot(comp, matches, atGraceEnd);
    expect(snapshot.autoCompleted).toBe(true);
    expect(comp.status).toBe('completed');
    expect(comp.completedAt).toBeTruthy();

    const invalidNoMatches = { id: 'c2', status: 'ongoing' };
    expect(shouldAutoCompleteCompetition(invalidNoMatches, [], atGraceEnd)).toBe(false);

    const invalidHasScheduled = { id: 'c3', status: 'ongoing' };
    const mixed = [...matches, scheduled('sf1', '2026-03-04T10:00:00.000Z')];
    expect(shouldAutoCompleteCompetition(invalidHasScheduled, mixed, atGraceEnd)).toBe(false);
  });

  it('uses the 30-minute cooldown for background sync but allows forced manual sync', () => {
    const last = Date.parse('2026-03-10T09:45:00.000Z');
    const inside = Date.parse('2026-03-10T10:00:00.000Z');
    const outside = Date.parse('2026-03-10T10:15:01.000Z');

    expect(AUTO_SYNC_COOLDOWN_MS).toBe(30 * 60 * 1000);
    expect(isAutoSyncCoolingDown(last, inside)).toBe(true);
    expect(isAutoSyncCoolingDown(last, outside)).toBe(false);
    expect(isAutoSyncCoolingDown(0, inside)).toBe(false);
  });
});

describe('Competition sync pipeline', () => {
  it('merges schedules by gsMatchId and syncs only missing/uncompleted completed matches', async () => {
    const comp = {
      id: 'c1',
      status: 'ongoing',
      url: 'https://example.com/100',
      matches: [completed('g1', '2026-03-01T10:00:00.000Z')],
    };
    const nowMs = Date.parse('2026-03-06T10:00:00.000Z');
    const schedule = {
      matches: [
        completed('g1', '2026-03-01T10:00:00.000Z'),
        completed('g2', '2026-03-04T10:00:00.000Z'),
        completed('sf1', '2026-03-05T10:00:00.000Z'),
        scheduled('final', '2026-03-08T10:00:00.000Z'),
      ],
    };
    const syncMatch = vi.fn(async (_comp, match) => `local-${match.gsMatchId}`);

    const result = await runCompetitionSync(comp, {
      schedule,
      matchIndex: { g1: 'local-g1' },
      getLocalMatch: id => (id === 'local-g1' ? { id, status: 'completed' } : null),
      syncMatch,
      nowMs,
    });

    expect(result.syncedCount).toBe(2);
    expect(syncMatch.mock.calls.map(([, m]) => m.gsMatchId)).toEqual(['g2', 'sf1']);
    expect(result.newScheduleMatches.map(m => m.gsMatchId)).toEqual(['g2', 'sf1', 'final']);
    expect(comp.matches).toHaveLength(4);
    expect(result.autoCompleted).toBe(false);
    expect(result.counts.total).toBe(4);
  });

  it('re-syncs a completed match when its published score changes', async () => {
    const comp = {
      id: 'c1',
      status: 'ongoing',
      matches: [completed('g1', '2026-03-01T10:00:00.000Z', 80, 70)],
    };
    const syncMatch = vi.fn(async () => 'local-g1');

    const result = await runCompetitionSync(comp, {
      schedule: { matches: [completed('g1', '2026-03-01T10:00:00.000Z', 90, 70)] },
      matchIndex: { g1: 'local-g1' },
      getLocalMatch: id => Promise.resolve({ id, status: 'completed' }),
      syncMatch,
      nowMs: Date.parse('2026-03-02T10:00:00.000Z'),
    });

    expect(result.updatedScheduleMatches.map(m => m.gsMatchId)).toEqual(['g1']);
    expect(result.syncedCount).toBe(1);
    expect(syncMatch).toHaveBeenCalledTimes(1);
  });

  it('does not duplicate schedule rows when the same document is fetched twice', () => {
    const previous = [completed('g1', '2026-03-01T10:00:00.000Z')];
    const fetched = [...previous, scheduled('sf1', '2026-03-04T10:00:00.000Z')];
    const merged = mergeScheduleMatches(previous, fetched);
    const mergedAgain = mergeScheduleMatches(merged, fetched);
    expect(mergedAgain).toHaveLength(2);
    expect(mergedAgain.map(m => m.gsMatchId)).toEqual(['g1', 'sf1']);
  });

  it('only selects completed matches that are new or not completed locally', async () => {
    const matches = [
      completed('m1', '2026-03-01T10:00:00.000Z'),
      completed('m2', '2026-03-02T10:00:00.000Z'),
      completed('m3', '2026-03-03T10:00:00.000Z'),
      scheduled('m4', '2026-03-04T10:00:00.000Z'),
    ];
    const local = {
      'local-1': { id: 'local-1', status: 'completed' },
      'local-2': { id: 'local-2', status: 'live' },
    };
    const targets = await selectMatchesToSync(
      matches,
      { m1: 'local-1', m2: 'local-2' },
      id => Promise.resolve(local[id] || null),
    );
    expect(targets.map(m => m.gsMatchId)).toEqual(['m2', 'm3']);
  });

  it('computes schedule counts including live and scheduled matches', () => {
    expect(computeScheduleCounts([])).toEqual({ total: 0, completed: 0, scheduled: 0, live: 0, allCompleted: false });
    expect(computeScheduleCounts([
      { status: 'completed' },
      { status: 'scheduled' },
      { status: 'live' },
    ])).toEqual({ total: 3, completed: 1, scheduled: 1, live: 1, allCompleted: false });
  });
});
