import { calcBoxScore, calcTeamBoxScore, calcAdvanced } from './stats.js';

export function extractMatchYear(m, gs = null) {
  if (gs?.year) return String(gs.year);
  if (m?.date && /^\d{4}/.test(m.date)) return m.date.slice(0, 4);
  return '';
}

export function extractMatchAgeGroup(m, gs = null) {
  if (gs?.ageGroup) return gs.ageGroup;
  if (m?.ageGroup) return m.ageGroup;
  const hay = `${m?.competition || ''} ${m?.home_team || ''} ${m?.opponent || ''}`;
  const hit = hay.match(/\bU(8|9|1[0-8])\b/i);
  return hit ? `U${hit[1]}` : '';
}

export function inferMatchGender(m) {
  const hay = `${m?.competition || ''} ${m?.home_team || ''} ${m?.opponent || ''}`;
  if (/\b(putri|women|woman|girls?|female)\b/i.test(hay)) return 'Putri';
  if (/\b(putra|men|man|boys?|male)\b/i.test(hay)) return 'Putra';
  return '';
}

export function inferMatchLevel(m) {
  const hay = `${m?.competition || ''}`;
  if (/\b(SD|ELEMENTARY|SEKOLAH DASAR)\b/i.test(hay)) return 'Elementary';
  if (/\bU(8|9|1[0-8])\b/i.test(hay) || /\b(club|development league)\b/i.test(hay)) return 'Club';
  if (/\b(universitas|university|campus|lima|mahasiswa)\b/i.test(hay)) return 'Universitas';
  if (/\b(smp|mts|junior high)\b/i.test(hay)) return 'Junior High School';
  if (/\b(dbl|sma|smk|ma\b|senior high|high school)\b/i.test(hay)) return 'Senior High School';
  return '';
}

export function extractMatchMeta(m, gs = null, compMeta = null) {
  return {
    year: extractMatchYear(m, gs) || (compMeta?.year ? String(compMeta.year) : ''),
    level: gs?.level || m?.level || compMeta?.level || inferMatchLevel(m),
    ageGroup: extractMatchAgeGroup(m, gs) || compMeta?.ageGroup || '',
    gender: gs?.gender || m?.gender || compMeta?.gender || inferMatchGender(m),
  };
}

export function buildMatchMetaMap(matches, gsEntries = [], compList = []) {
  const compByName = {};
  for (const c of (compList || [])) {
    const key = String(c?.name || '').trim().toLowerCase();
    if (key && !compByName[key]) compByName[key] = c;
  }
  const gsMap = {};
  const metaByMatch = {};
  matches.forEach((m, i) => {
    const gs = gsEntries[i] || null;
    const compKey = String(m?.competition || '').trim().toLowerCase();
    const compMeta = compKey ? compByName[compKey] || null : null;
    gsMap[m.id] = gs;
    metaByMatch[m.id] = extractMatchMeta(m, gs, compMeta);
  });
  return { gsMap, metaByMatch };
}

