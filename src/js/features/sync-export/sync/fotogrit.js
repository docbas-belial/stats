// ============================================================
// FOTOGRIT SYNC PARSER & MATCH ADAPTER
// ============================================================

const FOTOGRIT_HOSTS = {
  manager: 'https://api-manager.fotogrit.id',
  statgrit: 'https://api-statgrit.fotogrit.id',
};

export function _normalizeFotogritEventUrl(rawInput) {
  const clean = String(rawInput || '').trim();
  if (!clean) return null;

  // Allow pasting bare competition code like "GC459"
  const bare = clean.match(/^GC(\d+)$/i);
  if (bare) {
    const groupId = bare[1];
    const code = `GC${groupId}`;
    return {
      code,
      groupId,
      pageUrl: `https://basketball5x5.fotogrit.id/event-details?c=${code}&u=1&etab=schedule`,
    };
  }

  try {
    const withScheme = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
    const u = new URL(withScheme);
    if (!/(^|\.)fotogrit\.id$/i.test(u.hostname)) return null;
    const cParam = String(u.searchParams.get('c') || '').trim();
    const m = cParam.match(/^GC(\d+)$/i) || clean.match(/[?&]c=(GC(\d+))/i);
    const groupId = m ? (m[2] || m[1]) : null;
    if (!groupId || !/^\d+$/.test(String(groupId))) return null;
    const code = `GC${groupId}`;
    return {
      code,
      groupId: String(groupId),
      pageUrl: `https://basketball5x5.fotogrit.id/event-details?c=${code}&u=1&etab=schedule`,
    };
  } catch {
    return null;
  }
}

export async function _fetchFotogritJson(host, apiPath, { retries = 1, retryDelayMs = 400, fetchFn = fetch } = {}) {
  if (!FOTOGRIT_HOSTS[host]) throw new Error(`Unknown Fotogrit host: ${host}`);
  const useProxy = fetchFn === fetch && typeof window !== 'undefined';
  const url = useProxy
    ? `/api/fotogrit?host=${encodeURIComponent(host)}&path=${encodeURIComponent(apiPath)}`
    : `${FOTOGRIT_HOSTS[host]}${apiPath}`;

  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetchFn(url, { mode: 'cors' });
      if (!res || !res.ok) {
        const status = res?.status ?? 'unknown';
        const err = new Error(
          status === 401 || status === 403
            ? `Fotogrit requires sign-in for this endpoint (HTTP ${status}).`
            : `HTTP ${status} fetching Fotogrit ${apiPath}`,
        );
        const retryable = status === 429 || Number(status) >= 500;
        if (!retryable) throw err;
        lastErr = err;
        if (attempt >= retries) throw err;
        await new Promise(r => setTimeout(r, retryDelayMs));
        continue;
      }
      return await res.json();
    } catch (err) {
      lastErr = err;
      if (attempt >= retries || /requires sign-in|HTTP 4\d\d/i.test(String(err?.message || ''))) {
        throw err;
      }
      await new Promise(r => setTimeout(r, retryDelayMs));
    }
  }
  throw lastErr;
}

function _pickFirstString(obj, keys = []) {
  for (const k of keys) {
    const val = obj?.[k];
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  return '';
}

function _extractRows(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.data?.matches)) return payload.data.matches;
  if (Array.isArray(payload?.data?.items)) return payload.data.items;
  if (Array.isArray(payload?.matches)) return payload.matches;
  if (Array.isArray(payload?.results)) return payload.results;
  return [];
}

function _normalizeFotogritDate(dateStr, timeStr) {
  const d = String(dateStr || '').trim();
  const t = String(timeStr || '').trim();
  if (!d) return new Date().toISOString();
  const combined = t ? `${d}T${t.length === 5 ? `${t}:00` : t}` : d;
  const parsed = Date.parse(combined);
  if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  const fallback = Date.parse(d);
  return Number.isFinite(fallback) ? new Date(fallback).toISOString() : new Date().toISOString();
}

function _normalizeFotogritStatus(rawStatus, rawPeriod, homeScore, awayScore) {
  const s = `${rawStatus || ''} ${rawPeriod || ''}`.toLowerCase();
  if (/final|finish|complete|ended|done/.test(s)) return 'completed';
  if (/live|ongoing|q[1-4]|half|ot/.test(s)) return 'live';
  if (homeScore != null && awayScore != null && (Number(homeScore) > 0 || Number(awayScore) > 0)) {
    return 'completed';
  }
  return 'scheduled';
}

