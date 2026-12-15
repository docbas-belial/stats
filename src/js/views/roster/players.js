import { state } from '../../config/state.js';
import { BSM_CLUB_AGES, BSM_LEVELS, isMixGenderAllowed, normalizeGenderForLevel } from '../../config/constants.js';
import {
  buildPlayerMatchEntries,
  extractMatchYear,
  renderPlayerStatsBodyHtml,
  downloadElementAsJpg,
} from '../../services/player-report.js';
import {
  dedupeMatchesBySourceId,
  extractMatchMeta,
  loadMatchMetaMap,
  matchRecordKeys,
  normalizeBoxRow,
  resolvePmsTeam,
} from '../../core/match-utils.js';
import { setActiveTeam, syncActiveTeam } from '../../core/active-team.js';
import { getFacetedFilterOptions } from '../../core/filter-options.js';
import { openPlayerReport } from '../../core/ui.js';
import { buildPlayerReportData, computeAtRimFreq, derivePlayerArchetype } from '../../services/player-report-cards.js';
import { buildHalfCourtSvgMarkup, buildHexHeatmapMarkup, computeShotZones, extractShotHalfCourtPoint } from '../../services/shot-heatmap.js';

// ============================================================
// PLAYERS (Multi-Team & Career Averages)
// ============================================================

const PLAYERS_FILTER_STORAGE_KEY = 'ys_players_filters_v1';

let _playersStatMode = 'average'; // 'average' | 'total'
let _playersSortKey = 'number';   // 'number' | 'name' | 'gp' | 'min' | 'pts' | 'fgPct' | 'pm3' | 'ftPct' | 'orb' | 'drb' | 'trb' | 'ast' | 'stl' | 'blk' | 'tov' | 'pf' | 'eff'
let _playersSortDir = 'asc';      // 'asc' | 'desc'

const safeHtml = value => (typeof escapeHtml === 'function'
  ? escapeHtml(value)
  : String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])));

const encodeParam = val => encodeURIComponent(String(val ?? '')).replace(/'/g, '%27');

function ensurePlayersStyles() {
  if (document.getElementById('ys-pl-css')) return;
  const style = document.createElement('style');
  style.id = 'ys-pl-css';
  style.textContent = `
    .ys-pl-page { display: flex; flex-direction: column; gap: 16px; }
    .ys-pl-page .ys-pl-hero { padding: 22px 24px; }
    .ys-pl-page .ys-pl-hero-filters { margin-top: 16px; padding-top: 16px; gap: 12px; }
    .ys-pl-page .ys-pl-hero-filters input,
    .ys-pl-page .ys-pl-hero-filters select { height: 36px; padding: 0 12px; font-size: 13px; border-radius: 10px; }
    .ys-pl-page .ys-pl-section { padding: 20px 22px; }
    .ys-pl-page .ys-pl-sec-head { margin-bottom: 14px; }
    .ys-pl-page .ys-pl-kpi-grid { gap: 14px; margin-bottom: 16px; }
    .ys-pl-page .ys-pl-tile { padding: 15px 18px; }
    .ys-pl-page .ys-pl-tile-val { margin-top: 6px; line-height: 1.15; }
    .ys-pl-page .ys-pl-tile-sub { margin-top: 6px; }
    .ys-pl-page .ys-pl-table th {
      padding: 9px 8px !important; font-size: 10.5px !important; white-space: nowrap;
      cursor: pointer; user-select: none; transition: color 0.15s ease, background 0.15s ease;
    }
    .ys-pl-page .ys-pl-table th:hover { color: #ffffff; background: rgba(30, 41, 59, 0.9); }
    .ys-pl-page .ys-pl-table td { padding: 9px 8px !important; font-size: 12.5px !important; white-space: nowrap; }
    .ys-pl-page .ys-pl-table th.text-left,
    .ys-pl-page .ys-pl-table td.text-left { text-align: left !important; }
    .ys-pl-page .ys-pl-table th.text-center,
    .ys-pl-page .ys-pl-table td.text-center { text-align: center !important; }
    .ys-pl-page .ys-pl-sticky-col {
      position: sticky; left: 0; z-index: 2;
      background: #131c31;
      border-right: 1px solid #1e293b;
    }
    .ys-pl-page .ys-pl-table thead .ys-pl-sticky-col {
      background: #0f172a; z-index: 3;
    }
    .ys-pl-page .ys-pl-table tbody tr:hover .ys-pl-sticky-col {
      background: #172544;
    }
    .ys-pl-page .ys-pl-table tfoot .ys-pl-sticky-col {
      background: #0f172a;
    }
    .ys-pl-page .ys-pl-empty { padding: 44px 24px; }
    .ys-pl-page .ys-pl-quick { padding: 8px 14px; }
    .ys-pl-page .ys-pl-pill { padding: 5px 12px; }
    .ys-pl-page .ys-pl-avatar {
      width: 32px; height: 32px; border-radius: 9px; flex-shrink: 0;
      display: inline-flex; align-items: center; justify-content: center;
      font-size: 11px; font-weight: 800; letter-spacing: 0.03em;
      background: rgba(37, 99, 235, 0.18); border: 1px solid rgba(59, 130, 246, 0.35);
      color: #93c5fd;
    }
    .ys-pl-page .ys-pl-status-btn {
      display: inline-flex; align-items: center; gap: 5px;
      padding: 2px 8px; border-radius: 9999px; font-size: 10px; font-weight: 700;
      cursor: pointer; border: 1px solid transparent; transition: all 0.15s ease;
    }
    .ys-pl-page .ys-pl-status-btn.is-active {
      background: rgba(16, 185, 129, 0.14); border-color: rgba(16, 185, 129, 0.35); color: #34d399;
    }
    .ys-pl-page .ys-pl-status-btn.is-inactive {
      background: rgba(100, 116, 139, 0.16); border-color: rgba(100, 116, 139, 0.35); color: #94a3b8;
    }
    .ys-pl-page .ys-pl-status-btn:hover { filter: brightness(1.18); }
  `;
  document.head.append(style);
}

function _persistPlayersFilters() {
  try {
    sessionStorage.setItem(PLAYERS_FILTER_STORAGE_KEY, JSON.stringify({
      year: state.playersYear || '',
      comp: state.playersComp || '',
      level: state.playersLevel || '',
      ageGroup: state.playersAgeGroup || '',
      gender: state.playersGender || '',
      team: state.playersTeam || '',
    }));
  } catch {
    // Ignore storage errors in restricted environments
  }
}

function _restorePlayersFiltersIfNeeded() {
  if (state.playersYear || state.playersComp || state.playersLevel || state.playersAgeGroup || state.playersGender || state.playersTeam) {
    return;
  }
  try {
    const raw = sessionStorage.getItem(PLAYERS_FILTER_STORAGE_KEY) || sessionStorage.getItem('ys_teams_filters_v1');
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== 'object') return;
    state.playersYear = saved.year || '';
    state.playersComp = saved.comp || saved.competition || '';
    state.playersLevel = saved.level || '';
    state.playersAgeGroup = saved.ageGroup || '';
    state.playersGender = saved.gender || '';
    state.playersTeam = saved.team || '';
  } catch {
    // Ignore malformed session data
  }
}

