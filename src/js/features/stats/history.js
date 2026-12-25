import { loadMatchMetaMap } from '../../shared/utils/match-utils.js';
import { iconClock, iconStats, iconTrash } from '../../shared/ui/icons.js';

// ============================================================
// HISTORY
// ============================================================
async function renderHistory() {
  const content = document.getElementById('content');
  const matches = await txGetAll('matches');
  const sorted  = [...matches].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
  const { metaByMatch } = await loadMatchMetaMap(sorted, getSetting);

  const metaMap = {};
  const compSet = new Set();
  const yearSet = new Set();
  const teamSet = new Set();

  sorted.forEach(m => {
    const meta = metaByMatch[m.id] || {};
    const { year = '', level = '', ageGroup = '', gender = '', competition = '' } = meta;
    metaMap[m.id] = { year, level, ageGroup, gender, competition };
    if (competition || m.competition) compSet.add(competition || m.competition);
    if (year) yearSet.add(year);
    if (m.home_team) teamSet.add(m.home_team);
    if (m.opponent)  teamSet.add(m.opponent);
  });

  const comps = [...compSet].sort((a, b) => a.localeCompare(b));
  const years = [...yearSet].sort((a, b) => b.localeCompare(a));
  const teams = [...teamSet].sort((a, b) => a.localeCompare(b));

  content.innerHTML = `
  <div class="mb-5 grid grid-cols-1 gap-3 rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5 sm:grid-cols-2 lg:grid-cols-4">
    <label class="flex flex-col gap-1"><span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">Search</span><input class="h-9 w-full rounded-lg border border-border-subtle bg-elevated px-3 text-[13px] text-slate-100 placeholder-slate-500 outline-none transition focus:border-brand" id="hist-search" placeholder="Opponent or competition…" oninput="filterHistory()"></label>
    <label class="flex flex-col gap-1"><span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">Year</span><select class="h-9 w-full rounded-lg border border-border-subtle bg-elevated px-3 text-[13px] text-slate-100 outline-none transition focus:border-brand" id="hist-year" onchange="filterHistory()">
      <option value="">All Years</option>
      ${years.map(y => `<option value="${y}">${y}</option>`).join('')}
    </select></label>
    <label class="flex flex-col gap-1"><span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">Competition</span><select class="h-9 w-full rounded-lg border border-border-subtle bg-elevated px-3 text-[13px] text-slate-100 outline-none transition focus:border-brand" id="hist-comp" onchange="filterHistory()">
      <option value="">— Select Competition —</option>
      ${comps.map(c => `<option value="${c.replace(/"/g, '&quot;')}">${c}</option>`).join('')}
    </select></label>
    <label class="flex flex-col gap-1"><span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">Level</span><select class="h-9 w-full rounded-lg border border-border-subtle bg-elevated px-3 text-[13px] text-slate-100 outline-none transition focus:border-brand" id="hist-level" onchange="onHistoryLevelChange()">
      <option value="">All Levels</option>
      ${BSM_LEVELS.map(lv => `<option value="${lv}">${lv}</option>`).join('')}
    </select></label>
    <label id="hist-age-wrap" class="flex flex-col gap-1" style="display:none"><span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">Age Group</span><select class="h-9 w-full rounded-lg border border-border-subtle bg-elevated px-3 text-[13px] text-slate-100 outline-none transition focus:border-brand" id="hist-age" onchange="filterHistory()">
      <option value="">All U8–U18</option>
      ${BSM_CLUB_AGES.map(a => `<option value="${a}">${a}</option>`).join('')}
    </select></label>
    <label class="flex flex-col gap-1"><span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">Team</span><select class="h-9 w-full rounded-lg border border-border-subtle bg-elevated px-3 text-[13px] text-slate-100 outline-none transition focus:border-brand" id="hist-team" onchange="filterHistory()">
      <option value="">— Select Team —</option>
      ${teams.map(t => `<option value="${t.replace(/"/g, '&quot;')}">${t}</option>`).join('')}
    </select></label>
    <label class="flex flex-col gap-1"><span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">Result</span><select class="h-9 w-full rounded-lg border border-border-subtle bg-elevated px-3 text-[13px] text-slate-100 outline-none transition focus:border-brand" id="hist-result" onchange="filterHistory()">
      <option value="">All Results</option>
      <option value="W">Wins</option>
      <option value="L">Losses</option>
    </select></label>
    <label class="flex flex-col gap-1"><span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">Sort</span><select class="h-9 w-full rounded-lg border border-border-subtle bg-elevated px-3 text-[13px] text-slate-100 outline-none transition focus:border-brand" id="hist-sort" onchange="filterHistory()">
      <option value="date-desc">Newest First</option>
      <option value="date-asc">Oldest First</option>
      <option value="score-desc">Highest Score</option>
    </select></label>
  </div>
  <div id="hist-count" class="mb-3 text-xs text-slate-400"></div>
  <div id="history-table" class="overflow-x-auto rounded-2xl border border-border-subtle bg-surface">
    <div class="px-5 py-10 text-center">
      <div class="mx-auto mb-3.5 inline-flex h-12 w-12 items-center justify-center rounded-xl border border-border-subtle bg-elevated text-slate-300">${iconClock(22)}</div>
      <div class="mb-1.5 text-base font-semibold text-slate-100">Select Competition &amp; Team First</div>
      <div class="text-[13px] text-slate-400">Choose a competition and team from the filter above to view game history.</div>
    </div>
  </div>`;

  window._histMatches = sorted;
  window._histMeta    = metaMap;
}

function onHistoryLevelChange() {
  const lv = document.getElementById('hist-level')?.value || '';
  const ageEl = document.getElementById('hist-age');
  const ageWrap = document.getElementById('hist-age-wrap');
  if (ageEl) {
    if (ageWrap) ageWrap.style.display = lv === 'Club' ? '' : 'none';
    if (lv !== 'Club') ageEl.value = '';
  }
  filterHistory();
}

function renderHistoryTable(matches, metaMap = {}, selectedTeam = '') {
  if (!matches.length) return '<div class="px-5 py-10 text-center text-sm font-semibold text-slate-300">No matches found</div>';
  return `<table class="w-full border-collapse text-left text-[13px]"><thead class="bg-elevated text-[11px] font-bold tracking-wider text-slate-400 uppercase"><tr>
    <th class="px-3 py-2.5">Date</th><th class="px-3 py-2.5">Matchup</th><th class="px-3 py-2.5">Competition</th><th class="px-3 py-2.5">Level</th><th class="px-3 py-2.5 text-right">Score</th><th class="px-3 py-2.5">Result</th><th class="px-3 py-2.5">Status</th><th class="px-3 py-2.5">Actions</th>
  </tr></thead><tbody class="divide-y divide-border-subtle">${matches.map(m => {
    const isAway = Boolean(selectedTeam && m.opponent === selectedTeam && m.home_team !== selectedTeam);
    const myScore  = isAway ? m.away_score : m.home_score;
    const oppScore = isAway ? m.home_score : m.away_score;
    const win  = myScore != null && oppScore != null && myScore > oppScore;
    const loss = myScore != null && oppScore != null && myScore < oppScore;
    const matchup = selectedTeam
      ? `vs ${(isAway ? m.home_team : m.opponent) || '—'}`
      : (m.home_team ? `${m.home_team} vs ${m.opponent || '—'}` : (m.opponent || '—'));
    const meta = metaMap[m.id] || {};
    const lvLabel = [meta.level, meta.ageGroup].filter(Boolean).join(' · ') || '—';
    const resultBadge = win
      ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
      : loss
        ? 'border-rose-500/30 bg-rose-500/15 text-rose-300'
        : 'border-slate-600/40 bg-slate-700/30 text-slate-300';
    const statusBadge = m.status === 'live'
      ? 'border-rose-500/30 bg-rose-500/15 text-rose-300'
      : m.status === 'completed'
        ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
        : m.status === 'scheduled'
          ? 'border-blue-500/30 bg-brand/15 text-brand-light'
          : 'border-slate-600/40 bg-slate-700/30 text-slate-300';
    return `<tr class="hover:bg-elevated/50">
      <td class="px-3 py-2.5 whitespace-nowrap text-slate-300">${m.date?.split('T')[0] || '—'}</td>
      <td class="px-3 py-2.5 font-semibold text-slate-100">${matchup}</td>
      <td class="px-3 py-2.5 text-slate-400">${meta.competition || m.competition || '—'}</td>
      <td class="px-3 py-2.5 text-xs text-slate-400">${lvLabel}</td>
      <td class="px-3 py-2.5 text-right font-bold text-slate-100 tabular-nums">${myScore ?? '—'}–${oppScore ?? '—'}</td>
      <td class="px-3 py-2.5">${m.status === 'completed' || m.status === 'archived'
        ? `<span class="inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${resultBadge}">${win ? 'W' : loss ? 'L' : 'D'}</span>` : '—'}</td>
      <td class="px-3 py-2.5"><span class="inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${statusBadge}">${m.status}</span></td>
      <td class="px-3 py-2.5"><div class="flex flex-wrap items-center gap-1">
        <button type="button" class="inline-flex min-h-[28px] cursor-pointer items-center justify-center rounded-md border border-amber-500/30 bg-amber-500/15 px-2 py-1 text-amber-300 transition hover:bg-amber-500/25" onclick="showManualStatsModal('${m.id}')" title="Stats" aria-label="Edit Stats">${iconStats(14)}</button>
        ${m.status === 'completed' || m.status === 'live' ? `<button type="button" class="inline-flex min-h-[28px] cursor-pointer items-center rounded-md border border-border-subtle bg-elevated px-2.5 py-1 text-xs font-semibold text-slate-200 transition hover:border-slate-600 hover:bg-card" onclick="viewBoxScore('${m.id}')">Box</button>` : ''}
        <button type="button" class="inline-flex min-h-[28px] cursor-pointer items-center rounded-md border border-border-subtle bg-elevated px-2.5 py-1 text-xs font-semibold text-slate-200 transition hover:border-slate-600 hover:bg-card" onclick="showNewMatchModal('${m.id}')">Edit</button>
        <button type="button" class="inline-flex min-h-[28px] cursor-pointer items-center justify-center rounded-md border border-rose-500/30 bg-rose-600/20 px-2 py-1 text-rose-300 transition hover:bg-rose-600/30" onclick="deleteMatch('${m.id}','${(m.opponent || '').replace(/'/g, "\\'")}','${m.date?.split('T')[0] || ''}')" title="Delete" aria-label="Delete Match">${iconTrash(14)}</button>
      </div></td>
    </tr>`;
  }).join('')}</tbody></table>`;
}

async function filterHistory() {
  const search   = (document.getElementById('hist-search')?.value || '').toLowerCase();
  const year     = document.getElementById('hist-year')?.value   || '';
  const comp     = document.getElementById('hist-comp')?.value   || '';
  const level    = document.getElementById('hist-level')?.value  || '';
  const ageGroup = document.getElementById('hist-age')?.value    || '';
  const teamEl   = document.getElementById('hist-team');
  let team       = teamEl?.value || '';
  const result   = document.getElementById('hist-result')?.value || '';
  const sort     = document.getElementById('hist-sort')?.value   || 'date-desc';

  const allMatches = window._histMatches || [];
  const metaMap = window._histMeta || {};

  // Cascade Team options based on Year, Competition, Level, and Age
  if (teamEl) {
    let scoped = allMatches;
    if (year)  scoped = scoped.filter(m => (metaMap[m.id]?.year || '') === year);
    if (comp)  scoped = scoped.filter(m => (metaMap[m.id]?.competition || m.competition) === comp);
    if (level) scoped = scoped.filter(m => (metaMap[m.id]?.level || '') === level);
    if (level === 'Club' && ageGroup) scoped = scoped.filter(m => (metaMap[m.id]?.ageGroup || '') === ageGroup);

    const tSet = new Set();
    for (const m of scoped) {
      if (m.home_team) tSet.add(m.home_team);
      if (m.opponent)  tSet.add(m.opponent);
    }
    const scopedTeams = [...tSet].sort((a, b) => a.localeCompare(b));
    if (team && !tSet.has(team)) team = '';
    teamEl.innerHTML = `<option value="">— Select Team —</option>` +
      scopedTeams.map(t => `<option value="${t.replace(/"/g, '&quot;')}" ${team === t ? 'selected' : ''}>${t}</option>`).join('');
  }

  const countEl = document.getElementById('hist-count');
  if (!comp || !team) {
    document.getElementById('history-table').innerHTML = `
      <div class="px-5 py-10 text-center">
        <div class="mx-auto mb-3.5 inline-flex h-12 w-12 items-center justify-center rounded-xl border border-border-subtle bg-elevated text-slate-300">${iconClock(22)}</div>
        <div class="mb-1.5 text-base font-semibold text-slate-100">Select Competition &amp; Team First</div>
        <div class="text-[13px] text-slate-400">Choose a competition and team from the filter above to view game history.</div>
      </div>`;
    if (countEl) countEl.textContent = '';
    return;
  }

  let matches = allMatches;
  if (search) matches = matches.filter(m =>
    (m.home_team || '').toLowerCase().includes(search) ||
    (m.opponent || '').toLowerCase().includes(search) ||
    (metaMap[m.id]?.competition || m.competition || '').toLowerCase().includes(search));
  if (year)  matches = matches.filter(m => (metaMap[m.id]?.year || '') === year);
  if (comp)  matches = matches.filter(m => (metaMap[m.id]?.competition || m.competition) === comp);
  if (level) matches = matches.filter(m => (metaMap[m.id]?.level || '') === level);
  if (level === 'Club' && ageGroup) matches = matches.filter(m => (metaMap[m.id]?.ageGroup || '') === ageGroup);
  if (team)  matches = matches.filter(m => m.home_team === team || m.opponent === team);
  if (result === 'W' || result === 'L') {
    matches = matches.filter(m => {
      const isAway = Boolean(team && m.opponent === team && m.home_team !== team);
      const myScore  = isAway ? m.away_score : m.home_score;
      const oppScore = isAway ? m.home_score : m.away_score;
      if (myScore == null || oppScore == null) return false;
      return result === 'W' ? myScore > oppScore : myScore < oppScore;
    });
  }

  if (sort === 'date-asc')        matches = [...matches].sort((a, b) => new Date(a.date || 0) - new Date(b.date || 0));
  else if (sort === 'date-desc')  matches = [...matches].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
  else if (sort === 'score-desc') matches = [...matches].sort((a, b) => (b.home_score || 0) - (a.home_score || 0));

  document.getElementById('history-table').innerHTML = renderHistoryTable(matches, metaMap, team);
  if (countEl) countEl.textContent = `${matches.length} matches`;
}

Object.assign(window, {
  renderHistory,
  renderHistoryTable,
  onHistoryLevelChange,
  filterHistory,
});
export { renderHistory };
