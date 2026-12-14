// ============================================================
// GENIUS SPORTS SYNC (Competition -> Box Score, Shot Chart, PBP)
// ============================================================

import {
  AUTO_SYNC_COOLDOWN_MS,
  applyScheduleSnapshot,
  computeScheduleCounts,
  detectCompStatus,
  isAutoSyncCoolingDown,
  runCompetitionSync,
  selectMatchesToSync,
  fibaLiveStatsDataUrl,
  fibaLiveStatsShotUrl,
  parseMatchShots,
  _fetchJson,
  normalizeShotCoord,
  isTrackableShot,
  mapShotType,
  resolvePlayer,
} from '../../services/competition-sync.js';
import { saveMatchShots } from '../../core/db.js';

const AUTO_SYNC_SETTING_KEY = 'gs_last_auto_sync_at';

const _syncRuntime = {
  activeCompId: null,
  fetchedSchedule: null, // { compId, compUrl, compName, teams: [], matches: [] }
  selectedMatchIds: new Set(),
  teamFilter: '',
  statusFilter: 'completed',
  compFilter: 'all', // 'all' | 'ongoing' | 'completed'
  syncing: false,
  autoSyncing: false,
  autoSyncChecked: false,
  progressText: '',
  lastSyncSummary: null,
};

function _computeScheduleCounts(matches = []) {
  return computeScheduleCounts(matches);
}

function _detectCompStatus(matches = []) {
  return detectCompStatus(matches);
}

function _updateCompScheduleStats(comp, matches = []) {
  if (!comp) return comp;
  const counts = _computeScheduleCounts(matches);
  comp.totalMatches = counts.total;
  comp.completedMatches = counts.completed;
  comp.scheduledMatches = counts.scheduled;
  comp.liveMatches = counts.live;
  comp.lastCheckedAt = now();
  // Keep Ongoing even when every fetched match is completed. A freshly
  // published playoff/final schedule must still be picked up later.
  if (!comp.status) comp.status = 'ongoing';
  return comp;
}

function _isCompAllMatchesDone(comp, sched = null) {
  if (!comp || (comp.status || 'ongoing') !== 'ongoing') return false;
  if (sched && String(sched.compId) === String(comp.compId)) {
    return _computeScheduleCounts(sched.matches).allCompleted;
  }
  return (comp.totalMatches || 0) > 0
    && (comp.scheduledMatches || 0) === 0
    && (comp.liveMatches || 0) === 0
    && (comp.completedMatches || 0) >= comp.totalMatches;
}

async function _findMatchesToAutoSync(schedMatches = [], matchIndex = {}, getLocalMatchFn = id => txGet('matches', id)) {
  return selectMatchesToSync(schedMatches, matchIndex, getLocalMatchFn);
}

function _normalizeGeniusCompUrl(rawUrl) {
  if (!rawUrl) return null;
  const clean = rawUrl.trim();
  const m = clean.match(/^(https?:\/\/[^/]+\/[^/]+\/[^/]+\/competition\/\d+)/i);
  if (m) return { baseUrl: m[1], compId: m[1].match(/(\d+)$/)[1] };
  return null;
}

async function _fetchGeniusDoc(url, { retries = 2, retryDelayMs = 500, fetchFn = fetch } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetchFn(url, { mode: 'cors' });
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status} saat mengambil ${url}`);
        const retryableStatus = res.status === 429 || res.status >= 500;
        if (!retryableStatus) err._nonRetryable = true;
        throw err;
      }
      const html = await res.text();
      return new DOMParser().parseFromString(html, 'text/html');
    } catch (err) {
      lastErr = err;
      if (err?._nonRetryable || attempt >= retries) throw err;
      await new Promise(resolve => setTimeout(resolve, retryDelayMs));
    }
  }
  throw lastErr;
}

function _parseGeniusMinutes(str) {
  if (!str) return null;
  const s = str.trim();
  if (!s || s === '-' || s === 'DNP') return null;
  if (s.includes(':')) {
    const [mm, ss] = s.split(':').map(n => parseInt(n, 10) || 0);
    return Number((mm + ss / 60).toFixed(2));
  }
  const num = parseFloat(s);
  return isNaN(num) ? null : num;
}

function _parseGeniusDate(raw) {
  if (!raw) return now();
  const d = new Date(raw.trim());
  if (!isNaN(d.getTime())) return d.toISOString();
  return now();
}

function _extractTeamIdFromHref(href) {
  if (!href) return null;
  const m = href.match(/\/team\/(\d+)/);
  return m ? m[1] : null;
}

function _parseScheduleDoc(doc, baseUrl, compId) {
  // Competition name
  let compName = '';
  const h1 = doc.querySelector('h1, .comp-name, .competition-title, .page-title');
  if (h1) compName = h1.textContent.replace(/\s+/g, ' ').trim();
  if (!compName) {
    const titleEl = doc.querySelector('title');
    compName = titleEl ? titleEl.textContent.replace(/\s+/g, ' ').trim() : '';
  }
  if (!compName) compName = `Competition #${compId}`;

  const teamMap = new Map();
  const matches = [];

  const wraps = doc.querySelectorAll('.match-wrap');
  wraps.forEach(wrap => {
    const rawId = wrap.getAttribute('id') || '';
    let gsMatchId = rawId.replace(/^extfix_/, '').trim();

    const matchLinkEl = wrap.querySelector('a[href*="/match/"]');
    const matchHref = matchLinkEl ? matchLinkEl.getAttribute('href') : '';
    if (!gsMatchId && matchHref) {
      const mm = matchHref.match(/\/match\/(\d+)/);
      if (mm) gsMatchId = mm[1];
    }
    if (!gsMatchId) return;

    const cls = wrap.className || '';
    let status = 'scheduled';
    if (cls.includes('STATUS_COMPLETE')) status = 'completed';
    else if (cls.includes('STATUS_LIVE') || cls.includes('STATUS_IN_PROGRESS')) status = 'live';

    const timeEl = wrap.querySelector('.match-time span');
    const rawDate = timeEl ? timeEl.textContent.trim() : '';
    const dateIso = _parseGeniusDate(rawDate);

    const venueEl = wrap.querySelector('.venuename');
    const venue = venueEl ? venueEl.textContent.replace(/\s+/g, ' ').trim() : '';

    const homeWrap = wrap.querySelector('.home-team');
    const awayWrap = wrap.querySelector('.away-team');

    const homeName = homeWrap?.querySelector('.team-name-full')?.textContent?.replace(/\s+/g, ' ').trim()
      || homeWrap?.querySelector('.teamnames')?.textContent?.replace(/\s+/g, ' ').trim()
      || 'Home';
    const awayName = awayWrap?.querySelector('.team-name-full')?.textContent?.replace(/\s+/g, ' ').trim()
      || awayWrap?.querySelector('.teamnames')?.textContent?.replace(/\s+/g, ' ').trim()
      || 'Away';

    const homeHref = homeWrap?.querySelector('a[href*="/team/"]')?.getAttribute('href') || '';
    const awayHref = awayWrap?.querySelector('a[href*="/team/"]')?.getAttribute('href') || '';
    const homeTeamId = _extractTeamIdFromHref(homeHref);
    const awayTeamId = _extractTeamIdFromHref(awayHref);

    if (homeTeamId && homeName) teamMap.set(homeTeamId, homeName);
    if (awayTeamId && awayName) teamMap.set(awayTeamId, awayName);

    const homeScoreRaw = homeWrap?.querySelector('.homescore .fake-cell, .homescore')?.textContent?.trim() ?? '';
    const awayScoreRaw = awayWrap?.querySelector('.awayscore .fake-cell, .awayscore')?.textContent?.trim() ?? '';
    const homeScore = homeScoreRaw !== '' && !isNaN(parseInt(homeScoreRaw, 10)) ? parseInt(homeScoreRaw, 10) : null;
    const awayScore = awayScoreRaw !== '' && !isNaN(parseInt(awayScoreRaw, 10)) ? parseInt(awayScoreRaw, 10) : null;

    matches.push({
      gsMatchId,
      status,
      rawDate,
      dateIso,
      venue,
      homeTeamId,
      homeName,
      awayTeamId,
      awayName,
      homeScore,
      awayScore,
      matchBaseUrl: `${baseUrl}/match/${gsMatchId}`,
    });
  });

  const teams = [...teamMap.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return { compId, compUrl: baseUrl, compName, teams, matches };
}

