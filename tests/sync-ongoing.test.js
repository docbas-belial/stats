import { describe, it, expect, vi, beforeEach } from 'vitest';

const settingsStore = {};
const matchesStore = {};
const toastMock = vi.fn();
const scheduleFlushMock = vi.fn();
const isSupabaseEnabledMock = vi.fn(() => true);

vi.stubGlobal('window', {});
vi.stubGlobal('navigator', { onLine: true });
vi.stubGlobal('document', {
  getElementById: vi.fn(() => null),
  querySelector: vi.fn(() => null),
});
vi.stubGlobal('now', () => '2026-12-07T00:00:00.000Z');
vi.stubGlobal('getSetting', async (k, def = null) => (k in settingsStore ? settingsStore[k] : def));
vi.stubGlobal('setSetting', async (k, v) => { settingsStore[k] = v; });
vi.stubGlobal('txGet', async (store, id) => (store === 'matches' ? matchesStore[id] || null : null));
vi.stubGlobal('txGetAll', async () => []);
vi.stubGlobal('toast', toastMock);
vi.stubGlobal('isSupabaseEnabled', isSupabaseEnabledMock);
vi.stubGlobal('_scheduleFlush', scheduleFlushMock);
vi.stubGlobal('state', { dbReady: true, currentPage: 'dashboard' });
vi.stubGlobal('renderPage', vi.fn(async () => {}));

const {
  _detectCompStatus,
  _updateCompScheduleStats,
  _isCompAllMatchesDone,
  _findMatchesToAutoSync,
  _runOngoingCompetitionsSync,
  _syncRuntime,
} = await import('../src/js/views/system/sync.js');

function makeScheduleDoc(compName, matches) {
  const wrapHtml = matches.map(m => {
    const cls = m.status === 'completed' ? 'STATUS_COMPLETE' : m.status === 'live' ? 'STATUS_LIVE' : 'STATUS_SCHEDULED';
    return {
      getAttribute: (attr) => (attr === 'id' ? `extfix_${m.gsMatchId}` : null),
      className: `match-wrap ${cls}`,
      querySelector: (sel) => {
        if (sel === 'a[href*="/match/"]') return { getAttribute: () => `/match/${m.gsMatchId}` };
        if (sel === '.home-team') return { querySelector: (s) => (s === '.team-name-full' ? { textContent: 'Team A' } : null) };
        if (sel === '.away-team') return { querySelector: (s) => (s === '.team-name-full' ? { textContent: 'Team B' } : null) };
        return null;
      },
    };
  });
  return {
    querySelector: (sel) => (sel.includes('h1') ? { textContent: compName } : null),
    querySelectorAll: (sel) => (sel === '.match-wrap' ? wrapHtml : []),
  };
}

describe('Genius Sports Ongoing/Completed status & Auto-Sync', () => {
  beforeEach(() => {
    for (const k of Object.keys(settingsStore)) delete settingsStore[k];
    for (const k of Object.keys(matchesStore)) delete matchesStore[k];
    toastMock.mockClear();
    scheduleFlushMock.mockClear();
    isSupabaseEnabledMock.mockReturnValue(true);
    _syncRuntime.syncing = false;
    _syncRuntime.autoSyncing = false;
    _syncRuntime.autoSyncChecked = false;
    _syncRuntime.fetchedSchedule = null;
    vi.stubGlobal('navigator', { onLine: true });
  });

  it('detects ongoing when scheduled or live matches exist, and completed when all are completed', () => {
    expect(_detectCompStatus([])).toBe('ongoing');
    expect(_detectCompStatus([{ status: 'completed' }, { status: 'scheduled' }])).toBe('ongoing');
    expect(_detectCompStatus([{ status: 'completed' }, { status: 'live' }])).toBe('ongoing');
    expect(_detectCompStatus([{ status: 'completed' }, { status: 'completed' }])).toBe('completed');
  });

  it('updates schedule stats without overwriting manual ongoing status', () => {
    const comp = { id: 'c1', status: 'ongoing' };
    _updateCompScheduleStats(comp, [{ status: 'completed' }, { status: 'completed' }]);
    expect(comp.status).toBe('ongoing');
    expect(comp.totalMatches).toBe(2);
    expect(comp.completedMatches).toBe(2);
    expect(_isCompAllMatchesDone(comp)).toBe(true);

    const legacyComp = { id: 'c2' };
    _updateCompScheduleStats(legacyComp, [{ status: 'completed' }]);
    expect(legacyComp.status).toBe('completed');
    expect(_isCompAllMatchesDone(legacyComp)).toBe(false);
  });

  it('selects completed matches that are new or previously scheduled/live locally', async () => {
    matchesStore['loc-1'] = { id: 'loc-1', status: 'completed' };
    matchesStore['loc-2'] = { id: 'loc-2', status: 'live' };
    const matchIndex = { m1: 'loc-1', m2: 'loc-2' };
    const schedMatches = [
      { gsMatchId: 'm1', status: 'completed' },
      { gsMatchId: 'm2', status: 'completed' },
      { gsMatchId: 'm3', status: 'completed' },
      { gsMatchId: 'm4', status: 'scheduled' },
    ];

    const targets = await _findMatchesToAutoSync(schedMatches, matchIndex, id => Promise.resolve(matchesStore[id] || null));
    expect(targets.map(t => t.gsMatchId)).toEqual(['m2', 'm3']);
  });

  it('runs background auto-sync once per session, skips failed comps safely, toasts and triggers cloud sync', async () => {
    settingsStore.gs_competitions = [
      { id: 'c-done', compId: '100', name: 'Done Cup', url: 'https://example.com/100', status: 'completed' },
      { id: 'c-fail', compId: '101', name: 'Fail Cup', url: 'https://example.com/101', status: 'ongoing' },
      { id: 'c-ok', compId: '102', name: 'Active Cup', url: 'https://example.com/102', status: 'ongoing' },
    ];
    settingsStore.gs_match_index = { m1: 'loc-1' };
    matchesStore['loc-1'] = { id: 'loc-1', status: 'completed' };

    const fetchDocFn = vi.fn(async (url) => {
      if (url.includes('/101/')) throw new Error('CORS / Network error');
      return makeScheduleDoc('Active Cup', [
        { gsMatchId: 'm1', status: 'completed' },
        { gsMatchId: 'm2', status: 'completed' },
        { gsMatchId: 'm3', status: 'scheduled' },
      ]);
    });
    const syncMatchFn = vi.fn(async () => 'loc-2');

    const res1 = await _runOngoingCompetitionsSync({ background: true, fetchDocFn, syncMatchFn });
    expect(res1.checkedComps).toBe(2);
    expect(res1.failedComps).toBe(1);
    expect(res1.synced).toBe(1);
    expect(syncMatchFn).toHaveBeenCalledTimes(1);
    expect(toastMock).toHaveBeenCalledWith('Auto-sync: 1 match baru ditambahkan', 'success');
    expect(scheduleFlushMock).toHaveBeenCalledWith(0);

    // Second background call in same session is skipped by guard
    const res2 = await _runOngoingCompetitionsSync({ background: true, fetchDocFn, syncMatchFn });
    expect(res2.skipped).toBe('already_checked');
    expect(syncMatchFn).toHaveBeenCalledTimes(1);
  });
});
