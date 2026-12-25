import { calcAdvanced } from './stats.js';

export const BOX_KEYS = [
  'pts', 'fgm', 'fga', 'pm2', 'pa2', 'pm3', 'pa3',
  'ftm', 'fta', 'orb', 'drb', 'trb', 'ast', 'stl', 'blk', 'tov', 'pf',
];

export function createEmptyBox() {
  return {
    pts: 0, fgm: 0, fga: 0, pm2: 0, pa2: 0, pm3: 0, pa3: 0,
    ftm: 0, fta: 0, orb: 0, drb: 0, trb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0,
  };
}

export function normalizeBoxRow(row = {}) {
  const pm3 = row.pm3 || 0;
  const pa3 = row.pa3 || 0;
  const fgm = row.fgm != null ? row.fgm : ((row.pm2 || 0) + pm3);
  const fga = row.fga != null ? row.fga : ((row.pa2 || 0) + pa3);
  const pm2 = row.pm2 != null ? row.pm2 : Math.max(0, fgm - pm3);
  const pa2 = row.pa2 != null ? row.pa2 : Math.max(0, fga - pa3);
  const orb = row.orb || 0;
  const drb = row.drb || 0;
  const trb = row.trb != null ? row.trb : (orb + drb);
  return {
    pts: row.pts || 0,
    fgm, fga, pm2, pa2, pm3, pa3,
    ftm: row.ftm || 0, fta: row.fta || 0,
    orb, drb, trb,
    ast: row.ast || 0, stl: row.stl || 0, blk: row.blk || 0,
    tov: row.tov || 0, pf: row.pf || 0,
    minutes: row.minutes ?? null,
  };
}

export function mergeBoxInto(acc, src) {
  for (const k of BOX_KEYS) {
    acc[k] += src[k] || 0;
  }
}

function addBoxRows(acc, box) {
  for (const row of (box || [])) {
    mergeBoxInto(acc, normalizeBoxRow(row));
  }
}

/** Group player_match_stats records by match id. */
export function pmsRowsByMatch(pmsMap = {}) {
  const byMatch = new Map();
  for (const rec of Object.values(pmsMap || {})) {
    if (!rec || rec.match_id == null) continue;
    const arr = byMatch.get(rec.match_id);
    if (arr) arr.push(rec);
    else byMatch.set(rec.match_id, [rec]);
  }
  return byMatch;
}

export function matchRecordKeys(m, gs = null) {
  return [...new Set([
    m?.id,
    m?.gs_match_id,
    m?.external_id,
    gs?.gsMatchId,
    gs?.matchId,
  ].filter(v => v != null && String(v).trim() !== '').map(v => String(v).trim()))];
}

export function rowsForMatch(pmsByMatch, m, gs = null) {
  const rows = [];
  const seen = new Set();
  for (const key of matchRecordKeys(m, gs)) {
    for (const row of pmsByMatch.get(key) || []) {
      if (row?.id != null && seen.has(row.id)) continue;
      if (row?.id != null) seen.add(row.id);
      rows.push(row);
    }
  }
  return rows;
}

