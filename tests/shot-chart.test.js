import { describe, it, expect, vi, beforeEach } from 'vitest';

// Stub browser globals used by db.js at module top-level and by the shot chart code.
vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn(), open: vi.fn() });
vi.stubGlobal('document', { addEventListener: vi.fn(), removeEventListener: vi.fn(), getElementById: vi.fn(() => null) });
vi.stubGlobal('navigator', { onLine: true });

const fakeFetch = vi.fn();
const captured = { txGetAll: [], txMultiDelete: [], txMultiPut: [], now: [] };
let existingForMatch = [];

vi.stubGlobal('fetch', fakeFetch);
vi.stubGlobal('txGetAll', async (store, field, value) => {
  captured.txGetAll.push({ store, field, value });
  if (store === 'match_shots' && field === 'gs_match_id') return existingForMatch;
  return [];
});
vi.stubGlobal('txMultiDelete', async (store, ids) => {
  captured.txMultiDelete.push({ store, ids });
});
vi.stubGlobal('txMultiPut', async (store, rows) => {
  captured.txMultiPut.push({ store, rows });
});
vi.stubGlobal('now', () => {
  captured.now.push();
  return '2026-12-07T00:00:00.000Z';
});

const {
  normalizeShotCoord,
  isTrackableShot,
  mapShotType,
  resolvePlayer,
  parseMatchShots,
  _fetchJson,
  fibaLiveStatsDataUrl,
  fibaLiveStatsShotUrl,
} = await import('../src/js/features/sync-export/competition-sync.js');
const { saveMatchShots, txGetAll } = await import('../src/js/shared/db/index.js');

describe('FIBA shot coordinate normalization', () => {
  it('keeps x <= 50 unchanged (left half-court)', () => {
    expect(normalizeShotCoord(30, 70)).toEqual({ normX: 30, normY: 70 });
    expect(normalizeShotCoord(50, 10)).toEqual({ normX: 50, normY: 10 });
    expect(normalizeShotCoord(0, 100)).toEqual({ normX: 0, normY: 100 });
  });

  it('rotates x > 50 by 180 degrees into the left half-court', () => {
    expect(normalizeShotCoord(80, 30)).toEqual({ normX: 20, normY: 70 });
    expect(normalizeShotCoord(100, 100)).toEqual({ normX: 0, normY: 0 });
    expect(normalizeShotCoord(60, 40)).toEqual({ normX: 40, normY: 60 });
  });

  it('returns null for non-finite coordinates', () => {
    expect(normalizeShotCoord(null, 10)).toBeNull();
    expect(normalizeShotCoord(10, undefined)).toBeNull();
    expect(normalizeShotCoord(NaN, 10)).toBeNull();
    expect(normalizeShotCoord(30, NaN)).toBeNull();
  });
});

describe('trackable shot filtering ((0, 0) and missing coords)', () => {
  it('rejects null or undefined coordinates', () => {
    expect(isTrackableShot(null, 10)).toBe(false);
    expect(isTrackableShot(10, null)).toBe(false);
    expect(isTrackableShot(undefined, undefined)).toBe(false);
  });

  it('rejects the untracked (0, 0) origin', () => {
    expect(isTrackableShot(0, 0)).toBe(false);
  });

  it('accepts valid coordinates', () => {
    expect(isTrackableShot(50, 100)).toBe(true);
    expect(isTrackableShot(30, 70)).toBe(true);
    expect(isTrackableShot(0, 10)).toBe(true);
    expect(isTrackableShot('30', '70')).toBe(true);
  });
});

describe('mapShotType', () => {
  it('maps 3PT by type string and by 3 points', () => {
    expect(mapShotType({ shotType: '3PT' })).toBe('3PT');
    expect(mapShotType({ t: '3pt' })).toBe('3PT');
    expect(mapShotType({ ps: 3 })).toBe('3PT');
    expect(mapShotType({ points: 3 })).toBe('3PT');
  });

  it('defaults to 2PT', () => {
    expect(mapShotType({ shotType: '2PT' })).toBe('2PT');
    expect(mapShotType({ ps: 2 })).toBe('2PT');
    expect(mapShotType({})).toBe('2PT');
  });
});

describe('resolvePlayer', () => {
  it('resolves player number and name from the pl map by id', () => {
    const players = new Map([
      ['p1', { id: 'p1', nu: 7, fn: 'John', ln: 'Doe' }],
      ['p2', { id: 'p2', number: 11, name: 'Jane Smith' }],
    ]);
    expect(resolvePlayer({ plid: 'p1' }, players)).toEqual({ player_number: 7, player_name: 'John Doe' });
    expect(resolvePlayer({ playerId: 'p2' }, players)).toEqual({ player_number: 11, player_name: 'Jane Smith' });
  });

  it('returns nulls when player is not found', () => {
    expect(resolvePlayer({ plid: 'nope' }, new Map())).toEqual({ player_number: null, player_name: null });
    expect(resolvePlayer({}, null)).toEqual({ player_number: null, player_name: null });
  });
});

