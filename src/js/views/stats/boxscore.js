import * as dbMod from '../../core/db.js';
import { getMatchFilterMetadata } from '../../core/db.js';
import { loadMatchMetaMap } from '../../core/match-utils.js';
import { getFacetedFilterOptions } from '../../core/filter-options.js';
import { setActiveTeam, syncActiveTeam } from '../../core/active-team.js';
import {
  iconAlert,
  iconEdit,
  iconReset,
  iconStats,
  iconTarget,
} from '../../core/icons.js';
import { UI_FIELD_CLS, uiBadge, uiButton } from '../../core/ui.js';

// ============================================================
// BOX SCORE
// ============================================================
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

async function renderBoxScore() {
  const content = document.getElementById('content');
  const actionsEl = document.getElementById('topbar-actions');

  const matches = await txGetAll('matches');
  const completedMatches = matches.filter(m => m.status === 'completed' || m.status === 'live' || m.status === 'archived');
  completedMatches.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

  if (!completedMatches.length) {
    content.innerHTML = `<div class="flex flex-col gap-5"><section class="px-6 py-11 rounded-2xl border border-border-subtle bg-surface text-center flex flex-col items-center justify-center"><div class="mb-2 text-brand-light">${iconStats(28)}</div><div class="text-base font-bold text-slate-100">No completed matches</div></section></div>`;
    return;
  }

  const match = state.bsView === 'detail' && state.selectedMatchId ? await txGet('matches', state.selectedMatchId) : null;
  if (!match) {
    state.bsView = 'list';
    await renderBoxScoreList(completedMatches);
    return;
  }

  if (actionsEl) actionsEl.innerHTML = '';

  const [players, roster, gsData, pmStats] = await Promise.all([
    txGetAll('players'),
    txGetAll('match_rosters', 'match_id', match.id),
    _getGsMatchData(match.id),
    txGetAll('player_match_stats', 'match_id', match.id),
  ]);
  const shotChartData = await _getMatchShotChartData(match, players, gsData);

  const pmMap = Object.fromEntries(pmStats.map(s => [s.player_id, s]));
  const rosterIds = roster.length
    ? roster.map(r => r.player_id)
    : [...new Set(pmStats.map(s => s.player_id).filter(Boolean))];
  const rosterPlayers = players.filter(p => rosterIds.includes(p.id));
  const teamName = await getSetting('team_name', 'My Team');
  const homeDisplay = match.home_team || teamName;

  // Preserve active list filters in sessionStorage so clicking "← Matches" or browser Back
  // returns directly to the selected team/competition list without resetting.
  if (state.bsTeam) {
    _saveBoxScoreFilters();
  } else if (!_loadSavedBoxScoreFilters()) {
    try {
      const { metaByMatch } = await loadMatchMetaMap([match], getSetting);
      const mMeta = metaByMatch[match.id] || {};
      sessionStorage.setItem(_BS_FILTER_STORAGE_KEY, JSON.stringify({
        bsYear: mMeta.year || '',
        bsCompetition: mMeta.competition || match.competition || '',
        bsLevel: mMeta.level || match.level || '',
        bsAgeGroup: mMeta.ageGroup || match.ageGroup || '',
        bsGender: mMeta.gender || '',
        bsTeam: homeDisplay,
      }));
    } catch (_) { }
  }

  const gsHomeBox = gsData?.homeBox || [];
  const gsAwayBox = gsData?.awayBox || [];
  const gsRowByName = Object.fromEntries(
    gsHomeBox.map(r => [String(r.name || '').trim().toLowerCase(), r]),
  );

  const rosterByPid = Object.fromEntries(roster.map(r => [r.player_id, r]));
  const gsHomeNumByName = _buildGsHomeNumberMap(gsData);

  let playerStats = rosterPlayers.map(p => {
    const gsRow = gsRowByName[String(p.name || '').trim().toLowerCase()];
    const pms = pmMap[p.id] || null;
    return {
      p,
      matchNumber: _getMatchPlayerNumber(p, rosterByPid, gsHomeNumByName),
      stats: _normalizePlayerBox(gsRow || pms || {}),
      minutes: pms?.minutes ?? gsRow?.minutes ?? null,
      minsText: gsRow?.minsText || null,
      editableNumber: true,
    };
  });

  // Fallback for synced Genius Sports matches between two external teams (no local roster)
  if (!playerStats.length && gsHomeBox.length) {
    playerStats = gsHomeBox.map((row, idx) => ({
      p: { id: `gs_home_${idx}`, name: row.name || 'Player' },
      matchNumber: row.number ?? null,
      stats: _normalizePlayerBox(row),
      minutes: row.minutes ?? null,
      minsText: row.minsText || null,
      editableNumber: false,
    }));
  }

  // Sort by jersey number, with players without a number last.
  playerStats.sort((a, b) => {
    const na = (a.matchNumber == null || a.matchNumber === '') ? Infinity : Number(a.matchNumber);
    const nb = (b.matchNumber == null || b.matchNumber === '') ? Infinity : Number(b.matchNumber);
    return na - nb || String(a.p.name).localeCompare(String(b.p.name));
  });

  // Sort opponent players by jersey number as well
  const sortedAwayBox = [...gsAwayBox].sort((a, b) => {
    const na = (a?.number == null || a?.number === '') ? Infinity : Number(a.number);
    const nb = (b?.number == null || b?.number === '') ? Infinity : Number(b.number);
    return na - nb || String(a?.name || '').localeCompare(String(b?.name || ''));
  });

  // Team totals: preferred source is the GS box; otherwise the stored per-player rows.
  const ts = gsHomeBox.length
    ? _sumPlayerBoxes(gsHomeBox.map(_normalizePlayerBox))
    : _sumPlayerBoxes(playerStats.map(x => x.stats));
  const oppStored = match.opp_stats || null;
  const os = oppStored
    ? _normalizePlayerBox(oppStored)
    : _sumPlayerBoxes(sortedAwayBox.map(_normalizePlayerBox));

  const hasHomeStats = gsHomeBox.length > 0 || playerStats.some(x => x.stats.fga > 0 || x.stats.fta > 0 || x.stats.pts > 0);
  const calcHomeScore = hasHomeStats ? ts.pts : (match.home_score ?? 0);
  const calcAwayScore = (oppStored || sortedAwayBox.length) ? os.pts : (match.away_score ?? 0);
  const scoreMatch = !hasHomeStats || match.home_score === calcHomeScore || match.home_score == null;

  function pct(m, a) { return a > 0 ? (m / a * 100).toFixed(1) + '%' : '—'; }
  function minFmt(m) {
    if (m == null || m === '' || isNaN(Number(m))) return '—';
    const total = Math.round(Number(m) * 60);
    const mm = Math.floor(total / 60), ss = total % 60;
    return String(mm).padStart(2, '0') + ':' + String(ss).padStart(2, '0');
  }
  const effOf = s => (s.pts + s.trb + s.ast + s.stl + s.blk) - (s.fga - s.fgm) - (s.fta - s.ftm) - s.tov;
  const thCls = 'px-2 py-2 text-[10.5px] font-bold tracking-wider uppercase whitespace-nowrap border-r border-border-subtle/90 last:border-r-0';
  const tdCls = 'p-2 border-r border-border-subtle/85 border-b border-border-subtle/70 font-mono text-right last:border-r-0';
  const stickyNoCls = 'sticky left-0 z-[2] min-w-[42px] text-center bg-elevated';
  const stickyNameCls = 'sticky left-[42px] z-[2] bg-elevated shadow-[4px_0_10px_-4px_rgba(0,0,0,0.65)] font-sans text-left px-3 whitespace-nowrap';

  const fibaCells = s => `
    <td class="${tdCls}">${s.fga}</td><td class="${tdCls}">${s.fgm}</td><td class="${tdCls} text-brand-light">${pct(s.fgm, s.fga)}</td>
    <td class="${tdCls}">${s.pm2}</td><td class="${tdCls}">${s.pa2}</td><td class="${tdCls}">${pct(s.pm2, s.pa2)}</td>
    <td class="${tdCls}">${s.pm3}</td><td class="${tdCls}">${s.pa3}</td><td class="${tdCls}">${pct(s.pm3, s.pa3)}</td>
    <td class="${tdCls}">${s.fta}</td><td class="${tdCls}">${s.ftm}</td><td class="${tdCls}">${pct(s.ftm, s.fta)}</td>
    <td class="${tdCls}">${s.orb}</td><td class="${tdCls}">${s.drb}</td><td class="${tdCls} font-bold text-slate-50">${s.trb}</td>
    <td class="${tdCls}">${s.ast}</td>
    <td class="${tdCls} text-rose-400">${s.tov}</td>
    <td class="${tdCls}">${s.stl}</td><td class="${tdCls}">${s.blk}</td>
    <td class="${tdCls} text-amber-court">${s.pf}</td>
    <td class="${tdCls} font-extrabold ${effOf(s) >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${effOf(s)}</td>`;
  const fibaHead = (first) => `
    <tr class="bg-surface/90 border-b border-border-subtle text-slate-400">
      ${first}
      <th class="${thCls}">PTS</th>
      <th class="${thCls}">FGA</th><th class="${thCls}">FGM</th><th class="${thCls}">FG%</th>
      <th class="${thCls}">2PT M</th><th class="${thCls}">2PT A</th><th class="${thCls}">2PT%</th>
      <th class="${thCls}">3PT M</th><th class="${thCls}">3PT A</th><th class="${thCls}">3PT%</th>
      <th class="${thCls}">FT A</th><th class="${thCls}">FT M</th><th class="${thCls}">FT%</th>
      <th class="${thCls}">ORB</th><th class="${thCls}">DRB</th><th class="${thCls}">REB</th>
      <th class="${thCls}">AST</th><th class="${thCls}">TO</th><th class="${thCls}">STL</th><th class="${thCls}">BLK</th><th class="${thCls}">PF</th><th class="${thCls}">EFF</th>
    </tr>`;
  const g = v => v ?? 0;
  const oppS = {
    pts: g(os.pts ?? calcAwayScore),
    pm2: g(os.pm2), pa2: g(os.pa2), pm3: g(os.pm3), pa3: g(os.pa3),
    ftm: g(os.ftm), fta: g(os.fta), orb: g(os.orb), drb: g(os.drb),
    ast: g(os.ast), stl: g(os.stl), blk: g(os.blk), tov: g(os.tov), pf: g(os.pf),
  };
  oppS.fgm = oppS.pm2 + oppS.pm3; oppS.fga = oppS.pa2 + oppS.pa3; oppS.trb = oppS.orb + oppS.drb;

  const homeWon = calcHomeScore > calcAwayScore;
  const awayWon = calcAwayScore > calcHomeScore;
  const activeCount = playerStats.filter(x => x.stats.fga > 0 || x.stats.fta > 0 || x.stats.trb > 0 || x.stats.ast > 0 || (x.minutes != null && Number(x.minutes) > 0)).length || playerStats.length || 1;
  const awayNormalizedList = sortedAwayBox.map(ap => ({
    ap,
    s: _normalizePlayerBox(ap),
  }));
  const awayActiveCount = awayNormalizedList.filter(x => x.s.fga > 0 || x.s.fta > 0 || x.s.trb > 0 || x.s.ast > 0 || (x.ap.minutes != null && Number(x.ap.minutes) > 0)).length || awayNormalizedList.length || 1;
  const awayTotalS = _sumPlayerBoxes(awayNormalizedList.map(x => x.s));

  const avgCells = (s, div) => `
    <td class="${tdCls}">${(s.fga / div).toFixed(1)}</td><td class="${tdCls}">${(s.fgm / div).toFixed(1)}</td><td class="${tdCls} text-brand-light">${pct(s.fgm, s.fga)}</td>
    <td class="${tdCls}">${(s.pm2 / div).toFixed(1)}</td><td class="${tdCls}">${(s.pa2 / div).toFixed(1)}</td><td class="${tdCls}">${pct(s.pm2, s.pa2)}</td>
    <td class="${tdCls}">${(s.pm3 / div).toFixed(1)}</td><td class="${tdCls}">${(s.pa3 / div).toFixed(1)}</td><td class="${tdCls}">${pct(s.pm3, s.pa3)}</td>
    <td class="${tdCls}">${(s.fta / div).toFixed(1)}</td><td class="${tdCls}">${(s.ftm / div).toFixed(1)}</td><td class="${tdCls}">${pct(s.ftm, s.fta)}</td>
    <td class="${tdCls}">${(s.orb / div).toFixed(1)}</td><td class="${tdCls}">${(s.drb / div).toFixed(1)}</td><td class="${tdCls}">${(s.trb / div).toFixed(1)}</td>
    <td class="${tdCls}">${(s.ast / div).toFixed(1)}</td>
    <td class="${tdCls}">${(s.tov / div).toFixed(1)}</td>
    <td class="${tdCls}">${(s.stl / div).toFixed(1)}</td><td class="${tdCls}">${(s.blk / div).toFixed(1)}</td>
    <td class="${tdCls}">${(s.pf / div).toFixed(1)}</td>
    <td class="${tdCls} text-emerald-400">${(effOf(s) / div).toFixed(1)}</td>`;

  const activeTab = state.bsTab === 'shotchart' ? 'shotchart' : 'boxscore';

  const boxScoreTablesHtml = `
  <!-- Home player box score (FIBA layout) -->
  <div class="mb-5 p-4 sm:p-5 border border-border-subtle rounded-2xl bg-surface">
    <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
      <span class="text-sm font-extrabold text-white">${_escHtml(homeDisplay)}</span>
      <span class="text-[11px] text-slate-400">${playerStats.length} players · sorted by jersey #</span>
    </div>
    <div class="border border-border-subtle rounded-xl bg-elevated overflow-hidden">
      <div class="overflow-x-auto rounded-[10px] border border-border-subtle bg-surface">
        <table class="w-full border-collapse text-[11.5px] tabular-nums">
          <thead>${fibaHead(`<th class="${thCls} sticky left-0 z-[3] min-w-[42px] text-center bg-surface">#</th><th class="${thCls} sticky left-[42px] z-[3] bg-surface shadow-[4px_0_10px_-4px_rgba(0,0,0,0.65)] font-sans text-left px-3">Player</th><th class="${thCls}">MIN</th>`)}</thead>
          <tbody>
            ${playerStats.map(({ p, matchNumber, stats: s, minutes, minsText, editableNumber }) => `<tr class="even:bg-surface/35 hover:bg-brand/10">
              <td class="${tdCls} ${stickyNoCls}">${editableNumber
      ? `<input class="w-[34px] h-6 text-center font-mono text-[11px] font-semibold text-slate-400 bg-transparent border border-transparent rounded-md px-0.5 transition-all hover:border-slate-700 hover:bg-surface/70 hover:text-slate-50 focus:outline-none focus:border-brand focus:bg-surface focus:text-white" type="number" inputmode="numeric" min="0" max="99" step="1"
                    value="${matchNumber ?? ''}" placeholder="#" title="Enter jersey number"
                    onchange="setPlayerNumber('${p.id}', this.value)">`
      : `<span class="text-slate-400 font-semibold">${matchNumber ?? '—'}</span>`}</td>
              <td class="${tdCls} ${stickyNameCls} font-semibold text-slate-50">${_escHtml(p.name)}</td>
              <td class="${tdCls} text-slate-400">${minsText || minFmt(minutes)}</td>
              <td class="${tdCls} font-extrabold text-white">${s.pts}</td>
              ${fibaCells(s)}
            </tr>`).join('')}
          </tbody>
          <tfoot>
            <tr class="bg-surface text-white font-extrabold border-t-2 border-border-subtle">
              <td class="${tdCls} sticky left-0 z-[2] min-w-[42px] text-center bg-surface"></td>
              <td class="${tdCls} sticky left-[42px] z-[2] bg-surface shadow-[4px_0_10px_-4px_rgba(0,0,0,0.65)] font-sans text-left px-3 whitespace-nowrap">TEAM TOTAL</td>
              <td class="${tdCls}">—</td>
              <td class="${tdCls}">${ts.pts}</td>
              ${fibaCells(ts)}
            </tr>
            <tr class="bg-brand/15 text-blue-100 font-bold border-t border-border-subtle">
              <td class="${tdCls} sticky left-0 z-[2] min-w-[42px] text-center bg-surface"></td>
              <td class="${tdCls} sticky left-[42px] z-[2] bg-surface shadow-[4px_0_10px_-4px_rgba(0,0,0,0.65)] font-sans text-left px-3 whitespace-nowrap">PLAYER AVG (${activeCount})</td>
              <td class="${tdCls}">—</td>
              <td class="${tdCls}">${(ts.pts / activeCount).toFixed(1)}</td>
              ${avgCells(ts, activeCount)}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  </div>

  ${awayNormalizedList.length ? `
  <!-- Opponent player box score (matching top layout) -->
  <div class="p-4 sm:p-5 border border-border-subtle rounded-2xl bg-surface">
    <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
      <span class="text-sm font-extrabold text-white">${_escHtml(match.opponent)}</span>
      <span class="text-[11px] text-slate-400">${awayNormalizedList.length} players · sorted by jersey #</span>
    </div>
    <div class="border border-border-subtle rounded-xl bg-elevated overflow-hidden">
      <div class="overflow-x-auto rounded-[10px] border border-border-subtle bg-surface">
        <table class="w-full border-collapse text-[11.5px] tabular-nums">
          <thead>${fibaHead(`<th class="${thCls} sticky left-0 z-[3] min-w-[42px] text-center bg-surface">#</th><th class="${thCls} sticky left-[42px] z-[3] bg-surface shadow-[4px_0_10px_-4px_rgba(0,0,0,0.65)] font-sans text-left px-3">Player</th><th class="${thCls}">MIN</th>`)}</thead>
          <tbody>
            ${awayNormalizedList.map(({ ap, s }) => `<tr class="even:bg-surface/35 hover:bg-brand/10">
              <td class="${tdCls} ${stickyNoCls} text-slate-400 font-semibold">${ap.number ?? '—'}</td>
              <td class="${tdCls} ${stickyNameCls} font-semibold text-slate-50">${_escHtml(ap.name)}</td>
              <td class="${tdCls} text-slate-400">${ap.minsText || minFmt(ap.minutes)}</td>
              <td class="${tdCls} font-extrabold text-white">${s.pts}</td>
              ${fibaCells(s)}
            </tr>`).join('')}
          </tbody>
          <tfoot>
            <tr class="bg-surface text-white font-extrabold border-t-2 border-border-subtle">
              <td class="${tdCls} sticky left-0 z-[2] min-w-[42px] text-center bg-surface"></td>
              <td class="${tdCls} sticky left-[42px] z-[2] bg-surface shadow-[4px_0_10px_-4px_rgba(0,0,0,0.65)] font-sans text-left px-3 whitespace-nowrap">TEAM TOTAL</td>
              <td class="${tdCls}">—</td>
              <td class="${tdCls}">${awayTotalS.pts}</td>
              ${fibaCells(awayTotalS)}
            </tr>
            <tr class="bg-brand/15 text-blue-100 font-bold border-t border-border-subtle">
              <td class="${tdCls} sticky left-0 z-[2] min-w-[42px] text-center bg-surface"></td>
              <td class="${tdCls} sticky left-[42px] z-[2] bg-surface shadow-[4px_0_10px_-4px_rgba(0,0,0,0.65)] font-sans text-left px-3 whitespace-nowrap">PLAYER AVG (${awayActiveCount})</td>
              <td class="${tdCls}">—</td>
              <td class="${tdCls}">${(awayTotalS.pts / awayActiveCount).toFixed(1)}</td>
              ${avgCells(awayTotalS, awayActiveCount)}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  </div>` : `
  <!-- Opponent team stats fallback (when individual player rows are unavailable) -->
  <div class="p-4 sm:p-5 border border-border-subtle rounded-2xl bg-surface">
    <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
      <span class="text-sm font-extrabold text-white">${_escHtml(match.opponent)} — Team Stats</span>
      <span class="text-[11px] text-slate-400">${oppStored ? 'Manual input' : 'No data yet'}</span>
    </div>
    <div class="border border-border-subtle rounded-xl bg-elevated overflow-hidden">
      <div class="overflow-x-auto rounded-[10px] border border-border-subtle bg-surface">
        <table class="w-full border-collapse text-[11.5px] tabular-nums">
          <thead>${fibaHead(`<th class="${thCls} font-sans text-left px-3">Team</th>`)}</thead>
          <tbody>
            <tr class="text-rose-300">
              <td class="${tdCls} font-sans text-left px-3 font-bold text-rose-400 whitespace-nowrap">${_escHtml(match.opponent)}</td>
              <td class="${tdCls} font-extrabold text-white">${oppS.pts}</td>
              ${fibaCells(oppS)}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    ${!oppStored ? `<div class="mt-2 px-0.5 text-[11px] text-slate-400">
      Click <strong>Edit Stats</strong> → <strong>${_escHtml(match.opponent)}</strong> tab to enter opponent stats manually.
    </div>` : ''}
  </div>`}`;

  const mergedGsForChart = { ...(gsData || {}), shotChart: shotChartData };
  const diff = calcHomeScore - calcAwayScore;

  content.innerHTML = `
  <div class="flex flex-col gap-5">
  <section class="p-4 sm:px-5 sm:py-4 rounded-xl border border-border-subtle bg-gradient-to-br from-surface via-card to-surface">
    <div class="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
      <div>
        <div class="flex flex-wrap items-center gap-2">
          <span class="rounded-md bg-brand/20 border border-brand/40 text-brand-light text-[10px] font-extrabold tracking-wider uppercase px-2 py-0.5">YOUR STATS</span>
          <span class="text-xs font-extrabold tracking-wider uppercase text-slate-300">MATCH BOX SCORE</span>
          ${match.status === 'live' ? uiBadge('LIVE', { tone: 'danger' }) : ''}
        </div>
        <h1 class="mt-1 text-xl sm:text-2xl font-extrabold text-white tracking-tight">${_escHtml(homeDisplay)} vs ${_escHtml(match.opponent)}</h1>
        <div class="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
          <span class="font-semibold text-slate-200">${_escHtml(match.competition || '—')}</span>
          ${match.category ? `<span>•</span><span>${_escHtml(match.category)}</span>` : ''}
          <span>•</span>
          <span>${match.date?.split('T')[0] || '—'}</span>
          ${match.venue ? `<span>•</span><span>${_escHtml(match.venue)}</span>` : ''}
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-2 shrink-0">
        ${uiButton({ label: '← Matches', variant: 'secondary', size: 'sm', onclick: 'backToBoxScoreList()' })}
        <button type="button" class="inline-flex items-center justify-center font-medium transition-colors cursor-pointer px-2.5 py-1 text-xs gap-1.5 rounded-md bg-amber-court/15 text-amber-court border border-amber-court/30 hover:bg-amber-court/25" onclick="showManualStatsModal('${state.selectedMatchId}')">${iconEdit(13)} Edit Stats</button>
        ${uiButton({ label: 'CSV', variant: 'secondary', size: 'sm', onclick: 'exportBoxScoreCSV()' })}
      </div>
    </div>

    ${!scoreMatch && match.home_score !== null
      ? `<div class="mt-3 px-3 py-2 rounded-[10px] bg-amber-court/15 border border-amber-court/35 text-amber-court text-xs flex items-center gap-2">
          ${iconAlert(14)}
          <span>Stored score (${match.home_score}) differs from player-stat total (${calcHomeScore}). Player stats are used as the primary source.</span>
        </div>`
      : ''}

    <div class="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-3.5 mt-4 px-2.5 py-3.5 sm:px-5 sm:py-4 border border-border-subtle rounded-[14px] bg-elevated">
      <div class="min-w-0 text-center">
        <div class="inline-flex items-center justify-center gap-1.5 max-w-full mb-1.5">
          <span class="break-words text-xs font-extrabold tracking-wider uppercase ${awayWon ? 'text-slate-400' : 'text-brand-light'}">${_escHtml(homeDisplay)}</span>
          ${homeWon ? '<span class="inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[10px] font-extrabold tracking-wider bg-emerald-500/20 text-emerald-400 border border-emerald-500/35">WIN</span>' : ''}
        </div>
        <div class="font-mono text-4xl sm:text-[48px] font-extrabold tabular-nums leading-none ${awayWon ? 'text-slate-400' : 'text-white'}">${calcHomeScore}</div>
      </div>

      <div class="flex flex-col items-center gap-1 px-3 py-1.5 rounded-[10px] bg-surface/85 border border-border-subtle">
        <span class="text-slate-400 text-[11px] font-extrabold tracking-widest">${match.status === 'live' ? 'LIVE' : 'FINAL'}</span>
        <span class="text-slate-500 text-[10px] font-mono tabular-nums">${diff !== 0 ? `${diff > 0 ? '+' : ''}${diff} PTS` : 'VS'}</span>
      </div>

      <div class="min-w-0 text-center">
        <div class="inline-flex items-center justify-center gap-1.5 max-w-full mb-1.5">
          <span class="break-words text-xs font-extrabold tracking-wider uppercase ${homeWon ? 'text-slate-400' : 'text-rose-400'}">${_escHtml(match.opponent)}</span>
          ${awayWon ? '<span class="inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[10px] font-extrabold tracking-wider bg-emerald-500/20 text-emerald-400 border border-emerald-500/35">WIN</span>' : ''}
        </div>
        <div class="font-mono text-4xl sm:text-[48px] font-extrabold tabular-nums leading-none ${homeWon ? 'text-slate-400' : 'text-white'}">${calcAwayScore}</div>
      </div>
    </div>
  </section>

  <div class="inline-flex items-center gap-1.5 p-1 rounded-xl bg-surface border border-border-subtle self-start" role="tablist">
    <button type="button" class="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[9px] text-[12.5px] font-bold cursor-pointer transition-all border ${activeTab === 'boxscore' ? 'bg-brand/20 text-brand-light border-brand/45' : 'text-slate-400 bg-transparent border-transparent hover:text-slate-50 hover:bg-border-subtle/55'}" onclick="switchBoxScoreTab('boxscore')">
      ${iconStats(14)} Box Score
    </button>
    <button type="button" class="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[9px] text-[12.5px] font-bold cursor-pointer transition-all border ${activeTab === 'shotchart' ? 'bg-brand/20 text-brand-light border-brand/45' : 'text-slate-400 bg-transparent border-transparent hover:text-slate-50 hover:bg-border-subtle/55'}" onclick="switchBoxScoreTab('shotchart')">
      ${iconTarget(14)} Shot Chart${shotChartData.length ? ` <span class="font-mono text-[10.5px] px-1.5 py-0.5 rounded-full bg-brand/20 text-brand-light tabular-nums">${shotChartData.length}</span>` : ''}
    </button>
  </div>

  <div id="bs-tab-body">
    ${activeTab === 'shotchart'
      ? _renderMatchShotChart(mergedGsForChart, homeDisplay, match.opponent)
      : boxScoreTablesHtml}
  </div>
  </div>`;

  window._currentGsData = mergedGsForChart;
  window._currentGsTeams = { home: homeDisplay, away: match.opponent };
  if (activeTab === 'shotchart') _filterMatchShotChart();
}

async function switchBoxScoreTab(tab) {
  state.bsTab = tab;
  await renderBoxScore();
}

function _renderMatchShotChart(gsData, homeName, awayName) {
  const shots = gsData?.shotChart || [];
  if (!shots.length) {
    return `<div class="rounded-2xl border border-border-subtle bg-surface px-5 py-10 text-center flex flex-col items-center justify-center">
      <div class="mb-2 text-brand-light">${iconTarget(28)}</div>
      <div class="text-base font-bold text-slate-100">No Shooting Chart data</div>
      <div class="mt-1 text-[13px] text-slate-400">No shot data saved in the <strong>Shooting Chart</strong> tab for this match yet.</div>
      ${uiButton({ label: 'Reload Shots', icon: iconReset(13), variant: 'secondary', size: 'sm', className: 'mt-3.5', onclick: 'renderBoxScore()' })}
    </div>`;
  }

  const periods = [...new Set(shots.map(s => s.period))].sort((a, b) => a - b);
  const players = [...new Set(shots.map(s => s.playerName).filter(Boolean))].sort((a, b) => a.localeCompare(b));

  return `
  <div class="p-4 sm:p-5 rounded-2xl border border-border-subtle bg-surface">
    <div class="mb-3 flex flex-wrap items-center justify-between gap-2.5">
      <span class="inline-flex items-center gap-2 text-sm font-extrabold text-white">${iconTarget(16)} Shooting Chart</span>
      <div id="sc-summary-badges" class="flex flex-wrap gap-2 text-xs"></div>
    </div>

    <div class="mb-3.5 flex flex-wrap items-center gap-2">
      <select class="${UI_FIELD_CLS} !w-auto min-w-[150px] text-xs" id="sc-filter-team" onchange="_filterMatchShotChart()">
        <option value="all">All Teams</option>
        <option value="home">${_escHtml(homeName)}</option>
        <option value="away">${_escHtml(awayName)}</option>
      </select>
      <select class="${UI_FIELD_CLS} !w-auto min-w-[120px] text-xs" id="sc-filter-period" onchange="_filterMatchShotChart()">
        <option value="all">All Quarters</option>
        ${periods.map(p => `<option value="${p}">${p <= 4 ? 'Q' + p : 'OT' + (p - 4)}</option>`).join('')}
      </select>
      <select class="${UI_FIELD_CLS} !w-auto min-w-[120px] text-xs" id="sc-filter-result" onchange="_filterMatchShotChart()">
        <option value="all">Made &amp; Missed</option>
        <option value="made">Made Only</option>
        <option value="missed">Missed Only</option>
      </select>
      <select class="${UI_FIELD_CLS} !w-auto min-w-[170px] text-xs" id="sc-filter-player" onchange="_filterMatchShotChart()">
        <option value="all">All Players</option>
        ${players.map(pl => `<option value="${_escHtml(pl)}">${_escHtml(pl)}</option>`).join('')}
      </select>
    </div>

    <div class="relative w-full aspect-[1000/536] rounded-xl overflow-hidden border border-border-subtle bg-elevated" id="sc-court-container">
      <!-- Horizontal Full Basketball Court SVG (28m x 15m) -->
      <svg class="block w-full h-full" viewBox="0 0 1000 536" preserveAspectRatio="none">
        <rect x="0" y="0" width="1000" height="536" fill="#131c2e" />
        <rect x="10" y="10" width="980" height="516" fill="none" stroke="#334155" stroke-width="2" />
        <line x1="500" y1="10" x2="500" y2="526" stroke="#334155" stroke-width="2" />
        <circle cx="500" cy="268" r="64" fill="none" stroke="#334155" stroke-width="2" />
        <rect x="10" y="181" width="190" height="174" fill="rgba(59,130,246,0.06)" stroke="#334155" stroke-width="2" />
        <circle cx="200" cy="268" r="64" fill="none" stroke="#334155" stroke-width="2" />
        <path d="M 10 38 L 95 38 A 238 238 0 0 1 95 498 L 10 498" fill="none" stroke="#475569" stroke-width="2" />
        <circle cx="62" cy="268" r="8" fill="none" stroke="#f59e0b" stroke-width="2.5" />
        <line x1="48" y1="238" x2="48" y2="298" stroke="#94a3b8" stroke-width="3" />
        <rect x="800" y="181" width="190" height="174" fill="rgba(239,68,68,0.06)" stroke="#334155" stroke-width="2" />
        <circle cx="800" cy="268" r="64" fill="none" stroke="#334155" stroke-width="2" />
        <path d="M 990 38 L 905 38 A 238 238 0 0 0 905 498 L 990 498" fill="none" stroke="#475569" stroke-width="2" />
        <circle cx="938" cy="268" r="8" fill="none" stroke="#f59e0b" stroke-width="2.5" />
        <line x1="952" y1="238" x2="952" y2="298" stroke="#94a3b8" stroke-width="3" />
      </svg>
      <div id="sc-dots-layer" class="absolute inset-0 pointer-events-none"></div>
    </div>

    <div id="sc-hover-info" class="mt-2.5 text-xs text-slate-300 text-center min-h-[18px]">
      Hover or click a shot marker to view details.
    </div>
    <div class="mt-2 flex flex-wrap items-center justify-center gap-4 text-[11px] text-slate-400">
      <span class="inline-flex items-center gap-1.5"><span class="inline-block w-2.5 h-2.5 rounded-full bg-emerald-500"></span>${_escHtml(homeName)} Made</span>
      <span class="inline-flex items-center gap-1.5"><span class="inline-block w-2.5 h-2.5 rounded-full bg-red-500"></span>${_escHtml(homeName)} Missed</span>
      <span class="inline-flex items-center gap-1.5"><span class="inline-block w-2.5 h-2.5 rounded-full bg-blue-500"></span>${_escHtml(awayName)} Made</span>
      <span class="inline-flex items-center gap-1.5"><span class="inline-block w-2.5 h-2.5 rounded-full bg-amber-court"></span>${_escHtml(awayName)} Missed</span>
    </div>
  </div>`;
}

function _filterMatchShotChart() {
  const gsData = window._currentGsData;
  const layer = document.getElementById('sc-dots-layer');
  const badges = document.getElementById('sc-summary-badges');
  if (!gsData?.shotChart || !layer) return;

  const teamF = document.getElementById('sc-filter-team')?.value || 'all';
  const perF = document.getElementById('sc-filter-period')?.value || 'all';
  const resF = document.getElementById('sc-filter-result')?.value || 'all';
  const playerF = document.getElementById('sc-filter-player')?.value || 'all';

  const filtered = gsData.shotChart.filter(s => {
    if (teamF !== 'all' && s.side !== teamF) return false;
    if (perF !== 'all' && String(s.period) !== perF) return false;
    if (resF === 'made' && !s.made) return false;
    if (resF === 'missed' && s.made) return false;
    if (playerF !== 'all' && s.playerName !== playerF) return false;
    return true;
  });

  const madeCount = filtered.filter(s => s.made).length;
  const fgPct = filtered.length ? ((madeCount / filtered.length) * 100).toFixed(1) + '%' : '—';
  if (badges) {
    badges.innerHTML = `
      ${uiBadge(`Total: ${filtered.length}`, { tone: 'brand' })}
      ${uiBadge(`Made: ${madeCount}`, { tone: 'success' })}
      ${uiBadge(`Missed: ${filtered.length - madeCount}`, { tone: 'danger' })}
      ${uiBadge(`FG%: ${fgPct}`, { tone: 'neutral' })}`;
  }

  layer.innerHTML = filtered.map(s => {
    const label = `Q${s.period} · #${s.playerNo || '?'} ${s.playerName || ''} — ${s.shotDesc} (${s.made ? 'MADE' : 'MISSED'})`;
    const dotTone = s.side === 'home'
      ? (s.made ? 'bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.7)]' : 'bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.65)]')
      : (s.made ? 'bg-blue-500 shadow-[0_0_6px_rgba(59,130,246,0.7)]' : 'bg-amber-court shadow-[0_0_6px_rgba(245,158,11,0.65)]');
    return `<span class="absolute w-[11px] h-[11px] rounded-full -translate-x-1/2 -translate-y-1/2 pointer-events-auto cursor-pointer border-[1.5px] border-surface/90 transition-transform duration-100 hover:scale-150 hover:z-[5] ${dotTone}"
      style="top:${s.top}%;left:${s.left}%"
      title="${_escHtml(label)}"
      onmouseenter="document.getElementById('sc-hover-info').textContent=this.title"
      onclick="document.getElementById('sc-hover-info').textContent=this.title"></span>`;
  }).join('');
}

// Update player jersey number directly from Box Score (per match/roster)
async function setPlayerNumber(playerId, raw) {
  const player = await txGet('players', playerId);
  if (!player) return;
  const v = String(raw).trim();
  let num = null;
  if (v !== '') {
    num = Number(v);
    if (!Number.isInteger(num) || num < 0 || num > 99) {
      toast('Jersey number must be between 0 and 99.', 'error');
      await renderBoxScore();
      return;
    }
  }

  const matchId = state.selectedMatchId;
  if (matchId) {
    const [roster, allPlayers, gsData] = await Promise.all([
      txGetAll('match_rosters', 'match_id', matchId),
      txGetAll('players'),
      _getGsMatchData(matchId),
    ]);
    const rosterIds = roster.map(r => r.player_id);
    const rosterByPid = Object.fromEntries(roster.map(r => [r.player_id, r]));
    const gsHomeNumByName = _buildGsHomeNumberMap(gsData);
    const playerById = Object.fromEntries(allPlayers.map(p => [p.id, p]));

    if (num !== null) {
      const dupPid = rosterIds.find(pid => {
        if (pid === playerId) return false;
        const other = playerById[pid];
        if (!other) return false;
        const otherNum = _getMatchPlayerNumber(other, rosterByPid, gsHomeNumByName);
        return otherNum != null && otherNum !== '' && Number(otherNum) === num;
      });
      if (dupPid) {
        const dup = playerById[dupPid];
        toast(`Number ${num} is already assigned to ${dup?.name || 'another player'} in this match.`, 'error');
        await renderBoxScore();
        return;
      }
    }

    const existingRoster = rosterByPid[playerId];
    if (existingRoster) {
      await txPut('match_rosters', { ...existingRoster, number: num });
      await audit('match_roster', existingRoster.id, 'update', { match_id: matchId, player_id: playerId, number: num });
    } else {
      const newRoster = { id: uuid(), match_id: matchId, player_id: playerId, number: num, created_at: now() };
      await txPut('match_rosters', newRoster);
      await audit('match_roster', newRoster.id, 'create', { match_id: matchId, player_id: playerId, number: num });
    }
    await renderBoxScore();
    return;
  }

  // Safe fallback when no matchId is active (without global cross-team duplicate check)
  await txPut('players', { ...player, number: num, updated_at: now() });
  await audit('player', playerId, 'update', { number: num });
  await renderBoxScore();
}

async function backToBoxScoreList() {
  const saved = _loadSavedBoxScoreFilters();
  state.bsView = 'list';
  state.selectedMatchId = null;
  state.bsTab = 'boxscore';
  if (saved) Object.assign(state, saved);
  await navigate('boxscore');
  if (saved && !state.bsTeam && saved.bsTeam) {
    Object.assign(state, saved);
    await renderBoxScore();
  }
}

async function resetBoxScoreFilters() {
  state.bsYear = '';
  state.bsCompetition = '';
  state.bsLevel = '';
  state.bsAgeGroup = '';
  state.bsGender = '';
  state.bsTeam = '';
  setActiveTeam('');
  _clearSavedBoxScoreFilters();
  await renderBoxScore();
}

async function changeBoxScoreFilter(type, value) {
  if (type === 'year') state.bsYear = value;
  if (type === 'comp') state.bsCompetition = decodeURIComponent(value);
  if (type === 'level') {
    state.bsLevel = value;
    if (value !== 'Club') state.bsAgeGroup = '';
    state.bsGender = normalizeGenderForLevel(value, state.bsGender);
  }
  if (type === 'ageGroup') state.bsAgeGroup = value;
  if (type === 'gender') state.bsGender = value;
  if (type === 'team') state.bsTeam = setActiveTeam(value);
  _saveBoxScoreFilters();
  await renderBoxScore();
}

// Initial Box Score view: full filter bar + match list after selecting a team
async function renderBoxScoreList(allMatches) {
  syncActiveTeam('bsTeam');
  const savedFilters = _loadSavedBoxScoreFilters();
  if (savedFilters && !state.bsTeam && !state.bsCompetition && !state.bsYear && !state.bsLevel && !state.bsGender) {
    Object.assign(state, savedFilters);
  }
  const content = document.getElementById('content');
  document.getElementById('topbar-actions').innerHTML = '';
  const [teamName, { gsMap, metaByMatch }] = await Promise.all([
    getSetting('team_name', 'My Team'),
    loadMatchMetaMap(allMatches, getSetting),
  ]);
  const genderByMatch = Object.fromEntries(allMatches.map(m => [m.id, metaByMatch[m.id]?.gender || '']));
  const levelByMatch = Object.fromEntries(allMatches.map(m => [m.id, metaByMatch[m.id]?.level || m.level || '']));
  const ageByMatch = Object.fromEntries(allMatches.map(m => [m.id, metaByMatch[m.id]?.ageGroup || m.ageGroup || '']));
  const yearByMatch = Object.fromEntries(allMatches.map(m => [m.id, metaByMatch[m.id]?.year || '']));

  const filterRows = allMatches.flatMap(m => {
    const competition = metaByMatch[m.id]?.competition || m.competition || '';
    const base = { year: yearByMatch[m.id], competition, level: levelByMatch[m.id], gender: genderByMatch[m.id] };
    return [...new Set([m.home_team, m.opponent].filter(Boolean))].map(team => ({ ...base, team }));
  });
  const filterOptions = getFacetedFilterOptions(filterRows, {
    year: state.bsYear, competition: state.bsCompetition, level: state.bsLevel,
    gender: state.bsGender, team: state.bsTeam,
  });

  const compSet = new Set();
  const yearSet = new Set();
  for (const m of allMatches) {
    const competition = metaByMatch[m.id]?.competition || m.competition;
    if (competition) compSet.add(competition);
    if (yearByMatch[m.id]) yearSet.add(yearByMatch[m.id]);
  }
  const comps = filterOptions.competition.sort((a, b) => a.localeCompare(b));
  const years = filterOptions.year.sort((a, b) => b.localeCompare(a));

  if (state.bsYear && !yearSet.has(state.bsYear)) state.bsYear = '';
  if (state.bsCompetition && !compSet.has(state.bsCompetition)) state.bsCompetition = '';

  let scoped = allMatches;
  if (state.bsYear) scoped = scoped.filter(m => yearByMatch[m.id] === state.bsYear);
  if (state.bsCompetition) scoped = scoped.filter(m => (metaByMatch[m.id]?.competition || m.competition) === state.bsCompetition);
  if (state.bsLevel) scoped = scoped.filter(m => levelByMatch[m.id] === state.bsLevel);
  if (state.bsLevel === 'Club' && state.bsAgeGroup) scoped = scoped.filter(m => ageByMatch[m.id] === state.bsAgeGroup);
  if (state.bsGender) scoped = scoped.filter(m => genderByMatch[m.id] === state.bsGender);

  const teamSet = new Set(filterOptions.team);
  for (const m of scoped) {
    if (m.home_team) teamSet.add(m.home_team);
    if (m.opponent) teamSet.add(m.opponent);
  }
  const teams = [...teamSet].sort((a, b) => a.localeCompare(b));
  const availableLevels = filterOptions.level;
  const availableGenders = filterOptions.gender;
  if (state.bsTeam && !teamSet.has(state.bsTeam)) state.bsTeam = '';

  const list = state.bsTeam
    ? scoped.filter(m => m.home_team === state.bsTeam || m.opponent === state.bsTeam)
    : [];

  const hasActiveFilter = Boolean(state.bsYear || state.bsCompetition || state.bsLevel || state.bsAgeGroup || state.bsGender || state.bsTeam);

  const cards = list.map(m => {
    const gs = gsMap[m.id];
    const homeBox = gs?.homeBox || [];
    const awayBox = gs?.awayBox || [];
    const hs = homeBox.length ? _sumPlayerBoxes(homeBox.map(_normalizePlayerBox)).pts : m.home_score;
    const as = (m.opp_stats || awayBox.length)
      ? (m.opp_stats ? _normalizePlayerBox(m.opp_stats).pts : _sumPlayerBoxes(awayBox.map(_normalizePlayerBox)).pts)
      : m.away_score;
    const homeDisplay = m.home_team || teamName;
    const isHomeSelected = state.bsTeam === homeDisplay;
    const isAwaySelected = state.bsTeam === m.opponent;

    let resCode = '';
    if (hs != null && as != null && (isHomeSelected || isAwaySelected)) {
      const selScore = isHomeSelected ? hs : as;
      const oppScore = isHomeSelected ? as : hs;
      resCode = selScore > oppScore ? 'W' : (selScore < oppScore ? 'L' : 'D');
    }
    const resBadge = resCode
      ? `<span class="inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-md font-mono text-[10px] font-extrabold tracking-wider border ${resCode === 'W' ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/35' : resCode === 'L' ? 'bg-rose-500/15 text-rose-400 border-rose-500/35' : 'bg-slate-400/15 text-slate-300 border-slate-400/30'}">${resCode}</span>`
      : '';

    const win = hs != null && as != null ? (hs > as ? 'home' : as > hs ? 'away' : '') : '';
    const sc = (v, side) => `<span class="${win && win !== side ? 'text-slate-500' : 'text-white'}">${v ?? '—'}</span>`;
    return `<div class="cursor-pointer bg-elevated border border-border-subtle rounded-[14px] px-4 py-3.5 transition-all duration-150 hover:border-brand/60 hover:bg-elevated/90 hover:-translate-y-0.5" onclick="openBoxScore('${m.id}')">
      <div class="flex justify-between items-center gap-2 text-xs text-slate-400">
        <span>${m.date ? m.date.split('T')[0] : '—'}${m.venue ? ' · ' + _escHtml(m.venue) : ''}</span>
        <span class="inline-flex items-center gap-1.5">
          ${resBadge}
          ${m.status === 'live' ? uiBadge('LIVE', { tone: 'danger' }) : (m.competition ? `<span class="text-slate-300 font-semibold">${_escHtml(m.competition)}</span>` : '')}
        </span>
      </div>
      <div class="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 mt-2">
        <div class="text-right font-bold text-sm ${isHomeSelected ? 'text-brand-light' : 'text-slate-300'}">${_escHtml(homeDisplay)}</div>
        <div class="font-mono text-2xl font-extrabold tabular-nums whitespace-nowrap">${sc(hs, 'home')} <span class="text-slate-500 font-medium">–</span> ${sc(as, 'away')}</div>
        <div class="text-left font-bold text-sm ${isAwaySelected ? 'text-rose-400' : 'text-slate-300'}">${_escHtml(m.opponent)}</div>
      </div>
    </div>`;
  }).join('');

  const filterColumnsClass = state.bsLevel === 'Club'
    ? 'mt-4 pt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-2.5 sm:gap-3 border-t border-border-subtle/80'
    : 'mt-4 pt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-5 gap-2.5 sm:gap-3 border-t border-border-subtle/80';
  content.innerHTML = `
    <div class="flex flex-col gap-5">
      <section class="p-4 sm:px-6 sm:py-5 rounded-2xl border border-border-subtle bg-gradient-to-br from-surface via-card to-surface shadow-xl">
        <div class="flex flex-wrap items-start justify-between gap-2.5">
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <span class="rounded-md bg-brand/20 border border-brand/40 text-brand-light text-[10px] font-extrabold tracking-wider uppercase px-2 py-0.5">YOUR STATS</span>
              <span class="text-xs font-extrabold tracking-wider uppercase text-slate-300">BOX SCORE</span>
            </div>
            <h1 class="mt-1.5 text-2xl sm:text-3xl font-extrabold text-white tracking-tight">Match Box Score</h1>
            <div class="mt-1 text-xs text-slate-400">${state.bsTeam ? `${_escHtml(state.bsTeam)} · ${list.length} ${list.length === 1 ? 'match' : 'matches'}` : 'Filter matches by season, competition, level, gender &amp; team'}</div>
          </div>
          ${hasActiveFilter ? uiButton({ label: 'Reset Filters', icon: iconReset(13), variant: 'secondary', size: 'sm', onclick: 'resetBoxScoreFilters()' }) : ''}
        </div>
        <div class="${filterColumnsClass}">
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Year</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="changeBoxScoreFilter('year', this.value)">
          <option value="">All Years</option>
          ${years.map(y => `<option value="${y}" ${state.bsYear === y ? 'selected' : ''}>${y}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Competition</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="changeBoxScoreFilter('comp', this.value)">
          <option value="">All Competitions</option>
          ${comps.map(c => `<option value="${encodeURIComponent(c)}" ${state.bsCompetition === c ? 'selected' : ''}>${_escHtml(c)}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Level</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="changeBoxScoreFilter('level', this.value)">
          <option value="">All Levels</option>
          ${availableLevels.map(lv => `<option value="${lv}" ${state.bsLevel === lv ? 'selected' : ''}>${lv}</option>`).join('')}
          </select>
        </label>
        ${state.bsLevel === 'Club' ? `
          <label class="flex flex-col gap-1.5">
            <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Age Group</span>
            <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="changeBoxScoreFilter('ageGroup', this.value)">
            <option value="">U8–U18</option>
            ${BSM_CLUB_AGES.map(a => `<option value="${a}" ${state.bsAgeGroup === a ? 'selected' : ''}>${a}</option>`).join('')}
            </select>
          </label>
        ` : ''}
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Gender</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="changeBoxScoreFilter('gender', this.value)">
          <option value="">All Genders</option>
          ${availableGenders.map(g => `<option value="${_escHtml(g)}" ${state.bsGender === g ? 'selected' : ''}>${g === 'Putra' ? 'Men' : g === 'Putri' ? 'Women' : _escHtml(g)}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-brand-light">Team</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" onchange="changeBoxScoreFilter('team', this.value)">
          <option value="" ${!state.bsTeam ? 'selected' : ''}>— Select Team —</option>
          ${teams.map(t => `<option value="${_escHtml(t)}" ${state.bsTeam === t ? 'selected' : ''}>${_escHtml(t)}</option>`).join('')}
          </select>
        </label>
      </div>
      </section>
    ${!state.bsTeam ? `
      <section class="px-6 py-11 rounded-2xl border border-border-subtle bg-surface text-center flex flex-col items-center justify-center">
        <div class="mb-2 text-brand-light">${iconStats(28)}</div>
        <div class="text-base font-bold text-slate-100">Select a Team First</div>
        <div class="mt-1 text-[13px] text-slate-400">Choose a team from the filter above to view match box scores.</div>
      </section>
    ` : (list.length
      ? `<div class="flex flex-col gap-2.5">${cards}</div>`
      : `<section class="px-6 py-11 rounded-2xl border border-border-subtle bg-surface text-center"><div class="text-base font-bold text-slate-100">No matches match the selected filters</div></section>`)}
  </div>`;
}

async function changeBoxScoreMatch(id) {
  _saveBoxScoreFilters();
  state.selectedMatchId = id;
  state.bsView = 'detail';
  state.bsTab = 'boxscore';
  await navigate('boxscore');
}

async function exportBoxScoreCSV() {
  if (!state.selectedMatchId) return;
  const [match, players, roster, pmStats, gsData] = await Promise.all([
    txGet('matches', state.selectedMatchId),
    txGetAll('players'),
    txGetAll('match_rosters', 'match_id', state.selectedMatchId),
    txGetAll('player_match_stats', 'match_id', state.selectedMatchId),
    _getGsMatchData(state.selectedMatchId),
  ]);
  const pmMap = Object.fromEntries(pmStats.map(s => [s.player_id, s]));
  const rosterByPid = Object.fromEntries(roster.map(r => [r.player_id, r]));
  const gsHomeNumByName = _buildGsHomeNumberMap(gsData);
  const gsRowByName = Object.fromEntries(
    (gsData?.homeBox || []).map(r => [String(r.name || '').trim().toLowerCase(), r]),
  );
  const rosterIds = roster.length
    ? [...new Set(roster.map(r => r.player_id).filter(Boolean))]
    : [...new Set(pmStats.map(s => s.player_id).filter(Boolean))];

  const numOf = pid => {
    const p = players.find(pl => pl.id === pid);
    const n = _getMatchPlayerNumber(p, rosterByPid, gsHomeNumByName);
    return (n == null || n === '') ? Infinity : Number(n);
  };
  rosterIds.sort((a, b) => numOf(a) - numOf(b));
  const pg = (m, a) => a > 0 ? (m / a * 100).toFixed(1) : '';
  const rows = [['Number', 'Name', 'MIN', 'PTS', 'FGA', 'FGM', 'FG%', '2PT M', '2PT A', '2PT%', '3PT M', '3PT A', '3PT%', 'FT A', 'FT M', 'FT%', 'ORB', 'DRB', 'REB', 'AST', 'TO', 'STL', 'BLK', 'PF', 'EFF']];

  if (rosterIds.length) {
    for (const pid of rosterIds) {
      const p = players.find(pl => pl.id === pid);
      if (!p) continue;
      const matchNum = _getMatchPlayerNumber(p, rosterByPid, gsHomeNumByName);
      const gsRow = gsRowByName[String(p.name || '').trim().toLowerCase()];
      const pms = pmMap[pid] || null;
      const s = _normalizePlayerBox(gsRow || pms || {});
      const rawMin = pms?.minutes ?? gsRow?.minutes;
      const min = (rawMin == null || rawMin === '' || isNaN(Number(rawMin))) ? '' :
        (() => { const t = Math.round(Number(rawMin) * 60); return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); })();
      rows.push([matchNum ?? '', p.name, min,
      s.pts, s.fga, s.fgm, pg(s.fgm, s.fga),
      s.pm2, s.pa2, pg(s.pm2, s.pa2),
      s.pm3, s.pa3, pg(s.pm3, s.pa3),
      s.fta, s.ftm, pg(s.ftm, s.fta),
      s.orb, s.drb, s.trb,
      s.ast, s.tov, s.stl, s.blk, s.pf,
      (s.pts + s.trb + s.ast + s.stl + s.blk) - (s.fga - s.fgm) - (s.fta - s.ftm) - s.tov]);
    }
  } else if (gsData?.homeBox?.length) {
    for (const row of gsData.homeBox) {
      const s = _normalizePlayerBox(row);
      const min = row.minsText || ((row.minutes == null || row.minutes === '' || isNaN(Number(row.minutes))) ? '' :
        (() => { const t = Math.round(Number(row.minutes) * 60); return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); })());
      rows.push([row.number ?? '', row.name || '', min,
      s.pts, s.fga, s.fgm, pg(s.fgm, s.fga),
      s.pm2, s.pa2, pg(s.pm2, s.pa2),
      s.pm3, s.pa3, pg(s.pm3, s.pa3),
      s.fta, s.ftm, pg(s.ftm, s.fta),
      s.orb, s.drb, s.trb,
      s.ast, s.tov, s.stl, s.blk, s.pf,
      (s.pts + s.trb + s.ast + s.stl + s.blk) - (s.fga - s.fgm) - (s.fta - s.ftm) - s.tov]);
    }
  }

  // Append opponent row if available (manual opp_stats first, GS box fallback)
  const awayBox = gsData?.awayBox || [];
  const opp = match.opp_stats
    ? _normalizePlayerBox(match.opp_stats)
    : (awayBox.length ? _sumPlayerBoxes(awayBox.map(_normalizePlayerBox)) : null);
  if (opp) {
    rows.push([]);
    rows.push(['', 'OPPONENT', '', opp.pts, opp.fga, opp.fgm, pg(opp.fgm, opp.fga),
      opp.pm2, opp.pa2, pg(opp.pm2, opp.pa2), opp.pm3, opp.pa3, pg(opp.pm3, opp.pa3),
      opp.fta, opp.ftm, pg(opp.ftm, opp.fta),
      opp.orb, opp.drb, opp.trb,
      opp.ast, opp.tov, opp.stl, opp.blk, opp.pf,
      (opp.pts + opp.trb + opp.ast + opp.stl + opp.blk) - (opp.fga - opp.fgm) - (opp.fta - opp.ftm) - opp.tov]);
  }

  const csv = rows.map(r => r.join(',')).join('\n');
  downloadFile(`boxscore_${match?.opponent || 'match'}_${match?.date?.split('T')[0] || ''}.csv`, csv, 'text/csv');
  toast('CSV exported', 'success');
}

Object.assign(window, {
  renderBoxScore,
  switchBoxScoreTab,
  _renderMatchShotChart,
  _filterMatchShotChart,
  setPlayerNumber,
  backToBoxScoreList,
  resetBoxScoreFilters,
  changeBoxScoreFilter,
  renderBoxScoreList,
  changeBoxScoreMatch,
  exportBoxScoreCSV,
});
export { renderBoxScore };
