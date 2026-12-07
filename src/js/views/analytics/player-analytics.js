// ============================================================
// PLAYER ANALYTICS (Multi-Team)
// ============================================================
// Pilihan kompetisi di Player Analytics: '__all__' = semua, '__none__' = pertandingan tanpa nama kompetisi
async function changeAnalyticsCompetition(value) {
  state.paCompetition = decodeURIComponent(value);
  state.paTeam = '';
  await renderPlayerAnalytics();
}

async function changeAnalyticsTeam(value) {
  state.paTeam = value;
  await renderPlayerAnalytics();
}

async function changeAnalyticsGender(value) {
  state.paGender = value;
  await renderPlayerAnalytics();
}

async function renderPlayerAnalytics() {
  const content = document.getElementById('content');
  const [players, events, matches, rosters] = await Promise.all([
    txGetAll('players'), txGetAll('game_events'), txGetAll('matches'), txGetAll('match_rosters'),
  ]);
  const done = matches.filter(m => m.status === 'completed' || m.status === 'archived');

  if (!done.length) {
    content.innerHTML = `<div class="empty-state"><div class="empty-state-icon">🏃</div><div class="empty-state-title">Belum ada pertandingan selesai</div></div>`;
    return;
  }

  // Daftar kompetisi (terbaru dulu, berdasarkan tanggal pertandingan terakhir)
  const lastDate = {};
  for (const m of done) {
    const k = m.competition || '__none__';
    lastDate[k] = Math.max(lastDate[k] || 0, new Date(m.date || 0).getTime());
  }
  const compKeys = Object.keys(lastDate).sort((a, b) => lastDate[b] - lastDate[a]);
  const compLabel = k => k === '__none__' ? '(Tanpa kompetisi)' : k;
  if (!state.paCompetition || (state.paCompetition !== '__all__' && !compKeys.includes(state.paCompetition))) {
    state.paCompetition = compKeys[0];   // default: kompetisi terbaru
  }
  const sel = state.paCompetition;

  const compMatchesAll = done.filter(m => sel === '__all__' || (m.competition || '__none__') === sel);

  // Kumpulkan daftar tim di kompetisi ini
  const teamSet = new Set();
  for (const m of compMatchesAll) {
    if (m.home_team) teamSet.add(m.home_team);
    if (m.opponent) teamSet.add(m.opponent);
  }
  const compTeams = [...teamSet].sort((a, b) => a.localeCompare(b));
  if (state.paTeam && !compTeams.includes(state.paTeam)) {
    state.paTeam = '';
  }

  const compMatches = state.paTeam
    ? compMatchesAll.filter(m => m.home_team === state.paTeam || m.opponent === state.paTeam)
    : compMatchesAll;

  // Muat data Genius Sports per match jika ada (untuk mendukung multi-team lengkap Home & Away)
  const gsEntries = await Promise.all(compMatches.map(m => getSetting(`gs_match_${m.id}`, null)));
  const gsMap = Object.fromEntries(compMatches.map((m, idx) => [m.id, gsEntries[idx]]));
  const filteredMatches = state.paGender
    ? compMatches.filter(m => (gsMap[m.id]?.gender || '') === state.paGender)
    : compMatches;

  // Agregasi statistik per pemain
  const aggMap = new Map();
  const emptyAgg = (name, number) => ({
    name,
    number: number ?? null,
    pts:0, fgm:0, fga:0, pm2:0, pa2:0, pm3:0, pa3:0, ftm:0, fta:0,
    orb:0, drb:0, trb:0, ast:0, tov:0, stl:0, blk:0, pf:0,
  });
  const addStats = (key, name, number, s) => {
    if (!aggMap.has(key)) aggMap.set(key, emptyAgg(name, number));
    const t = aggMap.get(key);
    if (t.number == null && number != null) t.number = number;
    t.pts += s.pts || 0;
    t.pm2 += s.pm2 || 0; t.pa2 += s.pa2 || 0;
    t.pm3 += s.pm3 || 0; t.pa3 += s.pa3 || 0;
    t.fgm += (s.fgm != null ? s.fgm : (s.pm2||0)+(s.pm3||0));
    t.fga += (s.fga != null ? s.fga : (s.pa2||0)+(s.pa3||0));
    t.ftm += s.ftm || 0; t.fta += s.fta || 0;
    t.orb += s.orb || 0; t.drb += s.drb || 0;
    t.trb += (s.trb != null ? s.trb : (s.orb||0)+(s.drb||0));
    t.ast += s.ast || 0; t.tov += s.tov || 0;
    t.stl += s.stl || 0; t.blk += s.blk || 0; t.pf += s.pf || 0;
  };

  for (const m of filteredMatches) {
    const gs = gsMap[m.id];
    const targetIsAway = Boolean(state.paTeam && m.opponent === state.paTeam && m.home_team !== state.paTeam);
    const targetIsHome = Boolean(!state.paTeam || m.home_team === state.paTeam);

    if (gs && (gs.homeBox?.length || gs.awayBox?.length)) {
      if (targetIsHome && gs.homeBox?.length) {
        for (const hp of gs.homeBox) addStats(hp.name.trim().toLowerCase(), hp.name.trim(), hp.number, hp);
      }
      if ((!state.paTeam || targetIsAway) && gs.awayBox?.length) {
        // Jika filter tim tertentu (dan dia away), tampilkan awayBox; jika semua tim, tampilkan semua
        for (const ap of gs.awayBox) addStats(ap.name.trim().toLowerCase(), ap.name.trim(), ap.number, ap);
      }
    } else {
      // Fallback untuk pertandingan manual / live
      const side = targetIsAway ? 'away' : 'home';
      const matchEvents = events.filter(e => !e.voided && e.match_id === m.id && e.team === side);
      const playedIds = new Set(matchEvents.map(e => e.player_id).filter(Boolean));
      if (side === 'home') {
        for (const r of rosters) if (r.match_id === m.id) playedIds.add(r.player_id);
      }
      for (const pid of playedIds) {
        const p = players.find(pl => pl.id === pid);
        if (!p) continue;
        addStats(p.id, p.name, p.number, calcBoxScore(matchEvents, pid));
      }
    }
  }

  const rows = [...aggMap.values()].map(s => ({ p: { name: s.name, number: s.number }, s }));
  rows.sort((a, b) => {
    const na = (a.p.number == null || a.p.number === '') ? Infinity : Number(a.p.number);
    const nb = (b.p.number == null || b.p.number === '') ? Infinity : Number(b.p.number);
    return na - nb || String(a.p.name).localeCompare(String(b.p.name));
  });

  const team = emptyAgg('TEAM TOTAL', null);
  for (const r of rows) addStats('__total__', 'TEAM TOTAL', null, r.s);
  const teamTot = aggMap.get('__total__') || team;

  const pct  = (m, a) => a > 0 ? (m / a * 100).toFixed(1) + '%' : '—';
  const eff  = s => (s.pts + s.trb + s.ast + s.stl + s.blk) - (s.fga - s.fgm) - (s.fta - s.ftm) - s.tov;
  const efg  = s => s.fga > 0 ? ((s.fgm + 0.5 * s.pm3) / s.fga * 100).toFixed(1) + '%' : '—';
  const ts   = s => (s.fga + 0.44 * s.fta) > 0 ? (s.pts / (2 * (s.fga + 0.44 * s.fta)) * 100).toFixed(1) + '%' : '—';
  const cells = s => `
    <td class="td-num" style="font-weight:700;color:var(--text-primary)">${s.pts}</td>
    <td class="td-num">${s.fgm}</td><td class="td-num">${s.fga}</td><td class="td-num">${pct(s.fgm, s.fga)}</td>
    <td class="td-num">${s.pm2}</td><td class="td-num">${s.pa2}</td><td class="td-num">${pct(s.pm2, s.pa2)}</td>
    <td class="td-num">${s.pm3}</td><td class="td-num">${s.pa3}</td><td class="td-num">${pct(s.pm3, s.pa3)}</td>
    <td class="td-num">${s.ftm}</td><td class="td-num">${s.fta}</td><td class="td-num">${pct(s.ftm, s.fta)}</td>
    <td class="td-num">${s.orb}</td><td class="td-num">${s.drb}</td><td class="td-num" style="font-weight:600">${s.trb}</td>
    <td class="td-num">${s.ast}</td>
    <td class="td-num" style="color:var(--accent-danger)">${s.tov}</td>
    <td class="td-num">${s.stl}</td><td class="td-num">${s.blk}</td>
    <td class="td-num" style="color:var(--accent-warning)">${s.pf}</td>
    <td class="td-num" style="font-weight:700;color:${eff(s) >= 0 ? 'var(--accent-success)' : 'var(--accent-danger)'}">${eff(s)}</td>
    <td class="td-num">${efg(s)}</td><td class="td-num">${ts(s)}</td>`;

  content.innerHTML = `
  <div class="card">
    <div class="card-header" style="flex-wrap:wrap;gap:8px">
      <span class="card-title">Player Analytics — ${state.paTeam || 'All Competitions'}</span>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <select class="form-select" onchange="changeAnalyticsCompetition(this.value)" style="width:auto;min-width:200px;font-size:13px">
          ${compKeys.map(k => `<option value="${encodeURIComponent(k)}" ${k === sel ? 'selected' : ''}>${compLabel(k)}</option>`).join('')}
          <option value="${encodeURIComponent('__all__')}" ${sel === '__all__' ? 'selected' : ''}>All Competitions</option>
        </select>
        <select class="form-select" onchange="changeAnalyticsTeam(this.value)" style="width:auto;min-width:170px;font-size:13px">
          <option value="">All Teams</option>
          ${compTeams.map(t => `<option value="${t.replace(/"/g, '&quot;')}" ${state.paTeam === t ? 'selected' : ''}>${t}</option>`).join('')}
        </select>
        <select class="form-select" onchange="changeAnalyticsGender(this.value)" style="width:auto;min-width:120px;font-size:13px">
          <option value="">All Genders</option>
          <option value="Putra" ${state.paGender === 'Putra' ? 'selected' : ''}>Men</option>
          <option value="Putri" ${state.paGender === 'Putri' ? 'selected' : ''}>Women</option>
        </select>
      </div>
    </div>
    <div style="font-size:12px;color:var(--text-muted);margin-bottom:10px">
      ${filteredMatches.length} matches · ${rows.length} players · sorted by jersey number
    </div>
    ${rows.length ? `
    <div class="tbl-wrap"><table class="bs-tbl">
      <thead><tr>
        <th>#</th><th class="col-name">Player</th>
        <th>PTS</th><th>FG M</th><th>FG A</th><th>FG%</th>
        <th>2PT M</th><th>2PT A</th><th>2PT%</th>
        <th>3PT M</th><th>3PT A</th><th>3PT%</th>
        <th>FT M</th><th>FT A</th><th>FT%</th>
        <th>ORB</th><th>DRB</th><th>REB</th>
        <th>AST</th><th>TOV</th><th>STL</th><th>BLK</th><th>PF</th>
        <th>EFF</th><th>EFG %</th><th>TS %</th>
      </tr></thead>
      <tbody>${rows.map(({ p, s }) => `
        <tr>
          <td style="font-weight:700;color:var(--accent-secondary)">${p.number ?? '—'}</td>
          <td class="col-name" style="font-weight:600;white-space:nowrap">${p.name}</td>
          ${cells(s)}
        </tr>`).join('')}
      </tbody>
      <tfoot style="background:var(--bg-elevated)">
        <tr style="font-weight:700;color:var(--accent-primary)">
          <td colspan="2" class="col-name">TEAM TOTAL</td>
          ${cells(teamTot)}
        </tr>
      </tfoot>
    </table></div>` : `<div class="empty-state"><div class="empty-state-title">Belum ada statistik pemain di filter ini</div></div>`}
    <div style="font-size:11px;color:var(--text-muted);margin-top:8px;line-height:1.6">
      Total seluruh pertandingan selesai dalam kompetisi & tim terpilih. —&nbsp;= belum ada percobaan tembakan.<br>
      EFF = (PTS+REB+AST+STL+BLK) − (FG miss + FT miss + TOV) · EFG% = (FGM + 0.5×3PM) / FGA · TS% = PTS / (2 × (FGA + 0.44×FTA))
    </div>
  </div>`;
}


Object.assign(window, {
  changeAnalyticsCompetition,
  changeAnalyticsTeam,
  changeAnalyticsGender,
  renderPlayerAnalytics,
});
export { renderPlayerAnalytics };
