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
  const [players, matches, events, rosters, pmStats] = await Promise.all([
    txGetAll('players'),
    txGetAll('matches'),
    txGetAll('game_events'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
  ]);

  const completed = matches.filter(m => m.status === 'completed' || m.status === 'archived');
  const gsEntries = await Promise.all(completed.map(m => getSetting(`gs_match_${m.id}`, null)));
  const gsMap = Object.fromEntries(completed.map((m, i) => [m.id, gsEntries[i]]));

  // Indeks pms per match+player
  const pmsMap = {};
  for (const s of pmStats) {
    pmsMap[`${s.match_id}_${s.player_id}`] = s;
  }

  // Indeks player by lowercase name untuk mencocokkan data Genius Sports
  const playerByName = {};
  for (const p of players) {
    const k = String(p.name || '').trim().toLowerCase();
    if (k && !playerByName[k]) playerByName[k] = p;
  }

  const careerByPid = {};
  const ensureCareer = pid => {
    if (!careerByPid[pid]) {
      careerByPid[pid] = {
        gp: 0, minsSum: 0, minsGp: 0,
        pts: 0, fgm: 0, fga: 0, pm3: 0, trb: 0, ast: 0, stl: 0, blk: 0, tov: 0, fta: 0, ftm: 0,
        teams: new Set(),
        competitions: new Set(),
      };
    }
    return careerByPid[pid];
  };

  const allTeamsSet = new Set();
  const allCompsSet = new Set();

  for (const m of completed) {
    if (m.home_team) allTeamsSet.add(m.home_team);
    if (m.opponent) allTeamsSet.add(m.opponent);
    if (m.competition) allCompsSet.add(m.competition);

    const gs = gsMap[m.id];
    if (gs && (gs.homeBox?.length || gs.awayBox?.length)) {
      const processBox = (box, teamLabel) => {
        for (const row of (box || [])) {
          const p = playerByName[String(row.name || '').trim().toLowerCase()];
          if (!p) continue;
          const c = ensureCareer(p.id);
          c.gp += 1;
          if (row.minutes != null && !isNaN(Number(row.minutes))) {
            c.minsSum += Number(row.minutes);
            c.minsGp += 1;
          }
          const fgm = row.fgm != null ? row.fgm : ((row.pm2 || 0) + (row.pm3 || 0));
          const fga = row.fga != null ? row.fga : ((row.pa2 || 0) + (row.pa3 || 0));
          const trb = row.trb != null ? row.trb : ((row.orb || 0) + (row.drb || 0));
          c.pts += row.pts || 0;
          c.fgm += fgm; c.fga += fga; c.pm3 += row.pm3 || 0;
          c.ftm += row.ftm || 0; c.fta += row.fta || 0;
          c.trb += trb;
          c.ast += row.ast || 0; c.stl += row.stl || 0; c.blk += row.blk || 0; c.tov += row.tov || 0;
          if (teamLabel) c.teams.add(teamLabel);
          if (m.competition) c.competitions.add(m.competition);
        }
      };
      processBox(gs.homeBox, m.home_team || gs.homeTeamName);
      processBox(gs.awayBox, m.opponent || gs.awayTeamName);
    } else {
      const mEvents = events.filter(e => e.match_id === m.id && !e.voided && e.player_id);
      const pids = new Set(mEvents.map(e => e.player_id));
      for (const r of rosters) if (r.match_id === m.id) pids.add(r.player_id);
      for (const pid of pids) {
        const pEvs = mEvents.filter(e => e.player_id === pid);
        const s = calcBoxScore(pEvs, pid);
        const c = ensureCareer(pid);
        c.gp += 1;
        const pms = pmsMap[`${m.id}_${pid}`];
        if (pms?.minutes != null && !isNaN(Number(pms.minutes))) {
          c.minsSum += Number(pms.minutes);
          c.minsGp += 1;
        }
        c.pts += s.pts; c.fgm += s.fgm; c.fga += s.fga; c.pm3 += s.pm3 || 0;
        c.ftm += s.ftm; c.fta += s.fta; c.trb += s.trb;
        c.ast += s.ast; c.stl += s.stl; c.blk += s.blk; c.tov += s.tov;
        const side = pEvs[0]?.team || 'home';
        const tName = side === 'away' ? m.opponent : m.home_team;
        if (tName) c.teams.add(tName);
        if (m.competition) c.competitions.add(m.competition);
      }
    }
  }

  return {
    players,
    careerByPid,
    allTeams: [...allTeamsSet].sort((a, b) => a.localeCompare(b)),
    allComps: [...allCompsSet].sort((a, b) => a.localeCompare(b)),
    completed,
    gsMap,
    events,
    rosters,
    pmsMap,
  };
}

