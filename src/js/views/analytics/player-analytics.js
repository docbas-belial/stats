import {
  loadMatchMetaMap,
  filterMatchesByScope,
  aggregatePlayerStats,
  computePlayerDerived,
  createEmptyBox,
  mergeBoxInto,
  fmtMinutesAvg,
  fmtMinutesTotal,
  fmtPctStr,
} from '../../core/match-utils.js';
import { isMixGenderAllowed, normalizeGenderForLevel } from '../../config/constants.js';
import { openPlayerReport, closeModal } from '../../core/ui.js';

// ============================================================
// PLAYER ANALYTICS (Multi-Team)
// ============================================================
let _paViewMode = 'all';

function changePlayerAnalyticsViewMode(mode) {
  _paViewMode = mode;
  renderPlayerAnalytics();
}

async function changePlayerAnalyticsFilter(type, value) {
  if (type === 'year') state.paYear = value;
  if (type === 'comp') state.paCompetition = decodeURIComponent(value);
  if (type === 'level') {
    state.paLevel = value;
    if (value !== 'Club') state.paAgeGroup = '';
    state.paGender = normalizeGenderForLevel(value, state.paGender);
  }
  if (type === 'ageGroup') state.paAgeGroup = value;
  if (type === 'gender') state.paGender = value;
  if (type === 'team') state.paTeam = value;
  await renderPlayerAnalytics();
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
  const minTotal = fmtMinutesTotal(s.minsSum, s.minsGp > 0);
  const minAvg   = fmtMinutesAvg(s.minsSum, s.minsGp);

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
      <div class="modal-footer" style="display:flex;justify-content:space-between;gap:8px">
        <button type="button" class="btn btn-primary" onclick="openPlayerReportFromAnalytics(${idx})">Full Player Report</button>
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Close</button>
      </div>
    </div>
  </div>`;
}

async function renderPlayerAnalytics() {
  const content = document.getElementById('content');
  const [players, matches, rosters, pmsList] = await Promise.all([
    txGetAll('players'),
    txGetAll('matches'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
  ]);
  const done = matches.filter(m => m.status === 'completed' || m.status === 'archived');

  if (!done.length) {
    content.innerHTML = `<div class="empty-state"><div class="empty-state-icon">🏃</div><div class="empty-state-title">No completed matches yet</div></div>`;
    return;
  }

  const { gsMap, metaByMatch } = await loadMatchMetaMap(done, getSetting);
  const pmsMap = Object.fromEntries(pmsList.map(s => [`${s.match_id}_${s.player_id}`, s]));

  const compSet = new Set();
  const yearSet = new Set();
  for (const m of done) {
    const name = metaByMatch[m.id]?.competition || m.competition;
    if (name) compSet.add(name);
    const yr = metaByMatch[m.id]?.year;
    if (yr) yearSet.add(yr);
  }
  const comps = [...compSet].sort((a, b) => a.localeCompare(b));
  const years = [...yearSet].sort((a, b) => b.localeCompare(a));

  if (state.paYear && !yearSet.has(state.paYear)) state.paYear = '';
  if (state.paCompetition && !compSet.has(state.paCompetition)) state.paCompetition = '';

  const scoped = filterMatchesByScope(done, metaByMatch, {
    year: state.paYear,
    competition: state.paCompetition,
    level: state.paLevel,
    ageGroup: state.paAgeGroup,
    gender: state.paGender,
  });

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
              <option value="">U8–U18</option>
              ${BSM_CLUB_AGES.map(a => `<option value="${a}" ${state.paAgeGroup === a ? 'selected' : ''}>${a}</option>`).join('')}
            </select>
          ` : ''}
          <select class="form-select" onchange="changePlayerAnalyticsFilter('gender', this.value)" style="width:auto;min-width:120px;font-size:13px">
            <option value="">All Genders</option>
            <option value="Putra" ${state.paGender === 'Putra' ? 'selected' : ''}>Men</option>
            <option value="Putri" ${state.paGender === 'Putri' ? 'selected' : ''}>Women</option>
            ${isMixGenderAllowed(state.paLevel) ? `<option value="MIX" ${state.paGender === 'MIX' ? 'selected' : ''}>MIX</option>` : ''}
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

  const aggList = aggregatePlayerStats(filteredMatches, {
    gsMap,
    players,
    rosters,
    pmsMap,
    teamFilter: state.paTeam,
  });

  const rows = aggList.map(s => ({ p: { name: s.name, number: s.number }, s }));
  rows.sort((a, b) => {
    const na = (a.p.number == null || a.p.number === '') ? Infinity : Number(a.p.number);
    const nb = (b.p.number == null || b.p.number === '') ? Infinity : Number(b.p.number);
    return na - nb || String(a.p.name).localeCompare(String(b.p.name));
  });

  const totRaw = { gp: filteredMatches.length, minsSum: 0, minsGp: 0, ...createEmptyBox() };
  for (const r of rows) mergeBoxInto(totRaw, r.s);
  const tot = { ...totRaw, ...computePlayerDerived(totRaw) };

  const fmt1 = (v, gpVal) => (gpVal > 0 ? (v / gpVal).toFixed(1) : '0.0');
  const fmtAstTov = s => (s.tov > 0 ? (s.ast / s.tov).toFixed(2) : '—');
  const fmtEffPg = s => (s.gp > 0 ? (s.eff / s.gp).toFixed(1) : '—');
  const fmtEfg = s => (s.efgPctVal != null ? s.efgPctVal.toFixed(1) + '%' : '—');
  const fmtTs = s => (s.tsPctVal != null ? s.tsPctVal.toFixed(1) + '%' : '—');
  const fmtPpp = s => (s.pppVal != null ? s.pppVal.toFixed(2) : '—');

  const mode = _paViewMode;
  const showMinutes = mode === 'all';
  const showShooting = mode === 'all' || mode === 'shooting';
  const showAllAround = mode === 'all' || mode === 'allaround';

  const headerCols = `
    <th>GP</th>
    ${showMinutes ? '<th>MIN Total</th><th>MIN/G</th>' : ''}
    <th>PPG</th>
    ${showShooting ? '<th>2PT%</th><th>3PT%</th><th>FT%</th>' : ''}
    ${showAllAround ? '<th>REB</th><th>APG</th><th>SPG</th><th>BPG</th><th>AST/TOV</th>' : ''}
    ${showShooting ? '<th>eFG%</th><th>TS%</th><th>PPP</th>' : ''}
    ${showAllAround ? '<th>EFF</th>' : ''}`;

  const cells = (s, gpVal) => `
    <td class="td-num">${gpVal}</td>
    ${showMinutes ? `<td class="td-num" style="white-space:nowrap">${fmtMinutesTotal(s.minsSum, s.minsGp > 0)}</td><td class="td-num" style="white-space:nowrap">${fmtMinutesAvg(s.minsSum, s.minsGp)}</td>` : ''}
    <td class="td-num" style="font-weight:700">${fmt1(s.pts, gpVal)}</td>
    ${showShooting ? `
      <td class="td-num">${fmtPctStr(s.pm2, s.pa2)}</td>
      <td class="td-num">${fmtPctStr(s.pm3, s.pa3)}</td>
      <td class="td-num">${fmtPctStr(s.ftm, s.fta)}</td>` : ''}
    ${showAllAround ? `
      <td class="td-num" style="font-weight:600">${s.trb}</td>
      <td class="td-num">${fmt1(s.ast, gpVal)}</td>
      <td class="td-num">${fmt1(s.stl, gpVal)}</td>
      <td class="td-num">${fmt1(s.blk, gpVal)}</td>
      <td class="td-num">${fmtAstTov(s)}</td>` : ''}
    ${showShooting ? `
      <td class="td-num">${fmtEfg(s)}</td>
      <td class="td-num">${fmtTs(s)}</td>
      <td class="td-num" style="font-weight:700;color:var(--accent-primary)">${fmtPpp(s)}</td>` : ''}
    ${showAllAround ? `
      <td class="td-num" style="font-weight:700;color:${s.eff >= 0 ? 'var(--accent-success)' : 'var(--accent-danger)'}">${fmtEffPg(s)}</td>` : ''}`;

  const scopeParts = [state.paYear, state.paCompetition, state.paLevel, state.paAgeGroup, state.paGender === 'Putra' ? 'Men' : state.paGender === 'Putri' ? 'Women' : state.paGender === 'MIX' ? 'MIX' : ''].filter(Boolean);
  window._paCtx = { rows, team: state.paTeam, scopeLabel: scopeParts.join(' · ') };

  content.innerHTML = filterBar + `
  <div class="card">
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:10px">
      <div style="font-size:12px;color:var(--text-muted)">
        ${filteredMatches.length} matches · ${rows.length} players · click a player name for full FIBA box score
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <button type="button" class="btn btn-sm ${mode === 'all' ? 'btn-primary' : 'btn-secondary'}" onclick="changePlayerAnalyticsViewMode('all')">All Stats</button>
        <button type="button" class="btn btn-sm ${mode === 'shooting' ? 'btn-primary' : 'btn-secondary'}" onclick="changePlayerAnalyticsViewMode('shooting')">Shooting &amp; Efficiency</button>
        <button type="button" class="btn btn-sm ${mode === 'allaround' ? 'btn-primary' : 'btn-secondary'}" onclick="changePlayerAnalyticsViewMode('allaround')">All-Around &amp; Defense</button>
      </div>
    </div>
    ${rows.length ? `
    <div class="tbl-wrap"><table class="bs-tbl">
      <thead><tr>
        <th>#</th><th class="col-name">Player</th>
        ${headerCols}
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
  </div>`;
}

function openPlayerReportFromAnalytics(idx) {
  const ctx = window._paCtx;
  const row = ctx?.rows?.[idx];
  if (!row) return;
  closeModal();
  openPlayerReport({
    year: state.paYear,
    competition: state.paCompetition,
    level: state.paLevel,
    ageGroup: state.paAgeGroup,
    gender: state.paGender,
    team: state.paTeam,
    playerName: row.p.name,
    tab: 'detail',
  });
}

Object.assign(window, {
  changePlayerAnalyticsViewMode,
  changePlayerAnalyticsFilter,
  showPlayerAnalyticsFibaModal,
  openPlayerReportFromAnalytics,
  renderPlayerAnalytics,
});
export { renderPlayerAnalytics };