function _parseBoxScoreDoc(doc) {
  const tables = [...doc.querySelectorAll('table.tableClass.footable, .boxscore table')];
  // Ambil maksimal 2 tabel utama (Home & Away)
  const teamTables = [];
  for (const tbl of tables.slice(0, 2)) {
    const ths = [...tbl.querySelectorAll('thead th')].map(th => th.textContent.trim().toLowerCase());
    const idxOf = (...names) => {
      for (const n of names) {
        const i = ths.indexOf(n.toLowerCase());
        if (i !== -1) return i;
      }
      return -1;
    };

    const iNo = idxOf('no', '#');
    const iName = idxOf('player', 'name');
    const iMin = idxOf('mins', 'min');
    const iPts = idxOf('pts');
    const iFga = idxOf('fga');
    const iFgm = idxOf('fgm');
    const i2pa = idxOf('2pa');
    const i2pm = idxOf('2pm');
    const i3pa = idxOf('3pa');
    const i3pm = idxOf('3pm');
    const iFta = idxOf('fta');
    const iFtm = idxOf('ftm');
    const iOrb = idxOf('off', 'orb');
    const iDrb = idxOf('def', 'drb');
    const iReb = idxOf('reb', 'trb');
    const iAst = idxOf('ast');
    const iTo = idxOf('to', 'tov');
    const iStl = idxOf('stl');
    const iBlk = idxOf('blk');
    const iPf = idxOf('pf');
    const iEff = idxOf('eff');

    const players = [];
    const rows = tbl.querySelectorAll('tbody tr');
    rows.forEach(tr => {
      const tds = [...tr.querySelectorAll('td')].map(td => td.textContent.replace(/\s+/g, ' ').trim());
      if (!tds.length) return;
      const name = iName !== -1 ? tds[iName] : '';
      if (!name || /^(totals?|team|coach)/i.test(name)) return;

      const numRaw = iNo !== -1 ? tds[iNo] : '';
      const number = numRaw !== '' && !isNaN(parseInt(numRaw, 10)) ? parseInt(numRaw, 10) : null;
      const intAt = idx => (idx !== -1 && tds[idx] !== undefined ? (parseInt(tds[idx], 10) || 0) : 0);
      const floatAt = idx => (idx !== -1 && tds[idx] !== undefined ? (parseFloat(tds[idx]) || 0) : 0);

      const pm2 = intAt(i2pm), pa2 = intAt(i2pa);
      const pm3 = intAt(i3pm), pa3 = intAt(i3pa);
      const ftm = intAt(iFtm), fta = intAt(iFta);
      const fgm = iFgm !== -1 ? intAt(iFgm) : (pm2 + pm3);
      const fga = iFga !== -1 ? intAt(iFga) : (pa2 + pa3);
      const orb = intAt(iOrb), drb = intAt(iDrb);
      const trb = iReb !== -1 ? intAt(iReb) : (orb + drb);

      players.push({
        number,
        name,
        minutes: _parseGeniusMinutes(iMin !== -1 ? tds[iMin] : ''),
        minsText: iMin !== -1 ? tds[iMin] : '00:00',
        pts: intAt(iPts),
        fgm, fga,
        pm2, pa2,
        pm3, pa3,
        ftm, fta,
        orb, drb, trb,
        ast: intAt(iAst),
        tov: intAt(iTo),
        stl: intAt(iStl),
        blk: intAt(iBlk),
        pf: intAt(iPf),
        eff: floatAt(iEff),
      });
    });

    teamTables.push(players);
  }

  return {
    homePlayers: teamTables[0] || [],
    awayPlayers: teamTables[1] || [],
  };
}

function _parsePlayByPlayDoc(doc, swapped) {
  const rows = [];
  const els = doc.querySelectorAll('.play-by-play .pbpa');
  els.forEach(el => {
    const cls = el.className || '';
    const perMatch = cls.match(/\bper_(\d+)\b/);
    const period = perMatch ? parseInt(perMatch[1], 10) : 1;

    let side = 'neutral';
    if (cls.includes('pbpt1')) side = swapped ? 'away' : 'home';
    else if (cls.includes('pbpt2')) side = swapped ? 'home' : 'away';

    const scoreEl = el.querySelector('.pbpsc');
    let score = scoreEl ? scoreEl.textContent.trim() : '';
    if (swapped && score.includes('-')) {
      const [s1, s2] = score.split('-');
      score = `${s2}-${s1}`;
    }

    const timeEl = el.querySelector('.pbp-time');
    let clock = '';
    if (timeEl) {
      clock = timeEl.textContent.replace(/P\d+/gi, '').replace(scoreEl?.textContent || '', '').replace(/\s+/g, ' ').trim();
      // Trim trailing :00 on MM:SS:00
      if (/^\d{2}:\d{2}:00$/.test(clock)) clock = clock.slice(0, 5);
    }

    const actionEl = el.querySelector('.pbp-action');
    const action = actionEl ? actionEl.textContent.replace(/\s+/g, ' ').trim() : '';
    if (!action) return;

    const isScoring = cls.includes('scaction');
    const typeMatch = cls.match(/\bpbpty([a-z0-9]+)\b/);
    const actionType = typeMatch ? typeMatch[1] : 'other';

    rows.push({ period, side, clock, score, action, isScoring, actionType });
  });
  return rows;
}