async function renderPlayers() {
  const content = document.getElementById('content');
  const actionsEl = document.getElementById('topbar-actions');
  actionsEl.innerHTML = `
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
      <button class="btn btn-secondary" onclick="showMergeTeamsModal()" title="Gabungkan nama tim/sekolah yang sama">🔗 Merge Tim</button>
      <button class="btn btn-secondary" onclick="showMergePlayersModal()" title="Gabungkan pemain duplikat">🔗 Merge Pemain</button>
      <button class="btn btn-primary" onclick="showPlayerModal()">+ Add Player</button>
    </div>`;
  content.innerHTML = '<div class="loading"><div class="spinner"></div> Loading…</div>';

  const data = await _buildPlayerDirectoryData();
  window._playerDirCache = data;

  const { players, allTeams, allComps } = data;
  players.sort((a, b) => (a.number ?? 999) - (b.number ?? 999) || String(a.name).localeCompare(String(b.name)));

  const active = players.filter(p => p.status === 'active');
  const inactive = players.filter(p => p.status !== 'active');

  content.innerHTML = `
  <div style="display:flex;align-items:center;gap:10px;margin-bottom:16px;flex-wrap:wrap">
    <input class="input-search" id="player-search" placeholder="Search players…" oninput="filterPlayers()">
    <select class="form-select" id="player-team-filter" onchange="filterPlayers()" style="width:auto;min-width:170px">
      <option value="">Semua Tim / Sekolah / Club</option>
      ${allTeams.map(t => `<option value="${t.replace(/"/g, '&quot;')}">${t}</option>`).join('')}
    </select>
    <select class="form-select" id="player-gender-filter" onchange="filterPlayers()" style="width:120px">
      <option value="">Putra & Putri</option>
      <option value="Putra">Putra</option>
      <option value="Putri">Putri</option>
    </select>
    <select class="form-select" id="player-level-filter" onchange="filterPlayers()" style="width:175px">
      <option value="">Semua Level</option>
      <option value="Senior High School">Senior High School</option>
      <option value="Junior High School">Junior High School</option>
      <option value="Universitas">Universitas</option>
      <option value="Club">Club</option>
    </select>
    <select class="form-select" id="player-comp-filter" onchange="filterPlayers()" style="width:auto;min-width:170px">
      <option value="">Semua Kompetisi</option>
      ${allComps.map(c => `<option value="${c.replace(/"/g, '&quot;')}">${c}</option>`).join('')}
    </select>
  </div>
  <div id="players-grid">
    ${renderPlayersGrid(active, inactive, data.careerByPid)}
  </div>`;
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
    <th style="text-align:right">EFF</th>
    <th style="text-align:right">eFG%</th>
  </tr>`;

  const makeTable = (list, colspan = 8) => list.length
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

async function filterPlayers() {
  const search = (document.getElementById('player-search')?.value || '').toLowerCase();
  const team   = document.getElementById('player-team-filter')?.value || '';
  const gender = document.getElementById('player-gender-filter')?.value || '';
  const level  = document.getElementById('player-level-filter')?.value || '';
  const comp   = document.getElementById('player-comp-filter')?.value || '';

  const data = window._playerDirCache || await _buildPlayerDirectoryData();
  let players = [...data.players];
  const careerByPid = data.careerByPid;

  players.sort((a, b) => (a.number ?? 999) - (b.number ?? 999) || String(a.name).localeCompare(String(b.name)));

  if (team)   players = players.filter(p => careerByPid[p.id]?.teams?.has(team));
  if (comp)   players = players.filter(p => careerByPid[p.id]?.competitions?.has(comp));
  if (search) players = players.filter(p => (p.name || '').toLowerCase().includes(search) || (p.number + '').includes(search));
  if (gender) players = players.filter(p => p.gender === gender);
  if (level)  players = players.filter(p => p.level === level);

  document.getElementById('players-grid').innerHTML = renderPlayersGrid(
    players.filter(p => p.status === 'active'),
    players.filter(p => p.status !== 'active'),
    careerByPid
  );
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
        </select></div>
      <div class="form-group"><label class="form-label">Level</label>
        <select class="form-select" id="p-level">
          <option value="">Select…</option>
          <option value="Senior High School" ${player?.level==='Senior High School'?'selected':''}>Senior High School</option>
          <option value="Junior High School" ${player?.level==='Junior High School'?'selected':''}>Junior High School</option>
          <option value="Universitas"        ${player?.level==='Universitas'       ?'selected':''}>Universitas</option>
          <option value="Club"               ${player?.level==='Club'              ?'selected':''}>Club</option>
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
  if (!player) { toast('Player tidak ditemukan', 'error'); return; }
  const [rosters, events, pms] = await Promise.all([
    txGetAll('match_rosters', 'player_id', id),
    txGetAll('game_events', 'player_id', id),
    txGetAll('player_match_stats', 'player_id', id),
  ]);
  const hasHistory = rosters.length || events.length || pms.length;
  const esc = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;');
  const body = `
    <p style="font-size:13px;line-height:1.6">Hapus <strong>${esc(player.name)}</strong>${player.number!=null ? ' (#'+esc(player.number)+')' : ''} secara permanen?</p>
    ${hasHistory ? `<div style="margin-top:10px;padding:10px;background:var(--bg-elevated);border-radius:var(--radius-sm);font-size:12px;line-height:1.6">
      <span style="color:var(--accent-warning);font-weight:600">⚠ Pemain ini punya riwayat:</span><br>
      ${rosters.length} roster pertandingan, ${events.filter(e=>!e.voided).length} event, ${pms.length} statistik manual.<br>
      Semua data tersebut ikut terhapus dan statistik tim di pertandingan terkait bisa berubah.
      Kalau hanya tidak aktif lagi, lebih aman ubah status jadi <strong>inactive</strong>.</div>` : ''}
    <p style="font-size:12px;color:var(--text-muted);margin-top:10px">Tindakan ini tidak bisa dibatalkan. Buat backup dulu kalau ragu.</p>`;
  showModal('Delete Player', body, async () => {
    closeModal();
    try {
      for (const r of rosters) await txDelete('match_rosters', r.id);
      for (const e of events)  await txDelete('game_events', e.id);
      for (const s of pms)     await txDelete('player_match_stats', s.id);
      await txDelete('players', id);
      await audit('player', id, 'delete', { name: player.name });
      toast(`Player dihapus: ${player.name}`, 'success');
    } catch (err) {
      toast('Gagal menghapus: ' + err.message, 'error');
      console.error(err);
    }
    await renderPlayers();
  }, 'Delete');
}

