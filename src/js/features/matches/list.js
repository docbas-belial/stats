import { canWriteData } from '../../../app/auth.js';
import { filterMatchesByScope } from '../../../shared/utils/match-utils.js';
import { iconCalendar, iconPlay, iconStats, iconTrash } from '../../../shared/ui/icons.js';
import { UI_FIELD_CLS, uiBadge, uiButton, uiEmptyState } from '../../../shared/ui/ui.js';
import {
  MATCH_PAGE_SIZE,
  _matchUi,
  _esc,
  _genderLabel,
  getGamesScope,
  _scopeFilterArgs,
  _SEG_ACTIVE_CLS,
  _SEG_INACTIVE_CLS,
  _segBtnClass,
  _renderScopePromptCard,
  _hasActiveScope,
} from './scope.js';

function _renderMatchesTabShell(allMatches, metaByMatch) {
  const scope = getGamesScope();
  const scoped = filterMatchesByScope(allMatches, metaByMatch, _scopeFilterArgs(scope));
  const tSet = new Set();
  for (const m of scoped) {
    if (m.home_team) tSet.add(m.home_team);
    if (m.opponent) tSet.add(m.opponent);
  }
  const teams = [...tSet].sort((a, b) => a.localeCompare(b));
  if (_matchUi.team && !tSet.has(_matchUi.team)) _matchUi.team = '';

  const resultPills = [
    ['', 'All'],
    ['W', 'W'],
    ['L', 'L'],
  ];

  return `
    <section class="rounded-2xl border border-border-subtle bg-card p-4 sm:p-5">
      <div class="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Search</span>
          <input class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="match-search" value="${_esc(_matchUi.search)}" placeholder="Team or competition…" oninput="filterMatches()">
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-brand-light">Team</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="match-team-filter" onchange="filterMatches()">
            <option value="">All Teams</option>
            ${teams.map(t => `<option value="${_esc(t)}" ${_matchUi.team === t ? 'selected' : ''}>${_esc(t)}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Status</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="match-status-filter" onchange="filterMatches()">
            <option value="all" ${_matchUi.status === 'all' ? 'selected' : ''}>All Statuses</option>
            <option value="scheduled" ${_matchUi.status === 'scheduled' ? 'selected' : ''}>Scheduled</option>
            <option value="live" ${_matchUi.status === 'live' ? 'selected' : ''}>Live</option>
            <option value="completed" ${_matchUi.status === 'completed' ? 'selected' : ''}>Completed</option>
          </select>
        </label>
        <div class="flex flex-col gap-1.5 ${_matchUi.team ? '' : 'hidden'}" id="match-result-col">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Result</span>
          <div class="inline-flex h-9 items-center gap-0.5 rounded-[10px] border border-border-subtle bg-elevated/85 p-0.5" id="match-result-filter-wrap" role="group" aria-label="Result Filter">
            ${resultPills.map(([val, label]) => `
              <button type="button" class="${_segBtnClass(_matchUi.result === val)}" data-result-pill="${val}" onclick="setMatchResultFilter('${val}')">${label}</button>
            `).join('')}
          </div>
        </div>
      </div>
      <div id="match-count-label" class="mt-2 min-h-4 text-right text-xs text-slate-400"></div>
    </section>
    <div id="matches-summary-strip"></div>
    <div class="overflow-x-auto overflow-hidden rounded-2xl border border-border-subtle bg-surface" id="matches-table-wrap"></div>`;
}

function _syncResultPillClasses(val) {
  if (!document.querySelectorAll) return;
  document.querySelectorAll('[data-result-pill]').forEach(btn => {
    const active = btn.getAttribute('data-result-pill') === val;
    btn.classList.remove(..._SEG_ACTIVE_CLS, ..._SEG_INACTIVE_CLS);
    btn.classList.add(...(active ? _SEG_ACTIVE_CLS : _SEG_INACTIVE_CLS));
  });
}

function setMatchResultFilter(val) {
  _matchUi.result = val;
  _syncResultPillClasses(val);
  filterMatches();
}

function updateMatchCountLabel(n, total = null) {
  const el = document.getElementById('match-count-label');
  if (!el) return;
  if (total != null && total > n) {
    el.textContent = `Showing latest ${n} of ${total} matches`;
  } else {
    el.textContent = `Showing ${n} ${n === 1 ? 'match' : 'matches'}`;
  }
}

function _renderSummaryStrip(matches, selectedTeam) {
  const scored = matches.filter(m => m.home_score != null && m.away_score != null && (m.status === 'completed' || m.status === 'archived'));
  if (!scored.length) return '';
  let wins = 0;
  let losses = 0;
  let ptsFor = 0;
  let ptsOpp = 0;
  for (const m of scored) {
    const isAway = Boolean(selectedTeam && m.opponent === selectedTeam && m.home_team !== selectedTeam);
    const my = Number(isAway ? m.away_score : m.home_score);
    const opp = Number(isAway ? m.home_score : m.away_score);
    if (!Number.isFinite(my) || !Number.isFinite(opp)) continue;
    ptsFor += my;
    ptsOpp += opp;
    if (my > opp) wins++;
    else if (my < opp) losses++;
  }
  const gp = scored.length;
  const winPct = wins + losses > 0 ? ((wins / (wins + losses)) * 100).toFixed(1) : '0.0';
  const avgFor = (ptsFor / gp).toFixed(1);
  const avgOpp = (ptsOpp / gp).toFixed(1);
  const diffVal = (ptsFor - ptsOpp) / gp;
  const diffStr = `${diffVal >= 0 ? '+' : ''}${diffVal.toFixed(1)}`;
  const diffColor = diffVal > 0 ? 'text-emerald-400' : diffVal < 0 ? 'text-red-400' : 'text-slate-100';

  return `<div class="grid grid-cols-2 gap-3 md:grid-cols-4">
    <div class="rounded-[10px] border border-border-subtle bg-card px-[18px] py-4 shadow-sm">
      <div class="mb-2 text-[11px] font-semibold uppercase tracking-[0.05em] text-slate-400">Record (W–L)</div>
      <div class="text-[28px] font-extrabold leading-[1.1] tabular-nums text-blue-400">${wins}–${losses}</div>
      <div class="mt-0.5 text-[11px] text-slate-400">${winPct}% win rate · ${gp} GP</div>
    </div>
    <div class="rounded-[10px] border border-border-subtle bg-card px-[18px] py-4 shadow-sm">
      <div class="mb-2 text-[11px] font-semibold uppercase tracking-[0.05em] text-slate-400">Avg PTS</div>
      <div class="text-[28px] font-extrabold leading-[1.1] tabular-nums text-slate-100">${avgFor}</div>
      <div class="mt-0.5 text-[11px] text-slate-400">${ptsFor} total</div>
    </div>
    <div class="rounded-[10px] border border-border-subtle bg-card px-[18px] py-4 shadow-sm">
      <div class="mb-2 text-[11px] font-semibold uppercase tracking-[0.05em] text-slate-400">Avg OPP PTS</div>
      <div class="text-[28px] font-extrabold leading-[1.1] tabular-nums text-slate-100">${avgOpp}</div>
      <div class="mt-0.5 text-[11px] text-slate-400">${ptsOpp} total</div>
    </div>
    <div class="rounded-[10px] border border-border-subtle bg-card px-[18px] py-4 shadow-sm">
      <div class="mb-2 text-[11px] font-semibold uppercase tracking-[0.05em] text-slate-400">Point Diff +/-</div>
      <div class="text-[28px] font-extrabold leading-[1.1] tabular-nums ${diffColor}">${diffStr}</div>
      <div class="mt-0.5 text-[11px] text-slate-400">per game</div>
    </div>
  </div>`;
}

function renderMatchesTable(matches, metaByMatch = {}, selectedTeam = '') {
  if (!matches.length) {
    return uiEmptyState({
      icon: iconCalendar(22),
      title: 'No matches found',
      description: 'Try adjusting filters or add a new match.',
    });
  }

  const thCls = 'px-2.5 py-2 text-[11px] sm:px-3.5 sm:py-2.5';
  const tdCls = 'px-2.5 py-2 text-[13px] sm:px-3.5 sm:py-2.5';
  const limit = _matchUi.limit || MATCH_PAGE_SIZE;
  const visible = matches.slice(0, limit);
  const remaining = matches.length - visible.length;

  return `<table><thead><tr>
    <th class="${thCls}">Date</th><th class="${thCls}">Matchup</th><th class="${thCls}">Competition</th><th class="${thCls}">Level</th><th class="${thCls}">Score</th><th class="${thCls}">Status</th><th class="${thCls}">Actions</th>
  </tr></thead>
  <tbody>${visible.map(m => {
    const isAway = Boolean(selectedTeam && m.opponent === selectedTeam && m.home_team !== selectedTeam);
    const myScore = isAway ? m.away_score : m.home_score;
    const oppScore = isAway ? m.home_score : m.away_score;
    const win = myScore != null && oppScore != null && myScore > oppScore;
    const loss = myScore != null && oppScore != null && myScore < oppScore;
    const matchup = selectedTeam
      ? `vs ${(isAway ? m.home_team : m.opponent) || '—'}`
      : (m.home_team ? `${m.home_team} vs ${m.opponent || '—'}` : (m.opponent || '—'));
    const meta = metaByMatch[m.id] || {};
    const genderLabel = _genderLabel(meta.gender);
    const lvLabel = [meta.level, meta.ageGroup, genderLabel].filter(Boolean).join(' · ') || '—';
    const canOpenBox = m.status === 'completed' || m.status === 'live' || m.status === 'archived';
    const rowAttr = canOpenBox ? `class="cursor-pointer transition-colors hover:bg-brand/10" onclick="viewBoxScore('${_esc(m.id)}')"` : '';
    return `<tr ${rowAttr}>
      <td class="${tdCls} whitespace-nowrap">${m.date ? _esc(m.date.split('T')[0]) : '—'}</td>
      <td class="${tdCls} font-semibold">${_esc(matchup)}</td>
      <td class="${tdCls} td-muted">${_esc(meta.competition || m.competition || '—')}</td>
      <td class="${tdCls} td-muted text-xs">${_esc(lvLabel)}</td>
      <td class="${tdCls} whitespace-nowrap">
        <span class="font-bold tabular-nums">${myScore ?? '—'}–${oppScore ?? '—'}</span>
        ${selectedTeam && m.status === 'completed' ? uiBadge(win ? 'W' : loss ? 'L' : 'D', { tone: win ? 'success' : loss ? 'danger' : 'neutral', className: 'ml-1' }) : ''}
      </td>
      <td class="${tdCls}">${uiBadge(m.status, { tone: m.status === 'live' ? 'danger' : m.status === 'completed' ? 'success' : m.status === 'scheduled' ? 'brand' : 'neutral' })}</td>
      <td class="${tdCls}" onclick="event.stopPropagation()">
        <div class="flex flex-nowrap gap-1 whitespace-nowrap">
          ${canWriteData() && m.status === 'scheduled' ? `<button type="button" class="inline-flex min-w-[28px] cursor-pointer items-center justify-center rounded-md border border-red-500/30 bg-red-500/15 px-1.5 py-1 text-xs font-medium text-red-400 transition-colors hover:bg-red-500/25" onclick="event.stopPropagation();startLiveMatch('${_esc(m.id)}')" title="Start Live Match" aria-label="Start Live Match">${iconPlay(13)}</button>` : ''}
          ${canWriteData() ? `<button type="button" class="inline-flex min-w-[28px] cursor-pointer items-center justify-center rounded-md border border-amber-court/30 bg-amber-court/15 px-1.5 py-1 text-xs font-medium text-amber-court transition-colors hover:bg-amber-court/25" onclick="event.stopPropagation();showManualStatsModal('${_esc(m.id)}')" title="Input Stats" aria-label="Input Stats">${iconStats(14)}</button>` : ''}
          ${m.status === 'completed' || m.status === 'live' ? uiButton({ label: 'Box', variant: 'secondary', size: 'sm', onclick: `event.stopPropagation();viewBoxScore('${_esc(m.id)}')` }) : ''}
          ${canWriteData() ? uiButton({ label: 'Edit', variant: 'secondary', size: 'sm', onclick: `event.stopPropagation();showNewMatchModal('${_esc(m.id)}')` }) : ''}
          ${canWriteData() ? `<button type="button" class="inline-flex min-w-[28px] cursor-pointer items-center justify-center rounded-md border border-transparent bg-red-600/90 px-1.5 py-1 text-xs font-medium text-white transition-colors hover:bg-red-500" onclick="event.stopPropagation();deleteMatch('${_esc(m.id)}','${(m.opponent || '').replace(/'/g, "\\'")}','${m.date?.split('T')[0] || ''}')" title="Delete match" aria-label="Delete match">${iconTrash(14)}</button>` : ''}
        </div>
      </td>
    </tr>`;
  }).join('')}</tbody></table>${remaining > 0 ? `
    <div class="flex items-center justify-center gap-2 border-t border-border-subtle px-3 py-3">
      ${uiButton({ label: `Show ${Math.min(MATCH_PAGE_SIZE, remaining)} more (${remaining} left)`, variant: 'secondary', size: 'sm', onclick: 'loadMoreMatches()' })}
    </div>` : ''}`;
}

async function loadMoreMatches() {
  _matchUi.limit += MATCH_PAGE_SIZE;
  await filterMatches({ keepLimit: true });
}

async function filterMatches(opts = {}) {
  if (!opts?.keepLimit) _matchUi.limit = MATCH_PAGE_SIZE;
  const scope = getGamesScope();
  const searchEl = document.getElementById('match-search');
  const teamEl = document.getElementById('match-team-filter');
  const statusEl = document.getElementById('match-status-filter');

  if (searchEl) _matchUi.search = searchEl.value || '';
  if (teamEl) _matchUi.team = teamEl.value || '';
  if (statusEl) _matchUi.status = statusEl.value || 'all';

  const search = _matchUi.search.toLowerCase();
  let team = _matchUi.team;
  const status = _matchUi.status;

  const allMatches = window._allMatches || [];
  const metaMap = window._matchMeta || {};

  // Cascade Team options from active shared scope
  if (teamEl) {
    const scopedForTeams = filterMatchesByScope(allMatches, metaMap, _scopeFilterArgs(scope));
    const tSet = new Set();
    for (const m of scopedForTeams) {
      if (m.home_team) tSet.add(m.home_team);
      if (m.opponent) tSet.add(m.opponent);
    }
    const scopedTeams = [...tSet].sort((a, b) => a.localeCompare(b));
    if (team && !tSet.has(team)) {
      team = '';
      _matchUi.team = '';
    }
    teamEl.innerHTML = `<option value="">All Teams</option>` +
      scopedTeams.map(t => `<option value="${_esc(t)}" ${team === t ? 'selected' : ''}>${_esc(t)}</option>`).join('');
  }

  // Show Result column only when a specific Team is selected
  if (!team && _matchUi.result) _matchUi.result = '';
  const resultCol = document.getElementById('match-result-col');
  if (resultCol) {
    resultCol.classList.toggle('hidden', !team);
    if (!team) {
      _syncResultPillClasses('');
    }
  }

  const anyFilterActive = Boolean(_hasActiveScope(scope) || search || team);
  const summaryEl = document.getElementById('matches-summary-strip');
  const tableWrap = document.getElementById('matches-table-wrap');

  if (!anyFilterActive) {
    if (summaryEl) summaryEl.innerHTML = '';
    if (tableWrap) {
      tableWrap.innerHTML = _renderScopePromptCard('Choose a competition, year, level, gender, or team to view matches.');
    }
    const countEl = document.getElementById('match-count-label');
    if (countEl) countEl.textContent = '';
    return;
  }

  const result = team ? _matchUi.result : '';
  let matches = filterMatchesByScope(allMatches, metaMap, _scopeFilterArgs(scope, {
    search,
    team,
    status,
  }));

  if (team && (result === 'W' || result === 'L')) {
    matches = matches.filter(m => {
      const isAway = Boolean(team && m.opponent === team && m.home_team !== team);
      const myScore = isAway ? m.away_score : m.home_score;
      const oppScore = isAway ? m.home_score : m.away_score;
      if (myScore == null || oppScore == null) return false;
      return result === 'W' ? myScore > oppScore : myScore < oppScore;
    });
  }

  if (summaryEl) {
    summaryEl.innerHTML = team ? _renderSummaryStrip(matches, team) : '';
  }

  if (tableWrap) {
    tableWrap.innerHTML = renderMatchesTable(matches, metaMap, team);
  }
  updateMatchCountLabel(matches.length);
}

export {
  _renderMatchesTabShell,
  _syncResultPillClasses,
  setMatchResultFilter,
  updateMatchCountLabel,
  _renderSummaryStrip,
  renderMatchesTable,
  loadMoreMatches,
  filterMatches,
};
