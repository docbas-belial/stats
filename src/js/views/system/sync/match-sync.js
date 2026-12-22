import {
  fibaLiveStatsDataUrl,
  parseMatchShots,
  _fetchJson,
} from '../../../services/competition-sync.js';
import { saveMatchShots } from '../../../core/db.js';
import { _scheduleCloudFlush } from './state.js';
import {
  _fetchGeniusDoc,
  _parseBoxScoreDoc,
  _parseShotChartDoc,
} from './parser.js';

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
  const [bsRes, scRes] = await Promise.allSettled([
    fetchDocFn(`${mMeta.matchBaseUrl}/boxscore?`),
    fetchDocFn(`${mMeta.matchBaseUrl}/shotchart?`),
  ]);

  if (bsRes.status === 'rejected') {
    throw bsRes.reason;
  }
  const bsDoc = bsRes.value;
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
  const homeBox = swapped ? rawBox.awayPlayers : rawBox.homePlayers;
  const awayBox = swapped ? rawBox.homePlayers : rawBox.awayPlayers;
  const sumBoxPts = box => (
    Array.isArray(box) && box.some(p => Number.isFinite(Number(p?.pts)))
      ? box.reduce((sum, p) => sum + (Number(p?.pts) || 0), 0)
      : null
  );
  const rawHomeScore = swapped ? mMeta.awayScore : mMeta.homeScore;
  const rawAwayScore = swapped ? mMeta.homeScore : mMeta.awayScore;
  const homeScore = rawHomeScore != null ? rawHomeScore : sumBoxPts(homeBox);
  const awayScore = rawAwayScore != null ? rawAwayScore : sumBoxPts(awayBox);

  for (const bp of [...homeBox, ...awayBox]) {
    if (!bp?.name?.trim()) continue;
    bp.name = resolvePlayerName(bp.name);
  }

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

  // Save Genius Sports box scores and shot chart in settings.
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

export {
  syncMatchShotsOnly,
  _backfillMissingMatchShots,
  _syncSingleMatch,
};
