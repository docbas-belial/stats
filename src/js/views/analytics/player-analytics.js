// ============================================================
// PLAYER ANALYTICS (Multi-Team)
// ============================================================
async function changePlayerAnalyticsFilter(type, value) {
  if (type === 'year') state.paYear = value;
  if (type === 'comp') state.paCompetition = decodeURIComponent(value);
  if (type === 'level') {
    state.paLevel = value;
    if (value !== 'Club') state.paAgeGroup = '';
  }
  if (type === 'ageGroup') state.paAgeGroup = value;
  if (type === 'gender') state.paGender = value;
  if (type === 'team') state.paTeam = value;
  await renderPlayerAnalytics();
}

function _paFmtMinutes(minsSum, gp) {
  if (!gp) return '—';
  const totalSec = Math.round((minsSum / gp) * 60);
  const mm = Math.floor(totalSec / 60);
  const ss = totalSec % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

function _paFmtTotalMinutes(minsSum, hasAny) {
  if (!hasAny) return '—';
  const totalSec = Math.round(minsSum * 60);
  const mm = Math.floor(totalSec / 60);
  const ss = totalSec % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

function showPlayerAnalyticsFibaModal(idx) {
  const ctx = window._paCtx;
  if (!ctx || !ctx.rows[idx]) return;
  const { p, s } = ctx.rows[idx];
  const gp = s.gp || 0;

  const pct = (m, a) => a > 0 ? (m / a * 100).toFixed(1) + '%' : '—';
  const avg = v => gp > 0 ? (v / gp).toFixed(1) : '0.0';
  const eff = (s.pts + s.trb + s.ast + s.stl + s.blk) - (s.fga - s.fgm) - (s.fta - s.ftm) - s.tov;
  const efg = s.fga > 0 ? ((s.fgm + 0.5 * s.pm3) / s.fga * 100).toFixed(1) + '%' : '—';
  const ts  = (s.fga + 0.44 * s.fta) > 0 ? (s.pts / (2 * (s.fga + 0.44 * s.fta)) * 100).toFixed(1) + '%' : '—';
  const poss = s.fga + 0.44 * s.fta + s.tov;
  const ppp = poss > 0 ? (s.pts / poss).toFixed(2) : '—';
  const minTotal = _paFmtTotalMinutes(s.minsSum, s.minsGp > 0);
  const minAvg   = _paFmtMinutes(s.minsSum, s.minsGp);

  const bodyHtml = `
    <div style="font-size:12px;color:var(--text-muted);margin-bottom:12px">
      ${ctx.team ? `<strong>${escapeHtml(ctx.team)}</strong> · ` : ''}${gp} ${gp === 1 ? 'game' : 'games'}${ctx.scopeLabel ? ' · ' + escapeHtml(ctx.scopeLabel) : ''}
    </div>

    <div style="display:grid;grid-template-columns:repeat(6,1fr);gap:1px;background:var(--border);border-radius:8px;overflow:hidden;margin-bottom:14px">
      ${[
        ['MIN', minAvg],
        ['PTS', avg(s.pts)],
        ['REB', avg(s.trb)],
        ['AST', avg(s.ast)],
        ['STL', avg(s.stl)],
        ['EFF', gp > 0 ? (eff / gp).toFixed(1) : '—'],
      ].map(([k, v]) => `
        <div style="background:var(--bg-elevated);padding:8px 6px;text-align:center">
          <div style="font-size:16px;font-weight:800;color:var(--accent-primary);font-variant-numeric:tabular-nums">${v}</div>
          <div style="font-size:10px;color:var(--text-muted);text-transform:uppercase;letter-spacing:.05em">${k}</div>
        </div>`).join('')}
    </div>

    <div class="tbl-wrap" style="margin-bottom:12px">
      <table class="bs-tbl">
        <thead>
          <tr>
            <th>Split</th>
            <th>MIN</th>
            <th>PTS</th>
            <th>FGM/A</th><th>FG%</th>
            <th>2PM/A</th><th>2P%</th>
            <th>3PM/A</th><th>3P%</th>
            <th>FTM/A</th><th>FT%</th>
            <th>OREB</th><th>DREB</th><th>REB</th>
            <th>AST</th><th>TOV</th><th>STL</th><th>BLK</th><th>PF</th>
            <th>EFF</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style="font-weight:700;white-space:nowrap">Total (${gp} GP)</td>
            <td class="td-num" style="font-variant-numeric:tabular-nums">${minTotal}</td>
            <td class="td-num" style="font-weight:700;color:var(--text-primary)">${s.pts}</td>
            <td class="td-num">${s.fgm}/${s.fga}</td><td class="td-num">${pct(s.fgm, s.fga)}</td>
            <td class="td-num">${s.pm2}/${s.pa2}</td><td class="td-num">${pct(s.pm2, s.pa2)}</td>
            <td class="td-num">${s.pm3}/${s.pa3}</td><td class="td-num">${pct(s.pm3, s.pa3)}</td>
            <td class="td-num">${s.ftm}/${s.fta}</td><td class="td-num">${pct(s.ftm, s.fta)}</td>
            <td class="td-num">${s.orb}</td><td class="td-num">${s.drb}</td><td class="td-num" style="font-weight:600">${s.trb}</td>
            <td class="td-num">${s.ast}</td>
            <td class="td-num" style="color:var(--accent-danger)">${s.tov}</td>
            <td class="td-num">${s.stl}</td><td class="td-num">${s.blk}</td>
            <td class="td-num" style="color:var(--accent-warning)">${s.pf}</td>
            <td class="td-num" style="font-weight:700;color:${eff >= 0 ? 'var(--accent-success)' : 'var(--accent-danger)'}">${eff}</td>
          </tr>
          <tr>
            <td style="font-weight:600;white-space:nowrap;color:var(--text-muted)">Per Game</td>
            <td class="td-num" style="font-variant-numeric:tabular-nums">${minAvg}</td>
            <td class="td-num" style="font-weight:700">${avg(s.pts)}</td>
            <td class="td-num">${avg(s.fgm)}/${avg(s.fga)}</td><td class="td-num">${pct(s.fgm, s.fga)}</td>
            <td class="td-num">${avg(s.pm2)}/${avg(s.pa2)}</td><td class="td-num">${pct(s.pm2, s.pa2)}</td>
            <td class="td-num">${avg(s.pm3)}/${avg(s.pa3)}</td><td class="td-num">${pct(s.pm3, s.pa3)}</td>
            <td class="td-num">${avg(s.ftm)}/${avg(s.fta)}</td><td class="td-num">${pct(s.ftm, s.fta)}</td>
            <td class="td-num">${avg(s.orb)}</td><td class="td-num">${avg(s.drb)}</td><td class="td-num">${avg(s.trb)}</td>
            <td class="td-num">${avg(s.ast)}</td>
            <td class="td-num">${avg(s.tov)}</td>
            <td class="td-num">${avg(s.stl)}</td><td class="td-num">${avg(s.blk)}</td>
            <td class="td-num">${avg(s.pf)}</td>
            <td class="td-num" style="font-weight:700">${gp > 0 ? (eff / gp).toFixed(1) : '—'}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div style="display:flex;gap:16px;flex-wrap:wrap;font-size:12px;color:var(--text-muted)">
      <span><strong>eFG%:</strong> ${efg}</span>
      <span><strong>TS%:</strong> ${ts}</span>
      <span><strong>PPP:</strong> ${ppp}</span>
    </div>`;

  const root = document.getElementById('modal-root');
  root.innerHTML = `
  <div class="modal-overlay" onclick="if(event.target===this)closeModal()">
    <div class="modal" style="max-width:960px;width:95vw">
      <div class="modal-header">
        <div>
          <div class="modal-title">${p.number != null && p.number !== '' ? '#' + p.number + ' ' : ''}${escapeHtml(p.name)} — FIBA Box Score</div>
        </div>
        <button class="modal-close" onclick="closeModal()">✕</button>
      </div>
      <div>${bodyHtml}</div>
      <div class="modal-footer">
        <button class="btn btn-secondary" onclick="closeModal()">Close</button>
      </div>
    </div>
  </div>`;
}

async function renderPlayerAnalytics() {
  const content = document.getElementById('content');
  const [players, events, matches, rosters, pmsList] = await Promise.all([
    txGetAll('players'),
    txGetAll('game_events'),
    txGetAll('matches'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
  ]);
  const done = matches.filter(m => m.status === 'completed' || m.status === 'archived');

  if (!done.length) {
    content.innerHTML = `<div class="empty-state"><div class="empty-state-icon">🏃</div><div class="empty-state-title">No completed matches yet</div></div>`;
    return;
  }

  const gsEntries = await Promise.all(done.map(m => getSetting(`gs_match_${m.id}`, null)));
  const gsMap = Object.fromEntries(done.map((m, idx) => [m.id, gsEntries[idx]]));
  const pmsMap = Object.fromEntries(pmsList.map(s => [`${s.match_id}_${s.player_id}`, s]));

  const genderByMatch = Object.fromEntries(done.map((m, i) => [m.id, gsEntries[i]?.gender || '']));
  const levelByMatch  = Object.fromEntries(done.map((m, i) => [m.id, gsEntries[i]?.level || m.level || '']));
  const ageByMatch    = Object.fromEntries(done.map((m, i) => [m.id, gsEntries[i]?.ageGroup || m.ageGroup || '']));
  const yearByMatch   = Object.fromEntries(done.map((m, i) => [m.id, gsEntries[i]?.year ? String(gsEntries[i].year) : (m.date && /^\d{4}/.test(m.date) ? m.date.slice(0, 4) : '')]));

  const compSet = new Set();
  const yearSet = new Set();
  for (const m of done) {
    if (m.competition) compSet.add(m.competition);
    if (yearByMatch[m.id]) yearSet.add(yearByMatch[m.id]);
  }
  const comps = [...compSet].sort((a, b) => a.localeCompare(b));
  const years = [...yearSet].sort((a, b) => b.localeCompare(a));

  if (state.paYear && !yearSet.has(state.paYear)) state.paYear = '';
  if (state.paCompetition && !compSet.has(state.paCompetition)) state.paCompetition = '';

  let scoped = done;
  if (state.paYear) scoped = scoped.filter(m => yearByMatch[m.id] === state.paYear);
  if (state.paCompetition) scoped = scoped.filter(m => m.competition === state.paCompetition);
  if (state.paLevel) scoped = scoped.filter(m => levelByMatch[m.id] === state.paLevel);
  if (state.paLevel === 'Club' && state.paAgeGroup) scoped = scoped.filter(m => ageByMatch[m.id] === state.paAgeGroup);
  if (state.paGender) scoped = scoped.filter(m => genderByMatch[m.id] === state.paGender);

  const teamSet = new Set();
  for (const m of scoped) {
    if (m.home_team) teamSet.add(m.home_team);
    if (m.opponent) teamSet.add(m.opponent);
  }
  const compTeams = [...teamSet].sort((a, b) => a.localeCompare(b));
  if (state.paTeam && !teamSet.has(state.paTeam)) {
    state.paTeam = '';
  }

  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');

  const filterBar = `
    <div class="card" style="margin-bottom:16px">
      <div class="card-header" style="flex-wrap:wrap;gap:8px;margin-bottom:0">
        <span class="card-title">Player Analytics${state.paTeam ? ' — ' + esc(state.paTeam) : ''}</span>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <select class="form-select" onchange="changePlayerAnalyticsFilter('year', this.value)" style="width:auto;min-width:100px;font-size:13px">
            <option value="">All Years</option>
            ${years.map(y => `<option value="${y}" ${state.paYear === y ? 'selected' : ''}>${y}</option>`).join('')}
          </select>
          <select class="form-select" onchange="changePlayerAnalyticsFilter('comp', this.value)" style="width:auto;min-width:170px;font-size:13px">
            <option value="">All Competitions</option>
            ${comps.map(c => `<option value="${encodeURIComponent(c)}" ${state.paCompetition === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
          </select>
          <select class="form-select" onchange="changePlayerAnalyticsFilter('level', this.value)" style="width:auto;min-width:150px;font-size:13px">
            <option value="">All Levels</option>
            ${BSM_LEVELS.map(lv => `<option value="${lv}" ${state.paLevel === lv ? 'selected' : ''}>${lv}</option>`).join('')}
          </select>
          ${state.paLevel === 'Club' ? `
            <select class="form-select" onchange="changePlayerAnalyticsFilter('ageGroup', this.value)" style="width:auto;min-width:105px;font-size:13px">
              <option value="">U12–U18</option>
              ${BSM_CLUB_AGES.map(a => `<option value="${a}" ${state.paAgeGroup === a ? 'selected' : ''}>${a}</option>`).join('')}
            </select>
          ` : ''}
          <select class="form-select" onchange="changePlayerAnalyticsFilter('gender', this.value)" style="width:auto;min-width:120px;font-size:13px">
            <option value="">All Genders</option>
            <option value="Putra" ${state.paGender === 'Putra' ? 'selected' : ''}>Men</option>
            <option value="Putri" ${state.paGender === 'Putri' ? 'selected' : ''}>Women</option>
          </select>
          <select class="form-select" onchange="changePlayerAnalyticsFilter('team', this.value)" style="width:auto;min-width:175px;font-size:13px">
            <option value="" ${!state.paTeam ? 'selected' : ''}>— Select Team —</option>
            ${compTeams.map(t => `<option value="${t.replace(/"/g, '&quot;')}" ${state.paTeam === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}
          </select>
        </div>
      </div>
    </div>`;

  if (!state.paTeam) {
    content.innerHTML = filterBar + `
      <div class="card empty-state" style="padding:40px 20px;text-align:center">
        <div class="empty-state-icon">🏃</div>
        <div class="empty-state-title">Select a Team First</div>
        <div style="font-size:13px;color:var(--text-muted);margin-top:4px">Choose a team from the filter above to view player analytics.</div>
      </div>`;
    return;
  }

  const filteredMatches = scoped.filter(m => m.home_team === state.paTeam || m.opponent === state.paTeam);

  // Agregasi statistik per pemain
  const aggMap = new Map();
  const emptyAgg = (name, number) => ({
    name,
    number: number ?? null,
    gp: 0,
    minsSum: 0,
    minsGp: 0,
    pts:0, fgm:0, fga:0, pm2:0, pa2:0, pm3:0, pa3:0, ftm:0, fta:0,
    orb:0, drb:0, trb:0, ast:0, tov:0, stl:0, blk:0, pf:0,
  });
  const addStats = (key, name, number, s, countGame = true) => {
    if (!aggMap.has(key)) aggMap.set(key, emptyAgg(name, number));
    const t = aggMap.get(key);
    if (t.number == null && number != null) t.number = number;
    if (countGame) t.gp += 1;
    if (s.minutes != null && !isNaN(Number(s.minutes))) {
      t.minsSum += Number(s.minutes);
      t.minsGp += 1;
    } else if (s.minsSum) {
      t.minsSum += s.minsSum;
      t.minsGp += s.minsGp || 0;
    }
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
    const targetIsAway = m.opponent === state.paTeam && m.home_team !== state.paTeam;
    const targetIsHome = m.home_team === state.paTeam;

    if (gs && (gs.homeBox?.length || gs.awayBox?.length)) {
      if (targetIsHome && gs.homeBox?.length) {
        for (const hp of gs.homeBox) addStats(hp.name.trim().toLowerCase(), hp.name.trim(), hp.number, hp);
      } else if (targetIsAway && gs.awayBox?.length) {
        for (const ap of gs.awayBox) addStats(ap.name.trim().toLowerCase(), ap.name.trim(), ap.number, ap);
      }
    } else {
      const side = targetIsAway ? 'away' : 'home';
      const matchEvents = events.filter(e => !e.voided && e.match_id === m.id && e.team === side);
      const playedIds = new Set(matchEvents.map(e => e.player_id).filter(Boolean));
      if (side === 'home') {
        for (const r of rosters) if (r.match_id === m.id) playedIds.add(r.player_id);
      }
      for (const pid of playedIds) {
        const p = players.find(pl => pl.id === pid);
        if (!p) continue;
        const pms = pmsMap[`${m.id}_${pid}`];
        addStats(p.id, p.name, p.number, { ...calcBoxScore(matchEvents, pid), minutes: pms?.minutes ?? null });
      }
    }
  }

  const rows = [...aggMap.values()].map(s => ({ p: { name: s.name, number: s.number }, s }));
  rows.sort((a, b) => {
    const na = (a.p.number == null || a.p.number === '') ? Infinity : Number(a.p.number);
    const nb = (b.p.number == null || b.p.number === '') ? Infinity : Number(b.p.number);
    return na - nb || String(a.p.name).localeCompare(String(b.p.name));
  });

  const teamTot = emptyAgg('TEAM TOTAL', null);
  for (const r of rows) addStats('__total__', 'TEAM TOTAL', null, r.s, false);
  const tot = aggMap.get('__total__') || teamTot;

  const pct = (m, a) => a > 0 ? (m / a * 100).toFixed(1) + '%' : '—';
  const efg = s => s.fga > 0 ? ((s.fgm + 0.5 * s.pm3) / s.fga * 100).toFixed(1) + '%' : '—';
  const ts  = s => (s.fga + 0.44 * s.fta) > 0 ? (s.pts / (2 * (s.fga + 0.44 * s.fta)) * 100).toFixed(1) + '%' : '—';
  const ppp = s => {
    const poss = s.fga + 0.44 * s.fta + s.tov;
    return poss > 0 ? (s.pts / poss).toFixed(2) : '—';
  };

  const cells = (s, gpVal) => `
    <td class="td-num">${gpVal}</td>
    <td class="td-num">${pct(s.pm2, s.pa2)}</td>
    <td class="td-num">${pct(s.pm3, s.pa3)}</td>
    <td class="td-num">${pct(s.ftm, s.fta)}</td>
    <td class="td-num" style="font-weight:600">${s.trb}</td>
    <td class="td-num">${efg(s)}</td>
    <td class="td-num">${ts(s)}</td>
    <td class="td-num" style="font-weight:700;color:var(--accent-primary)">${ppp(s)}</td>`;

  const scopeParts = [state.paYear, state.paCompetition, state.paLevel, state.paAgeGroup, state.paGender === 'Putra' ? 'Men' : state.paGender === 'Putri' ? 'Women' : ''].filter(Boolean);
  window._paCtx = { rows, team: state.paTeam, scopeLabel: scopeParts.join(' · ') };

  content.innerHTML = filterBar + `
  <div class="card">
    <div style="font-size:12px;color:var(--text-muted);margin-bottom:10px">
      ${filteredMatches.length} matches · ${rows.length} players · click a player name for full FIBA box score
    </div>
    ${rows.length ? `
    <div class="tbl-wrap"><table class="bs-tbl">
      <thead><tr>
        <th>#</th><th class="col-name">Player</th>
        <th>GP</th><th>2PT%</th><th>3PT%</th><th>FT%</th><th>REB</th><th>eFG%</th><th>TS%</th><th>PPP</th>
      </tr></thead>
      <tbody>${rows.map(({ p, s }, idx) => `
        <tr>
          <td style="font-weight:700;color:var(--accent-secondary)">${p.number ?? '—'}</td>
          <td class="col-name" style="font-weight:600;white-space:nowrap">
            <button type="button" onclick="showPlayerAnalyticsFibaModal(${idx})" style="background:none;border:none;padding:0;color:var(--accent-primary-text);font:inherit;font-weight:600;cursor:pointer;text-align:left;text-decoration:underline;text-decoration-color:rgba(96,165,250,.35);text-underline-offset:3px">${esc(p.name)}</button>
          </td>
          ${cells(s, s.gp)}
        </tr>`).join('')}
      </tbody>
      <tfoot style="background:var(--bg-elevated)">
        <tr style="font-weight:700;color:var(--accent-primary)">
          <td colspan="2" class="col-name">TEAM TOTAL</td>
          ${cells(tot, filteredMatches.length)}
        </tr>
      </tfoot>
    </table></div>` : `<div class="empty-state"><div class="empty-state-title">No player stats found for the selected filters</div></div>`}
    <div style="font-size:11px;color:var(--text-muted);margin-top:8px;line-height:1.6">
      eFG% = (FGM + 0.5×3PM) / FGA · TS% = PTS / (2 × (FGA + 0.44×FTA)) · PPP = PTS / (FGA + 0.44×FTA + TOV)
    </div>
  </div>`;
}

Object.assign(window, {
  changePlayerAnalyticsFilter,
  showPlayerAnalyticsFibaModal,
  renderPlayerAnalytics,
});
export { renderPlayerAnalytics };
