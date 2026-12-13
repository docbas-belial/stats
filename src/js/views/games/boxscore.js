// ============================================================
// BOX SCORE
// ============================================================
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

function calcPlayerStatsFromBoxData(p, roster, gsData, pmMap) {
  // Try to find player in GS homeBox or awayBox
  const homePlayers = gsData?.homeBox || [];
  const awayPlayers = gsData?.awayBox || [];
  
  // Find the player by name in GS data
  const gsPlayer = [...homePlayers, ...awayPlayers].find(
    r => String(r.name || '').trim().toLowerCase() === String(p.name || '').trim().toLowerCase()
  );
  
  if (gsPlayer) {
    const s = {
      pts: gsPlayer.pts || 0,
      fgm: gsPlayer.fgm ?? 0, fga: gsPlayer.fga ?? 0,
      pm2: gsPlayer.pm2 ?? 0, pa2: gsPlayer.pa2 ?? 0,
      pm3: gsPlayer.pm3 ?? 0, pa3: gsPlayer.pa3 ?? 0,
      ftm: gsPlayer.ftm || 0, fta: gsPlayer.fta || 0,
      orb: gsPlayer.orb || 0, drb: gsPlayer.drb || 0,
      ast: gsPlayer.ast || 0, stl: gsPlayer.stl || 0,
      blk: gsPlayer.blk || 0, tov: gsPlayer.tov || 0, pf: gsPlayer.pf || 0,
    };
    // Calculate EFF
    s.fga = s.fgm + (s.pm2 || 0) + (s.pm3 || 0);
    s.trb = s.orb + s.drb;
    s.eff = (s.pts + s.trb + s.ast + s.stl + s.blk) - (s.fga - s.fgm) - (s.fta - s.ftm) - s.tov;
    return s;
  }
  
  // Fallback: use match_score divided roughly, or zeros
  return {
    pts: 0, fgm: 0, fga: 0, pm2: 0, pa2: 0, pm3: 0, pa3: 0,
    ftm: 0, fta: 0, orb: 0, drb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0,
    fgPct: 'N/A', p2Pct: 'N/A', p3Pct: 'N/A', ftPct: 'N/A',
    eff: 'N/A',
  };
}

function calcTeamBoxScoreFromBoxScore(box, teamSide) {
  // Calculate team box score from GS box score data
  let pts = 0, fgm = 0, fga = 0, pm2 = 0, pa2 = 0, pm3 = 0, pa3 = 0;
  let ftm = 0, fta = 0, orb = 0, drb = 0, ast = 0, stl = 0, blk = 0, tov = 0, pf = 0;
  
  for (const row of (box || [])) {
    pts += row.pts || 0;
    fgm += row.fgm || 0;
    fga += row.fga || 0;
    pm2 += row.pm2 || 0;
    pa2 += row.pa2 || 0;
    pm3 += row.pm3 || 0;
    pa3 += row.pa3 || 0;
    ftm += row.ftm || 0;
    fta += row.fta || 0;
    orb += row.orb || 0;
    drb += row.drb || 0;
    ast += row.ast || 0;
    stl += row.stl || 0;
    blk += row.blk || 0;
    pf += row.pf || 0;
  }
  
  const trb = orb + drb;
  const fgPct = fga > 0 ? (fgm / fga * 100).toFixed(1) : 'N/A';
  const p2Pct = pa2 > 0 ? (pm2 / pa2 * 100).toFixed(1) : 'N/A';
  const p3Pct = pa3 > 0 ? (pm3 / pa3 * 100).toFixed(1) : 'N/A';
  const ftPct = fta > 0 ? (ftm / fta * 100).toFixed(1) : 'N/A';
  const eff = (pts + trb + ast + stl + blk) - (fga - fgm) - (fta - ftm) - tov;
  
  return { pts, fgm, fga, fgPct, pm2, pa2, p2Pct, pm3, pa3, p3Pct, ftm, fta, ftPct, orb, drb, trb, ast, stl, blk, tov, pf, eff };
}