function _fmtMinutes(totalMins, divisor = 1) {
  if (!divisor || totalMins == null || totalMins <= 0) return '—';
  const mins = totalMins / divisor;
  const totalSec = Math.round(mins * 60);
  const mm = Math.floor(totalSec / 60);
  const ss = totalSec % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

function _fmtMinutesAvg(totalMins, gp) {
  return _fmtMinutes(totalMins, gp);
}

async function changePlayersStatMode(mode) {
  _playersStatMode = mode === 'total' ? 'total' : 'average';
  await filterPlayers();
}

async function sortPlayersBy(key) {
  if (_playersSortKey === key) {
    _playersSortDir = _playersSortDir === 'asc' ? 'desc' : 'asc';
  } else {
    _playersSortKey = key;
    // Default descending for performance stats, ascending for jersey # and name
    _playersSortDir = (key === 'number' || key === 'name') ? 'asc' : 'desc';
  }
  await filterPlayers();
}

function exportActivePlayersBoxScore() {
  _persistPlayersFilters();
  try {
    sessionStorage.setItem('ys_vrc_prefill_v1', JSON.stringify({
      year: state.playersYear || '',
      competition: state.playersComp || '',
      level: state.playersLevel || '',
      gender: state.playersGender || '',
      team: state.playersTeam && state.playersTeam !== '__no_match__' ? state.playersTeam : '',
      section: 'Box Score',
    }));
  } catch {
    // Ignore storage errors
  }
  navigate('export');
}

async function _buildPlayerDirectoryData() {
  const [players, matches, rosters, pmStats] = await Promise.all([
    txGetAll('players'),
    txGetAll('matches'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
  ]);

  const rawCompleted = matches.filter(m => m.status === 'completed' || m.status === 'archived');
  const { gsMap, metaByMatch } = await loadMatchMetaMap(rawCompleted, getSetting);
  const completed = dedupeMatchesBySourceId(rawCompleted, gsMap, metaByMatch);

  // Index player_match_stats by match + player
  const pmsMap = {};
  for (const s of pmStats) {
    pmsMap[`${s.match_id}_${s.player_id || s.player_name}`] = s;
  }

  // Index player by id & lowercase name for Genius Sports box score matching
  const playerById = {};
  const playerByName = {};
  for (const p of players) {
    playerById[p.id] = p;
    const k = String(p.name || '').trim().toLowerCase();
    if (k && !playerByName[k]) playerByName[k] = p;
  }

  const careerByPid = {};
  const ensureCareer = pid => {
    if (!careerByPid[pid]) {
      careerByPid[pid] = {
        gp: 0, minsSum: 0, minsGp: 0,
        pts: 0, fgm: 0, fga: 0, pm3: 0, pa3: 0, orb: 0, drb: 0, trb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, fta: 0, ftm: 0,
        teams: new Set(),
        competitions: new Set(),
        levels: new Set(),
        genders: new Set(),
        entries: [],
      };
    }
    return careerByPid[pid];
  };

  const addEntry = (pid, playerObj, { team, competition, level, ageGroup, gender, year, minutes, stats }) => {
    const c = ensureCareer(pid);
    const effLevel = level || playerObj?.level || '';
    const effGender = gender || playerObj?.gender || '';
    const minsNum = (minutes != null && !isNaN(Number(minutes))) ? Number(minutes) : null;

    c.gp += 1;
    if (minsNum !== null) {
      c.minsSum += minsNum;
      c.minsGp += 1;
    }
    c.pts += stats.pts;
    c.fgm += stats.fgm;
    c.fga += stats.fga;
    c.pm3 += stats.pm3;
    c.pa3 += stats.pa3 || 0;
    c.ftm += stats.ftm;
    c.fta += stats.fta;
    c.orb += stats.orb || 0;
    c.drb += stats.drb;
    c.trb += stats.trb;
    c.ast += stats.ast;
    c.stl += stats.stl;
    c.blk += stats.blk;
    c.tov += stats.tov;
    c.pf += stats.pf;

    if (team) c.teams.add(team);
    if (competition) c.competitions.add(competition);
    if (effLevel) c.levels.add(effLevel);
    if (effGender) c.genders.add(effGender);

    c.entries.push({
      team: team || '',
      competition: competition || '',
      level: effLevel,
      ageGroup: ageGroup || '',
      gender: effGender,
      year: year || '',
      minutes: minsNum,
      pts: stats.pts,
      fgm: stats.fgm,
      fga: stats.fga,
      pm3: stats.pm3,
      pa3: stats.pa3 || 0,
      ftm: stats.ftm,
      fta: stats.fta,
      orb: stats.orb || 0,
      drb: stats.drb,
      trb: stats.trb,
      ast: stats.ast,
      stl: stats.stl,
      blk: stats.blk,
      tov: stats.tov,
      pf: stats.pf,
    });
  };

  const allTeamsSet = new Set();
  const allCompsSet = new Set();
  const allYearsSet = new Set();

  for (const m of completed) {
    if (m.home_team) allTeamsSet.add(m.home_team);
    if (m.opponent) allTeamsSet.add(m.opponent);

    const gs = gsMap[m.id];
    const meta = metaByMatch[m.id] || extractMatchMeta(m, gs);
    const mComp = meta.competition || m.competition;
    if (mComp) allCompsSet.add(mComp);

    const mLevel = meta.level;
    const mAgeGroup = meta.ageGroup;
    const mGender = meta.gender;
    const mYear = meta.year || extractMatchYear(m);
    if (mYear) allYearsSet.add(mYear);

    if (gs && (gs.homeBox?.length || gs.awayBox?.length)) {
      const processBox = (box, teamLabel) => {
        for (const row of (box || [])) {
          const p = playerByName[String(row.name || '').trim().toLowerCase()];
          if (!p) continue;
          const fgm = row.fgm != null ? row.fgm : ((row.pm2 || 0) + (row.pm3 || 0));
          const fga = row.fga != null ? row.fga : ((row.pa2 || 0) + (row.pa3 || 0));
          const orb = row.orb != null ? row.orb : 0;
          const drb = row.drb != null ? row.drb : 0;
          const trb = row.trb != null ? row.trb : (orb + drb);
          addEntry(p.id, p, {
            team: teamLabel,
            competition: mComp,
            level: mLevel,
            ageGroup: mAgeGroup,
            gender: mGender,
            year: mYear,
            minutes: row.minutes,
            stats: {
              pts: row.pts || 0,
              fgm,
              fga,
              pm3: row.pm3 || 0,
              pa3: row.pa3 || 0,
              ftm: row.ftm || 0,
              fta: row.fta || 0,
              orb,
              drb,
              trb,
              ast: row.ast || 0,
              stl: row.stl || 0,
              blk: row.blk || 0,
              tov: row.tov || 0,
              pf: row.pf || 0,
            },
          });
        }
      };
      processBox(gs.homeBox, m.home_team || gs.homeTeamName);
      processBox(gs.awayBox, m.opponent || gs.awayTeamName);
    } else {
      const matchKeys = new Set(matchRecordKeys(m, gs));
      const rosterRows = rosters.filter(r => matchKeys.has(String(r.match_id ?? '').trim()));
      const rosterByPid = Object.fromEntries(rosterRows.filter(r => r.player_id).map(r => [r.player_id, r]));
      const statsRows = pmStats.filter(s => matchKeys.has(String(s.match_id ?? '').trim()));
      const pmsByPlayer = new Map();
      for (const s of statsRows) {
        const p = playerById[s.player_id]
          || playerByName[String(s.player_name || s.name || '').trim().toLowerCase()];
        if (p) pmsByPlayer.set(p.id, s);
      }
      const pids = new Set([...Object.keys(rosterByPid), ...pmsByPlayer.keys()]);

      for (const pid of pids) {
        const p = playerById[pid] || playerByName[String(pid).trim().toLowerCase()];
        if (!p) continue;
        const pms = pmsByPlayer.get(p.id) || null;
        const team = resolvePmsTeam(m, pms, rosterByPid[p.id], 'My Team');
        const box = normalizeBoxRow(pms || {});
        const pm2 = box.pm2;
        const pa2 = box.pa2;
        const pm3 = box.pm3;
        const pa3 = box.pa3;
        const orb = box.orb;
        const drb = box.drb;
        addEntry(pid, p, {
          team,
          competition: mComp,
          level: mLevel,
          ageGroup: mAgeGroup,
          gender: mGender,
          year: mYear,
          minutes: pms?.minutes,
          stats: {
            pts: box.pts,
            fgm: pm2 + pm3,
            fga: pa2 + pa3,
            pm3,
            pa3,
            ftm: box.ftm,
            fta: box.fta,
            orb,
            drb,
            trb: orb + drb,
            ast: box.ast,
            stl: box.stl,
            blk: box.blk,
            tov: box.tov,
            pf: box.pf,
          },
        });
      }
    }
  }

  return {
    players,
    careerByPid,
    allTeams: [...allTeamsSet].sort((a, b) => a.localeCompare(b)),
    allComps: [...allCompsSet].sort((a, b) => a.localeCompare(b)),
    allYears: [...allYearsSet].sort((a, b) => b.localeCompare(a)),
    completed,
    gsMap,
    rosters,
    pmsMap,
  };
}

// Older syncs accidentally created opponent box-score players in the roster
// table. They have a jersey number but no local roster/history, while a real
// manually-added new player normally has no imported jersey number yet. Keep
// those legacy rows out of the "new roster" bucket without deleting data.
function _isLegacyOpponentOrphan(player, careerByPid) {
  if (careerByPid[player.id]?.entries?.length) return false;
  return player.number != null && !player.position && !player.height && !player.dob && !player.notes;
}

function _updatePlayersHeroMeta() {
  const titleEl = document.getElementById('ys-pl-hero-title');
  const subEl = document.getElementById('ys-pl-hero-sub');
  const resetBtn = document.getElementById('ys-pl-reset-btn');
  const filtersGrid = document.getElementById('ys-pl-filters-grid');

  const teamLabel = state.playersTeam === '__no_match__'
    ? 'New Roster (Not Yet Playing)'
    : (state.playersTeam || 'Player Directory');

  if (titleEl) titleEl.textContent = teamLabel;

  if (subEl) {
    const parts = [];
    if (state.playersComp) parts.push(state.playersComp);
    if (state.playersLevel) {
      parts.push(state.playersLevel === 'Club' && state.playersAgeGroup
        ? `Club (${state.playersAgeGroup})`
        : state.playersLevel);
    }
    if (state.playersGender) {
      parts.push(state.playersGender === 'Putra' ? 'Men' : state.playersGender === 'Putri' ? 'Women' : state.playersGender);
    }
    if (state.playersYear) parts.push(state.playersYear);

    subEl.textContent = parts.length
      ? parts.join(' • ')
      : 'Filter by year, competition, level, gender & team or search players across all rosters';
  }

  const hasFilters = Boolean(
    state.playersSearch ||
    state.playersYear ||
    state.playersComp ||
    state.playersLevel ||
    state.playersAgeGroup ||
    state.playersGender ||
    state.playersTeam
  );
  if (resetBtn) {
    resetBtn.style.display = hasFilters ? 'inline-flex' : 'none';
  }
  if (filtersGrid) {
    filtersGrid.className = state.playersLevel === 'Club'
      ? 'ys-pl-hero-filters ys-shared-filter-grid grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7'
      : 'ys-pl-hero-filters ys-shared-filter-grid grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6';
  }
}

async function clearPlayersFilters() {
  state.playersSearch = '';
  state.playersYear = '';
  state.playersComp = '';
  state.playersLevel = '';
  state.playersAgeGroup = '';
  state.playersGender = '';
  state.playersTeam = '';
  setActiveTeam('');

  const searchEl = document.getElementById('player-search');
  const yearEl = document.getElementById('player-year-filter');
  const compEl = document.getElementById('player-comp-filter');
  const levelEl = document.getElementById('player-level-filter');
  const ageEl = document.getElementById('player-age-filter');
  const genderEl = document.getElementById('player-gender-filter');
  const teamEl = document.getElementById('player-team-filter');

  if (searchEl) searchEl.value = '';
  if (yearEl) yearEl.value = '';
  if (compEl) compEl.value = '';
  if (levelEl) levelEl.value = '';
  if (ageEl) ageEl.value = '';
  if (genderEl) genderEl.value = '';
  if (teamEl) teamEl.value = '';

  _persistPlayersFilters();
  await filterPlayers();
}

async function quickPickPlayersTeam(encodedTeam) {
  const teamName = decodeURIComponent(encodedTeam);
  const teamEl = document.getElementById('player-team-filter');
  if (!teamEl) return;

  if (teamName === '__no_match__') {
    teamEl.value = '__no_match__';
    await filterPlayers();
    return;
  }

  teamEl.value = teamName;
  await filterPlayers();
}

async function renderPlayers() {
  ensurePlayersStyles();
  _restorePlayersFiltersIfNeeded();
  syncActiveTeam('playersTeam');

  const content = document.getElementById('content');
  const actionsEl = document.getElementById('topbar-actions');
  if (actionsEl) actionsEl.innerHTML = '';

  content.innerHTML = '<div class="loading"><div class="spinner"></div> Loading…</div>';

  const data = await _buildPlayerDirectoryData();
  window._playerDirCache = data;

  const { players, allTeams, allComps, allYears } = data;
  players.sort((a, b) => (a.number ?? 999) - (b.number ?? 999) || String(a.name).localeCompare(String(b.name)));

  if (state.playersYear && !allYears.includes(state.playersYear)) state.playersYear = '';
  if (state.playersComp && !allComps.includes(state.playersComp)) state.playersComp = '';
  if (state.playersLevel !== 'Club') state.playersAgeGroup = '';

  const escAttr = s => String(s ?? '').replace(/"/g, '&quot;');
  const filterColumnsClass = state.playersLevel === 'Club'
    ? 'ys-pl-hero-filters grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7'
    : 'ys-pl-hero-filters grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6';

  content.innerHTML = `<div class="ys-pl-page">
    <!-- Hero Header & Cascading Filter Bar -->
    <section class="ys-pl-hero rounded-2xl border border-slate-800 bg-gradient-to-br from-[#0b1120] via-[#0e1629] to-[#090e1c] shadow-xl">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <span class="rounded-md bg-blue-600/20 border border-blue-500/40 text-blue-400 text-[10px] font-extrabold tracking-wider uppercase" style="padding:2px 8px">YOUR STATS</span>
            <span class="text-xs font-extrabold tracking-wider uppercase text-slate-300">PLAYERS</span>
            <span class="rounded-full bg-slate-800/90 border border-slate-700 text-slate-300 text-[11px] font-bold font-mono" style="padding:2px 9px">${players.length} Total</span>
          </div>
          <h1 id="ys-pl-hero-title" class="text-2xl sm:text-3xl font-extrabold text-white tracking-tight" style="margin:6px 0 0">Player Directory</h1>
          <div id="ys-pl-hero-sub" class="text-xs text-slate-400" style="margin-top:4px">
            Filter by year, competition, level, gender &amp; team or search players across all rosters
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          ${state.playersTeam && state.playersTeam !== '__no_match__' ? `
            <button type="button" class="btn btn-secondary btn-sm" onclick="exportActivePlayersBoxScore()" title="Export Roster Box Score PNG / PDF">📄 Export Roster</button>
          ` : ''}
          <button type="button" class="btn btn-secondary btn-sm" onclick="showMergeTeamsModal()" title="Merge duplicate team/school names">🔗 Merge Teams</button>
          <button type="button" class="btn btn-secondary btn-sm" onclick="showMergePlayersModal()" title="Merge duplicate player records">🔗 Merge Players</button>
          <button type="button" class="btn btn-primary btn-sm" onclick="showPlayerModal()">+ Add Player</button>
          <button type="button" id="ys-pl-reset-btn" class="btn btn-secondary btn-sm" style="display:none" onclick="clearPlayersFilters()">✕ Reset</button>
        </div>
      </div>

      <div id="ys-pl-filters-grid" class="${filterColumnsClass} ys-shared-filter-grid border-t border-slate-800/80">
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Search</span>
          <input class="input-search w-full" id="player-search" placeholder="Name or #…" value="${escAttr(state.playersSearch || '')}" oninput="filterPlayers()">
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Year</span>
          <select class="form-select w-full" id="player-year-filter" onchange="filterPlayers()">
            <option value="">All Years</option>
            ${allYears.map(y => `<option value="${escAttr(y)}" ${state.playersYear === y ? 'selected' : ''}>${safeHtml(y)}</option>`).join('')}
          </select>
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Competition</span>
          <select class="form-select w-full" id="player-comp-filter" onchange="filterPlayers()">
            <option value="">All Competitions</option>
            ${allComps.map(c => `<option value="${escAttr(c)}" ${state.playersComp === c ? 'selected' : ''}>${safeHtml(c)}</option>`).join('')}
          </select>
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Level</span>
          <select class="form-select w-full" id="player-level-filter" onchange="filterPlayers()">
            <option value="">All Levels</option>
            ${BSM_LEVELS.map(lv => `<option value="${lv}" ${state.playersLevel === lv ? 'selected' : ''}>${lv}</option>`).join('')}
          </select>
        </label>

        <label id="player-age-filter-wrap" class="flex flex-col gap-1.5" style="${state.playersLevel === 'Club' ? '' : 'display:none'}">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Age Group</span>
          <select class="form-select w-full" id="player-age-filter" onchange="filterPlayers()" style="${state.playersLevel === 'Club' ? '' : 'display:none'}">
            <option value="">U8–U18</option>
            ${BSM_CLUB_AGES.map(a => `<option value="${a}" ${state.playersAgeGroup === a ? 'selected' : ''}>${a}</option>`).join('')}
          </select>
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Gender</span>
          <select class="form-select w-full" id="player-gender-filter" onchange="filterPlayers()">
            <option value="">All Genders</option>
            <option value="Putra" ${state.playersGender === 'Putra' ? 'selected' : ''}>Men</option>
            <option value="Putri" ${state.playersGender === 'Putri' ? 'selected' : ''}>Women</option>
            ${isMixGenderAllowed(state.playersLevel) ? `<option value="MIX" ${state.playersGender === 'MIX' ? 'selected' : ''}>MIX</option>` : ''}
          </select>
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-blue-400">Team</span>
          <select class="form-select w-full" id="player-team-filter" onchange="filterPlayers()">
            <option value="">— Select Team —</option>
            <option value="__no_match__" ${state.playersTeam === '__no_match__' ? 'selected' : ''}>Not Yet Playing (New Roster)</option>
            ${allTeams.map(t => `<option value="${escAttr(t)}" ${state.playersTeam === t ? 'selected' : ''}>${safeHtml(t)}</option>`).join('')}
          </select>
        </label>
      </div>
    </section>

    <div id="players-grid"></div>
  </div>`;

  await filterPlayers();
}

function renderPlayersGrid(active, inactive, careerByPid = {}) {
  const all = [...active, ...inactive];
  if (!all.length) {
    return `<section class="ys-pl-empty rounded-2xl border border-slate-800 bg-[#0b1120] text-center">
      <div class="w-12 h-12 rounded-2xl bg-blue-600/15 border border-blue-500/30 text-blue-400 flex items-center justify-center" style="margin:0 auto 12px">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 00-3-3.87"/><path d="M16 3.13a4 4 0 010 7.75"/></svg>
      </div>
      <div class="text-base font-extrabold text-white">No players found</div>
      <div class="text-xs text-slate-400" style="margin-top:4px">Add your first player or adjust the active filters above.</div>
      <button type="button" class="btn btn-primary btn-sm" style="margin-top:14px" onclick="showPlayerModal()">+ Add Player</button>
    </section>`;
  }

  // Compute roster leaders when game stats exist in the current scope
  const withStats = all
    .map(p => {
      const c = careerByPid[p.id];
      const gp = c?.gp || 0;
      if (!gp) return null;
      const effTotal = c.pts + c.trb + c.ast + c.stl + c.blk - c.tov - (c.fga - c.fgm) - (c.fta - c.ftm);
      return {
        player: p,
        gp,
        ppg: c.pts / gp,
        rpg: c.trb / gp,
        apg: c.ast / gp,
        effAvg: effTotal / gp,
      };
    })
    .filter(Boolean);

  const topScorer = [...withStats].sort((a, b) => b.ppg - a.ppg)[0] || null;
  const topRebounder = [...withStats].sort((a, b) => b.rpg - a.rpg)[0] || null;
  const topPlaymaker = [...withStats].sort((a, b) => b.apg - a.apg)[0] || null;
  const topEff = [...withStats].sort((a, b) => b.effAvg - a.effAvg)[0] || null;

  const leaderStrip = withStats.length ? `
    <section class="ys-pl-kpi-grid grid grid-cols-2 lg:grid-cols-4">
      <div class="ys-pl-tile rounded-xl bg-[#131c31] border border-slate-800">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Roster Count</div>
        <div class="ys-pl-tile-val text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-white">${all.length}</div>
        <div class="ys-pl-tile-sub text-xs text-slate-400">${active.length} Active · ${inactive.length} Inactive</div>
      </div>

      <div class="ys-pl-tile rounded-xl bg-[#131c31] border border-slate-800">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Scoring Leader</div>
        <div class="ys-pl-tile-val text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-blue-400">${topScorer ? `${topScorer.ppg.toFixed(1)} PPG` : '—'}</div>
        <div class="ys-pl-tile-sub text-xs text-slate-300 truncate">${topScorer ? safeHtml(topScorer.player.name) : '—'}</div>
      </div>

      <div class="ys-pl-tile rounded-xl bg-[#131c31] border border-slate-800">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Rebound Leader</div>
        <div class="ys-pl-tile-val text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-amber-400">${topRebounder ? `${topRebounder.rpg.toFixed(1)} RPG` : '—'}</div>
        <div class="ys-pl-tile-sub text-xs text-slate-300 truncate">${topRebounder ? safeHtml(topRebounder.player.name) : '—'}</div>
      </div>

      <div class="ys-pl-tile rounded-xl bg-[#131c31] border border-slate-800">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Efficiency Leader</div>
        <div class="ys-pl-tile-val text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-emerald-400">${topEff ? `${topEff.effAvg.toFixed(1)} EFF` : '—'}</div>
        <div class="ys-pl-tile-sub text-xs text-slate-300 truncate">${topEff ? safeHtml(topEff.player.name) : '—'}${topPlaymaker && topPlaymaker.apg > 0 ? ` · AST: ${safeHtml(topPlaymaker.player.name.split(' ')[0])} (${topPlaymaker.apg.toFixed(1)})` : ''}</div>
      </div>
    </section>` : '';

  const isTotal = _playersStatMode === 'total';
  const sortIndicator = key => (_playersSortKey === key ? (_playersSortDir === 'asc' ? ' ▲' : ' ▼') : '');
  const thSort = (key, label, align = 'center', title = '', extraClass = '') =>
    `<th class="text-${align} font-bold uppercase tracking-wider ${extraClass}" style="text-align:${align}" ${title ? `title="${title}"` : ''} onclick="sortPlayersBy('${key}')">${label}${sortIndicator(key)}</th>`;

  const headCols = `<tr class="bg-slate-900/80 text-slate-400 border-b border-slate-800">
    ${thSort('number', '#', 'center', 'Jersey Number')}
    ${thSort('name', 'Player', 'left', 'Player Name', 'ys-pl-sticky-col')}
    <th class="text-center font-bold uppercase tracking-wider" style="text-align:center;cursor:default">Status</th>
    ${thSort('gp', 'GP', 'center', 'Games Played')}
    ${thSort('min', 'MIN', 'center', isTotal ? 'Total Minutes' : 'Minutes Per Game')}
    ${thSort('pts', isTotal ? 'PTS' : 'PPG', 'center', isTotal ? 'Total Points' : 'Points Per Game')}
    ${thSort('fgPct', 'FG', 'center', 'Field Goals Made / Attempted')}
    ${thSort('fgPct', 'FG%', 'center', 'Field Goal Percentage')}
    ${thSort('pm3', '3P', 'center', '3-Pointers Made / Attempted')}
    ${thSort('p3Pct', '3P%', 'center', '3-Point Percentage')}
    ${thSort('ftPct', 'FT', 'center', 'Free Throws Made / Attempted')}
    ${thSort('ftPct', 'FT%', 'center', 'Free Throw Percentage')}
    ${thSort('orb', 'ORB', 'center', 'Offensive Rebounds')}
    ${thSort('drb', 'DRB', 'center', 'Defensive Rebounds')}
    ${thSort('trb', isTotal ? 'REB' : 'RPG', 'center', 'Total Rebounds')}
    ${thSort('ast', isTotal ? 'AST' : 'APG', 'center', 'Assists')}
    ${thSort('stl', isTotal ? 'STL' : 'SPG', 'center', 'Steals')}
    ${thSort('blk', isTotal ? 'BLK' : 'BPG', 'center', 'Blocks')}
    ${thSort('tov', 'TOV', 'center', 'Turnovers')}
    ${thSort('pf', 'PF', 'center', 'Personal Fouls')}
    ${thSort('eff', 'EFF', 'center', 'Efficiency Rating')}
    ${thSort('efgPct', 'eFG%', 'center', 'Effective Field Goal Percentage')}
  </tr>`;

  const getSortVal = p => {
    const c = careerByPid[p.id];
    const gp = c?.gp || 0;
    const div = isTotal ? 1 : Math.max(1, gp);
    const effTotal = c ? (c.pts + c.trb + c.ast + c.stl + c.blk - c.tov - (c.fga - c.fgm) - (c.fta - c.ftm)) : -999;
    switch (_playersSortKey) {
      case 'number': return p.number ?? 999;
      case 'name': return String(p.name || '').toLowerCase();
      case 'gp': return gp;
      case 'min': return gp > 0 ? (c.minsSum / div) : -1;
      case 'pts': return gp > 0 ? (c.pts / div) : -1;
      case 'fgPct': return c && c.fga > 0 ? (c.fgm / c.fga) : -1;
      case 'pm3': return gp > 0 ? (c.pm3 / div) : -1;
      case 'p3Pct': return c && c.pa3 > 0 ? (c.pm3 / c.pa3) : -1;
      case 'ftPct': return c && c.fta > 0 ? (c.ftm / c.fta) : -1;
      case 'orb': return gp > 0 ? ((c.orb || 0) / div) : -1;
      case 'drb': return gp > 0 ? (c.drb / div) : -1;
      case 'trb': return gp > 0 ? (c.trb / div) : -1;
      case 'ast': return gp > 0 ? (c.ast / div) : -1;
      case 'stl': return gp > 0 ? (c.stl / div) : -1;
      case 'blk': return gp > 0 ? (c.blk / div) : -1;
      case 'tov': return gp > 0 ? (c.tov / div) : -1;
      case 'pf': return gp > 0 ? (c.pf / div) : -1;
      case 'eff': return gp > 0 ? (effTotal / div) : -999;
      case 'efgPct': return c && c.fga > 0 ? ((c.fgm + 0.5 * (c.pm3 || 0)) / c.fga) : -1;
      default: return p.number ?? 999;
    }
  };

  const sortPlayersList = list => [...list].sort((a, b) => {
    const va = getSortVal(a);
    const vb = getSortVal(b);
    if (typeof va === 'string' && typeof vb === 'string') {
      return _playersSortDir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
    }
    const diff = (Number(va) || 0) - (Number(vb) || 0);
    if (diff !== 0) return _playersSortDir === 'asc' ? diff : -diff;
    return String(a.name || '').localeCompare(String(b.name || ''));
  });

  const sortedActive = sortPlayersList(active);
  const sortedInactive = sortPlayersList(inactive);

  const buildFooterHtml = list => {
    const statsList = list.map(p => careerByPid[p.id]).filter(c => c && c.gp > 0);
    if (!statsList.length) return '';
    const sum = key => statsList.reduce((acc, c) => acc + (Number(c[key]) || 0), 0);
    const totMins = sum('minsSum');
    const totPts = sum('pts');
    const totFgm = sum('fgm');
    const totFga = sum('fga');
    const totPm3 = sum('pm3');
    const totPa3 = sum('pa3');
    const totFtm = sum('ftm');
    const totFta = sum('fta');
    const totOrb = sum('orb');
    const totDrb = sum('drb');
    const totTrb = sum('trb');
    const totAst = sum('ast');
    const totStl = sum('stl');
    const totBlk = sum('blk');
    const totTov = sum('tov');
    const totPf = sum('pf');
    const totEff = totPts + totTrb + totAst + totStl + totBlk - totTov - (totFga - totFgm) - (totFta - totFtm);
    const maxGp = Math.max(1, ...statsList.map(c => c.gp));

    const fgPct = totFga > 0 ? `${((totFgm / totFga) * 100).toFixed(1)}%` : '—';
    const p3Pct = totPa3 > 0 ? `${((totPm3 / totPa3) * 100).toFixed(1)}%` : '—';
    const ftPct = totFta > 0 ? `${((totFtm / totFta) * 100).toFixed(1)}%` : '—';
    const efgPct = totFga > 0 ? `${(((totFgm + 0.5 * totPm3) / totFga) * 100).toFixed(1)}%` : '—';

    return `<tfoot class="border-t-2 border-slate-700 bg-slate-900/90 font-extrabold text-white">
      <tr>
        <td class="text-center font-mono text-slate-400">—</td>
        <td class="text-left ys-pl-sticky-col text-blue-300" style="text-align:left">ROSTER TOTAL (${statsList.length} PL)</td>
        <td class="text-center">—</td>
        <td class="text-center font-mono">${maxGp}</td>
        <td class="text-center font-mono">${_fmtMinutes(totMins, 1)}</td>
        <td class="text-center font-mono text-blue-400">${totPts}</td>
        <td class="text-center font-mono">${totFgm}/${totFga}</td>
        <td class="text-center font-mono">${fgPct}</td>
        <td class="text-center font-mono">${totPm3}/${totPa3}</td>
        <td class="text-center font-mono">${p3Pct}</td>
        <td class="text-center font-mono">${totFtm}/${totFta}</td>
        <td class="text-center font-mono">${ftPct}</td>
        <td class="text-center font-mono">${totOrb}</td>
        <td class="text-center font-mono">${totDrb}</td>
        <td class="text-center font-mono">${totTrb}</td>
        <td class="text-center font-mono">${totAst}</td>
        <td class="text-center font-mono">${totStl}</td>
        <td class="text-center font-mono">${totBlk}</td>
        <td class="text-center font-mono">${totTov}</td>
        <td class="text-center font-mono text-amber-400">${totPf}</td>
        <td class="text-center font-mono text-emerald-400">${totEff}</td>
        <td class="text-center font-mono text-cyan-400">${efgPct}</td>
      </tr>
    </tfoot>`;
  };

  const makeTable = (list, colspan = 22) => list.length
    ? list.map(p => playerRow(p, careerByPid[p.id])).join('')
    : `<tr><td colspan="${colspan}" class="text-center text-slate-400" style="padding:24px">No players</td></tr>`;

  const modeToggleHtml = `
    <div class="inline-flex rounded-xl bg-[#131c31] border border-slate-800" style="padding:3px;gap:3px">
      <button type="button" class="ys-pl-pill rounded-lg text-xs font-semibold transition cursor-pointer ${!isTotal ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'}" onclick="changePlayersStatMode('average')">Per Game</button>
      <button type="button" class="ys-pl-pill rounded-lg text-xs font-semibold transition cursor-pointer ${isTotal ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'}" onclick="changePlayersStatMode('total')">Total</button>
    </div>`;

  return `${leaderStrip}
  <section class="ys-pl-section rounded-2xl border border-slate-800 bg-[#0b1120]" style="margin-bottom:${inactive.length ? '16px' : '0'}">
    <div class="ys-pl-sec-head flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <span class="text-xs font-extrabold uppercase tracking-wider text-slate-200">Active (${active.length})</span>
        <span class="text-[11px] text-slate-500 hidden sm:inline">• Click player to inspect stats · Click column header to sort</span>
      </div>
      ${modeToggleHtml}
    </div>
    <div class="rounded-xl overflow-hidden border border-slate-800 bg-[#131c31]">
      <div class="overflow-x-auto">
        <table class="ys-pl-table w-full text-xs border-collapse">
          <thead>${headCols}</thead>
          <tbody class="divide-y divide-slate-800/80">${makeTable(sortedActive)}</tbody>
          ${buildFooterHtml(sortedActive)}
        </table>
      </div>
    </div>
  </section>
  ${inactive.length ? `<section class="ys-pl-section rounded-2xl border border-slate-800 bg-[#0b1120]">
    <div class="ys-pl-sec-head flex items-center justify-between gap-2">
      <span class="text-xs font-extrabold uppercase tracking-wider text-slate-300">Inactive / Archived (${inactive.length})</span>
      <span class="text-[11px] font-mono text-slate-500">${isTotal ? 'Season Totals' : 'Per-Game Averages'}</span>
    </div>
    <div class="rounded-xl overflow-hidden border border-slate-800 bg-[#131c31]">
      <div class="overflow-x-auto">
        <table class="ys-pl-table w-full text-xs border-collapse">
          <thead>${headCols}</thead>
          <tbody class="divide-y divide-slate-800/80">${makeTable(sortedInactive)}</tbody>
          ${buildFooterHtml(sortedInactive)}
        </table>
      </div>
    </div>
  </section>` : ''}`;
}

function playerRow(p, c) {
  const initials = (p.name || '?').split(' ').map(s => s[0]).join('').slice(0, 2).toUpperCase();
  const gp = c?.gp || 0;
  const isTotal = _playersStatMode === 'total';
  const div = isTotal ? 1 : Math.max(1, gp);
  const fmtStat = val => (gp > 0 ? (isTotal ? String(Math.round(val)) : (val / div).toFixed(1)) : '—');
  const fmtPair = (made, att) => {
    if (gp <= 0) return '—';
    return isTotal ? `${made}/${att}` : `${(made / div).toFixed(1)}/${(att / div).toFixed(1)}`;
  };

  const minVal = c && c.minsGp > 0 ? _fmtMinutes(c.minsSum, isTotal ? 1 : c.minsGp) : '—';
  const ptsVal = fmtStat(c?.pts || 0);
  const fgPair = fmtPair(c?.fgm || 0, c?.fga || 0);
  const fgPct = c && c.fga > 0 ? ((c.fgm / c.fga) * 100).toFixed(1) + '%' : '—';
  const p3Pair = fmtPair(c?.pm3 || 0, c?.pa3 || 0);
  const p3Pct = c && c.pa3 > 0 ? ((c.pm3 / c.pa3) * 100).toFixed(1) + '%' : '—';
  const ftPair = fmtPair(c?.ftm || 0, c?.fta || 0);
  const ftPct = c && c.fta > 0 ? ((c.ftm / c.fta) * 100).toFixed(1) + '%' : '—';
  const efgPct = c && c.fga > 0 ? (((c.fgm + 0.5 * (c.pm3 || 0)) / c.fga) * 100).toFixed(1) + '%' : '—';

  const orbVal = fmtStat(c?.orb || 0);
  const drbVal = fmtStat(c?.drb || 0);
  const rebVal = fmtStat(c?.trb || 0);
  const astVal = fmtStat(c?.ast || 0);
  const stlVal = fmtStat(c?.stl || 0);
  const blkVal = fmtStat(c?.blk || 0);
  const tovVal = fmtStat(c?.tov || 0);
  const pfVal = fmtStat(c?.pf || 0);

  const effTotal = c ? (c.pts + c.trb + c.ast + c.stl + c.blk - c.tov - (c.fga - c.fgm) - (c.fta - c.ftm)) : 0;
  const effVal = gp > 0 ? (isTotal ? String(Math.round(effTotal)) : (effTotal / gp).toFixed(1)) : '—';
  const effColorClass = gp > 0 ? (effTotal >= 0 ? 'text-emerald-400' : 'text-rose-400') : 'text-slate-400';

  const teamSub = c && c.teams.size ? [...c.teams].join(', ') : (p.notes || '');
  const isActive = p.status === 'active';

  return `<tr class="hover:bg-blue-950/35 transition cursor-pointer" onclick="showPlayerStats('${p.id}')" title="Click to inspect player stats">
    <td class="text-center font-mono tabular-nums text-slate-400" style="text-align:center">${p.number != null ? safeHtml(p.number) : '—'}</td>
    <td class="text-left ys-pl-sticky-col" style="text-align:left">
      <div class="flex items-center gap-2.5 min-w-0">
        <div class="ys-pl-avatar">${safeHtml(initials)}</div>
        <div class="min-w-0">
          <div class="flex items-center gap-1.5">
            <span class="font-semibold text-white truncate">${safeHtml(p.name)}</span>
            ${p.position ? `<span class="rounded bg-slate-800 text-[10px] font-mono text-slate-300" style="padding:1px 5px">${safeHtml(p.position)}</span>` : ''}
          </div>
          ${teamSub ? `<div class="text-[11px] text-slate-400 truncate max-w-[190px]">${safeHtml(teamSub)}</div>` : ''}
        </div>
      </div>
    </td>
    <td class="text-center" style="text-align:center" onclick="event.stopPropagation()">
      <button type="button" class="ys-pl-status-btn ${isActive ? 'is-active' : 'is-inactive'}" onclick="showStatusPopup(event, '${p.id}', '${p.status || 'active'}')" title="Change player status">
        <span style="width:6px;height:6px;border-radius:50%;background:${isActive ? '#10b981' : '#64748b'}"></span>
        <span>${isActive ? 'Active' : 'Inactive'}</span>
      </button>
    </td>
    <td class="text-center font-mono tabular-nums text-slate-300" style="text-align:center">${gp || '—'}</td>
    <td class="text-center font-mono tabular-nums text-slate-300" style="text-align:center">${minVal}</td>
    <td class="text-center font-mono tabular-nums font-bold text-blue-400" style="text-align:center">${ptsVal}</td>
    <td class="text-center font-mono tabular-nums text-slate-200" style="text-align:center">${fgPair}</td>
    <td class="text-center font-mono tabular-nums text-slate-200" style="text-align:center">${fgPct}</td>
    <td class="text-center font-mono tabular-nums text-slate-300" style="text-align:center">${p3Pair}</td>
    <td class="text-center font-mono tabular-nums text-slate-300" style="text-align:center">${p3Pct}</td>
    <td class="text-center font-mono tabular-nums text-slate-300" style="text-align:center">${ftPair}</td>
    <td class="text-center font-mono tabular-nums text-slate-300" style="text-align:center">${ftPct}</td>
    <td class="text-center font-mono tabular-nums text-slate-300" style="text-align:center">${orbVal}</td>
    <td class="text-center font-mono tabular-nums text-slate-300" style="text-align:center">${drbVal}</td>
    <td class="text-center font-mono tabular-nums font-semibold text-slate-200" style="text-align:center">${rebVal}</td>
    <td class="text-center font-mono tabular-nums text-slate-200" style="text-align:center">${astVal}</td>
    <td class="text-center font-mono tabular-nums text-slate-300" style="text-align:center">${stlVal}</td>
    <td class="text-center font-mono tabular-nums text-slate-300" style="text-align:center">${blkVal}</td>
    <td class="text-center font-mono tabular-nums text-slate-300" style="text-align:center">${tovVal}</td>
    <td class="text-center font-mono tabular-nums text-amber-400" style="text-align:center">${pfVal}</td>
    <td class="text-center font-mono tabular-nums font-bold ${effColorClass}" style="text-align:center">${effVal}</td>
    <td class="text-center font-mono tabular-nums font-semibold text-cyan-400" style="text-align:center">${efgPct}</td>
  </tr>`;
}

// ---- Status popup (click on badge) ----
function showStatusPopup(event, playerId, currentStatus) {
  event.stopPropagation();
  document.getElementById('status-popup')?.remove();

  const popup = document.createElement('div');
  popup.id = 'status-popup';
  popup.style.cssText = `position:fixed;z-index:3000;background:#0f172a;border:1px solid #334155;
    border-radius:10px;padding:6px;box-shadow:0 12px 28px rgba(0,0,0,.6);min-width:150px`;

  const rect = event.target.getBoundingClientRect();
  popup.style.top = (rect.bottom + 6) + 'px';
  popup.style.left = Math.max(12, rect.left - 40) + 'px';

  popup.innerHTML = `
    <div style="font-size:10px;font-weight:700;color:#94a3b8;padding:4px 8px 6px;text-transform:uppercase;letter-spacing:.06em">Change Status</div>
    <button onclick="setPlayerStatus('${playerId}','active')"
      style="display:flex;align-items:center;gap:8px;width:100%;padding:7px 10px;background:none;border:none;
             cursor:pointer;color:#f8fafc;border-radius:6px;font-size:13px"
      onmouseover="this.style.background='rgba(16,185,129,.15)'" onmouseout="this.style.background='none'">
      <span style="width:8px;height:8px;border-radius:50%;background:#10b981;flex-shrink:0"></span> Active
      ${currentStatus === 'active' ? '<span style="margin-left:auto;font-size:11px;color:#34d399">✓</span>' : ''}
    </button>
    <button onclick="setPlayerStatus('${playerId}','inactive')"
      style="display:flex;align-items:center;gap:8px;width:100%;padding:7px 10px;background:none;border:none;
             cursor:pointer;color:#f8fafc;border-radius:6px;font-size:13px"
      onmouseover="this.style.background='rgba(148,163,184,.15)'" onmouseout="this.style.background='none'">
      <span style="width:8px;height:8px;border-radius:50%;background:#64748b;flex-shrink:0"></span> Inactive
      ${currentStatus === 'inactive' ? '<span style="margin-left:auto;font-size:11px;color:#94a3b8">✓</span>' : ''}
    </button>`;

  document.body.appendChild(popup);
  const close = (e) => { if (!popup.contains(e.target)) { popup.remove(); document.removeEventListener('click', close); } };
  setTimeout(() => document.addEventListener('click', close), 10);
}

async function setPlayerStatus(id, newStatus) {
  document.getElementById('status-popup')?.remove();
  const player = await txGet('players', id);
  if (!player || player.status === newStatus) return;
  player.status = newStatus;
  player.updated_at = now();
  await txPut('players', player);
  await audit('player', id, newStatus, {});
  toast(`${player.name} → ${newStatus}`, 'success');
  await filterPlayers();
}

function _aggregateScopedEntries(entries, { year = '', comp = '', level = '', ageGroup = '', gender = '', team = '' } = {}) {
  const matching = (entries || []).filter(e =>
    (!year || e.year === year) &&
    (!comp || e.competition === comp) &&
    (!level || e.level === level) &&
    (!(level === 'Club' && ageGroup) || e.ageGroup === ageGroup) &&
    (!gender || e.gender === gender) &&
    (!team || e.team === team)
  );
  if (!matching.length) return null;

  const agg = {
    gp: 0, minsSum: 0, minsGp: 0,
    pts: 0, fgm: 0, fga: 0, pm3: 0, pa3: 0, orb: 0, drb: 0, trb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, fta: 0, ftm: 0,
    teams: new Set(),
    competitions: new Set(),
  };
  for (const e of matching) {
    agg.gp += 1;
    if (e.minutes !== null && e.minutes !== undefined && !isNaN(Number(e.minutes))) {
      agg.minsSum += Number(e.minutes);
      agg.minsGp += 1;
    }
    agg.pts += e.pts;
    agg.fgm += e.fgm;
    agg.fga += e.fga;
    agg.pm3 += e.pm3;
    agg.pa3 += e.pa3 || 0;
    agg.ftm += e.ftm;
    agg.fta += e.fta;
    agg.orb += e.orb || 0;
    agg.drb += e.drb || 0;
    agg.trb += e.trb;
    agg.ast += e.ast;
    agg.stl += e.stl;
    agg.blk += e.blk;
    agg.tov += e.tov;
    agg.pf += e.pf || 0;
    if (e.team) agg.teams.add(e.team);
    if (e.competition) agg.competitions.add(e.competition);
  }
  return agg;
}

async function filterPlayers() {
  const searchRaw = document.getElementById('player-search')?.value || '';
  const search = searchRaw.toLowerCase();
  let year = document.getElementById('player-year-filter')?.value || '';
  let comp = document.getElementById('player-comp-filter')?.value || '';
  let level = document.getElementById('player-level-filter')?.value || '';
  const ageEl = document.getElementById('player-age-filter');
  const ageWrap = document.getElementById('player-age-filter-wrap');
  let ageGroup = level === 'Club' ? (ageEl?.value || '') : '';
  if (ageEl) {
    if (ageEl.style) ageEl.style.display = level === 'Club' ? '' : 'none';
    if (level !== 'Club') ageEl.value = '';
  }
  if (ageWrap?.style) {
    ageWrap.style.display = level === 'Club' ? '' : 'none';
  }
  const genderEl = document.getElementById('player-gender-filter');
  if (genderEl && typeof genderEl.querySelector === 'function') {
    const mixOpt = genderEl.querySelector('option[value="MIX"]');
    if (isMixGenderAllowed(level)) {
      if (!mixOpt && typeof genderEl.insertAdjacentHTML === 'function') {
        genderEl.insertAdjacentHTML('beforeend', '<option value="MIX">MIX</option>');
      }
    } else if (mixOpt) {
      const wasMix = genderEl.value === 'MIX';
      mixOpt.remove();
      if (wasMix) genderEl.value = '';
    }
  }
  let gender = genderEl?.value || '';
  const teamEl = document.getElementById('player-team-filter');
  let team = teamEl?.value || '';
  if (team !== state.playersTeam) {
    year = '';
    comp = '';
    level = '';
    ageGroup = '';
    gender = '';
    if (document.getElementById('player-year-filter')) document.getElementById('player-year-filter').value = '';
    if (document.getElementById('player-comp-filter')) document.getElementById('player-comp-filter').value = '';
    if (document.getElementById('player-level-filter')) document.getElementById('player-level-filter').value = '';
    if (ageEl) ageEl.value = '';
    if (genderEl) genderEl.value = '';
  }

  const data = window._playerDirCache || await _buildPlayerDirectoryData();
  const careerByPid = data.careerByPid;

  const facetRows = data.players.flatMap(p => (careerByPid[p.id]?.entries || []).map(e => ({
    year: e.year || '', competition: e.competition || '', level: e.level || '', gender: e.gender || '', team: e.team || '',
  })));
  const facetOptions = getFacetedFilterOptions(facetRows, { year, competition: comp, level, gender, team: team === '__no_match__' ? '' : team });
  let staleFacet = false;
  const refreshFacet = (id, field, selected, label) => {
    const select = document.getElementById(id);
    if (!select) return;
    const values = facetOptions[field].sort((a, b) => a.localeCompare(b));
    const active = values.includes(selected) ? selected : '';
    if (selected && !active) { select.value = ''; staleFacet = true; }
    select.innerHTML = `<option value="">${label}</option>` + values.map(value => `<option value="${String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}" ${active === value ? 'selected' : ''}>${value === 'Putra' ? 'Men' : value === 'Putri' ? 'Women' : safeHtml(value)}</option>`).join('');
  };
  refreshFacet('player-year-filter', 'year', year, 'All Years');
  refreshFacet('player-comp-filter', 'competition', comp, 'All Competitions');
  refreshFacet('player-level-filter', 'level', level, 'All Levels');
  refreshFacet('player-gender-filter', 'gender', gender, 'All Genders');
  if (staleFacet) return filterPlayers();

  // Cascade Team options based on selected Year, Competition, Level, Age Group, and Gender
  const teamPlayerCounts = new Map();
  const scopedTeamsSet = new Set();
  for (const p of data.players) {
    const entries = careerByPid[p.id]?.entries;
    if (!entries) continue;
    const seenTeamsForPlayer = new Set();
    for (const e of entries) {
      if (year && e.year !== year) continue;
      if (comp && e.competition !== comp) continue;
      if (level && e.level !== level) continue;
      if (level === 'Club' && ageGroup && e.ageGroup !== ageGroup) continue;
      if (gender && e.gender !== gender) continue;
      if (e.team) {
        scopedTeamsSet.add(e.team);
        seenTeamsForPlayer.add(e.team);
      }
    }
    for (const t of seenTeamsForPlayer) {
      teamPlayerCounts.set(t, (teamPlayerCounts.get(t) || 0) + 1);
    }
  }

  if (teamEl) {
    const scopedTeams = facetOptions.team.sort((a, b) => a.localeCompare(b));
    if (team && team !== '__no_match__' && !scopedTeamsSet.has(team)) team = '';
    teamEl.innerHTML = `<option value="">— Select Team —</option>` +
      `<option value="__no_match__" ${team === '__no_match__' ? 'selected' : ''}>Not Yet Playing (New Roster)</option>` +
      scopedTeams.map(t => `<option value="${t.replace(/"/g, '&quot;')}" ${team === t ? 'selected' : ''}>${safeHtml(t)}</option>`).join('');
  }

  // Persist filter choices in state & sessionStorage
  state.playersSearch = searchRaw;
  state.playersYear = year;
  state.playersComp = comp;
  state.playersLevel = level;
  state.playersAgeGroup = ageGroup;
  state.playersGender = gender;
  if (team === '__no_match__') state.playersTeam = '';
  else if (team !== state.playersTeam) state.playersTeam = setActiveTeam(team);
  else state.playersTeam = syncActiveTeam('playersTeam');
  _persistPlayersFilters();
  _updatePlayersHeroMeta();

  const matchesSearch = p => !search || (p.name || '').toLowerCase().includes(search) || (p.number + '').includes(search);
  const matchesUnplayedMeta = p =>
    (!level || !p.level || p.level === level) &&
    (!gender || !p.gender || p.gender === gender);

  if (team === '__no_match__') {
    const unplayed = data.players.filter(p =>
      !_isLegacyOpponentOrphan(p, careerByPid) &&
      !(careerByPid[p.id]?.entries?.length) &&
      matchesSearch(p) &&
      matchesUnplayedMeta(p)
    );
    unplayed.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    document.getElementById('players-grid').innerHTML = renderPlayersGrid(
      unplayed.filter(p => p.status === 'active'),
      unplayed.filter(p => p.status !== 'active'),
      {}
    );
    return;
  }

  if (team) {
    const scopedStatsByPid = {};
    const players = [];
    for (const p of data.players) {
      if (!matchesSearch(p)) continue;
      const scoped = _aggregateScopedEntries(careerByPid[p.id]?.entries, { year, comp, level, ageGroup, gender, team });
      if (!scoped) continue;
      scopedStatsByPid[p.id] = scoped;
      players.push(p);
    }
    players.sort((a, b) => (a.number ?? 999) - (b.number ?? 999) || String(a.name).localeCompare(String(b.name)));

    document.getElementById('players-grid').innerHTML = renderPlayersGrid(
      players.filter(p => p.status === 'active'),
      players.filter(p => p.status !== 'active'),
      scopedStatsByPid
    );
    return;
  }

  if (search) {
    const scopedStatsByPid = {};
    const players = [];
    for (const p of data.players) {
      if (!matchesSearch(p)) continue;
      const entries = careerByPid[p.id]?.entries;
      if (entries?.length) {
        const scoped = _aggregateScopedEntries(entries, { year, comp, level, ageGroup, gender, team });
        if (!scoped) continue;
        scopedStatsByPid[p.id] = scoped;
        players.push(p);
      } else if (!year && !comp && !ageGroup && !team && !_isLegacyOpponentOrphan(p, careerByPid) && matchesUnplayedMeta(p)) {
        players.push(p);
      }
    }
    players.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    document.getElementById('players-grid').innerHTML = renderPlayersGrid(
      players.filter(p => p.status === 'active'),
      players.filter(p => p.status !== 'active'),
      scopedStatsByPid
    );
    return;
  }

  const unplayed = (!year && !comp && !ageGroup)
    ? data.players
      .filter(p => !_isLegacyOpponentOrphan(p, careerByPid) && !(careerByPid[p.id]?.entries?.length) && matchesUnplayedMeta(p))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)))
    : [];

  const quickPickTeams = [...teamPlayerCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 6);

  document.getElementById('players-grid').innerHTML = `
    <section class="ys-pl-empty rounded-2xl border border-slate-800 bg-[#0b1120] text-center" style="margin-bottom:${unplayed.length ? '16px' : '0'}">
      <div class="w-12 h-12 rounded-2xl bg-blue-600/15 border border-blue-500/30 text-blue-400 flex items-center justify-center" style="margin:0 auto 12px">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 000 18M12 3a14 14 0 010 18"/></svg>
      </div>
      <h2 class="text-base sm:text-lg font-extrabold text-white" style="margin:0">Select a Team to View Players</h2>
      <div class="text-xs sm:text-sm text-slate-400" style="margin:6px auto 0;max-width:460px">
        Choose a team from the filter bar above, search by player name, or tap one of the active teams below.
      </div>
      ${quickPickTeams.length ? `
        <div class="flex flex-wrap items-center justify-center gap-2.5" style="margin-top:20px">
          ${quickPickTeams.map(([tm, count]) => `
            <div role="button" tabindex="0" onclick="quickPickPlayersTeam('${encodeParam(tm)}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();quickPickPlayersTeam('${encodeParam(tm)}');}" class="ys-pl-quick inline-flex items-center gap-2 rounded-xl bg-[#131c31] hover:bg-blue-600/20 border border-slate-700 hover:border-blue-500/50 text-xs font-bold text-slate-200 hover:text-white transition cursor-pointer">
              <span>${safeHtml(tm)}</span>
              <span class="rounded bg-slate-800 text-[10px] font-mono text-slate-400" style="padding:2px 6px">${count} PL</span>
            </div>
          `).join('')}
        </div>
      ` : ''}
    </section>
    ${unplayed.length ? `
      <div style="margin-bottom:8px;font-size:11px;font-weight:800;color:#94a3b8;text-transform:uppercase;letter-spacing:.06em">
        Not Yet Playing / New Roster (${unplayed.length})
      </div>
      ${renderPlayersGrid(
    unplayed.filter(p => p.status === 'active'),
    unplayed.filter(p => p.status !== 'active'),
    {}
  )}
    ` : ''}`;
}

