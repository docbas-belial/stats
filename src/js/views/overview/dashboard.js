// ============================================================
// DASHBOARD
// ============================================================

async function changeDashboardFilter(type, value) {
  if (type === 'competition') state.dashCompetition = decodeURIComponent(value);
  if (type === 'level') {
    state.dashLevel = value;
    if (value !== 'Club') state.dashAgeGroup = '';
    state.dashGender = normalizeGenderForLevel(value, state.dashGender);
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
  const hit = hay.match(/\bU(8|9|1[0-8])\b/i);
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

  const quickActionButtons = `
    <button type="button" class="btn btn-primary btn-lg" onclick="navigate('live')" style="width:100%">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3" fill="currentColor"/><path d="M16.24 7.76a6 6 0 010 8.49m-8.48-.01a6 6 0 010-8.49"/></svg>
      Start Live Game
    </button>
    <button type="button" class="btn btn-secondary" onclick="showNewMatchModal()" style="width:100%">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
      Schedule Match
    </button>
    <button type="button" class="btn btn-secondary" onclick="navigate('matches')" style="width:100%">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
      Input Stats Manual
    </button>
    <button type="button" class="btn btn-secondary" onclick="navigate('players')" style="width:100%">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>
      Manage Players
    </button>
    <button type="button" class="btn btn-secondary" onclick="navigate('reports')" style="width:100%">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>
      Export Data
    </button>`;

  content.innerHTML = `
  <div class="section-header" style="margin-bottom:14px">
    <div>
      <div style="font-size:24px;font-weight:800;color:var(--text-primary);letter-spacing:-0.01em">${escapeHtml(displayTitle)}</div>
      <div style="color:var(--text-muted);font-size:13px;margin-top:2px">
        ${selectedTeam
          ? `${filtered.length} matches recorded · ${teamActivePlayersCount} active players`
          : 'Select a team in the filter bar below to view statistics'}
      </div>
    </div>
    ${hasSecondaryFilters ? `
      <button type="button" class="btn btn-secondary btn-sm" onclick="clearDashboardFilters()" title="Reset all filters">Reset Filters</button>
    ` : ''}
  </div>

  <!-- Filter Bar -->
  <div class="filter-bar">
    <select class="form-select" id="dash-year-filter" onchange="changeDashboardFilter('year', this.value)" style="width:auto;min-width:105px">
      <option value="">All Years</option>
      ${allYears.map(y => `<option value="${y}" ${state.dashYear === y ? 'selected' : ''}>${y}</option>`).join('')}
    </select>

    <select class="form-select" id="dash-comp-filter" onchange="changeDashboardFilter('competition', this.value)" style="width:auto;min-width:155px">
      <option value="">All Competitions</option>
      ${allCompetitions.map(c => `<option value="${encodeURIComponent(c)}" ${state.dashCompetition === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
    </select>

    <select class="form-select" id="dash-level-filter" onchange="changeDashboardFilter('level', this.value)" style="width:auto;min-width:150px">
      <option value="">All Levels</option>
      ${BSM_LEVELS.map(lv => `<option value="${lv}" ${state.dashLevel === lv ? 'selected' : ''}>${lv}</option>`).join('')}
    </select>

    ${state.dashLevel === 'Club' ? `
      <select class="form-select" id="dash-age-filter" onchange="changeDashboardFilter('ageGroup', this.value)" style="width:auto;min-width:115px">
        <option value="">All U8–U18</option>
        ${BSM_CLUB_AGES.map(age => `<option value="${age}" ${state.dashAgeGroup === age ? 'selected' : ''}>${age}</option>`).join('')}
      </select>
    ` : ''}

    <select class="form-select" id="dash-gender-filter" onchange="changeDashboardFilter('gender', this.value)" style="width:auto;min-width:120px">
      <option value="">All Genders</option>
      <option value="Putra" ${state.dashGender === 'Putra' ? 'selected' : ''}>Men</option>
      <option value="Putri" ${state.dashGender === 'Putri' ? 'selected' : ''}>Women</option>
      ${isMixGenderAllowed(state.dashLevel) ? `<option value="MIX" ${state.dashGender === 'MIX' ? 'selected' : ''}>MIX</option>` : ''}
    </select>

    <select class="form-select" id="dash-team-filter" onchange="changeDashboardFilter('team', this.value)" style="width:auto;min-width:165px">
      <option value="" ${!selectedTeam ? 'selected' : ''}>Select Team…</option>
      ${availableTeams.map(tm => `<option value="${tm.replace(/"/g, '&quot;')}" ${selectedTeam === tm ? 'selected' : ''}>${escapeHtml(tm)}</option>`).join('')}
    </select>
  </div>
  
  ${!selectedTeam ? `
  <div class="card empty-state" style="margin-bottom:16px">
    <div class="empty-state-icon">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 000 18M12 3a14 14 0 010 18"/></svg>
    </div>
    <div class="empty-state-title">Select a Team First</div>
    <div style="font-size:13px;color:var(--text-muted);max-width:420px;margin:0 auto">Choose a team from the filter bar above to view its win-loss record, scoring averages, ratings, and recent matches.</div>
  </div>
  <div class="card" style="margin-bottom:16px">
    <div class="card-header"><span class="card-title">Quick Actions</span></div>
    <div class="quick-actions-grid">
      ${quickActionButtons}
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
    <div class="stat-tile">
      <div class="stat-tile-label">Off Rating</div>
      <div class="stat-tile-value">${offRtg}</div>
      <div class="stat-tile-sub">Points per 100 possessions</div>
    </div>
    <div class="stat-tile">
      <div class="stat-tile-label">Net Rating</div>
      <div class="stat-tile-value" style="color:${netRtg!=='N/A' && parseFloat(netRtg)>=0 ? 'var(--accent-success-text)':'var(--accent-danger-text)'}">${netRtg}</div>
      <div class="stat-tile-sub">Off ${offRtg} · Def ${defRtg}</div>
    </div>
  </div>

  ${sortedFiltered.length ? (() => {
    const maxAbsMargin = Math.max(10, ...sortedFiltered.map(v => Math.abs((v.myScore || 0) - (v.oppScore || 0))));
    const streakLabel = losses.length === 0 && wins.length > 0 ? 'UNDEFEATED' : `WIN RATE ${winRate}`;
    return `
    <div class="card" style="margin-bottom:16px">
      <div class="card-header" style="flex-wrap:wrap;gap:10px">
        <div>
          <span class="card-title">Tournament Recap</span>
          <div style="font-size:12px;color:var(--text-muted);margin-top:2px">${escapeHtml(selectedTeam)}${state.dashCompetition ? ` · ${escapeHtml(state.dashCompetition)}` : ''} · ${sortedFiltered.length} ${sortedFiltered.length === 1 ? 'Match' : 'Matches'}</div>
        </div>
        <div style="display:flex;align-items:center;gap:12px">
          <div style="text-align:right">
            <div style="font-size:10px;font-weight:700;color:var(--text-muted);letter-spacing:.05em">${streakLabel}</div>
            <div style="font-size:22px;font-weight:900;color:var(--accent-primary-text);line-height:1.1">${wins.length}–${losses.length}</div>
          </div>
        </div>
      </div>
      <div style="display:flex;flex-direction:column;gap:8px">
        ${sortedFiltered.map((v, idx) => {
          const m = v.m;
          const diff = (v.myScore || 0) - (v.oppScore || 0);
          const win = diff > 0;
          const barPct = Math.max(4, Math.min(100, (Math.abs(diff) / maxAbsMargin) * 100));
          const gameTag = m.round_label || `G${idx + 1}`;
          return `
          <button type="button" onclick="openBoxScore('${m.id}')" style="display:grid;grid-template-columns:46px minmax(110px,1.3fr) 68px minmax(70px,1fr) 62px;align-items:center;gap:10px;width:100%;text-align:left;padding:9px 12px;background:var(--bg-elevated);border:1px solid var(--border);border-radius:8px;cursor:pointer;color:inherit">
            <span style="font-size:11px;font-weight:800;color:var(--accent-primary-text);background:rgba(59,130,246,0.12);padding:3px 6px;border-radius:5px;text-align:center;white-space:nowrap">${escapeHtml(gameTag)}</span>
            <div style="min-width:0">
              <div style="font-size:13px;font-weight:700;color:var(--text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(v.oppLabel)}</div>
              <div style="font-size:11px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${m.date ? m.date.split('T')[0] : ''}${m.competition ? ` · ${escapeHtml(m.competition)}` : ''}</div>
            </div>
            <div style="font-size:14px;font-weight:800;font-variant-numeric:tabular-nums;text-align:center;white-space:nowrap">${v.myScore ?? '—'}–${v.oppScore ?? '—'}</div>
            <div style="height:8px;background:rgba(255,255,255,0.06);border-radius:4px;overflow:hidden">
              <div style="width:${barPct.toFixed(1)}%;height:100%;background:${win ? 'var(--accent-success)' : 'var(--accent-danger)'};border-radius:4px"></div>
            </div>
            <span style="font-size:12px;font-weight:800;text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;color:${win ? 'var(--accent-success-text)' : 'var(--accent-danger-text)'}">${win ? 'W' : 'L'} ${diff > 0 ? `+${diff}` : diff}</span>
          </button>`;
        }).join('')}
      </div>
    </div>`;
  })() : ''}
  
  <div class="grid-2" style="margin-bottom:16px">
    <div class="card">
      <div class="card-header"><span class="card-title">Last 5 Matches</span></div>
      ${last5.length === 0 ? '<div class="text-muted" style="font-size:13px;text-align:center;padding:24px">No matches found for the selected filter</div>' :
        `<div class="match-list">${last5.map(v=>{
          const m = v.m;
          const win = (v.myScore || 0) > (v.oppScore || 0);
          return `<button type="button" class="match-list-row" onclick="openBoxScore('${m.id}')">
            <div>
              <div style="font-size:13px;font-weight:600">vs ${escapeHtml(v.oppLabel)}</div>
              <div style="font-size:12px;color:var(--text-muted)">${m.date ? m.date.split('T')[0] : ''} · ${escapeHtml(m.competition||'—')}</div>
            </div>
            <div style="display:flex;align-items:center;gap:10px;flex-shrink:0">
              <div style="font-size:15px;font-weight:700;font-variant-numeric:tabular-nums">${v.myScore??'—'}–${v.oppScore??'—'}</div>
              <span class="badge ${win?'badge-green':'badge-red'}">${win?'W':'L'}</span>
            </div>
          </button>`;
        }).join('')}</div>`
      }
    </div>
    <div class="card">
      <div class="card-header"><span class="card-title">Quick Actions</span></div>
      <div class="quick-actions-list">
        ${quickActionButtons}
      </div>
    </div>
  </div>
  `}
  
  <div class="card">
    <div class="card-header">
      <span class="card-title">System Status</span>
      <span class="badge badge-green">Operational</span>
    </div>
    <div class="grid-3" style="font-size:13px">
      <div><div class="text-muted" style="font-size:12px">Database</div><div style="font-weight:600;margin-top:2px">IndexedDB (Persistent)</div></div>
      <div><div class="text-muted" style="font-size:12px">Last Backup</div><div style="font-weight:600;margin-top:2px">${lastBackup ? new Date(lastBackup).toLocaleDateString() : 'Never'}</div></div>
      <div><div class="text-muted" style="font-size:12px">Total Players</div><div style="font-weight:600;margin-top:2px">${players.length} (${activePlayers.length} active)</div></div>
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
