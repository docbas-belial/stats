import { loadMatchMetaMap, filterMatchesByScope, aggregateTeamMatches } from '../../core/match-utils.js';
import { isMixGenderAllowed, normalizeGenderForLevel } from '../../config/constants.js';
import { escapeHtml } from '../../core/ui.js';
import { buildTeamLineupData } from '../../services/team-lineup.js';

let _taTab = 'metrics'; // 'metrics' | 'lineup'

function changeTeamAnalyticsTab(tab) {
  _taTab = tab;
  renderAnalytics();
}

// ============================================================
// ANALYTICS (Multi-Team)
// ============================================================
async function changeTeamAnalyticsFilter(type, value) {
  if (type === 'comp') state.taCompetition = decodeURIComponent(value);
  if (type === 'level') {
    state.taLevel = value;
    if (value !== 'Club') state.taAgeGroup = '';
    state.taGender = normalizeGenderForLevel(value, state.taGender);
  }
  if (type === 'ageGroup') state.taAgeGroup = value;
  if (type === 'year') state.taYear = value;
  if (type === 'team') state.taTeam = value;
  if (type === 'gender') state.taGender = value;
  await renderAnalytics();
}

async function renderAnalytics() {
  const content = document.getElementById('content');
  const [matches, players, rosters, pmsList, defaultTeamName] = await Promise.all([
    txGetAll('matches'),
    txGetAll('players'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
    getSetting('team_name', 'My Team'),
  ]);
  const completed = matches.filter(m => m.status === 'completed' || m.status === 'archived');
  // Note: game_events removed; all metrics computed from matches + player_match_stats below

  if (!completed.length) {
    content.innerHTML = `<div class="empty-state"><div class="empty-state-icon">📈</div><div class="empty-state-title">No completed matches</div></div>`;
    return;
  }

  // List of competitions & year from all completed matches
  const compSet = new Set();
  for (const m of completed) {
    if (m.competition) compSet.add(m.competition);
  }
  const comps = [...compSet].sort();

  const { gsMap, metaByMatch } = await loadMatchMetaMap(completed, getSetting);
  const years = [...new Set(Object.values(metaByMatch).map(m => m.year).filter(Boolean))].sort((a, b) => b.localeCompare(a));

  // Scope dulu sebelum membangun daftar Team agar opsi Team sesuai filter Level / Year / Comp / Gender
  const scoped = filterMatchesByScope(completed, metaByMatch, {
    competition: state.taCompetition,
    level: state.taLevel,
    ageGroup: state.taAgeGroup,
    year: state.taYear,
    gender: state.taGender,
  });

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

  const gp = filtered.length;
  let wins = 0;
  let losses = 0;

  // Compute match views from scores
  const teamMatchViews = filtered.map(m => {
    const myScore = m.home_team === state.taTeam ? m.home_score : m.away_score;
    const oppScore = m.home_team === state.taTeam ? m.away_score : m.home_score;
    if (myScore != null && oppScore != null) {
      if (myScore > oppScore) wins++; else if (myScore < oppScore) losses++;
    }
    const isAwayTarget = Boolean(state.taTeam && m.opponent === state.taTeam && m.home_team !== state.taTeam);
    return {
      m,
      myScore,
      oppScore,
      mySide: isAwayTarget ? 'away' : 'home',
      oppSide: isAwayTarget ? 'home' : 'away',
      oppLabel: isAwayTarget ? (m.home_team || 'My Team') : (m.opponent || 'Opponent'),
    };
  });
  const pmsMap = Object.fromEntries(pmsList.map(s => [`${s.match_id}_${s.player_id}`, s]));
  const lineupData = (readyToShow && filtered.length && _taTab === 'lineup')
    ? buildTeamLineupData({
        matches: filtered,
        teamName: state.taTeam,
        gsMap,
        players,
        rosters,
        pmsMap,
      })
    : null;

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
            <option value="">U8–U18</option>
            ${BSM_CLUB_AGES.map(a => `<option value="${a}" ${state.taAgeGroup === a ? 'selected' : ''}>${a}</option>`).join('')}
          </select>
        ` : ''}
        <select class="form-select" onchange="changeTeamAnalyticsFilter('gender', this.value)" style="width:auto;min-width:120px;font-size:13px">
          <option value="">All Genders</option>
          <option value="Putra" ${state.taGender === 'Putra' ? 'selected' : ''}>Men</option>
          <option value="Putri" ${state.taGender === 'Putri' ? 'selected' : ''}>Women</option>
          ${isMixGenderAllowed(state.taLevel) ? `<option value="MIX" ${state.taGender === 'MIX' ? 'selected' : ''}>MIX</option>` : ''}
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
  <div style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap">
    <button type="button" class="btn btn-sm ${_taTab === 'metrics' ? 'btn-primary' : 'btn-secondary'}" onclick="changeTeamAnalyticsTab('metrics')">Team Metrics</button>
    <button type="button" class="btn btn-sm ${_taTab === 'lineup' ? 'btn-primary' : 'btn-secondary'}" onclick="changeTeamAnalyticsTab('lineup')">Lineup &amp; Best 5</button>
  </div>
  ${_taTab === 'lineup' ? renderTeamLineupSection(lineupData, state.taTeam) : `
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
  </div>`}`}`;
}

function renderTop5Column(title, list, scoreKey, accentColor, subFn) {
  const maxVal = Math.max(1, ...list.map(p => Math.abs(p[scoreKey] || 0)));
  return `
    <div class="card">
      <div class="card-header"><span class="card-title">${title}</span></div>
      <div style="display:flex;flex-direction:column;gap:10px">
        ${list.map((p, idx) => {
          const val = p[scoreKey] ?? 0;
          const pct = Math.max(8, Math.min(100, (Math.max(0, val) / maxVal) * 100));
          return `
            <div>
              <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:4px">
                <div style="min-width:0;display:flex;align-items:baseline;gap:6px">
                  <span style="font-size:13px;font-weight:900;color:${accentColor}">${idx + 1}</span>
                  <span style="font-size:13px;font-weight:800;color:var(--text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(p.name)}</span>
                  ${p.number != null ? `<span style="font-size:11px;color:var(--text-muted)">#${p.number}</span>` : ''}
                </div>
                <span style="font-size:14px;font-weight:900;color:${accentColor};font-variant-numeric:tabular-nums">${val.toFixed(1)}</span>
              </div>
              <div style="height:5px;background:var(--bg-elevated);border-radius:3px;overflow:hidden;margin-bottom:3px">
                <div style="width:${pct.toFixed(1)}%;height:100%;background:${accentColor};border-radius:3px"></div>
              </div>
              <div style="font-size:10.5px;color:var(--text-muted)">${subFn(p)}</div>
            </div>`;
        }).join('')}
      </div>
    </div>`;
}

function renderCourtDiagram(starting5, balance) {
  const coords = {
    PG: [150, 44],
    SG: [56, 108],
    SF: [244, 108],
    PF: [84, 178],
    C: [216, 178],
  };
  const offTotal = Math.max(1, balance.offAvg + balance.defAvg);
  const offPct = (balance.offAvg / offTotal) * 100;
  return `
    <div class="card" style="display:flex;flex-direction:column;justify-content:space-between;gap:12px">
      <div class="card-header" style="margin-bottom:0"><span class="card-title">Starting 5 · Balance</span></div>
      <svg viewBox="0 0 300 225" style="width:100%;max-width:340px;margin:0 auto;display:block;background:rgba(15,23,42,0.55);border:1px solid var(--border);border-radius:10px">
        <!-- Half-court lines -->
        <rect x="14" y="10" width="272" height="205" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="1.5"/>
        <path d="M 48 215 A 106 106 0 0 1 252 215" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="1.5"/>
        <rect x="108" y="128" width="84" height="87" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="1.5"/>
        <circle cx="150" cy="128" r="32" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="1.5"/>
        ${starting5.map(({ slot, player }) => {
          const [cx, cy] = coords[slot] || [150, 110];
          const numText = player?.number != null ? String(player.number) : slot;
          const shortName = player ? String(player.name).split(' ').slice(-1)[0].slice(0, 11) : '—';
          return `
            <g>
              <circle cx="${cx}" cy="${cy}" r="16" fill="var(--accent-primary)" stroke="#fff" stroke-width="1.5"/>
              <text x="${cx}" y="${cy + 4.5}" text-anchor="middle" fill="#fff" font-size="11.5" font-weight="900">${escapeHtml(numText)}</text>
              <text x="${cx}" y="${cy + 29}" text-anchor="middle" fill="var(--text-primary)" font-size="9.5" font-weight="800">${escapeHtml(shortName)}</text>
              <text x="${cx}" y="${cy + 39}" text-anchor="middle" fill="var(--text-muted)" font-size="8">${slot}</text>
            </g>`;
        }).join('')}
      </svg>
      <div style="display:flex;flex-direction:column;gap:6px;font-size:12px">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <span style="color:var(--text-muted);font-weight:700">OFFENSE AVG</span>
          <strong style="color:var(--accent-primary-text)">${balance.offAvg}</strong>
        </div>
        <div style="height:7px;background:var(--bg-elevated);border-radius:4px;overflow:hidden;display:flex">
          <div style="width:${offPct.toFixed(1)}%;background:var(--accent-primary)"></div>
          <div style="width:${(100 - offPct).toFixed(1)}%;background:var(--accent-success)"></div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center">
          <span style="color:var(--text-muted);font-weight:700">DEFENSE AVG</span>
          <strong style="color:var(--accent-success-text)">${balance.defAvg}</strong>
        </div>
      </div>
    </div>`;
}

function renderTeamLineupSection(data, teamName) {
  if (!data) {
    return `<div class="card empty-state"><div class="empty-state-title">No player lineup data available for ${escapeHtml(teamName)}</div></div>`;
  }
  return `
    <div style="font-size:12px;color:var(--text-muted);margin-bottom:12px">
      Normalized <strong>${data.basisLabel}</strong> · ${data.playerCount} qualified players
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:14px;margin-bottom:16px">
      ${renderTop5Column('Top 5 Offense', data.topOffense, 'offScore', 'var(--accent-primary-text)', p => `${p.pts20} PTS · ${p.ast20} AST · ${p.fgPctVal != null ? p.fgPctVal.toFixed(0) + '% FG' : '—'}`)}
      ${renderTop5Column('Top 5 Defense', data.topDefense, 'defScore', 'var(--accent-success-text)', p => `${p.stl20} STL · ${p.blk20} BLK · ${p.reb20} REB`)}
      ${renderTop5Column('Top 5 Overall', data.topOverall, 'ovrScore', 'var(--accent-warning)', p => `EFF ${p.eff} total · ${p.gp} GP`)}
    </div>

    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(290px,1fr));gap:16px">
      <div style="display:flex;flex-direction:column;gap:14px">
        <div class="card">
          <div class="card-header"><span class="card-title">Main Defense Lineup</span></div>
          <div style="display:flex;flex-direction:column;gap:6px">
            ${data.mainDefense.map(p => `
              <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 10px;background:var(--bg-elevated);border-radius:7px;font-size:12.5px">
                <span><strong>${p.number != null ? `#${p.number} ` : ''}</strong>${escapeHtml(p.name)}</span>
                <span style="font-size:11px;color:var(--accent-success-text);font-weight:700">${escapeHtml(p.position || '—')} · ${p.defScore}</span>
              </div>`).join('')}
          </div>
        </div>
        <div class="card">
          <div class="card-header"><span class="card-title">Main Offense Lineup</span></div>
          <div style="display:flex;flex-direction:column;gap:6px">
            ${data.mainOffense.map(p => `
              <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 10px;background:var(--bg-elevated);border-radius:7px;font-size:12.5px">
                <span><strong>${p.number != null ? `#${p.number} ` : ''}</strong>${escapeHtml(p.name)}</span>
                <span style="font-size:11px;color:var(--accent-primary-text);font-weight:700">${escapeHtml(p.position || '—')} · ${p.offScore}</span>
              </div>`).join('')}
          </div>
        </div>
      </div>
      ${renderCourtDiagram(data.starting5, data.balance)}
    </div>`;
}


Object.assign(window, {
  changeTeamAnalyticsFilter,
  changeTeamAnalyticsTab,
  renderAnalytics,
});
export { renderAnalytics };
