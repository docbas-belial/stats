import {
  filterMatchesByScope,
  aggregatePlayerStats,
  fmtPctStr,
} from '../../core/match-utils.js';
import { isMixGenderAllowed, normalizeGenderForLevel } from '../../config/constants.js';
import { getFacetedFilterOptions } from '../../core/filter-options.js';

const _lb = {
  year: '',
  comp: '',
  level: '',
  ageGroup: '',
  gender: '',
  mode: 'per_game',
  category: 'ppg',
};

const LB_CATEGORY_DEFS = [
  {
    id: 'ppg',
    perGame: { label: 'PPG', title: 'Points Per Game', getVal: p => p.ppg, fmt: p => p.ppg.toFixed(1) },
    total: { label: 'PTS', title: 'Total Points', getVal: p => p.pts, fmt: p => String(p.pts) },
  },
  {
    id: 'rpg',
    perGame: { label: 'RPG', title: 'Rebounds Per Game', getVal: p => p.rpg, fmt: p => p.rpg.toFixed(1) },
    total: { label: 'REB', title: 'Total Rebounds', getVal: p => p.trb, fmt: p => String(p.trb) },
  },
  {
    id: 'apg',
    perGame: { label: 'APG', title: 'Assists Per Game', getVal: p => p.apg, fmt: p => p.apg.toFixed(1) },
    total: { label: 'AST', title: 'Total Assists', getVal: p => p.ast, fmt: p => String(p.ast) },
  },
  {
    id: 'spg',
    perGame: { label: 'SPG', title: 'Steals Per Game', getVal: p => p.spg, fmt: p => p.spg.toFixed(1) },
    total: { label: 'STL', title: 'Total Steals', getVal: p => p.stl, fmt: p => String(p.stl) },
  },
  {
    id: 'bpg',
    perGame: { label: 'BPG', title: 'Blocks Per Game', getVal: p => p.bpg, fmt: p => p.bpg.toFixed(1) },
    total: { label: 'BLK', title: 'Total Blocks', getVal: p => p.blk, fmt: p => String(p.blk) },
  },
  {
    id: 'stocks',
    perGame: { label: 'Stocks/G', title: 'Steals + Blocks Per Game', getVal: p => p.stocksPg, fmt: p => p.stocksPg.toFixed(1) },
    total: { label: 'Stocks', title: 'Total Steals + Blocks', getVal: p => p.stl + p.blk, fmt: p => String(p.stl + p.blk) },
  },
  {
    id: 'eff',
    perGame: { label: 'EFF', title: 'Efficiency Per Game', getVal: p => p.effPg, fmt: p => p.effPg.toFixed(1) },
    total: { label: 'Total EFF', title: 'Total Efficiency', getVal: p => p.eff, fmt: p => String(p.eff) },
  },
  {
    id: 'efg',
    perGame: { label: 'eFG%', title: 'Effective Field Goal %', getVal: p => (p.fga > 0 && p.efgPctVal != null ? p.efgPctVal : -1), fmt: p => (p.efgPctVal != null ? `${p.efgPctVal.toFixed(1)}%` : '—') },
    total: { label: 'eFG%', title: 'Effective Field Goal %', getVal: p => (p.fga > 0 && p.efgPctVal != null ? p.efgPctVal : -1), fmt: p => (p.efgPctVal != null ? `${p.efgPctVal.toFixed(1)}%` : '—') },
  },
];

export function getLeaderboardCategories(mode = 'per_game') {
  const mKey = mode === 'total' ? 'total' : 'perGame';
  return LB_CATEGORY_DEFS.map(def => ({ id: def.id, ...def[mKey] }));
}

export function getMinEfgFga(playersAgg) {
  const maxGp = playersAgg.reduce((m, p) => Math.max(m, p.gp || 0), 0);
  return Math.max(5, Math.min(10, 3 * maxGp));
}

function _esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
}

