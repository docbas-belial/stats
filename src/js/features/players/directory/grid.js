import { canWriteData } from '../../../../app/auth.js';
import { computePlayerDerived } from '../../../../shared/utils/match-utils.js';
import { uiButton } from '../../../../shared/ui/ui.js';
import { iconCheck, iconPlus } from '../../../../shared/ui/icons.js';
import { _fmtMinutes, safeHtml } from './data.js';

export function renderPlayersGrid(active, inactive, careerByPid = {}, {
  statMode = 'average',
  sortKey = 'number',
  sortDir = 'asc',
} = {}) {
  const all = [...active, ...inactive];
  if (!all.length) {
    return `<section class="rounded-2xl border border-border-subtle bg-surface px-6 py-11 text-center">
      <div class="w-12 h-12 rounded-2xl bg-brand/15 border border-brand/30 text-brand-light flex items-center justify-center mx-auto mb-3">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 00-3-3.87"/><path d="M16 3.13a4 4 0 010 7.75"/></svg>
      </div>
      <div class="text-base font-extrabold text-white">No players found</div>
      <div class="text-xs text-slate-400 mt-1">${canWriteData() ? 'Add your first player or adjust the active filters above.' : 'Adjust the active filters above.'}</div>
      ${canWriteData() ? uiButton({ label: 'Add Player', icon: iconPlus(14), variant: 'primary', size: 'sm', className: 'mt-3.5', onclick: 'showPlayerModal()' }) : ''}
    </section>`;
  }

  // Compute roster leaders when game stats exist in the current scope
  const withStats = all
    .map(p => {
      const c = careerByPid[p.id];
      const gp = c?.gp || 0;
      if (!gp) return null;
      const effTotal = c.pts + c.trb + c.ast + c.stl + c.blk - c.tov - (c.fga - c.fgm) - (c.fta - c.ftm);
      return {
        player: p,
        gp,
        ppg: c.pts / gp,
        rpg: c.trb / gp,
        apg: c.ast / gp,
        effAvg: effTotal / gp,
      };
    })
    .filter(Boolean);

  const topScorer = [...withStats].sort((a, b) => b.ppg - a.ppg)[0] || null;
  const topRebounder = [...withStats].sort((a, b) => b.rpg - a.rpg)[0] || null;
  const topPlaymaker = [...withStats].sort((a, b) => b.apg - a.apg)[0] || null;
  const topEff = [...withStats].sort((a, b) => b.effAvg - a.effAvg)[0] || null;

  const leaderStrip = withStats.length ? `
    <section class="grid grid-cols-2 lg:grid-cols-4 gap-3.5 mb-5">
      <div class="rounded-xl bg-card border border-border-subtle px-4.5 py-4">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Roster Count</div>
        <div class="mt-1.5 leading-[1.15] text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-white">${all.length}</div>
        <div class="mt-1.5 text-xs text-slate-400">${active.length} Active · ${inactive.length} Inactive</div>
      </div>

      <div class="rounded-xl bg-card border border-border-subtle px-4.5 py-4">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Scoring Leader</div>
        <div class="mt-1.5 leading-[1.15] text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-brand-light">${topScorer ? `${topScorer.ppg.toFixed(1)} PPG` : '—'}</div>
        <div class="mt-1.5 text-xs text-slate-300 truncate">${topScorer ? safeHtml(topScorer.player.name) : '—'}</div>
      </div>

      <div class="rounded-xl bg-card border border-border-subtle px-4.5 py-4">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Rebound Leader</div>
        <div class="mt-1.5 leading-[1.15] text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-amber-court">${topRebounder ? `${topRebounder.rpg.toFixed(1)} RPG` : '—'}</div>
        <div class="mt-1.5 text-xs text-slate-300 truncate">${topRebounder ? safeHtml(topRebounder.player.name) : '—'}</div>
      </div>

      <div class="rounded-xl bg-card border border-border-subtle px-4.5 py-4">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Efficiency Leader</div>
        <div class="mt-1.5 leading-[1.15] text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-emerald-400">${topEff ? `${topEff.effAvg.toFixed(1)} EFF` : '—'}</div>
        <div class="mt-1.5 text-xs text-slate-300 truncate">${topEff ? safeHtml(topEff.player.name) : '—'}${topPlaymaker && topPlaymaker.apg > 0 ? ` · AST: ${safeHtml(topPlaymaker.player.name.split(' ')[0])} (${topPlaymaker.apg.toFixed(1)})` : ''}</div>
      </div>
    </section>` : '';

  const isTotal = statMode === 'total';
  const sortIndicator = key => (sortKey === key ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '');
  const thSort = (key, label, align = 'center', title = '', extraClass = '') =>
    `<th class="px-2 py-[9px] text-[10.5px] whitespace-nowrap cursor-pointer select-none transition-colors hover:text-white hover:bg-elevated/90 text-${align} font-bold uppercase tracking-wider ${extraClass}" ${title ? `title="${title}"` : ''} onclick="sortPlayersBy('${key}')">${label}${sortIndicator(key)}</th>`;

  const headCols = `<tr class="bg-surface/90 text-slate-400 border-b border-border-subtle">
    ${thSort('number', '#', 'center', 'Jersey Number')}
    ${thSort('name', 'Player', 'left', 'Player Name', 'sticky left-0 z-[3] bg-surface border-r border-border-subtle')}
    <th class="px-2 py-[9px] text-[10.5px] whitespace-nowrap text-center font-bold uppercase tracking-wider cursor-default">Status</th>
    ${thSort('gp', 'GP', 'center', 'Games Played')}
    ${thSort('min', 'MIN', 'center', isTotal ? 'Total Minutes' : 'Minutes Per Game')}
    ${thSort('pts', isTotal ? 'PTS' : 'PPG', 'center', isTotal ? 'Total Points' : 'Points Per Game')}
    ${thSort('fgPct', 'FG', 'center', 'Field Goals Made / Attempted')}
    ${thSort('fgPct', 'FG%', 'center', 'Field Goal Percentage')}
    ${thSort('pm3', '3P', 'center', '3-Pointers Made / Attempted')}
    ${thSort('p3Pct', '3P%', 'center', '3-Point Percentage')}
    ${thSort('ftPct', 'FT', 'center', 'Free Throws Made / Attempted')}
    ${thSort('ftPct', 'FT%', 'center', 'Free Throw Percentage')}
    ${thSort('orb', 'ORB', 'center', 'Offensive Rebounds')}
    ${thSort('drb', 'DRB', 'center', 'Defensive Rebounds')}
    ${thSort('trb', isTotal ? 'REB' : 'RPG', 'center', 'Total Rebounds')}
    ${thSort('ast', isTotal ? 'AST' : 'APG', 'center', 'Assists')}
    ${thSort('stl', isTotal ? 'STL' : 'SPG', 'center', 'Steals')}
    ${thSort('blk', isTotal ? 'BLK' : 'BPG', 'center', 'Blocks')}
    ${thSort('tov', 'TOV', 'center', 'Turnovers')}
    ${thSort('pf', 'PF', 'center', 'Personal Fouls')}
    ${thSort('eff', 'EFF', 'center', 'Efficiency Rating')}
    ${thSort('efgPct', 'eFG%', 'center', 'Effective Field Goal Percentage')}
  </tr>`;

  const getSortVal = p => {
    const c = careerByPid[p.id];
    const gp = c?.gp || 0;
    const div = isTotal ? 1 : Math.max(1, gp);
    const effTotal = c ? (c.pts + c.trb + c.ast + c.stl + c.blk - c.tov - (c.fga - c.fgm) - (c.fta - c.ftm)) : -999;
    switch (sortKey) {
      case 'number': return p.number ?? 999;
      case 'name': return String(p.name || '').toLowerCase();
      case 'gp': return gp;
      case 'min': return gp > 0 ? (c.minsSum / div) : -1;
      case 'pts': return gp > 0 ? (c.pts / div) : -1;
      case 'fgPct': return c && c.fga > 0 ? (c.fgm / c.fga) : -1;
      case 'pm3': return gp > 0 ? (c.pm3 / div) : -1;
      case 'p3Pct': return c && c.pa3 > 0 ? (c.pm3 / c.pa3) : -1;
      case 'ftPct': return c && c.fta > 0 ? (c.ftm / c.fta) : -1;
      case 'orb': return gp > 0 ? ((c.orb || 0) / div) : -1;
      case 'drb': return gp > 0 ? (c.drb / div) : -1;
      case 'trb': return gp > 0 ? (c.trb / div) : -1;
      case 'ast': return gp > 0 ? (c.ast / div) : -1;
      case 'stl': return gp > 0 ? (c.stl / div) : -1;
      case 'blk': return gp > 0 ? (c.blk / div) : -1;
      case 'tov': return gp > 0 ? (c.tov / div) : -1;
      case 'pf': return gp > 0 ? (c.pf / div) : -1;
      case 'eff': return gp > 0 ? (effTotal / div) : -999;
      case 'efgPct': return c && c.fga > 0 ? ((c.fgm + 0.5 * (c.pm3 || 0)) / c.fga) : -1;
      default: return p.number ?? 999;
    }
  };

  const sortPlayersList = list => [...list].sort((a, b) => {
    const va = getSortVal(a);
    const vb = getSortVal(b);
    if (typeof va === 'string' && typeof vb === 'string') {
      return sortDir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
    }
    const diff = (Number(va) || 0) - (Number(vb) || 0);
    if (diff !== 0) return sortDir === 'asc' ? diff : -diff;
    return String(a.name || '').localeCompare(String(b.name || ''));
  });

  const sortedActive = sortPlayersList(active);
  const sortedInactive = sortPlayersList(inactive);

  const buildFooterHtml = list => {
    const statsList = list.map(p => careerByPid[p.id]).filter(c => c && c.gp > 0);
    if (!statsList.length) return '';
    const sum = key => statsList.reduce((acc, c) => acc + (Number(c[key]) || 0), 0);
    const totMins = sum('minsSum');
    const totPts = sum('pts');
    const totFgm = sum('fgm');
    const totFga = sum('fga');
    const totPm3 = sum('pm3');
    const totPa3 = sum('pa3');
    const totFtm = sum('ftm');
    const totFta = sum('fta');
    const totOrb = sum('orb');
    const totDrb = sum('drb');
    const totTrb = sum('trb');
    const totAst = sum('ast');
    const totStl = sum('stl');
    const totBlk = sum('blk');
    const totTov = sum('tov');
    const totPf = sum('pf');
    const totEff = totPts + totTrb + totAst + totStl + totBlk - totTov - (totFga - totFgm) - (totFta - totFtm);
    const maxGp = Math.max(1, ...statsList.map(c => c.gp));

    const totDerived = computePlayerDerived({
      pts: totPts, fgm: totFgm, fga: totFga, pm3: totPm3, pa3: totPa3, ftm: totFtm, fta: totFta,
      orb: totOrb, drb: 0, trb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, gp: maxGp,
    });
    const fgPct = totDerived.fgPctVal != null ? `${totDerived.fgPctVal.toFixed(1)}%` : '—';
    const p3Pct = totDerived.p3PctVal != null ? `${totDerived.p3PctVal.toFixed(1)}%` : '—';
    const ftPct = totDerived.ftPctVal != null ? `${totDerived.ftPctVal.toFixed(1)}%` : '—';
    const efgPct = totDerived.efgPctVal != null ? `${totDerived.efgPctVal.toFixed(1)}%` : '—';

    return `<tfoot class="border-t-2 border-border-subtle bg-surface font-extrabold text-white">
      <tr>
        <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono text-slate-400">—</td>
        <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-left sticky left-0 z-[2] bg-surface border-r border-border-subtle text-brand-light">ROSTER TOTAL (${statsList.length} PL)</td>
        <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center">—</td>
        <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums">${maxGp}</td>
        <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums">${_fmtMinutes(totMins, 1)}</td>
        <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums text-brand-light">${totPts}</td>
        <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums">${totFgm}/${totFga}</td>
        <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums">${fgPct}</td>
        <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums">${totPm3}/${totPa3}</td>
        <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums">${p3Pct}</td>
        <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums">${totFtm}/${totFta}</td>
        <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums">${ftPct}</td>
        <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums">${totOrb}</td>
        <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums">${totDrb}</td>
        <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums">${totTrb}</td>
        <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums">${totAst}</td>
        <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums">${totStl}</td>
        <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums">${totBlk}</td>
        <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums">${totTov}</td>
        <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums text-amber-court">${totPf}</td>
        <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums text-emerald-400">${totEff}</td>
        <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums text-cyan-400">${efgPct}</td>
      </tr>
    </tfoot>`;
  };

  const makeTable = (list, colspan = 22) => list.length
    ? list.map(p => playerRow(p, careerByPid[p.id], statMode)).join('')
    : `<tr><td colspan="${colspan}" class="text-center text-slate-400 p-6">No players</td></tr>`;

  const modeToggleHtml = `
    <div class="inline-flex rounded-xl bg-card border border-border-subtle p-[3px] gap-[3px]">
      <button type="button" class="px-3 py-[5px] rounded-lg text-xs font-semibold transition cursor-pointer ${!isTotal ? 'bg-brand text-white shadow' : 'text-slate-400 hover:text-white'}" onclick="changePlayersStatMode('average')">Per Game</button>
      <button type="button" class="px-3 py-[5px] rounded-lg text-xs font-semibold transition cursor-pointer ${isTotal ? 'bg-brand text-white shadow' : 'text-slate-400 hover:text-white'}" onclick="changePlayersStatMode('total')">Total</button>
    </div>`;

  return `${leaderStrip}
  <section class="rounded-2xl border border-border-subtle bg-surface px-5.5 py-5 ${inactive.length ? 'mb-5' : ''}">
    <div class="mb-3.5 flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <span class="text-xs font-extrabold uppercase tracking-wider text-slate-200">Active (${active.length})</span>
        <span class="text-[11px] text-slate-500 hidden sm:inline">• Click player to inspect stats · Click column header to sort</span>
      </div>
      ${modeToggleHtml}
    </div>
    <div class="rounded-xl overflow-hidden border border-border-subtle bg-card">
      <div class="overflow-x-auto">
        <table class="w-full text-xs border-collapse">
          <thead>${headCols}</thead>
          <tbody class="divide-y divide-border-subtle/80">${makeTable(sortedActive)}</tbody>
          ${buildFooterHtml(sortedActive)}
        </table>
      </div>
    </div>
  </section>
  ${inactive.length ? `<section class="rounded-2xl border border-border-subtle bg-surface px-5.5 py-5">
    <div class="mb-3.5 flex items-center justify-between gap-2">
      <span class="text-xs font-extrabold uppercase tracking-wider text-slate-300">Inactive / Archived (${inactive.length})</span>
      <span class="text-[11px] font-mono text-slate-500">${isTotal ? 'Season Totals' : 'Per-Game Averages'}</span>
    </div>
    <div class="rounded-xl overflow-hidden border border-border-subtle bg-card">
      <div class="overflow-x-auto">
        <table class="w-full text-xs border-collapse">
          <thead>${headCols}</thead>
          <tbody class="divide-y divide-border-subtle/80">${makeTable(sortedInactive)}</tbody>
          ${buildFooterHtml(sortedInactive)}
        </table>
      </div>
    </div>
  </section>` : ''}`;
}

