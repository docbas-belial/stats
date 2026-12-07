// ============================================================
// DASHBOARD
// ============================================================

async function changeDashboardFilter(type, value) {
  if (type === 'competition') state.dashCompetition = decodeURIComponent(value);
  if (type === 'level') {
    state.dashLevel = value;
    if (value !== 'Club') state.dashAgeGroup = '';
  }
  if (type === 'ageGroup') state.dashAgeGroup = value;
  if (type === 'year') state.dashYear = value;
  if (type === 'team') state.dashTeam = value;
  if (type === 'gender') state.dashGender = value;
  await renderDashboard();
}

async function clearDashboardFilters() {
  state.dashCompetition = '';
  state.dashLevel = '';
  state.dashAgeGroup = '';
  state.dashYear = '';
  state.dashTeam = '';
  state.dashGender = '';
  await renderDashboard();
}

function _inferMatchAgeGroup(m, gs) {
  if (gs?.ageGroup) return gs.ageGroup;
  if (m.ageGroup) return m.ageGroup;
  const hay = `${m.competition || ''} ${m.home_team || ''} ${m.opponent || ''}`;
  const hit = hay.match(/\bU(1[2-8])\b/i);
  return hit ? `U${hit[1]}` : '';
}

async function renderDashboard() {
  const content = document.getElementById('content');
  
  const [matches, players, allEvents, rosters] = await Promise.all([
    txGetAll('matches'), txGetAll('players'), txGetAll('game_events'), txGetAll('match_rosters'),
  ]);

  const allCompleted = matches.filter(m => m.status === 'completed' || m.status === 'archived');
  const gsEntries = await Promise.all(allCompleted.map(m => getSetting(`gs_match_${m.id}`, null)));
  const gsByMatch = Object.fromEntries(allCompleted.map((m, i) => [m.id, gsEntries[i]]));
  const genderByMatch = Object.fromEntries(allCompleted.map((m, i) => [m.id, gsEntries[i]?.gender || '']));
  const levelByMatch = Object.fromEntries(allCompleted.map((m, i) => [m.id, gsEntries[i]?.level || m.level || '']));
  const ageGroupByMatch = Object.fromEntries(allCompleted.map((m, i) => [m.id, _inferMatchAgeGroup(m, gsEntries[i])]));
  const yearByMatch = Object.fromEntries(allCompleted.map((m, i) => [m.id, gsEntries[i]?.year ? String(gsEntries[i].year) : (m.date && /^\d{4}/.test(m.date) ? m.date.slice(0, 4) : '')]));

  // Unique competitions & years from completed matches
  const compSet = new Set();
  const yearSet = new Set();
  for (const m of allCompleted) {
    if (m.competition) compSet.add(m.competition);
    if (yearByMatch[m.id]) yearSet.add(yearByMatch[m.id]);
  }
  const allCompetitions = [...compSet].sort((a, b) => a.localeCompare(b));
  const allYears = [...yearSet].sort((a, b) => b.localeCompare(a));
  if (state.dashCompetition && !compSet.has(state.dashCompetition)) {
    state.dashCompetition = '';
  }
  if (state.dashYear && !yearSet.has(state.dashYear)) {
    state.dashYear = '';
  }

  // Scope matches by Competition, Level, Club Age Group, Year, and Gender before picking Team
  let scoped = allCompleted;
  if (state.dashCompetition) {
    scoped = scoped.filter(m => m.competition === state.dashCompetition);
  }
  if (state.dashLevel) {
    scoped = scoped.filter(m => levelByMatch[m.id] === state.dashLevel);
  }
  if (state.dashLevel === 'Club' && state.dashAgeGroup) {
    scoped = scoped.filter(m => ageGroupByMatch[m.id] === state.dashAgeGroup);
  }
  if (state.dashYear) {
    scoped = scoped.filter(m => yearByMatch[m.id] === state.dashYear);
  }
  if (state.dashGender) {
    scoped = scoped.filter(m => genderByMatch[m.id] === state.dashGender);
  }

  // Unique teams from scoped matches
  const teamSet = new Set();
  for (const m of scoped) {
    if (m.home_team) teamSet.add(m.home_team);
    if (m.opponent)  teamSet.add(m.opponent);
  }
  const availableTeams = [...teamSet].sort((a, b) => a.localeCompare(b));
  const defaultTeamName = await getSetting('team_name', 'My Team');

  // Do not auto-select a team on initial load; only clear if current selection is no longer in scoped teams
  if (state.dashTeam && !teamSet.has(state.dashTeam)) {
    state.dashTeam = '';
  }
  const selectedTeam = state.dashTeam;

  const filtered = selectedTeam
    ? scoped.filter(m => m.home_team === selectedTeam || m.opponent === selectedTeam)
    : [];

  // Helper to read score & side from selected team's perspective
  const matchView = m => {
    const isAwayTarget = Boolean(selectedTeam && m.opponent === selectedTeam && m.home_team !== selectedTeam);
    return {
      myScore:  isAwayTarget ? m.away_score : m.home_score,
      oppScore: isAwayTarget ? m.home_score : m.away_score,
      oppLabel: isAwayTarget ? (m.home_team || 'Home') : m.opponent,
      mySide:   isAwayTarget ? 'away' : 'home',
      oppSide:  isAwayTarget ? 'home' : 'away',
    };
  };

  const views = filtered.map(m => ({ m, ...matchView(m) }));
  const wins   = views.filter(v => (v.myScore || 0) > (v.oppScore || 0));
  const losses = views.filter(v => (v.myScore || 0) <= (v.oppScore || 0) && v.myScore !== null && v.oppScore !== null);
  const avgPts = views.length ? (views.reduce((a,v)=>a+(v.myScore||0),0)/views.length).toFixed(1) : 'N/A';
  const avgOpp = views.length ? (views.reduce((a,v)=>a+(v.oppScore||0),0)/views.length).toFixed(1) : 'N/A';
  const avgDiff = (avgPts !== 'N/A' && avgOpp !== 'N/A') ? (parseFloat(avgPts)-parseFloat(avgOpp)).toFixed(1) : 'N/A';
  const winRate = views.length ? (wins.length/views.length*100).toFixed(0)+'%' : 'N/A';
  
  // Last 5 matches from filtered results
  const sortedFiltered = [...views].sort((a,b) => new Date(a.m.date||0) - new Date(b.m.date||0));
  const last5 = sortedFiltered.slice(-5).reverse();
  
  // Advanced rating stats computed for filtered matches
  let offRtg='N/A', defRtg='N/A', netRtg='N/A';
  if (views.length > 0) {
    const sideByMatch = Object.fromEntries(views.map(v => [v.m.id, v]));
    const relevantEvents = allEvents.filter(e => sideByMatch[e.match_id] && !e.voided);
    if (relevantEvents.length > 0) {
      const teamEvents = relevantEvents.filter(e => e.team === sideByMatch[e.match_id].mySide);
      const oppEvents  = relevantEvents.filter(e => e.team === sideByMatch[e.match_id].oppSide);
      const ts = calcTeamBoxScore(teamEvents.map(e => ({ ...e, team: 'home' })), 'home');
      const os = calcTeamBoxScore(oppEvents.map(e => ({ ...e, team: 'away' })), 'away');
      const adv = calcAdvanced(ts, os);
      offRtg = adv.offRtg; defRtg = adv.defRtg; netRtg = adv.netRtg;
    }
  }

  // Count active players belonging to the selected team (from its filtered matches)
  const activePlayers = players.filter(p => p.status === 'active');
  const activeById = new Map(activePlayers.map(p => [p.id, p]));
  const activeByName = new Map();
  for (const p of activePlayers) {
    const k = String(p.name || '').trim().toLowerCase();
    if (k && !activeByName.has(k)) activeByName.set(k, p.id);
  }
  const teamPlayerIds = new Set();
  for (const v of views) {
    const m = v.m;
    const gs = gsByMatch[m.id];
    if (gs && (gs.homeBox?.length || gs.awayBox?.length)) {
      const box = v.mySide === 'away' ? gs.awayBox : gs.homeBox;
      for (const row of (box || [])) {
        const pid = activeByName.get(String(row.name || '').trim().toLowerCase());
        if (pid) teamPlayerIds.add(pid);
      }
    } else {
      for (const e of allEvents) {
        if (e.match_id === m.id && !e.voided && e.player_id && e.team === v.mySide && activeById.has(e.player_id)) {
          teamPlayerIds.add(e.player_id);
        }
      }
      for (const r of rosters) {
        if (r.match_id === m.id && r.player_id && activeById.has(r.player_id)) {
          teamPlayerIds.add(r.player_id);
        }
      }
    }
  }
  const teamActivePlayersCount = teamPlayerIds.size;

  const lastBackup = await getSetting('last_backup');
  const displayTitle = selectedTeam || defaultTeamName;
  const hasSecondaryFilters = Boolean(state.dashCompetition || state.dashLevel || state.dashAgeGroup || state.dashYear || state.dashTeam || state.dashGender);

  content.innerHTML = `
  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:20px;flex-wrap:wrap;gap:12px">
    <div>
      <div style="font-size:24px;font-weight:800;color:var(--text-primary)">${displayTitle}</div>
      <div style="color:var(--text-muted);font-size:13px">
        ${selectedTeam
          ? `${filtered.length} matches recorded · ${teamActivePlayersCount} active players`
          : 'Select a team above to view statistics'}
      </div>
    </div>
    
    <!-- Filter Bar: Competition, Level, Club Age Group, Team, Gender -->
    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
      <div style="display:flex;align-items:center;gap:6px">
        <label for="dash-comp-filter" style="font-size:12px;font-weight:600;color:var(--text-muted)">Competition:</label>
        <select class="form-select" id="dash-comp-filter" onchange="changeDashboardFilter('competition', this.value)" style="width:auto;min-width:150px;padding:6px 12px;font-size:13px">
          <option value="">All Competitions</option>
          ${allCompetitions.map(c => `<option value="${encodeURIComponent(c)}" ${state.dashCompetition === c ? 'selected' : ''}>${c}</option>`).join('')}
        </select>
      </div>

      <div style="display:flex;align-items:center;gap:6px">
        <label for="dash-level-filter" style="font-size:12px;font-weight:600;color:var(--text-muted)">Level:</label>
        <select class="form-select" id="dash-level-filter" onchange="changeDashboardFilter('level', this.value)" style="width:auto;min-width:155px;padding:6px 12px;font-size:13px">
          <option value="">All Levels</option>
          ${BSM_LEVELS.map(lv => `<option value="${lv}" ${state.dashLevel === lv ? 'selected' : ''}>${lv}</option>`).join('')}
        </select>
      </div>

      ${state.dashLevel === 'Club' ? `
        <div style="display:flex;align-items:center;gap:6px">
          <label for="dash-age-filter" style="font-size:12px;font-weight:600;color:var(--text-muted)">Age:</label>
          <select class="form-select" id="dash-age-filter" onchange="changeDashboardFilter('ageGroup', this.value)" style="width:auto;min-width:110px;padding:6px 12px;font-size:13px">
            <option value="">All U12–U18</option>
            ${BSM_CLUB_AGES.map(age => `<option value="${age}" ${state.dashAgeGroup === age ? 'selected' : ''}>${age}</option>`).join('')}
          </select>
        </div>
      ` : ''}

      <div style="display:flex;align-items:center;gap:6px">
        <label for="dash-year-filter" style="font-size:12px;font-weight:600;color:var(--text-muted)">Year:</label>
        <select class="form-select" id="dash-year-filter" onchange="changeDashboardFilter('year', this.value)" style="width:auto;min-width:95px;padding:6px 12px;font-size:13px">
          <option value="">All Years</option>
          ${allYears.map(y => `<option value="${y}" ${state.dashYear === y ? 'selected' : ''}>${y}</option>`).join('')}
        </select>
      </div>

      <div style="display:flex;align-items:center;gap:6px">
        <label for="dash-team-filter" style="font-size:12px;font-weight:600;color:var(--text-muted)">Team:</label>
        <select class="form-select" id="dash-team-filter" onchange="changeDashboardFilter('team', this.value)" style="width:auto;min-width:150px;padding:6px 12px;font-size:13px">
          <option value="" ${!selectedTeam ? 'selected' : ''}>— Select Team —</option>
          ${availableTeams.map(tm => `<option value="${tm.replace(/"/g, '&quot;')}" ${selectedTeam === tm ? 'selected' : ''}>${tm}</option>`).join('')}
        </select>
      </div>

      <select class="form-select" id="dash-gender-filter" onchange="changeDashboardFilter('gender', this.value)" style="width:auto;min-width:120px;padding:6px 12px;font-size:13px">
        <option value="">All Genders</option>
        <option value="Putra" ${state.dashGender === 'Putra' ? 'selected' : ''}>Men</option>
        <option value="Putri" ${state.dashGender === 'Putri' ? 'selected' : ''}>Women</option>
      </select>

      ${hasSecondaryFilters ? `
        <button class="btn btn-secondary btn-sm" onclick="clearDashboardFilters()" style="padding:6px 10px;font-size:12px" title="Reset filter">✕ Reset</button>
      ` : ''}
    </div>
  </div>
  
  ${!selectedTeam ? `
  <div class="card" style="margin-bottom:16px;text-align:center;padding:32px 20px">
    <div style="font-size:28px;margin-bottom:8px">🏀</div>
    <div style="font-size:15px;font-weight:700;color:var(--text-primary);margin-bottom:4px">Select a Team First</div>
    <div style="font-size:13px;color:var(--text-muted)">Select a team (or filter by competition then select a team) above to display statistics.</div>
  </div>
  <div style="margin-bottom:16px">
    <div class="card">
      <div class="card-header"><span class="card-title">Quick Actions</span></div>
      <div style="display:flex;flex-direction:column;gap:8px">
        <button class="btn btn-primary btn-lg" onclick="navigate('live')" style="width:100%;justify-content:center">🔴 Start Live Game</button>
        <button class="btn btn-secondary" onclick="showNewMatchModal()" style="width:100%;justify-content:center">➕ Schedule Match</button>
        <button class="btn btn-secondary" onclick="navigate('matches')" style="width:100%;justify-content:center">📝 Input Stats Manual</button>
        <button class="btn btn-secondary" onclick="navigate('players')" style="width:100%;justify-content:center">👤 Manage Players</button>
        <button class="btn btn-secondary" onclick="navigate('reports')" style="width:100%;justify-content:center">📤 Export Data</button>
      </div>
    </div>
  </div>
  ` : `
  <div class="grid-4" style="margin-bottom:16px">
    <div class="stat-tile stat-tile-accent">
      <div class="stat-tile-label">Record</div>
      <div class="stat-tile-value">${wins.length}–${losses.length}</div>
      <div class="stat-tile-sub">Win Rate: ${winRate}</div>
    </div>
    <div class="stat-tile stat-tile-success">
      <div class="stat-tile-label">Avg Points</div>
      <div class="stat-tile-value">${avgPts}</div>
      <div class="stat-tile-sub">Opp: ${avgOpp} · Diff: ${avgDiff}</div>
    </div>
    <div class="stat-tile" style="border-left:3px solid #8b5cf6">
      <div class="stat-tile-label">Off Rating</div>
      <div class="stat-tile-value" style="color:#a78bfa">${offRtg}</div>
      <div class="stat-tile-sub">Points per 100 possessions</div>
    </div>
    <div class="stat-tile" style="border-left:3px solid #ec4899">
      <div class="stat-tile-label">Net Rating</div>
      <div class="stat-tile-value" style="color:${netRtg!=='N/A' && parseFloat(netRtg)>=0 ? '#34d399':'#f87171'}">${netRtg}</div>
      <div class="stat-tile-sub">Off ${offRtg} · Def ${defRtg}</div>
    </div>
  </div>
  
  <div class="grid-2" style="margin-bottom:16px">
    <div class="card">
      <div class="card-header"><span class="card-title">Last 5 Matches</span></div>
      ${last5.length === 0 ? '<div class="text-muted" style="font-size:13px;text-align:center;padding:20px">No matches found for the selected filter</div>' :
        `<div>${last5.map(v=>{
          const m = v.m;
          const win = (v.myScore || 0) > (v.oppScore || 0);
          return `<div style="display:flex;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--border-subtle);cursor:pointer" onclick="openBoxScore('${m.id}')">
            <div>
              <div style="font-size:13px;font-weight:600">vs ${v.oppLabel}</div>
              <div style="font-size:11px;color:var(--text-muted)">${m.date ? m.date.split('T')[0] : ''} · ${m.competition||'—'}</div>
            </div>
            <div style="display:flex;align-items:center;gap:10px">
              <div style="font-size:15px;font-weight:700;font-variant-numeric:tabular-nums">${v.myScore??'—'}–${v.oppScore??'—'}</div>
              <span class="badge ${win?'badge-green':'badge-red'}">${win?'W':'L'}</span>
            </div>
          </div>`;
        }).join('')}</div>`
      }
    </div>
    <div class="card">
      <div class="card-header"><span class="card-title">Quick Actions</span></div>
      <div style="display:flex;flex-direction:column;gap:8px">
        <button class="btn btn-primary btn-lg" onclick="navigate('live')" style="width:100%;justify-content:center">🔴 Start Live Game</button>
        <button class="btn btn-secondary" onclick="showNewMatchModal()" style="width:100%;justify-content:center">➕ Schedule Match</button>
        <button class="btn btn-secondary" onclick="navigate('matches')" style="width:100%;justify-content:center">📝 Input Stats Manual</button>
        <button class="btn btn-secondary" onclick="navigate('players')" style="width:100%;justify-content:center">👤 Manage Players</button>
        <button class="btn btn-secondary" onclick="navigate('reports')" style="width:100%;justify-content:center">📤 Export Data</button>
      </div>
    </div>
  </div>
  `}
  
  <div class="card">
    <div class="card-header">
      <span class="card-title">System Status</span>
      <span class="badge badge-green">Operational</span>
    </div>
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;font-size:12px">
      <div><div class="text-muted">Database</div><div style="font-weight:600">IndexedDB (Persistent)</div></div>
      <div><div class="text-muted">Last Backup</div><div style="font-weight:600">${lastBackup ? new Date(lastBackup).toLocaleDateString() : 'Never'}</div></div>
      <div><div class="text-muted">Total Players</div><div style="font-weight:600">${players.length} (${activePlayers.length} active)</div></div>
    </div>
  </div>`;
}


Object.assign(window, {
  changeDashboardFilter,
  clearDashboardFilters,
  _inferMatchAgeGroup,
  renderDashboard,
});
export { renderDashboard };
