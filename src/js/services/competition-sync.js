// ============================================================
// COMPETITION SYNC SERVICE
// Shared pipeline for background auto-sync and manual "Sync Now".
// ============================================================

export const AUTO_SYNC_COOLDOWN_MS = 30 * 60 * 1000;
export const AUTO_COMPLETE_GRACE_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export function computeScheduleCounts(matches = []) {
  const total = matches.length;
  let completed = 0;
  let scheduled = 0;
  let live = 0;
  for (const m of matches) {
    if (m.status === 'completed') completed++;
    else if (m.status === 'live') live++;
    else scheduled++;
  }
  const allCompleted = total > 0 && scheduled === 0 && live === 0 && completed === total;
  return { total, completed, scheduled, live, allCompleted };
}

export function detectCompStatus(matches = []) {
  const { total, scheduled, live, completed } = computeScheduleCounts(matches);
  if (total === 0) return 'ongoing';
  if (scheduled > 0 || live > 0) return 'ongoing';
  if (completed > 0) return 'completed';
  return 'ongoing';
}

export function matchTimestamp(match) {
  if (!match) return null;
  const raw = match.dateIso || match.date || match.rawDate || '';
  const ts = Date.parse(raw);
  return Number.isFinite(ts) ? ts : null;
}

export function latestMatchTime(matches = []) {
  let latest = null;
  for (const m of matches) {
    const ts = matchTimestamp(m);
    if (ts == null) continue;
    if (latest == null || ts > latest) latest = ts;
  }
  return latest;
}

export function hasCompletionGraceElapsed(matches = [], nowMs = Date.now()) {
  const latest = latestMatchTime(matches);
  if (latest == null) return false;
  return nowMs - latest >= AUTO_COMPLETE_GRACE_DAYS * DAY_MS;
}

export function shouldAutoCompleteCompetition(comp, matches = [], nowMs = Date.now()) {
  if (!comp || (comp.status || 'ongoing') !== 'ongoing') return false;
  const counts = computeScheduleCounts(matches);
  if (counts.total < 1 || !counts.allCompleted) return false;
  return hasCompletionGraceElapsed(matches, nowMs);
}

export function isAutoSyncCoolingDown(lastSyncAt, nowMs = Date.now(), cooldownMs = AUTO_SYNC_COOLDOWN_MS) {
  const last = Number(lastSyncAt) || 0;
  if (last <= 0) return false;
  return nowMs - last < cooldownMs;
}

export function mergeScheduleMatches(previous = [], fetched = []) {
  const merged = new Map();
  for (const m of previous) {
    if (m?.gsMatchId != null) merged.set(String(m.gsMatchId), m);
  }
  for (const m of fetched) {
    if (m?.gsMatchId == null) continue;
    const key = String(m.gsMatchId);
    merged.set(key, { ...(merged.get(key) || {}), ...m });
  }
  return [...merged.values()].sort((a, b) => {
    const at = matchTimestamp(a);
    const bt = matchTimestamp(b);
    if (at != null && bt != null && at !== bt) return at - bt;
    if (at == null && bt != null) return 1;
    if (at != null && bt == null) return -1;
    return String(a.gsMatchId).localeCompare(String(b.gsMatchId));
  });
}

export function diffScheduleMatches(previous = [], merged = []) {
  const prevById = new Map(previous.filter(m => m?.gsMatchId != null).map(m => [String(m.gsMatchId), m]));
  const newMatches = [];
  const updatedMatches = [];
  for (const m of merged) {
    const before = prevById.get(String(m.gsMatchId));
    if (!before) {
      newMatches.push(m);
      continue;
    }
    const changed = ['status', 'homeScore', 'awayScore', 'dateIso', 'homeName', 'awayName', 'venue']
      .some(key => (before[key] ?? null) !== (m[key] ?? null));
    if (changed) updatedMatches.push(m);
  }
  return { newMatches, updatedMatches };
}

export function applyScheduleSnapshot(comp, fetchedMatches = [], nowMs = Date.now()) {
  const previous = Array.isArray(comp?.matches) ? comp.matches : [];
  const merged = mergeScheduleMatches(previous, fetchedMatches);
  const { newMatches, updatedMatches } = diffScheduleMatches(previous, merged);
  const counts = computeScheduleCounts(merged);

  if (comp) {
    comp.matches = merged;
    comp.totalMatches = counts.total;
    comp.completedMatches = counts.completed;
    comp.scheduledMatches = counts.scheduled;
    comp.liveMatches = counts.live;
    comp.lastCheckedAt = new Date(nowMs).toISOString();
    comp.lastSyncedAt = comp.lastCheckedAt;
    if (!comp.status) comp.status = 'ongoing';
  }

  const autoCompleted = Boolean(comp) && shouldAutoCompleteCompetition(comp, merged, nowMs);
  if (autoCompleted) {
    comp.status = 'completed';
    comp.completedAt = comp.lastCheckedAt;
  }

  return {
    previousMatches: previous,
    matches: merged,
    counts,
    newMatches,
    updatedMatches,
    autoCompleted,
  };
}

export async function selectMatchesToSync(
  matches = [],
  matchIndex = {},
  getLocalMatch = id => (typeof txGet === 'function' ? txGet('matches', id) : null),
) {
  const targets = [];
  for (const m of matches) {
    if (m.status !== 'completed') continue;
    const localId = matchIndex?.[m.gsMatchId];
    if (!localId) {
      targets.push(m);
      continue;
    }
    const localMatch = await getLocalMatch(localId);
    if (!localMatch || localMatch.status !== 'completed') {
      targets.push(m);
    }
  }
  return targets;
}

export async function runCompetitionSync(comp, {
  schedule = null,
  fetchSchedule = null,
  matchIndex = {},
  getLocalMatch = id => (typeof txGet === 'function' ? txGet('matches', id) : null),
  syncMatch = null,
  nowMs = Date.now(),
} = {}) {
  const sched = schedule || (fetchSchedule ? await fetchSchedule(comp) : { matches: [] });
  const snapshot = applyScheduleSnapshot(comp, sched.matches || [], nowMs);
  const targets = await selectMatchesToSync(snapshot.matches, matchIndex, getLocalMatch);

  // Re-sync completed matches whose published score/status changed remotely
  // (the schedule diff detects it), so local/cache/Supabase rows get updated.
  const targetIds = new Set(targets.map(m => String(m.gsMatchId)));
  for (const changed of snapshot.updatedMatches) {
    const id = String(changed.gsMatchId);
    if (changed.status !== 'completed' || targetIds.has(id)) continue;
    if (!matchIndex?.[changed.gsMatchId]) continue;
    targets.push(changed);
    targetIds.add(id);
  }

  const syncedMatches = [];
  const failedMatches = [];
  if (typeof syncMatch === 'function') {
    for (const m of targets) {
      try {
        const localId = await syncMatch(comp, m);
        syncedMatches.push({ gsMatchId: m.gsMatchId, localId });
      } catch (err) {
        failedMatches.push({ match: m, error: err });
      }
    }
  }

  return {
    comp,
    schedule: sched,
    snapshot,
    targets,
    syncedMatches,
    failedMatches,
    syncedCount: syncedMatches.length,
    newScheduleMatches: snapshot.newMatches,
    updatedScheduleMatches: snapshot.updatedMatches,
    autoCompleted: snapshot.autoCompleted,
    counts: snapshot.counts,
  };
}