function syncPlayerFormMixGenderOption(level) {
  const sel = document.getElementById('p-gender');
  if (!sel) return;
  const allow = isMixGenderAllowed(level);
  const opt = typeof sel.querySelector === 'function' ? sel.querySelector('option[value="MIX"]') : null;
  if (allow) {
    if (!opt && typeof sel.insertAdjacentHTML === 'function') {
      sel.insertAdjacentHTML('beforeend', '<option value="MIX">MIX</option>');
    }
  } else if (opt) {
    const wasMix = sel.value === 'MIX';
    opt.remove();
    if (wasMix) sel.value = 'Putra';
  }
}

async function showPlayerModal(id = null) {
  let player = null;
  if (id) player = await txGet('players', id);
  const positions = ['PG', 'SG', 'SF', 'PF', 'C'];
  showModal(`${id ? 'Edit' : 'Add'} Player`, `
    <div class="form-group"><label class="form-label">Full Name *</label>
      <input class="form-input" id="p-name" value="${player?.name || ''}" placeholder="Full player name"></div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Position</label>
        <select class="form-select" id="p-pos">
          <option value="">Select…</option>
          ${positions.map(pos => `<option value="${pos}" ${player?.position === pos ? 'selected' : ''}>${pos}</option>`).join('')}
        </select></div>
      <div class="form-group"><label class="form-label">Height (cm)</label>
        <input class="form-input" id="p-height" value="${player?.height || ''}" placeholder="e.g. 185"></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Date of Birth</label>
        <input class="form-input" id="p-dob" type="date" value="${player?.dob || ''}"></div>
      <div class="form-group"><label class="form-label">Dominant Hand</label>
        <select class="form-select" id="p-hand">
          <option value="">Select…</option>
          <option value="Right" ${player?.dominant_hand === 'Right' ? 'selected' : ''}>Right</option>
          <option value="Left"  ${player?.dominant_hand === 'Left' ? 'selected' : ''}>Left</option>
          <option value="Both"  ${player?.dominant_hand === 'Both' ? 'selected' : ''}>Both</option>
        </select></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Gender</label>
        <select class="form-select" id="p-gender">
          <option value="">Select…</option>
          <option value="Putra" ${player?.gender === 'Putra' ? 'selected' : ''}>Putra</option>
          <option value="Putri" ${player?.gender === 'Putri' ? 'selected' : ''}>Putri</option>
          ${isMixGenderAllowed(player?.level) ? `<option value="MIX" ${player?.gender === 'MIX' ? 'selected' : ''}>MIX</option>` : ''}
        </select></div>
      <div class="form-group"><label class="form-label">Level</label>
        <select class="form-select" id="p-level" onchange="syncPlayerFormMixGenderOption(this.value)">
          <option value="">Select…</option>
          ${BSM_LEVELS.map(lv => `<option value="${lv}" ${player?.level === lv ? 'selected' : ''}>${lv}</option>`).join('')}
        </select></div>
    </div>
    <div class="form-group"><label class="form-label">Coach Notes</label>
      <textarea class="form-textarea" id="p-notes" placeholder="Optional notes…">${player?.notes || ''}</textarea></div>
  `, async () => {
    const name = document.getElementById('p-name').value.trim();
    if (!name) { toast('Player name is required', 'error'); return false; }
    const obj = {
      id: id || uuid(),
      name,
      number: player?.number ?? null,
      position: document.getElementById('p-pos').value || null,
      height: document.getElementById('p-height').value || null,
      dob: document.getElementById('p-dob').value || null,
      dominant_hand: document.getElementById('p-hand').value || null,
      gender: document.getElementById('p-gender').value || null,
      level: document.getElementById('p-level').value || null,
      notes: document.getElementById('p-notes').value.trim() || null,
      status: player?.status || 'active',
      created_at: player?.created_at || now(),
      updated_at: now(),
    };
    await txPut('players', obj);
    await audit('player', obj.id, id ? 'update' : 'create', { name });
    toast(`Player ${id ? 'updated' : 'added'}: ${name}`, 'success');
    closeModal();
    await renderPlayers();
  });
}