// ---- Career Stats (averages + Efficiency + Minutes) ----
async function showPlayerStats(id) {
  const data = window._playerDirCache || await _buildPlayerDirectoryData();
  const player = data.players.find(p => p.id === id) || await txGet('players', id);
  if (!player) return;

  const { completed, gsMap, events, rosters, pmsMap } = data;
  const pNameLower = String(player.name || '').trim().toLowerCase();

  // Kumpulkan semua pertandingan yang diikuti pemain ini + tim & kompetisinya
  const playerMatchEntries = [];
  for (const m of completed) {
    const gs = gsMap[m.id];
    if (gs && (gs.homeBox?.length || gs.awayBox?.length)) {
      const hRow = (gs.homeBox || []).find(r => String(r.name || '').trim().toLowerCase() === pNameLower);
      const aRow = (gs.awayBox || []).find(r => String(r.name || '').trim().toLowerCase() === pNameLower);
      if (hRow) playerMatchEntries.push({ m, team: m.home_team || gs.homeTeamName, row: hRow });
      if (aRow) playerMatchEntries.push({ m, team: m.opponent || gs.awayTeamName, row: aRow });
    } else {
      const mEvents = events.filter(e => e.match_id === m.id && !e.voided && e.player_id === id);
      const inRoster = rosters.some(r => r.match_id === m.id && r.player_id === id);
      if (mEvents.length || inRoster) {
        const side = mEvents[0]?.team || 'home';
        const team = side === 'away' ? m.opponent : m.home_team;
        const s = calcBoxScore(mEvents, id);
        const pms = pmsMap[`${m.id}_${id}`];
        playerMatchEntries.push({
          m,
          team,
          row: { ...s, minutes: pms?.minutes ?? null },
        });
      }
    }
  }

  const pComps = [...new Set(playerMatchEntries.map(x => x.m.competition).filter(Boolean))].sort();
  const pTeams = [...new Set(playerMatchEntries.map(x => x.team).filter(Boolean))].sort();

  function renderStatsForScope(compFilter, teamFilter) {
    let entries = playerMatchEntries;
    if (compFilter) entries = entries.filter(x => x.m.competition === compFilter);
    if (teamFilter) entries = entries.filter(x => x.team === teamFilter);

    const gp = entries.length;
    const s = {
      pts:0, fgm:0, fga:0, pm2:0, pa2:0, pm3:0, pa3:0, ftm:0, fta:0,
      orb:0, drb:0, trb:0, ast:0, stl:0, blk:0, tov:0, pf:0,
    };
    let minsSum = 0, minsGp = 0;

    for (const { row } of entries) {
      s.pts += row.pts || 0;
      s.pm2 += row.pm2 || 0; s.pa2 += row.pa2 || 0;
      s.pm3 += row.pm3 || 0; s.pa3 += row.pa3 || 0;
      s.fgm += row.fgm != null ? row.fgm : ((row.pm2 || 0) + (row.pm3 || 0));
      s.fga += row.fga != null ? row.fga : ((row.pa2 || 0) + (row.pa3 || 0));
      s.ftm += row.ftm || 0; s.fta += row.fta || 0;
      s.orb += row.orb || 0; s.drb += row.drb || 0;
      s.trb += row.trb != null ? row.trb : ((row.orb || 0) + (row.drb || 0));
      s.ast += row.ast || 0; s.stl += row.stl || 0;
      s.blk += row.blk || 0; s.tov += row.tov || 0; s.pf += row.pf || 0;
      if (row.minutes != null && !isNaN(Number(row.minutes))) {
        minsSum += Number(row.minutes);
        minsGp += 1;
      }
    }

    const avg = (v) => gp > 0 ? (v / gp).toFixed(1) : '0.0';
    const pct = (m, a) => a > 0 ? (m / a * 100).toFixed(1) + '%' : '—';
    const eff = s.pts + s.trb + s.ast + s.stl + s.blk - s.tov - (s.fga - s.fgm) - (s.fta - s.ftm);
    const minPerGame = _fmtMinutesAvg(minsSum, minsGp);

    return `
      <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:1px;background:var(--border);border-radius:8px;overflow:hidden;margin-bottom:14px">
        ${[['PTS',avg(s.pts)],['REB',avg(s.trb)],['AST',avg(s.ast)],['STL',avg(s.stl)],['BLK',avg(s.blk)]].map(([k,v])=>`
          <div style="background:var(--bg-elevated);padding:10px;text-align:center">
            <div style="font-size:20px;font-weight:800;color:var(--accent-primary)">${v}</div>
            <div style="font-size:10px;color:var(--text-muted);text-transform:uppercase;letter-spacing:.05em">${k}</div>
          </div>`).join('')}
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px">
        <div style="background:rgba(59,130,246,.08);border:1px solid rgba(59,130,246,.2);border-radius:8px;padding:12px;display:flex;align-items:center;justify-content:space-between">
          <div>
            <div style="font-size:11px;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:2px">Efficiency (EFF)</div>
            <div style="font-size:10px;color:var(--text-muted)">Per game average</div>
          </div>
          <div style="font-size:28px;font-weight:800;color:${eff>=0?'var(--accent-success)':'var(--accent-danger)'}">${gp>0?(eff/gp).toFixed(1):'—'}</div>
        </div>
        <div style="background:rgba(245,158,11,.08);border:1px solid rgba(245,158,11,.2);border-radius:8px;padding:12px;display:flex;align-items:center;justify-content:space-between">
          <div>
            <div style="font-size:11px;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:2px">Minutes / Game</div>
            <div style="font-size:10px;color:var(--text-muted)">Avg play time</div>
          </div>
          <div style="font-size:28px;font-weight:800;color:var(--accent-secondary);font-variant-numeric:tabular-nums">${minPerGame}</div>
        </div>
      </div>

      <div class="tbl-wrap"><table>
        <thead><tr><th>Statistik</th><th style="text-align:right">Per Game</th><th style="text-align:right">Total</th><th style="text-align:right">%</th></tr></thead>
        <tbody>
          <tr><td style="color:var(--text-muted);font-size:11px;padding:6px 12px" colspan="4">SHOOTING</td></tr>
          <tr><td>Field Goals</td><td class="td-num">${avg(s.fgm)}/${avg(s.fga)}</td><td class="td-num">${s.fgm}/${s.fga}</td><td class="td-num">${pct(s.fgm, s.fga)}</td></tr>
          <tr><td>2-Point</td><td class="td-num">${avg(s.pm2)}/${avg(s.pa2)}</td><td class="td-num">${s.pm2}/${s.pa2}</td><td class="td-num">${pct(s.pm2, s.pa2)}</td></tr>
          <tr><td>3-Point</td><td class="td-num">${avg(s.pm3)}/${avg(s.pa3)}</td><td class="td-num">${s.pm3}/${s.pa3}</td><td class="td-num">${pct(s.pm3, s.pa3)}</td></tr>
          <tr><td>Free Throw</td><td class="td-num">${avg(s.ftm)}/${avg(s.fta)}</td><td class="td-num">${s.ftm}/${s.fta}</td><td class="td-num">${pct(s.ftm, s.fta)}</td></tr>
          <tr><td style="color:var(--text-muted);font-size:11px;padding:6px 12px" colspan="4">REBOUNDING & DEFENSE</td></tr>
          <tr><td>Off Rebound</td><td class="td-num">${avg(s.orb)}</td><td class="td-num">${s.orb}</td><td class="td-num">—</td></tr>
          <tr><td>Def Rebound</td><td class="td-num">${avg(s.drb)}</td><td class="td-num">${s.drb}</td><td class="td-num">—</td></tr>
          <tr><td>Total Rebound</td><td class="td-num">${avg(s.trb)}</td><td class="td-num">${s.trb}</td><td class="td-num">—</td></tr>
          <tr><td>Steals</td><td class="td-num">${avg(s.stl)}</td><td class="td-num">${s.stl}</td><td class="td-num">—</td></tr>
          <tr><td>Blocks</td><td class="td-num">${avg(s.blk)}</td><td class="td-num">${s.blk}</td><td class="td-num">—</td></tr>
          <tr><td style="color:var(--text-muted);font-size:11px;padding:6px 12px" colspan="4">PLAYMAKING</td></tr>
          <tr><td>Assists</td><td class="td-num">${avg(s.ast)}</td><td class="td-num">${s.ast}</td><td class="td-num">—</td></tr>
          <tr><td>Turnovers</td><td class="td-num" style="color:var(--accent-danger)">${avg(s.tov)}</td><td class="td-num">${s.tov}</td><td class="td-num">—</td></tr>
          <tr><td>Personal Fouls</td><td class="td-num" style="color:var(--accent-warning)">${avg(s.pf)}</td><td class="td-num">${s.pf}</td><td class="td-num">—</td></tr>
        </tbody>
      </table></div>
      <div style="font-size:11px;color:var(--text-muted);margin-top:8px">GP: ${gp} pertandingan · Avg = total ÷ GP</div>`;
  }

  const initContent = renderStatsForScope('', '');

  const root = document.getElementById('modal-root');
  root.innerHTML = `
  <div class="modal-overlay" onclick="if(event.target===this)closeModal()">
    <div class="modal" style="max-width:640px">
      <div class="modal-header">
        <div>
          <div class="modal-title">${player.name} — Stats</div>
          <div style="font-size:11px;color:var(--text-muted)">${player.position||''}${player.number?' · #'+player.number:''}${pTeams.length?' · '+pTeams.join(', '):''}</div>
        </div>
        <button class="modal-close" onclick="closeModal()">✕</button>
      </div>
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:14px;flex-wrap:wrap">
        <div style="display:flex;align-items:center;gap:6px">
          <span style="font-size:12px;color:var(--text-muted);font-weight:600">Kompetisi:</span>
          <select class="form-select" id="stats-comp-sel" onchange="refreshPlayerStatsView()" style="width:auto;min-width:170px;font-size:13px">
            <option value="">Semua Kompetisi</option>
            ${pComps.map(c => `<option value="${c.replace(/"/g, '&quot;')}">${c}</option>`).join('')}
          </select>
        </div>
        <div style="display:flex;align-items:center;gap:6px">
          <span style="font-size:12px;color:var(--text-muted);font-weight:600">Tim / Sekolah / Club:</span>
          <select class="form-select" id="stats-team-sel" onchange="refreshPlayerStatsView()" style="width:auto;min-width:160px;font-size:13px">
            <option value="">Semua Tim</option>
            ${pTeams.map(t => `<option value="${t.replace(/"/g, '&quot;')}">${t}</option>`).join('')}
          </select>
        </div>
      </div>
      <div id="stats-modal-body">${initContent}</div>
      <div class="modal-footer" style="justify-content:space-between">
        <div style="display:flex;gap:6px">
          <button class="btn btn-secondary btn-sm" onclick="closeModal();showPlayerModal('${player.id}')">Edit</button>
          <button class="btn btn-danger btn-sm" onclick="closeModal();deletePlayer('${player.id}')">Delete</button>
        </div>
        <button class="btn btn-secondary" onclick="closeModal()">Tutup</button>
      </div>
    </div>
  </div>`;

  window._statsCtx = { renderStatsForScope };
}

function refreshPlayerStatsView() {
  const compSel = document.getElementById('stats-comp-sel')?.value || '';
  const teamSel = document.getElementById('stats-team-sel')?.value || '';
  const ctx = window._statsCtx;
  if (!ctx) return;
  document.getElementById('stats-modal-body').innerHTML = ctx.renderStatsForScope(compSel, teamSel);
}

// ============================================================
// MERGE TIM & MERGE PEMAIN (Alias + Deduplikasi)
// ============================================================
function _escAttr(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function _normTokens(str) {
  return String(str || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
}

function _suggestTeamDuplicates(teams) {
  const suggestions = [];
  for (let i = 0; i < teams.length; i++) {
    for (let j = i + 1; j < teams.length; j++) {
      const a = teams[i], b = teams[j];
      const ta = _normTokens(a), tb = _normTokens(b);
      if (!ta.length || !tb.length) continue;
      const [shorter, longer, sName, lName] = ta.length <= tb.length ? [ta, tb, a, b] : [tb, ta, b, a];
      if (shorter.length === longer.length) continue;
      if (shorter.length < 2) continue;
      // Check if shorter is a strict word-prefix of longer (e.g. "SMA OLIFANT" vs "SMA OLIFANT MIGHTY")
      const isPrefix = shorter.every((w, idx) => longer[idx] === w);
      // Avoid suggesting schools differentiated by numbers (e.g. "SMAN 1" vs "SMAN 10" or "STELLA DUCE 1" vs "2")
      const extraHasDigit = longer.slice(shorter.length).some(w => /^\d+$/.test(w));
      if (isPrefix && !extraHasDigit) {
        suggestions.push({ source: lName, target: sName });
      }
    }
  }
  return suggestions;
}

function _suggestPlayerDuplicates(players, careerByPid) {
  const suggestions = [];
  const seen = new Set();
  for (let i = 0; i < players.length; i++) {
    const a = players[i];
    const ta = _normTokens(a.name);
    if (ta.length < 2) continue;
    for (let j = i + 1; j < players.length; j++) {
      const b = players[j];
      const tb = _normTokens(b.name);
      if (tb.length < 2) continue;
      const [shorter, longer] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
      const longerSet = new Set(longer);
      const allMatch = shorter.every(w => longerSet.has(w));
      if (!allMatch) continue;
      const key = `${a.id}_${b.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const gpA = careerByPid[a.id]?.gp || 0;
      const gpB = careerByPid[b.id]?.gp || 0;
      // Prefer keeping the one with longer/more complete name, or higher GP
      const keepA = ta.length !== tb.length ? ta.length > tb.length : gpA >= gpB;
      suggestions.push({
        source: keepA ? b : a,
        target: keepA ? a : b,
        gpSource: keepA ? gpB : gpA,
        gpTarget: keepA ? gpA : gpB,
      });
    }
  }
  return suggestions;
}

