import {
  BOX_KEYS,
  createEmptyBox,
  matchRecordKeys,
  mergeBoxInto,
  normalizeBoxRow,
  pmsRowsByMatch,
  resolvePmsTeam,
  rowsForMatch,
} from './boxscore-agg.js';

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