// ---- Delete player ----
async function deletePlayer(id) {
  const player = await txGet('players', id);
  if (!player) { toast('Player not found', 'error'); return; }
  const [rosters, pms] = await Promise.all([
    txGetAll('match_rosters', 'player_id', id),
    txGetAll('player_match_stats', 'player_id', id),
  ]);
  const hasHistory = rosters.length || pms.length;
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const body = `
    <p style="font-size:13px;line-height:1.6">Delete <strong>${esc(player.name)}</strong>${player.number != null ? ' (#' + esc(player.number) + ')' : ''} permanently?</p>
    ${hasHistory ? `<div style="margin-top:10px;padding:10px;background:var(--bg-elevated);border-radius:var(--radius-sm);font-size:12px;line-height:1.6">
      <span style="color:var(--accent-warning);font-weight:600">⚠ This player has history:</span><br>
      ${rosters.length} match rosters, ${pms.length} player stat rows.<br>
      All associated records will be removed and team stats in related matches may change.
      If just inactive, it is safer to set the status to <strong>inactive</strong>.</div>` : ''}
    <p style="font-size:12px;color:var(--text-muted);margin-top:10px">This action cannot be undone. Make a backup first if unsure.</p>`;
  showModal('Delete Player', body, async () => {
    closeModal();
    try {
      for (const r of rosters) await txDelete('match_rosters', r.id);
      for (const s of pms) await txDelete('player_match_stats', s.id);
      await txDelete('players', id);
      await audit('player', id, 'delete', { name: player.name });
      toast(`Player deleted: ${player.name}`, 'success');
    } catch (err) {
      toast('Failed to delete: ' + err.message, 'error');
      console.error(err);
    }
    await renderPlayers();
  }, 'Delete');
}

