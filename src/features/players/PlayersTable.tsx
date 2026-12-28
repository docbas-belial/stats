import { useMemo } from 'react';
import { computePlayerDerived } from '@/js/shared/utils/match-utils.js';
import { _fmtMinutes } from '@/js/features/players/directory/data.js';
import { canWriteData } from '@/js/app/auth.js';
import { CheckIcon, PlusIcon, UsersIcon } from '@/components/ui';
import type { Player } from '@/types';

export interface PlayerAggStats {
  gp: number;
  minsSum: number;
  minsGp: number;
  pts: number;
  fgm: number;
  fga: number;
  pm3: number;
  pa3: number;
  orb: number;
  drb: number;
  trb: number;
  ast: number;
  stl: number;
  blk: number;
  tov: number;
  pf: number;
  fta: number;
  ftm: number;
  teams: Set<string>;
}

export type PlayerSortKey =
  | 'number' | 'name' | 'gp' | 'min' | 'pts' | 'fgPct' | 'pm3' | 'p3Pct'
  | 'ftPct' | 'orb' | 'drb' | 'trb' | 'ast' | 'stl' | 'blk' | 'tov' | 'pf'
  | 'eff' | 'efgPct';

interface PlayersTableProps {
  active: Player[];
  inactive: Player[];
  statsByPid: Record<string, PlayerAggStats | undefined>;
  statMode: 'average' | 'total';
  sortKey: PlayerSortKey;
  sortDir: 'asc' | 'desc';
  statusMenuPid: string | null;
  onChangeStatMode: (mode: 'average' | 'total') => void;
  onSort: (key: PlayerSortKey) => void;
  onOpenPlayerStats: (playerId: string) => void;
  onToggleStatusMenu: (playerId: string | null) => void;
  onSetStatus: (playerId: string, nextStatus: 'active' | 'inactive') => void;
  onAddPlayer: () => void;
}

const HEAD_CELL_CLS =
  'px-2 py-[9px] text-[10.5px] whitespace-nowrap cursor-pointer select-none transition-colors hover:text-white hover:bg-elevated/90 font-bold uppercase tracking-wider';
const BODY_CELL_CLS =
  'px-2 py-[9px] text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums';

function computeEff(c: PlayerAggStats) {
  return c.pts + c.trb + c.ast + c.stl + c.blk - c.tov - (c.fga - c.fgm) - (c.fta - c.ftm);
}

function getSortValue(p: Player, c: PlayerAggStats | undefined, key: PlayerSortKey, isTotal: boolean): string | number {
  const gp = c?.gp || 0;
  const div = isTotal ? 1 : Math.max(1, gp);
  const effTotal = c ? computeEff(c) : -999;
  switch (key) {
    case 'number': return Number(p.number ?? 999);
    case 'name': return String(p.name || '').toLowerCase();
    case 'gp': return gp;
    case 'min': return c && gp > 0 ? c.minsSum / div : -1;
    case 'pts': return c && gp > 0 ? c.pts / div : -1;
    case 'fgPct': return c && c.fga > 0 ? c.fgm / c.fga : -1;
    case 'pm3': return c && gp > 0 ? c.pm3 / div : -1;
    case 'p3Pct': return c && c.pa3 > 0 ? c.pm3 / c.pa3 : -1;
    case 'ftPct': return c && c.fta > 0 ? c.ftm / c.fta : -1;
    case 'orb': return c && gp > 0 ? (c.orb || 0) / div : -1;
    case 'drb': return c && gp > 0 ? c.drb / div : -1;
    case 'trb': return c && gp > 0 ? c.trb / div : -1;
    case 'ast': return c && gp > 0 ? c.ast / div : -1;
    case 'stl': return c && gp > 0 ? c.stl / div : -1;
    case 'blk': return c && gp > 0 ? c.blk / div : -1;
    case 'tov': return c && gp > 0 ? c.tov / div : -1;
    case 'pf': return c && gp > 0 ? c.pf / div : -1;
    case 'eff': return gp > 0 ? effTotal / div : -999;
    case 'efgPct': return c && c.fga > 0 ? (c.fgm + 0.5 * (c.pm3 || 0)) / c.fga : -1;
    default: return Number(p.number ?? 999);
  }
}

