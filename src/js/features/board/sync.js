import { getSupabaseClient, isSupabaseEnabled } from '../../../shared/db/index.js';
import { toast } from '../../../shared/ui/ui.js';
import {
  getBoardLastPullIso,
  getBoardSyncUserId,
  mergeBoardPlays,
  readBoardTombstones,
  readSavedPlays,
  setBoardLastPullIso,
  setBoardSyncUser,
  triggerBoardRender,
  writeBoardTombstones,
  writeSavedPlays,
} from './state.js';

// ============================================================
// STRATEGY BOARD — PER-ACCOUNT LAZY CLOUD SYNC (SUPABASE)
// ============================================================

const SYNC_COOLDOWN_MS = 60_000;

export const boardSyncState = {
  status: 'local', // 'local' | 'syncing' | 'synced' | 'error'
  lastError: '',
  lastSyncedAtMs: 0,
  userId: null,
};

let _inFlightSync = null;

function _toRemoteRow(play, userId) {
  return {
    id: play.id,
    user_id: userId,
    name: play.name || 'Untitled Play',
    court_mode: play.courtMode === 'full' ? 'full' : 'half',
    data: {
      notes: play.notes || '',
      tokens: Array.isArray(play.tokens) ? play.tokens : [],
      strokes: Array.isArray(play.strokes) ? play.strokes : [],
      frames: Array.isArray(play.frames) ? play.frames : [],
    },
    updated_at: play.updatedAt || new Date().toISOString(),
    deleted_at: null,
  };
}

function _formatSyncError(err) {
  const msg = String(err?.message || err || '').trim();
  if (!msg) return 'Could not sync plays.';
  if (/does not exist|schema cache/i.test(msg)) {
    return 'Cloud sync table is not ready yet. Saved locally.';
  }
  return msg;
}

async function _resolveSessionUser() {
  if (!isSupabaseEnabled()) return null;
  const sb = getSupabaseClient();
  if (!sb) return null;
  try {
    const { data, error } = await sb.auth.getSession();
    if (error) return null;
    return data?.session?.user || null;
  } catch {
    return null;
  }
}