// ---- Career Stats (averages + Efficiency + Minutes) ----
function _generateShareToken() {
  const chars = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 12; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

async function _getPlayerShareConfig(playerId) {
  const existing = await getSetting(`share_player_${playerId}`, null);
  if (existing && existing.token) return existing;
  return { token: _generateShareToken(), playerId, enabled: false };
}

function _buildShareUrls(token) {
  const origin = window.location.origin;
  const shareUrl = `${origin}/?share=${encodeURIComponent(token)}`;
  const apiUrl = `${origin}/api/player-report?token=${encodeURIComponent(token)}`;
  const iframeCode = `<iframe src="${shareUrl}" width="100%" height="760" style="border:none;border-radius:12px;overflow:hidden;" loading="lazy"></iframe>`;
  return { shareUrl, apiUrl, iframeCode };
}

function _renderSharePanelHtml(cfg) {
  const { shareUrl, apiUrl, iframeCode } = _buildShareUrls(cfg.token);
  return `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:${cfg.enabled ? '12px' : '0'}">
      <div>
        <div style="font-size:13px;font-weight:700;color:var(--text-primary)">Share ke Website (Hanya Pemain Ini)</div>
        <div style="font-size:11px;color:var(--text-muted)">Aktifkan agar hanya statistik pemain ini yang bisa diakses lewat link, iframe, atau API.</div>
      </div>
      <label style="display:inline-flex;align-items:center;gap:8px;cursor:pointer;font-size:12px;font-weight:600;color:${cfg.enabled ? 'var(--accent-success)' : 'var(--text-muted)'}">
        <input type="checkbox" id="player-share-toggle" ${cfg.enabled ? 'checked' : ''} onchange="togglePlayerShareEnabled('${cfg.playerId}')" style="width:16px;height:16px;accent-color:var(--accent-primary);cursor:pointer">
        <span>${cfg.enabled ? 'Aktif' : 'Nonaktif'}</span>
      </label>
    </div>
    ${cfg.enabled ? `
      <div style="display:flex;flex-direction:column;gap:8px">
        <div>
          <div style="font-size:11px;color:var(--text-muted);margin-bottom:3px">Direct Link</div>
          <div style="display:flex;gap:6px">
            <input id="share-url-input" class="form-input" readonly value="${escapeHtml(shareUrl)}" style="font-size:12px;padding:6px 10px">
            <button type="button" class="btn btn-secondary btn-sm" onclick="copyShareField('share-url-input','Direct Link')">Copy</button>
          </div>
        </div>
        <div>
          <div style="font-size:11px;color:var(--text-muted);margin-bottom:3px">Embed &lt;iframe&gt; untuk Website</div>
          <div style="display:flex;gap:6px">
            <input id="share-iframe-input" class="form-input" readonly value="${escapeHtml(iframeCode)}" style="font-size:12px;padding:6px 10px">
            <button type="button" class="btn btn-secondary btn-sm" onclick="copyShareField('share-iframe-input','Embed Code')">Copy</button>
          </div>
        </div>
        <div>
          <div style="font-size:11px;color:var(--text-muted);margin-bottom:3px">JSON API URL (Auto-update)</div>
          <div style="display:flex;gap:6px">
            <input id="share-api-input" class="form-input" readonly value="${escapeHtml(apiUrl)}" style="font-size:12px;padding:6px 10px">
            <button type="button" class="btn btn-secondary btn-sm" onclick="copyShareField('share-api-input','API URL')">Copy</button>
          </div>
        </div>
      </div>
    ` : ''}`;
}

async function togglePlayerSharePanel() {
  const panel = document.getElementById('player-share-panel');
  if (!panel) return;
  const isHidden = panel.style.display === 'none';
  panel.style.display = isHidden ? 'block' : 'none';
  if (isHidden && window._statsCtx?.player) {
    const cfg = await _getPlayerShareConfig(window._statsCtx.player.id);
    panel.innerHTML = _renderSharePanelHtml(cfg);
  }
}

async function togglePlayerShareEnabled(playerId) {
  const toggle = document.getElementById('player-share-toggle');
  const enabled = Boolean(toggle?.checked);
  const existing = await _getPlayerShareConfig(playerId);
  const updated = {
    token: existing.token,
    playerId,
    enabled,
    updatedAt: new Date().toISOString(),
  };
  await setSetting(`share_player_${playerId}`, updated);
  await setSetting(`share_token_${updated.token}`, {
    playerId,
    enabled,
    updatedAt: updated.updatedAt,
  });
  if (typeof forceSyncNow === 'function' && navigator.onLine) {
    forceSyncNow().catch(() => { });
  } else if (typeof _scheduleFlush === 'function') {
    _scheduleFlush(0);
  }
  const panel = document.getElementById('player-share-panel');
  if (panel) panel.innerHTML = _renderSharePanelHtml(updated);
  toast(enabled ? 'Share link diaktifkan & disinkronkan ke cloud!' : 'Share link dinonaktifkan.', enabled ? 'success' : 'info');
}

async function copyShareField(inputId, label) {
  const input = document.getElementById(inputId);
  if (!input) return;
  try {
    await navigator.clipboard.writeText(input.value);
    toast(`${label} copied!`, 'success');
  } catch {
    input.select();
    document.execCommand('copy');
    toast(`${label} copied!`, 'success');
  }
}

async function downloadPlayerStatsJpg() {
  const card = document.getElementById('stats-export-card');
  const btn = document.getElementById('stats-download-jpg-btn');
  const player = window._statsCtx?.player;
  if (!card || !player) return;

  const prevText = btn ? btn.textContent : '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Generating…';
  }
  try {
    const scope = [
      document.getElementById('stats-year-sel')?.value,
      document.getElementById('stats-comp-sel')?.value,
      document.getElementById('stats-team-sel')?.value,
    ].filter(Boolean).join('_');
    await downloadElementAsJpg(card, player.name, scope);
    toast('JPG downloaded!', 'success');
  } catch (err) {
    console.error('[BSM] JPG export failed:', err);
    toast('Failed to generate JPG', 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = prevText;
    }
  }
}

