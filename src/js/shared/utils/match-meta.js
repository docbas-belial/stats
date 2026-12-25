import { getMatchFilterMetadata } from '../db/index.js';
import { dedupeMatchesBySourceId, matchRecordKeys } from './boxscore-agg.js';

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