export function playerRow(p, c, statMode = 'average') {
  const initials = (p.name || '?').split(' ').map(s => s[0]).join('').slice(0, 2).toUpperCase();
  const gp = c?.gp || 0;
  const isTotal = statMode === 'total';
  const div = isTotal ? 1 : Math.max(1, gp);
  const fmtStat = val => (gp > 0 ? (isTotal ? String(Math.round(val)) : (val / div).toFixed(1)) : '—');
  const fmtPair = (made, att) => {
    if (gp <= 0) return '—';
    return isTotal ? `${made}/${att}` : `${(made / div).toFixed(1)}/${(att / div).toFixed(1)}`;
  };

  const minVal = c && c.minsGp > 0 ? _fmtMinutes(c.minsSum, isTotal ? 1 : c.minsGp) : '—';
  const ptsVal = fmtStat(c?.pts || 0);
  const cardDerived = c ? computePlayerDerived(c) : null;
  const fgPair = fmtPair(c?.fgm || 0, c?.fga || 0);
  const fgPct = cardDerived?.fgPctVal != null ? `${cardDerived.fgPctVal.toFixed(1)}%` : '—';
  const p3Pair = fmtPair(c?.pm3 || 0, c?.pa3 || 0);
  const p3Pct = cardDerived?.p3PctVal != null ? `${cardDerived.p3PctVal.toFixed(1)}%` : '—';
  const ftPair = fmtPair(c?.ftm || 0, c?.fta || 0);
  const ftPct = cardDerived?.ftPctVal != null ? `${cardDerived.ftPctVal.toFixed(1)}%` : '—';
  const efgPct = cardDerived?.efgPctVal != null ? `${cardDerived.efgPctVal.toFixed(1)}%` : '—';

  const orbVal = fmtStat(c?.orb || 0);
  const drbVal = fmtStat(c?.drb || 0);
  const rebVal = fmtStat(c?.trb || 0);
  const astVal = fmtStat(c?.ast || 0);
  const stlVal = fmtStat(c?.stl || 0);
  const blkVal = fmtStat(c?.blk || 0);
  const tovVal = fmtStat(c?.tov || 0);
  const pfVal = fmtStat(c?.pf || 0);

  const effTotal = cardDerived ? cardDerived.eff : 0;
  const effVal = gp > 0 ? (isTotal ? String(Math.round(effTotal)) : (effTotal / gp).toFixed(1)) : '—';
  const effColorClass = gp > 0 ? (effTotal >= 0 ? 'text-emerald-400' : 'text-rose-400') : 'text-slate-400';

  const teamSub = c && c.teams.size ? [...c.teams].join(', ') : (p.notes || '');
  const isActive = p.status === 'active';

  return `<tr class="group hover:bg-elevated/70 transition cursor-pointer" onclick="showPlayerStats('${p.id}')" title="Click to inspect player stats">
    <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums text-slate-400">${p.number != null ? safeHtml(p.number) : '—'}</td>
    <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-left sticky left-0 z-[2] bg-card group-hover:bg-elevated border-r border-border-subtle">
      <div class="flex items-center gap-2.5 min-w-0">
        <div class="w-8 h-8 rounded-[9px] shrink-0 inline-flex items-center justify-center text-[11px] font-extrabold tracking-[0.03em] bg-brand/20 border border-brand/40 text-brand-light">${safeHtml(initials)}</div>
        <div class="min-w-0">
          <div class="flex items-center gap-1.5">
            <span class="font-semibold text-white truncate">${safeHtml(p.name)}</span>
            ${p.position ? `<span class="rounded bg-elevated px-[5px] py-px text-[10px] font-mono text-slate-300">${safeHtml(p.position)}</span>` : ''}
          </div>
          ${teamSub ? `<div class="text-[11px] text-slate-400 truncate max-w-[190px]">${safeHtml(teamSub)}</div>` : ''}
        </div>
      </div>
    </td>
    <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center" onclick="event.stopPropagation()">
      <button type="button" class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold cursor-pointer border transition hover:brightness-110 ${isActive ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-400' : 'bg-slate-500/15 border-slate-500/35 text-slate-400'}" onclick="showStatusPopup(event, '${p.id}', '${p.status || 'active'}')" title="Change player status">
        <span class="w-1.5 h-1.5 rounded-full ${isActive ? 'bg-emerald-500' : 'bg-slate-500'}"></span>
        <span>${isActive ? 'Active' : 'Inactive'}</span>
      </button>
    </td>
    <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums text-slate-300">${gp || '—'}</td>
    <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums text-slate-300">${minVal}</td>
    <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums font-bold text-brand-light">${ptsVal}</td>
    <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums text-slate-200">${fgPair}</td>
    <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums text-slate-200">${fgPct}</td>
    <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums text-slate-300">${p3Pair}</td>
    <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums text-slate-300">${p3Pct}</td>
    <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums text-slate-300">${ftPair}</td>
    <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums text-slate-300">${ftPct}</td>
    <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums text-slate-300">${orbVal}</td>
    <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums text-slate-300">${drbVal}</td>
    <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums font-semibold text-slate-200">${rebVal}</td>
    <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums text-slate-200">${astVal}</td>
    <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums text-slate-300">${stlVal}</td>
    <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums text-slate-300">${blkVal}</td>
    <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums text-slate-300">${tovVal}</td>
    <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums text-amber-court">${pfVal}</td>
    <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums font-bold ${effColorClass}">${effVal}</td>
    <td class="px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums font-semibold text-cyan-400">${efgPct}</td>
  </tr>`;
}

