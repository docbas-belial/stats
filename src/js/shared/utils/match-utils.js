import { calcAdvanced } from './stats.js';
import { getMatchFilterMetadata } from '../db/index.js';

export function normalizeGender(value, fallback = '') {
  const raw = String(value ?? '').trim().toLowerCase();
  if (!raw) return fallback;
  if (/\b(putri|women|woman|female|girls?|girl)\b/.test(raw)) return 'Putri';
  if (/\b(putra|men|man|male|boys?|boy)\b/.test(raw) || raw === 'm') return 'Putra';
  if (/\b(mix|mixed|coed|co-ed)\b/.test(raw)) return 'MIX';
  return fallback;
}

export function inferTeamGender(match, gs, teamName, players = [], rosters = [], fallback = '') {
  const normTeam = value => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const target = normTeam(teamName);
  const playerById = new Map(players.map(p => [String(p.id), p]));
  const playerByName = new Map(players.map(p => [normTeam(p.name), p]));
  const genders = new Set();
  const addPlayerGender = player => {
    const gender = normalizeGender(player?.gender);
    if (gender) genders.add(gender);
  };

  const home = normTeam(match?.home_team);
  const away = normTeam(match?.opponent);
  const sideBox = target && target === away && target !== home ? gs?.awayBox : gs?.homeBox;
  for (const row of (sideBox || [])) {
    addPlayerGender(playerById.get(String(row.player_id ?? row.playerId ?? row.id)));
    addPlayerGender(playerByName.get(normTeam(row.name)));
  }
  for (const roster of rosters) {
    if (!matchRecordKeys(match, gs).includes(String(roster.match_id))) continue;
    if (target && normTeam(roster.team_name || roster.team || roster.side) !== target) continue;
    addPlayerGender(playerById.get(String(roster.player_id)));
  }
  if (genders.size === 1) return [...genders][0];
  return fallback;
}

export function normalizeMatchLevel(value, fallback = '') {
  const raw = String(value ?? '').trim().toLowerCase();
  if (!raw) return fallback;
  if (/\b(sd|elementary|sekolah dasar)\b/.test(raw)) return 'Elementary';
  if (/\b(smp|mts|junior high)\b/.test(raw)) return 'Junior High School';
  if (/\b(universitas|university|campus|lima|mahasiswa)\b/.test(raw)) return 'Universitas';
  if (/\bu(8|9|1[0-8])\b/.test(raw) || /\b(club|development league)\b/.test(raw)) return 'Club';
  if (/\b(dbl|sma|smk|senior high|high school)\b/.test(raw)) return 'Senior High School';
  return fallback;
}

function _matchYearFrom(value) {
  if (value == null || value === '') return '';
  const hit = String(value).match(/\b(19|20)\d{2}\b/);
  return hit ? hit[0] : '';
}

function _isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || '').trim());
}

export function extractMatchYear(m, gs = null) {
  for (const value of [gs?.year, gs?.season, m?.year, m?.season, m?.date]) {
    const year = _matchYearFrom(value);
    if (year) return year;
  }
  return '';
}

export function extractMatchAgeGroup(m, gs = null) {
  if (gs?.ageGroup) return gs.ageGroup;
  if (m?.ageGroup) return m.ageGroup;
  const hay = `${m?.competition || ''} ${m?.competition_name || ''} ${m?.comp_name || ''} ${m?.home_team || ''} ${m?.opponent || ''}`;
  const hit = hay.match(/\bU(8|9|1[0-8])\b/i);
  return hit ? `U${hit[1]}` : '';
}

export function inferMatchGender(m) {
  const hay = `${m?.competition || ''} ${m?.competition_name || ''} ${m?.comp_name || ''} ${m?.category || ''} ${m?.division || ''} ${m?.gender || ''} ${m?.home_team || ''} ${m?.opponent || ''}`;
  if (/\b(putri|women|woman|girls?|female)\b/i.test(hay)) return 'Putri';
  if (/\b(putra|men|man|boys?|male)\b/i.test(hay)) return 'Putra';
  return '';
}