export function PlayersTable({
  active,
  inactive,
  statsByPid,
  statMode,
  sortKey,
  sortDir,
  statusMenuPid,
  onChangeStatMode,
  onSort,
  onOpenPlayerStats,
  onToggleStatusMenu,
  onSetStatus,
  onAddPlayer,
}: PlayersTableProps) {
  const isTotal = statMode === 'total';
  const all = useMemo(() => [...active, ...inactive], [active, inactive]);

  const leaders = useMemo(() => {
    const withStats = all
      .map(p => {
        const c = statsByPid[p.id];
        if (!c || !c.gp) return null;
        return {
          player: p,
          gp: c.gp,
          ppg: c.pts / c.gp,
          rpg: c.trb / c.gp,
          apg: c.ast / c.gp,
          effAvg: computeEff(c) / c.gp,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    return {
      count: withStats.length,
      topScorer: [...withStats].sort((a, b) => b.ppg - a.ppg)[0] || null,
      topRebounder: [...withStats].sort((a, b) => b.rpg - a.rpg)[0] || null,
      topPlaymaker: [...withStats].sort((a, b) => b.apg - a.apg)[0] || null,
      topEff: [...withStats].sort((a, b) => b.effAvg - a.effAvg)[0] || null,
    };
  }, [all, statsByPid]);

  const sortList = (list: Player[]) =>
    [...list].sort((a, b) => {
      const va = getSortValue(a, statsByPid[a.id], sortKey, isTotal);
      const vb = getSortValue(b, statsByPid[b.id], sortKey, isTotal);
      if (typeof va === 'string' && typeof vb === 'string') {
        return sortDir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
      }
      const diff = Number(va) - Number(vb);
      if (diff !== 0) return sortDir === 'asc' ? diff : -diff;
      return String(a.name || '').localeCompare(String(b.name || ''));
    });

  const sortedActive = useMemo(() => sortList(active), [active, statsByPid, sortKey, sortDir, isTotal]);
  const sortedInactive = useMemo(() => sortList(inactive), [inactive, statsByPid, sortKey, sortDir, isTotal]);

  if (!all.length) {
    return (
      <section className="rounded-2xl border border-border-subtle bg-surface px-6 py-11 text-center">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-brand/30 bg-brand/15 text-brand-light">
          <UsersIcon size={24} />
        </div>
        <div className="text-base font-extrabold text-white">No players found</div>
        <div className="mt-1 text-xs text-slate-400">
          {canWriteData() ? 'Add your first player or adjust the active filters above.' : 'Adjust the active filters above.'}
        </div>
        {canWriteData() && (
          <button
            type="button"
            onClick={onAddPlayer}
            className="mt-3.5 inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-transparent bg-brand px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-500"
          >
            <PlusIcon size={14} />
            <span>Add Player</span>
          </button>
        )}
      </section>
    );
  }

  const indicator = (key: PlayerSortKey) => (sortKey === key ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '');

  const renderHead = () => (
    <tr className="border-b border-border-subtle bg-surface/90 text-slate-400">
      <th className={`${HEAD_CELL_CLS} text-center`} title="Jersey Number" onClick={() => onSort('number')}>#{indicator('number')}</th>
      <th className={`${HEAD_CELL_CLS} sticky left-0 z-[3] border-r border-border-subtle bg-surface text-left`} title="Player Name" onClick={() => onSort('name')}>Player{indicator('name')}</th>
      <th className="cursor-default px-2 py-[9px] text-center text-[10.5px] font-bold tracking-wider whitespace-nowrap uppercase">Status</th>
      <th className={`${HEAD_CELL_CLS} text-center`} onClick={() => onSort('gp')}>GP{indicator('gp')}</th>
      <th className={`${HEAD_CELL_CLS} text-center`} onClick={() => onSort('min')}>MIN{indicator('min')}</th>
      <th className={`${HEAD_CELL_CLS} text-center`} onClick={() => onSort('pts')}>{isTotal ? 'PTS' : 'PPG'}{indicator('pts')}</th>
      <th className={`${HEAD_CELL_CLS} text-center`} onClick={() => onSort('fgPct')}>FG{indicator('fgPct')}</th>
      <th className={`${HEAD_CELL_CLS} text-center`} onClick={() => onSort('fgPct')}>FG%{indicator('fgPct')}</th>
      <th className={`${HEAD_CELL_CLS} text-center`} onClick={() => onSort('pm3')}>3P{indicator('pm3')}</th>
      <th className={`${HEAD_CELL_CLS} text-center`} onClick={() => onSort('p3Pct')}>3P%{indicator('p3Pct')}</th>
      <th className={`${HEAD_CELL_CLS} text-center`} onClick={() => onSort('ftPct')}>FT{indicator('ftPct')}</th>
      <th className={`${HEAD_CELL_CLS} text-center`} onClick={() => onSort('ftPct')}>FT%{indicator('ftPct')}</th>
      <th className={`${HEAD_CELL_CLS} text-center`} onClick={() => onSort('orb')}>ORB{indicator('orb')}</th>
      <th className={`${HEAD_CELL_CLS} text-center`} onClick={() => onSort('drb')}>DRB{indicator('drb')}</th>
      <th className={`${HEAD_CELL_CLS} text-center`} onClick={() => onSort('trb')}>{isTotal ? 'REB' : 'RPG'}{indicator('trb')}</th>
      <th className={`${HEAD_CELL_CLS} text-center`} onClick={() => onSort('ast')}>{isTotal ? 'AST' : 'APG'}{indicator('ast')}</th>
      <th className={`${HEAD_CELL_CLS} text-center`} onClick={() => onSort('stl')}>{isTotal ? 'STL' : 'SPG'}{indicator('stl')}</th>
      <th className={`${HEAD_CELL_CLS} text-center`} onClick={() => onSort('blk')}>{isTotal ? 'BLK' : 'BPG'}{indicator('blk')}</th>
      <th className={`${HEAD_CELL_CLS} text-center`} onClick={() => onSort('tov')}>TOV{indicator('tov')}</th>
      <th className={`${HEAD_CELL_CLS} text-center`} onClick={() => onSort('pf')}>PF{indicator('pf')}</th>
      <th className={`${HEAD_CELL_CLS} text-center`} onClick={() => onSort('eff')}>EFF{indicator('eff')}</th>
      <th className={`${HEAD_CELL_CLS} text-center`} onClick={() => onSort('efgPct')}>eFG%{indicator('efgPct')}</th>
    </tr>
  );

  const renderRow = (p: Player) => {
    const c = statsByPid[p.id];
    const initials = (p.name || '?').split(' ').map(s => s[0]).join('').slice(0, 2).toUpperCase();
    const gp = c?.gp || 0;
    const div = isTotal ? 1 : Math.max(1, gp);
    const fmtStat = (val: number) => (gp > 0 ? (isTotal ? String(Math.round(val)) : (val / div).toFixed(1)) : '—');
    const fmtPair = (made: number, att: number) => (
      gp > 0 ? (isTotal ? `${made}/${att}` : `${(made / div).toFixed(1)}/${(att / div).toFixed(1)}`) : '—'
    );
    const derived = c ? computePlayerDerived(c) : null;
    const effTotal = derived ? derived.eff : 0;
    const effColor = gp > 0 ? (effTotal >= 0 ? 'text-emerald-400' : 'text-rose-400') : 'text-slate-400';
    const teamSub = c && c.teams.size ? [...c.teams].join(', ') : (p.notes || '');
    const isActive = p.status === 'active';

    return (
      <tr
        key={p.id}
        className="group cursor-pointer transition hover:bg-elevated/70"
        onClick={() => onOpenPlayerStats(p.id)}
        title="Click to inspect player stats"
      >
        <td className={`${BODY_CELL_CLS} text-slate-400`}>{p.number != null ? p.number : '—'}</td>
        <td className="sticky left-0 z-[2] border-r border-border-subtle bg-card px-2 py-[9px] text-left text-[12.5px] whitespace-nowrap group-hover:bg-elevated">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border border-brand/40 bg-brand/20 text-[11px] font-extrabold tracking-[0.03em] text-brand-light">
              {initials}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate font-semibold text-white">{p.name}</span>
                {p.position && (
                  <span className="rounded bg-elevated px-[5px] py-px font-mono text-[10px] text-slate-300">{p.position}</span>
                )}
              </div>
              {teamSub && <div className="max-w-[190px] truncate text-[11px] text-slate-400">{teamSub}</div>}
            </div>
          </div>
        </td>
        <td className="relative px-2 py-[9px] text-center whitespace-nowrap" onClick={e => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => onToggleStatusMenu(statusMenuPid === p.id ? null : p.id)}
            title="Change player status"
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-bold transition hover:brightness-110 ${
              isActive
                ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-400'
                : 'border-slate-500/35 bg-slate-500/15 text-slate-400'
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${isActive ? 'bg-emerald-500' : 'bg-slate-500'}`} />
            <span>{isActive ? 'Active' : 'Inactive'}</span>
          </button>
          {statusMenuPid === p.id && (
            <div className="absolute left-1/2 z-40 mt-1.5 min-w-[140px] -translate-x-1/2 rounded-[10px] border border-border-subtle bg-surface p-1.5 text-left shadow-2xl">
              <div className="px-2 pt-1 pb-1.5 text-[10px] font-bold tracking-[0.06em] text-slate-400 uppercase">Change Status</div>
              {(['active', 'inactive'] as const).map(st => (
                <button
                  key={st}
                  type="button"
                  onClick={() => onSetStatus(p.id, st)}
                  className={`flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-[7px] text-[13px] text-slate-100 transition ${
                    st === 'active' ? 'hover:bg-emerald-500/15' : 'hover:bg-slate-400/15'
                  }`}
                >
                  <span className={`h-2 w-2 shrink-0 rounded-full ${st === 'active' ? 'bg-emerald-500' : 'bg-slate-500'}`} />
                  <span>{st === 'active' ? 'Active' : 'Inactive'}</span>
                  {(p.status || 'active') === st && (
                    <span className={`ml-auto ${st === 'active' ? 'text-emerald-400' : 'text-slate-400'}`}>
                      <CheckIcon size={12} />
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </td>
        <td className={`${BODY_CELL_CLS} text-slate-300`}>{gp || '—'}</td>
        <td className={`${BODY_CELL_CLS} text-slate-300`}>{c && c.minsGp > 0 ? _fmtMinutes(c.minsSum, isTotal ? 1 : c.minsGp) : '—'}</td>
        <td className={`${BODY_CELL_CLS} font-bold text-brand-light`}>{fmtStat(c?.pts || 0)}</td>
        <td className={`${BODY_CELL_CLS} text-slate-200`}>{fmtPair(c?.fgm || 0, c?.fga || 0)}</td>
        <td className={`${BODY_CELL_CLS} text-slate-200`}>{derived?.fgPctVal != null ? `${derived.fgPctVal.toFixed(1)}%` : '—'}</td>
        <td className={`${BODY_CELL_CLS} text-slate-300`}>{fmtPair(c?.pm3 || 0, c?.pa3 || 0)}</td>
        <td className={`${BODY_CELL_CLS} text-slate-300`}>{derived?.p3PctVal != null ? `${derived.p3PctVal.toFixed(1)}%` : '—'}</td>
        <td className={`${BODY_CELL_CLS} text-slate-300`}>{fmtPair(c?.ftm || 0, c?.fta || 0)}</td>
        <td className={`${BODY_CELL_CLS} text-slate-300`}>{derived?.ftPctVal != null ? `${derived.ftPctVal.toFixed(1)}%` : '—'}</td>
        <td className={`${BODY_CELL_CLS} text-slate-300`}>{fmtStat(c?.orb || 0)}</td>
        <td className={`${BODY_CELL_CLS} text-slate-300`}>{fmtStat(c?.drb || 0)}</td>
        <td className={`${BODY_CELL_CLS} font-semibold text-slate-200`}>{fmtStat(c?.trb || 0)}</td>
        <td className={`${BODY_CELL_CLS} text-slate-200`}>{fmtStat(c?.ast || 0)}</td>
        <td className={`${BODY_CELL_CLS} text-slate-300`}>{fmtStat(c?.stl || 0)}</td>
        <td className={`${BODY_CELL_CLS} text-slate-300`}>{fmtStat(c?.blk || 0)}</td>
        <td className={`${BODY_CELL_CLS} text-slate-300`}>{fmtStat(c?.tov || 0)}</td>
        <td className={`${BODY_CELL_CLS} text-amber-court`}>{fmtStat(c?.pf || 0)}</td>
        <td className={`${BODY_CELL_CLS} font-bold ${effColor}`}>{gp > 0 ? (isTotal ? String(Math.round(effTotal)) : (effTotal / gp).toFixed(1)) : '—'}</td>
        <td className={`${BODY_CELL_CLS} font-semibold text-cyan-400`}>{derived?.efgPctVal != null ? `${derived.efgPctVal.toFixed(1)}%` : '—'}</td>
      </tr>
    );
  };

  const renderFooter = (list: Player[]) => {
    const statsList = list.map(p => statsByPid[p.id]).filter((c): c is PlayerAggStats => Boolean(c && c.gp > 0));
    if (!statsList.length) return null;
    const sum = (key: keyof PlayerAggStats) => statsList.reduce((acc, c) => acc + (Number(c[key]) || 0), 0);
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
    const derived = computePlayerDerived({
      pts: totPts, fgm: totFgm, fga: totFga, pm3: totPm3, pa3: totPa3, ftm: totFtm, fta: totFta,
      orb: totOrb, drb: 0, trb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, gp: maxGp,
    });

    return (
      <tfoot className="border-t-2 border-border-subtle bg-surface font-extrabold text-white">
        <tr>
          <td className={`${BODY_CELL_CLS} text-slate-400`}>—</td>
          <td className="sticky left-0 z-[2] border-r border-border-subtle bg-surface px-2 py-[9px] text-left text-[12.5px] whitespace-nowrap text-brand-light">
            ROSTER TOTAL ({statsList.length} PL)
          </td>
          <td className={BODY_CELL_CLS}>—</td>
          <td className={BODY_CELL_CLS}>{maxGp}</td>
          <td className={BODY_CELL_CLS}>{_fmtMinutes(sum('minsSum'), 1)}</td>
          <td className={`${BODY_CELL_CLS} text-brand-light`}>{totPts}</td>
          <td className={BODY_CELL_CLS}>{totFgm}/{totFga}</td>
          <td className={BODY_CELL_CLS}>{derived.fgPctVal != null ? `${derived.fgPctVal.toFixed(1)}%` : '—'}</td>
          <td className={BODY_CELL_CLS}>{totPm3}/{totPa3}</td>
          <td className={BODY_CELL_CLS}>{derived.p3PctVal != null ? `${derived.p3PctVal.toFixed(1)}%` : '—'}</td>
          <td className={BODY_CELL_CLS}>{totFtm}/{totFta}</td>
          <td className={BODY_CELL_CLS}>{derived.ftPctVal != null ? `${derived.ftPctVal.toFixed(1)}%` : '—'}</td>
          <td className={BODY_CELL_CLS}>{totOrb}</td>
          <td className={BODY_CELL_CLS}>{totDrb}</td>
          <td className={BODY_CELL_CLS}>{totTrb}</td>
          <td className={BODY_CELL_CLS}>{totAst}</td>
          <td className={BODY_CELL_CLS}>{totStl}</td>
          <td className={BODY_CELL_CLS}>{totBlk}</td>
          <td className={BODY_CELL_CLS}>{totTov}</td>
          <td className={`${BODY_CELL_CLS} text-amber-court`}>{totPf}</td>
          <td className={`${BODY_CELL_CLS} text-emerald-400`}>{totEff}</td>
          <td className={`${BODY_CELL_CLS} text-cyan-400`}>{derived.efgPctVal != null ? `${derived.efgPctVal.toFixed(1)}%` : '—'}</td>
        </tr>
      </tfoot>
    );
  };

  return (
    <>
      {leaders.count > 0 && (
        <section className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
          <div className="rounded-xl border border-border-subtle bg-card px-4.5 py-4">
            <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">Roster Count</div>
            <div className="mt-1.5 font-mono text-2xl leading-[1.15] font-extrabold text-white tabular-nums sm:text-3xl">{all.length}</div>
            <div className="mt-1.5 text-xs text-slate-400">{active.length} Active · {inactive.length} Inactive</div>
          </div>
          <div className="rounded-xl border border-border-subtle bg-card px-4.5 py-4">
            <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">Scoring Leader</div>
            <div className="mt-1.5 font-mono text-2xl leading-[1.15] font-extrabold text-brand-light tabular-nums sm:text-3xl">
              {leaders.topScorer ? `${leaders.topScorer.ppg.toFixed(1)} PPG` : '—'}
            </div>
            <div className="mt-1.5 truncate text-xs text-slate-300">{leaders.topScorer?.player.name || '—'}</div>
          </div>
          <div className="rounded-xl border border-border-subtle bg-card px-4.5 py-4">
            <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">Rebound Leader</div>
            <div className="mt-1.5 font-mono text-2xl leading-[1.15] font-extrabold text-amber-court tabular-nums sm:text-3xl">
              {leaders.topRebounder ? `${leaders.topRebounder.rpg.toFixed(1)} RPG` : '—'}
            </div>
            <div className="mt-1.5 truncate text-xs text-slate-300">{leaders.topRebounder?.player.name || '—'}</div>
          </div>
          <div className="rounded-xl border border-border-subtle bg-card px-4.5 py-4">
            <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">Efficiency Leader</div>
            <div className="mt-1.5 font-mono text-2xl leading-[1.15] font-extrabold text-emerald-400 tabular-nums sm:text-3xl">
              {leaders.topEff ? `${leaders.topEff.effAvg.toFixed(1)} EFF` : '—'}
            </div>
            <div className="mt-1.5 truncate text-xs text-slate-300">
              {leaders.topEff?.player.name || '—'}
              {leaders.topPlaymaker && leaders.topPlaymaker.apg > 0
                ? ` · AST: ${leaders.topPlaymaker.player.name.split(' ')[0]} (${leaders.topPlaymaker.apg.toFixed(1)})`
                : ''}
            </div>
          </div>
        </section>
      )}

      <section className="rounded-2xl border border-border-subtle bg-surface px-5.5 py-5">
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-extrabold tracking-wider text-slate-200 uppercase">Active ({active.length})</span>
            <span className="hidden text-[11px] text-slate-500 sm:inline">• Click player to inspect stats · Click column header to sort</span>
          </div>
          <div className="inline-flex gap-[3px] rounded-xl border border-border-subtle bg-card p-[3px]">
            {(['average', 'total'] as const).map(mode => (
              <button
                key={mode}
                type="button"
                onClick={() => onChangeStatMode(mode)}
                className={`cursor-pointer rounded-lg px-3 py-[5px] text-xs font-semibold transition ${
                  statMode === mode ? 'bg-brand text-white shadow' : 'text-slate-400 hover:text-white'
                }`}
              >
                {mode === 'average' ? 'Per Game' : 'Total'}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-hidden rounded-xl border border-border-subtle bg-card">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>{renderHead()}</thead>
              <tbody className="divide-y divide-border-subtle/80">
                {sortedActive.length ? sortedActive.map(renderRow) : (
                  <tr><td colSpan={22} className="p-6 text-center text-slate-400">No players</td></tr>
                )}
              </tbody>
              {renderFooter(sortedActive)}
            </table>
          </div>
        </div>
      </section>

      {inactive.length > 0 && (
        <section className="rounded-2xl border border-border-subtle bg-surface px-5.5 py-5">
          <div className="mb-3.5 flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold tracking-wider text-slate-300 uppercase">Inactive / Archived ({inactive.length})</span>
            <span className="font-mono text-[11px] text-slate-500">{isTotal ? 'Season Totals' : 'Per-Game Averages'}</span>
          </div>
          <div className="overflow-hidden rounded-xl border border-border-subtle bg-card">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>{renderHead()}</thead>
                <tbody className="divide-y divide-border-subtle/80">{sortedInactive.map(renderRow)}</tbody>
                {renderFooter(sortedInactive)}
              </table>
            </div>
          </div>
        </section>
      )}
    </>
  );
}
