import { state } from '../../config/state.js';
import {
  filterMatchesByScope,
  aggregatePlayerStats,
  fmtPctStr,
} from '../../core/match-utils.js';

const _CATEGORY_KEYS = new Set(['regular', 'friendly', 'playoff', 'tournament']);

const _lb = {
  mode: 'per_game',
  category: 'ppg',
  qualifiedOnly: true,
};

function _getActiveScope() {
  const s = state.gamesScope || {};
  const rawComp = s.competition || '';
  const isCat = _CATEGORY_KEYS.has(rawComp);
  return {
    year: s.year || '',
    competition: isCat ? '' : rawComp,
    category: isCat ? rawComp : '',
    level: s.level || '',
    ageGroup: s.ageGroup || '',
    gender: s.gender || '',
  };
}

function _astToVal(p) {
  if (p.tov > 0) return p.ast / p.tov;
  if (p.ast > 0) return 999 + p.ast;
  return -1;
}

function _astToFmt(p) {
  if (p.tov > 0) return (p.ast / p.tov).toFixed(2);
  if (p.ast > 0) return `${p.ast.toFixed(0)}:0`;
  return '—';
}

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
    id: 'ast_to',
    perGame: { label: 'AST/TO', title: 'Assist-to-Turnover Ratio', getVal: _astToVal, fmt: _astToFmt },
    total: { label: 'AST/TO', title: 'Assist-to-Turnover Ratio', getVal: _astToVal, fmt: _astToFmt },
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
  {
    id: 'ts',
    perGame: { label: 'TS%', title: 'True Shooting %', getVal: p => (p.fga > 0 && p.tsPctVal != null ? p.tsPctVal : -1), fmt: p => (p.tsPctVal != null ? `${p.tsPctVal.toFixed(1)}%` : '—') },
    total: { label: 'TS%', title: 'True Shooting %', getVal: p => (p.fga > 0 && p.tsPctVal != null ? p.tsPctVal : -1), fmt: p => (p.tsPctVal != null ? `${p.tsPctVal.toFixed(1)}%` : '—') },
  },
];

export function getLeaderboardCategories(mode = 'per_game') {
  const mKey = mode === 'total' ? 'total' : 'perGame';
  return LB_CATEGORY_DEFS.map(def => ({ id: def.id, ...def[mKey] }));
}

export function getMinGp(playersAgg) {
  const maxGp = playersAgg.reduce((m, p) => Math.max(m, p.gp || 0), 0);
  return maxGp <= 1 ? 1 : Math.ceil(maxGp * 0.5);
}

export function getMinEfgFga(playersAgg) {
  const minGp = getMinGp(playersAgg);
  return Math.max(5, minGp * 3);
}

export function getMinAst(playersAgg) {
  const minGp = getMinGp(playersAgg);
  return Math.max(3, Math.ceil(minGp * 1.5));
}

function _esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
}

const _FILTER_PROMPT_ICON = `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>`;

function _hasActiveScope() {
  const s = state.gamesScope || {};
  return Boolean(s.year || s.competition || s.level || s.ageGroup || s.gender);
}

function _renderScopePromptCard(helperText) {
  return `<div class="card empty-state ys-matches-empty text-center" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px">
    <div style="width:48px;height:48px;border-radius:14px;border:1px solid #1e293b;background:rgba(30,41,59,.45);color:#64748b;display:inline-flex;align-items:center;justify-content:center;margin-bottom:4px">${_FILTER_PROMPT_ICON}</div>
    <div class="empty-state-title">Select a Competition or Filter Above</div>
    <div style="font-size:13px;color:var(--text-muted)">${_esc(helperText)}</div>
  </div>`;
}