function _parseShotChartDoc(doc, homeTeamId, awayTeamId, swapped) {
  const shots = [];
  const markers = doc.querySelectorAll('.shot-chart .sc_img');
  markers.forEach(el => {
    const title = (el.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
    const cls = el.className || '';

    // Filter out non-shot events (e.g., personal fouls sometimes appear in Genius Sports shotchart)
    if (/\bfoul\b/i.test(title) && !/\b(2pt|3pt)\b/i.test(title)) return;

    const style = el.getAttribute('style') || '';
    const topMatch = style.match(/top:\s*([\d.]+)%/i);
    const leftMatch = style.match(/left:\s*([\d.]+)%/i);
    if (!topMatch || !leftMatch) return;

    const top = parseFloat(topMatch[1]);
    const left = parseFloat(leftMatch[1]);

    const perMatch = cls.match(/\bsc_per_(\d+)\b/);
    const period = perMatch ? parseInt(perMatch[1], 10) : 1;

    const tnMatch = cls.match(/\bsc_tn(\d+)\b/);
    const gsTeamId = tnMatch ? tnMatch[1] : null;

    let side = 'home';
    if (gsTeamId && awayTeamId && gsTeamId === awayTeamId) side = swapped ? 'home' : 'away';
    else if (gsTeamId && homeTeamId && gsTeamId === homeTeamId) side = swapped ? 'away' : 'home';
    else if (cls.includes('black_')) side = swapped ? 'home' : 'away';
    else if (cls.includes('white_')) side = swapped ? 'away' : 'home';

    const made = cls.includes('_made') || /\b1\s*$/.test(title);
    const is3pt = /\b3pt\b/i.test(title);

    // Parse "22, Ahmad Reizo Rauf ALTHAF, 2pt pullupjumpshot 1"
    let playerNo = '';
    let playerName = '';
    let shotDesc = title;
    const parts = title.split(',').map(s => s.trim());
    if (parts.length >= 3) {
      playerNo = parts[0];
      playerName = parts[1];
      shotDesc = parts.slice(2).join(', ').replace(/\s+[01]\s*$/, '').trim();
    }

    shots.push({
      top,
      left,
      period,
      side,
      made,
      is3pt,
      playerNo,
      playerName,
      shotDesc,
      gsTeamId,
    });
  });
  return shots;
}

function _sumPlayersToOppStats(players) {
  const sum = { pts: 0, pm2: 0, pa2: 0, pm3: 0, pa3: 0, ftm: 0, fta: 0, orb: 0, drb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0 };
  for (const p of players) {
    sum.pts += p.pts || 0;
    sum.pm2 += p.pm2 || 0; sum.pa2 += p.pa2 || 0;
    sum.pm3 += p.pm3 || 0; sum.pa3 += p.pa3 || 0;
    sum.ftm += p.ftm || 0; sum.fta += p.fta || 0;
    sum.orb += p.orb || 0; sum.drb += p.drb || 0;
    sum.ast += p.ast || 0; sum.stl += p.stl || 0;
    sum.blk += p.blk || 0; sum.tov += p.tov || 0;
    sum.pf += p.pf || 0;
  }
  return sum;
}

function _buildEventsFromBoxScore(matchId, teamSide, statsList, playerIdMap, createdAt) {
  const events = [];
  const pushN = (n, type, pid) => {
    for (let i = 0; i < n; i++) {
      events.push({
        id: uuid(),
        match_id: matchId,
        period: 1,
        player_id: pid,
        team: teamSide,
        type,
        voided: false,
        source: 'genius_sports',
        created_at: createdAt,
      });
    }
  };

  for (const s of statsList) {
    const nameKey = s?.name?.trim().toLowerCase() || '';
    if (playerIdMap && !nameKey) continue;
    const pid = playerIdMap ? (playerIdMap[nameKey] || null) : null;
    pushN(s.pm2 || 0, '2PM', pid);
    pushN(Math.max(0, (s.pa2 || 0) - (s.pm2 || 0)), '2PA', pid);
    pushN(s.pm3 || 0, '3PM', pid);
    pushN(Math.max(0, (s.pa3 || 0) - (s.pm3 || 0)), '3PA', pid);
    pushN(s.ftm || 0, 'FTM', pid);
    pushN(Math.max(0, (s.fta || 0) - (s.ftm || 0)), 'FTA', pid);
    pushN(s.orb || 0, 'ORB', pid);
    pushN(s.drb || 0, 'DRB', pid);
    pushN(s.ast || 0, 'AST', pid);
    pushN(s.stl || 0, 'STL', pid);
    pushN(s.blk || 0, 'BLK', pid);
    pushN(s.tov || 0, 'TOV', pid);
    pushN(s.pf || 0, 'PF', pid);
  }
  return events;
}

// Fetch & save shot chart data for a single match from FIBA LiveStats data.json.
// Reused by _syncSingleMatch (per-match sync) and by the manual Sync Now backfill.
// Never throws: a missing/empty payload or failed request is skipped gracefully.
async function syncMatchShotsOnly(comp, mMeta) {
  try {
    const dataUrl = fibaLiveStatsDataUrl(mMeta.gsMatchId);
    const data = await _fetchJson(dataUrl);
    if (data) {
      const shots = parseMatchShots(data, {
        gsMatchId: mMeta.gsMatchId,
        competitionId: comp.id || comp.compId || '',
        homeName: mMeta.homeName || 'Home',
        awayName: mMeta.awayName || 'Away',
      });
      if (shots && shots.length) {
        await saveMatchShots(mMeta.gsMatchId, comp.id || comp.compId || '', shots);
        _scheduleCloudFlush(true);
      }
    }
  } catch (err) {
    console.warn('[Shot Chart] shot extraction skipped for', mMeta.gsMatchId, err?.message || err);
  }
}

// Backfill shot chart data for already-Final matches in a competition that
// currently have 0 rows in match_shots (e.g. synced before this feature existed).
async function _backfillMissingMatchShots(comp, matches = []) {
  let count = 0;
  for (const m of matches) {
    if (m.status !== 'completed' || !m.gsMatchId) continue;
    const existing = await txGetAll('match_shots', 'gs_match_id', String(m.gsMatchId));
    if (existing.length > 0) continue;
    await syncMatchShotsOnly(comp, {
      gsMatchId: m.gsMatchId,
      matchBaseUrl: m.matchBaseUrl,
      homeTeamId: m.homeTeamId,
      awayTeamId: m.awayTeamId,
      homeName: m.homeName || 'Home',
      awayName: m.awayName || 'Away',
      status: m.status,
    });
    count++;
  }
  return count;
}

async function _syncSingleMatch(comp, mMeta, { fetchDocFn = _fetchGeniusDoc } = {}) {
  const [bsRes, pbpRes, scRes] = await Promise.allSettled([
    fetchDocFn(`${mMeta.matchBaseUrl}/boxscore?`),
    fetchDocFn(`${mMeta.matchBaseUrl}/playbyplay?`),
    fetchDocFn(`${mMeta.matchBaseUrl}/shotchart?`),
  ]);

  if (bsRes.status === 'rejected') {
    throw bsRes.reason;
  }
  const bsDoc = bsRes.value;
  if (pbpRes.status === 'rejected') {
    console.warn('[GS Sync] Play-by-Play unavailable, fallback []:', mMeta.gsMatchId, pbpRes.reason?.message || pbpRes.reason);
  }
  if (scRes.status === 'rejected') {
    console.warn('[GS Sync] Shot Chart unavailable, fallback []:', mMeta.gsMatchId, scRes.reason?.message || scRes.reason);
  }

  const rawBox = _parseBoxScoreDoc(bsDoc);
  // Tentukan apakah posisi Home/Away perlu ditukar (jika user memilih "Tim Saya")
  const swapped = Boolean(
    comp.myTeamId &&
    mMeta.awayTeamId === comp.myTeamId &&
    mMeta.homeTeamId !== comp.myTeamId
  );

  const [teamAliases, playerAliases] = await Promise.all([
    getSetting('team_aliases', {}),
    getSetting('player_aliases', {}),
  ]);
  const resolveTeamAlias = name => {
    const n = String(name || '').trim();
    return (teamAliases && teamAliases[n]) || n;
  };
  const resolvePlayerName = name => {
    const n = String(name || '').trim();
    return (playerAliases && playerAliases[n.toLowerCase()]) || n;
  };

  const homeTeamName = resolveTeamAlias(swapped ? mMeta.awayName : mMeta.homeName);
  const awayTeamName = resolveTeamAlias(swapped ? mMeta.homeName : mMeta.awayName);
  const homeScore = swapped ? mMeta.awayScore : mMeta.homeScore;
  const awayScore = swapped ? mMeta.homeScore : mMeta.awayScore;
  const homeBox = swapped ? rawBox.awayPlayers : rawBox.homePlayers;
  const awayBox = swapped ? rawBox.homePlayers : rawBox.awayPlayers;

  for (const bp of [...homeBox, ...awayBox]) {
    if (!bp?.name?.trim()) continue;
    bp.name = resolvePlayerName(bp.name);
  }

  const playByPlay = pbpRes.status === 'fulfilled' && pbpRes.value
    ? _parsePlayByPlayDoc(pbpRes.value, swapped)
    : [];
  const shotChart = scRes.status === 'fulfilled' && scRes.value
    ? _parseShotChartDoc(scRes.value, mMeta.homeTeamId, mMeta.awayTeamId, swapped)
    : [];
  for (const sc of shotChart) {
    if (sc.player) sc.player = resolvePlayerName(sc.player);
  }

  // Check if match was synced previously
  const matchIndex = (await getSetting('gs_match_index', {})) || {};
  const existingLocalId = matchIndex[mMeta.gsMatchId] || null;
  let existingMatch = existingLocalId ? await txGet('matches', existingLocalId) : null;
  if (!existingMatch) {
    // The sync index is intentionally excluded from cloud settings pulls, so
    // recover the source ID from the match note before creating another row.
    const sourceMarker = `Match #${String(mMeta.gsMatchId)})`;
    const localMatches = await txGetAll('matches');
    existingMatch = localMatches.find(match => String(match.notes || '').includes(sourceMarker)) || null;
    if (existingMatch) matchIndex[mMeta.gsMatchId] = existingMatch.id;
  }
  const matchId = existingMatch ? existingMatch.id : uuid();
  const timestamp = now();

  // Pastikan Season ada jika dipilih
  let seasonId = comp.seasonId || null;
  if (!seasonId) {
    const seasons = await txGetAll('seasons');
    const cur = seasons.find(s => s.is_current) || seasons[0];
    if (cur) seasonId = cur.id;
  }

  // Hanya roster tim sendiri yang masuk ke tabel players. Pemain Away tetap
  // disimpan di gs_match_* untuk Box Score/Shooting Chart, tetapi bukan roster
  // pengguna; memasukkannya ke players membuat pemain lawan tampil sebagai
  // "Not Yet Playing" tanpa tim/kompetisi.
  const allPlayers = await txGetAll('players');
  const playerByName = Object.fromEntries(allPlayers.map(p => [String(p.name).trim().toLowerCase(), p]));
  const upsertBoxPlayers = async (box) => {
    const pidMap = {};
    for (const bp of box) {
      if (!bp?.name?.trim()) continue;
      const key = bp.name.trim().toLowerCase();
      let pRec = playerByName[key];
      if (!pRec) {
        pRec = {
          id: uuid(),
          name: bp.name.trim(),
          number: bp.number,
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
        if (pRec.number == null && bp.number != null) { pRec.number = bp.number; changed = true; }
        if (!pRec.gender && comp.gender) { pRec.gender = comp.gender; changed = true; }
        if (!pRec.level && comp.level) { pRec.level = comp.level; changed = true; }
        if (changed) {
          pRec.updated_at = timestamp;
          await txPut('players', pRec);
        }
      }
      pidMap[key] = pRec.id;
    }
    return pidMap;
  };
  const homePidMap = await upsertBoxPlayers(homeBox);

  // Bersihkan data lama jika re-sync (hanya player_match_stats & match_rosters,
  // game_events sudah tidak disimpan lagi)
  if (existingMatch) {
    const [oldPms, oldRos] = await Promise.all([
      txGetAll('player_match_stats', 'match_id', matchId),
      txGetAll('match_rosters', 'match_id', matchId),
    ]);
    for (const s of oldPms) await txDelete('player_match_stats', s.id);
    for (const r of oldRos) await txDelete('match_rosters', r.id);
  }

  // Simpan match_rosters & player_match_stats untuk Home team
  for (const hp of homeBox) {
    if (!hp?.name?.trim()) continue;
    const pid = homePidMap[hp.name.trim().toLowerCase()];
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

  // NOTE: game_events insert removed to reduce storage/egress usage.
  // Box Score, Dashboard & Analytics now derive data from match_rosters + gs_match settings.
  // Old code: const homeEvents = _buildEventsFromBoxScore(matchId, 'home', homeBox, homePidMap, timestamp);
  // Old code: const oppStats = _sumPlayersToOppStats(awayBox);
  // Old code: const awayEvents = _buildEventsFromBoxScore(matchId, 'away', [oppStats], null, timestamp);
  // Old code: await txMultiPut('game_events', [...homeEvents, ...awayEvents]);

  // Simpan record Match
  const matchObj = {
    id: matchId,
    date: mMeta.dateIso,
    home_team: homeTeamName,
    opponent: awayTeamName,
    competition: comp.name,
    competition_id: comp.id || comp.gs_comp_id || comp.competition_id || comp.compId || null,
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
    notes: `Synced from Genius Sports (Match #${mMeta.gsMatchId})`,
    created_at: existingMatch?.created_at || timestamp,
    updated_at: timestamp,
  };
  await txPut('matches', matchObj);

  // Simpan detail lengkap Genius Sports (Box Score kedua tim, Shot Chart, Play-by-Play) di settings
  await setSetting(`gs_match_${matchId}`, {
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
    shotChart,
    playByPlay,
    syncedAt: timestamp,
  });

  // --- FIBA LiveStats shot chart (data.json) ---
  // Fetched for every completed match with a valid gsMatchId. A missing/empty
  // shot payload or a failed request (e.g. 403/404/network) is skipped
  // gracefully so the rest of the match/competition sync never fails.
  await syncMatchShotsOnly(comp, mMeta);

  // Update index anti-duplikat
  matchIndex[mMeta.gsMatchId] = matchId;
  await setSetting('gs_match_index', matchIndex);

  return matchId;
}

// ============================================================
// UI: SYNC COMPETITION PAGE
// ============================================================
function _escapeSyncHtml(str) {
  if (typeof escapeHtml === 'function') return escapeHtml(str);
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function _formatMatchFailure(m, err, compName = '') {
  const label = `${m?.homeName || 'Home'} vs ${m?.awayName || 'Away'}`;
  const rawMsg = err?.message || String(err || 'Unknown error');
  const shortMsg = rawMsg.length > 180 ? `${rawMsg.slice(0, 177)}...` : rawMsg;
  return {
    matchId: m?.gsMatchId || '',
    compName: compName || '',
    label,
    error: shortMsg,
  };
}

function _renderSyncFailureBanner(summary) {
  if (!summary || !summary.failed || !Array.isArray(summary.failedMatches) || summary.failedMatches.length === 0) {
    return '';
  }
  const sourceLabel = summary.source === 'ongoing' ? 'Sync Ongoing' : 'Sync Match';
  return `
  <div class="card" id="gs-sync-failure-banner" style="margin-bottom:16px;border-left:4px solid var(--accent-danger)">
    <div class="card-header" style="margin-bottom:8px;gap:10px;flex-wrap:wrap">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <span class="badge badge-red">⚠️ ${summary.failed} Match Failed</span>
        <span style="font-size:13px;font-weight:700">${sourceLabel}: ${summary.done} done, ${summary.failed} failed</span>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" onclick="dismissSyncSummary()">Tutup</button>
    </div>
    <ul style="margin:0;padding-left:18px;display:flex;flex-direction:column;gap:4px;font-size:12px">
      ${summary.failedMatches.map(item => `
        <li>
          <strong>${_escapeSyncHtml(item.label)}</strong>${item.compName ? ` <span class="text-muted">(${_escapeSyncHtml(item.compName)})</span>` : ''}:
          <span class="text-danger">${_escapeSyncHtml(item.error)}</span>
        </li>
      `).join('')}
    </ul>
  </div>`;
}

function dismissSyncSummary() {
  _syncRuntime.lastSyncSummary = null;
  renderSync();
}

function ensureSyncPageStyles() {
  if (document.getElementById('ys-sync-page-css')) return;
  if (!document.head || !document.createElement) return;
  const style = document.createElement('style');
  style.id = 'ys-sync-page-css';
  style.textContent = `
    .ys-sync-page { display: flex; flex-direction: column; gap: 16px; }
    .ys-sync-hero { padding: 22px 24px; border: 1px solid #1e293b; border-radius: 16px; background: linear-gradient(135deg, #0b1120, #0e1629 55%, #090e1c); }
    .ys-sync-load-grid { display: grid; grid-template-columns: minmax(260px, 1fr) minmax(170px, 220px) auto; align-items: end; gap: 12px; margin-top: 16px; padding-top: 16px; border-top: 1px solid rgba(30, 41, 59, 0.8); }
    .ys-sync-load-grid input, .ys-sync-load-grid select { height: 36px; }
    .ys-sync-page .card { background: #0b1120; border-color: #1e293b; border-radius: 16px; }
    @media (max-width: 720px) {
      .ys-sync-hero { padding: 16px; }
      .ys-sync-load-grid { grid-template-columns: minmax(0, 1fr); gap: 8px; }
      .ys-sync-load-grid > * { width: 100% !important; min-width: 0 !important; }
    }
  `;
  document.head.append(style);
}

async function renderSync() {
  ensureSyncPageStyles();
  const content = document.getElementById('content');
  const [savedComps, seasons, matchIndex] = await Promise.all([
    getSetting('gs_competitions', []),
    txGetAll('seasons'),
    getSetting('gs_match_index', {}),
  ]);
  const comps = Array.isArray(savedComps) ? savedComps : [];
  seasons.sort((a, b) => (b.start_year || 0) - (a.start_year || 0));

  const activeComp = comps.find(c => c.id === _syncRuntime.activeCompId) || comps[0] || null;
  if (activeComp && !_syncRuntime.activeCompId) _syncRuntime.activeCompId = activeComp.id;

  const sched = _syncRuntime.fetchedSchedule;

  content.innerHTML = `
  <div class="ys-sync-page">
  ${_renderSyncFailureBanner(_syncRuntime.lastSyncSummary)}
  <section class="ys-sync-hero">
    <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div>
        <div class="flex flex-wrap items-center gap-2">
          <span class="rounded-md bg-blue-600/20 border border-blue-500/40 text-blue-400 text-[10px] font-extrabold tracking-wider uppercase" style="padding:2px 8px">YOUR STATS</span>
          <span class="text-xs font-extrabold tracking-wider uppercase text-slate-300">SYNC COMPETITIONS</span>
        </div>
        <h1 class="text-2xl sm:text-3xl font-extrabold text-white tracking-tight" style="margin:6px 0 0">Genius Sports Sync</h1>
        <div class="text-xs text-slate-400" style="margin-top:4px">Load schedules, select matches and sync stats into Your Stats</div>
      </div>
      <span class="badge badge-blue">Box Score · Shot Chart · Play-by-Play</span>
    </div>
    <div class="ys-sync-load-grid">
      <label class="flex flex-col gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Genius Sports Competition URL</span>
        <input class="form-input w-full" id="gs-comp-url" placeholder="https://hosted.dcd.shared.geniussports.com/IBF/en/competition/49607/teams?"
          value="${activeComp ? activeComp.url : ''}">
      </label>
      <label class="flex flex-col gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Assign to Season</span>
        <select class="form-select w-full" id="gs-comp-season">
          <option value="">Auto (Current)</option>
          ${seasons.map(s => `<option value="${s.id}" ${activeComp?.seasonId === s.id ? 'selected' : ''}>${s.name}</option>`).join('')}
        </select>
      </label>
      <button class="btn btn-primary" onclick="loadGeniusCompetition()" ${_syncRuntime.syncing ? 'disabled' : ''}>
        🔍 Load Competition Schedule
      </button>
    </div>
    <div class="text-xs text-slate-400" style="margin-top:10px">
      Paste a competition link from <code>hosted.dcd.shared.geniussports.com</code>. Only the selected competition will be fetched.
    </div>
  </section>

  ${comps.length ? (() => {
      const ongoingComps = comps.filter(c => (c.status || 'ongoing') === 'ongoing');
      const completedComps = comps.filter(c => c.status === 'completed');
      const filteredComps = _syncRuntime.compFilter === 'ongoing'
        ? ongoingComps
        : _syncRuntime.compFilter === 'completed'
          ? completedComps
          : comps;
      const isBusy = _syncRuntime.syncing || _syncRuntime.autoSyncing;
      return `
  <div class="card" style="margin-bottom:16px">
    <div class="card-header" style="flex-wrap:wrap;gap:10px">
      <span class="card-title">Saved Competitions (${comps.length})</span>
      <button class="btn btn-primary btn-sm" onclick="syncOngoingCompetitions()" ${isBusy || ongoingComps.length === 0 ? 'disabled' : ''}>
        ${_syncRuntime.syncing && _syncRuntime.progressText ? `⏳ ${_syncRuntime.progressText}` : `🔄 Sync Ongoing Competitions (${ongoingComps.length})`}
      </button>
    </div>
    <div class="tab-bar" style="margin-bottom:12px">
      <button type="button" class="tab ${_syncRuntime.compFilter === 'all' ? 'active' : ''}" onclick="setCompFilter('all')">All (${comps.length})</button>
      <button type="button" class="tab ${_syncRuntime.compFilter === 'ongoing' ? 'active' : ''}" onclick="setCompFilter('ongoing')">Ongoing (${ongoingComps.length})</button>
      <button type="button" class="tab ${_syncRuntime.compFilter === 'completed' ? 'active' : ''}" onclick="setCompFilter('completed')">Completed (${completedComps.length})</button>
    </div>
    ${filteredComps.length === 0 ? `<div class="text-muted" style="font-size:13px;padding:8px 0">No competitions matching this filter.</div>` : `
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      ${filteredComps.map(c => {
        const compStatus = c.status || 'ongoing';
        const isCompleted = compStatus === 'completed';
        const hasCounts = (c.totalMatches || 0) > 0;
        const badgeText = isCompleted
          ? 'Completed'
          : (hasCounts ? `Ongoing · ${c.completedMatches ?? 0}/${c.totalMatches}` : 'Ongoing');
        const allDone = _isCompAllMatchesDone(c, sched);
        return `
        <div style="display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:var(--radius-sm);flex-wrap:wrap;
                    border:1px solid ${activeComp?.id === c.id ? 'var(--accent-primary)' : 'var(--border)'};
                    background:${activeComp?.id === c.id ? 'rgba(59,130,246,0.12)' : 'var(--bg-elevated)'}">
          <span style="cursor:pointer;font-size:13px;font-weight:600" onclick="selectSavedCompetition('${c.id}')">${c.name}</span>
          <span class="badge ${isCompleted ? 'badge-green' : 'badge-blue'}" style="font-size:11px">${badgeText}</span>
          ${allDone ? `<button type="button" class="btn btn-success btn-sm" style="padding:2px 8px;font-size:11px" onclick="markCompCompleted('${c.id}')" title="All matches finished">All finishes — Mark Completed?</button>` : ''}
          <button class="btn btn-secondary btn-sm" style="padding:2px 6px;font-size:11px" onclick="deleteSavedCompetition('${c.id}')" title="Remove from list">✕</button>
        </div>`;
      }).join('')}
    </div>`}
  </div>`;
    })() : ''}

  ${sched ? _renderFetchedScheduleCard(sched, activeComp, matchIndex || {}) : `
  <div class="card">
    <div class="empty-state" style="padding:40px 20px">
      <div class="empty-state-icon">🏀</div>
      <div class="empty-state-title">Select or Load a Competition</div>
      <div style="font-size:13px;color:var(--text-muted);margin-top:4px">
        Click <strong>Load Competition Schedule</strong> above to view matches and select data to sync.
      </div>
    </div>
  </div>`}
  </div>`;
}

function _renderFetchedScheduleCard(sched, activeComp, matchIndex) {
  const myTeamId = activeComp?.myTeamId || '';
  let list = sched.matches || [];

  if (_syncRuntime.statusFilter !== 'all') {
    list = list.filter(m => m.status === _syncRuntime.statusFilter);
  }
  if (_syncRuntime.teamFilter) {
    list = list.filter(m => m.homeTeamId === _syncRuntime.teamFilter || m.awayTeamId === _syncRuntime.teamFilter);
  }

  const defaultYear = activeComp?.year || (sched.matches?.[0]?.dateIso ? new Date(sched.matches[0].dateIso).getFullYear() : new Date().getFullYear());
  const yearsList = [2027, 2026, 2025, 2024, 2023, 2022];
  return `
  <div class="card">
    <div class="card-header" style="flex-wrap:wrap;gap:10px">
      <div style="flex:1;min-width:260px">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px">
          <label for="gs-comp-name-edit" style="font-size:12px;color:var(--text-muted);font-weight:600">Competition Name:</label>
          <input class="form-input" id="gs-comp-name-edit" value="${(activeComp?.name || sched.compName).replace(/"/g, '&quot;')}"
            placeholder="e.g. DBL Yogyakarta 2026"
            style="max-width:240px;padding:5px 10px;font-size:13px;font-weight:700">
          <select class="form-select" id="gs-comp-year" onchange="setCompMeta('year', this.value)" style="width:auto;min-width:95px;padding:5px 10px;font-size:12px">
            <option value="">Year</option>
            ${yearsList.map(y => `<option value="${y}" ${String(defaultYear) === String(y) ? 'selected' : ''}>${y}</option>`).join('')}
          </select>
          <select class="form-select" id="gs-comp-level" onchange="setCompMeta('level', this.value)" style="width:auto;min-width:160px;padding:5px 10px;font-size:12px">
            <option value="" ${!activeComp?.level ? 'selected' : ''}>All Levels</option>
            ${BSM_LEVELS.map(lv => `<option value="${lv}" ${activeComp?.level === lv ? 'selected' : ''}>${lv}</option>`).join('')}
          </select>
          ${activeComp?.level === 'Club' ? `
            <select class="form-select" id="gs-comp-age" onchange="setCompMeta('ageGroup', this.value)" style="width:auto;min-width:105px;padding:5px 10px;font-size:12px">
              <option value="" ${!activeComp?.ageGroup ? 'selected' : ''}>U8–U18</option>
              ${BSM_CLUB_AGES.map(a => `<option value="${a}" ${activeComp?.ageGroup === a ? 'selected' : ''}>${a}</option>`).join('')}
            </select>
          ` : ''}
          <select class="form-select" id="gs-comp-gender" onchange="setCompGender(this.value)" style="width:auto;min-width:125px;padding:5px 10px;font-size:12px">
            <option value="" ${!activeComp?.gender ? 'selected' : ''}>All Genders</option>
            <option value="Putra" ${activeComp?.gender === 'Putra' ? 'selected' : ''}>Men</option>
            <option value="Putri" ${activeComp?.gender === 'Putri' ? 'selected' : ''}>Women</option>
            ${isMixGenderAllowed(activeComp?.level) ? `<option value="MIX" ${activeComp?.gender === 'MIX' ? 'selected' : ''}>MIX</option>` : ''}
          </select>
          <select class="form-select" id="gs-comp-status" onchange="setCompMeta('status', this.value)" style="width:auto;min-width:120px;padding:5px 10px;font-size:12px" title="Competition Status">
            <option value="ongoing" ${(activeComp?.status || 'ongoing') === 'ongoing' ? 'selected' : ''}>Ongoing</option>
            <option value="completed" ${activeComp?.status === 'completed' ? 'selected' : ''}>Completed</option>
          </select>
          <button class="btn btn-secondary btn-sm" onclick="saveGeniusCompName()">💾 Save</button>
        </div>
        <div style="font-size:12px;color:var(--text-muted);display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <span>${sched.matches.length} matches found · ${sched.teams.length} teams</span>
          ${_isCompAllMatchesDone(activeComp, sched) ? `
            <button type="button" class="btn btn-success btn-sm" style="padding:2px 10px;font-size:11px" onclick="markCompCompleted('${activeComp.id}')">
              ✓ All finishes — Mark Completed?
            </button>` : ''}
        </div>
      </div>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <label style="font-size:12px;color:var(--text-muted);font-weight:600">Focus Team (Optional):</label>
        <select class="form-select" style="width:auto;min-width:190px;font-size:12px" onchange="setCompMyTeam(this.value)">
          <option value="">As Scheduled (Multi-Team)</option>
          ${sched.teams.map(t => `<option value="${t.id}" ${myTeamId === t.id ? 'selected' : ''}>${t.name}</option>`).join('')}
        </select>
      </div>
    </div>

    <div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap;align-items:center;justify-content:space-between">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <select class="form-select" style="width:140px;font-size:12px" onchange="_syncRuntime.statusFilter=this.value;renderSync()">
          <option value="completed" ${_syncRuntime.statusFilter === 'completed' ? 'selected' : ''}>Completed</option>
          <option value="all" ${_syncRuntime.statusFilter === 'all' ? 'selected' : ''}>All Statuses</option>
          <option value="scheduled" ${_syncRuntime.statusFilter === 'scheduled' ? 'selected' : ''}>Scheduled</option>
        </select>
        <select class="form-select" style="width:180px;font-size:12px" onchange="_syncRuntime.teamFilter=this.value;renderSync()">
          <option value="">All Teams</option>
          ${sched.teams.map(t => `<option value="${t.id}" ${_syncRuntime.teamFilter === t.id ? 'selected' : ''}>${t.name}</option>`).join('')}
        </select>
        <button class="btn btn-secondary btn-sm" onclick="toggleSelectAllSyncMatches(true)">Select All (${list.length})</button>
        <button class="btn btn-secondary btn-sm" onclick="toggleSelectAllSyncMatches(false)">Deselect All</button>
      </div>
      <button class="btn btn-primary" onclick="executeGeniusSync()" ${_syncRuntime.syncing || _syncRuntime.selectedMatchIds.size === 0 ? 'disabled' : ''}>
        ${_syncRuntime.syncing ? `⏳ ${_syncRuntime.progressText}` : `⬇️ Sync Selected (${_syncRuntime.selectedMatchIds.size})`}
      </button>
    </div>

    ${list.length === 0 ? `<div class="text-muted" style="text-align:center;padding:24px;font-size:13px">No matches match the selected filter.</div>` : `
    <div class="tbl-wrap">
      <table>
        <thead>
          <tr>
            <th style="width:36px"></th>
            <th>Date</th>
            <th>Home</th>
            <th>Score</th>
            <th>Away</th>
            <th>Status</th>
            <th>Sync</th>
          </tr>
        </thead>
        <tbody>
          ${list.map(m => {
    const checked = _syncRuntime.selectedMatchIds.has(m.gsMatchId);
    const alreadyId = matchIndex[m.gsMatchId];
    return `<tr>
              <td><input type="checkbox" ${checked ? 'checked' : ''} onchange="toggleSyncMatch('${m.gsMatchId}', this.checked)"></td>
              <td style="font-size:12px;color:var(--text-muted);white-space:nowrap">${m.rawDate || m.dateIso.split('T')[0]}</td>
              <td style="font-weight:600">${m.homeName}</td>
              <td class="td-num" style="font-weight:700">${m.homeScore ?? '—'} – ${m.awayScore ?? '—'}</td>
              <td style="font-weight:600">${m.awayName}</td>
              <td><span class="badge ${m.status === 'completed' ? 'badge-green' : m.status === 'live' ? 'badge-red' : 'badge-gray'}">${m.status}</span></td>
              <td>${alreadyId
        ? `<button class="btn btn-secondary btn-sm" onclick="openBoxScore('${alreadyId}')">✓ Saved</button>`
        : `<span class="text-muted" style="font-size:12px">Not yet</span>`}</td>
            </tr>`;
  }).join('')}
        </tbody>
      </table>
    </div>`}
  </div>`;
}

async function loadGeniusCompetition() {
  const rawUrl = document.getElementById('gs-comp-url')?.value || '';
  const seasonId = document.getElementById('gs-comp-season')?.value || '';
  const parsed = _normalizeGeniusCompUrl(rawUrl);
  if (!parsed) {
    toast('Genius Sports competition URL is invalid', 'error');
    return;
  }

  try {
    toast('Fetching competition schedule…', 'info');
    const doc = await _fetchGeniusDoc(`${parsed.baseUrl}/schedule?`);
    const sched = _parseScheduleDoc(doc, parsed.baseUrl, parsed.compId);
    _syncRuntime.fetchedSchedule = sched;
    _syncRuntime.selectedMatchIds.clear();
    _syncRuntime.teamFilter = '';

    // Save to the saved competitions list
    const comps = (await getSetting('gs_competitions', [])) || [];
    let comp = comps.find(c => c.compId === parsed.compId);
    if (!comp) {
      comp = {
        id: uuid(),
        compId: parsed.compId,
        name: sched.compName,
        url: parsed.baseUrl,
        seasonId,
        myTeamId: '',
        // Always start Ongoing: the 7-day grace rule owns auto-completion.
        status: 'ongoing',
        createdAt: now(),
      };
      _updateCompScheduleStats(comp, sched.matches);
      comp.matches = sched.matches;
      comps.push(comp);
    } else {
      if (!comp.name) comp.name = sched.compName;
      sched.compName = comp.name;
      comp.url = parsed.baseUrl;
      if (seasonId) comp.seasonId = seasonId;
      _updateCompScheduleStats(comp, sched.matches);
      applyScheduleSnapshot(comp, sched.matches);
    }
    await setSetting('gs_competitions', comps);

    _syncRuntime.activeCompId = comp.id;

    toast(`Successfully loaded ${sched.matches.length} matches from ${comp.name}`, 'success');
    await renderSync();
  } catch (err) {
    console.error('[GS Sync]', err);
    toast('Failed to load competition: ' + err.message, 'error');
  }
}

async function setCompGender(gender) {
  await setCompMeta('gender', gender);
}

async function setCompMeta(field, value) {
  const comps = (await getSetting('gs_competitions', [])) || [];
  const comp = comps.find(c => c.id === _syncRuntime.activeCompId);
  if (comp) {
    comp[field] = value;
    if (field === 'level') {
      if (value !== 'Club') comp.ageGroup = '';
      comp.gender = normalizeGenderForLevel(value, comp.gender);
    }
    await setSetting('gs_competitions', comps);

    if (field === 'level' || field === 'status') await renderSync();
  }
}

async function setCompFilter(filter) {
  _syncRuntime.compFilter = ['all', 'ongoing', 'completed'].includes(filter) ? filter : 'all';
  await renderSync();
}

async function markCompCompleted(compId) {
  const comps = (await getSetting('gs_competitions', [])) || [];
  const comp = comps.find(c => c.id === compId);
  if (!comp) return;
  comp.status = 'completed';
  await setSetting('gs_competitions', comps);
  toast(`Competition "${comp.name}" marked Completed`, 'success');
  await renderSync();
}

async function saveGeniusCompName(silent = false) {
  const newName = document.getElementById('gs-comp-name-edit')?.value?.trim();
  const genderVal = document.getElementById('gs-comp-gender')?.value || '';
  const levelVal = document.getElementById('gs-comp-level')?.value || '';
  const ageVal = levelVal === 'Club' ? (document.getElementById('gs-comp-age')?.value || '') : '';
  const yearVal = document.getElementById('gs-comp-year')?.value || '';
  const statusVal = document.getElementById('gs-comp-status')?.value || '';
  if (!newName) {
    if (!silent) toast('Competition name cannot be empty', 'error');
    return null;
  }
  const comps = (await getSetting('gs_competitions', [])) || [];
  const comp = comps.find(c => c.id === _syncRuntime.activeCompId);
  if (comp) {
    comp.name = newName;
    comp.gender = genderVal;
    comp.level = levelVal;
    comp.ageGroup = ageVal;
    comp.year = yearVal;
    if (statusVal === 'ongoing' || statusVal === 'completed') comp.status = statusVal;
    await setSetting('gs_competitions', comps);
  }
  if (_syncRuntime.fetchedSchedule) {
    _syncRuntime.fetchedSchedule.compName = newName;
  }
  // Also update matches and players synced from this competition
  if (comp?.compId) {
    const matchIndex = (await getSetting('gs_match_index', {})) || {};
    const localIds = Object.values(matchIndex);
    const allPlayers = (genderVal || levelVal) ? await txGetAll('players') : [];
    const playerByName = Object.fromEntries(allPlayers.map(p => [String(p.name || '').trim().toLowerCase(), p]));
    let updatedCount = 0;
    for (const mid of localIds) {
      const gs = await getSetting(`gs_match_${mid}`, null);
      if (gs && String(gs.compId) === String(comp.compId)) {
        if (gs.gender !== genderVal || gs.level !== levelVal || (gs.ageGroup || '') !== ageVal || gs.year !== yearVal) {
          gs.gender = genderVal;
          gs.level = levelVal;
          gs.ageGroup = ageVal;
          gs.year = yearVal;
          await setSetting(`gs_match_${mid}`, gs);
        }
        if (genderVal || levelVal) {
          for (const bp of [...(gs.homeBox || []), ...(gs.awayBox || [])]) {
            const pRec = playerByName[String(bp.name || '').trim().toLowerCase()];
            if (pRec) {
              let pChanged = false;
              if (genderVal && !pRec.gender) { pRec.gender = genderVal; pChanged = true; }
              if (levelVal && !pRec.level) { pRec.level = levelVal; pChanged = true; }
              if (pChanged) {
                pRec.updated_at = now();
                await txPut('players', pRec);
              }
            }
          }
        }
        const m = await txGet('matches', mid);
        if (m && m.competition !== newName) {
          m.competition = newName;
          m.updated_at = now();
          await txPut('matches', m);
          updatedCount++;
        }
      }
    }
    if (!silent) {
      toast(updatedCount > 0 ? `Competition saved & ${updatedCount} matches updated` : 'Competition settings saved', 'success');
      await renderSync();
    }
  } else if (!silent) {
    toast('Competition settings saved', 'success');
    await renderSync();
  }
  return newName;
}

async function selectSavedCompetition(compId) {
  const comps = (await getSetting('gs_competitions', [])) || [];
  const comp = comps.find(c => c.id === compId);
  if (!comp) return;
  _syncRuntime.activeCompId = comp.id;
  document.getElementById('gs-comp-url').value = comp.url;
  await loadGeniusCompetition();
}

async function deleteSavedCompetition(compId) {
  const comps = ((await getSetting('gs_competitions', [])) || []).filter(c => c.id !== compId);
  await setSetting('gs_competitions', comps);
  if (_syncRuntime.activeCompId === compId) {
    _syncRuntime.activeCompId = comps[0]?.id || null;
    _syncRuntime.fetchedSchedule = null;
  }
  await renderSync();
}

async function setCompMyTeam(teamId) {
  const comps = (await getSetting('gs_competitions', [])) || [];
  const comp = comps.find(c => c.id === _syncRuntime.activeCompId);
  if (comp) {
    comp.myTeamId = teamId;
    await setSetting('gs_competitions', comps);
  }
  await renderSync();
}

function toggleSyncMatch(gsMatchId, checked) {
  if (checked) _syncRuntime.selectedMatchIds.add(gsMatchId);
  else _syncRuntime.selectedMatchIds.delete(gsMatchId);
  renderSync();
}

function toggleSelectAllSyncMatches(selectAll) {
  const sched = _syncRuntime.fetchedSchedule;
  if (!sched) return;
  let list = sched.matches || [];
  if (_syncRuntime.statusFilter !== 'all') list = list.filter(m => m.status === _syncRuntime.statusFilter);
  if (_syncRuntime.teamFilter) list = list.filter(m => m.homeTeamId === _syncRuntime.teamFilter || m.awayTeamId === _syncRuntime.teamFilter);

  if (selectAll) list.forEach(m => _syncRuntime.selectedMatchIds.add(m.gsMatchId));
  else list.forEach(m => _syncRuntime.selectedMatchIds.delete(m.gsMatchId));
  renderSync();
}

async function executeGeniusSync() {
  const sched = _syncRuntime.fetchedSchedule;
  if (!sched || _syncRuntime.selectedMatchIds.size === 0 || _syncRuntime.syncing) return;

  // Save the competition name being edited before sync starts
  const editedName = await saveGeniusCompName(true);

  const genderVal = document.getElementById('gs-comp-gender')?.value || '';
  const levelVal = document.getElementById('gs-comp-level')?.value || '';
  const ageVal = levelVal === 'Club' ? (document.getElementById('gs-comp-age')?.value || '') : '';
  const yearVal = document.getElementById('gs-comp-year')?.value || '';
  const comps = (await getSetting('gs_competitions', [])) || [];
  const comp = comps.find(c => c.id === _syncRuntime.activeCompId) || {
    compId: sched.compId,
    name: editedName || sched.compName,
    gender: genderVal,
    level: levelVal,
    ageGroup: ageVal,
    year: yearVal,
    seasonId: '',
    myTeamId: '',
  };
  if (editedName) comp.name = editedName;
  comp.gender = genderVal;
  comp.level = levelVal;
  comp.ageGroup = ageVal;
  comp.year = yearVal;

  const targets = sched.matches.filter(m => _syncRuntime.selectedMatchIds.has(m.gsMatchId));
  _syncRuntime.syncing = true;
  _syncRuntime.lastSyncSummary = null;
  let done = 0, failed = 0;
  const failedMatches = [];

  for (const m of targets) {
    _syncRuntime.progressText = `${done + 1}/${targets.length}...`;
    await renderSync();
    try {
      await _syncSingleMatch(comp, m);
      done++;
    } catch (err) {
      console.error('[GS Sync Match Error]', m.gsMatchId, err);
      failed++;
      failedMatches.push(_formatMatchFailure(m, err, comp.name || sched.compName || ''));
    }
  }

  _syncRuntime.syncing = false;
  _syncRuntime.progressText = '';
  _syncRuntime.selectedMatchIds.clear();
  _syncRuntime.lastSyncSummary = failed > 0
    ? { source: 'manual', done, failed, failedMatches }
    : null;

  if (failed === 0) toast(`✅ Successfully synced ${done} matches (Box Score, Shot Chart & Play-by-Play)!`, 'success');
  else toast(`Sync finished: ${done} done, ${failed} failed.`, 'warning');

  await renderSync();
}

async function _renderSyncIfActive() {
  if (typeof state !== 'undefined' && state?.currentPage === 'sync') {
    await renderSync();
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

function _scheduleCloudFlush(changed) {
  if (changed && typeof isSupabaseEnabled === 'function' && isSupabaseEnabled() && typeof _scheduleFlush === 'function') {
    _scheduleFlush(0);
  }
}

function _refreshCompetitionViews(changed) {
  if (!changed || typeof state === 'undefined' || !state?.dbReady) return;
  if (state.currentPage === 'sync') {
    renderSync().catch(() => { });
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
        toast(`✅ Sync Ongoing complete: ${syncedCount} new/updated matches synced!`, 'success');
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


Object.assign(window, {
  _syncRuntime,
  _normalizeGeniusCompUrl,
  _fetchGeniusDoc,
  _parseGeniusMinutes,
  _parseGeniusDate,
  _extractTeamIdFromHref,
  _parseScheduleDoc,
  _parseBoxScoreDoc,
  _parsePlayByPlayDoc,
  _parseShotChartDoc,
  _sumPlayersToOppStats,
  _buildEventsFromBoxScore,
  _computeScheduleCounts,
  _detectCompStatus,
  _updateCompScheduleStats,
  _isCompAllMatchesDone,
  _findMatchesToAutoSync,
  _syncSingleMatch,
  _runOngoingCompetitionsSync,
  renderSync,
  _renderFetchedScheduleCard,
  loadGeniusCompetition,
  setCompGender,
  setCompMeta,
  setCompFilter,
  markCompCompleted,
  saveGeniusCompName,
  selectSavedCompetition,
  deleteSavedCompetition,
  setCompMyTeam,
  toggleSyncMatch,
  toggleSelectAllSyncMatches,
  executeGeniusSync,
  syncOngoingCompetitions,
  autoSyncOngoingCompetitions,
  syncCompetitionNow,
  dismissSyncSummary,
});
export {
  AUTO_SYNC_COOLDOWN_MS,
  renderSync,
  syncOngoingCompetitions,
  autoSyncOngoingCompetitions,
  syncCompetitionNow,
  _syncRuntime,
  _fetchGeniusDoc,
  _parseScheduleDoc,
  _syncSingleMatch,
  _computeScheduleCounts,
  _detectCompStatus,
  _updateCompScheduleStats,
  _isCompAllMatchesDone,
  _findMatchesToAutoSync,
  _runOngoingCompetitionsSync,
};
