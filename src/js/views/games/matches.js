import { state } from '../../config/state.js';
import {
  extractMatchYear,
  extractMatchAgeGroup,
  loadMatchMetaMap,
  filterMatchesByScope,
} from '../../core/match-utils.js';
import { isMixGenderAllowed } from '../../config/constants.js';
import { renderHeadToHeadTab } from './matches-h2h.js';
import { renderLeaderboardTab } from './matches-leaderboard.js';

// ============================================================
// MATCHES
// ============================================================
const _matchYear = extractMatchYear;
const _matchAgeGroup = extractMatchAgeGroup;

function _gamesTabBarHtml(activeTab) {
  const tabs = [
    ['matches', 'Matches'],
    ['h2h', 'Head-to-Head'],
    ['leaderboard', 'Competition Leaderboard'],
  ];
  return `<div class="tab-bar" role="tablist">
    ${tabs.map(([id, label]) => `
      <div class="tab ${activeTab === id ? 'active' : ''}" role="tab" aria-selected="${activeTab === id}" onclick="switchGamesTab('${id}')">${label}</div>
    `).join('')}
  </div>`;
}

async function _ensureGamesCtx(matches, gsMap, metaByMatch) {
  if (window._gamesCtx && window._gamesCtx.matches === matches) return window._gamesCtx;
  const [events, players, rosters, pmsList, defaultTeamName] = await Promise.all([
    txGetAll('game_events'),
    txGetAll('players'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
    getSetting('team_name', 'My Team'),
  ]);
  const completed = matches.filter(m => m.status === 'completed' || m.status === 'archived');
  const pmsMap = Object.fromEntries(pmsList.map(s => [`${s.match_id}_${s.player_id}`, s]));
  window._gamesCtx = {
    matches,
    completed,
    gsMap,
    metaByMatch,
    events,
    players,
    rosters,
    pmsMap,
    defaultTeamName,
  };
  return window._gamesCtx;
}

async function switchGamesTab(tabId) {
  state.gamesTab = tabId;
  await renderMatches();
}

async function renderMatches() {
  const content = document.getElementById('content');
  document.getElementById('topbar-actions').innerHTML = `<button class="btn btn-primary" onclick="showNewMatchModal()">+ New Match</button>`;
  const matches = await txGetAll('matches');
  matches.sort((a,b) => new Date(b.date||0) - new Date(a.date||0));

  const { gsMap, metaByMatch } = await loadMatchMetaMap(matches, getSetting);
  window._allMatches = matches;
  window._matchMeta  = metaByMatch;
  window._gamesCtx   = null;

  const activeTab = state.gamesTab || 'matches';
  const tabBar = _gamesTabBarHtml(activeTab);

  if (activeTab === 'h2h' || activeTab === 'leaderboard') {
    const ctx = await _ensureGamesCtx(matches, gsMap, metaByMatch);
    const body = activeTab === 'h2h' ? renderHeadToHeadTab(ctx) : renderLeaderboardTab(ctx);
    content.innerHTML = `${tabBar}<div id="games-tab-content">${body}</div>`;
    return;
  }

  const teamSet = new Set();
  const yearSet = new Set();
  const compSet = new Set();

  for (const m of matches) {
    const yr = metaByMatch[m.id]?.year;
    if (m.home_team) teamSet.add(m.home_team);
    if (m.opponent)  teamSet.add(m.opponent);
    if (yr) yearSet.add(yr);
    if (m.competition) compSet.add(m.competition);
  }

  const teams = [...teamSet].sort((a, b) => a.localeCompare(b));
  const years = [...yearSet].sort((a, b) => b.localeCompare(a));
  const competitions = [...compSet].sort((a, b) => a.localeCompare(b));

  content.innerHTML = `${tabBar}
  <div id="games-tab-content">
  <div class="filter-bar">
    <input class="input-search" id="match-search" placeholder="Search team / competition…" oninput="filterMatches()" style="width:200px">
    <select class="form-select" id="match-year-filter" onchange="filterMatches()" style="width:105px">
      <option value="">All Years</option>
      ${years.map(y => `<option value="${y}">${y}</option>`).join('')}
    </select>
    <select class="form-select" id="match-comp-filter" onchange="filterMatches()" style="width:auto;min-width:175px">
      <option value="">— Select Competition —</option>
      ${competitions.map(c => `<option value="__comp__${c.replace(/"/g, '&quot;')}">${c}</option>`).join('')}
      <option value="regular">Regular Season</option>
      <option value="friendly">Friendly</option>
      <option value="playoff">Playoff</option>
      <option value="tournament">Tournament</option>
    </select>
    <select class="form-select" id="match-level-filter" onchange="onMatchLevelChange()" style="width:auto;min-width:155px">
      <option value="">All Levels</option>
      ${BSM_LEVELS.map(lv => `<option value="${lv}">${lv}</option>`).join('')}
    </select>
    <select class="form-select" id="match-age-filter" onchange="filterMatches()" style="width:auto;min-width:110px;display:none">
      <option value="">All U8–U18</option>
      ${BSM_CLUB_AGES.map(a => `<option value="${a}">${a}</option>`).join('')}
    </select>
    <select class="form-select" id="match-gender-filter" onchange="filterMatches()" style="width:125px">
      <option value="">All Genders</option>
      <option value="Putra">Men</option>
      <option value="Putri">Women</option>
    </select>
    <select class="form-select" id="match-team-filter" onchange="filterMatches()" style="width:auto;min-width:175px">
      <option value="">— Select Team —</option>
      ${teams.map(t => `<option value="${t.replace(/"/g, '&quot;')}">${t}</option>`).join('')}
    </select>
    <select class="form-select" id="match-status-filter" onchange="filterMatches()" style="width:125px">
      <option value="all">All Statuses</option>
      <option value="scheduled">Scheduled</option>
      <option value="live">Live</option>
      <option value="completed">Completed</option>
    </select>
    <select class="form-select" id="match-result-filter" onchange="filterMatches()" style="width:110px">
      <option value="">All Results</option>
      <option value="W">Wins only</option>
      <option value="L">Losses only</option>
    </select>
  </div>
  <div id="match-count-label" style="font-size:12px;color:var(--text-muted);margin-bottom:8px"></div>
  <div class="tbl-wrap" id="matches-table-wrap">
    <div class="empty-state" style="padding:40px 20px;text-align:center">
      <div class="empty-state-icon">🗓️</div>
      <div class="empty-state-title">Select Competition &amp; Team First</div>
      <div style="font-size:13px;color:var(--text-muted);margin-top:4px">Choose a competition and team from the filter above to view matches.</div>
    </div>
  </div>
  </div>`;
}

function _syncMatchMixGenderOption(level) {
  const sel = document.getElementById('match-gender-filter');
  if (!sel || typeof sel.querySelector !== 'function') return;
  const opt = sel.querySelector('option[value="MIX"]');
  if (isMixGenderAllowed(level)) {
    if (!opt && typeof sel.insertAdjacentHTML === 'function') {
      sel.insertAdjacentHTML('beforeend', '<option value="MIX">MIX</option>');
    }
  } else if (opt) {
    const wasMix = sel.value === 'MIX';
    opt.remove();
    if (wasMix) sel.value = '';
  }
}

function onMatchLevelChange() {
  const lv = document.getElementById('match-level-filter')?.value || '';
  const ageEl = document.getElementById('match-age-filter');
  if (ageEl) {
    ageEl.style.display = lv === 'Club' ? '' : 'none';
    if (lv !== 'Club') ageEl.value = '';
  }
  _syncMatchMixGenderOption(lv);
  filterMatches();
}

function updateMatchCountLabel(n) {
  const el = document.getElementById('match-count-label');
  if (el) el.textContent = `Showing ${n} matches`;
}

function renderMatchesTable(matches, metaByMatch = {}, selectedTeam = '') {
  if (!matches.length) return `<div class="empty-state"><div class="empty-state-icon">🗒️</div><div class="empty-state-title">No matches found</div><div>Try adjusting filters or add a new match.</div></div>`;

  return `<table><thead><tr>
    <th>Date</th><th>Matchup</th><th>Competition</th><th>Level</th><th>Score</th><th>Status</th><th>Actions</th>
  </tr></thead>
  <tbody>${matches.map(m => {
    const isAway = Boolean(selectedTeam && m.opponent === selectedTeam && m.home_team !== selectedTeam);
    const myScore  = isAway ? m.away_score : m.home_score;
    const oppScore = isAway ? m.home_score : m.away_score;
    const win  = myScore != null && oppScore != null && myScore > oppScore;
    const loss = myScore != null && oppScore != null && myScore < oppScore;
    const matchup = selectedTeam
      ? `vs ${(isAway ? m.home_team : m.opponent) || '—'}`
      : (m.home_team ? `${m.home_team} vs ${m.opponent || '—'}` : (m.opponent || '—'));
    const meta = metaByMatch[m.id] || {};
    const lvLabel = [meta.level, meta.ageGroup, meta.gender].filter(Boolean).join(' · ') || '—';
    return `<tr>
      <td style="white-space:nowrap">${m.date ? m.date.split('T')[0] : '—'}</td>
      <td style="font-weight:600">${matchup}</td>
      <td class="td-muted">${m.competition || '—'}</td>
      <td class="td-muted" style="font-size:12px">${lvLabel}</td>
      <td>
        <span style="font-weight:700;font-variant-numeric:tabular-nums">${myScore ?? '—'}–${oppScore ?? '—'}</span>
        ${m.status === 'completed' ? `<span class="badge ${win?'badge-green':loss?'badge-red':'badge-gray'}" style="margin-left:4px">${win?'W':loss?'L':'D'}</span>` : ''}
      </td>
      <td><span class="badge ${m.status==='live'?'badge-red':m.status==='completed'?'badge-green':m.status==='scheduled'?'badge-blue':'badge-gray'}">${m.status}</span></td>
      <td>
        <div style="display:flex;gap:3px;flex-wrap:wrap">
          ${m.status === 'scheduled' ? `<button class="btn btn-sm" style="background:rgba(239,68,68,.15);color:#f87171;border:1px solid rgba(239,68,68,.3)" onclick="startLiveMatch('${m.id}')">▶</button>` : ''}
          <button class="btn btn-sm" style="background:rgba(245,158,11,.15);color:#fbbf24;border:1px solid rgba(245,158,11,.3)" onclick="showManualStatsModal('${m.id}')" title="Input Stats">📝</button>
          ${m.status === 'completed' || m.status === 'live' ? `<button class="btn btn-secondary btn-sm" onclick="viewBoxScore('${m.id}')">Box</button>` : ''}
          <button class="btn btn-secondary btn-sm" onclick="showNewMatchModal('${m.id}')">Edit</button>
          <button class="btn btn-danger btn-sm" onclick="deleteMatch('${m.id}','${(m.opponent||'').replace(/'/g,"\\'")}','${m.date?.split('T')[0]||''}')" title="Hapus pertandingan">🗑</button>
        </div>
      </td>
    </tr>`;
  }).join('')}</tbody></table>`;
}

async function filterMatches() {
  const search   = (document.getElementById('match-search')?.value || '').toLowerCase();
  const teamEl   = document.getElementById('match-team-filter');
  let team       = teamEl?.value || '';
  const level    = document.getElementById('match-level-filter')?.value  || '';
  const ageGroup = document.getElementById('match-age-filter')?.value    || '';
  const gender   = document.getElementById('match-gender-filter')?.value || '';
  const year     = document.getElementById('match-year-filter')?.value   || '';
  const status   = document.getElementById('match-status-filter')?.value || 'all';
  const comp     = document.getElementById('match-comp-filter')?.value   || '';
  const result   = document.getElementById('match-result-filter')?.value || '';

  const allMatches = window._allMatches || [];
  const metaMap = window._matchMeta || {};

  // Cascade Team options based on Year, Competition, Level, Age, and Gender
  if (teamEl) {
    const compName = comp.startsWith('__comp__') ? comp.slice(8) : '';
    const catName = comp && !comp.startsWith('__comp__') ? comp : '';
    const scoped = filterMatchesByScope(allMatches, metaMap, {
      year,
      competition: compName,
      category: catName,
      level,
      ageGroup,
      gender,
    });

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

  if (!comp || !team) {
    document.getElementById('matches-table-wrap').innerHTML = `
      <div class="empty-state" style="padding:40px 20px;text-align:center">
        <div class="empty-state-icon">🗓️</div>
        <div class="empty-state-title">Select Competition &amp; Team First</div>
        <div style="font-size:13px;color:var(--text-muted);margin-top:4px">Choose a competition and team from the filter above to view matches.</div>
      </div>`;
    const el = document.getElementById('match-count-label');
    if (el) el.textContent = '';
    return;
  }

  const compName = comp.startsWith('__comp__') ? comp.slice(8) : '';
  const catName = comp && !comp.startsWith('__comp__') ? comp : '';
  let matches = filterMatchesByScope(allMatches, metaMap, {
    search,
    team,
    level,
    ageGroup,
    gender,
    year,
    status,
    competition: compName,
    category: catName,
  });
  if (result === 'W' || result === 'L') {
    matches = matches.filter(m => {
      const isAway = Boolean(team && m.opponent === team && m.home_team !== team);
      const myScore  = isAway ? m.away_score : m.home_score;
      const oppScore = isAway ? m.home_score : m.away_score;
      if (myScore == null || oppScore == null) return false;
      return result === 'W' ? myScore > oppScore : myScore < oppScore;
    });
  }

  document.getElementById('matches-table-wrap').innerHTML = renderMatchesTable(matches, metaMap, team);
  updateMatchCountLabel(matches.length);
}

async function deleteMatch(matchId, opponent, date) {
  if (!confirm(`Hapus pertandingan vs ${opponent} (${date||'?'})?\n\nSemua event, roster, dan statistik pertandingan ini akan ikut terhapus permanen.\n\nLanjut?`)) return;

  // Delete related records
  const [events, rosters] = await Promise.all([
    txGetAll('game_events', 'match_id', matchId),
    txGetAll('match_rosters', 'match_id', matchId),
  ]);
  for (const e of events)  await txDelete('game_events',    e.id);
  for (const r of rosters) await txDelete('match_rosters',  r.id);
  await txDelete('matches', matchId);
  await audit('match', matchId, 'delete', { opponent, date });

  toast(`Match vs ${opponent} dihapus`, 'success');

  // Remove from in-memory list and re-render
  window._allMatches = (window._allMatches || []).filter(m => m.id !== matchId);
  await filterMatches();
}

async function showNewMatchModal(id = null) {
  let m = id ? await txGet('matches', id) : null;
  const seasons = await txGetAll('seasons');
  const currentSeason = seasons.find(s=>s.is_current);
  showModal(`${id?'Edit':'Schedule'} Match`, `
    <div class="form-row">
      <div class="form-group"><label class="form-label">Date & Time</label>
        <input class="form-input" id="m-date" type="datetime-local" value="${m?.date?.slice(0,16)||new Date().toISOString().slice(0,16)}"></div>
      <div class="form-group"><label class="form-label">Opponent *</label>
        <input class="form-input" id="m-opp" value="${m?.opponent||''}" placeholder="Opponent team name"></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Competition</label>
        <input class="form-input" id="m-comp" value="${m?.competition||''}" placeholder="e.g. NBL, Friendly"></div>
      <div class="form-group"><label class="form-label">Season</label>
        <select class="form-select" id="m-season">
          <option value="">No season</option>
          ${seasons.map(s=>`<option value="${s.id}" ${(m?.season_id===s.id||(id==null&&currentSeason?.id===s.id))?'selected':''}>${s.name}</option>`).join('')}
        </select></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Venue</label>
        <input class="form-input" id="m-venue" value="${m?.venue||''}" placeholder="Gym / arena name"></div>
      <div class="form-group"><label class="form-label">Category</label>
        <select class="form-select" id="m-cat">
          <option value="regular" ${m?.category==='regular'?'selected':''}>Regular Season</option>
          <option value="friendly" ${m?.category==='friendly'?'selected':''}>Friendly</option>
          <option value="playoff" ${m?.category==='playoff'?'selected':''}>Playoff</option>
          <option value="tournament" ${m?.category==='tournament'?'selected':''}>Tournament</option>
        </select></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Quarter Duration (min)</label>
        <input class="form-input" id="m-qdur" type="number" value="${m?.quarter_duration||10}" min="5" max="15"></div>
      <div class="form-group"><label class="form-label">Status</label>
        <select class="form-select" id="m-status">
          <option value="scheduled" ${m?.status==='scheduled'||!m?'selected':''}>Scheduled</option>
          <option value="completed" ${m?.status==='completed'?'selected':''}>Completed</option>
        </select></div>
    </div>
    ${m?.status==='completed'||m?.status==='live'?`
    <div class="form-row">
      <div class="form-group"><label class="form-label">Home Score (Us)</label>
        <input class="form-input" id="m-hscore" type="number" value="${m?.home_score??''}"></div>
      <div class="form-group"><label class="form-label">Away Score (Opp)</label>
        <input class="form-input" id="m-ascore" type="number" value="${m?.away_score??''}"></div>
    </div>`:''}
    <div class="form-group"><label class="form-label">Notes</label>
      <textarea class="form-textarea" id="m-notes">${m?.notes||''}</textarea></div>
  `, async () => {
    const opponent = document.getElementById('m-opp').value.trim();
    if (!opponent) { toast('Opponent name required', 'error'); return false; }
    const teamName = await getSetting('team_name','My Team');
    const obj = {
      id: id||uuid(),
      date: document.getElementById('m-date').value||now(),
      home_team: teamName,
      opponent,
      competition: document.getElementById('m-comp').value||null,
      season_id: document.getElementById('m-season').value||null,
      venue: document.getElementById('m-venue').value||null,
      category: document.getElementById('m-cat').value||'regular',
      quarter_duration: parseInt(document.getElementById('m-qdur').value)||10,
      status: document.getElementById('m-status').value||'scheduled',
      home_score: parseInt(document.getElementById('m-hscore')?.value)??null,
      away_score: parseInt(document.getElementById('m-ascore')?.value)??null,
      notes: document.getElementById('m-notes').value||null,
      created_at: m?.created_at||now(),
      updated_at: now(),
    };
    if (isNaN(obj.home_score)) obj.home_score = null;
    if (isNaN(obj.away_score)) obj.away_score = null;
    await txPut('matches', obj);
    await audit('match', obj.id, id?'update':'create', { opponent });
    toast(`Match ${id?'updated':'scheduled'}`, 'success');
    closeModal();
    await renderMatches();
  });
}

async function startLiveMatch(matchId) {
  state.liveMatch = await txGet('matches', matchId);
  if (!state.liveMatch) return;
  state.liveMatch.status = 'live';
  state.liveMatch.current_period = state.liveMatch.current_period||1;
  await txPut('matches', state.liveMatch);
  await navigate('live');
}

async function openBoxScore(matchId) {
  state.selectedMatchId = matchId;
  state.bsView = 'detail';
  await navigate('boxscore');
}
async function viewBoxScore(matchId) { await openBoxScore(matchId); }


Object.assign(window, {
  _matchYear,
  _matchAgeGroup,
  switchGamesTab,
  renderMatches,
  onMatchLevelChange,
  updateMatchCountLabel,
  renderMatchesTable,
  filterMatches,
  deleteMatch,
  showNewMatchModal,
  startLiveMatch,
  openBoxScore,
  viewBoxScore,
});
export { renderMatches };