export function renderLeaderboardTab(ctx) {
  if (!_hasActiveScope()) {
    window._lbRows = [];
    return _renderScopePromptCard('Choose a competition, year, level, or gender to view rankings.');
  }

  const { completed, metaByMatch } = ctx;
  const scoped = filterMatchesByScope(completed, metaByMatch, _getActiveScope());

  const cats = getLeaderboardCategories(_lb.mode);
  const cat = cats.find(c => c.id === _lb.category) || cats[0];
  const playersAgg = aggregatePlayerStats(scoped, {
    gsMap: ctx.gsMap,
    players: ctx.players,
    rosters: ctx.rosters,
    pmsMap: ctx.pmsMap,
    defaultTeamName: ctx.defaultTeamName,
  });

  const minGp = getMinGp(playersAgg);
  const minEfgFga = getMinEfgFga(playersAgg);
  const minAst = getMinAst(playersAgg);
  const isEfg = cat.id === 'efg';
  const isTs = cat.id === 'ts';
  const isPctQualified = isEfg || isTs;
  const isAstTo = cat.id === 'ast_to';
  const applyGpFilter = _lb.mode === 'per_game' && _lb.qualifiedOnly;

  const displayRows = playersAgg.filter(p => {
    if (applyGpFilter && (p.gp || 0) < minGp) return false;
    if (isPctQualified) {
      return p.fga >= minEfgFga && (isTs ? p.tsPctVal != null : p.efgPctVal != null);
    }
    if (isAstTo) {
      return (p.ast || 0) >= minAst;
    }
    return true;
  });

  displayRows.sort((a, b) => {
    const diff = cat.getVal(b) - cat.getVal(a);
    if (diff !== 0) return diff;
    return (_lb.mode === 'total' ? b.pts - a.pts : b.ppg - a.ppg) || a.name.localeCompare(b.name);
  });

  window._lbRows = displayRows;

  const qualParts = [];
  if (applyGpFilter) qualParts.push(`min ${minGp} GP`);
  if (isPctQualified && playersAgg.length) qualParts.push(`min ${minEfgFga} FGA`);
  if (isAstTo && playersAgg.length) qualParts.push(`min ${minAst} AST`);
  const countLabel = applyGpFilter ? 'qualified players' : 'players';
  const summaryText = `${scoped.length} matches · ${displayRows.length} ${countLabel}${qualParts.length ? ` (${qualParts.join(', ')})` : ''}`;

  const qualToggleHtml = _lb.mode === 'per_game' ? `
          <div class="ys-segmented" role="group" aria-label="Qualification Filter">
            <button type="button" class="ys-seg-btn ${_lb.qualifiedOnly ? 'active' : ''}" onclick="setLeaderboardField('qualifiedOnly', true)">Qualified (≥${minGp} GP)</button>
            <button type="button" class="ys-seg-btn ${!_lb.qualifiedOnly ? 'active' : ''}" onclick="setLeaderboardField('qualifiedOnly', false)">All Players</button>
          </div>` : '';

  const controlsBar = `
    <section class="ys-games-hero">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div class="flex flex-wrap gap-2">
          ${cats.map(c => `
            <button type="button" class="btn btn-sm ${_lb.category === c.id ? 'btn-primary' : 'btn-secondary'}" onclick="setLeaderboardField('category', '${c.id}')">${c.label}</button>
          `).join('')}
        </div>
        <div class="flex items-center gap-3 flex-wrap">
          <span class="text-xs text-slate-400">${summaryText}</span>
          ${qualToggleHtml}
          <div class="ys-segmented" role="group" aria-label="Leaderboard Mode">
            <button type="button" class="ys-seg-btn ${_lb.mode === 'per_game' ? 'active' : ''}" onclick="setLeaderboardField('mode', 'per_game')">Per Game</button>
            <button type="button" class="ys-seg-btn ${_lb.mode === 'total' ? 'active' : ''}" onclick="setLeaderboardField('mode', 'total')">Total</button>
          </div>
        </div>
      </div>
    </section>`;

  if (!displayRows.length) {
    const emptyMsg = isPctQualified && playersAgg.length
      ? `No players meet the qualification threshold (${qualParts.join(', ')}) for ${cat.label} in the selected filters.`
      : isAstTo && playersAgg.length
        ? `No players meet the qualification threshold (${qualParts.join(', ')}) for ${cat.label} in the selected filters.`
        : applyGpFilter && playersAgg.length
          ? `No players meet the minimum ${minGp} GP qualification in the selected filters.`
          : 'No completed match player stats found for the selected filters.';
    return controlsBar + `
      <div class="card empty-state ys-matches-empty text-center">
        <div class="empty-state-icon">🏆</div>
        <div class="empty-state-title">No Leaderboard Data</div>
        <div style="font-size:13px;color:var(--text-muted);margin-top:4px">${emptyMsg}</div>
      </div>`;
  }

  const fmtEfgCell = p => {
    const pct = p.efgPctVal != null ? `${p.efgPctVal.toFixed(1)}%` : fmtPctStr(p.fgm, p.fga);
    return p.fga > 0 ? `${pct} <span class="td-muted" style="font-size:11px">(${p.fga} FGA)</span>` : pct;
  };
  const fmtTsCell = p => {
    const pct = p.tsPctVal != null ? `${p.tsPctVal.toFixed(1)}%` : '—';
    return p.fga > 0 ? `${pct} <span class="td-muted" style="font-size:11px">(${p.fga} FGA)</span>` : pct;
  };

  const medalStyles = [
    {
      label: 'Gold',
      border: '1px solid rgba(250,204,21,.55)',
      accent: 'border-left:4px solid #facc15',
      bg: 'background:linear-gradient(135deg, rgba(250,204,21,.14), rgba(11,17,32,.96) 65%)',
      badge: 'background:rgba(250,204,21,.2);color:#fde047;border:1px solid rgba(250,204,21,.4)',
    },
    {
      label: 'Silver',
      border: '1px solid rgba(148,163,184,.5)',
      accent: 'border-left:4px solid #cbd5e1',
      bg: 'background:linear-gradient(135deg, rgba(148,163,184,.14), rgba(11,17,32,.96) 65%)',
      badge: 'background:rgba(148,163,184,.2);color:#e2e8f0;border:1px solid rgba(148,163,184,.4)',
    },
    {
      label: 'Bronze',
      border: '1px solid rgba(217,119,6,.55)',
      accent: 'border-left:4px solid #f59e0b',
      bg: 'background:linear-gradient(135deg, rgba(217,119,6,.15), rgba(11,17,32,.96) 65%)',
      badge: 'background:rgba(217,119,6,.2);color:#fcd34d;border:1px solid rgba(217,119,6,.4)',
    },
  ];

  const top3 = displayRows.slice(0, 3);
  const podiumHtml = `
    <div class="grid-3" style="margin-bottom:16px">
      ${top3.map((p, idx) => {
        const m = medalStyles[idx] || medalStyles[2];
        const fgPct = fmtPctStr(p.fgm, p.fga);
        const candidates = _lb.mode === 'total'
          ? [
              ['ppg', `${p.pts} PTS`],
              ['fg', `${fgPct} FG%`],
              ['eff', `${p.eff} EFF`],
              ['rpg', `${p.trb} REB`],
              ['apg', `${p.ast} AST`],
            ]
          : [
              ['ppg', `${p.ppg.toFixed(1)} PPG`],
              ['fg', `${fgPct} FG%`],
              ['eff', `${p.effPg.toFixed(1)} EFF/G`],
              ['rpg', `${p.rpg.toFixed(1)} RPG`],
              ['apg', `${p.apg.toFixed(1)} APG`],
            ];
        const secondaryParts = candidates
          .filter(([id]) => id !== cat.id && !(isPctQualified && id === 'fg'))
          .slice(0, 2)
          .map(([, text]) => text);
        const secondaryLine = secondaryParts.join(' · ');
        return `
          <div class="stat-tile" style="${m.border};${m.accent};${m.bg};cursor:pointer" onclick="openLeaderboardPlayer(${idx})">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
              <span class="badge" style="${m.badge}">#${idx + 1} ${cat.label}</span>
              <span style="font-size:11px;color:var(--text-muted)">${p.gp} GP</span>
            </div>
            <div style="font-size:15px;font-weight:700;color:var(--text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${_esc(p.name)}</div>
            <div style="font-size:12px;color:var(--text-muted);margin-bottom:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${_esc(p.team || '—')}</div>
            <div class="stat-tile-value">${cat.fmt(p)}</div>
            <div style="font-size:11px;color:var(--text-muted);margin-top:4px">${isEfg ? `${p.fga} FGA · ` : ''}${secondaryLine}</div>
          </div>`;
      }).join('')}
    </div>`;

  const fmtCatCell = (c, p) => (c.id === 'efg' ? fmtEfgCell(p) : c.id === 'ts' ? fmtTsCell(p) : c.fmt(p));
  const tableHtml = `
    <div class="card">
      <div class="card-header">
        <span class="card-title">Competition Leaderboard — ${cat.title}</span>
        ${isPctQualified ? `<span style="font-size:12px;color:var(--text-muted)">Min. ${minEfgFga} FGA</span>` : isAstTo ? `<span style="font-size:12px;color:var(--text-muted)">Min. ${minAst} AST</span>` : ''}
      </div>
      <div class="tbl-wrap" style="overflow-x:auto"><table class="bs-tbl ys-lb-tbl">
        <thead><tr>
          <th style="padding:8px 8px">#</th>
          <th class="col-name ys-lb-sticky-col" style="position:sticky;left:0;z-index:3;padding:8px 10px">Player</th>
          <th style="padding:8px 9px;text-align:left">Team</th>
          <th style="padding:8px 8px">GP</th>
          ${cats.map(c => `<th style="padding:8px 8px;white-space:nowrap${c.id === cat.id ? ';color:var(--accent-primary)' : ''}">${c.label}</th>`).join('')}
        </tr></thead>
        <tbody>
          ${displayRows.map((p, idx) => `
            <tr>
              <td style="padding:8px 8px;font-weight:700;color:${idx < 3 ? 'var(--accent-primary)' : 'var(--text-muted)'}">${idx + 1}</td>
              <td class="col-name ys-lb-sticky-col" style="position:sticky;left:0;z-index:2;padding:8px 10px;font-weight:600;white-space:nowrap">
                <button type="button" onclick="openLeaderboardPlayer(${idx})" style="background:none;border:none;padding:0;color:var(--accent-primary-text);font:inherit;font-weight:600;cursor:pointer;text-align:left;text-decoration:underline;text-decoration-color:rgba(96,165,250,.35);text-underline-offset:3px">${_esc(p.name)}</button>
              </td>
              <td class="td-muted" style="padding:8px 9px;text-align:left;white-space:nowrap">${_esc(p.teams.join(', ') || p.team || '—')}</td>
              <td class="td-num" style="padding:8px 8px">${p.gp}</td>
              ${cats.map(c => `<td class="td-num" style="padding:8px 8px;white-space:nowrap${c.id === cat.id ? ';font-weight:700;color:var(--accent-primary)' : ''}">${fmtCatCell(c, p)}</td>`).join('')}
            </tr>
          `).join('')}
        </tbody>
      </table></div>
    </div>`;

  return controlsBar + podiumHtml + tableHtml;
}

export function setLeaderboardField(field, value) {
  _lb[field] = value;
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