export async function loadMatchMetaMap(matches, getSettingFn) {
  const [gsEntries, compList] = await Promise.all([
    Promise.all(matches.map(m => getSettingFn(`gs_match_${m.id}`, null))),
    getSettingFn('gs_competitions', []),
  ]);
  return buildMatchMetaMap(matches, gsEntries, Array.isArray(compList) ? compList : []);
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
  return matches.filter(m => {
    const meta = metaMap[m.id] || {};
    if (year && (meta.year || '') !== year) return false;
    if (competition && m.competition !== competition) return false;
    if (category && m.category !== category) return false;
    if (level && (meta.level || '') !== level) return false;
    if (level === 'Club' && ageGroup && (meta.ageGroup || '') !== ageGroup) return false;
    if (gender && (meta.gender || '') !== gender) return false;
    if (team && m.home_team !== team && m.opponent !== team) return false;
    if (status && status !== 'all' && m.status !== status) return false;
    if (q) {
      const hit = (m.home_team || '').toLowerCase().includes(q)
        || (m.opponent || '').toLowerCase().includes(q)
        || (m.competition || '').toLowerCase().includes(q);
      if (!hit) return false;
    }
    return true;
  });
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

export function aggregateTeamMatches(matches, teamName, { gsMap = {}, events = [], defaultTeamName = 'My Team' } = {}) {
  const validEvents = events.filter(e => !e.voided);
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
    const mEvs = validEvents.filter(e => e.match_id === m.id);
    if (gs && (gs.homeBox?.length || gs.awayBox?.length)) {
      const myBox = v.mySide === 'away' ? gs.awayBox : gs.homeBox;
      const oppBox = v.mySide === 'away' ? gs.homeBox : gs.awayBox;
      if (myBox?.length) addBoxRows(ts, myBox);
      else mergeBoxInto(ts, calcTeamBoxScore(mEvs, v.mySide));
      if (oppBox?.length) addBoxRows(os, oppBox);
      else mergeBoxInto(os, calcTeamBoxScore(mEvs, v.oppSide));
    } else {
      mergeBoxInto(ts, calcTeamBoxScore(mEvs, v.mySide));
      const oppEvBox = calcTeamBoxScore(mEvs, v.oppSide);
      if (oppEvBox.pts === 0 && oppEvBox.fga === 0 && v.mySide === 'home' && m.opp_stats) {
        mergeBoxInto(os, normalizeBoxRow(m.opp_stats));
      } else {
        mergeBoxInto(os, oppEvBox);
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
    astTovVal: s.tov > 0 ? s.ast / s.tov : (s.ast > 0 ? null : null),
  };
}

export function aggregatePlayerStats(
  matches,
  {
    gsMap = {},
    events = [],
    players = [],
    rosters = [],
    pmsMap = {},
    teamFilter = '',
    defaultTeamName = 'My Team',
  } = {},
) {
  const validEvents = events.filter(e => !e.voided);
  const playerById = new Map(players.map(p => [p.id, p]));
  const playerByName = new Map();
  for (const p of players) {
    const k = String(p.name || '').trim().toLowerCase();
    if (k && !playerByName.has(k)) playerByName.set(k, p);
  }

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

    if (gs && (gs.homeBox?.length || gs.awayBox?.length)) {
      const sides = [];
      if ((!teamFilter || homeTeam === teamFilter) && gs.homeBox?.length) {
        sides.push({ box: gs.homeBox, team: homeTeam });
      }
      if ((!teamFilter || awayTeam === teamFilter) && gs.awayBox?.length) {
        sides.push({ box: gs.awayBox, team: awayTeam });
      }
      for (const { box, team } of sides) {
        for (const row of box) {
          const rawName = String(row.name || '').trim();
          if (!rawName) continue;
          const pRec = playerByName.get(rawName.toLowerCase());
          const key = pRec ? pRec.id : `name:${rawName.toLowerCase()}@${team.toLowerCase()}`;
          addPlayerRow(
            key,
            {
              id: pRec?.id || null,
              name: pRec?.name || rawName,
              number: row.number ?? pRec?.number ?? null,
              team,
            },
            row,
          );
        }
      }
    } else {
      const sides = [];
      if (!teamFilter || homeTeam === teamFilter) sides.push({ side: 'home', team: homeTeam });
      if (!teamFilter || (awayTeam === teamFilter && homeTeam !== teamFilter)) sides.push({ side: 'away', team: awayTeam });

      for (const { side, team } of sides) {
        const matchEvents = validEvents.filter(e => e.match_id === m.id && e.team === side);
        const playedIds = new Set(matchEvents.map(e => e.player_id).filter(Boolean));
        if (side === 'home') {
          for (const r of rosters) {
            if (r.match_id === m.id && r.player_id) playedIds.add(r.player_id);
          }
        }
        for (const pid of playedIds) {
          const p = playerById.get(pid);
          if (!p) continue;
          const pms = pmsMap[`${m.id}_${pid}`];
          addPlayerRow(
            p.id,
            { id: p.id, name: p.name, number: p.number ?? null, team },
            { ...calcBoxScore(matchEvents, pid), minutes: pms?.minutes ?? null },
          );
        }
      }
    }
  }

  return [...aggMap.values()].map(s => ({
    ...s,
    teams: [...s.teams],
    ...computePlayerDerived(s),
  }));
}
