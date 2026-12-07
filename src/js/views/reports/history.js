// ============================================================
// HISTORY
// ============================================================
function _histInferYear(m, gs) {
  if (gs?.year) return String(gs.year);
  if (m.date && /^\d{4}/.test(m.date)) return m.date.slice(0, 4);
  return '';
}

async function renderHistory() {
  const content = document.getElementById('content');
  const matches = await txGetAll('matches');
  const sorted  = [...matches].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
  const gsEntries = await Promise.all(sorted.map(m => getSetting(`gs_match_${m.id}`, null)));

  const metaMap = {};
  const compSet = new Set();
  const yearSet = new Set();
  const teamSet = new Set();

  sorted.forEach((m, i) => {
    const gs = gsEntries[i];
    const year = _histInferYear(m, gs);
    const level = gs?.level || m.level || '';
    const ageGroup = gs?.ageGroup || m.ageGroup || '';
    const gender = gs?.gender || '';
    metaMap[m.id] = { year, level, ageGroup, gender };
    if (m.competition) compSet.add(m.competition);
    if (year) yearSet.add(year);
    if (m.home_team) teamSet.add(m.home_team);
    if (m.opponent)  teamSet.add(m.opponent);
  });

  const comps = [...compSet].sort((a, b) => a.localeCompare(b));
  const years = [...yearSet].sort((a, b) => b.localeCompare(a));
  const teams = [...teamSet].sort((a, b) => a.localeCompare(b));

  content.innerHTML = `
  <div class="filter-bar">
    <input class="input-search" id="hist-search" placeholder="Search opponent / competition…" oninput="filterHistory()" style="width:200px">
    <select class="form-select" id="hist-year" onchange="filterHistory()" style="width:105px">
      <option value="">All Years</option>
      ${years.map(y => `<option value="${y}">${y}</option>`).join('')}
    </select>
    <select class="form-select" id="hist-comp" onchange="filterHistory()" style="width:auto;min-width:175px">
      <option value="">— Select Competition —</option>
      ${comps.map(c => `<option value="${c.replace(/"/g, '&quot;')}">${c}</option>`).join('')}
    </select>
    <select class="form-select" id="hist-level" onchange="onHistoryLevelChange()" style="width:auto;min-width:155px">
      <option value="">All Levels</option>
      ${BSM_LEVELS.map(lv => `<option value="${lv}">${lv}</option>`).join('')}
    </select>
    <select class="form-select" id="hist-age" onchange="filterHistory()" style="width:auto;min-width:110px;display:none">
      <option value="">All U12–U18</option>
      ${BSM_CLUB_AGES.map(a => `<option value="${a}">${a}</option>`).join('')}
    </select>
    <select class="form-select" id="hist-team" onchange="filterHistory()" style="width:auto;min-width:175px">
      <option value="">— Select Team —</option>
      ${teams.map(t => `<option value="${t.replace(/"/g, '&quot;')}">${t}</option>`).join('')}
    </select>
    <select class="form-select" id="hist-result" onchange="filterHistory()" style="width:110px">
      <option value="">All Results</option>
      <option value="W">Wins</option>
      <option value="L">Losses</option>
    </select>
    <select class="form-select" id="hist-sort" onchange="filterHistory()" style="width:140px">
      <option value="date-desc">Newest First</option>
      <option value="date-asc">Oldest First</option>
      <option value="score-desc">Highest Score</option>
    </select>
  </div>
  <div id="hist-count" style="font-size:12px;color:var(--text-muted);margin-bottom:8px"></div>
  <div id="history-table" class="tbl-wrap">
    <div class="empty-state" style="padding:40px 20px;text-align:center">
      <div class="empty-state-icon">🕒</div>
      <div class="empty-state-title">Select Competition &amp; Team First</div>
      <div style="font-size:13px;color:var(--text-muted);margin-top:4px">Choose a competition and team from the filter above to view game history.</div>
    </div>
  </div>`;

  window._histMatches = sorted;
  window._histMeta    = metaMap;
}

function onHistoryLevelChange() {
  const lv = document.getElementById('hist-level')?.value || '';
  const ageEl = document.getElementById('hist-age');
  if (ageEl) {
    ageEl.style.display = lv === 'Club' ? '' : 'none';
    if (lv !== 'Club') ageEl.value = '';
  }
  filterHistory();
}

function renderHistoryTable(matches, metaMap = {}, selectedTeam = '') {
  if (!matches.length) return '<div class="empty-state"><div class="empty-state-title">No matches found</div></div>';
  return `<table><thead><tr>
    <th>Date</th><th>Matchup</th><th>Competition</th><th>Level</th><th>Score</th><th>Result</th><th>Status</th><th>Actions</th>
  </tr></thead><tbody>${matches.map(m => {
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
    return `<tr>
      <td style="white-space:nowrap">${m.date?.split('T')[0] || '—'}</td>
      <td style="font-weight:600">${matchup}</td>
      <td class="td-muted">${m.competition || '—'}</td>
      <td class="td-muted" style="font-size:12px">${lvLabel}</td>
      <td class="td-num" style="font-weight:700">${myScore ?? '—'}–${oppScore ?? '—'}</td>
      <td>${m.status === 'completed' || m.status === 'archived'
        ? `<span class="badge ${win ? 'badge-green' : loss ? 'badge-red' : 'badge-gray'}">${win ? 'W' : loss ? 'L' : 'D'}</span>` : '—'}</td>
      <td><span class="badge ${m.status === 'live' ? 'badge-red' : m.status === 'completed' ? 'badge-green' : m.status === 'scheduled' ? 'badge-blue' : 'badge-gray'}">${m.status}</span></td>
      <td><div style="display:flex;gap:3px;flex-wrap:wrap">
        <button class="btn btn-sm" style="background:rgba(245,158,11,.15);color:#fbbf24;border:1px solid rgba(245,158,11,.3)" onclick="showManualStatsModal('${m.id}')" title="Stats">📝</button>
        ${m.status === 'completed' || m.status === 'live' ? `<button class="btn btn-secondary btn-sm" onclick="viewBoxScore('${m.id}')">Box</button>` : ''}
        <button class="btn btn-secondary btn-sm" onclick="showNewMatchModal('${m.id}')">Edit</button>
        <button class="btn btn-danger btn-sm" onclick="deleteMatch('${m.id}','${(m.opponent || '').replace(/'/g, "\\'")}','${m.date?.split('T')[0] || ''}')" title="Delete">🗑</button>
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
    if (comp)  scoped = scoped.filter(m => m.competition === comp);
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
      <div class="empty-state" style="padding:40px 20px;text-align:center">
        <div class="empty-state-icon">🕒</div>
        <div class="empty-state-title">Select Competition &amp; Team First</div>
        <div style="font-size:13px;color:var(--text-muted);margin-top:4px">Choose a competition and team from the filter above to view game history.</div>
      </div>`;
    if (countEl) countEl.textContent = '';
    return;
  }

  let matches = allMatches;
  if (search) matches = matches.filter(m =>
    (m.home_team || '').toLowerCase().includes(search) ||
    (m.opponent || '').toLowerCase().includes(search) ||
    (m.competition || '').toLowerCase().includes(search));
  if (year)  matches = matches.filter(m => (metaMap[m.id]?.year || '') === year);
  if (comp)  matches = matches.filter(m => m.competition === comp);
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
