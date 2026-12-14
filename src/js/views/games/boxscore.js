import * as dbMod from '../../core/db.js';
import { getMatchFilterMetadata } from '../../core/db.js';
import { loadMatchMetaMap } from '../../core/match-utils.js';
import { getFacetedFilterOptions } from '../../core/filter-options.js';
import { setActiveTeam, syncActiveTeam } from '../../core/active-team.js';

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

function ensureBoxScoreStyles() {
  if (document.getElementById('ys-bs-page-css')) return;
  if (!document.head || !document.createElement) return;
  const style = document.createElement('style');
  style.id = 'ys-bs-page-css';
  style.textContent = `
    .ys-bs-list-page, .ys-bs-detail-page { display: flex; flex-direction: column; gap: 16px; }
    .ys-bs-hero {
      padding: 22px 24px;
      background:
        radial-gradient(circle at 92% 8%, rgba(59, 130, 246, 0.15), transparent 42%),
        linear-gradient(165deg, #0b1120 0%, #0e1629 60%, #090e1c 100%);
    }
    .ys-bs-filter-grid { margin-top: 16px; padding-top: 16px; gap: 12px; }
    .ys-bs-filter-grid select { height: 36px; padding: 0 12px; font-size: 13px; border-radius: 10px; }
    .ys-bs-empty { padding: 44px 24px; }
    .ys-bs-match-list { display: flex; flex-direction: column; gap: 10px; }
    .ys-bs-match-card {
      margin-bottom: 0 !important;
      cursor: pointer;
      background: #131c31;
      border: 1px solid #1e293b;
      border-radius: 14px;
      transition: transform .15s ease, border-color .15s ease, background-color .15s ease;
    }
    .ys-bs-match-card:hover {
      border-color: rgba(59, 130, 246, 0.55);
      background: #162038;
      transform: translateY(-1px);
    }
    .ys-bs-res-badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 22px;
      height: 20px;
      padding: 0 6px;
      border-radius: 6px;
      font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace;
      font-size: 10px;
      font-weight: 800;
      letter-spacing: .04em;
    }
    .ys-bs-res-w { background: rgba(16, 185, 129, 0.18); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.35); }
    .ys-bs-res-l { background: rgba(244, 63, 94, 0.16); color: #fb7185; border: 1px solid rgba(244, 63, 94, 0.35); }
    .ys-bs-res-d { background: rgba(148, 163, 184, 0.16); color: #cbd5e1; border: 1px solid rgba(148, 163, 184, 0.3); }

    /* Score Banner */
    .ys-bs-score {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
      align-items: center;
      gap: 14px;
      margin-top: 18px;
      padding: 18px 20px;
      border: 1px solid #1e293b;
      border-radius: 14px;
      background: #131c31;
    }
    .ys-bs-score-side { min-width: 0; text-align: center; }
    .ys-bs-score-team-wrap {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      max-width: 100%;
      margin-bottom: 6px;
    }
    .ys-bs-score-team {
      overflow-wrap: anywhere;
      font-size: 12px;
      font-weight: 800;
      letter-spacing: .04em;
      text-transform: uppercase;
    }
    .ys-bs-win-pill {
      display: inline-flex;
      align-items: center;
      padding: 1px 6px;
      border-radius: 5px;
      font-size: 10px;
      font-weight: 800;
      letter-spacing: .05em;
      background: rgba(16, 185, 129, 0.18);
      color: #34d399;
      border: 1px solid rgba(16, 185, 129, 0.35);
    }
    .ys-bs-score-value {
      font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace;
      font-size: clamp(38px, 6vw, 52px);
      font-weight: 800;
      font-variant-numeric: tabular-nums;
      line-height: 1;
    }
    .ys-bs-score-center {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      padding: 6px 12px;
      border-radius: 10px;
      background: rgba(15, 23, 42, 0.85);
      border: 1px solid #1e293b;
    }

    /* Segmented Tabs */
    .ys-bs-tabs {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px;
      border-radius: 12px;
      background: #0b1120;
      border: 1px solid #1e293b;
      align-self: flex-start;
    }
    .ys-bs-tab-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 7px 14px;
      border-radius: 9px;
      font-size: 12.5px;
      font-weight: 700;
      color: #94a3b8;
      background: transparent;
      border: 1px solid transparent;
      cursor: pointer;
      transition: all .15s ease;
    }
    .ys-bs-tab-btn:hover { color: #f8fafc; background: rgba(30, 41, 59, 0.55); }
    .ys-bs-tab-btn.active {
      color: #93c5fd;
      background: rgba(37, 99, 235, 0.18);
      border-color: rgba(59, 130, 246, 0.45);
    }

    /* Section Cards */
    .ys-bs-detail-page > #bs-tab-body > .card,
    .ys-bs-detail-page > #bs-tab-body > .ys-bs-section {
      margin-bottom: 0 !important;
      padding: 20px 22px;
      border: 1px solid #1e293b;
      border-radius: 16px;
      background: #0b1120;
    }
    .ys-bs-detail-page > .tab-bar { margin-bottom: 0; }

    /* Table Styling (matching Export Preview) */
    .ys-bs-table-shell {
      border: 1px solid #1e293b;
      border-radius: 12px;
      background: #131c31;
      overflow: hidden;
    }
    .ys-bs-table-shell .tbl-wrap {
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
    }
    .ys-bs-table-shell .bs-tbl {
      width: 100%;
      border-collapse: collapse;
      font-size: 11.5px;
      font-variant-numeric: tabular-nums;
    }
    .ys-bs-table-shell .bs-tbl thead tr {
      background: rgba(15, 23, 42, 0.85);
      border-bottom: 1px solid #1e293b;
      color: #94a3b8;
    }
    .ys-bs-table-shell .bs-tbl th {
      padding: 9px 8px;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: .04em;
      text-transform: uppercase;
      white-space: nowrap;
      border-right: 1px solid rgba(30, 41, 59, 0.9);
    }
    .ys-bs-table-shell .bs-tbl td {
      padding: 8px;
      border-right: 1px solid rgba(30, 41, 59, 0.85);
      border-bottom: 1px solid rgba(30, 41, 59, 0.7);
      font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace;
    }
    .ys-bs-table-shell .bs-tbl th:last-child,
    .ys-bs-table-shell .bs-tbl td:last-child {
      border-right: none;
    }
    .ys-bs-table-shell .bs-tbl tbody tr:nth-child(even) {
      background: rgba(15, 23, 42, 0.35);
    }
    .ys-bs-table-shell .bs-tbl tbody tr:hover {
      background: rgba(59, 130, 246, 0.08);
    }
    .ys-bs-table-shell .bs-tbl td.col-name,
    .ys-bs-table-shell .bs-tbl th.col-name {
      font-family: 'Inter', system-ui, -apple-system, sans-serif;
      text-align: left;
      padding-left: 12px;
      padding-right: 12px;
    }

    /* Sticky # & Player columns on mobile */
    .ys-bs-table-shell .bs-tbl .sticky-col-no {
      position: sticky;
      left: 0;
      z-index: 2;
      background: #131c31;
      min-width: 42px;
      text-align: center;
    }
    .ys-bs-table-shell .bs-tbl .sticky-col-name {
      position: sticky;
      left: 42px;
      z-index: 2;
      background: #131c31;
      box-shadow: 4px 0 10px -4px rgba(0, 0, 0, 0.65);
    }
    .ys-bs-table-shell .bs-tbl thead .sticky-col-no,
    .ys-bs-table-shell .bs-tbl thead .sticky-col-name {
      background: #0f172a;
      z-index: 3;
    }
    .ys-bs-table-shell .bs-tbl tfoot .sticky-col-no,
    .ys-bs-table-shell .bs-tbl tfoot .sticky-col-name {
      background: #0f172a;
    }

    /* Seamless Jersey Number Input */
    .ys-bs-table-shell .bs-num-input {
      width: 34px;
      height: 24px;
      text-align: center;
      font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace;
      font-size: 11px;
      font-weight: 600;
      color: #94a3b8;
      background: transparent;
      border: 1px solid transparent;
      border-radius: 6px;
      padding: 0 2px;
      transition: all .15s ease;
    }
    .ys-bs-table-shell .bs-num-input:hover {
      border-color: #334155;
      background: rgba(15, 23, 42, 0.7);
      color: #f8fafc;
    }
    .ys-bs-table-shell .bs-num-input:focus {
      outline: none;
      border-color: #3b82f6;
      background: #0f172a;
      color: #ffffff;
    }

    /* Footer Summary Rows */
    .ys-bs-table-shell .bs-tbl tfoot tr.ys-row-total {
      background: #0f172a;
      color: #ffffff;
      font-weight: 800;
      border-top: 2px solid #334155;
    }
    .ys-bs-table-shell .bs-tbl tfoot tr.ys-row-avg {
      background: rgba(23, 37, 84, 0.45);
      color: #dbeafe;
      font-weight: 700;
      border-top: 1px solid #1e293b;
    }

    /* Shot Chart Court */
    .sc-court-wrap {
      position: relative;
      width: 100%;
      aspect-ratio: 1000 / 536;
      border-radius: 12px;
      overflow: hidden;
      border: 1px solid #1e293b;
      background: #131c2e;
    }
    .sc-court-svg {
      display: block;
      width: 100%;
      height: 100%;
    }
    #sc-dots-layer {
      position: absolute;
      inset: 0;
      pointer-events: none;
    }
    .sc-dot {
      position: absolute;
      width: 11px;
      height: 11px;
      border-radius: 9999px;
      transform: translate(-50%, -50%);
      pointer-events: auto;
      cursor: pointer;
      border: 1.5px solid rgba(15, 23, 42, 0.9);
      transition: transform .12s ease;
    }
    .sc-dot:hover {
      transform: translate(-50%, -50%) scale(1.45);
      z-index: 5;
    }
    .sc-dot.home.made { background: #10b981; box-shadow: 0 0 6px rgba(16, 185, 129, 0.7); }
    .sc-dot.home.missed { background: #ef4444; box-shadow: 0 0 6px rgba(239, 68, 68, 0.65); }
    .sc-dot.away.made { background: #3b82f6; box-shadow: 0 0 6px rgba(59, 130, 246, 0.7); }
    .sc-dot.away.missed { background: #f59e0b; box-shadow: 0 0 6px rgba(245, 158, 11, 0.65); }

    @media (max-width: 640px) {
      .ys-bs-hero, .ys-bs-detail-page > #bs-tab-body > .card,
      .ys-bs-detail-page > #bs-tab-body > .ys-bs-section { padding: 16px; }
      .ys-bs-filter-grid { gap: 10px; }
      .ys-bs-score { gap: 8px; padding: 14px 10px; }
      .ys-bs-score-value { font-size: 36px; }
    }
  `;
  document.head.append(style);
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
        if (typeof val === 'function' && /shot/i.test(key) && !/render|filter|chart|clear|delete|save|put|upsert/i.test(key)) {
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
  ensureBoxScoreStyles();
  const content = document.getElementById('content');
  const actionsEl = document.getElementById('topbar-actions');

  const matches = await txGetAll('matches');
  const completedMatches = matches.filter(m => m.status === 'completed' || m.status === 'live' || m.status === 'archived');
  completedMatches.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

  if (!completedMatches.length) {
    content.innerHTML = `<div class="ys-bs-list-page"><section class="ys-bs-empty rounded-2xl border border-slate-800 bg-[#0b1120] text-center"><div class="empty-state-icon">📊</div><div class="empty-state-title">No completed matches</div></section></div>`;
    return;
  }

  const match = state.bsView === 'detail' && state.selectedMatchId ? await txGet('matches', state.selectedMatchId) : null;
  if (!match) {
    state.bsView = 'list';
    await renderBoxScoreList(completedMatches);
    return;
  }

  actionsEl.innerHTML = `
    <button class="btn btn-secondary btn-sm" onclick="backToBoxScoreList()">← Matches</button>
    <button class="btn btn-sm" style="background:rgba(245,158,11,.15);color:#fbbf24;border:1px solid rgba(245,158,11,.3)" onclick="showManualStatsModal('${state.selectedMatchId}')">📝 Edit Stats</button>
    <button class="btn btn-secondary btn-sm" onclick="exportBoxScoreCSV()">CSV</button>`;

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
  const fibaCells = s => `
    <td class="td-num">${s.fga}</td><td class="td-num">${s.fgm}</td><td class="td-num" style="color:#60a5fa">${pct(s.fgm, s.fga)}</td>
    <td class="td-num">${s.pm2}</td><td class="td-num">${s.pa2}</td><td class="td-num">${pct(s.pm2, s.pa2)}</td>
    <td class="td-num">${s.pm3}</td><td class="td-num">${s.pa3}</td><td class="td-num">${pct(s.pm3, s.pa3)}</td>
    <td class="td-num">${s.fta}</td><td class="td-num">${s.ftm}</td><td class="td-num">${pct(s.ftm, s.fta)}</td>
    <td class="td-num">${s.orb}</td><td class="td-num">${s.drb}</td><td class="td-num" style="font-weight:700;color:#f8fafc">${s.trb}</td>
    <td class="td-num">${s.ast}</td>
    <td class="td-num" style="color:#fb7185">${s.tov}</td>
    <td class="td-num">${s.stl}</td><td class="td-num">${s.blk}</td>
    <td class="td-num" style="color:#fbbf24">${s.pf}</td>
    <td class="td-num" style="font-weight:800;color:${effOf(s) >= 0 ? '#34d399' : '#fb7185'}">${effOf(s)}</td>`;
  const fibaHead = (first) => `
    <tr>
      ${first}
      <th>PTS</th>
      <th>FGA</th><th>FGM</th><th>FG%</th>
      <th>2PT M</th><th>2PT A</th><th>2PT%</th>
      <th>3PT M</th><th>3PT A</th><th>3PT%</th>
      <th>FT A</th><th>FT M</th><th>FT%</th>
      <th>ORB</th><th>DRB</th><th>REB</th>
      <th>AST</th><th>TO</th><th>STL</th><th>BLK</th><th>PF</th><th>EFF</th>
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
    <td class="td-num">${(s.fga / div).toFixed(1)}</td><td class="td-num">${(s.fgm / div).toFixed(1)}</td><td class="td-num" style="color:#60a5fa">${pct(s.fgm, s.fga)}</td>
    <td class="td-num">${(s.pm2 / div).toFixed(1)}</td><td class="td-num">${(s.pa2 / div).toFixed(1)}</td><td class="td-num">${pct(s.pm2, s.pa2)}</td>
    <td class="td-num">${(s.pm3 / div).toFixed(1)}</td><td class="td-num">${(s.pa3 / div).toFixed(1)}</td><td class="td-num">${pct(s.pm3, s.pa3)}</td>
    <td class="td-num">${(s.fta / div).toFixed(1)}</td><td class="td-num">${(s.ftm / div).toFixed(1)}</td><td class="td-num">${pct(s.ftm, s.fta)}</td>
    <td class="td-num">${(s.orb / div).toFixed(1)}</td><td class="td-num">${(s.drb / div).toFixed(1)}</td><td class="td-num">${(s.trb / div).toFixed(1)}</td>
    <td class="td-num">${(s.ast / div).toFixed(1)}</td>
    <td class="td-num">${(s.tov / div).toFixed(1)}</td>
    <td class="td-num">${(s.stl / div).toFixed(1)}</td><td class="td-num">${(s.blk / div).toFixed(1)}</td>
    <td class="td-num">${(s.pf / div).toFixed(1)}</td>
    <td class="td-num" style="color:#34d399">${(effOf(s) / div).toFixed(1)}</td>`;

  const activeTab = state.bsTab === 'shotchart' ? 'shotchart' : 'boxscore';

  const boxScoreTablesHtml = `
  <!-- Home player box score (FIBA layout) -->
  <div class="card" style="margin-bottom:14px">
    <div class="card-header">
      <span class="card-title">${_escHtml(homeDisplay)}</span>
      <span style="font-size:11px;color:#94a3b8">${playerStats.length} players · sorted by jersey #</span>
    </div>
    <div class="ys-bs-table-shell">
      <div class="tbl-wrap">
        <table class="bs-tbl">
          <thead>${fibaHead('<th class="sticky-col-no">#</th><th class="col-name sticky-col-name">Player</th><th>MIN</th>')}</thead>
          <tbody>
            ${playerStats.map(({ p, matchNumber, stats: s, minutes, minsText, editableNumber }) => `<tr>
              <td class="sticky-col-no">${editableNumber
      ? `<input class="bs-num-input" type="number" inputmode="numeric" min="0" max="99" step="1"
                    value="${matchNumber ?? ''}" placeholder="#" title="Input nomor punggung"
                    onchange="setPlayerNumber('${p.id}', this.value)">`
      : `<span style="color:#94a3b8;font-weight:600">${matchNumber ?? '—'}</span>`}</td>
              <td class="col-name sticky-col-name" style="font-weight:600;color:#f8fafc;white-space:nowrap">${_escHtml(p.name)}</td>
              <td class="td-num" style="color:#94a3b8">${minsText || minFmt(minutes)}</td>
              <td class="td-num" style="font-weight:800;color:#ffffff">${s.pts}</td>
              ${fibaCells(s)}
            </tr>`).join('')}
          </tbody>
          <tfoot>
            <tr class="ys-row-total">
              <td class="sticky-col-no"></td>
              <td class="col-name sticky-col-name">TEAM TOTAL</td>
              <td class="td-num">—</td>
              <td class="td-num">${ts.pts}</td>
              ${fibaCells(ts)}
            </tr>
            <tr class="ys-row-avg">
              <td class="sticky-col-no"></td>
              <td class="col-name sticky-col-name">PLAYER AVG (${activeCount})</td>
              <td class="td-num">—</td>
              <td class="td-num">${(ts.pts / activeCount).toFixed(1)}</td>
              ${avgCells(ts, activeCount)}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  </div>

  ${awayNormalizedList.length ? `
  <!-- Opponent player box score (matching top layout) -->
  <div class="card" style="margin-bottom:14px">
    <div class="card-header">
      <span class="card-title">${_escHtml(match.opponent)}</span>
      <span style="font-size:11px;color:#94a3b8">${awayNormalizedList.length} players · sorted by jersey #</span>
    </div>
    <div class="ys-bs-table-shell">
      <div class="tbl-wrap">
        <table class="bs-tbl">
          <thead>${fibaHead('<th class="sticky-col-no">#</th><th class="col-name sticky-col-name">Player</th><th>MIN</th>')}</thead>
          <tbody>
            ${awayNormalizedList.map(({ ap, s }) => `<tr>
              <td class="td-num sticky-col-no" style="color:#94a3b8;font-weight:600">${ap.number ?? '—'}</td>
              <td class="col-name sticky-col-name" style="font-weight:600;color:#f8fafc;white-space:nowrap">${_escHtml(ap.name)}</td>
              <td class="td-num" style="color:#94a3b8">${ap.minsText || minFmt(ap.minutes)}</td>
              <td class="td-num" style="font-weight:800;color:#ffffff">${s.pts}</td>
              ${fibaCells(s)}
            </tr>`).join('')}
          </tbody>
          <tfoot>
            <tr class="ys-row-total">
              <td class="sticky-col-no"></td>
              <td class="col-name sticky-col-name">TEAM TOTAL</td>
              <td class="td-num">—</td>
              <td class="td-num">${awayTotalS.pts}</td>
              ${fibaCells(awayTotalS)}
            </tr>
            <tr class="ys-row-avg">
              <td class="sticky-col-no"></td>
              <td class="col-name sticky-col-name">PLAYER AVG (${awayActiveCount})</td>
              <td class="td-num">—</td>
              <td class="td-num">${(awayTotalS.pts / awayActiveCount).toFixed(1)}</td>
              ${avgCells(awayTotalS, awayActiveCount)}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  </div>` : `
  <!-- Opponent team stats fallback (when individual player rows are unavailable) -->
  <div class="card" style="margin-bottom:14px">
    <div class="card-header">
      <span class="card-title">⚡ ${_escHtml(match.opponent)} — Team Stats</span>
      <span style="font-size:11px;color:#94a3b8">${oppStored ? 'Manual input' : 'Belum ada data'}</span>
    </div>
    <div class="ys-bs-table-shell">
      <div class="tbl-wrap">
        <table class="bs-tbl">
          <thead>${fibaHead('<th class="col-name">Team</th>')}</thead>
          <tbody>
            <tr style="color:#fda4af">
              <td class="col-name" style="font-weight:700;color:#fb7185;white-space:nowrap">${_escHtml(match.opponent)}</td>
              <td class="td-num" style="font-weight:800;color:#ffffff">${oppS.pts}</td>
              ${fibaCells(oppS)}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    ${!oppStored ? `<div style="font-size:11px;color:#94a3b8;margin-top:8px;padding:0 2px">
      💡 Klik <strong>📝 Edit Stats</strong> → tab <strong>⚡ ${_escHtml(match.opponent)}</strong> untuk input statistik lawan secara manual.
    </div>` : ''}
  </div>`}`;

  const mergedGsForChart = { ...(gsData || {}), shotChart: shotChartData };
  const diff = calcHomeScore - calcAwayScore;

  content.innerHTML = `
  <div class="ys-bs-detail-page">
  <section class="ys-bs-hero rounded-2xl border border-slate-800 shadow-xl">
    <div class="flex flex-wrap items-center gap-2">
      <span class="rounded-md bg-blue-600/20 border border-blue-500/40 text-blue-400 text-[10px] font-extrabold tracking-wider uppercase" style="padding:2px 8px">YOUR STATS</span>
      <span class="text-xs font-extrabold tracking-wider uppercase text-slate-300">MATCH BOX SCORE</span>
      ${match.status === 'live' ? '<span class="badge badge-red">LIVE</span>' : ''}
    </div>
    <h1 class="text-2xl sm:text-3xl font-extrabold text-white tracking-tight" style="margin:6px 0 0">${_escHtml(homeDisplay)} vs ${_escHtml(match.opponent)}</h1>
    <div class="flex flex-wrap items-center gap-2 text-xs text-slate-400" style="margin-top:6px">
      <span class="font-semibold text-slate-200">${_escHtml(match.competition || '—')}</span>
      ${match.category ? `<span>•</span><span>${_escHtml(match.category)}</span>` : ''}
      <span>•</span>
      <span>${match.date?.split('T')[0] || '—'}</span>
      ${match.venue ? `<span>•</span><span>${_escHtml(match.venue)}</span>` : ''}
    </div>

    ${!scoreMatch && match.home_score !== null
      ? `<div style="margin-top:12px;padding:8px 12px;border-radius:10px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.35);color:#fbbf24;font-size:12px">
          ⚠ Stored score (${match.home_score}) differs from player-stat total (${calcHomeScore}). Player stats are used as the primary source.
        </div>`
      : ''}

    <div class="ys-bs-score">
      <div class="ys-bs-score-side">
        <div class="ys-bs-score-team-wrap">
          <span class="ys-bs-score-team" style="color:${awayWon ? '#94a3b8' : '#60a5fa'}">${_escHtml(homeDisplay)}</span>
          ${homeWon ? '<span class="ys-bs-win-pill">WIN</span>' : ''}
        </div>
        <div class="ys-bs-score-value" style="color:${awayWon ? '#94a3b8' : '#ffffff'}">${calcHomeScore}</div>
      </div>

      <div class="ys-bs-score-center">
        <span style="color:#94a3b8;font-size:11px;font-weight:800;letter-spacing:.1em">${match.status === 'live' ? 'LIVE' : 'FINAL'}</span>
        <span style="color:#64748b;font-size:10px;font-family:'JetBrains Mono',monospace">${diff !== 0 ? `${diff > 0 ? '+' : ''}${diff} PTS` : 'VS'}</span>
      </div>

      <div class="ys-bs-score-side">
        <div class="ys-bs-score-team-wrap">
          <span class="ys-bs-score-team" style="color:${homeWon ? '#94a3b8' : '#fb7185'}">${_escHtml(match.opponent)}</span>
          ${awayWon ? '<span class="ys-bs-win-pill">WIN</span>' : ''}
        </div>
        <div class="ys-bs-score-value" style="color:${homeWon ? '#94a3b8' : '#ffffff'}">${calcAwayScore}</div>
      </div>
    </div>
  </section>

  <div class="ys-bs-tabs" role="tablist">
    <button type="button" class="ys-bs-tab-btn ${activeTab === 'boxscore' ? 'active' : ''}" onclick="switchBoxScoreTab('boxscore')">
      📊 Box Score
    </button>
    <button type="button" class="ys-bs-tab-btn ${activeTab === 'shotchart' ? 'active' : ''}" onclick="switchBoxScoreTab('shotchart')">
      🎯 Shot Chart${shotChartData.length ? ` <span style="font-family:'JetBrains Mono',monospace;font-size:10.5px;padding:1px 6px;border-radius:999px;background:rgba(59,130,246,0.2);color:#93c5fd">${shotChartData.length}</span>` : ''}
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
    return `<div class="card"><div class="empty-state" style="padding:40px 20px">
      <div class="empty-state-icon">🎯</div>
      <div class="empty-state-title">No Shooting Chart data</div>
      <div style="font-size:13px;color:var(--text-muted);margin-top:4px">Belum ada data tembakan tersimpan di tab <strong>Shooting Chart</strong> untuk pertandingan ini.</div>
      <button type="button" class="btn btn-secondary btn-sm" style="margin-top:14px" onclick="renderBoxScore()">↻ Reload Shots</button>
    </div></div>`;
  }

  const periods = [...new Set(shots.map(s => s.period))].sort((a, b) => a - b);
  const players = [...new Set(shots.map(s => s.playerName).filter(Boolean))].sort((a, b) => a.localeCompare(b));

  return `
  <div class="card">
    <div class="card-header" style="flex-wrap:wrap;gap:10px">
      <span class="card-title">🎯 Shooting Chart</span>
      <div id="sc-summary-badges" style="display:flex;gap:8px;flex-wrap:wrap;font-size:12px"></div>
    </div>

    <div style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap;align-items:center">
      <select class="form-select" id="sc-filter-team" onchange="_filterMatchShotChart()" style="width:auto;min-width:150px;font-size:12px">
        <option value="all">All Teams</option>
        <option value="home">${_escHtml(homeName)}</option>
        <option value="away">${_escHtml(awayName)}</option>
      </select>
      <select class="form-select" id="sc-filter-period" onchange="_filterMatchShotChart()" style="width:auto;min-width:120px;font-size:12px">
        <option value="all">All Quarters</option>
        ${periods.map(p => `<option value="${p}">${p <= 4 ? 'Q' + p : 'OT' + (p - 4)}</option>`).join('')}
      </select>
      <select class="form-select" id="sc-filter-result" onchange="_filterMatchShotChart()" style="width:auto;min-width:120px;font-size:12px">
        <option value="all">Made &amp; Missed</option>
        <option value="made">Made Only</option>
        <option value="missed">Missed Only</option>
      </select>
      <select class="form-select" id="sc-filter-player" onchange="_filterMatchShotChart()" style="width:auto;min-width:170px;font-size:12px">
        <option value="all">All Players</option>
        ${players.map(pl => `<option value="${_escHtml(pl)}">${_escHtml(pl)}</option>`).join('')}
      </select>
    </div>

    <div class="sc-court-wrap" id="sc-court-container">
      <!-- Horizontal Full Basketball Court SVG (28m x 15m) -->
      <svg class="sc-court-svg" viewBox="0 0 1000 536" preserveAspectRatio="none">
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
      <div id="sc-dots-layer"></div>
    </div>

    <div id="sc-hover-info" style="margin-top:10px;font-size:12px;color:var(--text-secondary);text-align:center;min-height:18px">
      Arahkan kursor atau klik titik tembakan untuk melihat detail.
    </div>
    <div style="display:flex;gap:16px;justify-content:center;margin-top:8px;font-size:11px;color:var(--text-muted);flex-wrap:wrap">
      <span>🟢 ${_escHtml(homeName)} Made</span>
      <span>🔴 ${_escHtml(homeName)} Missed</span>
      <span>🔵 ${_escHtml(awayName)} Made</span>
      <span>🟠 ${_escHtml(awayName)} Missed</span>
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
      <span class="badge badge-blue">Total: ${filtered.length}</span>
      <span class="badge badge-green">Made: ${madeCount}</span>
      <span class="badge badge-red">Missed: ${filtered.length - madeCount}</span>
      <span class="badge badge-gray">FG%: ${fgPct}</span>`;
  }

  layer.innerHTML = filtered.map(s => {
    const label = `Q${s.period} · #${s.playerNo || '?'} ${s.playerName || ''} — ${s.shotDesc} (${s.made ? 'MADE' : 'MISSED'})`;
    return `<span class="sc-dot ${s.side} ${s.made ? 'made' : 'missed'}"
      style="top:${s.top}%;left:${s.left}%"
      title="${_escHtml(label)}"
      onmouseenter="document.getElementById('sc-hover-info').textContent=this.title"
      onclick="document.getElementById('sc-hover-info').textContent=this.title"></span>`;
  }).join('');
}