export function inferMatchLevel(m) {
  const hay = `${m?.competition || ''} ${m?.competition_name || ''} ${m?.comp_name || ''} ${m?.category || ''} ${m?.division || ''} ${m?.level || ''}`;
  if (/\b(SD|ELEMENTARY|SEKOLAH DASAR)\b/i.test(hay)) return 'Elementary';
  if (/\bU(8|9|1[0-8])\b/i.test(hay) || /\b(club|development league)\b/i.test(hay)) return 'Club';
  if (/\b(universitas|university|campus|lima|mahasiswa)\b/i.test(hay)) return 'Universitas';
  if (/\b(smp|mts|junior high)\b/i.test(hay)) return 'Junior High School';
  if (/\b(dbl|sma|smk|ma\b|senior high|high school)\b/i.test(hay)) return 'Senior High School';
  return '';
}

export function extractMatchMeta(m, gs = null, compMeta = null) {
  const genderValues = [gs?.gender, gs?.category, gs?.division, m?.gender, m?.category, m?.division, compMeta?.gender, compMeta?.category, compMeta?.division];
  let gender = '';
  for (const value of genderValues) {
    gender = normalizeGender(value);
    if (gender) break;
  }
  if (!gender) gender = inferMatchGender({
    ...m,
    competition: compMeta?.name || m?.competition,
    category: [m?.category, gs?.category, compMeta?.category].filter(Boolean).join(' '),
    division: [m?.division, gs?.division, compMeta?.division].filter(Boolean).join(' '),
  });
  // Prefer explicit season metadata over the calendar date of the match.
  const year = _matchYearFrom(gs?.year)
    || _matchYearFrom(gs?.season)
    || _matchYearFrom(m?.year)
    || _matchYearFrom(m?.season)
    || _matchYearFrom(compMeta?.year)
    || _matchYearFrom(compMeta?.season)
    || _matchYearFrom(m?.date)
    || _matchYearFrom(gs?.comp_name)
    || _matchYearFrom(gs?.competition_name)
    || '';
  const rawCompetition = m?.competition_name || m?.competition || m?.comp_name || '';
  const competition = compMeta?.name || (!_isUuid(rawCompetition) ? rawCompetition : '');
  return {
    ...(competition && competition !== m?.competition ? { competition } : {}),
    year,
    level: normalizeMatchLevel(gs?.level) || normalizeMatchLevel(m?.level) || normalizeMatchLevel(compMeta?.level) || inferMatchLevel({
      ...m,
      competition: compMeta?.name || m?.competition,
      category: [m?.category, gs?.category, compMeta?.category].filter(Boolean).join(' '),
      division: [m?.division, gs?.division, compMeta?.division].filter(Boolean).join(' '),
    }),
    ageGroup: extractMatchAgeGroup(m, gs) || compMeta?.ageGroup || '',
    gender,
  };
}