// ---- Status popup (click on badge) ----
export function showStatusPopup(event, playerId, currentStatus) {
  event.stopPropagation();
  document.getElementById('status-popup')?.remove();

  const popup = document.createElement('div');
  popup.id = 'status-popup';
  popup.className = 'fixed z-[3000] bg-surface border border-border-subtle rounded-[10px] p-1.5 shadow-2xl min-w-[150px]';

  const rect = event.target.getBoundingClientRect();
  popup.style.top = (rect.bottom + 6) + 'px';
  popup.style.left = Math.max(12, rect.left - 40) + 'px';

  popup.innerHTML = `
    <div class="text-[10px] font-bold text-slate-400 px-2 pt-1 pb-1.5 uppercase tracking-[0.06em]">Change Status</div>
    <button type="button" onclick="setPlayerStatus('${playerId}','active')"
      class="flex items-center gap-2 w-full px-2.5 py-[7px] bg-transparent border-0 cursor-pointer text-slate-100 rounded-md text-[13px] hover:bg-emerald-500/15 transition">
      <span class="w-2 h-2 rounded-full bg-emerald-500 shrink-0"></span>
      <span>Active</span>
      ${currentStatus === 'active' ? `<span class="ml-auto text-emerald-400">${iconCheck(12)}</span>` : ''}
    </button>
    <button type="button" onclick="setPlayerStatus('${playerId}','inactive')"
      class="flex items-center gap-2 w-full px-2.5 py-[7px] bg-transparent border-0 cursor-pointer text-slate-100 rounded-md text-[13px] hover:bg-slate-400/15 transition">
      <span class="w-2 h-2 rounded-full bg-slate-500 shrink-0"></span>
      <span>Inactive</span>
      ${currentStatus === 'inactive' ? `<span class="ml-auto text-slate-400">${iconCheck(12)}</span>` : ''}
    </button>`;

  document.body.appendChild(popup);
  const close = (e) => { if (!popup.contains(e.target)) { popup.remove(); document.removeEventListener('click', close); } };
  setTimeout(() => document.addEventListener('click', close), 10);
}
