import { state } from '../../shared/config/state.js';
import {
  filterMatchesByScope,
  aggregatePlayerStats,
  fmtPctStr,
} from '../../shared/utils/match-utils.js';
import { iconFilter, iconTrophy } from '../../shared/ui/icons.js';
import { UI_CARD_HEADER_CLS, UI_CARD_TITLE_CLS, uiButton, uiEmptyState } from '../../shared/ui/ui.js';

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
    id: 'fg_pct',
    perGame: { label: 'FG%', title: 'Field Goal %', getVal: p => (p.fga > 0 ? (p.fgm / p.fga) * 100 : -1), fmt: p => fmtPctStr(p.fgm, p.fga) },
    total: { label: 'FG%', title: 'Field Goal %', getVal: p => (p.fga > 0 ? (p.fgm / p.fga) * 100 : -1), fmt: p => fmtPctStr(p.fgm, p.fga) },
  },
  {
    id: 'fg3_pct',
    perGame: { label: '3P%', title: '3-Point Field Goal %', getVal: p => (p.pa3 > 0 ? (p.pm3 / p.pa3) * 100 : -1), fmt: p => fmtPctStr(p.pm3, p.pa3) },
    total: { label: '3P%', title: '3-Point Field Goal %', getVal: p => (p.pa3 > 0 ? (p.pm3 / p.pa3) * 100 : -1), fmt: p => fmtPctStr(p.pm3, p.pa3) },
  },
  {
    id: 'ft_pct',
    perGame: { label: 'FT%', title: 'Free Throw %', getVal: p => (p.fta > 0 ? (p.ftm / p.fta) * 100 : -1), fmt: p => fmtPctStr(p.ftm, p.fta) },
    total: { label: 'FT%', title: 'Free Throw %', getVal: p => (p.fta > 0 ? (p.ftm / p.fta) * 100 : -1), fmt: p => fmtPctStr(p.ftm, p.fta) },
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
  return maxGp <= 1 ? 1 : Math.ceil(maxGp * 0.7);
}

export function getMinEfgFga(playersAgg) {
  const minGp = getMinGp(playersAgg);
  return Math.max(5, minGp * 5);
}

export function getMin3pa(playersAgg) {
  const minGp = getMinGp(playersAgg);
  return Math.max(3, Math.ceil(minGp * 1.5));
}