async function showMergeTeamsModal() {
  const data = window._playerDirCache || await _buildPlayerDirectoryData();
  const allTeams = data.allTeams || [];
  if (allTeams.length < 2) {
    toast('Minimal 2 tim diperlukan untuk merge', 'info');
    return;
  }
  const suggestions = _suggestTeamDuplicates(allTeams);
  const aliases = (await getSetting('team_aliases', {})) || {};
  const aliasEntries = Object.entries(aliases);

  const suggHtml = suggestions.length ? `
    <div style="margin-bottom:14px">
      <div style="font-size:12px;font-weight:700;color:var(--text-muted);text-transform:uppercase;margin-bottom:6px">Saran Tim Sama (${suggestions.length})</div>
      <div style="display:flex;flex-direction:column;gap:6px;max-height:170px;overflow-y:auto">
        ${suggestions.map(s => `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;background:var(--bg-elevated);border:1px solid var(--border);border-radius:6px;font-size:12px">
            <div><strong>${_escAttr(s.source)}</strong> <span style="color:var(--text-muted)">→</span> <strong style="color:var(--accent-success)">${_escAttr(s.target)}</strong></div>
            <button class="btn btn-primary btn-sm" onclick="mergeTeams('${_escAttr(s.source).replace(/'/g, "\\'")}', '${_escAttr(s.target).replace(/'/g, "\\'")}', true)">Gabungkan</button>
          </div>
        `).join('')}
      </div>
    </div>` : '';

  const aliasHtml = aliasEntries.length ? `
    <div style="margin-top:12px;font-size:11px;color:var(--text-muted)">
      Alias tersimpan (${aliasEntries.length}): ${aliasEntries.slice(0, 6).map(([k, v]) => `${_escAttr(k)} → ${_escAttr(v)}`).join(', ')}${aliasEntries.length > 6 ? '…' : ''}
    </div>` : '';

  const opts = allTeams.map(t => `<option value="${_escAttr(t)}">${_escAttr(t)}</option>`).join('');

  showModal('Merge Tim / Sekolah', `
    <div style="font-size:12px;color:var(--text-muted);margin-bottom:12px">
      Gabungkan dua nama tim yang sebenarnya sekolah/klub yang sama. Semua pertandingan, statistik, dan sinkronisasi berikutnya akan otomatis memakai nama tim tujuan.
    </div>
    ${suggHtml}
    <div class="form-group">
      <label class="form-label">Tim Sumber (akan digabung)</label>
      <select class="form-select" id="merge-team-src">
        <option value="">— Pilih tim sumber —</option>
        ${opts}
      </select>
    </div>
    <div class="form-group">
      <label class="form-label">Tim Tujuan (nama utama)</label>
      <select class="form-select" id="merge-team-dst">
        <option value="">— Pilih tim tujuan —</option>
        ${opts}
      </select>
    </div>
    ${aliasHtml}
  `, async () => {
    const src = document.getElementById('merge-team-src')?.value || '';
    const dst = document.getElementById('merge-team-dst')?.value || '';
    if (!src || !dst) { toast('Pilih tim sumber dan tim tujuan', 'error'); return false; }
    if (src === dst) { toast('Tim sumber dan tujuan tidak boleh sama', 'error'); return false; }
    await mergeTeams(src, dst, false);
  });
}

