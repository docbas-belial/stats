import {
  isAutoSyncCoolingDown,
  runCompetitionSync,
} from '../../../services/competition-sync.js';
import {
  AUTO_SYNC_SETTING_KEY,
  _syncRuntime,
  _scheduleCloudFlush,
  _formatMatchFailure,
} from './state.js';
import {
  _fetchGeniusDoc,
  _parseScheduleDoc,
} from './parser.js';
import {
  _backfillMissingMatchShots,
  _syncSingleMatch,
} from './match-sync.js';

let _renderSyncHandler = null;

function _registerSyncRenderer(fn) {
  _renderSyncHandler = fn;
}

async function _renderSyncIfActive() {
  if (typeof state !== 'undefined' && state?.currentPage === 'sync') {
    const fn = _renderSyncHandler || (typeof window !== 'undefined' ? window.renderSync : null);
    if (typeof fn === 'function') await fn();
  }
}

async function _syncOneCompetition(comp, {
  fetchDocFn = _fetchGeniusDoc,
  syncMatchFn = _syncSingleMatch,
  nowMs = Date.now(),
} = {}) {
  const doc = await fetchDocFn(`${comp.url}/schedule?`);
  const sched = _parseScheduleDoc(doc, comp.url, comp.compId);
  if (comp.name) sched.compName = comp.name;
  const matchIndex = (await getSetting('gs_match_index', {})) || {};

  const result = await runCompetitionSync(comp, {
    schedule: sched,
    matchIndex,
    getLocalMatch: id => txGet('matches', id),
    syncMatch: syncMatchFn,
    nowMs,
  });

  if (_syncRuntime.fetchedSchedule && String(_syncRuntime.fetchedSchedule.compId) === String(comp.compId)) {
    _syncRuntime.fetchedSchedule = {
      ..._syncRuntime.fetchedSchedule,
      teams: sched.teams,
      matches: result.snapshot.matches,
    };
  }

  return result;
}

function _refreshCompetitionViews(changed) {
  if (!changed || typeof state === 'undefined' || !state?.dbReady) return;
  if (state.currentPage === 'sync') {
    const fn = _renderSyncHandler || (typeof window !== 'undefined' ? window.renderSync : null);
    if (typeof fn === 'function') fn().catch(() => { });
    return;
  }
  if (
    state.currentPage &&
    state.currentPage !== 'live' &&
    typeof renderPage === 'function' &&
    (typeof document === 'undefined' || !document.querySelector('#modal-root .modal-overlay'))
  ) {
    renderPage(state.currentPage).catch(() => { });
  }
}