export function getMinFta(playersAgg) {
  const minGp = getMinGp(playersAgg);
  return Math.max(4, minGp * 2);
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
  return uiEmptyState({
    icon: iconFilter(24),
    title: 'Select a Competition or Filter Above',
    description: helperText,
    className: 'rounded-2xl border border-border-subtle bg-surface',
  });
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
  const min3pa = getMin3pa(playersAgg);
  const minFta = getMinFta(playersAgg);
  const minAst = getMinAst(playersAgg);
  const isFgPct = cat.id === 'fg_pct';
  const is3pPct = cat.id === 'fg3_pct';
  const isFtPct = cat.id === 'ft_pct';
  const isEfg = cat.id === 'efg';
  const isTs = cat.id === 'ts';
  const isPctQualified = isFgPct || isEfg || isTs;
  const isAstTo = cat.id === 'ast_to';
  const applyGpFilter = _lb.mode === 'per_game';

  const displayRows = playersAgg.filter(p => {
    if (applyGpFilter && (p.gp || 0) < minGp) return false;
    if (isPctQualified) {
      if (p.fga < minEfgFga) return false;
      if (applyGpFilter && (p.fga / (p.gp || 1)) < 5) return false;
      if (isTs) return p.tsPctVal != null;
      if (isEfg) return p.efgPctVal != null;
      return p.fga > 0;
    }
    if (is3pPct) {
      if (p.pa3 < min3pa) return false;
      if (applyGpFilter && (p.pa3 / (p.gp || 1)) < 1.5) return false;
      return p.pa3 > 0;
    }
    if (isFtPct) {
      if (p.fta < minFta) return false;
      if (applyGpFilter && (p.fta / (p.gp || 1)) < 2) return false;
      return p.fta > 0;
    }
    if (isAstTo) {
      return (p.ast || 0) >= minAst;
    }
    return true;
  });

  const totalCat = getLeaderboardCategories('total').find(c => c.id === cat.id) || cat;
  displayRows.sort((a, b) => {
    const diff = cat.getVal(b) - cat.getVal(a);
    if (diff !== 0) return diff;
    const totalDiff = totalCat.getVal(b) - totalCat.getVal(a);
    if (totalDiff !== 0) return totalDiff;
    if ((b.gp || 0) !== (a.gp || 0)) return (b.gp || 0) - (a.gp || 0);
    return (_lb.mode === 'total' ? b.pts - a.pts : b.ppg - a.ppg) || a.name.localeCompare(b.name);
  });

  window._lbRows = displayRows;

  const qualParts = [];
  if (applyGpFilter) qualParts.push(`min ${minGp} GP`);
  if (isPctQualified && playersAgg.length) qualParts.push(applyGpFilter ? `min ${minEfgFga} FGA, 5.0 FGA/G` : `min ${minEfgFga} FGA`);
  if (is3pPct && playersAgg.length) qualParts.push(applyGpFilter ? `min ${min3pa} 3PA, 1.5 3PA/G` : `min ${min3pa} 3PA`);
  if (isFtPct && playersAgg.length) qualParts.push(applyGpFilter ? `min ${minFta} FTA, 2.0 FTA/G` : `min ${minFta} FTA`);
  if (isAstTo && playersAgg.length) qualParts.push(`min ${minAst} AST`);

  const controlsBar = `
    <section class="rounded-2xl border border-border-subtle bg-card p-4 sm:p-5">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex flex-wrap gap-2">
          ${cats.map(c => uiButton({ label: c.label, variant: _lb.category === c.id ? 'primary' : 'secondary', size: 'sm', onclick: `setLeaderboardField('category', '${c.id}')` })).join('')}
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <div class="inline-flex h-9 items-center gap-0.5 rounded-[10px] border border-border-subtle bg-elevated/85 p-0.5" role="group" aria-label="Leaderboard Mode">
            <button type="button" class="${_segBtnClass(_lb.mode === 'per_game')}" onclick="setLeaderboardField('mode', 'per_game')">Per Game</button>
            <button type="button" class="${_segBtnClass(_lb.mode === 'total')}" onclick="setLeaderboardField('mode', 'total')">Total</button>
          </div>
        </div>
      </div>
    </section>`;

  if (!displayRows.length) {
    const emptyMsg = (isPctQualified || is3pPct || isFtPct || isAstTo) && playersAgg.length
      ? `No players meet the qualification threshold (${qualParts.join(', ')}) for ${cat.label} in the selected filters.`
      : applyGpFilter && playersAgg.length
        ? `No players meet the minimum ${minGp} GP qualification in the selected filters.`
        : 'No completed match player stats found for the selected filters.';
    return controlsBar + uiEmptyState({
      icon: `<span class="text-amber-court">${iconTrophy(22)}</span>`,
      title: 'No Leaderboard Data',
      description: emptyMsg,
      className: 'rounded-2xl border border-border-subtle bg-surface',
    });
  }

  const fmtFgCell = p => (p.fga > 0 ? `${fmtPctStr(p.fgm, p.fga)} <span class="td-muted text-[11px]">(${p.fgm}/${p.fga})</span>` : '—');
  const fmt3pCell = p => (p.pa3 > 0 ? `${fmtPctStr(p.pm3, p.pa3)} <span class="td-muted text-[11px]">(${p.pm3}/${p.pa3})</span>` : '—');
  const fmtFtCell = p => (p.fta > 0 ? `${fmtPctStr(p.ftm, p.fta)} <span class="td-muted text-[11px]">(${p.ftm}/${p.fta})</span>` : '—');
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
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 mb-5">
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
          <div class="rounded-[10px] border border-border-subtle bg-card px-[18px] py-4 shadow-sm cursor-pointer tabular-nums transition-transform hover:-translate-y-0.5 ${m.card}" onclick="openLeaderboardPlayer(${idx})">
            <div class="mb-1.5 flex items-center justify-between">
              <span class="inline-flex items-center px-2 py-0.5 text-[11px] font-semibold rounded-full whitespace-nowrap ${m.badge}">#${idx + 1} ${cat.label}</span>
              <span class="text-[11px] text-slate-400">${p.gp} GP</span>
            </div>
            <div class="truncate text-[15px] font-bold text-slate-100">${_esc(p.name)}</div>
            <div class="mb-1.5 truncate text-xs text-slate-400">${_esc(p.team || '—')}</div>
            <div class="text-[28px] font-extrabold leading-[1.1] tabular-nums text-slate-100">${cat.fmt(p)}</div>
            <div class="mt-1 text-[11px] text-slate-400">${(isEfg || isFgPct) ? `${p.fgm}/${p.fga} FG · ` : is3pPct ? `${p.pm3}/${p.pa3} 3P · ` : isFtPct ? `${p.ftm}/${p.fta} FT · ` : ''}${secondaryLine}</div>
          </div>`;
      }).join('')}
    </div>`;

  const fmtCatCell = (c, p) => (
    c.id === 'fg_pct' ? fmtFgCell(p)
      : c.id === 'fg3_pct' ? fmt3pCell(p)
        : c.id === 'ft_pct' ? fmtFtCell(p)
          : c.id === 'efg' ? fmtEfgCell(p)
            : c.id === 'ts' ? fmtTsCell(p)
              : c.fmt(p)
  );
  const qualBadgeText = isPctQualified
    ? `Min. ${minEfgFga} FGA${applyGpFilter ? ' (5.0 FGA/G)' : ''}`
    : is3pPct
      ? `Min. ${min3pa} 3PA${applyGpFilter ? ' (1.5 3PA/G)' : ''}`
      : isFtPct
        ? `Min. ${minFta} FTA${applyGpFilter ? ' (2.0 FTA/G)' : ''}`
        : isAstTo
          ? `Min. ${minAst} AST`
          : '';
  const tableHtml = `
    <div class="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5 shadow-sm">
      <div class="${UI_CARD_HEADER_CLS}">
        <span class="${UI_CARD_TITLE_CLS}">Competition Leaderboard — ${cat.title}</span>
        ${qualBadgeText ? `<span class="text-xs text-slate-400">${qualBadgeText}</span>` : ''}
      </div>
      <div class="overflow-x-auto rounded-[10px] border border-border-subtle bg-surface"><table class="bs-tbl">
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
      await import('../players/directory/index.js');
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