async function mergeTeams(sourceTeam, targetTeam, reopenModal = false) {
  if (!sourceTeam || !targetTeam || sourceTeam === targetTeam) return;
  const matches = await txGetAll('matches');
  const ts = now();
  let updatedMatches = 0;

  for (const m of matches) {
    let changed = false;
    if (m.home_team === sourceTeam) { m.home_team = targetTeam; changed = true; }
    if (m.opponent === sourceTeam) { m.opponent = targetTeam; changed = true; }
    if (changed) {
      m.updated_at = ts;
      await txPut('matches', m);
      updatedMatches++;
    }
    const gs = await getSetting(`gs_match_${m.id}`, null);
    if (gs && (gs.homeTeamName === sourceTeam || gs.awayTeamName === sourceTeam)) {
      if (gs.homeTeamName === sourceTeam) gs.homeTeamName = targetTeam;
      if (gs.awayTeamName === sourceTeam) gs.awayTeamName = targetTeam;
      await setSetting(`gs_match_${m.id}`, gs);
    }
  }

  const aliases = (await getSetting('team_aliases', {})) || {};
  for (const [k, v] of Object.entries(aliases)) {
    if (v === sourceTeam) aliases[k] = targetTeam;
  }
  aliases[sourceTeam] = targetTeam;
  await setSetting('team_aliases', aliases);

  if (state.dashTeam === sourceTeam) state.dashTeam = targetTeam;
  if (state.taTeam === sourceTeam) state.taTeam = targetTeam;
  if (state.paTeam === sourceTeam) state.paTeam = targetTeam;

  window._playerDirCache = null;
  toast(`Tim "${sourceTeam}" digabung ke "${targetTeam}" (${updatedMatches} match diperbarui)`, 'success');
  if (reopenModal) {
    closeModal();
    await renderPlayers();
    await showMergeTeamsModal();
  } else {
    await renderPlayers();
  }
}

