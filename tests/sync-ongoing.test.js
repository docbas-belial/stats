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
  _parseScheduleDoc,
  _updateCompScheduleStats,
  _isCompAllMatchesDone,
  _findMatchesToAutoSync,
  _runOngoingCompetitionsSync,
  _fetchGeniusDoc,
  _syncSingleMatch,
  syncCompetitionNow,
  renderSync,
  _syncRuntime,
} = await import('../src/js/features/sync-export/sync/index.js');

function makeScheduleDoc(compName, matches) {
  const wrapHtml = matches.map(m => {
    const cls = m.status === 'completed' ? 'STATUS_COMPLETE'
      : m.status === 'live' ? 'STATUS_LIVE'
      : m.status === 'in_progress' ? 'STATUS_IN_PROGRESS'
      : 'STATUS_SCHEDULED';
    return {
      getAttribute: (attr) => (attr === 'id' ? `extfix_${m.gsMatchId}` : null),
      className: `match-wrap ${cls}`,
      querySelector: (sel) => {
        if (sel === 'a[href*="/match/"]') return { getAttribute: () => `/match/${m.gsMatchId}` };
        if (sel === '.home-team') return { querySelector: (s) => {
          if (s === '.team-name-full') return { textContent: 'Team A' };
          if (s.includes('.homescore')) return { textContent: m.homeScore != null ? String(m.homeScore) : '' };
          return null;
        } };
        if (sel === '.away-team') return { querySelector: (s) => {
          if (s === '.team-name-full') return { textContent: 'Team B' };
          if (s.includes('.awayscore')) return { textContent: m.awayScore != null ? String(m.awayScore) : '' };
          return null;
        } };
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
    // Auto-completion is owned by the 7-day grace rule, never by a fetch.
    expect(legacyComp.status).toBe('ongoing');
    expect(_isCompAllMatchesDone(legacyComp)).toBe(true);
  });

  it('maps Genius STATUS_IN_PROGRESS rows to live matches', () => {
    const doc = makeScheduleDoc('Live Cup', [
      { gsMatchId: 'l1', status: 'in_progress', homeScore: 0, awayScore: 2 },
      { gsMatchId: 'l2', status: 'scheduled' },
      { gsMatchId: 'l3', status: 'completed', homeScore: 80, awayScore: 70 },
    ]);
    const parsed = _parseScheduleDoc(doc, 'https://example.com/1', '1');
    expect(parsed.matches.map(m => [m.gsMatchId, m.status])).toEqual([
      ['l1', 'live'],
      ['l2', 'scheduled'],
      ['l3', 'completed'],
    ]);
    expect(parsed.matches[0]).toMatchObject({ homeScore: 0, awayScore: 2 });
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
    expect(toastMock).toHaveBeenCalledWith('Auto-sync: 1 new match added', 'success');
    expect(scheduleFlushMock).toHaveBeenCalledWith(0);

    // Second background call inside the 30-minute cooldown is skipped
    const res2 = await _runOngoingCompetitionsSync({ background: true, fetchDocFn, syncMatchFn });
    expect(res2.skipped).toBe('cooldown');
    expect(syncMatchFn).toHaveBeenCalledTimes(1);

    // Forced/manual sync bypasses the cooldown
    const res3 = await _runOngoingCompetitionsSync({ background: false, force: true, fetchDocFn, syncMatchFn });
    expect(res3.skipped).toBeUndefined();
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

  it('saves match & boxscore when shotchart fails without requesting play-by-play, and skips empty player names', async () => {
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
    expect(Object.hasOwn(savedDetail, 'playByPlay')).toBe(false);
    expect(fetchDocFn.mock.calls.some(([url]) => url.includes('/playbyplay?'))).toBe(false);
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
    vi.stubGlobal('state', { dbReady: true, currentPage: 'sync' });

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

  it('lets manual Sync Now bypass the 30-minute auto-sync cooldown and refresh competition data', async () => {
    const nowMs = Date.parse('2026-12-07T00:10:00.000Z');
    settingsStore.gs_competitions = [
      { id: 'c-now', compId: '300', name: 'Manual Cup', url: 'https://example.com/300', status: 'ongoing' },
    ];
    settingsStore.gs_last_auto_sync_at = Date.parse('2026-12-07T00:00:00.000Z');
    settingsStore.gs_match_index = {};

    const fetchDocFn = vi.fn(async () => makeScheduleDoc('Manual Cup', [
      { gsMatchId: 'm-manual-1', status: 'completed' },
    ]));
    const syncMatchFn = vi.fn(async () => 'local-manual-1');

    const autoRes = await _runOngoingCompetitionsSync({ background: true, nowMs, fetchDocFn, syncMatchFn });
    expect(autoRes.skipped).toBe('cooldown');
    expect(fetchDocFn).not.toHaveBeenCalled();

    const manualRes = await syncCompetitionNow('c-now', { nowMs, fetchDocFn, syncMatchFn });
    expect(manualRes.skipped).toBeUndefined();
    expect(manualRes.synced).toBe(1);
    expect(syncMatchFn).toHaveBeenCalledTimes(1);

    const savedComp = settingsStore.gs_competitions.find(c => c.id === 'c-now');
    expect(savedComp.matches.map(m => m.gsMatchId)).toEqual(['m-manual-1']);
    expect(savedComp.totalMatches).toBe(1);
    expect(savedComp.lastSyncedAt).toBeTruthy();
  });
});
