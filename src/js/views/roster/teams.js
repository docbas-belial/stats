// ============================================================
// TEAMS (Team Profile, Competitions, Four Factors, Top 5)
// ============================================================
async function changeTeamsFilter(type, value) {
  if (type === 'team') state.teamsTeam = value;
  if (type === 'comp') state.teamsComp = decodeURIComponent(value);
  if (type === 'level') {
    state.teamsLevel = value;
    if (value !== 'Club') state.teamsAgeGroup = '';
  }
  if (type === 'ageGroup') state.teamsAgeGroup = value;
  if (type === 'year') state.teamsYear = value;
  if (type === 'gender') state.teamsGender = value;
  await renderTeams();
}

async function clearTeamsFilters() {
  state.teamsTeam = '';
  state.teamsComp = '';
  state.teamsLevel = '';
  state.teamsAgeGroup = '';
  state.teamsYear = '';
  state.teamsGender = '';
  await renderTeams();
}

async function renderTeams() {
  const content = document.getElementById('content');
  const [matches, players, allEvents, rosters] = await Promise.all([
    txGetAll('matches'),
    txGetAll('players'),
    txGetAll('game_events'),
    txGetAll('match_rosters'),
  ]);

  const completed = matches.filter(m => m.status === 'completed' || m.status === 'archived');
  const gsEntries = await Promise.all(completed.map(m => getSetting(`gs_match_${m.id}`, null)));
  const gsByMatch = Object.fromEntries(completed.map((m, i) => [m.id, gsEntries[i]]));

  const yearByMatch = {};
  const levelByMatch = {};
  const ageByMatch = {};
  const compSet = new Set();
  const yearSet = new Set();
  const teamSet = new Set();

  for (const m of completed) {
    const gs = gsByMatch[m.id];
    const yr = gs?.year ? String(gs.year) : (m.date && /^\d{4}/.test(m.date) ? m.date.slice(0, 4) : '');
    const lv = gs?.level || m.level || '';
    const ag = gs?.ageGroup || m.ageGroup || '';
    yearByMatch[m.id] = yr;
    levelByMatch[m.id] = lv;
    ageByMatch[m.id] = ag;
    if (m.competition) compSet.add(m.competition);
    if (yr) yearSet.add(yr);

    if (state.teamsGender && (gs?.gender || '') !== state.teamsGender) continue;
    if (state.teamsLevel && lv !== state.teamsLevel) continue;
    if (state.teamsLevel === 'Club' && state.teamsAgeGroup && ag !== state.teamsAgeGroup) continue;
    if (state.teamsYear && yr !== state.teamsYear) continue;
    if (state.teamsComp && m.competition !== state.teamsComp) continue;
    if (m.home_team) teamSet.add(m.home_team);
    if (m.opponent)  teamSet.add(m.opponent);
  }
  const allComps = [...compSet].sort((a, b) => a.localeCompare(b));
  const allYears = [...yearSet].sort((a, b) => b.localeCompare(a));
  const allTeams = [...teamSet].sort((a, b) => a.localeCompare(b));

  if (state.teamsComp && !compSet.has(state.teamsComp)) state.teamsComp = '';
  if (state.teamsYear && !yearSet.has(state.teamsYear)) state.teamsYear = '';
  if (state.teamsTeam && !teamSet.has(state.teamsTeam)) state.teamsTeam = '';
  const selectedTeam = state.teamsTeam;

  const esc = s => String(s || '').replace(/"/g, '&quot;');
  const hasFilters = Boolean(selectedTeam || state.teamsComp || state.teamsLevel || state.teamsAgeGroup || state.teamsYear || state.teamsGender);

  const filterBar = `
  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:20px;flex-wrap:wrap;gap:12px">
    <div>
      <div style="font-size:24px;font-weight:800;color:var(--text-primary)">${selectedTeam || 'Team Profile'}</div>
      <div style="color:var(--text-muted);font-size:13px">
        ${selectedTeam ? 'Competitions, roster, Four Factors (Dean Oliver), and Top 5 Performers' : 'Select a team above to view full team profile'}
      </div>
    </div>
    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
      <select class="form-select" id="teams-year-filter" onchange="changeTeamsFilter('year', this.value)" style="width:auto;min-width:95px;padding:6px 12px;font-size:13px">
        <option value="">All Years</option>
        ${allYears.map(y => `<option value="${y}" ${state.teamsYear === y ? 'selected' : ''}>${y}</option>`).join('')}
      </select>
      <select class="form-select" id="teams-comp-filter" onchange="changeTeamsFilter('comp', this.value)" style="width:auto;min-width:155px;padding:6px 12px;font-size:13px">
        <option value="">All Competitions</option>
        ${allComps.map(c => `<option value="${encodeURIComponent(c)}" ${state.teamsComp === c ? 'selected' : ''}>${c}</option>`).join('')}
      </select>
      <select class="form-select" id="teams-level-filter" onchange="changeTeamsFilter('level', this.value)" style="width:auto;min-width:150px;padding:6px 12px;font-size:13px">
        <option value="">All Levels</option>
        ${BSM_LEVELS.map(lv => `<option value="${lv}" ${state.teamsLevel === lv ? 'selected' : ''}>${lv}</option>`).join('')}
      </select>
      ${state.teamsLevel === 'Club' ? `
        <select class="form-select" id="teams-age-filter" onchange="changeTeamsFilter('ageGroup', this.value)" style="width:auto;min-width:105px;padding:6px 12px;font-size:13px">
          <option value="">U12–U18</option>
          ${BSM_CLUB_AGES.map(a => `<option value="${a}" ${state.teamsAgeGroup === a ? 'selected' : ''}>${a}</option>`).join('')}
        </select>
      ` : ''}
      <select class="form-select" id="teams-gender-filter" onchange="changeTeamsFilter('gender', this.value)" style="width:auto;min-width:120px;padding:6px 12px;font-size:13px">
        <option value="">All Genders</option>
        <option value="Putra" ${state.teamsGender === 'Putra' ? 'selected' : ''}>Men</option>
        <option value="Putri" ${state.teamsGender === 'Putri' ? 'selected' : ''}>Women</option>
      </select>
      <div style="display:flex;align-items:center;gap:6px">
        <label for="teams-team-filter" style="font-size:12px;font-weight:600;color:var(--text-muted)">Team:</label>
        <select class="form-select" id="teams-team-filter" onchange="changeTeamsFilter('team', this.value)" style="width:auto;min-width:170px;padding:6px 12px;font-size:13px">
          <option value="" ${!selectedTeam ? 'selected' : ''}>— Select Team —</option>
          ${allTeams.map(tm => `<option value="${esc(tm)}" ${selectedTeam === tm ? 'selected' : ''}>${tm}</option>`).join('')}
        </select>
      </div>
      ${hasFilters ? `<button class="btn btn-secondary btn-sm" onclick="clearTeamsFilters()" style="padding:6px 10px;font-size:12px">✕ Reset</button>` : ''}
    </div>
  </div>`;

  if (!selectedTeam) {
    content.innerHTML = filterBar + `
    <div class="card" style="text-align:center;padding:40px 20px">
      <div style="font-size:32px;margin-bottom:8px">🛡️</div>
      <div style="font-size:16px;font-weight:700;color:var(--text-primary);margin-bottom:4px">Select a Team First</div>
      <div style="font-size:13px;color:var(--text-muted)">Select a team above to view competitions, total players, Dean Oliver's Four Factors, and Top 5 Performers.</div>
    </div>`;
    return;
  }

  // Filter matches for selectedTeam (+ optional comp, level, year, gender)
  let teamMatches = completed.filter(m => m.home_team === selectedTeam || m.opponent === selectedTeam);
  if (state.teamsGender) teamMatches = teamMatches.filter(m => (gsByMatch[m.id]?.gender || '') === state.teamsGender);
  if (state.teamsLevel)  teamMatches = teamMatches.filter(m => levelByMatch[m.id] === state.teamsLevel);
  if (state.teamsLevel === 'Club' && state.teamsAgeGroup) teamMatches = teamMatches.filter(m => ageByMatch[m.id] === state.teamsAgeGroup);
  if (state.teamsYear)   teamMatches = teamMatches.filter(m => yearByMatch[m.id] === state.teamsYear);
  if (state.teamsComp)   teamMatches = teamMatches.filter(m => m.competition === state.teamsComp);

  const views = teamMatches.map(m => {
    const isAway = m.opponent === selectedTeam && m.home_team !== selectedTeam;
    return {
      m,
      myScore: isAway ? m.away_score : m.home_score,
      oppScore: isAway ? m.home_score : m.away_score,
      mySide: isAway ? 'away' : 'home',
      oppSide: isAway ? 'home' : 'away',
    };
  });

  const wins = views.filter(v => (v.myScore || 0) > (v.oppScore || 0)).length;
  const losses = views.length - wins;
  const winRate = views.length ? Math.round(wins / views.length * 100) + '%' : 'N/A';
  const avgPts = views.length ? (views.reduce((a, v) => a + (v.myScore || 0), 0) / views.length).toFixed(1) : 'N/A';
  const avgOpp = views.length ? (views.reduce((a, v) => a + (v.oppScore || 0), 0) / views.length).toFixed(1) : 'N/A';

  // Competitions participated in
  const compStats = {};
  for (const v of views) {
    const m = v.m;
    const cName = m.competition || '(No Competition)';
    const gs = gsByMatch[m.id];
    if (!compStats[cName]) {
      compStats[cName] = {
        name: cName,
        level: gs?.level || m.level || '—',
        gender: gs?.gender || '—',
        gp: 0, w: 0, l: 0, pts: 0, oppPts: 0,
      };
    }
    const cs = compStats[cName];
    cs.gp++;
    if ((v.myScore || 0) > (v.oppScore || 0)) cs.w++; else cs.l++;
    cs.pts += v.myScore || 0;
    cs.oppPts += v.oppScore || 0;
  }
  const compList = Object.values(compStats).sort((a, b) => b.gp - a.gp || a.name.localeCompare(b.name));

  // Four Factors (Dean Oliver)
  const sideByMatch = Object.fromEntries(views.map(v => [v.m.id, v]));
  const relEvents = allEvents.filter(e => sideByMatch[e.match_id] && !e.voided);
  const teamEvents = relEvents.filter(e => e.team === sideByMatch[e.match_id].mySide).map(e => ({ ...e, team: 'home' }));
  const oppEvents  = relEvents.filter(e => e.team === sideByMatch[e.match_id].oppSide).map(e => ({ ...e, team: 'away' }));
  const ts = calcTeamBoxScore(teamEvents, 'home');
  const os = calcTeamBoxScore(oppEvents, 'away');
  const advTeam = calcAdvanced(ts, os, Math.max(1, views.length) * 40);
  const advOpp  = calcAdvanced(os, ts, Math.max(1, views.length) * 40);

  // Aggregate per-player stats strictly for this team's filtered matches
  const playerById = new Map(players.map(p => [p.id, p]));
  const playerByName = new Map();
  for (const p of players) {
    const k = String(p.name || '').trim().toLowerCase();
    if (k && !playerByName.has(k)) playerByName.set(k, p);
  }

  const pAgg = {};
  const ensureAgg = (key, name, id = null) => {
    if (!pAgg[key]) {
      pAgg[key] = { id, name, gp: 0, pts: 0, fgm: 0, fga: 0, ftm: 0, fta: 0, trb: 0, ast: 0, stl: 0, blk: 0, tov: 0 };
    }
    return pAgg[key];
  };

  for (const v of views) {
    const m = v.m;
    const gs = gsByMatch[m.id];
    if (gs && (gs.homeBox?.length || gs.awayBox?.length)) {
      const box = v.mySide === 'away' ? gs.awayBox : gs.homeBox;
      for (const row of (box || [])) {
        const rawName = String(row.name || '').trim();
        if (!rawName) continue;
        const pRec = playerByName.get(rawName.toLowerCase());
        const key = pRec ? pRec.id : `name:${rawName.toLowerCase()}`;
        const a = ensureAgg(key, pRec?.name || rawName, pRec?.id || null);
        const fgm = row.fgm != null ? row.fgm : ((row.pm2 || 0) + (row.pm3 || 0));
        const fga = row.fga != null ? row.fga : ((row.pa2 || 0) + (row.pa3 || 0));
        const trb = row.trb != null ? row.trb : ((row.orb || 0) + (row.drb || 0));
        a.gp++;
        a.pts += row.pts || 0;
        a.fgm += fgm; a.fga += fga;
        a.ftm += row.ftm || 0; a.fta += row.fta || 0;
        a.trb += trb;
        a.ast += row.ast || 0; a.stl += row.stl || 0; a.blk += row.blk || 0; a.tov += row.tov || 0;
      }
    } else {
      const mEvs = relEvents.filter(e => e.match_id === m.id && e.team === v.mySide && e.player_id);
      const pids = new Set(mEvs.map(e => e.player_id));
      for (const r of rosters) if (r.match_id === m.id && r.player_id) pids.add(r.player_id);
      for (const pid of pids) {
        const pRec = playerById.get(pid);
        const pEvs = mEvs.filter(e => e.player_id === pid);
        const s = calcBoxScore(pEvs, pid);
        const a = ensureAgg(pid, pRec?.name || 'Unknown', pid);
        a.gp++;
        a.pts += s.pts; a.fgm += s.fgm; a.fga += s.fga;
        a.ftm += s.ftm; a.fta += s.fta; a.trb += s.trb;
        a.ast += s.ast; a.stl += s.stl; a.blk += s.blk; a.tov += s.tov;
      }
    }
  }

  const teamPlayersList = Object.values(pAgg).map(a => {
    const effTotal = a.pts + a.trb + a.ast + a.stl + a.blk - a.tov - (a.fga - a.fgm) - (a.fta - a.ftm);
    return {
      ...a,
      ppg: a.gp > 0 ? a.pts / a.gp : 0,
      rpg: a.gp > 0 ? a.trb / a.gp : 0,
      effAvg: a.gp > 0 ? effTotal / a.gp : 0,
      fgPctVal: a.fga > 0 ? (a.fgm / a.fga * 100) : 0,
    };
  });

  const topPts = [...teamPlayersList].sort((a, b) => b.ppg - a.ppg).slice(0, 5);
  const topEff = [...teamPlayersList].sort((a, b) => b.effAvg - a.effAvg).slice(0, 5);
  const topFg  = teamPlayersList.filter(a => a.fga >= 10).sort((a, b) => b.fgPctVal - a.fgPctVal).slice(0, 5);
  const topReb = [...teamPlayersList].sort((a, b) => b.rpg - a.rpg).slice(0, 5);

  const renderTopCard = (title, list, valFn, subFn, emptyMsg = 'No data yet') => `
  <div class="card">
    <div class="card-header"><span class="card-title">${title}</span></div>
    ${list.length === 0 ? `<div class="text-muted" style="font-size:12px;padding:12px 0;text-align:center">${emptyMsg}</div>` : `
      <div>${list.map((p, idx) => `
        <div style="display:flex;align-items:center;justify-content:space-between;padding:7px 0;border-bottom:1px solid var(--border-subtle);${p.id ? 'cursor:pointer' : ''}"
          ${p.id ? `onclick="showPlayerStats('${p.id}')"` : ''}>
          <div style="display:flex;align-items:center;gap:8px;min-width:0">
            <span style="width:18px;font-size:11px;font-weight:700;color:var(--text-muted)">#${idx + 1}</span>
            <div style="min-width:0">
              <div style="font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${p.name}</div>
              <div style="font-size:11px;color:var(--text-muted)">${subFn(p)}</div>
            </div>
          </div>
          <div style="font-size:15px;font-weight:700;font-variant-numeric:tabular-nums;color:var(--accent-primary);flex-shrink:0">${valFn(p)}</div>
        </div>
      `).join('')}</div>
    `}
  </div>`;

  content.innerHTML = filterBar + `
  <div class="grid-4" style="margin-bottom:16px">
    <div class="stat-tile stat-tile-accent">
      <div class="stat-tile-label">Total Players</div>
      <div class="stat-tile-value">${teamPlayersList.length}</div>
      <div class="stat-tile-sub">Players on team</div>
    </div>
    <div class="stat-tile" style="border-left:3px solid #8b5cf6">
      <div class="stat-tile-label">Competitions</div>
      <div class="stat-tile-value" style="color:#a78bfa">${compList.length}</div>
      <div class="stat-tile-sub">${views.length} total matches</div>
    </div>
    <div class="stat-tile stat-tile-success">
      <div class="stat-tile-label">Record</div>
      <div class="stat-tile-value">${wins}–${losses}</div>
      <div class="stat-tile-sub">Win Rate: ${winRate}</div>
    </div>
    <div class="stat-tile" style="border-left:3px solid #f59e0b">
      <div class="stat-tile-label">Avg Points</div>
      <div class="stat-tile-value">${avgPts}</div>
      <div class="stat-tile-sub">Opp: ${avgOpp} PPG</div>
    </div>
  </div>

  <div class="grid-2" style="margin-bottom:16px">
    <div class="card">
      <div class="card-header"><span class="card-title">Competitions</span></div>
      ${compList.length === 0 ? '<div class="text-muted" style="font-size:13px;text-align:center;padding:16px">No competitions yet</div>' : `
        <div class="tbl-wrap"><table>
          <thead><tr><th>Competition</th><th>Level</th><th style="text-align:right">GP</th><th style="text-align:right">W–L</th><th style="text-align:right">PPG</th></tr></thead>
          <tbody>${compList.map(c => `
            <tr>
              <td style="font-weight:600">${c.name}</td>
              <td class="td-muted" style="font-size:12px">${c.level}${c.gender !== '—' ? ' · ' + c.gender : ''}</td>
              <td class="td-num">${c.gp}</td>
              <td class="td-num">${c.w}–${c.l}</td>
              <td class="td-num">${(c.pts / c.gp).toFixed(1)}</td>
            </tr>
          `).join('')}</tbody>
        </table></div>
      `}
    </div>

    <div class="card">
      <div class="card-header"><span class="card-title">Four Factors (Dean Oliver)</span></div>
      <div class="tbl-wrap"><table>
        <thead><tr><th>Factor</th><th style="text-align:right">${selectedTeam}</th><th style="text-align:right">Opponent</th></tr></thead>
        <tbody>
          <tr>
            <td>Shooting (eFG%)</td>
            <td class="td-num" style="font-weight:700">${advTeam.efgPct !== 'N/A' ? advTeam.efgPct + '%' : 'N/A'}</td>
            <td class="td-num">${advOpp.efgPct !== 'N/A' ? advOpp.efgPct + '%' : 'N/A'}</td>
          </tr>
          <tr>
            <td>Turnover Rate (TOV%)</td>
            <td class="td-num" style="font-weight:700">${advTeam.tovPct !== 'N/A' ? advTeam.tovPct + '%' : 'N/A'}</td>
            <td class="td-num">${advOpp.tovPct !== 'N/A' ? advOpp.tovPct + '%' : 'N/A'}</td>
          </tr>
          <tr>
            <td>Off. Rebounding (ORB%)</td>
            <td class="td-num" style="font-weight:700">${advTeam.orbPct !== 'N/A' ? advTeam.orbPct + '%' : 'N/A'}</td>
            <td class="td-num">${advOpp.orbPct !== 'N/A' ? advOpp.orbPct + '%' : 'N/A'}</td>
          </tr>
          <tr>
            <td>Free Throw Rate (FTA/FGA)</td>
            <td class="td-num" style="font-weight:700">${advTeam.ftRate}</td>
            <td class="td-num">${advOpp.ftRate}</td>
          </tr>
        </tbody>
      </table></div>
      <div style="font-size:11px;color:var(--text-muted);margin-top:8px">Dean Oliver's 4 Factors: Shooting (eFG%), Turnovers (TOV%), Rebounding (ORB%), and Free Throws (FTA/FGA).</div>
    </div>
  </div>

  <div style="font-size:14px;font-weight:700;color:var(--text-primary);margin-bottom:10px">Top 5 Performers</div>
  <div class="grid-2" style="gap:16px">
    ${renderTopCard('Top 5 Points (PPG)', topPts, p => p.ppg.toFixed(1), p => `${p.gp} GP · ${p.pts} PTS total`)}
    ${renderTopCard('Top 5 Efficiency (EFF)', topEff, p => p.effAvg.toFixed(1), p => `${p.gp} GP · ${p.ppg.toFixed(1)} PPG`)}
    ${renderTopCard('Top 5 FG% (Min. 10 FGA)', topFg, p => p.fgPctVal.toFixed(1) + '%', p => `${p.fgm}/${p.fga} FG · ${p.gp} GP`, 'No players with ≥ 10 FGA yet')}
    ${renderTopCard('Top 5 Rebounds (RPG)', topReb, p => p.rpg.toFixed(1), p => `${p.gp} GP · ${p.trb} REB total`)}
  </div>`;
}


Object.assign(window, {
  changeTeamsFilter,
  clearTeamsFilters,
  renderTeams,
});
export { renderTeams };