async function showMergePlayersModal() {
  const data = window._playerDirCache || await _buildPlayerDirectoryData();
  const players = [...(data.players || [])].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const careerByPid = data.careerByPid || {};
  if (players.length < 2) {
    toast('Minimal 2 pemain diperlukan untuk merge', 'info');
    return;
  }

  const suggestions = _suggestPlayerDuplicates(players, careerByPid);
  const suggHtml = suggestions.length ? `
    <div style="margin-bottom:14px">
      <div style="font-size:12px;font-weight:700;color:var(--text-muted);text-transform:uppercase;margin-bottom:6px">Saran Pemain Duplikat (${suggestions.length})</div>
      <div style="display:flex;flex-direction:column;gap:6px;max-height:190px;overflow-y:auto">
        ${suggestions.map(s => {
          const srcTeams = [...(careerByPid[s.source.id]?.teams || [])].join(', ') || 'No team';
          const dstTeams = [...(careerByPid[s.target.id]?.teams || [])].join(', ') || 'No team';
          return `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;background:var(--bg-elevated);border:1px solid var(--border);border-radius:6px;font-size:12px">
            <div style="min-width:0">
              <div><strong>${_escAttr(s.source.name)}</strong> <span class="td-muted">(${s.gpSource} GP · ${_escAttr(srcTeams)})</span></div>
              <div style="color:var(--text-muted)">→ <strong style="color:var(--accent-success)">${_escAttr(s.target.name)}</strong> <span class="td-muted">(${s.gpTarget} GP · ${_escAttr(dstTeams)})</span></div>
            </div>
            <div style="display:flex;gap:4px;flex-shrink:0">
              <button class="btn btn-secondary btn-sm" title="Tukar arah merge" onclick="mergePlayers('${s.target.id}', '${s.source.id}', true)">⇄</button>
              <button class="btn btn-primary btn-sm" onclick="mergePlayers('${s.source.id}', '${s.target.id}', true)">Gabungkan</button>
            </div>
          </div>`;
        }).join('')}
      </div>
    </div>` : '';

  const opts = players.map(p => {
    const gp = careerByPid[p.id]?.gp || 0;
    const teams = [...(careerByPid[p.id]?.teams || [])].join(', ');
    return `<option value="${p.id}">${_escAttr(p.name)} (${gp} GP${teams ? ' · ' + _escAttr(teams) : ''})</option>`;
  }).join('');

  showModal('Merge Pemain Duplikat', `
    <div style="font-size:12px;color:var(--text-muted);margin-bottom:12px">
      Gabungkan pemain yang memiliki nama berbeda namun orangnya sama. Semua statistik pertandingan & event akan dipindahkan ke pemain tujuan, dan sinkronisasi berikutnya otomatis memakai nama tujuan.
    </div>
    ${suggHtml}
    <div class="form-group">
      <label class="form-label">Pemain Sumber (akan dihapus & datanya dipindah)</label>
      <select class="form-select" id="merge-player-src">
        <option value="">— Pilih pemain sumber —</option>
        ${opts}
      </select>
    </div>
    <div class="form-group">
      <label class="form-label">Pemain Tujuan (dipertahankan)</label>
      <select class="form-select" id="merge-player-dst">
        <option value="">— Pilih pemain tujuan —</option>
        ${opts}
      </select>
    </div>
  `, async () => {
    const src = document.getElementById('merge-player-src')?.value || '';
    const dst = document.getElementById('merge-player-dst')?.value || '';
    if (!src || !dst) { toast('Pilih pemain sumber dan pemain tujuan', 'error'); return false; }
    if (src === dst) { toast('Pemain sumber dan tujuan tidak boleh sama', 'error'); return false; }
    await mergePlayers(src, dst, false);
  });
}

