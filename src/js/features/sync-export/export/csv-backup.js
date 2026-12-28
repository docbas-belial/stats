import { aggregatePlayerStats, loadMatchMetaMap } from '../../../../shared/utils/match-utils.js';
import { iconDownload, iconStats } from '../../../../shared/ui/icons.js';

export function renderBackupTabHtml(data, seasons) {
  return `
    <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
      <div class="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
        <div class="mb-4 flex items-center justify-between gap-2">
          <span class="text-sm font-bold text-slate-100">Backup &amp; Data Export</span>
        </div>
        <div class="flex flex-col gap-2">
          <button type="button" class="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-2 rounded-lg border border-border-subtle bg-elevated px-4 py-2 text-[13px] font-semibold text-slate-100 transition hover:border-slate-600 hover:bg-card" onclick="exportAllJSON()">${iconDownload(14)}<span>Full Database Export (JSON)</span><span class="ml-1 text-[11px] font-normal text-slate-400">0 events, ${data.allMatches.length} matches</span></button>
          <button type="button" class="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-2 rounded-lg border border-border-subtle bg-elevated px-4 py-2 text-[13px] font-semibold text-slate-100 transition hover:border-slate-600 hover:bg-card" onclick="exportPlayersCSV()">${iconStats(14)}<span>Players CSV</span></button>
          <button type="button" class="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-2 rounded-lg border border-border-subtle bg-elevated px-4 py-2 text-[13px] font-semibold text-slate-100 transition hover:border-slate-600 hover:bg-card" onclick="exportMatchesCSV()">${iconStats(14)}<span>Matches CSV</span></button>
          <button type="button" class="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-2 rounded-lg border border-border-subtle bg-elevated px-4 py-2 text-[13px] font-semibold text-slate-100 transition hover:border-slate-600 hover:bg-card" onclick="exportEventsCSV()">${iconStats(14)}<span>Events CSV</span></button>
          <button type="button" class="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-2 rounded-lg border border-border-subtle bg-elevated px-4 py-2 text-[13px] font-semibold text-slate-100 transition hover:border-slate-600 hover:bg-card" onclick="exportSeasonStatsCSV()">${iconStats(14)}<span>Season Player Stats CSV</span></button>
        </div>
      </div>
      <div class="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
        <div class="mb-4 flex items-center justify-between gap-2">
          <span class="text-sm font-bold text-slate-100">Database Summary</span>
        </div>
        <div class="flex flex-col gap-2.5 text-[13px] text-slate-300">
          <div class="flex items-center justify-between"><span>Matches</span><b class="text-slate-100 tabular-nums">${data.allMatches.length}</b></div>
          <div class="flex items-center justify-between"><span>Players</span><b class="text-slate-100 tabular-nums">${data.players.length}</b></div>
          <div class="flex items-center justify-between"><span>Game Events</span><b class="text-slate-100 tabular-nums">0</b></div>
          <div class="flex items-center justify-between"><span>Seasons</span><b class="text-slate-100 tabular-nums">${seasons.length}</b></div>
        </div>
      </div>
    </div>`;
}

export function downloadFile(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportAllJSON() {
  const data = {};
  for (const store of Object.keys(STORES)) {
    data[store] = await txGetAll(store);
  }
  const manifest = {
    export_version: '1.0',
    app_version: '1.0.0',
    schema_version: SCHEMA_VERSION,
    exported_at: now(),
    match_count: data.matches?.length || 0,
    player_count: data.players?.length || 0,
    event_count: 0,
  };
  const json = JSON.stringify({ manifest, data }, null, 2);
  downloadFile(`bsm_full_export_${new Date().toISOString().split('T')[0]}.json`, json, 'application/json');
  toast('Full export downloaded', 'success');
}

export async function exportPlayersCSV() {
  const players = await txGetAll('players');
  const rows = [['ID', 'Name', 'Number', 'Position', 'Height', 'DOB', 'Hand', 'Status', 'Notes']];
  for (const p of players) rows.push([p.id, p.name, p.number ?? '', p.position || '', p.height || '', p.dob || '', p.dominant_hand || '', p.status, p.notes || '']);
  downloadFile('players.csv', rows.map(r => r.join(',')).join('\n'), 'text/csv');
  toast('Players CSV exported', 'success');
}

export async function exportMatchesCSV() {
  const matches = await txGetAll('matches');
  const rows = [['ID', 'Date', 'Opponent', 'Competition', 'Season', 'Venue', 'Category', 'Status', 'Home Score', 'Away Score']];
  for (const m of matches) rows.push([m.id, m.date || '', m.opponent || '', m.competition || '', m.season_id || '', m.venue || '', m.category || '', m.status, m.home_score ?? '', m.away_score ?? '']);
  downloadFile('matches.csv', rows.map(r => r.join(',')).join('\n'), 'text/csv');
  toast('Matches CSV exported', 'success');
}

export async function exportEventsCSV() {
  downloadFile('events.csv', '', 'text/csv');
  toast('Events CSV not available - game_events feature removed', 'info');
}

export async function exportSeasonStatsCSV() {
  const [matches, players, rosters, pmsList] = await Promise.all([
    txGetAll('matches'),
    txGetAll('players'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
  ]);
  const completed = matches.filter(m => m.status === 'completed' || m.status === 'archived');
  const { gsMap } = await loadMatchMetaMap(completed, getSetting);
  const pmsMap = Object.fromEntries(pmsList.map(s => [`${s.match_id}_${s.player_id}`, s]));
  const agg = aggregatePlayerStats(completed, { gsMap, players, rosters, pmsMap });
  const byName = new Map(agg.map(a => [String(a.name || '').trim().toLowerCase(), a]));
  const rows = [['ID', 'Name', 'Number', 'Position', 'GP', 'PTS', 'FGM', 'FGA', 'FG%', '2PM', '2PA', '3PM', '3PA', '3P%', 'FTM', 'FTA', 'FT%', 'ORB', 'DRB', 'REB', 'AST', 'STL', 'BLK', 'TOV', 'PF']];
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
  downloadFile('season_stats.csv', rows.map(r => r.join(',')).join('\n'), 'text/csv');
  toast('Season stats CSV exported', 'success');
}