function _parseScore(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

export function _extractFotogritAgeAndGender(text = '') {
  const s = String(text || '');
  const ageMatch = s.match(/\b(?:KU|U)\s*-?\s*(\d{1,2})\b/i);
  const ageGroup = ageMatch ? `U${ageMatch[1]}` : '';
  let gender = '';
  if (/\b(?:female|putri|women|girls?)\b/i.test(s)) gender = 'Putri';
  else if (/\b(?:male|putra|men|boys?)\b/i.test(s)) gender = 'Putra';
  else if (/\b(?:mix|mixed|fg)\b/i.test(s)) gender = 'MIX';
  return { ageGroup, gender };
}

export function _parseFotogritSchedule(pageData, matchesPayload, ref) {
  const root = pageData?.data || pageData || {};
  const eg = root.event_group || root.eventGroup || root;
  const compName = _pickFirstString(eg, ['event_group_name', 'name', 'title', 'group_name'])
    || _pickFirstString(root, ['event_group_name', 'name', 'title'])
    || `Fotogrit Event ${ref.code}`;

  const rawRows = _extractRows(matchesPayload);
  const teamMap = new Map();
  const categorySet = new Set();
  const ageGroupSet = new Set();
  const genderSet = new Set();
  const matches = [];

  for (const r of rawRows) {
    const eventId = r?.event_id ?? r?.id ?? null;
    if (eventId == null) continue;
    const gsMatchId = String(eventId);
    const homeTeamId = r?.team_a_id != null ? String(r.team_a_id) : '';
    const awayTeamId = r?.team_b_id != null ? String(r.team_b_id) : '';
    const homeName = _pickFirstString(r, ['team_a_name', 'home_team_name', 'home_name']) || 'Team A';
    const awayName = _pickFirstString(r, ['team_b_name', 'away_team_name', 'away_name']) || 'Team B';
    const homeScore = _parseScore(r?.team_a_score ?? r?.home_score);
    const awayScore = _parseScore(r?.team_b_score ?? r?.away_score);
    const status = _normalizeFotogritStatus(r?.game_status_label || r?.game_status, r?.period, homeScore, awayScore);
    const dateIso = _normalizeFotogritDate(r?.event_date_start || r?.date, r?.event_time_start || r?.time);
    const rawDate = [r?.event_date_start || dateIso.slice(0, 10), r?.event_time_start || ''].filter(Boolean).join(' ');
    const category = _pickFirstString(r, ['match_category_name', 'age_group_name', 'category_name']);
    const venue = [_pickFirstString(r, ['event_location', 'venue']), _pickFirstString(r, ['event_city'])].filter(Boolean).join(', ');
    const { ageGroup, gender } = _extractFotogritAgeAndGender(`${r?.age_group_name || ''} ${homeName} ${awayName} ${category}`);

    if (homeTeamId) teamMap.set(homeTeamId, { id: homeTeamId, name: homeName });
    if (awayTeamId) teamMap.set(awayTeamId, { id: awayTeamId, name: awayName });
    if (category) categorySet.add(category);
    if (ageGroup) ageGroupSet.add(ageGroup);
    if (gender) genderSet.add(gender);

    matches.push({
      gsMatchId,
      eventCode: _pickFirstString(r, ['event_code']),
      eventName: _pickFirstString(r, ['event_name']),
      matchBaseUrl: `https://basketball5x5.fotogrit.id/statistics?eid=${gsMatchId}`,
      dateIso,
      rawDate,
      homeTeamId,
      awayTeamId,
      homeName,
      awayName,
      homeScore,
      awayScore,
      status,
      venue,
      category,
      ageGroup,
      gender,
      source: 'fotogrit',
    });
  }

  return {
    source: 'fotogrit',
    compId: ref.code,
    groupId: ref.groupId,
    compUrl: ref.pageUrl,
    compName,
    teams: [...teamMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
    categories: [...categorySet].sort((a, b) => a.localeCompare(b)),
    ageGroups: [...ageGroupSet].sort((a, b) => parseInt(a.slice(1), 10) - parseInt(b.slice(1), 10)),
    genders: ['Putra', 'Putri', 'MIX'].filter(g => genderSet.has(g)),
    matches,
  };
}

function _parseMinutesValue(raw) {
  if (raw == null || raw === '' || raw === '-' || raw === 'DNP') return { minutes: null, minsText: null };
  const s = String(raw).trim();
  if (s.includes(':')) {
    const [mm, ss] = s.split(':').map(n => parseInt(n, 10) || 0);
    return { minutes: Number((mm + ss / 60).toFixed(2)), minsText: s };
  }
  const num = parseFloat(s);
  return Number.isFinite(num) ? { minutes: num, minsText: s } : { minutes: null, minsText: null };
}

function _num(obj, keys = []) {
  for (const k of keys) {
    const val = obj?.[k];
    if (val !== undefined && val !== null && val !== '') {
      const n = Number(val);
      if (Number.isFinite(n)) return n;
    }
  }
  return 0;
}

export function _parseFotogritRosterRow(r = {}) {
  const name = _pickFirstString(r, ['player_name', 'full_name', 'name', 'athlete_name']);
  if (!name) return null;
  const numRaw = r?.jersey_number ?? r?.number ?? r?.no_jersey ?? r?.player_number ?? null;
  const number = numRaw !== null && numRaw !== undefined && numRaw !== '' ? Number(numRaw) : null;
  const rawMin = r?.minutes ?? r?.min ?? r?.playing_time ?? r?.mins;
  let { minutes, minsText } = _parseMinutesValue(rawMin);
  if (minutes == null && r?.minutes_played != null && r?.minutes_played !== '') {
    const secs = Number(r.minutes_played);
    if (Number.isFinite(secs) && secs >= 0) {
      const mm = Math.floor(secs / 60);
      const ss = Math.round(secs % 60);
      minutes = Number((secs / 60).toFixed(2));
      minsText = `${mm}:${String(ss).padStart(2, '0')}`;
    }
  }

  const fgm = _num(r, ['field_goals_made', 'fgm']);
  const fga = Math.max(fgm, _num(r, ['field_goals_attempted', 'fga']));
  const pm3 = _num(r, ['three_points_made', 'fg3m', 'pm3', 'p3m', '3pm', 'three_point_made']);
  const pa3 = Math.max(pm3, _num(r, ['three_points_attempted', 'fg3a', 'pa3', 'p3a', '3pa', 'three_point_attempted']));
  const hasExplicit2 = r?.two_points_made != null || r?.fg2m != null || r?.pm2 != null || r?.p2m != null || r?.['2pm'] != null;
  const pm2 = hasExplicit2
    ? _num(r, ['two_points_made', 'fg2m', 'pm2', 'p2m', '2pm', 'two_point_made'])
    : Math.max(0, fgm - pm3);
  const pa2 = hasExplicit2
    ? Math.max(pm2, _num(r, ['two_points_attempted', 'fg2a', 'pa2', 'p2a', '2pa', 'two_point_attempted']))
    : Math.max(pm2, fga - pa3);
  const ftm = _num(r, ['free_throws_made', 'ftm', 'p1m', '1pm', 'free_throw_made']);
  const fta = Math.max(ftm, _num(r, ['free_throws_attempted', 'fta', 'p1a', '1pa', 'free_throw_attempted']));
  const orb = _num(r, ['offensive_rebounds', 'orb', 'oreb', 'off_reb']);
  const drb = _num(r, ['defensive_rebounds', 'drb', 'dreb', 'def_reb']);
  const trb = _num(r, ['total_rebounds', 'trb', 'reb']) || (orb + drb);
  const ast = _num(r, ['assists', 'ast', 'as']);
  const stl = _num(r, ['steals', 'stl', 'st']);
  const blk = _num(r, ['blocks', 'blk', 'bs']);
  const tov = _num(r, ['turnovers', 'tov', 'to']);
  const pf = _num(r, ['personal_fouls', 'fouls', 'pf']);
  const pts = _num(r, ['points', 'pts']) || (pm2 * 2 + pm3 * 3 + ftm);

  return {
    name,
    number: Number.isFinite(number) ? number : null,
    minutes,
    minsText,
    pts,
    pm2,
    pa2,
    pm3,
    pa3,
    ftm,
    fta,
    orb,
    drb,
    trb,
    ast,
    stl,
    blk,
    tov,
    pf,
    teamId: r?.team_id != null ? String(r.team_id) : '',
    teamName: _pickFirstString(r, ['team_name', 'club_name']),
  };
}

export function _splitFotogritBoxByTeam(payload, homeTeamId, awayTeamId, homeName, awayName) {
  const rows = _extractRows(payload);
  const homeNorm = String(homeName || '').trim().toLowerCase();
  const awayNorm = String(awayName || '').trim().toLowerCase();
  const homePlayers = [];
  const awayPlayers = [];

  for (const raw of rows) {
    const parsed = _parseFotogritRosterRow(raw);
    if (!parsed) continue;
    const tid = parsed.teamId;
    const tName = parsed.teamName.toLowerCase();
    if (homeTeamId && tid && tid === String(homeTeamId)) {
      homePlayers.push(parsed);
    } else if (awayTeamId && tid && tid === String(awayTeamId)) {
      awayPlayers.push(parsed);
    } else if (homeNorm && tName && tName === homeNorm) {
      homePlayers.push(parsed);
    } else if (awayNorm && tName && tName === awayNorm) {
      awayPlayers.push(parsed);
    } else {
      homePlayers.push(parsed);
    }
  }

  return { homePlayers, awayPlayers };
}

export async function loadFotogritScheduleData(rawInput, { fetchJsonFn = _fetchFotogritJson } = {}) {
  const ref = _normalizeFotogritEventUrl(rawInput);
  if (!ref) {
    throw new Error('Fotogrit event URL or code is invalid (e.g. https://basketball5x5.fotogrit.id/event-details?c=GC459)');
  }
  const futureEnd = `${new Date().getFullYear() + 2}-12-31`;
  const [pageData, matchesPayload] = await Promise.all([
    fetchJsonFn('manager', `/api/v1/manager/event-groups/${ref.code}/page-data`),
    fetchJsonFn('manager', `/pub/api/v1/event-groups/${ref.groupId}/matches?page=1&limit=200&date_from=2000-01-01&date_to=${futureEnd}`),
  ]);
  return _parseFotogritSchedule(pageData, matchesPayload, ref);
}

export async function _syncSingleFotogritMatch(comp, mMeta, { fetchJsonFn = _fetchFotogritJson } = {}) {
  const rosterPayload = await fetchJsonFn(
    'statgrit',
    `/api/event/v2/event_stats/?event_id=${encodeURIComponent(mMeta.gsMatchId)}&level=roster`,
  );

  const swapped = Boolean(
    comp.myTeamId
    && mMeta.awayTeamId === comp.myTeamId
    && mMeta.homeTeamId !== comp.myTeamId,
  );
  const split = _splitFotogritBoxByTeam(
    rosterPayload,
    mMeta.homeTeamId,
    mMeta.awayTeamId,
    mMeta.homeName,
    mMeta.awayName,
  );

  const homeTeamName = swapped ? mMeta.awayName : mMeta.homeName;
  const awayTeamName = swapped ? mMeta.homeName : mMeta.awayName;
  const homeBox = swapped ? split.awayPlayers : split.homePlayers;
  const awayBox = swapped ? split.homePlayers : split.awayPlayers;
  const sumPts = box => (Array.isArray(box) && box.length ? box.reduce((s, p) => s + (Number(p?.pts) || 0), 0) : null);
  const rawHomeScore = swapped ? mMeta.awayScore : mMeta.homeScore;
  const rawAwayScore = swapped ? mMeta.homeScore : mMeta.awayScore;
  const homeScore = rawHomeScore != null ? rawHomeScore : sumPts(homeBox);
  const awayScore = rawAwayScore != null ? rawAwayScore : sumPts(awayBox);

  const matchIndex = (await getSetting('fg_match_index', {})) || {};
  const existingLocalId = matchIndex[mMeta.gsMatchId] || null;
  let existingMatch = existingLocalId ? await txGet('matches', existingLocalId) : null;
  if (!existingMatch) {
    const marker = `Fotogrit Match #${String(mMeta.gsMatchId)}`;
    const allMatches = await txGetAll('matches');
    existingMatch = allMatches.find(m => String(m.notes || '').includes(marker)) || null;
    if (existingMatch) matchIndex[mMeta.gsMatchId] = existingMatch.id;
  }

  const matchId = existingMatch ? existingMatch.id : uuid();
  const timestamp = now();

  let seasonId = comp.seasonId || null;
  if (!seasonId) {
    const seasons = await txGetAll('seasons');
    const cur = seasons.find(s => s.is_current) || seasons[0];
    if (cur) seasonId = cur.id;
  }

  const allPlayers = await txGetAll('players');
  const playerByName = Object.fromEntries(allPlayers.map(p => [String(p.name).trim().toLowerCase(), p]));
  const homePidMap = {};
  for (const hp of homeBox) {
    if (!hp?.name?.trim()) continue;
    const key = hp.name.trim().toLowerCase();
    let pRec = playerByName[key];
    if (!pRec) {
      pRec = {
        id: uuid(),
        name: hp.name.trim(),
        number: hp.number,
        position: null,
        gender: comp.gender || null,
        level: comp.level || null,
        status: 'active',
        created_at: timestamp,
        updated_at: timestamp,
      };
      await txPut('players', pRec);
      playerByName[key] = pRec;
    } else {
      let changed = false;
      if (pRec.number == null && hp.number != null) { pRec.number = hp.number; changed = true; }
      if (!pRec.gender && comp.gender) { pRec.gender = comp.gender; changed = true; }
      if (!pRec.level && comp.level) { pRec.level = comp.level; changed = true; }
      if (changed) {
        pRec.updated_at = timestamp;
        await txPut('players', pRec);
      }
    }
    homePidMap[key] = pRec.id;
  }

  if (existingMatch) {
    const [oldPms, oldRos] = await Promise.all([
      txGetAll('player_match_stats', 'match_id', matchId),
      txGetAll('match_rosters', 'match_id', matchId),
    ]);
    for (const s of oldPms) await txDelete('player_match_stats', s.id);
    for (const r of oldRos) await txDelete('match_rosters', r.id);
  }

  for (const hp of homeBox) {
    const pid = homePidMap[String(hp.name || '').trim().toLowerCase()];
    if (!pid) continue;
    await txPut('match_rosters', { id: uuid(), match_id: matchId, player_id: pid, created_at: timestamp });
    await txPut('player_match_stats', {
      id: uuid(),
      match_id: matchId,
      player_id: pid,
      minutes: hp.minutes,
      pts: hp.pts,
      pm2: hp.pm2, pa2: hp.pa2,
      pm3: hp.pm3, pa3: hp.pa3,
      ftm: hp.ftm, fta: hp.fta,
      orb: hp.orb, drb: hp.drb,
      ast: hp.ast, stl: hp.stl, blk: hp.blk, tov: hp.tov, pf: hp.pf,
      created_at: timestamp,
    });
  }

  await txPut('matches', {
    id: matchId,
    date: mMeta.dateIso,
    home_team: homeTeamName,
    opponent: awayTeamName,
    competition: comp.name,
    competition_id: comp.id || comp.compId || null,
    season_id: seasonId,
    venue: mMeta.venue || null,
    category: 'tournament',
    gender: comp.gender || null,
    year: comp.year || null,
    quarter_duration: 10,
    status: mMeta.status === 'live' ? 'live' : 'completed',
    home_score: homeScore,
    away_score: awayScore,
    opp_stats: null,
    notes: `Synced from Fotogrit (Fotogrit Match #${mMeta.gsMatchId})`,
    created_at: existingMatch?.created_at || timestamp,
    updated_at: timestamp,
  });

  await setSetting(`gs_match_${matchId}`, {
    source: 'fotogrit',
    gsMatchId: mMeta.gsMatchId,
    compId: comp.compId,
    gender: comp.gender || '',
    level: comp.level || '',
    ageGroup: comp.ageGroup || '',
    year: comp.year || '',
    sourceUrl: mMeta.matchBaseUrl,
    homeTeamName,
    awayTeamName,
    homeBox,
    awayBox,
    shotChart: [],
    syncedAt: timestamp,
  });

  matchIndex[mMeta.gsMatchId] = matchId;
  await setSetting('fg_match_index', matchIndex);
  return matchId;
}