async function mergePlayers(sourceId, targetId, reopenModal = false) {
  if (!sourceId || !targetId || sourceId === targetId) return;
  const [srcPlayer, dstPlayer] = await Promise.all([
    txGet('players', sourceId),
    txGet('players', targetId),
  ]);
  if (!srcPlayer || !dstPlayer) {
    toast('Pemain tidak ditemukan', 'error');
    return;
  }

  const ts = now();
  const [events, rosters, pmsList, matches] = await Promise.all([
    txGetAll('game_events'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
    txGetAll('matches'),
  ]);

  // Reassign game_events
  for (const e of events) {
    if (e.player_id === sourceId) {
      e.player_id = targetId;
      await txPut('game_events', e);
    }
  }

  // Reassign match_rosters (avoid duplicate match+player)
  const existingRosterMatches = new Set(rosters.filter(r => r.player_id === targetId).map(r => r.match_id));
  for (const r of rosters) {
    if (r.player_id === sourceId) {
      if (existingRosterMatches.has(r.match_id)) {
        await txDelete('match_rosters', r.id);
      } else {
        r.player_id = targetId;
        await txPut('match_rosters', r);
        existingRosterMatches.add(r.match_id);
      }
    }
  }

  // Reassign player_match_stats (avoid duplicate match+player)
  const existingPmsMatches = new Set(pmsList.filter(s => s.player_id === targetId).map(s => s.match_id));
  for (const s of pmsList) {
    if (s.player_id === sourceId) {
      if (existingPmsMatches.has(s.match_id)) {
        await txDelete('player_match_stats', s.id);
      } else {
        s.player_id = targetId;
        await txPut('player_match_stats', s);
        existingPmsMatches.add(s.match_id);
      }
    }
  }

  // Update Genius Sports box scores & shot chart names
  const srcKey = String(srcPlayer.name || '').trim().toLowerCase();
  for (const m of matches) {
    const gs = await getSetting(`gs_match_${m.id}`, null);
    if (!gs) continue;
    let changed = false;
    for (const row of [...(gs.homeBox || []), ...(gs.awayBox || [])]) {
      if (String(row.name || '').trim().toLowerCase() === srcKey) {
        row.name = dstPlayer.name;
        changed = true;
      }
    }
    for (const sc of (gs.shotChart || [])) {
      if (String(sc.player || '').trim().toLowerCase() === srcKey) {
        sc.player = dstPlayer.name;
        changed = true;
      }
    }
    if (changed) await setSetting(`gs_match_${m.id}`, gs);
  }

  // Fill missing metadata on target player
  let dstChanged = false;
  for (const field of ['number', 'position', 'height', 'dob', 'dominant_hand', 'gender', 'level']) {
    if (!dstPlayer[field] && srcPlayer[field]) {
      dstPlayer[field] = srcPlayer[field];
      dstChanged = true;
    }
  }
  if (dstChanged) {
    dstPlayer.updated_at = ts;
    await txPut('players', dstPlayer);
  }

  // Save persistent alias for future syncs
  const aliases = (await getSetting('player_aliases', {})) || {};
  for (const [k, v] of Object.entries(aliases)) {
    if (String(v).trim().toLowerCase() === srcKey) aliases[k] = dstPlayer.name;
  }
  if (srcKey) aliases[srcKey] = dstPlayer.name;
  await setSetting('player_aliases', aliases);

  await txDelete('players', sourceId);
  window._playerDirCache = null;
  toast(`"${srcPlayer.name}" digabung ke "${dstPlayer.name}"`, 'success');

  if (reopenModal) {
    closeModal();
    await renderPlayers();
    await showMergePlayersModal();
  } else {
    await renderPlayers();
  }
}