let _cachedModalShots = null;
let _cachedModalShotsAt = 0;
let _statsModalCourtMode = 'dots'; // 'dots' | 'heatmap'

async function _loadModalMatchShotsCached() {
  const now = Date.now();
  if (_cachedModalShots && now - _cachedModalShotsAt < 60_000) return _cachedModalShots;
  const rows = await txGetAll('match_shots').catch(() => []);
  _cachedModalShots = rows;
  _cachedModalShotsAt = now;
  return rows;
}

function _computeModalScoutingContext({
  player, playerMatchEntries, completed, gsMap, players, rosters, pmsMap, matchShots,
  compFilter = '', teamFilter = '', yearFilter = '',
}) {
  let scopedMatches = completed || [];
  if (yearFilter) scopedMatches = scopedMatches.filter(m => extractMatchYear(m) === yearFilter);
  if (compFilter) scopedMatches = scopedMatches.filter(m => m.competition === compFilter);

  let filteredEntries = playerMatchEntries;
  if (compFilter) filteredEntries = filteredEntries.filter(x => x.m.competition === compFilter);
  if (teamFilter) filteredEntries = filteredEntries.filter(x => x.team === teamFilter);
  if (yearFilter) filteredEntries = filteredEntries.filter(x => extractMatchYear(x.m) === yearFilter);

  let targetTeam = teamFilter;
  if (!targetTeam && filteredEntries.length) {
    const counts = new Map();
    for (const e of filteredEntries) {
      if (e.team) counts.set(e.team, (counts.get(e.team) || 0) + 1);
    }
    targetTeam = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  }

  const normName = str => String(str || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const scopedMatchIds = new Set(scopedMatches.map(m => String(m.id || '')).filter(Boolean));
  const scopedGsIds = new Set(
    scopedMatches.map(m => {
      const gs = gsMap[m.id];
      const raw = m?.gs_match_id ?? m?.external_id ?? gs?.gsMatchId ?? gs?.matchId ?? '';
      if (raw !== '' && raw != null) return String(raw).trim();
      const hit = String(m?.id || '').match(/(\d{5,})$/);
      return hit ? hit[1] : '';
    }).filter(Boolean),
  );
  const eventShots = (matchShots || []).filter(s =>
    scopedGsIds.has(String(s.gs_match_id || '')) || scopedMatchIds.has(String(s.match_id || s.matchId || '')),
  );
  const tTeamNorm = normName(targetTeam);
  const tPlayerNorm = normName(player.name);
  const tNo = player.number != null ? String(player.number).trim() : '';
  const playerShots = eventShots.filter(s => {
    const st = normName(s.team_name);
    if (st && tTeamNorm && st !== tTeamNorm && !st.includes(tTeamNorm) && !tTeamNorm.includes(st)) return false;
    if (tNo && s.player_number != null && String(s.player_number).trim() === tNo) return true;
    return normName(s.player_name) === tPlayerNorm;
  });

  const report = targetTeam ? buildPlayerReportData({
    scopedMatches,
    teamName: targetTeam,
    playerName: player.name,
    gsMap,
    players,
    rosters,
    pmsMap,
  }) : null;

  let ovr = null;
  let archetype = '';
  let usgPctVal = null;
  let atRimFreq = null;

  if (report?.stats) {
    if (report.stats.hybrid) {
      report.stats.hybrid.atRimFreq = computeAtRimFreq(playerShots, report.stats.pa2, report.stats.fga);
      atRimFreq = report.stats.hybrid.atRimFreq;
      usgPctVal = report.stats.hybrid.usgPctVal ?? null;
    }
    archetype = derivePlayerArchetype(report.stats);
    ovr = report.stats.ratings?.ovr ?? null;
  } else {
    atRimFreq = computeAtRimFreq(playerShots, 0, 0);
  }

  return { ovr, archetype, usgPctVal, atRimFreq, playerShots, eventShots, targetTeam };
}

function _buildModalShotLocationHtml({ playerShots = [], eventShots = [], courtMode = 'dots' } = {}) {
  const pts = playerShots.map(extractShotHalfCourtPoint).filter(p => p && !p.isFt);
  const made = pts.filter(p => p.made).length;
  const total = pts.length;
  const isHeatmap = courtMode === 'heatmap';

  const zones = computeShotZones(pts);
  const byId = Object.fromEntries(zones.map(z => [z.id, z]));
  const sumBucket = (ids) => {
    let att = 0; let m = 0;
    for (const id of ids) {
      const z = byId[id];
      if (!z) continue;
      att += z.att;
      m += z.made;
    }
    const share = total > 0 ? (att / total) * 100 : 0;
    const fg = att > 0 ? (m / att) * 100 : null;
    return { att, made: m, share, fg };
  };
  const buckets = [
    { label: 'Restricted Paint', color: '#3b82f6', ...sumBucket(['restricted_paint']) },
    { label: 'Mid-Range', color: '#f59e0b', ...sumBucket(['left_midrange', 'right_midrange', 'left_elbow', 'right_elbow']) },
    { label: '3-Point Arc', color: '#10b981', ...sumBucket(['left_corner_3', 'right_corner_3', 'right_wing_3', 'top_key_3', 'left_wing_3']) },
  ];

  let courtMarkup = '';
  if (!total) {
    courtMarkup = `<div style="padding:24px 12px;text-align:center;color:var(--text-muted);font-size:12px">No shot coordinates available for the selected filters.</div>`;
  } else if (isHeatmap) {
    courtMarkup = buildHexHeatmapMarkup({
      shots: playerShots,
      baselineShots: eventShots,
      infoElementId: 'stats-modal-heatmap-info',
      maxWidth: '100%',
      showZonePct: true,
      showInfoText: false,
    });
  } else {
    const dots = pts.map(p => {
      const fill = p.made ? '#10b981' : '#f43f5e';
      return `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="26" fill="${fill}" fill-opacity="0.92" stroke="#0b1120" stroke-width="6"/>`;
    }).join('');
    courtMarkup = `
      <div style="width:100%;max-width:300px;margin:0 auto;border-radius:10px;overflow:hidden;border:1px solid var(--border);background:#131c2e">
        ${buildHalfCourtSvgMarkup({ shotDotsMarkup: dots, svgStyle: 'width:100%;height:auto;display:block' })}
      </div>
      <div style="display:flex;justify-content:center;gap:14px;margin-top:6px;font-size:11px;font-weight:700;color:var(--text-muted)">
        <span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#10b981;margin-right:5px"></span>MADE (${made})</span>
        <span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#f43f5e;margin-right:5px"></span>MISSED (${total - made})</span>
      </div>`;
  }

  return `
    <div style="margin-top:14px;padding:12px;border-radius:10px;background:var(--bg-elevated);border:1px solid var(--border)">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;flex-wrap:wrap">
        <span style="font-size:11px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--text-muted)">SHOT LOCATION</span>
        <div style="display:inline-flex;gap:4px;padding:3px;border-radius:8px;background:var(--bg-surface);border:1px solid var(--border)" data-export-ignore="true">
          <button type="button" class="btn btn-sm ${!isHeatmap ? 'btn-primary' : 'btn-secondary'}" style="padding:3px 9px;font-size:11px" onclick="setStatsModalCourtMode('dots')">Dots</button>
          <button type="button" class="btn btn-sm ${isHeatmap ? 'btn-primary' : 'btn-secondary'}" style="padding:3px 9px;font-size:11px" onclick="setStatsModalCourtMode('heatmap')">Heatmap + %</button>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:12px;align-items:center">
        <div>${courtMarkup}</div>
        <div style="display:flex;flex-direction:column;gap:10px">
          ${buckets.map(b => `
            <div>
              <div style="display:flex;justify-content:space-between;align-items:baseline;font-size:11px;margin-bottom:4px">
                <span style="font-weight:700;color:var(--text-primary)">${b.label}</span>
                <span style="font-variant-numeric:tabular-nums;color:var(--text-muted)">
                  <strong style="color:var(--text-primary)">${Math.round(b.share)}%</strong>${b.att > 0 ? ` · ${b.made}/${b.att} (${Math.round(b.fg)}%)` : ''}
                </span>
              </div>
              <div style="height:6px;border-radius:999px;background:var(--bg-surface);overflow:hidden">
                <div style="width:${Math.max(0, Math.min(100, b.share)).toFixed(1)}%;height:100%;background:${b.color};border-radius:999px"></div>
              </div>
            </div>`).join('')}
        </div>
      </div>
    </div>`;
}

async function showPlayerStats(id) {
  const [data, matchShots] = await Promise.all([
    Promise.resolve(window._playerDirCache || _buildPlayerDirectoryData()),
    _loadModalMatchShotsCached(),
  ]);
  const player = data.players.find(p => p.id === id) || await txGet('players', id);
  if (!player) return;

  const { completed, gsMap, rosters, pmsMap, players } = data;
  const playerMatchEntries = buildPlayerMatchEntries({
    player, completed, gsMap, rosters, pmsMap,
  });

  const pComps = [...new Set(playerMatchEntries.map(x => x.m.competition).filter(Boolean))].sort();
  const pTeams = [...new Set(playerMatchEntries.map(x => x.team).filter(Boolean))].sort();
  const pYears = [...new Set(playerMatchEntries.map(x => extractMatchYear(x.m)).filter(Boolean))].sort((a, b) => b.localeCompare(a));

  function buildScouting(compFilter, teamFilter, yearFilter) {
    return _computeModalScoutingContext({
      player, playerMatchEntries, completed, gsMap, players, rosters, pmsMap, matchShots,
      compFilter, teamFilter, yearFilter,
    });
  }

  function renderHeaderBadgesHtml(scouting) {
    const parts = [];
    if (scouting.ovr != null) {
      parts.push(`<span style="display:inline-flex;align-items:center;padding:2px 8px;border-radius:6px;background:rgba(16,185,129,0.14);border:1px solid rgba(16,185,129,0.35);color:#34d399;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:11px;font-weight:800">OVR ${scouting.ovr}</span>`);
    }
    if (scouting.archetype) {
      parts.push(`<span style="display:inline-flex;align-items:center;padding:2px 8px;border-radius:6px;background:rgba(59,130,246,0.16);border:1px solid rgba(96,165,250,0.4);color:#93c5fd;font-size:10px;font-weight:800;letter-spacing:.06em;text-transform:uppercase">${escapeHtml(scouting.archetype)}</span>`);
    }
    return parts.join('');
  }

  function renderStatsForScope(compFilter, teamFilter, yearFilter = '') {
    const scouting = buildScouting(compFilter, teamFilter, yearFilter);
    const shotLocationHtml = _buildModalShotLocationHtml({
      playerShots: scouting.playerShots,
      eventShots: scouting.eventShots,
      courtMode: _statsModalCourtMode,
    });
    return {
      bodyHtml: renderPlayerStatsBodyHtml(playerMatchEntries, compFilter, teamFilter, yearFilter, {
        atRimFreq: scouting.atRimFreq,
        usgPctVal: scouting.usgPctVal,
        shotLocationHtml,
      }),
      badgesHtml: renderHeaderBadgesHtml(scouting),
      scouting,
    };
  }

  const initView = renderStatsForScope('', '', '');

  const root = document.getElementById('modal-root');
  root.innerHTML = `
  <div class="modal-overlay" onclick="if(event.target===this)closeModal()">
    <div class="modal" style="max-width:640px">
      <div id="stats-export-card" style="background:var(--bg-surface);border-radius:10px;padding:4px">
        <div class="modal-header">
          <div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <div class="modal-title">${escapeHtml(player.name)} — Stats</div>
              <span id="stats-header-scouting-badges" style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap">${initView.badgesHtml}</span>
            </div>
            <div style="font-size:11px;color:var(--text-muted)">${escapeHtml([player.position || '', pTeams.length ? pTeams.join(', ') : ''].filter(Boolean).join(' · '))}</div>
          </div>
          <button class="modal-close" data-export-ignore="true" onclick="closeModal()">✕</button>
        </div>
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:14px;flex-wrap:wrap">
          <select class="form-select" id="stats-year-sel" onchange="refreshPlayerStatsView()" style="width:auto;min-width:105px;font-size:13px">
            <option value="">All Years</option>
            ${pYears.map(y => `<option value="${escapeHtml(y)}">${escapeHtml(y)}</option>`).join('')}
          </select>
          <select class="form-select" id="stats-comp-sel" onchange="refreshPlayerStatsView()" style="width:auto;min-width:170px;font-size:13px">
            <option value="">All Competitions</option>
            ${pComps.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}
          </select>
          <select class="form-select" id="stats-team-sel" onchange="refreshPlayerStatsView()" style="width:auto;min-width:160px;font-size:13px">
            <option value="">All Teams</option>
            ${pTeams.map(t => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join('')}
          </select>
        </div>
        <div id="stats-modal-body">${initView.bodyHtml}</div>
      </div>

      <div id="player-share-panel" style="display:none;margin-top:12px;padding:12px;border-radius:10px;background:var(--bg-elevated);border:1px solid var(--border)"></div>

      <div class="modal-footer" style="justify-content:space-between;flex-wrap:wrap;gap:8px">
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button class="btn btn-secondary btn-sm" onclick="closeModal();showPlayerModal('${player.id}')">Edit</button>
          <button class="btn btn-danger btn-sm" onclick="closeModal();deletePlayer('${player.id}')">Delete</button>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" id="stats-scouting-card-btn" class="btn btn-secondary btn-sm" onclick="openScoutingCardFromModal()">Scouting Card</button>
          <button type="button" id="stats-download-jpg-btn" class="btn btn-secondary btn-sm" onclick="downloadPlayerStatsJpg()">Download JPG</button>
          <button type="button" class="btn btn-primary btn-sm" onclick="togglePlayerSharePanel()">Share ke Website</button>
          <button class="btn btn-secondary btn-sm" onclick="closeModal()">Close</button>
        </div>
      </div>
    </div>
  </div>`;

  window._statsCtx = { renderStatsForScope, player, targetTeam: initView.scouting.targetTeam };
}

function refreshPlayerStatsView() {
  const compSel = document.getElementById('stats-comp-sel')?.value || '';
  const teamSel = document.getElementById('stats-team-sel')?.value || '';
  const yearSel = document.getElementById('stats-year-sel')?.value || '';
  const ctx = window._statsCtx;
  if (!ctx) return;
  const view = ctx.renderStatsForScope(compSel, teamSel, yearSel);
  ctx.targetTeam = view.scouting.targetTeam;
  const bodyEl = document.getElementById('stats-modal-body');
  if (bodyEl) bodyEl.innerHTML = view.bodyHtml;
  const badgesEl = document.getElementById('stats-header-scouting-badges');
  if (badgesEl) badgesEl.innerHTML = view.badgesHtml;
}

function setStatsModalCourtMode(mode) {
  _statsModalCourtMode = mode === 'heatmap' ? 'heatmap' : 'dots';
  refreshPlayerStatsView();
}

async function openScoutingCardFromModal() {
  const ctx = window._statsCtx;
  if (!ctx?.player) return;
  const year = document.getElementById('stats-year-sel')?.value || '';
  const competition = document.getElementById('stats-comp-sel')?.value || '';
  const teamSel = document.getElementById('stats-team-sel')?.value || '';
  const team = teamSel || ctx.targetTeam || '';
  closeModal();
  if (team) setActiveTeam(team);
  await openPlayerReport({
    year,
    competition,
    team,
    playerName: ctx.player.name,
    tab: 'rating',
  });
  if (typeof window.openPlayerCardPreviewModal === 'function') {
    window.openPlayerCardPreviewModal();
  }
}

Object.assign(window, {
  _fmtMinutesAvg,
  _buildPlayerDirectoryData,
  renderPlayers,
  clearPlayersFilters,
  quickPickPlayersTeam,
  changePlayersStatMode,
  sortPlayersBy,
  exportActivePlayersBoxScore,
  renderPlayersGrid,
  playerRow,
  showStatusPopup,
  setPlayerStatus,
  filterPlayers,
  showPlayerModal,
  syncPlayerFormMixGenderOption,
  deletePlayer,
  showPlayerStats,
  refreshPlayerStatsView,
  setStatsModalCourtMode,
  openScoutingCardFromModal,
  togglePlayerSharePanel,
  togglePlayerShareEnabled,
  copyShareField,
  downloadPlayerStatsJpg,
});
export { renderPlayers, _buildPlayerDirectoryData, filterPlayers, _aggregateScopedEntries };
