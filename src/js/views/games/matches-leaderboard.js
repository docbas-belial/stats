import {
  filterMatchesByScope,
  aggregatePlayerStats,
  fmtPctStr,
} from '../../core/match-utils.js';

const _lb = {
  year: '',
  comp: '',
  level: '',
  ageGroup: '',
  gender: '',
  category: 'ppg',
};

const LB_CATEGORIES = [
  { id: 'ppg', label: 'PPG', title: 'Points Per Game', getVal: p => p.ppg, fmt: p => p.ppg.toFixed(1) },
  { id: 'rpg', label: 'RPG', title: 'Rebounds Per Game', getVal: p => p.rpg, fmt: p => p.rpg.toFixed(1) },
  { id: 'apg', label: 'APG', title: 'Assists Per Game', getVal: p => p.apg, fmt: p => p.apg.toFixed(1) },
  { id: 'spg', label: 'SPG', title: 'Steals Per Game', getVal: p => p.spg, fmt: p => p.spg.toFixed(1) },
  { id: 'bpg', label: 'BPG', title: 'Blocks Per Game', getVal: p => p.bpg, fmt: p => p.bpg.toFixed(1) },
  { id: 'stocks', label: 'Stocks', title: 'Steals + Blocks Per Game', getVal: p => p.stocksPg, fmt: p => p.stocksPg.toFixed(1) },
  { id: 'eff', label: 'EFF', title: 'Efficiency Per Game', getVal: p => p.effPg, fmt: p => p.effPg.toFixed(1) },
  { id: 'efg', label: 'eFG%', title: 'Effective Field Goal %', getVal: p => (p.fga > 0 && p.efgPctVal != null ? p.efgPctVal : -1), fmt: p => (p.efgPctVal != null ? `${p.efgPctVal.toFixed(1)}%` : '—') },
];

function _esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
}

