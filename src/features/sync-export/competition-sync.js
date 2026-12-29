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

// ============================================================
// FIBA LIVESTATS SHOT CHART — data.json fetch + parse
// ============================================================

export const FIBA_LIVESTATS_BASE = 'https://fibalivestats.dcd.shared.geniussports.com';

export function fibaLiveStatsDataUrl(gsMatchId) {
  return `${FIBA_LIVESTATS_BASE}/data/${String(gsMatchId)}/data.json`;
}

export function fibaLiveStatsShotUrl(gsMatchId) {
  return `${FIBA_LIVESTATS_BASE}/u/IBF/${String(gsMatchId)}/sc.html`;
}

function _resolveFetchUrl(url, fetchFn) {
  if (
    fetchFn === fetch
    && typeof window !== 'undefined'
    && typeof url === 'string'
    && url.startsWith(`${FIBA_LIVESTATS_BASE}/`)
  ) {
    const path = url.slice(FIBA_LIVESTATS_BASE.length);
    return `/api/fibalivestats?path=${encodeURIComponent(path)}`;
  }
  return url;
}

export async function _fetchJson(url, { retries = 2, retryDelayMs = 500, fetchFn = fetch } = {}) {
  const targetUrl = _resolveFetchUrl(url, fetchFn);
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetchFn(targetUrl, { mode: 'cors' });
      if (res == null || !res.ok) {
        const err = new Error(`HTTP ${res?.status ?? 'unknown'} fetching ${url}`);
        const retryableStatus = res?.status === 429 || Number(res?.status) >= 500;
        if (!retryableStatus) {
          console.warn(`[Shot Chart] skipping ${url}: ${err.message}`);
          return null;
        }
        throw err;
      }
      return await res.json();
    } catch (err) {
      lastErr = err;
      if (attempt >= retries) break;
      await new Promise(resolve => setTimeout(resolve, retryDelayMs));
    }
  }
  console.warn(`[Shot Chart] skipping ${url}: ${lastErr?.message || String(lastErr)}`);
  return null;
}

export function mapShotType(shot) {
  const type = String(shot?.shotType ?? shot?.actionType ?? shot?.t ?? shot?.type ?? '').toUpperCase();
  if (type.includes('3') || type.includes('3PT') || type.includes('THREE')) return '3PT';
  const pts = Number(shot?.ps ?? shot?.points ?? shot?.value ?? 0);
  return pts === 3 ? '3PT' : '2PT';
}
export function isTrackableShot(x, y) {
  if (x == null || y == null) return false;
  const nx = Number(x);
  const ny = Number(y);
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) return false;
  return !(nx === 0 && ny === 0);
}

export function normalizeShotCoord(x, y) {
  if (x == null || y == null) return null;
  if (typeof x === 'boolean' || typeof y === 'boolean') return null;
  const xs = String(x).trim();
  const ys = String(y).trim();
  if (xs === '' || ys === '') return null;
  const nx = Number(x);
  const ny = Number(y);
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) return null;
  if (nx > 50) return { normX: 100 - nx, normY: 100 - ny };
  return { normX: nx, normY: ny };
}
export function resolvePlayer(shot, players) {
  const id =
    shot?.plid ?? shot?.playerId ?? shot?.p ?? shot?.pno ??
    shot?.player ?? shot?.player_id ?? null;
  if (id != null && players && players.has(String(id))) {
    const pl = players.get(String(id));
    const first = pl.fn ?? pl.firstName ?? null;
    const last = pl.ln ?? pl.familyName ?? null;
    const combined = [first, last].filter(Boolean).join(' ').trim() || null;
    return {
      player_number: pl.nu ?? pl.shirtNumber ?? pl.number ?? pl.playerNumber ?? pl.jersey ?? null,
      player_name: combined ?? pl.scoreboardName ?? pl.name ?? pl.player_name ?? pl.playerName ?? pl.fullName ?? null,
    };
  }
  return { player_number: null, player_name: null };
}

function _buildPlayerMap(rawPl) {
  const map = new Map();
  if (!rawPl) return map;
  if (Array.isArray(rawPl)) {
    for (const pl of rawPl) {
      if (!pl) continue;
      if (pl.id != null) map.set(String(pl.id), pl);
      if (pl.pno != null) map.set(String(pl.pno), pl);
    }
  } else if (typeof rawPl === 'object') {
    for (const [key, pl] of Object.entries(rawPl)) {
      if (!pl) continue;
      map.set(String(key), pl);
      if (pl.id != null) map.set(String(pl.id), pl);
      if (pl.pno != null) map.set(String(pl.pno), pl);
    }
  }
  return map;
}