export function buildMatchMetaMap(matches, gsEntries = [], compList = [], matchShots = [], matchIndex = {}) {
  const compByName = {};
  for (const c of (compList || [])) {
    const key = String(c?.name || '').trim().toLowerCase();
    if (key && !compByName[key]) compByName[key] = c;
  }
  const gsMap = {};
  const metaByMatch = {};
  const compById = new Map();
  const shotCompByGsId = new Map();
  for (const shot of (matchShots || [])) {
    const gsId = String(shot?.gs_match_id || '').trim();
    const compId = String(shot?.competition_id || '').trim();
    if (gsId && compId && !shotCompByGsId.has(gsId)) shotCompByGsId.set(gsId, compId);
  }
  const gsIdByMatchId = new Map(Object.entries(matchIndex || {}).map(([gsId, matchId]) => [String(matchId), String(gsId)]));
  for (const c of (compList || [])) {
    for (const key of [c?.id, c?.gs_comp_id, c?.competition_id, c?.compId, c?.gsCompId]) {
      if (key != null && String(key).trim()) compById.set(String(key).trim(), c);
    }
  }
  matches.forEach((m, i) => {
    const gs = gsEntries[i] || null;
    const compKeys = [m?.competition, m?.competition_name, m?.comp_name]
      .map(value => String(value || '').trim().toLowerCase()).filter(Boolean);
    const gsIds = [
      m?.gs_match_id, m?.external_id, gs?.gsMatchId, gs?.matchId,
      gsIdByMatchId.get(String(m?.id)),
      String(m?.notes || '').match(/Match #(\d+)/i)?.[1],
    ].filter(Boolean).map(value => String(value).trim());
    const shotCompId = gsIds.map(gsId => shotCompByGsId.get(gsId)).find(Boolean);
    const compIds = [m?.competition_id, m?.competitionId, m?.competition, shotCompId, gs?.compId, gs?.gs_comp_id, gs?.competition_id, gs?.competitionId]
      .filter(v => v != null && String(v).trim()).map(v => String(v).trim());
    const compMeta = compIds.map(id => compById.get(id)).find(Boolean)
      || compKeys.map(key => compByName[key]).find(Boolean)
      || null;
    gsMap[m.id] = gs;
    metaByMatch[m.id] = extractMatchMeta(m, gs, compMeta);
  });
  return { gsMap, metaByMatch };
}

const MATCH_META_CACHE_TTL_MS = 20_000;
let _matchMetaCache = new WeakMap();

export function invalidateMatchMetaCache() {
  _matchMetaCache = new WeakMap();
}

export async function loadMatchMetaMap(matches, getSettingFn) {
  const list = Array.isArray(matches) ? matches : [];
  const cacheKey = `${list.length}:${list.map(m => `${m?.id ?? ''}:${m?.updated_at ?? ''}`).join(',')}`;
  let fnCache = typeof getSettingFn === 'function' ? _matchMetaCache.get(getSettingFn) : null;
  if (fnCache) {
    const hit = fnCache.get(cacheKey);
    if (hit && Date.now() - hit.at < MATCH_META_CACHE_TTL_MS) {
      return hit.value;
    }
  }

  const [gsEntries, compList, matchIndex] = await Promise.all([
    Promise.all(list.map(m => getSettingFn(`gs_match_${m.id}`, null))),
    getSettingFn('gs_competitions', []),
    getSettingFn('gs_match_index', {}),
  ]);
  const missingIds = list
    .filter((_, i) => {
      const entry = gsEntries[i];
      if (!entry || typeof entry !== 'object') return true;
      const hasMeta = Boolean(entry.year && entry.level && entry.gender);
      const hasBoxes = Array.isArray(entry.homeBox) && entry.homeBox.length > 0
        && Array.isArray(entry.awayBox) && entry.awayBox.length > 0;
      return !(hasMeta && hasBoxes);
    })
    .map(m => m.id);
  const remoteMeta = missingIds.length ? await getMatchFilterMetadata(missingIds) : {};
  const mergedGsEntries = gsEntries.map((entry, i) => {
    const remote = remoteMeta[String(list[i]?.id)] || {};
    const merged = { ...remote, ...(entry || {}) };
    for (const side of ['homeBox', 'awayBox']) {
      if ((!Array.isArray(merged[side]) || !merged[side].length) && remote[side]?.length) merged[side] = remote[side];
    }
    return merged;
  });
  const result = buildMatchMetaMap(
    list,
    mergedGsEntries,
    Array.isArray(compList) ? compList : [],
    [],
    matchIndex && typeof matchIndex === 'object' ? matchIndex : {},
  );
  if (typeof getSettingFn === 'function') {
    if (!fnCache) {
      fnCache = new Map();
      _matchMetaCache.set(getSettingFn, fnCache);
    }
    if (fnCache.size >= 4) fnCache.clear();
    fnCache.set(cacheKey, { at: Date.now(), value: result });
  }
  return result;
}

export function filterMatchesByScope(matches, metaMap = {}, filters = {}) {
  const {
    year = '',
    competition = '',
    category = '',
    level = '',
    ageGroup = '',
    gender = '',
    team = '',
    status = 'all',
    search = '',
  } = filters;

  const q = String(search || '').trim().toLowerCase();
  const same = (actual, expected) => String(actual ?? '').trim() === String(expected ?? '').trim();
  const filtered = matches.filter(m => {
    const meta = metaMap[m.id] || {};
    if (year && !same(meta.year, year)) return false;
    if (competition && !same(meta.competition || m.competition, competition)) return false;
    if (category && !same(m.category, category)) return false;
    if (level && !same(normalizeMatchLevel(meta.level), normalizeMatchLevel(level))) return false;
    if (level === 'Club' && ageGroup && !same(meta.ageGroup, ageGroup)) return false;
    if (gender && normalizeGender(meta.gender) !== normalizeGender(gender)) return false;
    if (team && !same(m.home_team, team) && !same(m.opponent, team)) return false;
    if (status && status !== 'all' && m.status !== status) return false;
    if (q) {
      const hit = (m.home_team || '').toLowerCase().includes(q)
        || (m.opponent || '').toLowerCase().includes(q)
        || String(meta.competition || m.competition || '').toLowerCase().includes(q);
      if (!hit) return false;
    }
    return true;
  });
  return dedupeMatchesBySourceId(filtered, {}, metaMap);
}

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

const BOX_KEYS = [
  'pts', 'fgm', 'fga', 'pm2', 'pa2', 'pm3', 'pa3',
  'ftm', 'fta', 'orb', 'drb', 'trb', 'ast', 'stl', 'blk', 'tov', 'pf',
];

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

export function fmtMinutesAvg(minsSum, minsGp) {
  if (!minsGp) return '—';
  const totalSec = Math.round((minsSum / minsGp) * 60);
  const mm = Math.floor(totalSec / 60);
  const ss = totalSec % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function fmtMinutesTotal(minsSum, hasAny) {
  if (!hasAny) return '—';
  const totalSec = Math.round(minsSum * 60);
  const mm = Math.floor(totalSec / 60);
  const ss = totalSec % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function fmtPctStr(m, a) {
  return a > 0 ? `${(m / a * 100).toFixed(1)}%` : '—';
}

export function computePlayerDerived(s) {
  const gp = s.gp || 0;
  const eff = (s.pts + s.trb + s.ast + s.stl + s.blk) - (s.fga - s.fgm) - (s.fta - s.ftm) - s.tov;
  const poss = s.fga + 0.44 * s.fta + s.tov;
  return {
    eff,
    ppg: gp > 0 ? s.pts / gp : 0,
    rpg: gp > 0 ? s.trb / gp : 0,
    apg: gp > 0 ? s.ast / gp : 0,
    spg: gp > 0 ? s.stl / gp : 0,
    bpg: gp > 0 ? s.blk / gp : 0,
    tovPg: gp > 0 ? s.tov / gp : 0,
    pfPg: gp > 0 ? s.pf / gp : 0,
    stocksPg: gp > 0 ? (s.stl + s.blk) / gp : 0,
    effPg: gp > 0 ? eff / gp : 0,
    minPg: s.minsGp > 0 ? s.minsSum / s.minsGp : null,
    fgPctVal: s.fga > 0 ? (s.fgm / s.fga) * 100 : null,
    p2PctVal: s.pa2 > 0 ? (s.pm2 / s.pa2) * 100 : null,
    p3PctVal: s.pa3 > 0 ? (s.pm3 / s.pa3) * 100 : null,
    ftPctVal: s.fta > 0 ? (s.ftm / s.fta) * 100 : null,
    efgPctVal: s.fga > 0 ? ((s.fgm + 0.5 * s.pm3) / s.fga) * 100 : null,
    tsPctVal: (s.fga + 0.44 * s.fta) > 0 ? (s.pts / (2 * (s.fga + 0.44 * s.fta))) * 100 : null,
    pppVal: poss > 0 ? s.pts / poss : null,
    astTovVal: s.tov > 0 ? s.ast / s.tov : null,
  };
}

export function aggregatePlayerStats(
  matches,
  {
    gsMap = {},
    players = [],
    rosters = [],
    pmsMap = {},
    teamFilter = '',
    defaultTeamName = 'My Team',
  } = {},
) {
  const sameTeam = (a, b) => String(a || '').trim().toLowerCase().replace(/\s+/g, ' ')
    === String(b || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const playerById = new Map(players.map(p => [p.id, p]));
  const playerByName = new Map();
  for (const p of players) {
    const k = String(p.name || '').trim().toLowerCase();
    if (k && !playerByName.has(k)) playerByName.set(k, p);
  }
  const pmsByMatch = pmsRowsByMatch(pmsMap);
  const rosterByKey = new Map(rosters.map(r => [`${r.match_id}_${r.player_id}`, r]));
  const rosterFor = (m, pid, gs) => matchRecordKeys(m, gs)
    .map(key => rosterByKey.get(`${key}_${pid}`))
    .find(Boolean) || null;

  const aggMap = new Map();
  const ensureAgg = (key, { id = null, name = '', number = null, team = '' }) => {
    if (!aggMap.has(key)) {
      aggMap.set(key, {
        key,
        id,
        name,
        number: number ?? null,
        team,
        teams: new Set(team ? [team] : []),
        gp: 0,
        minsSum: 0,
        minsGp: 0,
        ...createEmptyBox(),
      });
    }
    const t = aggMap.get(key);
    if (!t.id && id) t.id = id;
    if (t.number == null && number != null) t.number = number;
    if (team) {
      t.teams.add(team);
      if (!t.team) t.team = team;
    }
    return t;
  };

  const addPlayerRow = (key, meta, rawRow, countGame = true) => {
    const t = ensureAgg(key, meta);
    const s = normalizeBoxRow(rawRow);
    if (countGame) t.gp += 1;
    if (s.minutes != null && s.minutes !== '' && !isNaN(Number(s.minutes))) {
      t.minsSum += Number(s.minutes);
      t.minsGp += 1;
    }
    mergeBoxInto(t, s);
  };

  for (const m of matches) {
    const gs = gsMap[m.id];
    const homeTeam = m.home_team || defaultTeamName;
    const awayTeam = m.opponent || 'Opponent';

    const candidates = new Map();
    const statQuality = row => {
      const box = normalizeBoxRow(row);
      return (Number(box.minutes) || 0) * 1000 + BOX_KEYS.reduce((sum, key) => sum + Math.abs(Number(box[key]) || 0), 0);
    };
    const saveCandidate = (p, team, row, fallbackName = '') => {
      if (!p || (teamFilter && !sameTeam(team, teamFilter))) return;
      const key = p.id || `name:${String(p.name || fallbackName).trim().toLowerCase()}@${String(team).toLowerCase()}`;
      const previous = candidates.get(key);
      if (!previous || statQuality(row) > statQuality(previous.row)) {
        candidates.set(key, {
          key,
          meta: { id: p.id || null, name: p.name || fallbackName, number: p.number ?? null, team },
          row,
        });
      }
    };

    if (gs && (gs.homeBox?.length || gs.awayBox?.length)) {
      for (const [box, team] of [[gs.homeBox, homeTeam], [gs.awayBox, awayTeam]]) {
        if (teamFilter && !sameTeam(team, teamFilter)) continue;
        for (const row of box || []) {
          const rawName = String(row.name || '').trim();
          const p = playerById.get(String(row.player_id ?? row.playerId ?? row.id ?? ''))
            || playerByName.get(rawName.toLowerCase());
          if (!p && !rawName) continue;
          saveCandidate(p || { id: null, name: rawName, number: row.number }, team, row, rawName);
        }
      }
    }

    // Box score rows may be stored against either the local match id or its source id.
    for (const rec of rowsForMatch(pmsByMatch, m, gs)) {
      const pid = rec.player_id;
      const p = (pid ? playerById.get(String(pid)) : null)
        || playerByName.get(String(rec.player_name || rec.name || '').trim().toLowerCase());
      const team = resolvePmsTeam(m, rec, rosterFor(m, pid, gs), defaultTeamName);
      saveCandidate(p, team, { ...rec, minutes: rec.minutes ?? null }, rec.player_name || rec.name || '');
    }

    for (const { key, meta, row } of candidates.values()) {
      const box = normalizeBoxRow(row);
      const played = (Number(box.minutes) || 0) > 0
        || BOX_KEYS.some(stat => Number(box[stat]) !== 0);
      addPlayerRow(key, meta, row, played);
    }

    // Roster membership makes a player selectable, but without a box-score row it is not a GP.
    for (const r of rosters) {
      if (!matchRecordKeys(m, gs).includes(String(r.match_id)) || !r.player_id) continue;
      const p = playerById.get(String(r.player_id));
      if (!p) continue;
      const team = resolvePmsTeam(m, null, r, defaultTeamName);
      if (teamFilter && !sameTeam(team, teamFilter)) continue;
      if (!candidates.has(p.id)) addPlayerRow(p.id, { id: p.id, name: p.name, number: p.number ?? null, team }, {}, false);
    }
  }

  return [...aggMap.values()].map(s => ({
    ...s,
    teams: [...s.teams],
    ...computePlayerDerived(s),
  }));
}

/** Return matches where `playerName` appears in box score or roster (optionally for `teamFilter`). */
export function filterMatchesByPlayer(
  matches,
  {
    gsMap = {},
    players = [],
    rosters = [],
    pmsMap = {},
    teamFilter = '',
    playerName = '',
    defaultTeamName = 'My Team',
  } = {},
) {
  const targetName = String(playerName || '').trim().toLowerCase();
  if (!targetName) return matches;

  const sameTeam = (a, b) => String(a || '').trim().toLowerCase().replace(/\s+/g, ' ')
    === String(b || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const playerById = new Map(players.map(p => [String(p.id), p]));
  const playerByName = new Map();
  for (const p of players) {
    const k = String(p.name || '').trim().toLowerCase();
    if (k && !playerByName.has(k)) playerByName.set(k, p);
  }
  const pmsByMatch = pmsRowsByMatch(pmsMap);
  const rosterByKey = new Map(rosters.map(r => [`${r.match_id}_${r.player_id}`, r]));
  const rosterFor = (m, pid, gs) => matchRecordKeys(m, gs)
    .map(key => rosterByKey.get(`${key}_${pid}`))
    .find(Boolean) || null;

  return matches.filter(m => {
    const gs = gsMap[m.id];
    const homeTeam = m.home_team || defaultTeamName;
    const awayTeam = m.opponent || 'Opponent';
    if (teamFilter && !sameTeam(homeTeam, teamFilter) && !sameTeam(awayTeam, teamFilter)) {
      return false;
    }

    if (gs && (gs.homeBox?.length || gs.awayBox?.length)) {
      for (const [box, team] of [[gs.homeBox, homeTeam], [gs.awayBox, awayTeam]]) {
        if (teamFilter && !sameTeam(team, teamFilter)) continue;
        for (const row of box || []) {
          const rawName = String(row.name || '').trim();
          const p = playerById.get(String(row.player_id ?? row.playerId ?? row.id ?? ''))
            || playerByName.get(rawName.toLowerCase());
          const resolvedName = String(p?.name || rawName).trim().toLowerCase();
          if (resolvedName === targetName) return true;
        }
      }
    }

    for (const rec of rowsForMatch(pmsByMatch, m, gs)) {
      const pid = rec.player_id;
      const p = (pid ? playerById.get(String(pid)) : null)
        || playerByName.get(String(rec.player_name || rec.name || '').trim().toLowerCase());
      const resolvedName = String(p?.name || rec.player_name || rec.name || '').trim().toLowerCase();
      if (resolvedName !== targetName) continue;
      const team = resolvePmsTeam(m, rec, rosterFor(m, pid, gs), defaultTeamName);
      if (!teamFilter || sameTeam(team, teamFilter)) return true;
    }

    const keys = matchRecordKeys(m, gs);
    for (const r of rosters) {
      if (!keys.includes(String(r.match_id)) || !r.player_id) continue;
      const p = playerById.get(String(r.player_id));
      if (!p || String(p.name || '').trim().toLowerCase() !== targetName) continue;
      const team = resolvePmsTeam(m, null, r, defaultTeamName);
      if (!teamFilter || sameTeam(team, teamFilter)) return true;
    }

    return false;
  });
}
