import { aggregatePlayerStats } from '../../core/match-utils.js';

// ============================================================
// REPORTS & EXPORT
// ============================================================
async function renderReports() {
  const content = document.getElementById('content');
  const [matches, players, seasons] = await Promise.all([
    txGetAll('matches'), txGetAll('players'), txGetAll('seasons')
  ]);
  
  content.innerHTML = `
  <div class="grid-2">
    <div class="card">
      <div class="card-header"><span class="card-title">Export Data</span></div>
      <div style="display:flex;flex-direction:column;gap:8px">
        <button class="btn btn-secondary" onclick="exportAllJSON()">
          📦 Full Database Export (JSON)
          <span style="font-size:11px;color:var(--text-muted);margin-left:4px">0 events, ${matches.length} matches</span>
        </button>
        <button class="btn btn-secondary" onclick="exportPlayersCSV()">📊 Players CSV</button>
        <button class="btn btn-secondary" onclick="exportMatchesCSV()">📊 Matches CSV</button>
        <button class="btn btn-secondary" onclick="exportEventsCSV()">📊 Events CSV</button>
        <button class="btn btn-secondary" onclick="exportSeasonStatsCSV()">📊 Season Player Stats CSV</button>
      </div>
    </div>
    <div class="card">
      <div class="card-header"><span class="card-title">Database Summary</span></div>
      <div style="display:flex;flex-direction:column;gap:8px;font-size:13px">
        <div style="display:flex;justify-content:space-between"><span class="text-muted">Matches</span><span style="font-weight:600">${matches.length}</span></div>
        <div style="display:flex;justify-content:space-between"><span class="text-muted">Completed</span><span style="font-weight:600">${matches.filter(m=>m.status==='completed').length}</span></div>
        <div style="display:flex;justify-content:space-between"><span class="text-muted">Players</span><span style="font-weight:600">${players.length}</span></div>
        <div style="display:flex;justify-content:space-between"><span class="text-muted">Game Events</span><span style="font-weight:600">0</span></div>
        <div style="display:flex;justify-content:space-between"><span class="text-muted">Voided Events</span><span style="font-weight:600">0</span></div>
        <div style="display:flex;justify-content:space-between"><span class="text-muted">Seasons</span><span style="font-weight:600">${seasons.length}</span></div>
      </div>
    </div>
  </div>`;
}

async function exportAllJSON() {
  const data = {};
  for (const store of Object.keys(STORES)) {
    data[store] = await txGetAll(store);
  }
  const manifest = {
    export_version: '1.0',
    app_version: '1.0.0',
    schema_version: SCHEMA_VERSION,
    exported_at: now(),
    match_count: data.matches?.length||0,
    player_count: data.players?.length||0,
    // event_count removed to reflect reduced database usage
    event_count: 0,
  };
  const json = JSON.stringify({ manifest, data }, null, 2);
  downloadFile(`bsm_full_export_${new Date().toISOString().split('T')[0]}.json`, json, 'application/json');
  toast('Full export downloaded', 'success');
}

async function exportPlayersCSV() {
  const players = await txGetAll('players');
  const rows = [['ID','Name','Number','Position','Height','DOB','Hand','Status','Notes']];
  for (const p of players) rows.push([p.id,p.name,p.number??'',p.position||'',p.height||'',p.dob||'',p.dominant_hand||'',p.status,p.notes||'']);
  downloadFile('players.csv', rows.map(r=>r.join(',')).join('\n'), 'text/csv');
  toast('Players CSV exported', 'success');
}

async function exportMatchesCSV() {
  const matches = await txGetAll('matches');
  const rows = [['ID','Date','Opponent','Competition','Season','Venue','Category','Status','Home Score','Away Score']];
  for (const m of matches) rows.push([m.id,m.date||'',m.opponent||'',m.competition||'',m.season_id||'',m.venue||'',m.category||'',m.status,m.home_score??'',m.away_score??'']);
  downloadFile('matches.csv', rows.map(r=>r.join(',')).join('\n'), 'text/csv');
  toast('Matches CSV exported', 'success');
}

async function exportEventsCSV() {
  // game_events data no longer stored - derive from match scores instead
  downloadFile('events.csv', '', 'text/csv');
  toast('Events CSV not available - game_events feature removed', 'info');
}

async function exportSeasonStatsCSV() {
  const [matches, players, rosters, pmsList] = await Promise.all([
    txGetAll('matches'), txGetAll('players'), txGetAll('match_rosters'), txGetAll('player_match_stats'),
  ]);
  const completed = matches.filter(m => m.status === 'completed' || m.status === 'archived');
  const gsEntries = await Promise.all(completed.map(m => getSetting(`gs_match_${m.id}`, null)));
  const gsMap = Object.fromEntries(completed.map((m, i) => [m.id, gsEntries[i]]));
  const pmsMap = Object.fromEntries(pmsList.map(s => [`${s.match_id}_${s.player_id}`, s]));
  const agg = aggregatePlayerStats(completed, { gsMap, players, rosters, pmsMap });
  const byName = new Map(agg.map(a => [String(a.name || '').trim().toLowerCase(), a]));
  const rows = [['ID','Name','Number','Position','GP','PTS','FGM','FGA','FG%','2PM','2PA','3PM','3PA','3P%','FTM','FTA','FT%','ORB','DRB','REB','AST','STL','BLK','TOV','PF']];
  for (const p of players) {
    const s = byName.get(String(p.name || '').trim().toLowerCase()) || {};
    const gp = s.gp || 0;
    rows.push([
      p.id, p.name, p.number ?? '', p.position || '', gp,
      s.pts || 0, s.fgm || 0, s.fga || 0, s.fgPctVal != null ? s.fgPctVal.toFixed(1) : '',
      s.pm2 || 0, s.pa2 || 0, s.pm3 || 0, s.pa3 || 0, s.p3PctVal != null ? s.p3PctVal.toFixed(1) : '',
      s.ftm || 0, s.fta || 0, s.ftPctVal != null ? s.ftPctVal.toFixed(1) : '',
      s.orb || 0, s.drb || 0, s.trb || 0,
      s.ast || 0, s.stl || 0, s.blk || 0, s.tov || 0, s.pf || 0,
    ]);
  }
  downloadFile('season_stats.csv', rows.map(r=>r.join(',')).join('\n'), 'text/csv');
  toast('Season stats CSV exported', 'success');
}

function downloadFile(filename, content, type) {
  const blob = new Blob([content], {type});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click();
  document.body.removeChild(a);
  setTimeout(()=>URL.revokeObjectURL(url), 1000);
}


Object.assign(window, {
  renderReports,
  exportAllJSON,
  exportPlayersCSV,
  exportMatchesCSV,
  exportEventsCSV,
  exportSeasonStatsCSV,
  downloadFile,
});
export { renderReports };