export function parseMatchShots(data, { gsMatchId, competitionId = '', homeName = 'Home', awayName = 'Away' } = {}) {
  if (!data) return [];
  const tms = data.tm;
  if (!tms) return [];
  const team1 = tms['1'] ?? tms[1] ?? {};
  const team2 = tms['2'] ?? tms[2] ?? {};
  const shots1 = Array.isArray(team1.shot) ? team1.shot : [];
  const shots2 = Array.isArray(team2.shot) ? team2.shot : [];
  const players1 = _buildPlayerMap(team1.pl);
  const players2 = _buildPlayerMap(team2.pl);
  const out = [];
  function push(shot, side) {
    if (!shot) return;
    const x = shot.x ?? shot.posX ?? shot.xPos;
    const y = shot.y ?? shot.posY ?? shot.yPos;
    if (!isTrackableShot(x, y)) return;
    const norm = normalizeShotCoord(x, y);
    if (!norm) return;
    const team = side === 1 ? team1 : team2;
    const players = side === 1 ? players1 : players2;
    const pl = resolvePlayer(shot, players);
    out.push({
      id: `${String(gsMatchId)}|${out.length}`,
      gs_match_id: String(gsMatchId),
      competition_id: String(competitionId),
      team_name: side === 1 ? (team.name ?? homeName) : (team.name ?? awayName),
      team_code: team.code ?? team.tcode ?? null,
      player_number: pl.player_number,
      player_name: pl.player_name,
      quarter: Number(shot.per ?? shot.period ?? shot.q ?? 1) || 1,
      made: Number(shot.r ?? shot.made ?? 0) === 1,
      shot_type: mapShotType(shot),
      norm_x: norm.normX,
      norm_y: norm.normY,
      synced_at: new Date().toISOString(),
    });
  }
  for (const s of shots1) push(s, 1);
  for (const s of shots2) push(s, 2);
  return out;
}

function _toNullableInt(val) {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') return null;
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function _computeBenchPointsFromPlayers(rawPl) {
  const players = Array.isArray(rawPl)
    ? rawPl
    : (rawPl && typeof rawPl === 'object' ? Object.values(rawPl) : []);
  if (!players.length) return null;
  const hasStarterFlag = players.some(p => p && p.starter !== undefined && p.starter !== null && p.starter !== '');
  if (!hasStarterFlag) return null;
  let total = 0;
  for (const p of players) {
    if (!p) continue;
    const isStarter = Number(p.starter) === 1 || p.starter === true;
    if (isStarter) continue;
    const pts = Number(p.sPoints ?? p.pts ?? 0);
    if (Number.isFinite(pts)) total += pts;
  }
  return Math.round(total);
}

export const TEAM_SCORING_KEYS = [
  'pts_paint',
  'pts_from_tov',
  'pts_fastbreak',
  'pts_second_chance',
  'pts_bench',
];

export function hasTeamScoringBreakdown(rows = []) {
  return Array.isArray(rows) && rows.some(r => r && TEAM_SCORING_KEYS.some(k => r[k] != null));
}

export function parseTeamScoringBreakdown(data, {
  matchId,
  homeName = 'Home',
  awayName = 'Away',
  swapped = false,
} = {}) {
  if (!data || !data.tm || !matchId) return [];
  const tms = data.tm;
  const team1 = tms['1'] ?? tms[1] ?? null;
  const team2 = tms['2'] ?? tms[2] ?? null;
  const sides = [
    { side: 'home', src: swapped ? team2 : team1, fallbackName: homeName },
    { side: 'away', src: swapped ? team1 : team2, fallbackName: awayName },
  ];

  const ts = new Date().toISOString();
  const out = [];
  for (const { side, src, fallbackName } of sides) {
    if (!src || typeof src !== 'object') continue;
    const ptsBench = _toNullableInt(src.tot_sBenchPoints) ?? _computeBenchPointsFromPlayers(src.pl);
    const entry = {
      id: `${String(matchId)}|${side}`,
      match_id: String(matchId),
      team_id: side,
      team_name: String(fallbackName || src.name || (side === 'home' ? 'Home' : 'Away')).trim(),
      pts_paint: _toNullableInt(src.tot_sPointsInThePaint),
      pts_from_tov: _toNullableInt(src.tot_sPointsFromTurnovers),
      pts_fastbreak: _toNullableInt(src.tot_sPointsFastBreak),
      pts_second_chance: _toNullableInt(src.tot_sPointsSecondChance),
      pts_bench: ptsBench,
      updated_at: ts,
    };
    if (TEAM_SCORING_KEYS.some(k => entry[k] != null)) {
      out.push(entry);
    }
  }
  return out;
}