// Input nomor punggung langsung dari Box Score (per pertandingan/roster)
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

  // Fallback aman jika tidak ada matchId aktif (tanpa cek duplikat global antar tim)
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

// Tampilan awal Box Score: filter lengkap + daftar pertandingan setelah memilih tim
async function renderBoxScoreList(allMatches) {
  syncActiveTeam('bsTeam');
  ensureBoxScoreStyles();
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
      ? `<span class="ys-bs-res-badge ${resCode === 'W' ? 'ys-bs-res-w' : resCode === 'L' ? 'ys-bs-res-l' : 'ys-bs-res-d'}">${resCode}</span>`
      : '';

    const win = hs != null && as != null ? (hs > as ? 'home' : as > hs ? 'away' : '') : '';
    const sc = (v, side) => `<span style="${win && win !== side ? 'color:#64748b' : 'color:#ffffff'}">${v ?? '—'}</span>`;
    return `<div class="card bs-match ys-bs-match-card" style="padding:14px 16px" onclick="openBoxScore('${m.id}')">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:12px;color:#94a3b8">
        <span>${m.date ? m.date.split('T')[0] : '—'}${m.venue ? ' · ' + _escHtml(m.venue) : ''}</span>
        <span style="display:inline-flex;align-items:center;gap:6px">
          ${resBadge}
          ${m.status === 'live' ? '<span class="badge badge-red">LIVE</span>' : (m.competition ? `<span style="color:#cbd5e1;font-weight:600">${_escHtml(m.competition)}</span>` : '')}
        </span>
      </div>
      <div style="display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;gap:12px;margin-top:8px">
        <div style="text-align:right;font-weight:700;font-size:14px;color:${isHomeSelected ? '#60a5fa' : '#cbd5e1'}">${_escHtml(homeDisplay)}</div>
        <div style="font-family:'JetBrains Mono',monospace;font-size:24px;font-weight:800;font-variant-numeric:tabular-nums;white-space:nowrap">${sc(hs, 'home')} <span style="color:#64748b;font-weight:500">–</span> ${sc(as, 'away')}</div>
        <div style="text-align:left;font-weight:700;font-size:14px;color:${isAwaySelected ? '#fb7185' : '#cbd5e1'}">${_escHtml(m.opponent)}</div>
      </div>
    </div>`;
  }).join('');

  const filterColumnsClass = state.bsLevel === 'Club'
    ? 'ys-bs-filter-grid grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6'
    : 'ys-bs-filter-grid grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-5';
  content.innerHTML = `
    <div class="ys-bs-list-page">
      <section class="ys-bs-hero rounded-2xl border border-slate-800 shadow-xl">
        <div style="display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:10px">
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <span class="rounded-md bg-blue-600/20 border border-blue-500/40 text-blue-400 text-[10px] font-extrabold tracking-wider uppercase" style="padding:2px 8px">YOUR STATS</span>
              <span class="text-xs font-extrabold tracking-wider uppercase text-slate-300">BOX SCORE</span>
            </div>
            <h1 class="text-2xl sm:text-3xl font-extrabold text-white tracking-tight" style="margin:6px 0 0">Match Box Score</h1>
            <div class="text-xs text-slate-400" style="margin-top:4px">${state.bsTeam ? `${_escHtml(state.bsTeam)} · ${list.length} ${list.length === 1 ? 'match' : 'matches'}` : 'Filter matches by season, competition, level, gender &amp; team'}</div>
          </div>
          ${hasActiveFilter ? `<button type="button" class="btn btn-secondary btn-sm" onclick="resetBoxScoreFilters()">↺ Reset Filters</button>` : ''}
        </div>
        <div class="${filterColumnsClass} ys-shared-filter-grid border-t border-slate-800/80">
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Year</span>
          <select class="form-select w-full" onchange="changeBoxScoreFilter('year', this.value)">
          <option value="">All Years</option>
          ${years.map(y => `<option value="${y}" ${state.bsYear === y ? 'selected' : ''}>${y}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Competition</span>
          <select class="form-select w-full" onchange="changeBoxScoreFilter('comp', this.value)">
          <option value="">All Competitions</option>
          ${comps.map(c => `<option value="${encodeURIComponent(c)}" ${state.bsCompetition === c ? 'selected' : ''}>${_escHtml(c)}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Level</span>
          <select class="form-select w-full" onchange="changeBoxScoreFilter('level', this.value)">
          <option value="">All Levels</option>
          ${availableLevels.map(lv => `<option value="${lv}" ${state.bsLevel === lv ? 'selected' : ''}>${lv}</option>`).join('')}
          </select>
        </label>
        ${state.bsLevel === 'Club' ? `
          <label class="flex flex-col gap-1.5">
            <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Age Group</span>
            <select class="form-select w-full" onchange="changeBoxScoreFilter('ageGroup', this.value)">
            <option value="">U8–U18</option>
            ${BSM_CLUB_AGES.map(a => `<option value="${a}" ${state.bsAgeGroup === a ? 'selected' : ''}>${a}</option>`).join('')}
            </select>
          </label>
        ` : ''}
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Gender</span>
          <select class="form-select w-full" onchange="changeBoxScoreFilter('gender', this.value)">
          <option value="">All Genders</option>
          ${availableGenders.map(g => `<option value="${_escHtml(g)}" ${state.bsGender === g ? 'selected' : ''}>${g === 'Putra' ? 'Men' : g === 'Putri' ? 'Women' : _escHtml(g)}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-blue-400">Team</span>
          <select class="form-select w-full" onchange="changeBoxScoreFilter('team', this.value)">
          <option value="" ${!state.bsTeam ? 'selected' : ''}>— Select Team —</option>
          ${teams.map(t => `<option value="${_escHtml(t)}" ${state.bsTeam === t ? 'selected' : ''}>${_escHtml(t)}</option>`).join('')}
          </select>
        </label>
      </div>
      </section>
    ${!state.bsTeam ? `
      <section class="ys-bs-empty rounded-2xl border border-slate-800 bg-[#0b1120] text-center">
        <div class="empty-state-icon">📊</div>
        <div class="empty-state-title">Select a Team First</div>
        <div style="font-size:13px;color:var(--text-muted);margin-top:4px">Choose a team from the filter above to view match box scores.</div>
      </section>
    ` : (list.length
      ? `<div class="ys-bs-match-list">${cards}</div>`
      : `<section class="ys-bs-empty rounded-2xl border border-slate-800 bg-[#0b1120] text-center"><div class="empty-state-title">No matches match the selected filters</div></section>`)}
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