export async function ensureBoardUserSynced({ force = false } = {}) {
  if (_inFlightSync) return _inFlightSync;

  _inFlightSync = (async () => {
    const user = await _resolveSessionUser();
    if (!user?.id) {
      setBoardSyncUser(null);
      boardSyncState.status = 'local';
      boardSyncState.userId = null;
      boardSyncState.lastError = '';
      return;
    }

    const userChanged = boardSyncState.userId !== user.id;
    setBoardSyncUser(user.id);
    boardSyncState.userId = user.id;

    const now = Date.now();
    if (
      !force &&
      !userChanged &&
      boardSyncState.status === 'synced' &&
      now - boardSyncState.lastSyncedAtMs < SYNC_COOLDOWN_MS
    ) {
      return;
    }

    const sb = getSupabaseClient();
    if (!sb) return;

    boardSyncState.status = 'syncing';
    boardSyncState.lastError = '';

    try {
      const lastPullIso = (!force && !userChanged) ? getBoardLastPullIso() : null;
      let query = sb
        .from('board_plays')
        .select('id, user_id, name, court_mode, data, updated_at, deleted_at')
        .eq('user_id', user.id)
        .order('updated_at', { ascending: false });

      if (lastPullIso) {
        query = query.gt('updated_at', lastPullIso);
      }

      const { data: remoteRows, error: pullError } = await query;
      if (pullError) throw pullError;

      const localPlays = readSavedPlays();
      const localTombstones = readBoardTombstones();
      const prevIdsSig = localPlays.map(p => `${p.id}:${p.updatedAt}`).join('|');

      let mergedPlays;
      let nextTombstones;
      let toPushUpserts = [];
      let toPushDeletes = [];

      if (lastPullIso) {
        // Delta pull: apply remote updates/deletes directly without pushing untouched local rows.
        const map = new Map(localPlays.map(p => [p.id, p]));
        nextTombstones = { ...localTombstones };
        for (const row of remoteRows || []) {
          if (!row?.id) continue;
          if (row.deleted_at) {
            const localPlay = map.get(row.id);
            if (!localPlay || Date.parse(row.deleted_at || row.updated_at || 0) >= Date.parse(localPlay.updatedAt || 0)) {
              map.delete(row.id);
              delete nextTombstones[row.id];
            }
          } else {
            const localPlay = map.get(row.id);
            if (!localPlay || Date.parse(row.updated_at || 0) >= Date.parse(localPlay.updatedAt || 0)) {
              const d = row.data && typeof row.data === 'object' ? row.data : {};
              map.set(row.id, {
                id: row.id,
                name: row.name || d.name || 'Untitled Play',
                notes: d.notes || '',
                courtMode: row.court_mode === 'full' ? 'full' : 'half',
                tokens: Array.isArray(d.tokens) ? d.tokens : [],
                strokes: Array.isArray(d.strokes) ? d.strokes : [],
                frames: Array.isArray(d.frames) ? d.frames : [],
                updatedAt: row.updated_at || new Date().toISOString(),
              });
              delete nextTombstones[row.id];
            }
          }
        }
        mergedPlays = [...map.values()].sort(
          (a, b) => Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0),
        );
      } else {
        const res = mergeBoardPlays(localPlays, remoteRows || [], localTombstones);
        mergedPlays = res.mergedPlays;
        nextTombstones = res.nextTombstones;
        toPushUpserts = res.toPushUpserts;
        toPushDeletes = res.toPushDeletes;
      }

      if (toPushUpserts.length > 0) {
        const rows = toPushUpserts.map(p => _toRemoteRow(p, user.id));
        const { error: upsertError } = await sb
          .from('board_plays')
          .upsert(rows, { onConflict: 'user_id,id' });
        if (upsertError) throw upsertError;
      }

      for (const del of toPushDeletes) {
        const { error: delError } = await sb
          .from('board_plays')
          .upsert(
            {
              id: del.id,
              user_id: user.id,
              name: '',
              court_mode: 'half',
              data: {},
              updated_at: del.deletedAt,
              deleted_at: del.deletedAt,
            },
            { onConflict: 'user_id,id' },
          );
        if (delError) throw delError;
        delete nextTombstones[del.id];
      }

      writeSavedPlays(mergedPlays);
      writeBoardTombstones(nextTombstones);

      const syncCursor = new Date().toISOString();
      setBoardLastPullIso(syncCursor);
      boardSyncState.status = 'synced';
      boardSyncState.lastSyncedAtMs = Date.now();
      boardSyncState.lastError = '';

      const nextIdsSig = mergedPlays.map(p => `${p.id}:${p.updatedAt}`).join('|');
      if (userChanged || force || prevIdsSig !== nextIdsSig) {
        triggerBoardRender();
      }
    } catch (err) {
      boardSyncState.status = 'error';
      boardSyncState.lastError = _formatSyncError(err);
      if (force) toast(boardSyncState.lastError, 'error');
      triggerBoardRender();
    } finally {
      _inFlightSync = null;
    }
  })();

  return _inFlightSync;
}

export async function pushBoardPlayToCloud(play) {
  const userId = getBoardSyncUserId() || (await _resolveSessionUser())?.id;
  if (!userId || !isSupabaseEnabled()) return;
  const sb = getSupabaseClient();
  if (!sb) return;

  try {
    const { error } = await sb
      .from('board_plays')
      .upsert(_toRemoteRow(play, userId), { onConflict: 'user_id,id' });
    if (error) throw error;
    boardSyncState.status = 'synced';
    boardSyncState.lastSyncedAtMs = Date.now();
    boardSyncState.lastError = '';
  } catch (err) {
    const msg = _formatSyncError(err);
    boardSyncState.status = 'error';
    boardSyncState.lastError = msg;
    toast(msg, 'error');
  }
}

export async function deleteBoardPlayFromCloud(playId) {
  const userId = getBoardSyncUserId() || (await _resolveSessionUser())?.id;
  if (!userId || !isSupabaseEnabled()) return;
  const sb = getSupabaseClient();
  if (!sb) return;

  const deletedAt = new Date().toISOString();
  const tombstones = readBoardTombstones();
  tombstones[playId] = deletedAt;
  writeBoardTombstones(tombstones);

  try {
    const { error } = await sb
      .from('board_plays')
      .upsert(
        {
          id: playId,
          user_id: userId,
          name: '',
          court_mode: 'half',
          data: {},
          updated_at: deletedAt,
          deleted_at: deletedAt,
        },
        { onConflict: 'user_id,id' },
      );
    if (error) throw error;
    const next = readBoardTombstones();
    delete next[playId];
    writeBoardTombstones(next);
    boardSyncState.status = 'synced';
    boardSyncState.lastSyncedAtMs = Date.now();
    boardSyncState.lastError = '';
  } catch (err) {
    boardSyncState.status = 'error';
    boardSyncState.lastError = _formatSyncError(err);
  }
}

export function refreshBoardCloudSync() {
  ensureBoardUserSynced({ force: true });
}
