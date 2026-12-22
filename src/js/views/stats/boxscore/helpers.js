import * as dbMod from '../../../core/db.js';
import { getMatchFilterMetadata } from '../../../core/db.js';

const _escHtml = s => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const _BS_FILTER_STORAGE_KEY = 'ys_bs_filters';

function _saveBoxScoreFilters() {
  try {
    const payload = {
      bsYear: state.bsYear || '',
      bsCompetition: state.bsCompetition || '',
      bsLevel: state.bsLevel || '',
      bsAgeGroup: state.bsAgeGroup || '',
      bsGender: state.bsGender || '',
      bsTeam: state.bsTeam || '',
    };
    sessionStorage.setItem(_BS_FILTER_STORAGE_KEY, JSON.stringify(payload));
  } catch (_) { }
}

function _loadSavedBoxScoreFilters() {
  try {
    const raw = sessionStorage.getItem(_BS_FILTER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (_) {
    return null;
  }
}

function _clearSavedBoxScoreFilters() {
  try {
    sessionStorage.removeItem(_BS_FILTER_STORAGE_KEY);
  } catch (_) { }
}

async function _getGsMatchData(matchId) {
  const [local, remoteById] = await Promise.all([
    getSetting(`gs_match_${matchId}`, null),
    getMatchFilterMetadata([matchId]),
  ]);
  const remote = remoteById[String(matchId)] || {};
  const merged = { ...remote, ...(local || {}) };
  for (const side of ['homeBox', 'awayBox']) {
    if ((!Array.isArray(merged[side]) || !merged[side].length) && remote[side]?.length) merged[side] = remote[side];
  }
  return merged;
}

// Fetch and normalize shot chart data from the Shooting Chart tab's storage
// (IndexedDB `match_shots`, lazy-loaded Supabase `match_shots`, `game_events`, settings & `gsData.shotChart`)
async function _getMatchShotChartData(match, players = [], gsData = null) {
  const matchId = String(match?.id ?? '');
  if (!matchId) return [];

  const playerById = Object.fromEntries((players || []).map(p => [String(p.id), p]));
  const gsNumByName = {};
  for (const row of [...(gsData?.homeBox || []), ...(gsData?.awayBox || [])]) {
    const k = String(row?.name || '').trim().toLowerCase();
    if (k && row?.number != null && row.number !== '') gsNumByName[k] = row.number;
  }

  const rawItems = [];
  const pushItems = (val) => {
    if (!val) return;
    if (Array.isArray(val)) {
      for (const item of val) pushItems(item);
      return;
    }
    if (typeof val === 'object') {
      if (Array.isArray(val.shots)) {
        rawItems.push(...val.shots);
        return;
      }
      if (Array.isArray(val.shotChart)) {
        rawItems.push(...val.shotChart);
        return;
      }
      if (Array.isArray(val.shot_chart)) {
        rawItems.push(...val.shot_chart);
        return;
      }
      if (Array.isArray(val.data)) {
        rawItems.push(...val.data);
        return;
      }
      rawItems.push(val);
    }
  };

  // 1. Existing gsData.shotChart / gsData.shots (if present)
  pushItems(gsData?.shotChart);
  pushItems(gsData?.shots);

  // 2. Settings fallback keys used by Shooting Chart / match cache
  for (const settingKey of [`match_shots_${matchId}`, `shots_${matchId}`, `shotchart_${matchId}`, `sc_${matchId}`]) {
    try {
      const cached = await getSetting(settingKey, null);
      pushItems(cached);
    } catch (_) { }
  }

  // 3. IndexedDB `match_shots` & `shots` stores (primary stores used by Shooting Chart tab)
  const readLocalShotStores = async () => {
    for (const storeName of ['match_shots', 'shots']) {
      try {
        const indexed = await txGetAll(storeName, 'match_id', match.id);
        if (Array.isArray(indexed) && indexed.length) return indexed;
      } catch (_) { }

      try {
        const allRows = await txGetAll(storeName);
        if (Array.isArray(allRows) && allRows.length) {
          const matched = allRows.filter(s => String(s?.match_id ?? s?.matchId ?? s?.game_id ?? s?.id ?? '') === matchId);
          if (matched.length) return matched;
        }
      } catch (_) { }
    }
    return [];
  };

  let idbShots = await readLocalShotStores();

  // 4. Lazy-load from `db.js` / global helpers or Supabase `match_shots` table
  if (!idbShots.length && !rawItems.length) {
    const dynamicShotLoaders = [];
    for (const source of [dbMod, window]) {
      if (!source) continue;
      for (const [key, val] of Object.entries(source)) {
        if (typeof val === 'function' && /shot/i.test(key) && !/render|filter|chart|clear|delete|save|put|upsert|ensure/i.test(key)) {
          dynamicShotLoaders.push(val);
        }
      }
    }

    const loaderFns = [
      dbMod.getMatchShots,
      dbMod.loadMatchShots,
      dbMod.fetchMatchShots,
      dbMod.getShotsByMatch,
      window.getMatchShots,
      window.loadMatchShots,
      window.fetchMatchShots,
      ...dynamicShotLoaders,
    ].filter((fn, idx, arr) => typeof fn === 'function' && arr.indexOf(fn) === idx);

    for (const fn of loaderFns) {
      try {
        const loaded = await fn(match.id);
        if (loaded && (!Array.isArray(loaded) || loaded.length)) {
          idbShots = Array.isArray(loaded) ? loaded : [loaded];
          break;
        }
        // In case the loader populated IndexedDB without returning rows directly
        const afterLoad = await readLocalShotStores();
        if (afterLoad.length) {
          idbShots = afterLoad;
          break;
        }
      } catch (_) { }
    }

    if (!idbShots.length) {
      try {
        const sbCandidates = [
          dbMod.supabase,
          dbMod.sb,
          dbMod.client,
          dbMod.default,
          typeof dbMod.getSupabase === 'function' ? dbMod.getSupabase() : null,
          typeof dbMod.getClient === 'function' ? dbMod.getClient() : null,
          window.supabase,
          window.supabaseClient,
          window.sb,
          window._sb,
          ...Object.values(dbMod || {}),
        ];

        const sbClient = sbCandidates.find(c => c && typeof c.from === 'function');
        if (sbClient) {
          const { data } = await sbClient.from('match_shots').select('*').eq('match_id', match.id);
          if (Array.isArray(data) && data.length) {
            idbShots = data;
            if (typeof txPut === 'function') {
              for (const row of data) {
                try { await txPut('match_shots', row); } catch (_e) { }
              }
            }
          }
        }
      } catch (_) { }
    }
  }
  pushItems(idbShots);

  // 5. Fallback: local `game_events` store (shot events)
  if (!rawItems.length) {
    let events = [];
    try {
      const indexedEv = await txGetAll('game_events', 'match_id', match.id);
      if (Array.isArray(indexedEv) && indexedEv.length) events = indexedEv;
    } catch (_) { }

    if (!events.length) {
      try {
        const allEvents = await txGetAll('game_events');
        if (Array.isArray(allEvents) && allEvents.length) {
          events = allEvents.filter(ev => String(ev?.match_id ?? ev?.matchId ?? '') === matchId);
        }
      } catch (_) { }
    }

    const shotEvents = (events || []).filter(ev => {
      const t = String(ev?.event_type || ev?.type || ev?.action || '').toLowerCase();
      return t.includes('shot') || t.includes('2pt') || t.includes('3pt') || (ev?.x != null && ev?.y != null) || (ev?.top != null && ev?.left != null);
    });
    pushItems(shotEvents);
  }

  const parseCoord = (v) => {
    if (v == null || v === '') return NaN;
    return parseFloat(String(v).replace('%', '').trim());
  };

  const oppLower = String(match?.opponent || '').trim().toLowerCase();
  const seen = new Set();
  const normalized = [];

  for (const s of rawItems) {
    if (!s || typeof s !== 'object') continue;

    // Resolve coordinates into 0..100 percentages (`left` = X, `top` = Y)
    let left = parseCoord(s.left ?? s.pctX ?? s.x_pct);
    let top = parseCoord(s.top ?? s.pctY ?? s.y_pct);
    if (!Number.isFinite(left) || !Number.isFinite(top)) {
      const rawX = s.x ?? s.court_x ?? s.courtX ?? s.pos_x ?? s.posX ?? s.coord_x ?? s.coordX ?? s.shot_x ?? s.shotX ?? s.cx;
      const rawY = s.y ?? s.court_y ?? s.courtY ?? s.pos_y ?? s.posY ?? s.coord_y ?? s.coordY ?? s.shot_y ?? s.shotY ?? s.cy;
      const rx = parseCoord(rawX);
      const ry = parseCoord(rawY);
      if (Number.isFinite(rx) && Number.isFinite(ry)) {
        if (rx >= 0 && rx <= 1 && ry >= 0 && ry <= 1 && (rx !== 0 || ry !== 0)) {
          left = rx * 100;
          top = ry * 100;
        } else if (rx >= 0 && rx <= 100 && ry >= 0 && ry <= 100) {
          left = rx;
          top = ry;
        } else {
          left = Math.max(0, Math.min(100, (rx / 1000) * 100));
          top = Math.max(0, Math.min(100, (ry / 536) * 100));
        }
      }
    }
    if (!Number.isFinite(left) || !Number.isFinite(top)) continue;

    // Resolve team side ('home' | 'away')
    let side = 'home';
    const rawSide = String(s.side || s.team_side || s.teamSide || s.team || '').trim().toLowerCase();
    if (rawSide === 'away' || rawSide === 'opp' || rawSide === 'opponent' || rawSide === '2' || s.is_home === false || s.isHome === false || s.tno === 2) {
      side = 'away';
    } else if (rawSide === 'home' || rawSide === '1' || s.is_home === true || s.isHome === true || s.tno === 1) {
      side = 'home';
    } else if (oppLower && String(s.team_name || s.teamName || '').trim().toLowerCase() === oppLower) {
      side = 'away';
    }

    const period = Number(s.period ?? s.quarter ?? String(s.q || '1').replace(/\D/g, '')) || 1;
    const evTypeStr = String(s.event_type || s.type || s.action || s.result || s.outcome || s.status || '').toLowerCase();
    const made = typeof s.made === 'boolean'
      ? s.made
      : (typeof s.is_made === 'boolean'
        ? s.is_made
        : (typeof s.isMade === 'boolean'
          ? s.isMade
          : (s.made === 1 || s.is_made === 1 || s.isMade === 1 || evTypeStr.includes('made') || ['make', 'in', 'score', 'scored'].includes(evTypeStr))));

    const pid = s.player_id ?? s.playerId;
    const pObj = pid != null ? playerById[String(pid)] : null;
    const playerName = String(s.playerName || s.player_name || s.name || s.player || pObj?.name || '').trim();
    const playerNo = s.playerNo ?? s.player_no ?? s.playerNumber ?? s.jersey_number ?? s.jersey ?? s.number ?? pObj?.number ?? gsNumByName[playerName.toLowerCase()] ?? '';
    const ptsVal = Number(s.points ?? s.pts ?? (String(s.shot_type || s.shotType || s.sub_type || evTypeStr).includes('3') ? 3 : 2));
    const shotDesc = String(s.shotDesc || s.shot_desc || s.description || s.shot_type || s.shotType || (ptsVal === 3 ? '3PT' : '2PT')).trim();

    const dedupKey = `${side}|${period}|${playerName.toLowerCase()}|${left.toFixed(2)}|${top.toFixed(2)}|${made ? 1 : 0}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    normalized.push({
      side,
      period,
      made,
      playerName,
      playerNo,
      shotDesc,
      points: ptsVal === 3 ? 3 : 2,
      left,
      top,
    });
  }

  return normalized;
}

// Get player jersey number for context of a specific match:
// priority: match_rosters.number -> Genius Sports homeBox row.number -> fallback players.number
function _buildGsHomeNumberMap(gsData) {
  const map = {};
  for (const row of (gsData?.homeBox || [])) {
    const key = String(row?.name || '').trim().toLowerCase();
    if (key && row.number != null && row.number !== '') {
      map[key] = row.number;
    }
  }
  return map;
}

function _getMatchPlayerNumber(player, rosterByPid, gsHomeNumByName) {
  if (!player) return null;
  const r = rosterByPid?.[player.id];
  if (r && Object.prototype.hasOwnProperty.call(r, 'number')) {
    return r.number;
  }
  const gsNum = gsHomeNumByName?.[String(player.name || '').trim().toLowerCase()];
  if (gsNum != null && gsNum !== '') return gsNum;
  return player.number ?? null;
}

// Normalize a Genius Sports box row or a player_match_stats row into the
// canonical box shape. FGM/FGA/REB are always derived from the component
// counters so a missing field can never produce NaN or a bogus percentage.
function _normalizePlayerBox(row) {
  const pm2 = Number(row?.pm2) || 0;
  const pa2 = Number(row?.pa2) || 0;
  const pm3 = Number(row?.pm3) || 0;
  const pa3 = Number(row?.pa3) || 0;
  const orb = Number(row?.orb) || 0;
  const drb = Number(row?.drb) || 0;
  const fgm = Number.isFinite(Number(row?.fgm)) && row?.fgm != null ? Number(row.fgm) : pm2 + pm3;
  const fga = Number.isFinite(Number(row?.fga)) && row?.fga != null ? Number(row.fga) : pa2 + pa3;
  return {
    pts: Number(row?.pts) || 0,
    fgm, fga, pm2, pa2, pm3, pa3,
    ftm: Number(row?.ftm) || 0,
    fta: Number(row?.fta) || 0,
    orb, drb, trb: orb + drb,
    ast: Number(row?.ast) || 0,
    stl: Number(row?.stl) || 0,
    blk: Number(row?.blk) || 0,
    tov: Number(row?.tov) || 0,
    pf: Number(row?.pf) || 0,
  };
}

function _sumPlayerBoxes(list) {
  const total = {
    pts: 0, fgm: 0, fga: 0, pm2: 0, pa2: 0, pm3: 0, pa3: 0,
    ftm: 0, fta: 0, orb: 0, drb: 0, trb: 0,
    ast: 0, stl: 0, blk: 0, tov: 0, pf: 0,
  };
  for (const box of list) {
    for (const k of Object.keys(total)) total[k] += box[k] || 0;
  }
  return total;
}

export {
  _escHtml,
  _BS_FILTER_STORAGE_KEY,
  _saveBoxScoreFilters,
  _loadSavedBoxScoreFilters,
  _clearSavedBoxScoreFilters,
  _getGsMatchData,
  _getMatchShotChartData,
  _buildGsHomeNumberMap,
  _getMatchPlayerNumber,
  _normalizePlayerBox,
  _sumPlayerBoxes,
};