async function renderBoxScore() {
  const content = document.getElementById('content');
  const actionsEl = document.getElementById('topbar-actions');
  
  const matches = await txGetAll('matches');
  const completedMatches = matches.filter(m=>m.status==='completed'||m.status==='live'||m.status==='archived');
  completedMatches.sort((a,b)=>new Date(b.date||0)-new Date(a.date||0));
  
  if (!completedMatches.length) {
    content.innerHTML = `<div class="empty-state"><div class="empty-state-icon">📊</div><div class="empty-state-title">No completed matches</div></div>`;
    return;
  }
  
  const match = state.bsView === 'detail' && state.selectedMatchId ? await txGet('matches', state.selectedMatchId) : null;
  if (!match) { state.bsView = 'list'; await renderBoxScoreList(completedMatches); return; }

  actionsEl.innerHTML = `
    <button class="btn btn-secondary btn-sm" onclick="backToBoxScoreList()">← Matches</button>
    <button class="btn btn-sm" style="background:rgba(245,158,11,.15);color:#fbbf24;border:1px solid rgba(245,158,11,.3)" onclick="showManualStatsModal('${state.selectedMatchId}')">📝 Edit Stats</button>
    <button class="btn btn-secondary btn-sm" onclick="exportBoxScoreCSV()">CSV</button>`;
  
  const [players, roster, gsData] = await Promise.all([
    txGetAll('players'),
    txGetAll('match_rosters','match_id',match.id),
    getSetting(`gs_match_${match.id}`, null),
  ]);
  
  const rosterIds = roster.length ? roster.map(r=>r.player_id) : [];
  const rosterPlayers = players.filter(p=>rosterIds.includes(p.id));
  
  // Calculate team totals from Genius Sports box score data if available,
  // otherwise fall back to basic match scores
  // Try to get box score data from GS if available, otherwise use match scores
  let tsPts = match.home_score || 0;
  let osPts = match.away_score || 0;
  
  // Calculate from roster if we have GS data
  if (gsData && (gsData.homeBox?.length || gsData.awayBox?.length)) {
    // Will be calculated in the rendering section below
    tsPts = gsData.homeBox?.reduce((sum, r) => sum + (r.pts || 0), 0) || match.home_score || 0;
    osPts = gsData.awayBox?.reduce((sum, r) => sum + (r.pts || 0), 0) || match.away_score || 0;
  }
  const teamName = await getSetting('team_name','My Team');
  const homeDisplay = match.home_team || teamName;
  
  // Load player_match_stats for MIN
  const pmStats = await txGetAll('player_match_stats', 'match_id', match.id);
  const pmMap   = Object.fromEntries(pmStats.map(s => [s.player_id, s]));

  const rosterByPid = Object.fromEntries(roster.map(r => [r.player_id, r]));
  const gsHomeNumByName = _buildGsHomeNumberMap(gsData);

  const playerStats = rosterPlayers.map(p => ({
    p,
    matchNumber: _getMatchPlayerNumber(p, rosterByPid, gsHomeNumByName),
    // Use GS box score data for per-player stats if available, otherwise use match scores
    stats:   calcPlayerStatsFromBoxData(p, roster, gsData, pmMap),
    minutes: pmMap[p.id]?.minutes ?? null,
  }));
  // Urut sesuai nomor punggung (tanpa nomor di paling bawah)
  playerStats.sort((a,b) => {
    const na = (a.matchNumber == null || a.matchNumber === '') ? Infinity : Number(a.matchNumber);
    const nb = (b.matchNumber == null || b.matchNumber === '') ? Infinity : Number(b.matchNumber);
    return na - nb || String(a.p.name).localeCompare(String(b.p.name));
  });

  const calcHomeScore = tsPts;
  const calcAwayScore = osPts;
  const scoreMatch    = match.home_score === calcHomeScore || match.home_score === null;

  // Opponent aggregate stats (from opp_stats stored on match, or computed from away events)
  const oppStored = match.opp_stats || null;
  const os2 = oppStored || osPts; // prefer stored, fallback to computed

  function pct(m,a){ return a>0 ? (m/a*100).toFixed(1)+'%' : '—'; }
  // FIBA minutes format: MM:SS (minutes stored as decimal)
/* FIBA EFF = (PTS+REB+AST+STL+BLK) - (missed FG + missed FT + TO) */
  function minFmt(m){
    if (m == null || m === '' || isNaN(Number(m))) return '—';
    const total = Math.round(Number(m) * 60);
    const mm = Math.floor(total / 60), ss = total % 60;
    return String(mm).padStart(2,'0') + ':' + String(ss).padStart(2,'0');
  }
  // FIBA EFF = (PTS+REB+AST+STL+BLK) - (missed FG + missed FT + TO)
  const effOf = s => (s.pts + s.trb + s.ast + s.stl + s.blk) - (s.fga - s.fgm) - (s.fta - s.ftm) - s.tov;
  // Column order: PTS | FGA FGM FG% | 2PT M A % | 3PT M A % | FT A M FT% | ORB DRB REB | AST TO STL BLK PF | EFF
  const fibaCells = s => `
    <td class="td-num">${s.fga}</td><td class="td-num">${s.fgm}</td><td class="td-num">${pct(s.fgm,s.fga)}</td>
    <td class="td-num">${s.pm2}</td><td class="td-num">${s.pa2}</td><td class="td-num">${pct(s.pm2,s.pa2)}</td>
    <td class="td-num">${s.pm3}</td><td class="td-num">${s.pa3}</td><td class="td-num">${pct(s.pm3,s.pa3)}</td>
    <td class="td-num">${s.fta}</td><td class="td-num">${s.ftm}</td><td class="td-num">${pct(s.ftm,s.fta)}</td>
    <td class="td-num">${s.orb}</td><td class="td-num">${s.drb}</td><td class="td-num" style="font-weight:600">${s.trb}</td>
    <td class="td-num">${s.ast}</td>
    <td class="td-num" style="color:var(--accent-danger)">${s.tov}</td>
    <td class="td-num">${s.stl}</td><td class="td-num">${s.blk}</td>
    <td class="td-num" style="color:var(--accent-warning)">${s.pf}</td>
    <td class="td-num" style="font-weight:700;color:${effOf(s)>=0?'var(--accent-success)':'var(--accent-danger)'}">${effOf(s)}</td>`;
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
  // Opponent -> same structure as calcBoxScore
  const g = v => v ?? 0;
  const oppS = {
    pts: g(os2.pts ?? calcAwayScore),
    pm2: g(os2.pm2), pa2: g(os2.pa2), pm3: g(os2.pm3), pa3: g(os2.pa3),
    ftm: g(os2.ftm), fta: g(os2.fta), orb: g(os2.orb), drb: g(os2.drb),
    ast: g(os2.ast), stl: g(os2.stl), blk: g(os2.blk), tov: g(os2.tov), pf: g(os2.pf),
  };
  oppS.fgm = oppS.pm2 + oppS.pm3; oppS.fga = oppS.pa2 + oppS.pa3; oppS.trb = oppS.orb + oppS.drb;

  content.innerHTML = `
  <div style="margin-bottom:14px">
    <div style="font-size:20px;font-weight:800;margin-bottom:4px">${homeDisplay} vs ${match.opponent}</div>
    <div style="color:var(--text-muted);font-size:13px">${match.date?.split('T')[0]||'—'} · ${match.competition||'—'} · ${match.category||''} · ${match.venue||'No venue'}</div>
    ${!scoreMatch && match.home_score !== null
      ? `<div style="color:var(--accent-warning);font-size:12px;margin-top:4px">⚠ Stored score (${match.home_score}) differs from event total (${calcHomeScore}). Events are primary source.</div>`
      : ''}
  </div>

  <!-- Score banner -->
  <div style="display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:12px;margin-bottom:16px;
              background:var(--bg-card);border:1px solid var(--border);border-radius:var(--radius-lg);padding:18px">
    <div style="text-align:center">
      <div style="font-size:11px;font-weight:700;color:var(--accent-primary);text-transform:uppercase;margin-bottom:4px">${homeDisplay}</div>
      <div style="font-size:50px;font-weight:800;font-variant-numeric:tabular-nums;line-height:1">${calcHomeScore}</div>
    </div>
    <div style="text-align:center;color:var(--text-muted);font-size:18px;font-weight:600">FINAL</div>
    <div style="text-align:center">
      <div style="font-size:11px;font-weight:700;color:var(--accent-danger);text-transform:uppercase;margin-bottom:4px">${match.opponent}</div>
      <div style="font-size:50px;font-weight:800;font-variant-numeric:tabular-nums;line-height:1">${calcAwayScore}</div>
    </div>
  </div>

  <!-- Detail Tabs -->
  <div class="tab-bar">
    <div class="tab ${state.bsTab!=='playbyplay'?'active':''}" onclick="switchBoxScoreTab('boxscore')">📊 Box Score</div>
    <div class="tab ${state.bsTab==='playbyplay'?'active':''}" onclick="switchBoxScoreTab('playbyplay')">📋 Play-by-Play ${gsData?.playByPlay?.length ? `(${gsData.playByPlay.length})` : ''}</div>
  </div>

  <div id="bs-tab-body">
  ${state.bsTab === 'playbyplay'
    ? _renderMatchPlayByPlay(gsData, homeDisplay, match.opponent)
    : `

  <!-- Home player box score (FIBA layout) -->
  <div class="card" style="margin-bottom:14px">
    <div class="card-header">
      <span class="card-title">${homeDisplay} — Player Stats</span>
      <span style="font-size:11px;color:var(--text-muted)">${playerStats.length} pemain · urut nomor punggung</span>
    </div>
    <div class="tbl-wrap">
      <table class="bs-tbl">
        <thead>${fibaHead('<th>#</th><th class="col-name">Player</th><th>MIN</th>')}</thead>
        <tbody>
          ${playerStats.map(({p, matchNumber, stats: s, minutes}) => `<tr>
            <td><input class="bs-num-input" type="number" inputmode="numeric" min="0" max="99" step="1"
                value="${matchNumber ?? ''}" placeholder="#" title="Input nomor punggung"
                onchange="setPlayerNumber('${p.id}', this.value)"></td>
            <td class="col-name" style="font-weight:600;white-space:nowrap">${p.name}</td>
            <td class="td-num" style="color:var(--text-muted)">${minFmt(minutes)}</td>
            <td class="td-num" style="font-weight:700;color:var(--text-primary)">${s.pts}</td>
            ${fibaCells(s)}
          </tr>`).join('')}
        </tbody>
        <tfoot style="background:var(--bg-elevated)">
          <tr style="font-weight:700;color:var(--accent-primary)">
            <td colspan="2" class="col-name">TEAM TOTAL</td>
            <td class="td-num">—</td>
            <td class="td-num">${tsPts}</td>
            ${fibaCells(tsPts)}
          </tr>
        </tfoot>
      </table>
    </div>
    <div style="font-size:11px;color:var(--text-muted);margin-top:8px;padding:0 4px;line-height:1.5">
      EFF = (PTS + REB + AST + STL + BLK) − (FG miss + FT miss + TO). Kolom +/- tidak ditampilkan karena belum ada pencatatan pemain di lapangan.
    </div>
  </div>

  <!-- Opponent team stats -->
  <div class="card" style="margin-bottom:14px">
    <div class="card-header">
      <span class="card-title">⚡ ${match.opponent} — Team Stats</span>
      <span style="font-size:11px;color:var(--text-muted)">${oppStored ? 'Manual input' : 'Dari event'}</span>
    </div>
    <div class="tbl-wrap">
      <table class="bs-tbl">
        <thead>${fibaHead('<th class="col-name">Team</th>')}</thead>
        <tbody>
          <tr style="color:var(--accent-danger)">
            <td class="col-name" style="font-weight:700;white-space:nowrap">${match.opponent}</td>
            <td class="td-num" style="font-weight:700">${oppS.pts}</td>
            ${fibaCells(oppS)}
          </tr>
        </tbody>
      </table>
    </div>
    ${!oppStored ? `<div style="font-size:11px;color:var(--text-muted);margin-top:6px;padding:0 4px">
      💡 Klik <strong>📝 Edit Stats</strong> → tab <strong>⚡ ${match.opponent}</strong> untuk input statistik lawan secara manual.
    </div>` : ''}
  </div>

  ${gsData?.awayBox?.length ? `
  <!-- Opponent individual players (Genius Sports) -->
  <div class="card" style="margin-bottom:14px">
    <div class="card-header">
      <span class="card-title">⚡ ${match.opponent} — Player Stats (Genius Sports)</span>
      <span style="font-size:11px;color:var(--text-muted)">${gsData.awayBox.length} pemain</span>
    </div>
    <div class="tbl-wrap">
      <table class="bs-tbl">
        <thead>${fibaHead('<th>#</th><th class="col-name">Player</th><th>MIN</th>')}</thead>
        <tbody>
          ${gsData.awayBox.map(ap => {
            const s = { ...ap, fgm: ap.fgm ?? (ap.pm2 + ap.pm3), fga: ap.fga ?? (ap.pa2 + ap.pa3), trb: ap.trb ?? (ap.orb + ap.drb) };
            return `<tr>
              <td class="td-num" style="color:var(--text-muted)">${ap.number ?? '—'}</td>
              <td class="col-name" style="font-weight:600;white-space:nowrap">${ap.name}</td>
              <td class="td-num" style="color:var(--text-muted)">${ap.minsText || minFmt(ap.minutes)}</td>
              <td class="td-num" style="font-weight:700">${s.pts}</td>
              ${fibaCells(s)}
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>
  </div>` : ''}`}
  </div>`;
  window._currentGsData = gsData;
  window._currentGsTeams = { home: match.home_team || teamName, away: match.opponent };
  if (state.bsTab === 'shotchart') _filterMatchShotChart();
  if (state.bsTab === 'playbyplay') _filterMatchPbp();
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
      <div style="font-size:13px;color:var(--text-muted);margin-top:4px">Sync this match from the <strong>Sync Competition</strong> menu to see shooting chart.</div>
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
        <option value="home">${homeName}</option>
        <option value="away">${awayName}</option>
      </select>
      <select class="form-select" id="sc-filter-period" onchange="_filterMatchShotChart()" style="width:auto;min-width:120px;font-size:12px">
        <option value="all">All Quarters</option>
        ${periods.map(p => `<option value="${p}">${p <= 4 ? 'Q' + p : 'OT' + (p - 4)}</option>`).join('')}
      </select>
      <select class="form-select" id="sc-filter-result" onchange="_filterMatchShotChart()" style="width:auto;min-width:120px;font-size:12px">
        <option value="all">Made & Missed</option>
        <option value="made">Made Only</option>
        <option value="missed">Missed Only</option>
      </select>
      <select class="form-select" id="sc-filter-player" onchange="_filterMatchShotChart()" style="width:auto;min-width:170px;font-size:12px">
        <option value="all">All Players</option>
        ${players.map(pl => `<option value="${pl.replace(/"/g, '&quot;')}">${pl}</option>`).join('')}
      </select>
    </div>

    <div class="sc-court-wrap" id="sc-court-container">
      <!-- Horizontal Full Basketball Court SVG (28m x 15m) -->
      <svg class="sc-court-svg" viewBox="0 0 1000 536" preserveAspectRatio="none">
        <rect x="0" y="0" width="1000" height="536" fill="#131c2e" />
        <rect x="10" y="10" width="980" height="516" fill="none" stroke="#334155" stroke-width="2" />
        <!-- Center line & circle -->
        <line x1="500" y1="10" x2="500" y2="526" stroke="#334155" stroke-width="2" />
        <circle cx="500" cy="268" r="64" fill="none" stroke="#334155" stroke-width="2" />
        <!-- Left Paint & 3pt arc -->
        <rect x="10" y="181" width="190" height="174" fill="rgba(59,130,246,0.06)" stroke="#334155" stroke-width="2" />
        <circle cx="200" cy="268" r="64" fill="none" stroke="#334155" stroke-width="2" />
        <path d="M 10 38 L 95 38 A 238 238 0 0 1 95 498 L 10 498" fill="none" stroke="#475569" stroke-width="2" />
        <circle cx="62" cy="268" r="8" fill="none" stroke="#f59e0b" stroke-width="2.5" />
        <line x1="48" y1="238" x2="48" y2="298" stroke="#94a3b8" stroke-width="3" />
        <!-- Right Paint & 3pt arc -->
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
      <span>🟢 ${homeName} Made</span>
      <span>🔴 ${homeName} Missed</span>
      <span>🔵 ${awayName} Made</span>
      <span>🟠 ${awayName} Missed</span>
    </div>
  </div>`;
}

function _filterMatchShotChart() {
  const gsData = window._currentGsData;
  const layer = document.getElementById('sc-dots-layer');
  const badges = document.getElementById('sc-summary-badges');
  if (!gsData?.shotChart || !layer) return;

  const teamF   = document.getElementById('sc-filter-team')?.value || 'all';
  const perF    = document.getElementById('sc-filter-period')?.value || 'all';
  const resF    = document.getElementById('sc-filter-result')?.value || 'all';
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

  layer.innerHTML = filtered.map((s, idx) => {
    const label = `Q${s.period} · #${s.playerNo || '?'} ${s.playerName || ''} — ${s.shotDesc} (${s.made ? 'MADE' : 'MISSED'})`;
    return `<span class="sc-dot ${s.side} ${s.made ? 'made' : 'missed'}"
      style="top:${s.top}%;left:${s.left}%"
      title="${label.replace(/"/g, '&quot;')}"
      onclick="document.getElementById('sc-hover-info').textContent=this.title"></span>`;
  }).join('');
}