describe('parseMatchShots', () => {
  const baseData = {
    tm: {
      '1': {
        name: 'Home Team', code: 'HT',
        pl: [{ id: 'p1', nu: 7, fn: 'John', ln: 'Doe' }, { id: 'p2', nu: 11, fn: 'Jane', ln: 'Smith' }],
        shot: [
          { x: 30, y: 70, per: 1, r: 1, plid: 'p1', shotType: '2PT' },
          { x: 80, y: 30, per: 2, r: 0, plid: 'p1', shotType: '3PT' },
          { x: '60', y: '40', per: 3, r: 1, plid: 'p2' },        // string coords -> rotate to (40, 60)
          { x: null, y: 50, per: 1, r: 1 },                       // untracked (null x) -> skipped
          { x: 0, y: 0, per: 1, r: 1 },                           // untracked (0,0) -> skipped
        ],
      },
      '2': {
        name: 'Away Team', code: 'AT',
        pl: [],
        shot: [],
      },
    },
  };

  it('parses, normalizes, resolves players and assigns teams', () => {
    const shots = parseMatchShots(baseData, {
      gsMatchId: 'm1',
      competitionId: 'c1',
      homeName: 'Home',
      awayName: 'Away',
    });
    expect(shots).toHaveLength(3);

    const [s1, s2, s3] = shots;
    expect(s1.gs_match_id).toBe('m1');
    expect(s1.competition_id).toBe('c1');
    expect(s1.team_name).toBe('Home Team');
    expect(s1.team_code).toBe('HT');
    expect(s1.player_name).toBe('John Doe');
    expect(s1.player_number).toBe(7);
    expect(s1.quarter).toBe(1);
    expect(s1.made).toBe(true);
    expect(s1.shot_type).toBe('2PT');
    expect(s1.norm_x).toBe(30);
    expect(s1.norm_y).toBe(70);

    // x > 50 rotated into left half-court
    expect(s2.norm_x).toBe(20);
    expect(s2.norm_y).toBe(70);
    expect(s2.made).toBe(false);
    expect(s2.shot_type).toBe('3PT');

    // string coords rotated
    expect(s3.norm_x).toBe(40);
    expect(s3.norm_y).toBe(60);
    expect(s3.player_name).toBe('Jane Smith');
  });

  it('returns an empty array when shot is missing or empty', () => {
    expect(parseMatchShots({ tm: { '1': {}, '2': {} } }, { gsMatchId: 'm1' })).toEqual([]);
    expect(parseMatchShots({ tm: { '1': { shot: null }, '2': { shot: [] } } }, { gsMatchId: 'm1' })).toEqual([]);
    expect(parseMatchShots(null, { gsMatchId: 'm1' })).toEqual([]);
    expect(parseMatchShots(undefined, { gsMatchId: 'm1' })).toEqual([]);
  });
});

describe('fibaLiveStats URLs', () => {
  it('builds the data.json and sc.html URLs', () => {
    expect(fibaLiveStatsDataUrl('m1')).toBe('https://fibalivestats.dcd.shared.geniussports.com/data/m1/data.json');
    expect(fibaLiveStatsShotUrl('m1')).toBe('https://fibalivestats.dcd.shared.geniussports.com/u/IBF/m1/sc.html');
  });
});

describe('_fetchJson (graceful failure)', () => {
  beforeEach(() => {
    fakeFetch.mockReset();
  });

  it('returns parsed JSON for a successful response', async () => {
    fakeFetch.mockResolvedValue({ ok: true, json: async () => ({ a: 1 }) });
    const data = await _fetchJson('https://example.com/data.json');
    expect(data).toEqual({ a: 1 });
    expect(fakeFetch).toHaveBeenCalledTimes(1);
  });

  it('returns null (skips) on 403 without retrying', async () => {
    fakeFetch.mockResolvedValue({ ok: false, status: 403 });
    const data = await _fetchJson('https://example.com/data.json', { retries: 2 });
    expect(data).toBeNull();
    expect(fakeFetch).toHaveBeenCalledTimes(1);
  });

  it('returns null (skips) on 404 without retrying', async () => {
    fakeFetch.mockResolvedValue({ ok: false, status: 404 });
    const data = await _fetchJson('https://example.com/data.json', { retries: 2 });
    expect(data).toBeNull();
    expect(fakeFetch).toHaveBeenCalledTimes(1);
  });

  it('returns null (skips) after retries on network failure', async () => {
    fakeFetch.mockRejectedValue(new TypeError('network down'));
    const data = await _fetchJson('https://example.com/data.json', { retries: 2, retryDelayMs: 1 });
    expect(data).toBeNull();
    expect(fakeFetch).toHaveBeenCalledTimes(3);
  });
});

