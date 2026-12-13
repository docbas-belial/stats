import {
  inferMatchGender,
  inferMatchLevel,
  inferTeamGender,
  loadMatchMetaMap,
  dedupeMatchesBySourceId,
  normalizeGender,
  normalizeMatchLevel,
  resolvePmsTeam,
} from '../../core/match-utils.js';

// ============================================================
// TEAMS (Team Profile, Competitions, Four Factors, Top 3)
// ============================================================
async function changeTeamsFilter(type, value) {
  if (type === 'team') state.teamsTeam = value;
  if (type === 'comp') state.teamsComp = decodeURIComponent(value);
  if (type === 'level') {
    state.teamsLevel = value;
    if (value !== 'Club') state.teamsAgeGroup = '';
    state.teamsGender = normalizeGenderForLevel(value, state.teamsGender);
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

async function changeTeamsMetric(metric) {
  state.teamsMetric = metric === 'average' ? 'average' : 'total';
  await renderTeams();
}

function getTeamMatchGender(match, gs, compMeta = null) {
  return normalizeGender(
    gs?.gender || gs?.category || gs?.division
      || match.gender || match.category || match.division
      || compMeta?.gender || compMeta?.category || compMeta?.division,
    inferMatchGender({
      ...match,
      competition: compMeta?.name || match.competition,
      category: [match.category, compMeta?.category].filter(Boolean).join(' '),
      division: [match.division, compMeta?.division].filter(Boolean).join(' '),
    }),
  );
}

function getTeamMatchLevel(match, gs, compMeta = null) {
  return normalizeMatchLevel(
    gs?.level || match.level || compMeta?.level,
    inferMatchLevel({
      ...match,
      competition: compMeta?.name || match.competition,
      category: [match.category, compMeta?.category].filter(Boolean).join(' '),
      division: [match.division, compMeta?.division].filter(Boolean).join(' '),
    }),
  );
}

async function renderTeams() {
  const content = document.getElementById('content');
  const [matches, players, rosters, pmsList, competitionMetadata] = await Promise.all([
    txGetAll('matches'),
    txGetAll('players'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
    getSetting('gs_competitions', []),
  ]);
  const compById = new Map();
  const compByName = new Map();
  for (const comp of (competitionMetadata || [])) {
    for (const id of [comp.id, comp.compId, comp.gs_comp_id, comp.competition_id]) {
      if (id != null && String(id).trim()) compById.set(String(id).trim(), comp);
    }
    if (comp.name) compByName.set(String(comp.name).trim().toLowerCase(), comp);
  }
  const getMatchCompetition = (match, gs = null) => compById.get(String(
    match.competition_id || gs?.compId || '',
  ).trim())
    || compByName.get(String(match.competition || '').trim().toLowerCase())
    || null;
  const pmsMap = Object.fromEntries(pmsList.map(s => [`${s.match_id}_${s.player_id}`, s]));

  const completed = matches.filter(m => m.status === 'completed' || m.status === 'archived');
  const { gsMap: gsByMatch, metaByMatch } = await loadMatchMetaMap(completed, getSetting);
  const uniqueCompleted = dedupeMatchesBySourceId(completed, gsByMatch, metaByMatch);

  const yearByMatch = {};
  const levelByMatch = {};
  const ageByMatch = {};
  const compSet = new Set();
  const yearSet = new Set();
  const teamSet = new Set();

  for (const m of uniqueCompleted) {
    const gs = gsByMatch[m.id];
    const compMeta = getMatchCompetition(m, gs);
    const yr = metaByMatch[m.id]?.year || '';
    const lv = metaByMatch[m.id]?.level || getTeamMatchLevel(m, gs, compMeta);
    const ag = metaByMatch[m.id]?.ageGroup || gs?.ageGroup || m.ageGroup || '';
    yearByMatch[m.id] = yr;
    levelByMatch[m.id] = lv;
    ageByMatch[m.id] = ag;
    const competition = metaByMatch[m.id]?.competition || m.competition;
    if (competition) compSet.add(competition);
    if (yr) yearSet.add(yr);

    if (state.teamsLevel && lv !== state.teamsLevel) continue;
    if (state.teamsLevel === 'Club' && state.teamsAgeGroup && ag !== state.teamsAgeGroup) continue;
    if (state.teamsYear && yr !== state.teamsYear) continue;
    if (state.teamsComp && (metaByMatch[m.id]?.competition || m.competition) !== state.teamsComp) continue;
    if (state.teamsGender && metaByMatch[m.id]?.gender !== state.teamsGender) continue;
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
        ${selectedTeam ? 'Competitions, roster, Four Factors (Dean Oliver), and Top 3 Team Performance' : 'Select a team above to view full team profile'}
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
          <option value="">U8–U18</option>
          ${BSM_CLUB_AGES.map(a => `<option value="${a}" ${state.teamsAgeGroup === a ? 'selected' : ''}>${a}</option>`).join('')}
        </select>
      ` : ''}
      <select class="form-select" id="teams-gender-filter" onchange="changeTeamsFilter('gender', this.value)" style="width:auto;min-width:120px;padding:6px 12px;font-size:13px">
        <option value="">All Genders</option>
        <option value="Putra" ${state.teamsGender === 'Putra' ? 'selected' : ''}>Men</option>
        <option value="Putri" ${state.teamsGender === 'Putri' ? 'selected' : ''}>Women</option>
        ${isMixGenderAllowed(state.teamsLevel) ? `<option value="MIX" ${state.teamsGender === 'MIX' ? 'selected' : ''}>MIX</option>` : ''}
      </select>
      <select class="form-select" id="teams-team-filter" onchange="changeTeamsFilter('team', this.value)" style="width:auto;min-width:170px;padding:6px 12px;font-size:13px">
        <option value="" ${!selectedTeam ? 'selected' : ''}>— Select Team —</option>
        ${allTeams.map(tm => `<option value="${esc(tm)}" ${selectedTeam === tm ? 'selected' : ''}>${tm}</option>`).join('')}
      </select>
      ${hasFilters ? `<button class="btn btn-secondary btn-sm" onclick="clearTeamsFilters()" style="padding:6px 10px;font-size:12px">✕ Reset</button>` : ''}
    </div>
  </div>`;

  if (!selectedTeam) {
    content.innerHTML = filterBar + `
    <div class="card" style="text-align:center;padding:40px 20px">
      <div style="font-size:32px;margin-bottom:8px">🛡️</div>
      <div style="font-size:16px;font-weight:700;color:var(--text-primary);margin-bottom:4px">Select a Team First</div>
      <div style="font-size:13px;color:var(--text-muted)">Select a team above to view competitions, total players, Dean Oliver's Four Factors, and Top 3 Team Performance.</div>
    </div>`;
    return;
  }

  // Filter matches for selectedTeam (+ optional comp, level, year, gender)
  let teamMatches = uniqueCompleted.filter(m => String(m.home_team || '').trim().toLowerCase() === String(selectedTeam).trim().toLowerCase()
    || String(m.opponent || '').trim().toLowerCase() === String(selectedTeam).trim().toLowerCase());
  if (state.teamsLevel) teamMatches = teamMatches.filter(m => levelByMatch[m.id] === state.teamsLevel);
  if (state.teamsLevel === 'Club' && state.teamsAgeGroup) teamMatches = teamMatches.filter(m => ageByMatch[m.id] === state.teamsAgeGroup);
  if (state.teamsYear)   teamMatches = teamMatches.filter(m => yearByMatch[m.id] === state.teamsYear);
  if (state.teamsComp)   teamMatches = teamMatches.filter(m => (metaByMatch[m.id]?.competition || m.competition) === state.teamsComp);
  if (state.teamsGender) teamMatches = teamMatches.filter(m => normalizeGender(metaByMatch[m.id]?.gender) === normalizeGender(state.teamsGender));

  const views = teamMatches.map(m => {
    const isAway = String(m.opponent || '').trim().toLowerCase() === String(selectedTeam).trim().toLowerCase()
      && String(m.home_team || '').trim().toLowerCase() !== String(selectedTeam).trim().toLowerCase();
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
  const last5 = [...views].sort((a, b) => new Date(b.m.date || 0) - new Date(a.m.date || 0)).slice(0, 5);
  const winPercentage = wins + losses ? (wins / (wins + losses) * 100).toFixed(1) + '%' : 'N/A';

  // Competitions participated in
  const compStats = {};
  for (const v of views) {
    const m = v.m;
    const cName = metaByMatch[m.id]?.competition || m.competition || '(No Competition)';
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
      pAgg[key] = { id, name, gp: 0, pts: 0, fgm: 0, fga: 0, ftm: 0, fta: 0, drb: 0, trb: 0, ast: 0, stl: 0, blk: 0, tov: 0 };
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
        const drb = row.drb != null ? row.drb : 0;
        const trb = row.trb != null ? row.trb : ((row.orb || 0) + drb);
        a.gp++;
        a.pts += row.pts || 0;
        a.fgm += fgm; a.fga += fga;
        a.ftm += row.ftm || 0; a.fta += row.fta || 0;
        a.drb += drb; a.trb += trb;
        a.ast += row.ast || 0; a.stl += row.stl || 0; a.blk += row.blk || 0; a.tov += row.tov || 0;
      }
    } else {
      const rosterByPid = {};
      for (const r of rosters) if (r.match_id === m.id && r.player_id) rosterByPid[r.player_id] = r;
      const pids = new Set(Object.keys(rosterByPid));
      for (const s of pmsList) if (s.match_id === m.id && s.player_id) pids.add(s.player_id);

      for (const pid of pids) {
        const pms = pmsMap[`${m.id}_${pid}`] || null;
        const team = resolvePmsTeam(m, pms, rosterByPid[pid], 'My Team');
        if (team !== selectedTeam) continue;
        const pRec = playerById.get(pid);
        const a = ensureAgg(pid, pRec?.name || 'Unknown', pid);
        a.gp++;
        const pm2 = pms?.pm2 || 0;
        const pa2 = pms?.pa2 || 0;
        const pm3 = pms?.pm3 || 0;
        const pa3 = pms?.pa3 || 0;
        const orb = pms?.orb || 0;
        const drb = pms?.drb || 0;
        a.pts += pms?.pts || 0;
        a.fgm += pm2 + pm3; a.fga += pa2 + pa3;
        a.ftm += pms?.ftm || 0; a.fta += pms?.fta || 0;
        a.drb += drb; a.trb += orb + drb;
        a.ast += pms?.ast || 0; a.stl += pms?.stl || 0; a.blk += pms?.blk || 0; a.tov += pms?.tov || 0;
      }
    }
  }

  const teamPlayersList = Object.values(pAgg).map(a => {
    const effTotal = a.pts + a.trb + a.ast + a.stl + a.blk - a.tov - (a.fga - a.fgm) - (a.fta - a.ftm);
    return {
      ...a,
      effTotal,
      ppg: a.gp > 0 ? a.pts / a.gp : 0,
      rpg: a.gp > 0 ? a.trb / a.gp : 0,
      drbAvg: a.gp > 0 ? a.drb / a.gp : 0,
      stocksAvg: a.gp > 0 ? (a.stl + a.blk) / a.gp : 0,
      effAvg: a.gp > 0 ? effTotal / a.gp : 0,
      fgPctVal: a.fga > 0 ? (a.fgm / a.fga * 100) : 0,
    };
  });

  const topMetric = state.teamsMetric === 'average' ? 'average' : 'total';
  const performanceCategories = [
    { label: 'PTS', total: p => p.pts, average: p => p.ppg },
    { label: 'FG%', total: p => p.fgPctVal, average: p => p.fgPctVal, fg: true },
    { label: 'REB', total: p => p.trb, average: p => p.rpg },
    { label: 'AST', total: p => p.ast, average: p => p.ast / p.gp },
    { label: 'TO', total: p => p.tov, average: p => p.tov / p.gp },
    { label: 'EFF', total: p => p.effTotal, average: p => p.effAvg },
  ];
  const renderPerformanceCategory = category => {
    const value = p => category[topMetric](p);
    const topPlayers = [...teamPlayersList]
      .filter(p => p.gp > 0 && (!category.fg || p.fga > 0))
      .sort((a, b) => category.ascending ? value(a) - value(b) : value(b) - value(a))
      .slice(0, 3);
    return `<div style="min-width:0;border:1px solid var(--border-subtle);border-radius:8px;padding:10px">
      <div style="font-size:12px;font-weight:700;color:var(--text-muted);margin-bottom:6px">${category.label}</div>
      ${topPlayers.length ? topPlayers.map((p, idx) => `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0;padding:5px 0;border-bottom:1px solid var(--border-subtle);${p.id ? 'cursor:pointer' : ''}" ${p.id ? `onclick="showPlayerStats('${p.id}')"` : ''}>
          <span style="min-width:0;flex:1;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><span style="color:var(--text-muted);margin-right:4px">${idx + 1}.</span>${escapeHtml(p.name)}</span>
          <span style="font-size:12px;font-weight:700;white-space:nowrap">${category.fg ? `${value(p).toFixed(1)}% <span style="font-weight:400;color:var(--text-muted)">(${p.fgm}/${p.fga})</span>` : value(p).toFixed(1)}</span>
        </div>`).join('') : '<div class="text-muted" style="font-size:12px">No data</div>'}
    </div>`;
  };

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

  <div class="grid-2" style="gap:16px;margin-bottom:16px">
    <div class="card">
      <div class="card-header"><span class="card-title">W-L %</span></div>
      <div class="grid-2" style="gap:12px">
        <div><div class="stat-tile-label">Wins</div><div class="stat-tile-value">${wins}</div></div>
        <div><div class="stat-tile-label">Losses</div><div class="stat-tile-value">${losses}</div></div>
        <div><div class="stat-tile-label">Total Games</div><div class="stat-tile-value">${wins + losses}</div></div>
        <div><div class="stat-tile-label">Win Percentage</div><div class="stat-tile-value">${winPercentage}</div></div>
      </div>
    </div>
    <div class="card">
      <div class="card-header"><span class="card-title">Last 5 Matches</span></div>
      ${last5.length ? last5.map(v => {
        const win = v.myScore > v.oppScore;
        return `<div style="display:flex;align-items:center;gap:10px;padding:7px 0;border-bottom:1px solid var(--border-subtle)">
          <span style="font-size:12px;color:var(--text-muted);min-width:76px">${v.m.date ? new Date(v.m.date).toLocaleDateString('en-US') : '—'}</span>
          <span style="flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(v.m.home_team === selectedTeam ? v.m.opponent : v.m.home_team)}</span>
          <span class="badge ${win ? 'badge-green' : 'badge-red'}">${win ? 'W' : 'L'}</span>
          <span style="font-weight:700;font-variant-numeric:tabular-nums">${v.myScore ?? '—'}–${v.oppScore ?? '—'}</span>
        </div>`;
      }).join('') : '<div class="text-muted" style="font-size:13px">No completed matches in this scope.</div>'}
    </div>
  </div>

  <div class="card" style="margin-bottom:16px">
    <div class="card-header">
      <span class="card-title">Top 3 Team Performance</span>
      <div style="display:flex;gap:4px">
        <button type="button" class="btn btn-sm ${topMetric === 'total' ? 'btn-primary' : 'btn-secondary'}" onclick="changeTeamsMetric('total')">Total</button>
        <button type="button" class="btn btn-sm ${topMetric === 'average' ? 'btn-primary' : 'btn-secondary'}" onclick="changeTeamsMetric('average')">Average</button>
      </div>
    </div>
    <div class="grid-3" style="grid-template-columns:repeat(3,minmax(0,1fr));gap:10px">${performanceCategories.map(renderPerformanceCategory).join('')}</div>
  </div>

  <div class="card" style="margin-bottom:16px">
    <div class="card-header"><span class="card-title">Competitions</span></div>
    ${compList.length === 0 ? '<div class="text-muted" style="font-size:13px;text-align:center;padding:16px">No competitions yet</div>' : `
      <div class="tbl-wrap"><table>
        <thead><tr><th>Competition</th><th>Level</th><th style="text-align:right">GP</th><th style="text-align:right">W–L</th><th style="text-align:right">PPG</th><th style="text-align:right">Opp PPG</th></tr></thead>
        <tbody>${compList.map(c => `
          <tr>
            <td style="font-weight:600">${c.name}</td>
            <td class="td-muted" style="font-size:12px">${c.level}${c.gender !== '—' ? ' · ' + c.gender : ''}</td>
            <td class="td-num">${c.gp}</td>
            <td class="td-num">${c.w}–${c.l}</td>
            <td class="td-num">${(c.pts / c.gp).toFixed(1)}</td>
            <td class="td-num" style="color:var(--text-muted)">${(c.oppPts / c.gp).toFixed(1)}</td>
          </tr>
        `).join('')}</tbody>
      </table></div>
    `}
  </div>

  `;
}


Object.assign(window, {
  changeTeamsFilter,
  clearTeamsFilters,
  changeTeamsMetric,
  renderTeams,
});
export { renderTeams };