export function renderLeaderboardTab(ctx) {
  const { completed, metaByMatch } = ctx;
  const years = [...new Set(Object.values(metaByMatch).map(m => m.year).filter(Boolean))].sort((a, b) => b.localeCompare(a));
  const comps = [...new Set(completed.map(m => m.competition).filter(Boolean))].sort((a, b) => a.localeCompare(b));

  if (_lb.year && !years.includes(_lb.year)) _lb.year = '';
  if (_lb.comp && !comps.includes(_lb.comp)) _lb.comp = '';

  const scoped = filterMatchesByScope(completed, metaByMatch, {
    year: _lb.year,
    competition: _lb.comp,
    level: _lb.level,
    ageGroup: _lb.ageGroup,
    gender: _lb.gender,
  });

  const cat = LB_CATEGORIES.find(c => c.id === _lb.category) || LB_CATEGORIES[0];
  const playersAgg = aggregatePlayerStats(scoped, {
    gsMap: ctx.gsMap,
    events: ctx.events,
    players: ctx.players,
    rosters: ctx.rosters,
    pmsMap: ctx.pmsMap,
    defaultTeamName: ctx.defaultTeamName,
  });

  playersAgg.sort((a, b) => {
    const diff = cat.getVal(b) - cat.getVal(a);
    if (diff !== 0) return diff;
    return b.ppg - a.ppg || a.name.localeCompare(b.name);
  });

  window._lbRows = playersAgg;

  const filterBar = `
    <div class="card" style="margin-bottom:16px;padding:12px 16px">
      <div class="filter-bar" style="margin-bottom:10px">
        <select class="form-select" onchange="setLeaderboardField('year', this.value)" style="width:105px">
          <option value="">All Years</option>
          ${years.map(y => `<option value="${_esc(y)}" ${_lb.year === y ? 'selected' : ''}>${_esc(y)}</option>`).join('')}
        </select>
        <select class="form-select" onchange="setLeaderboardField('comp', decodeURIComponent(this.value))" style="width:auto;min-width:170px">
          <option value="">All Competitions</option>
          ${comps.map(c => `<option value="${encodeURIComponent(c)}" ${_lb.comp === c ? 'selected' : ''}>${_esc(c)}</option>`).join('')}
        </select>
        <select class="form-select" onchange="setLeaderboardField('level', this.value)" style="width:auto;min-width:150px">
          <option value="">All Levels</option>
          ${BSM_LEVELS.map(lv => `<option value="${_esc(lv)}" ${_lb.level === lv ? 'selected' : ''}>${_esc(lv)}</option>`).join('')}
        </select>
        ${_lb.level === 'Club' ? `
          <select class="form-select" onchange="setLeaderboardField('ageGroup', this.value)" style="width:auto;min-width:110px">
            <option value="">All U12–U18</option>
            ${BSM_CLUB_AGES.map(a => `<option value="${_esc(a)}" ${_lb.ageGroup === a ? 'selected' : ''}>${_esc(a)}</option>`).join('')}
          </select>` : ''}
        <select class="form-select" onchange="setLeaderboardField('gender', this.value)" style="width:125px">
          <option value="">All Genders</option>
          <option value="Putra" ${_lb.gender === 'Putra' ? 'selected' : ''}>Men</option>
          <option value="Putri" ${_lb.gender === 'Putri' ? 'selected' : ''}>Women</option>
        </select>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          ${LB_CATEGORIES.map(c => `
            <button type="button" class="btn btn-sm ${_lb.category === c.id ? 'btn-primary' : 'btn-secondary'}" onclick="setLeaderboardField('category', '${c.id}')">${c.label}</button>
          `).join('')}
        </div>
        <span style="font-size:12px;color:var(--text-muted)">${scoped.length} matches · ${playersAgg.length} players</span>
      </div>
    </div>`;

  if (!playersAgg.length) {
    return filterBar + `
      <div class="card empty-state" style="padding:36px 20px;text-align:center">
        <div class="empty-state-icon">🏆</div>
        <div class="empty-state-title">No Leaderboard Data</div>
        <div style="font-size:13px;color:var(--text-muted);margin-top:4px">No completed match player stats found for the selected filters.</div>
      </div>`;
  }

  const top3 = playersAgg.slice(0, 3);
  const podiumHtml = `
    <div class="grid-3" style="margin-bottom:16px">
      ${top3.map((p, idx) => `
        <div class="stat-tile ${idx === 0 ? 'stat-tile-accent' : ''}" style="${idx === 1 ? 'border-left:3px solid #94a3b8' : idx === 2 ? 'border-left:3px solid #d97706' : ''};cursor:pointer" onclick="openLeaderboardPlayer(${idx})">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
            <span class="badge ${idx === 0 ? 'badge-blue' : 'badge-gray'}">#${idx + 1} ${cat.label}</span>
            <span style="font-size:11px;color:var(--text-muted)">${p.gp} GP</span>
          </div>
          <div style="font-size:15px;font-weight:700;color:var(--text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${_esc(p.name)}</div>
          <div style="font-size:12px;color:var(--text-muted);margin-bottom:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${_esc(p.team || '—')}</div>
          <div class="stat-tile-value">${cat.fmt(p)}</div>
        </div>
      `).join('')}
    </div>`;

  const tableHtml = `
    <div class="card">
      <div class="card-header">
        <span class="card-title">Competition Leaderboard — ${cat.title}</span>
        <span style="font-size:12px;color:var(--text-muted)">Click player name for profile stats</span>
      </div>
      <div class="tbl-wrap"><table class="bs-tbl">
        <thead><tr>
          <th>#</th>
          <th class="col-name">Player</th>
          <th>Team</th>
          <th>GP</th>
          <th style="color:var(--accent-primary)">${cat.label}</th>
          <th>PPG</th>
          <th>RPG</th>
          <th>APG</th>
          <th>SPG</th>
          <th>BPG</th>
          <th>Stocks</th>
          <th>EFF</th>
          <th>eFG%</th>
        </tr></thead>
        <tbody>
          ${playersAgg.map((p, idx) => `
            <tr>
              <td style="font-weight:700;color:${idx < 3 ? 'var(--accent-primary)' : 'var(--text-muted)'}">${idx + 1}</td>
              <td class="col-name" style="font-weight:600;white-space:nowrap">
                <button type="button" onclick="openLeaderboardPlayer(${idx})" style="background:none;border:none;padding:0;color:var(--accent-primary-text);font:inherit;font-weight:600;cursor:pointer;text-align:left;text-decoration:underline;text-decoration-color:rgba(96,165,250,.35);text-underline-offset:3px">${_esc(p.name)}</button>
              </td>
              <td class="td-muted" style="white-space:nowrap">${_esc(p.teams.join(', ') || p.team || '—')}</td>
              <td class="td-num">${p.gp}</td>
              <td class="td-num" style="font-weight:700;color:var(--accent-primary)">${cat.fmt(p)}</td>
              <td class="td-num">${p.ppg.toFixed(1)}</td>
              <td class="td-num">${p.rpg.toFixed(1)}</td>
              <td class="td-num">${p.apg.toFixed(1)}</td>
              <td class="td-num">${p.spg.toFixed(1)}</td>
              <td class="td-num">${p.bpg.toFixed(1)}</td>
              <td class="td-num">${p.stocksPg.toFixed(1)}</td>
              <td class="td-num">${p.effPg.toFixed(1)}</td>
              <td class="td-num">${p.efgPctVal != null ? p.efgPctVal.toFixed(1) + '%' : fmtPctStr(p.fgm, p.fga)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table></div>
    </div>`;

  return filterBar + podiumHtml + tableHtml;
}

export function setLeaderboardField(field, value) {
  _lb[field] = value;
  if (field === 'level' && value !== 'Club') _lb.ageGroup = '';
  const container = document.getElementById('games-tab-content');
  if (container && window._gamesCtx) {
    container.innerHTML = renderLeaderboardTab(window._gamesCtx);
  }
}

export async function openLeaderboardPlayer(idx) {
  const p = window._lbRows?.[idx];
  if (!p) return;
  if (p.id) {
    if (typeof window.showPlayerStats !== 'function') {
      await import('../roster/players.js');
    }
    if (typeof window.showPlayerStats === 'function') {
      await window.showPlayerStats(p.id);
      return;
    }
  }
  toast('Player profile not linked in Roster', 'info');
}

Object.assign(window, {
  setLeaderboardField,
  openLeaderboardPlayer,
});