function _renderMatchPlayByPlay(gsData, homeName, awayName) {
  const pbp = gsData?.playByPlay || [];
  if (!pbp.length) {
    return `<div class="card"><div class="empty-state" style="padding:40px 20px">
      <div class="empty-state-icon">📋</div>
      <div class="empty-state-title">No Play-by-Play data</div>
      <div style="font-size:13px;color:var(--text-muted);margin-top:4px">Sync this match from the <strong>Sync Competition</strong> menu to see play-by-play.</div>
    </div></div>`;
  }

  const periods = [...new Set(pbp.map(r => r.period))].sort((a, b) => a - b);

  return `
  <div class="card">
    <div class="card-header" style="flex-wrap:wrap;gap:10px">
      <span class="card-title">📋 Play-by-Play (${pbp.length} aksi)</span>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <select class="form-select" id="pbp-filter-period" onchange="_filterMatchPbp()" style="width:auto;min-width:120px;font-size:12px">
          <option value="all">All Quarters</option>
          ${periods.map(p => `<option value="${p}">${p <= 4 ? 'Period ' + p : 'OT ' + (p - 4)}</option>`).join('')}
        </select>
        <select class="form-select" id="pbp-filter-team" onchange="_filterMatchPbp()" style="width:auto;min-width:140px;font-size:12px">
          <option value="all">All Teams</option>
          <option value="home">${homeName}</option>
          <option value="away">${awayName}</option>
        </select>
        <label style="display:flex;align-items:center;gap:5px;font-size:12px;cursor:pointer">
          <input type="checkbox" id="pbp-filter-scoring" onchange="_filterMatchPbp()"> Scoring only
        </label>
      </div>
    </div>
    <div class="pbp-list" id="pbp-list-body"></div>
  </div>`;
}