export function renderLeaderboardTab(ctx) {
  const { completed, metaByMatch } = ctx;
  const rows = completed.flatMap(m => {
    const meta = metaByMatch[m.id] || {};
    const base = { year: meta.year || '', competition: meta.competition || m.competition || '', level: meta.level || m.level || '', gender: meta.gender || '' };
    return [...new Set([m.home_team, m.opponent].filter(Boolean))].map(team => ({ ...base, team }));
  });
  const filterOptions = getFacetedFilterOptions(rows, { year: _lb.year, competition: _lb.comp, level: _lb.level, gender: _lb.gender });
  const years = filterOptions.year.sort((a, b) => b.localeCompare(a));
  const comps = filterOptions.competition.sort((a, b) => a.localeCompare(b));
  const levels = filterOptions.level;
  const genders = filterOptions.gender;

  if (_lb.year && !years.includes(_lb.year)) _lb.year = '';
  if (_lb.comp && !comps.includes(_lb.comp)) _lb.comp = '';

  const scoped = filterMatchesByScope(completed, metaByMatch, {
    year: _lb.year,
    competition: _lb.comp,
    level: _lb.level,
    ageGroup: _lb.ageGroup,
    gender: _lb.gender,
  });

  const cats = getLeaderboardCategories(_lb.mode);
  const cat = cats.find(c => c.id === _lb.category) || cats[0];
  const playersAgg = aggregatePlayerStats(scoped, {
    gsMap: ctx.gsMap,
    players: ctx.players,
    rosters: ctx.rosters,
    pmsMap: ctx.pmsMap,
    defaultTeamName: ctx.defaultTeamName,
  });

  const minEfgFga = getMinEfgFga(playersAgg);
  const isEfg = cat.id === 'efg';
  const displayRows = isEfg
    ? playersAgg.filter(p => p.fga >= minEfgFga && p.efgPctVal != null)
    : [...playersAgg];

  displayRows.sort((a, b) => {
    const diff = cat.getVal(b) - cat.getVal(a);
    if (diff !== 0) return diff;
    return (_lb.mode === 'total' ? b.pts - a.pts : b.ppg - a.ppg) || a.name.localeCompare(b.name);
  });

  window._lbRows = displayRows;

  const filterBar = `
    <section class="ys-games-hero">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <span class="rounded-md bg-blue-600/20 border border-blue-500/40 text-blue-400 text-[10px] font-extrabold tracking-wider uppercase" style="padding:2px 8px">YOUR STATS</span>
            <span class="text-xs font-extrabold tracking-wider uppercase text-slate-300">COMPETITION LEADERBOARD</span>
          </div>
          <h1 class="text-2xl sm:text-3xl font-extrabold text-white tracking-tight" style="margin:6px 0 0">Player Rankings</h1>
          <div class="text-xs text-slate-400" style="margin-top:4px">Rank players by per-game or total performance</div>
        </div>
        <span class="text-xs text-slate-400">${scoped.length} matches · ${displayRows.length} players${isEfg && playersAgg.length ? ` · min ${minEfgFga} FGA` : ''}</span>
      </div>

      <div class="ys-games-filter-grid ys-shared-filter-grid grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 border-t border-slate-800/80">
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Year</span>
          <select class="form-select w-full" onchange="setLeaderboardField('year', this.value)">
          <option value="">All Years</option>
          ${years.map(y => `<option value="${_esc(y)}" ${_lb.year === y ? 'selected' : ''}>${_esc(y)}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Competition</span>
          <select class="form-select w-full" onchange="setLeaderboardField('comp', decodeURIComponent(this.value))">
          <option value="">All Competitions</option>
          ${comps.map(c => `<option value="${encodeURIComponent(c)}" ${_lb.comp === c ? 'selected' : ''}>${_esc(c)}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Level</span>
          <select class="form-select w-full" onchange="setLeaderboardField('level', this.value)">
          <option value="">All Levels</option>
          ${levels.map(lv => `<option value="${_esc(lv)}" ${_lb.level === lv ? 'selected' : ''}>${_esc(lv)}</option>`).join('')}
          </select>
        </label>
        ${_lb.level === 'Club' ? `
          <label class="flex flex-col gap-1.5">
            <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Age Group</span>
            <select class="form-select w-full" onchange="setLeaderboardField('ageGroup', this.value)">
            <option value="">All U8–U18</option>
            ${BSM_CLUB_AGES.map(a => `<option value="${_esc(a)}" ${_lb.ageGroup === a ? 'selected' : ''}>${_esc(a)}</option>`).join('')}
            </select>
          </label>` : ''}
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Gender</span>
          <select class="form-select w-full" onchange="setLeaderboardField('gender', this.value)">
          <option value="">All Genders</option>
          ${genders.map(g => `<option value="${_esc(g)}" ${_lb.gender === g ? 'selected' : ''}>${g === 'Putra' ? 'Men' : g === 'Putri' ? 'Women' : _esc(g)}</option>`).join('')}
          </select>
        </label>
      </div>
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3" style="margin-top:14px">
        <div class="flex flex-wrap gap-2">
          ${cats.map(c => `
            <button type="button" class="btn btn-sm ${_lb.category === c.id ? 'btn-primary' : 'btn-secondary'}" onclick="setLeaderboardField('category', '${c.id}')">${c.label}</button>
          `).join('')}
        </div>
        <div class="flex items-center gap-3 flex-wrap">
          <div class="inline-flex gap-1 rounded-lg border border-slate-700 bg-slate-900/70 p-1" role="group" aria-label="Leaderboard Mode">
            <button type="button" class="btn btn-sm ${_lb.mode === 'per_game' ? 'btn-primary' : 'btn-secondary'}" onclick="setLeaderboardField('mode', 'per_game')">Per Game</button>
            <button type="button" class="btn btn-sm ${_lb.mode === 'total' ? 'btn-primary' : 'btn-secondary'}" onclick="setLeaderboardField('mode', 'total')">Total</button>
          </div>
        </div>
      </div>
    </section>`;

  if (!displayRows.length) {
    const emptyMsg = isEfg && playersAgg.length
      ? `No players meet the minimum ${minEfgFga} FGA qualification for eFG% in the selected filters.`
      : 'No completed match player stats found for the selected filters.';
    return filterBar + `
      <div class="card empty-state ys-matches-empty text-center">
        <div class="empty-state-icon">🏆</div>
        <div class="empty-state-title">No Leaderboard Data</div>
        <div style="font-size:13px;color:var(--text-muted);margin-top:4px">${emptyMsg}</div>
      </div>`;
  }

  const fmtEfgCell = p => {
    const pct = p.efgPctVal != null ? `${p.efgPctVal.toFixed(1)}%` : fmtPctStr(p.fgm, p.fga);
    return p.fga > 0 ? `${pct} <span class="td-muted" style="font-size:11px">(${p.fgm}/${p.fga})</span>` : pct;
  };

  const top3 = displayRows.slice(0, 3);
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
          ${isEfg ? `<div style="font-size:11px;color:var(--text-muted);margin-top:2px">${p.fgm}/${p.fga} FGM/FGA</div>` : ''}
        </div>
      `).join('')}
    </div>`;

  const statCols = cats.filter(c => c.id !== 'efg');
  const tableHtml = `
    <div class="card">
      <div class="card-header">
        <span class="card-title">Competition Leaderboard — ${cat.title} (${_lb.mode === 'total' ? 'Total' : 'Per Game'})</span>
        <span style="font-size:12px;color:var(--text-muted)">${isEfg ? `Min. ${minEfgFga} FGA · ` : ''}Click player name for profile stats</span>
      </div>
      <div class="tbl-wrap"><table class="bs-tbl">
        <thead><tr>
          <th>#</th>
          <th class="col-name">Player</th>
          <th>Team</th>
          <th>GP</th>
          <th style="color:var(--accent-primary)">${cat.label}</th>
          ${statCols.map(c => `<th>${c.label}</th>`).join('')}
          <th>eFG%</th>
        </tr></thead>
        <tbody>
          ${displayRows.map((p, idx) => `
            <tr>
              <td style="font-weight:700;color:${idx < 3 ? 'var(--accent-primary)' : 'var(--text-muted)'}">${idx + 1}</td>
              <td class="col-name" style="font-weight:600;white-space:nowrap">
                <button type="button" onclick="openLeaderboardPlayer(${idx})" style="background:none;border:none;padding:0;color:var(--accent-primary-text);font:inherit;font-weight:600;cursor:pointer;text-align:left;text-decoration:underline;text-decoration-color:rgba(96,165,250,.35);text-underline-offset:3px">${_esc(p.name)}</button>
              </td>
              <td class="td-muted" style="white-space:nowrap">${_esc(p.teams.join(', ') || p.team || '—')}</td>
              <td class="td-num">${p.gp}</td>
              <td class="td-num" style="font-weight:700;color:var(--accent-primary)">${isEfg ? fmtEfgCell(p) : cat.fmt(p)}</td>
              ${statCols.map(c => `<td class="td-num">${c.fmt(p)}</td>`).join('')}
              <td class="td-num">${fmtEfgCell(p)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table></div>
    </div>`;

  return filterBar + podiumHtml + tableHtml;
}

export function setLeaderboardField(field, value) {
  _lb[field] = value;
  if (field === 'level') {
    if (value !== 'Club') _lb.ageGroup = '';
    _lb.gender = normalizeGenderForLevel(value, _lb.gender);
  }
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