async function _runOngoingCompetitionsSync({
  background = false,
  force = false,
  compId = null,
  fetchDocFn = _fetchGeniusDoc,
  syncMatchFn = _syncSingleMatch,
  nowMs = Date.now(),
} = {}) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (!background) toast('Device is offline', 'error');
    return { synced: 0, failedComps: 0, failedMatches: 0, checkedComps: 0, skipped: 'offline' };
  }
  if (_syncRuntime.syncing || _syncRuntime.autoSyncing) {
    return { synced: 0, failedComps: 0, failedMatches: 0, checkedComps: 0, skipped: 'busy' };
  }

  if (background && !force) {
    const lastAutoSyncAt = Number(await getSetting(AUTO_SYNC_SETTING_KEY, 0)) || 0;
    if (isAutoSyncCoolingDown(lastAutoSyncAt, nowMs)) {
      _syncRuntime.autoSyncChecked = true;
      return { synced: 0, failedComps: 0, failedMatches: 0, checkedComps: 0, skipped: 'cooldown' };
    }
  }

  if (background) {
    _syncRuntime.autoSyncChecked = true;
    _syncRuntime.autoSyncing = true;
    await setSetting(AUTO_SYNC_SETTING_KEY, nowMs);
  } else {
    _syncRuntime.syncing = true;
    _syncRuntime.progressText = 'Checking ongoing...';
    await _renderSyncIfActive();
  }

  let syncedCount = 0;
  let failedComps = 0;
  let failedMatches = 0;
  let checkedComps = 0;
  let newScheduleMatches = 0;
  let updatedScheduleMatches = 0;
  const autoCompletedNames = [];
  const failedMatchDetails = [];
  _syncRuntime.lastSyncSummary = null;

  try {
    const comps = (await getSetting('gs_competitions', [])) || [];
    let ongoingComps = comps.filter(c => (c.status || 'ongoing') === 'ongoing');
    if (compId) ongoingComps = ongoingComps.filter(c => c.id === compId);
    if (ongoingComps.length === 0) {
      if (!background) toast('No ongoing competitions found', 'info');
      return { synced: 0, failedComps: 0, failedMatches: 0, checkedComps: 0, autoCompleted: 0 };
    }

    for (let i = 0; i < ongoingComps.length; i++) {
      const comp = ongoingComps[i];
      if (!comp?.url) continue;
      checkedComps++;
      try {
        if (!background) {
          _syncRuntime.progressText = `Check ${i + 1}/${ongoingComps.length}: ${comp.name || comp.compId}...`;
          await _renderSyncIfActive();
        }
        const result = await _syncOneCompetition(comp, { fetchDocFn, syncMatchFn, nowMs });
        syncedCount += result.syncedCount;
        newScheduleMatches += result.newScheduleMatches.length;
        updatedScheduleMatches += result.updatedScheduleMatches.length;
        if (result.autoCompleted) {
          autoCompletedNames.push(comp.name || comp.compId);
        }
        for (const failure of result.failedMatches) {
          console.warn('[GS Auto-Sync Match Error]', failure.match?.gsMatchId, failure.error);
          failedMatches++;
          failedMatchDetails.push(_formatMatchFailure(
            failure.match,
            failure.error,
            comp.name || comp.compId || '',
          ));
        }
      } catch (compErr) {
        console.warn('[GS Auto-Sync Comp Error]', comp.name || comp.compId, compErr);
        failedComps++;
      }
    }

    await setSetting('gs_competitions', comps);

    _syncRuntime.lastSyncSummary = failedMatches > 0
      ? { source: 'ongoing', done: syncedCount, failed: failedMatches, failedMatches: failedMatchDetails }
      : null;

    const changed = syncedCount > 0
      || newScheduleMatches > 0
      || updatedScheduleMatches > 0
      || autoCompletedNames.length > 0;
    _scheduleCloudFlush(changed);

    if (background) {
      if (changed) {
        const parts = [];
        if (syncedCount > 0) parts.push(`Auto-sync: ${syncedCount} new match added`);
        else if (newScheduleMatches > 0 || updatedScheduleMatches > 0) {
          parts.push(`Auto-sync: ${newScheduleMatches + updatedScheduleMatches} schedule updated`);
        }
        if (autoCompletedNames.length > 0) {
          parts.push(`${autoCompletedNames.length} competition(s) auto-completed`);
        }
        toast(parts.join(' · '), 'success');
        _refreshCompetitionViews(changed);
      }
    } else {
      if (syncedCount > 0 && failedComps === 0 && failedMatches === 0) {
        toast(`Sync Ongoing complete: ${syncedCount} new/updated matches synced!`, 'success');
      } else if (syncedCount > 0) {
        toast(`Sync Ongoing: ${syncedCount} matches done, ${failedComps + failedMatches} failed.`, 'warning');
      } else if (autoCompletedNames.length > 0) {
        toast(`${autoCompletedNames.length} competition(s) auto-completed`, 'success');
      } else if (newScheduleMatches > 0 || updatedScheduleMatches > 0) {
        toast(`Sync Ongoing: ${newScheduleMatches + updatedScheduleMatches} competition schedule updated`, 'success');
      } else if (failedComps > 0) {
        toast(`Sync Ongoing complete: no new matches (${failedComps} competitions failed to fetch).`, 'warning');
      } else {
        toast('All Ongoing competitions up-to-date (0 new matches).', 'info');
      }
    }

    return {
      synced: syncedCount,
      failedComps,
      failedMatches,
      checkedComps,
      newScheduleMatches,
      updatedScheduleMatches,
      autoCompleted: autoCompletedNames.length,
      autoCompletedNames,
    };
  } finally {
    _syncRuntime.syncing = false;
    _syncRuntime.autoSyncing = false;
    _syncRuntime.progressText = '';
    if (!background) {
      await _renderSyncIfActive();
    }
  }
}