function _filterMatchPbp() {
  const gsData = window._currentGsData;
  const teams = window._currentGsTeams || { home: 'Home', away: 'Away' };
  const body = document.getElementById('pbp-list-body');
  if (!gsData?.playByPlay || !body) return;

  const perF = document.getElementById('pbp-filter-period')?.value || 'all';
  const teamF = document.getElementById('pbp-filter-team')?.value || 'all';
  const scoringOnly = document.getElementById('pbp-filter-scoring')?.checked || false;

  const filtered = gsData.playByPlay.filter(r => {
    if (perF !== 'all' && String(r.period) !== perF) return false;
    if (teamF !== 'all' && r.side !== teamF) return false;
    if (scoringOnly && !r.isScoring) return false;
    return true;
  });

  if (!filtered.length) {
    body.innerHTML = `<div style="padding:24px;text-align:center;color:var(--text-muted);font-size:13px">No actions match the current filter.</div>`;
    return;
  }

  body.innerHTML = filtered.map(r => {
    const teamBadge = r.side === 'home'
      ? `<span class="badge badge-blue" style="font-size:10px">${teams.home}</span>`
      : r.side === 'away'
        ? `<span class="badge badge-red" style="font-size:10px">${teams.away}</span>`
        : '';
    return `<div class="pbp-item ${r.isScoring ? 'scoring' : ''} ${r.side === 'neutral' ? 'neutral' : ''}">
      <span class="pbp-qtr">${r.period <= 4 ? 'Q' + r.period : 'OT' + (r.period - 4)}</span>
      <span class="pbp-clk">${r.clock || '—'}</span>
      <span class="pbp-scr">${r.score || '—'}</span>
      <div>${teamBadge} <span style="margin-left:4px">${r.action}</span></div>
    </div>`;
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
      toast('Nomor punggung harus angka 0–99', 'error');
      await renderBoxScore(); return;
    }
  }

  const matchId = state.selectedMatchId;
  if (matchId) {
    const [roster, allPlayers, gsData] = await Promise.all([
      txGetAll('match_rosters', 'match_id', matchId),
      txGetAll('players'),
      getSetting(`gs_match_${matchId}`, null),
    ]);
    // Derive player IDs from roster only (no longer dependent on game_events)
    const rosterIds = roster.length
      ? roster.map(r => r.player_id)
      : [];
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
        toast(`Nomor ${num} sudah dipakai ${dup?.name || 'pemain lain'} di pertandingan ini`, 'error');
        await renderBoxScore(); return;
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
  state.bsView = 'list';
  state.selectedMatchId = null;
  await navigate('boxscore');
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
  if (type === 'team') state.bsTeam = value;
  await renderBoxScore();
}

// Tampilan awal Box Score: filter lengkap + daftar pertandingan setelah memilih tim
async function renderBoxScoreList(allMatches) {
  const content = document.getElementById('content');
  document.getElementById('topbar-actions').innerHTML = '';
  const teamName = await getSetting('team_name', 'My Team');
  const gsEntries = await Promise.all(
    allMatches.map(m => getSetting(`gs_match_${m.id}`, null))
  );
  const genderByMatch = Object.fromEntries(allMatches.map((m, i) => [m.id, gsEntries[i]?.gender || '']));
  const levelByMatch  = Object.fromEntries(allMatches.map((m, i) => [m.id, gsEntries[i]?.level || m.level || '']));
  const ageByMatch    = Object.fromEntries(allMatches.map((m, i) => [m.id, gsEntries[i]?.ageGroup || m.ageGroup || '']));
  const yearByMatch   = Object.fromEntries(allMatches.map((m, i) => [m.id, gsEntries[i]?.year ? String(gsEntries[i].year) : (m.date && /^\d{4}/.test(m.date) ? m.date.slice(0, 4) : '')]));

  const compSet = new Set();
  const yearSet = new Set();
  for (const m of allMatches) {
    if (m.competition) compSet.add(m.competition);
    if (yearByMatch[m.id]) yearSet.add(yearByMatch[m.id]);
  }
  const comps = [...compSet].sort((a, b) => a.localeCompare(b));
  const years = [...yearSet].sort((a, b) => b.localeCompare(a));

  if (state.bsYear && !yearSet.has(state.bsYear)) state.bsYear = '';
  if (state.bsCompetition && !compSet.has(state.bsCompetition)) state.bsCompetition = '';

  let scoped = allMatches;
  if (state.bsYear) scoped = scoped.filter(m => yearByMatch[m.id] === state.bsYear);
  if (state.bsCompetition) scoped = scoped.filter(m => m.competition === state.bsCompetition);
  if (state.bsLevel) scoped = scoped.filter(m => levelByMatch[m.id] === state.bsLevel);
  if (state.bsLevel === 'Club' && state.bsAgeGroup) scoped = scoped.filter(m => ageByMatch[m.id] === state.bsAgeGroup);
  if (state.bsGender) scoped = scoped.filter(m => genderByMatch[m.id] === state.bsGender);

  const teamSet = new Set();
  for (const m of scoped) {
    if (m.home_team) teamSet.add(m.home_team);
    if (m.opponent) teamSet.add(m.opponent);
  }
  const teams = [...teamSet].sort((a, b) => a.localeCompare(b));
  if (state.bsTeam && !teamSet.has(state.bsTeam)) state.bsTeam = '';

  const list = state.bsTeam
    ? scoped.filter(m => m.home_team === state.bsTeam || m.opponent === state.bsTeam)
    : [];

  const esc = s => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;');
  const cards = list.map(m => {
    const gs = gsEntries.find(g => g?.gsMatchId === m.id);
    const homeBox = gs?.homeBox || [];
    const awayBox = gs?.awayBox || [];
    const hs = homeBox.length ? calcTeamBoxScoreFromBoxScore(homeBox, 'home').pts : m.home_score;
    const as = awayBox.length ? calcTeamBoxScoreFromBoxScore(awayBox, 'away').pts : m.away_score;
    const win = hs != null && as != null ? (hs > as ? 'home' : as > hs ? 'away' : '') : '';
    const sc = (v, side) => `<span style="${win && win !== side ? 'color:var(--text-muted)' : ''}">${v ?? '—'}</span>`;
    return `<div class="card bs-match" style="margin-bottom:10px;padding:14px 16px" onclick="openBoxScore('${m.id}')">
      <div style="display:flex;justify-content:space-between;gap:8px;font-size:12px;color:var(--text-muted)">
        <span>${m.date ? m.date.split('T')[0] : '—'}${m.venue ? ' · ' + esc(m.venue) : ''}</span>
        <span>${m.status === 'live' ? '<span class="badge badge-red">LIVE</span>' : esc(m.competition || '')}</span>
      </div>
      <div style="display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;gap:12px;margin-top:8px">
        <div style="text-align:right;font-weight:700;font-size:14px;color:var(--accent-primary)">${esc(m.home_team || teamName)}</div>
        <div style="font-size:26px;font-weight:800;font-variant-numeric:tabular-nums;white-space:nowrap">${sc(hs,'home')} <span style="color:var(--text-muted);font-weight:500">–</span> ${sc(as,'away')}</div>
        <div style="text-align:left;font-weight:700;font-size:14px;color:var(--accent-danger)">${esc(m.opponent)}</div>
      </div>
    </div>`;
  }).join('');

  content.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:14px">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <select class="form-select" onchange="changeBoxScoreFilter('year', this.value)" style="width:auto;min-width:100px;font-size:13px">
          <option value="">All Years</option>
          ${years.map(y => `<option value="${y}" ${state.bsYear === y ? 'selected' : ''}>${y}</option>`).join('')}
        </select>
        <select class="form-select" onchange="changeBoxScoreFilter('comp', this.value)" style="width:auto;min-width:170px;font-size:13px">
          <option value="">All Competitions</option>
          ${comps.map(c => `<option value="${encodeURIComponent(c)}" ${state.bsCompetition === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
        </select>
        <select class="form-select" onchange="changeBoxScoreFilter('level', this.value)" style="width:auto;min-width:150px;font-size:13px">
          <option value="">All Levels</option>
          ${BSM_LEVELS.map(lv => `<option value="${lv}" ${state.bsLevel === lv ? 'selected' : ''}>${lv}</option>`).join('')}
        </select>
        ${state.bsLevel === 'Club' ? `
          <select class="form-select" onchange="changeBoxScoreFilter('ageGroup', this.value)" style="width:auto;min-width:105px;font-size:13px">
            <option value="">U8–U18</option>
            ${BSM_CLUB_AGES.map(a => `<option value="${a}" ${state.bsAgeGroup === a ? 'selected' : ''}>${a}</option>`).join('')}
          </select>
        ` : ''}
        <select class="form-select" onchange="changeBoxScoreFilter('gender', this.value)" style="width:auto;min-width:120px;font-size:13px">
          <option value="">All Genders</option>
          <option value="Putra" ${state.bsGender === 'Putra' ? 'selected' : ''}>Men</option>
          <option value="Putri" ${state.bsGender === 'Putri' ? 'selected' : ''}>Women</option>
          ${isMixGenderAllowed(state.bsLevel) ? `<option value="MIX" ${state.bsGender === 'MIX' ? 'selected' : ''}>MIX</option>` : ''}
        </select>
        <select class="form-select" onchange="changeBoxScoreFilter('team', this.value)" style="width:auto;min-width:175px;font-size:13px">
          <option value="" ${!state.bsTeam ? 'selected' : ''}>— Select Team —</option>
          ${teams.map(t => `<option value="${t.replace(/"/g, '&quot;')}" ${state.bsTeam === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}
        </select>
      </div>
      ${state.bsTeam ? `<span style="font-size:12px;color:var(--text-muted)">${list.length} matches · click to view box score</span>` : ''}
    </div>
    ${!state.bsTeam ? `
      <div class="card empty-state" style="padding:40px 20px;text-align:center">
        <div class="empty-state-icon">📊</div>
        <div class="empty-state-title">Select a Team First</div>
        <div style="font-size:13px;color:var(--text-muted);margin-top:4px">Choose a team from the filter above to view match box scores.</div>
      </div>
    ` : (list.length ? cards : `<div class="card empty-state" style="padding:36px 20px;text-align:center"><div class="empty-state-title">No matches match the selected filters</div></div>`)}`;
}

async function changeBoxScoreMatch(id) {
  state.selectedMatchId = id;
  state.bsView = 'detail';
  await navigate('boxscore');
}

async function exportBoxScoreCSV() {
  if (!state.selectedMatchId) return;
  const [match, players, roster, pmStats, gsData] = await Promise.all([
    txGet('matches', state.selectedMatchId),
    txGetAll('players'),
    txGetAll('match_rosters', 'match_id', state.selectedMatchId),
    txGetAll('player_match_stats', 'match_id', state.selectedMatchId),
    getSetting(`gs_match_${state.selectedMatchId}`, null),
  ]);
  const pmMap      = Object.fromEntries(pmStats.map(s => [s.player_id, s]));
  const rosterByPid = Object.fromEntries(roster.map(r => [r.player_id, r]));
  const gsHomeNumByName = _buildGsHomeNumberMap(gsData);
  // Derive roster IDs from match roster instead of game_events
  const validHomeEvents = []; // no longer using game_events
  const rosterIds = [...new Set(roster.map(r => r.player_id).filter(Boolean))];

  const numOf = pid => {
    const p = players.find(pl => pl.id === pid);
    const n = _getMatchPlayerNumber(p, rosterByPid, gsHomeNumByName);
    return (n == null || n === '') ? Infinity : Number(n);
  };
  rosterIds.sort((a,b) => numOf(a) - numOf(b));
  const rows = [['Number','Name','MIN','PTS','FGA','FGM','FG%','2PT M','2PT A','2PT%','3PT M','3PT A','3PT%','FT A','FT M','FT%','ORB','DRB','REB','AST','TO','STL','BLK','PF','EFF']];
  for (const pid of rosterIds) {
    const p = players.find(pl => pl.id === pid);
    if (!p) continue;
    const matchNum = _getMatchPlayerNumber(p, rosterByPid, gsHomeNumByName);
    // Use player_match_stats for minutes, and GS box score data for stats if available
    const pm = pmMap[pid];
    const rawMin = pm?.minutes;
    const min = (rawMin == null || rawMin === '' || isNaN(Number(rawMin))) ? '' :
      (() => { const t = Math.round(Number(rawMin)*60); return String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0'); })();
    
    // Try to get stats from GS box score data first
    let s = { pts: 0, fgm: 0, fga: 0, pm2: 0, pa2: 0, pm3: 0, pa3: 0, fgPct: 'N/A', p2Pct: 'N/A', p3Pct: 'N/A', ftm: 0, fta: 0, ftPct: 'N/A', orb: 0, drb: 0, trb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, eff: 'N/A' };
    if (gsData && gsData.homeBox) {
      const gsPlayer = gsData.homeBox.find(r => String(r.name || '').trim().toLowerCase() === String(p.name || '').trim().toLowerCase());
      if (gsPlayer) {
        s = {
          pts: gsPlayer.pts || 0, fgm: gsPlayer.fgm ?? 0, fga: gsPlayer.fga ?? 0,
          pm2: gsPlayer.pm2 ?? 0, pa2: gsPlayer.pa2 ?? 0, pm3: gsPlayer.pm3 ?? 0, pa3: gsPlayer.pa3 ?? 0,
          fgPct: gsPlayer.fga > 0 ? (gsPlayer.fgm / gsPlayer.fga * 100).toFixed(1) : 'N/A',
          p2Pct: gsPlayer.pa2 > 0 ? (gsPlayer.pm2 / gsPlayer.pa2 * 100).toFixed(1) : 'N/A',
          p3Pct: gsPlayer.pa3 > 0 ? (gsPlayer.pm3 / gsPlayer.pa3 * 100).toFixed(1) : 'N/A',
          ftm: gsPlayer.ftm || 0, fta: gsPlayer.fta || 0,
          ftPct: gsPlayer.fta > 0 ? (gsPlayer.ftm / gsPlayer.fta * 100).toFixed(1) : 'N/A',
          orb: gsPlayer.orb || 0, drb: gsPlayer.drb || 0, ast: gsPlayer.ast || 0, stl: gsPlayer.stl || 0, blk: gsPlayer.blk || 0, tov: gsPlayer.tov || 0, pf: gsPlayer.pf || 0,
        };
        s.trb = s.orb + s.drb;
        s.eff = (s.pts + s.trb + s.ast + s.stl + s.blk) - (s.fga - s.fgm) - (s.fta - s.ftm) - s.tov;
      }
    }
    
    const fallbackMin = min || '—';
    rows.push([matchNum ?? '', p.name, fallbackMin,
      s.pts, s.fga, s.fgm, s.fgPct,
      s.pm2, s.pa2, s.p2Pct,
      s.pm3, s.pa3, s.p3Pct,
      s.fta, s.ftm, s.ftPct,
      s.orb, s.drb, s.trb,
      s.ast, s.tov, s.stl, s.blk, s.pf,
      s.eff]);
  }

  // Append opponent row if available
  const opp = match.opp_stats;
  if (opp) {
    rows.push([]);
    const o = k => opp[k] || 0;
    const fgm = o('pm2')+o('pm3'), fga = o('pa2')+o('pa3'), reb = o('orb')+o('drb');
    rows.push(['','OPPONENT','', o('pts'), fga, fgm, '',
      o('pm2'), o('pa2'), '', o('pm3'), o('pa3'), '', o('fta'), o('ftm'), '',
      o('orb'), o('drb'), reb, o('ast'), o('tov'), o('stl'), o('blk'), o('pf'),
      (o('pts') + reb + o('ast') + o('stl') + o('blk')) - (fga - fgm) - (o('fta') - o('ftm')) - o('tov')]);
  }

  const csv = rows.map(r => r.join(',')).join('\n');
  downloadFile(`boxscore_${match?.opponent||'match'}_${match?.date?.split('T')[0]||''}.csv`, csv, 'text/csv');
  toast('CSV exported', 'success');
}


Object.assign(window, {
  renderBoxScore,
  switchBoxScoreTab,
  _renderMatchShotChart,
  _filterMatchShotChart,
  _renderMatchPlayByPlay,
  _filterMatchPbp,
  setPlayerNumber,
  backToBoxScoreList,
  changeBoxScoreFilter,
  renderBoxScoreList,
  changeBoxScoreMatch,
  exportBoxScoreCSV,
});
export { renderBoxScore };
