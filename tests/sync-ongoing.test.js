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

let idCounter = 0;
vi.stubGlobal('uuid', () => `id-${++idCounter}`);
vi.stubGlobal('txPut', async (store, obj) => {
  if (store === 'matches') matchesStore[obj.id] = obj;
  return obj;
});
vi.stubGlobal('txDelete', async () => {});
vi.stubGlobal('txMultiPut', async () => {});
vi.stubGlobal('DOMParser', class {
  parseFromString(html) {
    return { _html: html, querySelector: () => null, querySelectorAll: () => [] };
  }
});

const {
  _detectCompStatus,
  _updateCompScheduleStats,
  _isCompAllMatchesDone,
  _findMatchesToAutoSync,
  _runOngoingCompetitionsSync,
  _fetchGeniusDoc,
  _syncSingleMatch,
  renderSync,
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
    _syncRuntime.lastSyncSummary = null;
    idCounter = 0;
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('document', {
      getElementById: vi.fn(() => null),
      querySelector: vi.fn(() => null),
    });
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

  it('retries _fetchGeniusDoc on network error, 429, and 5xx, but does not retry on 404', async () => {
    const netFetch = vi.fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({ ok: false, status: 429, text: async () => '' })
      .mockResolvedValueOnce({ ok: true, status: 200, text: async () => '<html>ok</html>' });

    const doc = await _fetchGeniusDoc('https://example.com/boxscore?', { retries: 2, retryDelayMs: 1, fetchFn: netFetch });
    expect(doc._html).toBe('<html>ok</html>');
    expect(netFetch).toHaveBeenCalledTimes(3);

    const notFoundFetch = vi.fn().mockResolvedValue({ ok: false, status: 404, text: async () => '' });
    await expect(_fetchGeniusDoc('https://example.com/shotchart?', { retries: 2, retryDelayMs: 1, fetchFn: notFoundFetch }))
      .rejects.toThrow('HTTP 404');
    expect(notFoundFetch).toHaveBeenCalledTimes(1);
  });

  it('saves match & boxscore when playbyplay or shotchart fail, and skips empty player names', async () => {
    const makeBoxDoc = () => {
      const makeRow = (num, name, pts) => ({
        querySelectorAll: () => [
          { textContent: num },
          { textContent: name },
          { textContent: '20:00' },
          { textContent: String(pts) },
        ],
      });
      const makeTable = (rows) => ({
        querySelectorAll: (sel) => {
          if (sel === 'thead th') return [{ textContent: 'No' }, { textContent: 'Player' }, { textContent: 'Min' }, { textContent: 'Pts' }];
          if (sel === 'tbody tr') return rows;
          return [];
        },
      });
      return {
        querySelectorAll: () => [
          makeTable([makeRow('7', 'Andi Pratama', 12), makeRow('99', '   ', 0)]),
          makeTable([makeRow('10', 'Budi Santoso', 8)]),
        ],
      };
    };

    const fetchDocFn = vi.fn(async (url) => {
      if (url.includes('/boxscore?')) return makeBoxDoc();
      if (url.includes('/playbyplay?')) throw new Error('HTTP 404');
      if (url.includes('/shotchart?')) throw new Error('HTTP 404');
      return null;
    });

    const comp = { compId: '49607', name: 'Test Cup', seasonId: 's1' };
    const mMeta = {
      gsMatchId: 'm-opt-1',
      matchBaseUrl: 'https://example.com/match/m-opt-1',
      homeTeamId: 't1',
      awayTeamId: 't2',
      homeName: 'Team Home',
      awayName: 'Team Away',
      homeScore: 12,
      awayScore: 8,
      status: 'completed',
      dateIso: '2026-12-07T10:00:00.000Z',
    };

    const matchId = await _syncSingleMatch(comp, mMeta, { fetchDocFn });
    expect(matchId).toBeTruthy();
    const savedDetail = settingsStore[`gs_match_${matchId}`];
    expect(savedDetail.playByPlay).toEqual([]);
    expect(savedDetail.shotChart).toEqual([]);
    expect(savedDetail.homeBox).toHaveLength(1);
    expect(savedDetail.homeBox[0].name).toBe('Andi Pratama');

    // Boxscore failure still rejects the match
    const failBoxFetch = vi.fn(async () => { throw new Error('HTTP 500 boxscore'); });
    await expect(_syncSingleMatch(comp, mMeta, { fetchDocFn: failBoxFetch })).rejects.toThrow('HTTP 500 boxscore');
  });

  it('records failed match details and renders them in the Sync failure banner', async () => {
    settingsStore.gs_competitions = [
      { id: 'c-1', compId: '200', name: 'DBL Test', url: 'https://example.com/200', status: 'ongoing' },
    ];
    settingsStore.gs_match_index = {};

    const fetchDocFn = vi.fn(async () => makeScheduleDoc('DBL Test', [
      { gsMatchId: 'm-fail-1', status: 'completed' },
    ]));
    const syncMatchFn = vi.fn(async () => {
      throw new Error('HTTP 502 saat mengambil boxscore');
    });

    const contentEl = { innerHTML: '' };
    vi.stubGlobal('document', {
      getElementById: (id) => (id === 'content' ? contentEl : null),
      querySelector: () => null,
    });

    const res = await _runOngoingCompetitionsSync({ background: false, fetchDocFn, syncMatchFn });
    expect(res.failedMatches).toBe(1);
    expect(_syncRuntime.lastSyncSummary).toBeTruthy();
    expect(_syncRuntime.lastSyncSummary.failed).toBe(1);
    expect(_syncRuntime.lastSyncSummary.failedMatches[0]).toMatchObject({
      matchId: 'm-fail-1',
      label: 'Team A vs Team B',
    });

    expect(contentEl.innerHTML).toContain('gs-sync-failure-banner');
    expect(contentEl.innerHTML).toContain('Team A vs Team B');
    expect(contentEl.innerHTML).toContain('HTTP 502 saat mengambil boxscore');
  });
});