async function syncOngoingCompetitions(options = {}) {
  return _runOngoingCompetitionsSync({ ...options, background: false, force: true });
}

async function autoSyncOngoingCompetitions(options = {}) {
  return _runOngoingCompetitionsSync({ ...options, background: true, force: false });
}

async function syncCompetitionNow(compId, {
  fetchDocFn = _fetchGeniusDoc,
  syncMatchFn = _syncSingleMatch,
  nowMs = Date.now(),
} = {}) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { synced: 0, failedComps: 0, failedMatches: 0, checkedComps: 0, skipped: 'offline' };
  }
  if (_syncRuntime.syncing || _syncRuntime.autoSyncing) {
    return { synced: 0, failedComps: 0, failedMatches: 0, checkedComps: 0, skipped: 'busy' };
  }

  _syncRuntime.syncing = true;
  _syncRuntime.progressText = 'Checking competition...';
  _syncRuntime.lastSyncSummary = null;

  try {
    const comps = (await getSetting('gs_competitions', [])) || [];
    const comp = comps.find(c => c.id === compId);
    if (!comp) {
      return { synced: 0, failedComps: 0, failedMatches: 0, checkedComps: 0, skipped: 'not_found' };
    }
    const result = await _syncOneCompetition(comp, { fetchDocFn, syncMatchFn, nowMs });
    await setSetting('gs_competitions', comps);

    // Backfill shot chart data for already-Final matches in this competition
    // that currently have 0 rows in match_shots (historical competitions).
    try {
      const backfilled = await _backfillMissingMatchShots(comp, comp.matches || []);
      if (backfilled > 0) _scheduleCloudFlush(true);
    } catch (err) {
      console.warn('[Shot Chart] backfill skipped for', comp.id || comp.compId, err?.message || err);
    }

    const failedMatchDetails = result.failedMatches.map(failure => _formatMatchFailure(
      failure.match,
      failure.error,
      comp.name || comp.compId || '',
    ));
    _syncRuntime.lastSyncSummary = failedMatchDetails.length > 0
      ? { source: 'ongoing', done: result.syncedCount, failed: failedMatchDetails.length, failedMatches: failedMatchDetails }
      : null;

    const changed = result.syncedCount > 0
      || result.newScheduleMatches.length > 0
      || result.updatedScheduleMatches.length > 0
      || result.autoCompleted;
    _scheduleCloudFlush(changed);

    return {
      comp,
      synced: result.syncedCount,
      failedComps: 0,
      failedMatches: failedMatchDetails.length,
      checkedComps: 1,
      newScheduleMatches: result.newScheduleMatches.length,
      updatedScheduleMatches: result.updatedScheduleMatches.length,
      autoCompleted: result.autoCompleted,
      autoCompletedNames: result.autoCompleted ? [comp.name || comp.compId] : [],
    };
  } finally {
    _syncRuntime.syncing = false;
    _syncRuntime.progressText = '';
  }
}

export {
  _registerSyncRenderer,
  _renderSyncIfActive,
  _syncOneCompetition,
  _refreshCompetitionViews,
  _runOngoingCompetitionsSync,
  syncOngoingCompetitions,
  autoSyncOngoingCompetitions,
  syncCompetitionNow,
};