export function dedupeMatchesBySourceId(matches = [], gsMap = {}, metaMap = {}) {
  const seen = new Set();
  return matches.filter(m => {
    const gs = gsMap[m.id];
    const sourceId = [m?.gs_match_id, m?.external_id, gs?.gsMatchId, gs?.matchId]
      .find(value => value != null && String(value).trim() !== '');
    const matchKey = sourceId == null ? '' : `source:${String(sourceId).trim()}`;
    const home = String(m?.home_team || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const away = String(m?.opponent || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const date = String(m?.date || '').slice(0, 10);
    const homeScore = m?.home_score;
    const awayScore = m?.away_score;
    let fingerprint = '';
    if (date && home && away && homeScore != null && awayScore != null) {
      const sides = [[home, homeScore], [away, awayScore]].sort((a, b) => a[0].localeCompare(b[0]));
      const competition = String(metaMap[m.id]?.competition || m?.competition || '').trim().toLowerCase().replace(/\s+/g, ' ');
      fingerprint = `game:${date}|${competition}|${sides[0][0]}:${sides[0][1]}|${sides[1][0]}:${sides[1][1]}`;
    }
    const keys = [matchKey, fingerprint].filter(Boolean);
    if (keys.some(key => seen.has(key))) return false;
    for (const key of keys) seen.add(key);
    return true;
  });
}

/**
 * Resolve which team a player_match_stats record belongs to.
 * player_match_stats may carry team/team_name; otherwise hope the roster row
 * does; if neither does, fall back to the home team (the only team whose
 * per-player rows are stored).
 */
export function resolvePmsTeam(m, rec = null, roster = null, defaultTeamName = 'My Team') {
  const homeTeam = m?.home_team || defaultTeamName;
  const awayTeam = m?.opponent || 'Opponent';
  const raw = String(
    rec?.team_name || rec?.team || roster?.team_name || roster?.team || roster?.side || '',
  ).trim();
  if (!raw) return homeTeam;
  const low = raw.toLowerCase();
  if (low === 'home' || low === String(homeTeam).toLowerCase()) return homeTeam;
  if (low === 'away' || low === 'opponent' || low === String(awayTeam).toLowerCase()) return awayTeam;
  return raw;
}

export function aggregateTeamMatches(matches, teamName, {
  gsMap = {},
  defaultTeamName = 'My Team',
  rosters = [],
  pmsMap = {},
} = {}) {
  const pmsByMatch = pmsRowsByMatch(pmsMap);
  const rosterByKey = new Map(rosters.map(r => [`${r.match_id}_${r.player_id}`, r]));
  const rosterFor = (m, pid, gs) => matchRecordKeys(m, gs)
    .map(key => rosterByKey.get(`${key}_${pid}`))
    .find(Boolean) || null;
  const ts = createEmptyBox();
  const os = createEmptyBox();
  let wins = 0;
  let losses = 0;
  let draws = 0;

  const views = matches.map(m => {
    const isAwayTarget = Boolean(teamName && m.opponent === teamName && m.home_team !== teamName);
    const myScore = isAwayTarget ? m.away_score : m.home_score;
    const oppScore = isAwayTarget ? m.home_score : m.away_score;
    const mySide = isAwayTarget ? 'away' : 'home';
    const oppSide = isAwayTarget ? 'home' : 'away';
    const oppLabel = isAwayTarget ? (m.home_team || defaultTeamName) : (m.opponent || 'Opponent');
    if (myScore != null && oppScore != null) {
      if (myScore > oppScore) wins++;
      else if (myScore < oppScore) losses++;
      else draws++;
    }
    return { m, myScore, oppScore, oppLabel, mySide, oppSide };
  });

  for (const v of views) {
    const m = v.m;
    const gs = gsMap[m.id];
    if (gs && (gs.homeBox?.length || gs.awayBox?.length)) {
      const myBox = v.mySide === 'away' ? gs.awayBox : gs.homeBox;
      const oppBox = v.mySide === 'away' ? gs.homeBox : gs.awayBox;
      if (myBox?.length) addBoxRows(ts, myBox);
      if (oppBox?.length) addBoxRows(os, oppBox);
    } else {
      const myTeam = teamName || (m.home_team || defaultTeamName);
      const oppTeam = v.mySide === 'away' ? (m.home_team || defaultTeamName) : (m.opponent || 'Opponent');
      const rows = rowsForMatch(pmsByMatch, m, gs);
      let oppRowCount = 0;
      for (const rec of rows) {
        const roster = rosterFor(m, rec.player_id, gs);
        const team = resolvePmsTeam(m, rec, roster, defaultTeamName);
        if (team === myTeam) {
          mergeBoxInto(ts, normalizeBoxRow(rec));
        } else if (team === oppTeam) {
          mergeBoxInto(os, normalizeBoxRow(rec));
          oppRowCount++;
        }
      }
      // Only the home team's per-player rows are stored; the opponent total
      // lives on match.opp_stats.
      if (v.mySide === 'home' && oppRowCount === 0 && m.opp_stats) {
        mergeBoxInto(os, normalizeBoxRow(m.opp_stats));
      }
    }
  }

  const gp = matches.length;
  const adv = calcAdvanced(ts, os, Math.max(1, gp) * 40);
  const advOpp = calcAdvanced(os, ts, Math.max(1, gp) * 40);
  const ppg = gp > 0 ? (views.reduce((a, v) => a + (v.myScore ?? ts.pts / Math.max(1, gp)), 0) / gp).toFixed(1) : 'N/A';
  const oppPpg = gp > 0 ? (views.reduce((a, v) => a + (v.oppScore ?? 0), 0) / gp).toFixed(1) : 'N/A';
  const drbPct = (ts.drb + os.orb) > 0 ? ((ts.drb / (ts.drb + os.orb)) * 100).toFixed(1) : 'N/A';

  return { gp, wins, losses, draws, ts, os, adv, advOpp, ppg, oppPpg, drbPct, views };
}
