import { state } from '../../config/state.js';
import { BSM_CLUB_AGES, BSM_LEVELS, isMixGenderAllowed, normalizeGenderForLevel } from '../../config/constants.js';
import {
  buildPlayerMatchEntries,
  extractMatchYear,
  renderPlayerStatsBodyHtml,
  downloadElementAsJpg,
} from '../../services/player-report.js';
import {
  extractMatchMeta,
  matchRecordKeys,
  normalizeBoxRow,
  resolvePmsTeam,
} from '../../core/match-utils.js';

// ============================================================
// PLAYERS (Multi-Team & Career Averages)
// ============================================================
function _fmtMinutesAvg(totalMins, gp) {
  if (!gp || totalMins == null || totalMins <= 0) return '—';
  const avgMin = totalMins / gp;
  const totalSec = Math.round(avgMin * 60);
  const mm = Math.floor(totalSec / 60);
  const ss = totalSec % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

async function _buildPlayerDirectoryData() {
  const [players, matches, rosters, pmStats] = await Promise.all([
    txGetAll('players'),
    txGetAll('matches'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
  ]);

  const completed = matches.filter(m => m.status === 'completed' || m.status === 'archived');
  const gsEntries = await Promise.all(completed.map(m => getSetting(`gs_match_${m.id}`, null)));
  const gsMap = Object.fromEntries(completed.map((m, i) => [m.id, gsEntries[i]]));

  // Indeks pms per match+player
  const pmsMap = {};
  for (const s of pmStats) {
    pmsMap[`${s.match_id}_${s.player_id || s.player_name}`] = s;
  }

  // Indeks player by id & lowercase name untuk mencocokkan data Genius Sports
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
        pts: 0, fgm: 0, fga: 0, pm3: 0, drb: 0, trb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, fta: 0, ftm: 0,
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
    c.ftm += stats.ftm;
    c.fta += stats.fta;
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
      ftm: stats.ftm,
      fta: stats.fta,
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
    if (m.competition) allCompsSet.add(m.competition);

    const gs = gsMap[m.id];
    const meta = extractMatchMeta(m, gs);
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
          const drb = row.drb != null ? row.drb : 0;
          const trb = row.trb != null ? row.trb : ((row.orb || 0) + drb);
          addEntry(p.id, p, {
            team: teamLabel,
            competition: m.competition,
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
              ftm: row.ftm || 0,
              fta: row.fta || 0,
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
          competition: m.competition,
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
            ftm: box.ftm,
            fta: box.fta,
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

async function renderPlayers() {
  const content = document.getElementById('content');
  const actionsEl = document.getElementById('topbar-actions');
  actionsEl.innerHTML = `
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
      <button class="btn btn-secondary" onclick="showMergeTeamsModal()" title="Merge duplicate team/school names">🔗 Merge Teams</button>
      <button class="btn btn-secondary" onclick="showMergePlayersModal()" title="Merge duplicate player records">🔗 Merge Players</button>
      <button class="btn btn-primary" onclick="showPlayerModal()">+ Add Player</button>
    </div>`;
  content.innerHTML = '<div class="loading"><div class="spinner"></div> Loading…</div>';

  const data = await _buildPlayerDirectoryData();
  window._playerDirCache = data;

  const { players, allTeams, allComps, allYears } = data;
  players.sort((a, b) => (a.number ?? 999) - (b.number ?? 999) || String(a.name).localeCompare(String(b.name)));

  if (state.playersYear && !allYears.includes(state.playersYear)) state.playersYear = '';
  if (state.playersComp && !allComps.includes(state.playersComp)) state.playersComp = '';
  if (state.playersLevel !== 'Club') state.playersAgeGroup = '';

  const escAttr = s => String(s ?? '').replace(/"/g, '&quot;');

  content.innerHTML = `
  <div class="filter-bar">
    <input class="input-search" id="player-search" placeholder="Search players…" value="${escAttr(state.playersSearch || '')}" oninput="filterPlayers()">
    <select class="form-select" id="player-year-filter" onchange="filterPlayers()" style="width:auto;min-width:105px">
      <option value="">All Years</option>
      ${allYears.map(y => `<option value="${escAttr(y)}" ${state.playersYear === y ? 'selected' : ''}>${y}</option>`).join('')}
    </select>
    <select class="form-select" id="player-comp-filter" onchange="filterPlayers()" style="width:auto;min-width:170px">
      <option value="">All Competitions</option>
      ${allComps.map(c => `<option value="${escAttr(c)}" ${state.playersComp === c ? 'selected' : ''}>${c}</option>`).join('')}
    </select>
    <select class="form-select" id="player-level-filter" onchange="filterPlayers()" style="width:175px">
      <option value="">All Levels</option>
      ${BSM_LEVELS.map(lv => `<option value="${lv}" ${state.playersLevel === lv ? 'selected' : ''}>${lv}</option>`).join('')}
    </select>
    <select class="form-select" id="player-age-filter" onchange="filterPlayers()" style="width:auto;min-width:105px;${state.playersLevel === 'Club' ? '' : 'display:none'}">
      <option value="">U8–U18</option>
      ${BSM_CLUB_AGES.map(a => `<option value="${a}" ${state.playersAgeGroup === a ? 'selected' : ''}>${a}</option>`).join('')}
    </select>
    <select class="form-select" id="player-gender-filter" onchange="filterPlayers()" style="width:140px">
      <option value="">All Genders</option>
      <option value="Putra" ${state.playersGender === 'Putra' ? 'selected' : ''}>Men</option>
      <option value="Putri" ${state.playersGender === 'Putri' ? 'selected' : ''}>Women</option>
      ${isMixGenderAllowed(state.playersLevel) ? `<option value="MIX" ${state.playersGender === 'MIX' ? 'selected' : ''}>MIX</option>` : ''}
    </select>
    <select class="form-select" id="player-team-filter" onchange="filterPlayers()" style="width:auto;min-width:170px">
      <option value="">— Select Team —</option>
      <option value="__no_match__" ${state.playersTeam === '__no_match__' ? 'selected' : ''}>Not Yet Playing (New Roster)</option>
      ${allTeams.map(t => `<option value="${escAttr(t)}" ${state.playersTeam === t ? 'selected' : ''}>${t}</option>`).join('')}
    </select>
  </div>
  <div id="players-grid"></div>`;

  await filterPlayers();
}

function renderPlayersGrid(active, inactive, careerByPid = {}) {
  const all = [...active, ...inactive];
  if (!all.length) return `<div class="empty-state">
    <div class="empty-state-icon">👤</div>
    <div class="empty-state-title">No players found</div>
    <div>Add your first player or adjust filters.</div>
    <button class="btn btn-primary" style="margin-top:12px" onclick="showPlayerModal()">Add Player</button>
  </div>`;

  const headCols = `<tr>
    <th>Player</th>
    <th style="text-align:right">MIN</th>
    <th style="text-align:right">PPG</th>
    <th style="text-align:right">FG</th>
    <th style="text-align:right">FG%</th>
    <th style="text-align:right">RPG</th>
    <th style="text-align:right" title="Defensive Rebounds per game">DRB</th>
    <th style="text-align:right" title="Steals per game">STL</th>
    <th style="text-align:right" title="Blocks per game">BLK</th>
    <th style="text-align:right" title="Personal Fouls per game">PF</th>
    <th style="text-align:right">EFF</th>
    <th style="text-align:right">eFG%</th>
  </tr>`;

  const makeTable = (list, colspan = 12) => list.length
    ? list.map(p => playerRow(p, careerByPid[p.id])).join('')
    : `<tr><td colspan="${colspan}" style="text-align:center;color:var(--text-muted);padding:20px">No players</td></tr>`;

  return `<div style="margin-bottom:20px">
    <div style="font-size:12px;font-weight:600;color:var(--text-muted);margin-bottom:10px;text-transform:uppercase;letter-spacing:.05em">Active (${active.length})</div>
    <div class="tbl-wrap">
      <table><thead>${headCols}</thead><tbody>${makeTable(active)}</tbody></table>
    </div>
  </div>
  ${inactive.length ? `<div>
    <div style="font-size:12px;font-weight:600;color:var(--text-muted);margin-bottom:10px;text-transform:uppercase;letter-spacing:.05em">Inactive / Archived (${inactive.length})</div>
    <div class="tbl-wrap">
      <table><thead>${headCols}</thead><tbody>${makeTable(inactive)}</tbody></table>
    </div>
  </div>` : ''}`;
}

function playerRow(p, c) {
  const initials = (p.name || '?').split(' ').map(s => s[0]).join('').slice(0, 2).toUpperCase();
  const gp = c?.gp || 0;
  const minAvg = c && c.minsGp > 0 ? _fmtMinutesAvg(c.minsSum, c.minsGp) : '—';
  const ppg = gp > 0 ? (c.pts / gp).toFixed(1) : '—';
  const fgAvg = gp > 0 ? `${(c.fgm / gp).toFixed(1)}/${(c.fga / gp).toFixed(1)}` : '—';
  const fgPct = c && c.fga > 0 ? ((c.fgm / c.fga) * 100).toFixed(1) + '%' : '—';
  const efgPct = c && c.fga > 0 ? (((c.fgm + 0.5 * (c.pm3 || 0)) / c.fga) * 100).toFixed(1) + '%' : '—';
  const rpg = gp > 0 ? (c.trb / gp).toFixed(1) : '—';
  const drbAvg = gp > 0 ? (c.drb / gp).toFixed(1) : '—';
  const stlAvg = gp > 0 ? (c.stl / gp).toFixed(1) : '—';
  const blkAvg = gp > 0 ? (c.blk / gp).toFixed(1) : '—';
  const pfAvg = gp > 0 ? (c.pf / gp).toFixed(1) : '—';
  const effTotal = c ? (c.pts + c.trb + c.ast + c.stl + c.blk - c.tov - (c.fga - c.fgm) - (c.fta - c.ftm)) : 0;
  const effAvg = gp > 0 ? (effTotal / gp).toFixed(1) : '—';
  const effColor = gp > 0 ? (effTotal >= 0 ? 'var(--accent-success)' : 'var(--accent-danger)') : 'var(--text-muted)';
  const teamSub = c && c.teams.size ? [...c.teams].join(', ') : (p.notes || '');

  return `<tr>
    <td><div style="display:flex;align-items:center;gap:8px;cursor:pointer" onclick="showPlayerStats('${p.id}')" title="Klik untuk melihat statistik pemain">
      <div class="player-avatar">${initials}</div>
      <div>
        <div style="font-weight:600;color:var(--text-primary)">${p.name}</div>
        <div class="td-muted" style="font-size:11px">${teamSub}</div>
      </div>
    </div></td>
    <td class="td-num" style="color:var(--text-secondary)">${minAvg}</td>
    <td class="td-num" style="font-weight:700;color:var(--accent-primary)">${ppg}</td>
    <td class="td-num">${fgAvg}</td>
    <td class="td-num">${fgPct}</td>
    <td class="td-num">${rpg}</td>
    <td class="td-num" style="color:var(--text-secondary)">${drbAvg}</td>
    <td class="td-num" style="color:var(--text-secondary)">${stlAvg}</td>
    <td class="td-num" style="color:var(--text-secondary)">${blkAvg}</td>
    <td class="td-num" style="color:var(--accent-warning)">${pfAvg}</td>
    <td class="td-num" style="font-weight:700;color:${effColor}">${effAvg}</td>
    <td class="td-num" style="font-weight:600;color:var(--accent-secondary)">${efgPct}</td>
  </tr>`;
}

// ---- Status popup (click on badge) ----
function showStatusPopup(event, playerId, currentStatus) {
  event.stopPropagation();
  document.getElementById('status-popup')?.remove();

  const popup = document.createElement('div');
  popup.id = 'status-popup';
  popup.style.cssText = `position:fixed;z-index:3000;background:var(--bg-elevated);border:1px solid var(--border);
    border-radius:8px;padding:6px;box-shadow:0 8px 24px rgba(0,0,0,.5);min-width:140px`;

  const rect = event.target.getBoundingClientRect();
  popup.style.top  = (rect.bottom + 6) + 'px';
  popup.style.left = rect.left + 'px';

  popup.innerHTML = `
    <div style="font-size:10px;font-weight:700;color:var(--text-muted);padding:4px 8px 6px;text-transform:uppercase;letter-spacing:.06em">Ubah Status</div>
    <button onclick="setPlayerStatus('${playerId}','active')"
      style="display:flex;align-items:center;gap:8px;width:100%;padding:7px 10px;background:none;border:none;
             cursor:pointer;color:var(--text-primary);border-radius:5px;font-size:13px"
      onmouseover="this.style.background='rgba(16,185,129,.15)'" onmouseout="this.style.background='none'">
      <span style="width:8px;height:8px;border-radius:50%;background:#10b981;flex-shrink:0"></span> Active
      ${currentStatus==='active'?'<span style="margin-left:auto;font-size:11px;color:var(--accent-success)">✓</span>':''}
    </button>
    <button onclick="setPlayerStatus('${playerId}','inactive')"
      style="display:flex;align-items:center;gap:8px;width:100%;padding:7px 10px;background:none;border:none;
             cursor:pointer;color:var(--text-primary);border-radius:5px;font-size:13px"
      onmouseover="this.style.background='rgba(107,114,128,.15)'" onmouseout="this.style.background='none'">
      <span style="width:8px;height:8px;border-radius:50%;background:#6b7280;flex-shrink:0"></span> Inactive
      ${currentStatus==='inactive'?'<span style="margin-left:auto;font-size:11px;color:var(--text-muted)">✓</span>':''}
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
    pts: 0, fgm: 0, fga: 0, pm3: 0, drb: 0, trb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, fta: 0, ftm: 0,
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
    agg.ftm += e.ftm;
    agg.fta += e.fta;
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
  const year   = document.getElementById('player-year-filter')?.value || '';
  const comp   = document.getElementById('player-comp-filter')?.value || '';
  const level  = document.getElementById('player-level-filter')?.value || '';
  const ageEl  = document.getElementById('player-age-filter');
  let ageGroup = level === 'Club' ? (ageEl?.value || '') : '';
  if (ageEl) {
    if (ageEl.style) ageEl.style.display = level === 'Club' ? '' : 'none';
    if (level !== 'Club') ageEl.value = '';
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
  const gender = genderEl?.value || '';
  const teamEl = document.getElementById('player-team-filter');
  let team     = teamEl?.value || '';

  const data = window._playerDirCache || await _buildPlayerDirectoryData();
  const careerByPid = data.careerByPid;

  // Cascade Team options based on selected Year, Competition, Level, Age Group, and Gender
  if (teamEl) {
    const scopedTeamsSet = new Set();
    for (const p of data.players) {
      const entries = careerByPid[p.id]?.entries;
      if (!entries) continue;
      for (const e of entries) {
        if (year && e.year !== year) continue;
        if (comp && e.competition !== comp) continue;
        if (level && e.level !== level) continue;
        if (level === 'Club' && ageGroup && e.ageGroup !== ageGroup) continue;
        if (gender && e.gender !== gender) continue;
        if (e.team) scopedTeamsSet.add(e.team);
      }
    }
    const scopedTeams = [...scopedTeamsSet].sort((a, b) => a.localeCompare(b));
    if (team && team !== '__no_match__' && !scopedTeamsSet.has(team)) team = '';
    teamEl.innerHTML = `<option value="">— Select Team —</option>` +
      `<option value="__no_match__" ${team === '__no_match__' ? 'selected' : ''}>Not Yet Playing (New Roster)</option>` +
      scopedTeams.map(t => `<option value="${t.replace(/"/g, '&quot;')}" ${team === t ? 'selected' : ''}>${t}</option>`).join('');
  }

  // Persist filter choices in state
  state.playersSearch = searchRaw;
  state.playersYear = year;
  state.playersComp = comp;
  state.playersLevel = level;
  state.playersAgeGroup = ageGroup;
  state.playersGender = gender;
  state.playersTeam = team;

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

  if (level && gender && team) {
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

  document.getElementById('players-grid').innerHTML = `
    <div class="card empty-state" style="padding:32px 20px;text-align:center;margin-bottom:${unplayed.length ? '18px' : '0'}">
      <div class="empty-state-icon">🏀</div>
      <div class="empty-state-title">Select Level, Gender &amp; Team First</div>
      <div style="font-size:13px;color:var(--text-muted);margin-top:4px">Choose a level, gender, and team from the filter above to view player stats, or search by name.</div>
    </div>
    ${unplayed.length ? `
      <div style="margin-bottom:8px;font-size:12px;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:.05em">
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
  const positions = ['PG','SG','SF','PF','C'];
  showModal(`${id ? 'Edit' : 'Add'} Player`, `
    <div class="form-group"><label class="form-label">Full Name *</label>
      <input class="form-input" id="p-name" value="${player?.name||''}" placeholder="Nama lengkap pemain"></div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Position</label>
        <select class="form-select" id="p-pos">
          <option value="">Select…</option>
          ${positions.map(pos=>`<option value="${pos}" ${player?.position===pos?'selected':''}>${pos}</option>`).join('')}
        </select></div>
      <div class="form-group"><label class="form-label">Height (cm)</label>
        <input class="form-input" id="p-height" value="${player?.height||''}" placeholder="e.g. 185"></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Date of Birth</label>
        <input class="form-input" id="p-dob" type="date" value="${player?.dob||''}"></div>
      <div class="form-group"><label class="form-label">Dominant Hand</label>
        <select class="form-select" id="p-hand">
          <option value="">Select…</option>
          <option value="Right" ${player?.dominant_hand==='Right'?'selected':''}>Right</option>
          <option value="Left"  ${player?.dominant_hand==='Left' ?'selected':''}>Left</option>
          <option value="Both"  ${player?.dominant_hand==='Both' ?'selected':''}>Both</option>
        </select></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Gender</label>
        <select class="form-select" id="p-gender">
          <option value="">Select…</option>
          <option value="Putra" ${player?.gender==='Putra'?'selected':''}>Putra</option>
          <option value="Putri" ${player?.gender==='Putri'?'selected':''}>Putri</option>
          ${isMixGenderAllowed(player?.level) ? `<option value="MIX" ${player?.gender==='MIX'?'selected':''}>MIX</option>` : ''}
        </select></div>
      <div class="form-group"><label class="form-label">Level</label>
        <select class="form-select" id="p-level" onchange="syncPlayerFormMixGenderOption(this.value)">
          <option value="">Select…</option>
          ${BSM_LEVELS.map(lv=>`<option value="${lv}" ${player?.level===lv?'selected':''}>${lv}</option>`).join('')}
        </select></div>
    </div>
    <div class="form-group"><label class="form-label">Coach Notes</label>
      <textarea class="form-textarea" id="p-notes" placeholder="Optional notes…">${player?.notes||''}</textarea></div>
  `, async () => {
    const name = document.getElementById('p-name').value.trim();
    if (!name) { toast('Player name is required', 'error'); return false; }
    const obj = {
      id: id || uuid(),
      name,
      number: player?.number ?? null,
      position: document.getElementById('p-pos').value || null,
      height:   document.getElementById('p-height').value || null,
      dob:      document.getElementById('p-dob').value || null,
      dominant_hand: document.getElementById('p-hand').value || null,
      gender:   document.getElementById('p-gender').value || null,
      level:    document.getElementById('p-level').value || null,
      notes:    document.getElementById('p-notes').value.trim() || null,
      status:   player?.status || 'active',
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
  const esc = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;');
  const body = `
    <p style="font-size:13px;line-height:1.6">Delete <strong>${esc(player.name)}</strong>${player.number!=null ? ' (#'+esc(player.number)+')' : ''} permanently?</p>
    ${hasHistory ? `<div style="margin-top:10px;padding:10px;background:var(--bg-elevated);border-radius:var(--radius-sm);font-size:12px;line-height:1.6">
      <span style="color:var(--accent-warning);font-weight:600">⚠ This player has history:</span><br>
      ${rosters.length} match rosters, ${pms.length} player stat rows.<br>
      Semua data tersebut ikut terhapus dan statistik tim di pertandingan terkait bisa berubah.
      If just inactive, it is safer to set the status to <strong>inactive</strong>.</div>` : ''}
    <p style="font-size:12px;color:var(--text-muted);margin-top:10px">This action cannot be undone. Make a backup first if unsure..</p>`;
  showModal('Delete Player', body, async () => {
    closeModal();
    try {
      for (const r of rosters) await txDelete('match_rosters', r.id);
      for (const s of pms)     await txDelete('player_match_stats', s.id);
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
    forceSyncNow().catch(() => {});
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

async function showPlayerStats(id) {
  const data = window._playerDirCache || await _buildPlayerDirectoryData();
  const player = data.players.find(p => p.id === id) || await txGet('players', id);
  if (!player) return;

  const { completed, gsMap, rosters, pmsMap } = data;
  const playerMatchEntries = buildPlayerMatchEntries({
    player, completed, gsMap, rosters, pmsMap,
  });

  const pComps = [...new Set(playerMatchEntries.map(x => x.m.competition).filter(Boolean))].sort();
  const pTeams = [...new Set(playerMatchEntries.map(x => x.team).filter(Boolean))].sort();
  const pYears = [...new Set(playerMatchEntries.map(x => extractMatchYear(x.m)).filter(Boolean))].sort((a, b) => b.localeCompare(a));

  function renderStatsForScope(compFilter, teamFilter, yearFilter = '') {
    return renderPlayerStatsBodyHtml(playerMatchEntries, compFilter, teamFilter, yearFilter);
  }

  const initContent = renderStatsForScope('', '', '');

  const root = document.getElementById('modal-root');
  root.innerHTML = `
  <div class="modal-overlay" onclick="if(event.target===this)closeModal()">
    <div class="modal" style="max-width:640px">
      <div id="stats-export-card" style="background:var(--bg-surface);border-radius:10px;padding:4px">
        <div class="modal-header">
          <div>
            <div class="modal-title">${escapeHtml(player.name)} — Stats</div>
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
        <div id="stats-modal-body">${initContent}</div>
      </div>

      <div id="player-share-panel" style="display:none;margin-top:12px;padding:12px;border-radius:10px;background:var(--bg-elevated);border:1px solid var(--border)"></div>

      <div class="modal-footer" style="justify-content:space-between;flex-wrap:wrap;gap:8px">
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button class="btn btn-secondary btn-sm" onclick="closeModal();showPlayerModal('${player.id}')">Edit</button>
          <button class="btn btn-danger btn-sm" onclick="closeModal();deletePlayer('${player.id}')">Delete</button>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" id="stats-download-jpg-btn" class="btn btn-secondary btn-sm" onclick="downloadPlayerStatsJpg()">Download JPG</button>
          <button type="button" class="btn btn-primary btn-sm" onclick="togglePlayerSharePanel()">Share ke Website</button>
          <button class="btn btn-secondary btn-sm" onclick="closeModal()">Close</button>
        </div>
      </div>
    </div>
  </div>`;

  window._statsCtx = { renderStatsForScope, player };
}

function refreshPlayerStatsView() {
  const compSel = document.getElementById('stats-comp-sel')?.value || '';
  const teamSel = document.getElementById('stats-team-sel')?.value || '';
  const yearSel = document.getElementById('stats-year-sel')?.value || '';
  const ctx = window._statsCtx;
  if (!ctx) return;
  document.getElementById('stats-modal-body').innerHTML = ctx.renderStatsForScope(compSel, teamSel, yearSel);
}


Object.assign(window, {
  _fmtMinutesAvg,
  _buildPlayerDirectoryData,
  renderPlayers,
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
  togglePlayerSharePanel,
  togglePlayerShareEnabled,
  copyShareField,
  downloadPlayerStatsJpg,
});
export { renderPlayers, _buildPlayerDirectoryData, filterPlayers, _aggregateScopedEntries };
