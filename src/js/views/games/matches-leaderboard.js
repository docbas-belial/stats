import { state } from '../../config/state.js';
import {
  filterMatchesByScope,
  aggregatePlayerStats,
  fmtPctStr,
} from '../../core/match-utils.js';
import { iconFilter, iconTrophy } from '../../core/icons.js';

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

const _SEG_BASE_CLS = 'h-7 cursor-pointer whitespace-nowrap rounded-[7px] border-0 px-2.5 text-xs font-bold transition-colors';
function _segBtnClass(isActive) {
  return `${_SEG_BASE_CLS} ${isActive ? 'active bg-brand text-white' : 'bg-transparent text-slate-400 hover:text-slate-200'}`;
}

function _hasActiveScope() {
  const s = state.gamesScope || {};
  return Boolean(s.year || s.competition || s.level || s.ageGroup || s.gender);
}

function _renderScopePromptCard(helperText) {
  return `<div class="card empty-state flex flex-col items-center justify-center gap-2 rounded-2xl border border-border-subtle bg-surface px-6 py-11 text-center">
    <div class="mb-1 inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-border-subtle bg-elevated/70 text-slate-400">${iconFilter(24)}</div>
    <div class="empty-state-title">Select a Competition or Filter Above</div>
    <div class="text-[13px] text-slate-400">${_esc(helperText)}</div>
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
          <div class="inline-flex h-9 items-center gap-0.5 rounded-[10px] border border-border-subtle bg-elevated/85 p-0.5" role="group" aria-label="Qualification Filter">
            <button type="button" class="${_segBtnClass(_lb.qualifiedOnly)}" onclick="setLeaderboardField('qualifiedOnly', true)">Qualified (≥${minGp} GP)</button>
            <button type="button" class="${_segBtnClass(!_lb.qualifiedOnly)}" onclick="setLeaderboardField('qualifiedOnly', false)">All Players</button>
          </div>` : '';

  const controlsBar = `
    <section class="rounded-2xl border border-border-subtle bg-card p-4 sm:p-5">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex flex-wrap gap-2">
          ${cats.map(c => `
            <button type="button" class="btn btn-sm ${_lb.category === c.id ? 'btn-primary' : 'btn-secondary'}" onclick="setLeaderboardField('category', '${c.id}')">${c.label}</button>
          `).join('')}
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <span class="text-xs text-slate-400">${summaryText}</span>
          ${qualToggleHtml}
          <div class="inline-flex h-9 items-center gap-0.5 rounded-[10px] border border-border-subtle bg-elevated/85 p-0.5" role="group" aria-label="Leaderboard Mode">
            <button type="button" class="${_segBtnClass(_lb.mode === 'per_game')}" onclick="setLeaderboardField('mode', 'per_game')">Per Game</button>
            <button type="button" class="${_segBtnClass(_lb.mode === 'total')}" onclick="setLeaderboardField('mode', 'total')">Total</button>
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
      <div class="card empty-state flex flex-col items-center justify-center gap-2 rounded-2xl border border-border-subtle bg-surface px-6 py-11 text-center">
        <div class="mb-1 inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-border-subtle bg-elevated/70 text-amber-court">${iconTrophy(22)}</div>
        <div class="empty-state-title">No Leaderboard Data</div>
        <div class="mt-1 text-[13px] text-slate-400">${emptyMsg}</div>
      </div>`;
  }

  const fmtEfgCell = p => {
    const pct = p.efgPctVal != null ? `${p.efgPctVal.toFixed(1)}%` : fmtPctStr(p.fgm, p.fga);
    return p.fga > 0 ? `${pct} <span class="td-muted text-[11px]">(${p.fga} FGA)</span>` : pct;
  };
  const fmtTsCell = p => {
    const pct = p.tsPctVal != null ? `${p.tsPctVal.toFixed(1)}%` : '—';
    return p.fga > 0 ? `${pct} <span class="td-muted text-[11px]">(${p.fga} FGA)</span>` : pct;
  };

  const medalStyles = [
    {
      card: 'border border-yellow-400/55 border-l-4 border-l-yellow-400 bg-gradient-to-br from-yellow-400/15 via-surface to-surface',
      badge: 'border border-yellow-400/40 bg-yellow-400/20 text-yellow-300',
    },
    {
      card: 'border border-slate-400/50 border-l-4 border-l-slate-300 bg-gradient-to-br from-slate-400/15 via-surface to-surface',
      badge: 'border border-slate-400/40 bg-slate-400/20 text-slate-200',
    },
    {
      card: 'border border-amber-court/55 border-l-4 border-l-amber-court bg-gradient-to-br from-amber-court/15 via-surface to-surface',
      badge: 'border border-amber-court/40 bg-amber-court/20 text-amber-300',
    },
  ];

  const top3 = displayRows.slice(0, 3);
  const podiumHtml = `
    <div class="grid-3 mb-5">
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
          <div class="stat-tile cursor-pointer tabular-nums transition-transform hover:-translate-y-0.5 ${m.card}" onclick="openLeaderboardPlayer(${idx})">
            <div class="mb-1.5 flex items-center justify-between">
              <span class="inline-flex items-center px-2 py-0.5 text-[11px] font-semibold rounded-full whitespace-nowrap ${m.badge}">#${idx + 1} ${cat.label}</span>
              <span class="text-[11px] text-slate-400">${p.gp} GP</span>
            </div>
            <div class="truncate text-[15px] font-bold text-slate-100">${_esc(p.name)}</div>
            <div class="mb-1.5 truncate text-xs text-slate-400">${_esc(p.team || '—')}</div>
            <div class="stat-tile-value">${cat.fmt(p)}</div>
            <div class="mt-1 text-[11px] text-slate-400">${isEfg ? `${p.fga} FGA · ` : ''}${secondaryLine}</div>
          </div>`;
      }).join('')}
    </div>`;

  const fmtCatCell = (c, p) => (c.id === 'efg' ? fmtEfgCell(p) : c.id === 'ts' ? fmtTsCell(p) : c.fmt(p));
  const tableHtml = `
    <div class="card rounded-2xl border border-border-subtle bg-surface">
      <div class="card-header">
        <span class="card-title">Competition Leaderboard — ${cat.title}</span>
        ${isPctQualified ? `<span class="text-xs text-slate-400">Min. ${minEfgFga} FGA</span>` : isAstTo ? `<span class="text-xs text-slate-400">Min. ${minAst} AST</span>` : ''}
      </div>
      <div class="tbl-wrap overflow-x-auto"><table class="bs-tbl">
        <thead><tr>
          <th class="px-2 py-2">#</th>
          <th class="col-name sticky left-0 z-[3] bg-elevated px-2.5 py-2 text-left">Player</th>
          <th class="px-2.5 py-2 text-left">Team</th>
          <th class="px-2 py-2">GP</th>
          ${cats.map(c => `<th class="whitespace-nowrap px-2 py-2 ${c.id === cat.id ? 'text-brand-light' : ''}">${c.label}</th>`).join('')}
        </tr></thead>
        <tbody>
          ${displayRows.map((p, idx) => `
            <tr class="group">
              <td class="px-2 py-2 font-bold tabular-nums ${idx < 3 ? 'text-brand-light' : 'text-slate-400'}">${idx + 1}</td>
              <td class="col-name sticky left-0 z-[2] whitespace-nowrap bg-surface px-2.5 py-2 font-semibold group-hover:bg-elevated">
                <button type="button" onclick="openLeaderboardPlayer(${idx})" class="cursor-pointer border-0 bg-transparent p-0 text-left font-semibold text-brand-light underline decoration-brand-light/35 underline-offset-[3px]">${_esc(p.name)}</button>
              </td>
              <td class="td-muted whitespace-nowrap px-2.5 py-2 text-left">${_esc(p.teams.join(', ') || p.team || '—')}</td>
              <td class="td-num px-2 py-2 tabular-nums">${p.gp}</td>
              ${cats.map(c => `<td class="td-num whitespace-nowrap px-2 py-2 tabular-nums ${c.id === cat.id ? 'font-bold text-brand-light' : ''}">${fmtCatCell(c, p)}</td>`).join('')}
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
