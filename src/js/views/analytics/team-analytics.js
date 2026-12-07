// ============================================================
// ANALYTICS (Multi-Team)
// ============================================================
async function changeTeamAnalyticsFilter(type, value) {
  if (type === 'comp') state.taCompetition = decodeURIComponent(value);
  if (type === 'level') {
    state.taLevel = value;
    if (value !== 'Club') state.taAgeGroup = '';
  }
  if (type === 'ageGroup') state.taAgeGroup = value;
  if (type === 'year') state.taYear = value;
  if (type === 'team') state.taTeam = value;
  if (type === 'gender') state.taGender = value;
  await renderAnalytics();
}

async function renderAnalytics() {
  const content = document.getElementById('content');
  const [matches, events, defaultTeamName] = await Promise.all([
    txGetAll('matches'),
    txGetAll('game_events'),
    getSetting('team_name', 'My Team'),
  ]);
  const completed = matches.filter(m => m.status === 'completed' || m.status === 'archived');
  const validEvents = events.filter(e => !e.voided);

  if (!completed.length) {
    content.innerHTML = `<div class="empty-state"><div class="empty-state-icon">📈</div><div class="empty-state-title">No completed matches</div></div>`;
    return;
  }

  // Daftar kompetisi & tahun dari semua pertandingan selesai
  const compSet = new Set();
  for (const m of completed) {
    if (m.competition) compSet.add(m.competition);
  }
  const comps = [...compSet].sort();

  const gsEntries = await Promise.all(completed.map(m => getSetting(`gs_match_${m.id}`, null)));
  const gsByMatch = Object.fromEntries(completed.map((m, i) => [m.id, gsEntries[i]]));
  const genderByMatch = Object.fromEntries(completed.map((m, i) => [m.id, gsEntries[i]?.gender || '']));
  const levelByMatch  = Object.fromEntries(completed.map((m, i) => [m.id, gsEntries[i]?.level || m.level || '']));
  const ageByMatch    = Object.fromEntries(completed.map((m, i) => [m.id, gsEntries[i]?.ageGroup || m.ageGroup || '']));
  const yearByMatch   = Object.fromEntries(completed.map((m, i) => [m.id, gsEntries[i]?.year ? String(gsEntries[i].year) : (m.date && /^\d{4}/.test(m.date) ? m.date.slice(0, 4) : '')]));
  const years = [...new Set(Object.values(yearByMatch).filter(Boolean))].sort((a, b) => b.localeCompare(a));

  // Scope dulu sebelum membangun daftar Team agar opsi Team sesuai filter Level / Year / Comp / Gender
  let scoped = completed;
  if (state.taCompetition) {
    scoped = scoped.filter(m => m.competition === state.taCompetition);
  }
  if (state.taLevel) {
    scoped = scoped.filter(m => levelByMatch[m.id] === state.taLevel);
  }
  if (state.taLevel === 'Club' && state.taAgeGroup) {
    scoped = scoped.filter(m => ageByMatch[m.id] === state.taAgeGroup);
  }
  if (state.taYear) {
    scoped = scoped.filter(m => yearByMatch[m.id] === state.taYear);
  }
  if (state.taGender) {
    scoped = scoped.filter(m => genderByMatch[m.id] === state.taGender);
  }

  const teamSet = new Set();
  for (const m of scoped) {
    if (m.home_team) teamSet.add(m.home_team);
    if (m.opponent) teamSet.add(m.opponent);
  }
  const teams = [...teamSet].sort((a, b) => a.localeCompare(b));
  if (state.taTeam && !teamSet.has(state.taTeam)) {
    state.taTeam = '';
  }

  const filtered = state.taTeam
    ? scoped.filter(m => m.home_team === state.taTeam || m.opponent === state.taTeam)
    : scoped;

  const sideByMatch = {};
  const views = filtered.map(m => {
    const isAwayTarget = Boolean(state.taTeam && m.opponent === state.taTeam && m.home_team !== state.taTeam);
    const view = {
      m,
      myScore: isAwayTarget ? m.away_score : m.home_score,
      oppScore: isAwayTarget ? m.home_score : m.away_score,
      oppLabel: isAwayTarget ? (m.home_team || 'Home') : m.opponent,
      mySide: isAwayTarget ? 'away' : 'home',
      oppSide: isAwayTarget ? 'home' : 'away',
    };
    sideByMatch[m.id] = view;
    return view;
  });

  const emptyBox = () => ({
    pts: 0, fgm: 0, fga: 0, pm2: 0, pa2: 0, pm3: 0, pa3: 0,
    ftm: 0, fta: 0, orb: 0, drb: 0, trb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0,
  });
  const addBoxRows = (acc, box) => {
    for (const row of (box || [])) {
      const pm3 = row.pm3 || 0;
      const pa3 = row.pa3 || 0;
      const fgm = row.fgm != null ? row.fgm : ((row.pm2 || 0) + pm3);
      const fga = row.fga != null ? row.fga : ((row.pa2 || 0) + pa3);
      const pm2 = row.pm2 != null ? row.pm2 : Math.max(0, fgm - pm3);
      const pa2 = row.pa2 != null ? row.pa2 : Math.max(0, fga - pa3);
      const orb = row.orb || 0;
      const drb = row.drb || 0;
      const trb = row.trb != null ? row.trb : (orb + drb);
      acc.pts += row.pts || 0;
      acc.fgm += fgm; acc.fga += fga;
      acc.pm2 += pm2; acc.pa2 += pa2;
      acc.pm3 += pm3; acc.pa3 += pa3;
      acc.ftm += row.ftm || 0; acc.fta += row.fta || 0;
      acc.orb += orb; acc.drb += drb; acc.trb += trb;
      acc.ast += row.ast || 0; acc.stl += row.stl || 0;
      acc.blk += row.blk || 0; acc.tov += row.tov || 0;
      acc.pf  += row.pf  || 0;
    }
  };
  const mergeBox = (acc, s) => {
    for (const k of Object.keys(acc)) acc[k] += s[k] || 0;
  };

  const ts = emptyBox();
  const os = emptyBox();
  for (const v of views) {
    const m = v.m;
    const gs = gsByMatch[m.id];
    const mEvs = validEvents.filter(e => e.match_id === m.id);
    if (gs && (gs.homeBox?.length || gs.awayBox?.length)) {
      const myBox  = v.mySide === 'away' ? gs.awayBox : gs.homeBox;
      const oppBox = v.mySide === 'away' ? gs.homeBox : gs.awayBox;
      if (myBox?.length) addBoxRows(ts, myBox);
      else mergeBox(ts, calcTeamBoxScore(mEvs, v.mySide));
      if (oppBox?.length) addBoxRows(os, oppBox);
      else mergeBox(os, calcTeamBoxScore(mEvs, v.oppSide));
    } else {
      mergeBox(ts, calcTeamBoxScore(mEvs, v.mySide));
      const oppEvBox = calcTeamBoxScore(mEvs, v.oppSide);
      if (oppEvBox.pts === 0 && oppEvBox.fga === 0 && v.mySide === 'home' && m.opp_stats) {
        const opp = m.opp_stats;
        const pm2 = opp.pm2 || 0, pa2 = opp.pa2 || 0, pm3 = opp.pm3 || 0, pa3 = opp.pa3 || 0;
        const orb = opp.orb || 0, drb = opp.drb || 0;
        mergeBox(os, {
          pts: opp.pts || 0,
          fgm: pm2 + pm3, fga: pa2 + pa3, pm2, pa2, pm3, pa3,
          ftm: opp.ftm || 0, fta: opp.fta || 0,
          orb, drb, trb: orb + drb,
          ast: opp.ast || 0, stl: opp.stl || 0, blk: opp.blk || 0, tov: opp.tov || 0, pf: opp.pf || 0,
        });
      } else {
        mergeBox(os, oppEvBox);
      }
    }
  }

  const gp = filtered.length;
  const adv = calcAdvanced(ts, os, Math.max(1, gp) * 40);
  const advOpp = calcAdvanced(os, ts, Math.max(1, gp) * 40);
  const oppPpg = gp > 0
    ? (views.reduce((a, v) => a + (v.oppScore ?? 0), 0) / gp).toFixed(1)
    : 'N/A';
  const drbPct = (ts.drb + os.orb) > 0
    ? ((ts.drb / (ts.drb + os.orb)) * 100).toFixed(1) + '%'
    : 'N/A';
  const spg = gp > 0 ? (ts.stl / gp).toFixed(1) : 'N/A';
  const bpg = gp > 0 ? (ts.blk / gp).toFixed(1) : 'N/A';
  const pfPg = gp > 0 ? (ts.pf / gp).toFixed(1) : 'N/A';
  const readyToShow = Boolean(state.taTeam && state.taCompetition);
  const displayTeam = state.taTeam || 'Team Analytics';

  content.innerHTML = `
  <div class="card" style="margin-bottom:16px;padding:12px 16px">
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px">
      <div>
        <div style="font-size:16px;font-weight:700">${readyToShow ? `${displayTeam} — Team Analytics` : 'Team Analytics'}</div>
        ${readyToShow ? `<div style="font-size:12px;color:var(--text-muted)">${filtered.length} completed matches</div>` : ''}
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <select class="form-select" onchange="changeTeamAnalyticsFilter('year', this.value)" style="width:auto;min-width:95px;font-size:13px">
          <option value="">All Years</option>
          ${years.map(y => `<option value="${y}" ${state.taYear === y ? 'selected' : ''}>${y}</option>`).join('')}
        </select>
        <select class="form-select" onchange="changeTeamAnalyticsFilter('comp', this.value)" style="width:auto;min-width:175px;font-size:13px">
          <option value="">— Select Competition —</option>
          ${comps.map(c => `<option value="${encodeURIComponent(c)}" ${state.taCompetition === c ? 'selected' : ''}>${c}</option>`).join('')}
        </select>
        <select class="form-select" onchange="changeTeamAnalyticsFilter('level', this.value)" style="width:auto;min-width:150px;font-size:13px">
          <option value="">All Levels</option>
          ${BSM_LEVELS.map(lv => `<option value="${lv}" ${state.taLevel === lv ? 'selected' : ''}>${lv}</option>`).join('')}
        </select>
        ${state.taLevel === 'Club' ? `
          <select class="form-select" onchange="changeTeamAnalyticsFilter('ageGroup', this.value)" style="width:auto;min-width:105px;font-size:13px">
            <option value="">U12–U18</option>
            ${BSM_CLUB_AGES.map(a => `<option value="${a}" ${state.taAgeGroup === a ? 'selected' : ''}>${a}</option>`).join('')}
          </select>
        ` : ''}
        <select class="form-select" onchange="changeTeamAnalyticsFilter('gender', this.value)" style="width:auto;min-width:120px;font-size:13px">
          <option value="">All Genders</option>
          <option value="Putra" ${state.taGender === 'Putra' ? 'selected' : ''}>Men</option>
          <option value="Putri" ${state.taGender === 'Putri' ? 'selected' : ''}>Women</option>
        </select>
        <select class="form-select" onchange="changeTeamAnalyticsFilter('team', this.value)" style="width:auto;min-width:175px;font-size:13px">
          <option value="">— Select Team —</option>
          ${teams.map(t => `<option value="${t.replace(/"/g, '&quot;')}" ${state.taTeam === t ? 'selected' : ''}>${t}</option>`).join('')}
        </select>
      </div>
    </div>
  </div>

  ${!readyToShow ? `
    <div class="card empty-state" style="padding:40px 20px;text-align:center">
      <div class="empty-state-icon">📈</div>
      <div class="empty-state-title">Select Competition &amp; Team First</div>
      <div style="font-size:13px;color:var(--text-muted);margin-top:4px">Choose a competition and team from the filter above to view team analytics.</div>
    </div>
  ` : !filtered.length ? `<div class="empty-state"><div class="empty-state-title">No matches match the selected filters</div></div>` : `
  <div class="grid-4" style="margin-bottom:16px">
    <div class="stat-tile stat-tile-accent">
      <div class="stat-tile-label">Off Rating</div>
      <div class="stat-tile-value">${adv.offRtg}</div>
      <div class="stat-tile-sub">Points per 100 poss.</div>
    </div>
    <div class="stat-tile" style="border-left:3px solid #ec4899">
      <div class="stat-tile-label">Def Rating</div>
      <div class="stat-tile-value">${adv.defRtg}</div>
      <div class="stat-tile-sub">Points allowed per 100</div>
    </div>
    <div class="stat-tile" style="border-left:3px solid #8b5cf6">
      <div class="stat-tile-label">Net Rating</div>
      <div class="stat-tile-value" style="color:${adv.netRtg!=='N/A'&&parseFloat(adv.netRtg)>=0?'#34d399':'#f87171'}">${adv.netRtg}</div>
      <div class="stat-tile-sub">Off − Def</div>
    </div>
    <div class="stat-tile" style="border-left:3px solid #f59e0b">
      <div class="stat-tile-label">Pace</div>
      <div class="stat-tile-value">${adv.pace}</div>
      <div class="stat-tile-sub">Possessions per 40 min</div>
    </div>
  </div>
  
  <div class="grid-2">
    <div class="card">
      <div class="card-header"><span class="card-title">Shooting Efficiency</span></div>
      <div class="tbl-wrap"><table>
        <thead><tr><th>Metric</th><th style="text-align:center">Value</th></tr></thead>
        <tbody>
          <tr><td>FG%</td><td class="td-num" style="text-align:center">${ts.fga>0?(ts.fgm/ts.fga*100).toFixed(1)+'%':'N/A'}</td></tr>
          <tr><td>2PT%</td><td class="td-num" style="text-align:center">${ts.pa2>0?(ts.pm2/ts.pa2*100).toFixed(1)+'%':'N/A'}</td></tr>
          <tr><td>3PT%</td><td class="td-num" style="text-align:center">${ts.pa3>0?(ts.pm3/ts.pa3*100).toFixed(1)+'%':'N/A'}</td></tr>
          <tr><td>FT%</td><td class="td-num" style="text-align:center">${ts.fta>0?(ts.ftm/ts.fta*100).toFixed(1)+'%':'N/A'}</td></tr>
          <tr><td>eFG%</td><td class="td-num" style="text-align:center">${adv.efgPct!=='N/A'?adv.efgPct+'%':'N/A'}</td></tr>
          <tr><td>TS%</td><td class="td-num" style="text-align:center">${adv.tsPct!=='N/A'?adv.tsPct+'%':'N/A'}</td></tr>
        </tbody>
      </table></div>
    </div>
    <div class="card">
      <div class="card-header"><span class="card-title">Four Factors (Dean Oliver)</span></div>
      <div class="tbl-wrap"><table>
        <thead><tr><th>Factor</th><th style="text-align:center">${state.taTeam || 'Team'}</th><th style="text-align:center">Opp</th></tr></thead>
        <tbody>
          <tr><td>Shooting (eFG%)</td>
            <td class="td-num" style="text-align:center;font-weight:700">${adv.efgPct!=='N/A'?adv.efgPct+'%':'N/A'}</td>
            <td class="td-num" style="text-align:center">${advOpp.efgPct!=='N/A'?advOpp.efgPct+'%':'N/A'}</td>
          </tr>
          <tr><td>Turnover Rate (TOV%)</td>
            <td class="td-num" style="text-align:center;font-weight:700">${adv.tovPct!=='N/A'?adv.tovPct+'%':'N/A'}</td>
            <td class="td-num" style="text-align:center">${advOpp.tovPct!=='N/A'?advOpp.tovPct+'%':'N/A'}</td>
          </tr>
          <tr><td>Off Reb% (ORB%)</td>
            <td class="td-num" style="text-align:center;font-weight:700">${adv.orbPct!=='N/A'?adv.orbPct+'%':'N/A'}</td>
            <td class="td-num" style="text-align:center">${advOpp.orbPct!=='N/A'?advOpp.orbPct+'%':'N/A'}</td>
          </tr>
          <tr><td>FT Rate (FTA/FGA)</td>
            <td class="td-num" style="text-align:center;font-weight:700">${adv.ftRate}</td>
            <td class="td-num" style="text-align:center">${advOpp.ftRate}</td>
          </tr>
        </tbody>
      </table></div>
    </div>
  </div>

  <div class="card" style="margin-top:16px">
    <div class="card-header">
      <span class="card-title">Team Defense (FIBA Standard)</span>
      <span style="font-size:11px;color:var(--text-muted)">${gp} ${gp === 1 ? 'match' : 'matches'}</span>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px">
      ${[
        ['Def Rating', adv.defRtg, 'Pts allowed / 100 poss.'],
        ['Opp PPG', oppPpg, 'Opponent pts / game'],
        ['Opp eFG%', advOpp.efgPct !== 'N/A' ? advOpp.efgPct + '%' : 'N/A', 'Opponent shooting eff.'],
        ['Forced TOV%', advOpp.tovPct !== 'N/A' ? advOpp.tovPct + '%' : 'N/A', 'Opp turnovers / play'],
        ['DRB%', drbPct, 'Team DRB / (DRB + Opp ORB)'],
        ['Opp FT Rate', advOpp.ftRate, 'Opp FTA / Opp FGA'],
        ['SPG', spg, 'Steals per game'],
        ['BPG', bpg, 'Blocks per game'],
        ['PF/G', pfPg, 'Personal fouls / game'],
      ].map(([label, val, sub]) => `
        <div style="background:var(--bg-elevated);border:1px solid var(--border);border-radius:8px;padding:10px 12px">
          <div style="font-size:11px;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:.04em">${label}</div>
          <div style="font-size:18px;font-weight:800;color:var(--text-primary);font-variant-numeric:tabular-nums;margin:2px 0">${val}</div>
          <div style="font-size:10px;color:var(--text-muted)">${sub}</div>
        </div>`).join('')}
    </div>
  </div>
  
  <div class="card" style="margin-top:16px">
    <div class="card-header"><span class="card-title">Game-by-Game Results</span></div>
    <div class="tbl-wrap">
      <table><thead><tr><th>Date</th><th>Matchup</th><th>${state.taTeam || 'Team'}</th><th>Opp</th><th>Diff</th><th>Result</th></tr></thead>
      <tbody>${views.slice().sort((a,b)=>new Date(b.m.date||0)-new Date(a.m.date||0)).slice(0,15).map(v=>{
        const m = v.m;
        const diff = (v.myScore??0)-(v.oppScore??0);
        const win = diff>0;
        return `<tr style="cursor:pointer" onclick="openBoxScore('${m.id}')">
          <td>${m.date?.split('T')[0]||'—'}</td>
          <td>vs ${v.oppLabel}</td>
          <td class="td-num" style="font-weight:700">${v.myScore??'—'}</td>
          <td class="td-num">${v.oppScore??'—'}</td>
          <td class="td-num" style="color:${diff>0?'var(--accent-success)':'var(--accent-danger)'}">${diff>0?'+':''}${diff}</td>
          <td><span class="badge ${win?'badge-green':'badge-red'}">${win?'W':'L'}</span></td>
        </tr>`;
      }).join('')}</tbody></table>
    </div>
  </div>`}`;
}


Object.assign(window, {
  changeTeamAnalyticsFilter,
  renderAnalytics,
});
export { renderAnalytics };
