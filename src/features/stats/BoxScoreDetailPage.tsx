import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { navigate } from '@/app/router.js';
import { state } from '@/shared/config/state.js';
import { audit, getSetting, now, txGet, txGetAll, txPut, uuid } from '@/shared/db/index.js';
import { loadMatchMetaMap } from '@/shared/utils/match-utils.js';
import {
  _BS_FILTER_STORAGE_KEY,
  _buildGsHomeNumberMap,
  _getGsMatchData,
  _getMatchPlayerNumber,
  _getMatchShotChartData,
  _loadSavedBoxScoreFilters,
  _normalizePlayerBox,
  _saveBoxScoreFilters,
  _sumPlayerBoxes,
} from '@/features/stats/boxscore/helpers.js';
import {
  _filterMatchShotChart,
  _renderMatchShotChart,
  setBoxScoreShotChartViewMode,
  toggleBoxScoreShotChartZonePct,
} from '@/features/stats/boxscore/shot-chart.js';
import { useToast } from '@/components/shell';
import { AlertIcon, DownloadIcon, StatsIcon, TargetIcon } from '@/components/ui';
import type { Match, MatchRoster, Player, PlayerMatchStat, TeamMatchStat } from '@/types';

interface BoxRowStats {
  pts: number;
  fgm: number;
  fga: number;
  pm2: number;
  pa2: number;
  pm3: number;
  pa3: number;
  ftm: number;
  fta: number;
  orb: number;
  drb: number;
  trb: number;
  ast: number;
  tov: number;
  stl: number;
  blk: number;
  pf: number;
}

interface GsBoxRow extends Partial<BoxRowStats> {
  name?: string;
  number?: string | number | null;
  minutes?: number | string | null;
  minsText?: string | null;
}

interface GsMatchData {
  homeBox?: GsBoxRow[];
  awayBox?: GsBoxRow[];
  [key: string]: unknown;
}

interface PlayerStatItem {
  p: Player;
  matchNumber: string | number | null;
  stats: BoxRowStats;
  minutes: number | string | null;
  minsText: string | null;
  editableNumber: boolean;
}

const TH_CLS = 'px-2 py-2 text-[10.5px] font-bold tracking-wider uppercase whitespace-nowrap border-r border-border-subtle/90 last:border-r-0';
const TH_NUM_CLS = `${TH_CLS} text-center`;
const TD_BASE_CLS = 'p-2 border-r border-border-subtle/85 border-b border-border-subtle/70 font-mono last:border-r-0';
const TD_CLS = `${TD_BASE_CLS} text-center`;
const STICKY_NO_CLS = 'sticky left-0 z-[2] min-w-[42px] text-center bg-elevated';
const STICKY_NAME_CLS = 'sticky left-[42px] z-[2] bg-elevated shadow-[4px_0_10px_-4px_rgba(0,0,0,0.65)] font-sans text-left px-2.5 sm:px-3 max-w-[115px] sm:max-w-none truncate whitespace-nowrap';

const SCORING_BREAKDOWN_ITEMS: Array<{
  key: keyof Pick<TeamMatchStat, 'pts_paint' | 'pts_from_tov' | 'pts_fastbreak' | 'pts_second_chance' | 'pts_bench'>;
  label: string;
}> = [
  { key: 'pts_paint', label: 'Points in the Paint' },
  { key: 'pts_from_tov', label: 'Points from Turnovers' },
  { key: 'pts_fastbreak', label: 'Fastbreak Points' },
  { key: 'pts_second_chance', label: 'Second Chance Points' },
  { key: 'pts_bench', label: 'Bench Points' },
];

function pct(m: number, a: number) {
  return a > 0 ? `${((m / a) * 100).toFixed(1)}%` : '—';
}

function minFmt(m: number | string | null | undefined) {
  if (m == null || m === '' || Number.isNaN(Number(m))) return '—';
  const total = Math.round(Number(m) * 60);
  const mm = Math.floor(total / 60);
  const ss = total % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

function effOf(s: BoxRowStats) {
  return (s.pts + s.trb + s.ast + s.stl + s.blk) - (s.fga - s.fgm) - (s.fta - s.ftm) - s.tov;
}

function slugPart(val: string) {
  return String(val || 'team')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'team';
}

function FibaHead({ first }: { first: React.ReactNode }) {
  return (
    <tr className="border-b border-border-subtle bg-surface/90 text-slate-400">
      {first}
      <th className={TH_NUM_CLS}>PTS</th>
      <th className={TH_NUM_CLS}>FGA</th><th className={TH_NUM_CLS}>FGM</th><th className={TH_NUM_CLS}>FG%</th>
      <th className={TH_NUM_CLS}>2PT M</th><th className={TH_NUM_CLS}>2PT A</th><th className={TH_NUM_CLS}>2PT%</th>
      <th className={TH_NUM_CLS}>3PT M</th><th className={TH_NUM_CLS}>3PT A</th><th className={TH_NUM_CLS}>3PT%</th>
      <th className={TH_NUM_CLS}>FT A</th><th className={TH_NUM_CLS}>FT M</th><th className={TH_NUM_CLS}>FT%</th>
      <th className={TH_NUM_CLS}>ORB</th><th className={TH_NUM_CLS}>DRB</th><th className={TH_NUM_CLS}>REB</th>
      <th className={TH_NUM_CLS}>AST</th><th className={TH_NUM_CLS}>TO</th><th className={TH_NUM_CLS}>STL</th>
      <th className={TH_NUM_CLS}>BLK</th><th className={TH_NUM_CLS}>PF</th><th className={TH_NUM_CLS}>EFF</th>
    </tr>
  );
}

function FibaCells({ s }: { s: BoxRowStats }) {
  const eff = effOf(s);
  return (
    <>
      <td className={TD_CLS}>{s.fga}</td><td className={TD_CLS}>{s.fgm}</td><td className={`${TD_CLS} text-brand-light`}>{pct(s.fgm, s.fga)}</td>
      <td className={TD_CLS}>{s.pm2}</td><td className={TD_CLS}>{s.pa2}</td><td className={TD_CLS}>{pct(s.pm2, s.pa2)}</td>
      <td className={TD_CLS}>{s.pm3}</td><td className={TD_CLS}>{s.pa3}</td><td className={TD_CLS}>{pct(s.pm3, s.pa3)}</td>
      <td className={TD_CLS}>{s.fta}</td><td className={TD_CLS}>{s.ftm}</td><td className={TD_CLS}>{pct(s.ftm, s.fta)}</td>
      <td className={TD_CLS}>{s.orb}</td><td className={TD_CLS}>{s.drb}</td><td className={`${TD_CLS} font-bold text-slate-50`}>{s.trb}</td>
      <td className={TD_CLS}>{s.ast}</td>
      <td className={`${TD_CLS} text-rose-400`}>{s.tov}</td>
      <td className={TD_CLS}>{s.stl}</td><td className={TD_CLS}>{s.blk}</td>
      <td className={`${TD_CLS} text-amber-court`}>{s.pf}</td>
      <td className={`${TD_CLS} font-extrabold ${eff >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{eff}</td>
    </>
  );
}

function TeamScoringBreakdownCards({
  teamStat,
  oppStat,
  teamTotalPts,
  oppName,
}: {
  teamStat: TeamMatchStat | null;
  oppStat: TeamMatchStat | null;
  teamTotalPts: number;
  oppName: string;
}) {
  const hasAny = Boolean(teamStat && SCORING_BREAKDOWN_ITEMS.some(item => teamStat[item.key] != null));
  return (
    <div className="mt-4 border-t border-border-subtle pt-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-extrabold tracking-wider text-slate-200 uppercase">Scoring Breakdown</span>
        <span className="font-mono text-[11px] text-slate-400">vs {oppName}</span>
      </div>
      {!hasAny ? (
        <div className="rounded-xl border border-subtle bg-elevated px-4 py-4 text-center text-xs text-slate-400">
          No scoring breakdown data synced for this match yet. Run <strong className="text-slate-200">Sync Now</strong> in Sync Competitions to populate Points in the Paint, Turnovers, Fastbreak, Second Chance, and Bench points.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {SCORING_BREAKDOWN_ITEMS.map(item => {
            const rawTeam = teamStat?.[item.key];
            const rawOpp = oppStat?.[item.key];
            const hasTeam = rawTeam != null && Number.isFinite(Number(rawTeam));
            const hasOpp = rawOpp != null && Number.isFinite(Number(rawOpp));
            const teamVal = hasTeam ? Number(rawTeam) : 0;
            const oppVal = hasOpp ? Number(rawOpp) : 0;
            let barPct = 0;
            if (hasTeam && hasOpp) {
              barPct = (teamVal + oppVal) > 0
                ? Math.max(8, Math.min(92, (teamVal / (teamVal + oppVal)) * 100))
                : 50;
            } else if (hasTeam) {
              barPct = teamVal > 0 ? 100 : 0;
            }
            const better = hasTeam && hasOpp ? teamVal >= oppVal : true;
            const share = hasTeam && teamTotalPts > 0
              ? `${((teamVal / teamTotalPts) * 100).toFixed(1)}% of PTS`
              : null;

            return (
              <div key={item.key} className="flex flex-col rounded-xl border border-subtle bg-elevated p-4">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs leading-tight font-extrabold text-brand-light">{item.label}</span>
                  <span className="shrink-0 font-mono text-[11px] whitespace-nowrap text-slate-400 tabular-nums">
                    Opp <strong className="text-slate-200">{hasOpp ? oppVal : '—'}</strong>
                  </span>
                </div>
                <div className="mt-auto pt-2.5">
                  <div className="flex items-baseline gap-1 font-mono text-2xl font-extrabold text-white tabular-nums">
                    <span>{hasTeam ? teamVal : '—'}</span>
                    {hasTeam && <span className="text-xs font-semibold text-slate-400">PTS</span>}
                  </div>
                  <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div className={`h-full rounded-full ${better ? 'bg-brand' : 'bg-amber-court'}`} style={{ width: `${barPct}%` }} />
                  </div>
                  <div className="mt-2 text-[11px] text-slate-400 tabular-nums">
                    {hasTeam ? (share || 'Single match') : 'Not synced'}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function BoxScoreExportSheet({
  exportRef,
  match,
  homeDisplay,
  awayDisplay,
  calcHomeScore,
  calcAwayScore,
  homeWon,
  awayWon,
  diff,
  playerStats,
  awayNormalizedList,
  ts,
  awayTotalS,
  oppS,
  homeTeamStat,
  awayTeamStat,
}: {
  exportRef: React.RefObject<HTMLDivElement | null>;
  match: Match;
  homeDisplay: string;
  awayDisplay: string;
  calcHomeScore: number;
  calcAwayScore: number;
  homeWon: boolean;
  awayWon: boolean;
  diff: number;
  playerStats: PlayerStatItem[];
  awayNormalizedList: Array<{ ap: GsBoxRow; s: BoxRowStats }>;
  ts: BoxRowStats;
  awayTotalS: BoxRowStats;
  oppS: BoxRowStats;
  homeTeamStat: TeamMatchStat | null;
  awayTeamStat: TeamMatchStat | null;
}) {
  const thStyle = 'px-2 py-2 text-[10px] font-bold tracking-wider uppercase whitespace-nowrap border-r border-zinc-800 last:border-r-0 text-center bg-[#18181b] text-zinc-400';
  const tdBase = 'px-2 py-1.5 text-[11px] font-mono border-r border-zinc-800/90 border-b border-zinc-800/70 last:border-r-0 whitespace-nowrap';
  const tdNum = `${tdBase} text-center`;
  const dateLabel = match.date?.split('T')[0] || '—';
  const metaLine = [match.category, dateLabel, match.venue].filter(Boolean).join(' · ');

  const renderBreakdown = (teamStat: TeamMatchStat | null, oppStat: TeamMatchStat | null, totalPts: number, vsName: string) => {
    const hasAny = Boolean(teamStat && SCORING_BREAKDOWN_ITEMS.some(item => teamStat[item.key] != null));
    if (!hasAny) return null;
    return (
      <div className="pt-1">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[11px] font-extrabold tracking-wider text-zinc-300 uppercase">Scoring Breakdown</span>
          <span className="font-mono text-[10px] text-zinc-400">vs {vsName}</span>
        </div>
        <div className="grid grid-cols-5 gap-2.5">
          {SCORING_BREAKDOWN_ITEMS.map(item => {
            const rawTeam = teamStat?.[item.key];
            const rawOpp = oppStat?.[item.key];
            const hasTeam = rawTeam != null && Number.isFinite(Number(rawTeam));
            const hasOpp = rawOpp != null && Number.isFinite(Number(rawOpp));
            const teamVal = hasTeam ? Number(rawTeam) : 0;
            const oppVal = hasOpp ? Number(rawOpp) : 0;
            let barPct = 0;
            if (hasTeam && hasOpp) {
              barPct = (teamVal + oppVal) > 0
                ? Math.max(8, Math.min(92, (teamVal / (teamVal + oppVal)) * 100))
                : 50;
            } else if (hasTeam) {
              barPct = teamVal > 0 ? 100 : 0;
            }
            const better = hasTeam && hasOpp ? teamVal >= oppVal : true;
            const share = hasTeam && totalPts > 0 ? `${((teamVal / totalPts) * 100).toFixed(1)}% of PTS` : 'Single match';
            return (
              <div key={item.key} className="flex flex-col rounded-lg border border-zinc-800 bg-[#18181b] p-3">
                <div className="flex items-start justify-between gap-1.5">
                  <span className="text-[11px] leading-tight font-extrabold text-[#38bdf8]">{item.label}</span>
                  <span className="shrink-0 font-mono text-[10px] whitespace-nowrap text-zinc-400 tabular-nums">
                    Opp <strong className="text-zinc-200">{hasOpp ? oppVal : '—'}</strong>
                  </span>
                </div>
                <div className="mt-2.5 flex items-baseline gap-1 font-mono tabular-nums">
                  <span className="text-xl font-extrabold text-white">{hasTeam ? teamVal : '—'}</span>
                  {hasTeam && <span className="text-[10px] font-semibold text-zinc-400">PTS</span>}
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                  <div className={`h-full rounded-full ${better ? 'bg-[#2563eb]' : 'bg-[#f59e0b]'}`} style={{ width: `${barPct}%` }} />
                </div>
                <div className="mt-1.5 font-mono text-[10px] text-zinc-400 tabular-nums">{hasTeam ? share : 'Not synced'}</div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderCells = (s: BoxRowStats) => {
    const eff = effOf(s);
    return (
      <>
        <td className={tdNum}>{s.fga}</td><td className={tdNum}>{s.fgm}</td><td className={`${tdNum} text-[#38bdf8]`}>{pct(s.fgm, s.fga)}</td>
        <td className={tdNum}>{s.pm2}</td><td className={tdNum}>{s.pa2}</td><td className={tdNum}>{pct(s.pm2, s.pa2)}</td>
        <td className={tdNum}>{s.pm3}</td><td className={tdNum}>{s.pa3}</td><td className={tdNum}>{pct(s.pm3, s.pa3)}</td>
        <td className={tdNum}>{s.fta}</td><td className={tdNum}>{s.ftm}</td><td className={tdNum}>{pct(s.ftm, s.fta)}</td>
        <td className={tdNum}>{s.orb}</td><td className={tdNum}>{s.drb}</td><td className={`${tdNum} font-bold text-white`}>{s.trb}</td>
        <td className={tdNum}>{s.ast}</td><td className={`${tdNum} text-rose-400`}>{s.tov}</td>
        <td className={tdNum}>{s.stl}</td><td className={tdNum}>{s.blk}</td>
        <td className={`${tdNum} text-[#f59e0b]`}>{s.pf}</td>
        <td className={`${tdNum} font-extrabold ${eff >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{eff}</td>
      </>
    );
  };

  const renderHead = (firstLabel: React.ReactNode) => (
    <tr className="border-b border-zinc-800">
      {firstLabel}
      <th className={thStyle}>PTS</th>
      <th className={thStyle}>FGA</th><th className={thStyle}>FGM</th><th className={thStyle}>FG%</th>
      <th className={thStyle}>2PT M</th><th className={thStyle}>2PT A</th><th className={thStyle}>2PT%</th>
      <th className={thStyle}>3PT M</th><th className={thStyle}>3PT A</th><th className={thStyle}>3PT%</th>
      <th className={thStyle}>FT A</th><th className={thStyle}>FT M</th><th className={thStyle}>FT%</th>
      <th className={thStyle}>ORB</th><th className={thStyle}>DRB</th><th className={thStyle}>REB</th>
      <th className={thStyle}>AST</th><th className={thStyle}>TO</th><th className={thStyle}>STL</th>
      <th className={thStyle}>BLK</th><th className={thStyle}>PF</th><th className={thStyle}>EFF</th>
    </tr>
  );

  return (
    <div style={{ position: 'fixed', left: '-99999px', top: 0, pointerEvents: 'none', zIndex: -1 }} aria-hidden="true">
      <div
        ref={exportRef}
        className="w-[1280px] space-y-5 bg-[#09090b] p-7 text-zinc-100"
        style={{ fontFamily: "'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" }}
      >
        <div className="flex items-center justify-between border-b border-zinc-800 pb-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#2563eb]/40 bg-[#2563eb]/20 text-xs font-extrabold text-[#38bdf8]">
              YS
            </div>
            <div>
              <div className="text-xs font-extrabold tracking-wider text-white uppercase">YOUR STATS</div>
              <div className="text-[11px] text-zinc-400">Official Match Box Score</div>
            </div>
          </div>
          <div className="text-right">
            <div className="text-xs font-bold text-zinc-200">{match.competition || 'Match Box Score'}</div>
            <div className="text-[11px] text-zinc-400">{metaLine}</div>
          </div>
        </div>

        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4 rounded-xl border border-zinc-800 bg-[#18181b] px-6 py-4">
          <div className="text-center">
            <div className="mb-1 inline-flex items-center gap-2">
              <span className={`text-sm font-extrabold tracking-wider uppercase ${awayWon ? 'text-zinc-400' : 'text-[#38bdf8]'}`}>{homeDisplay}</span>
              {homeWon && (
                <span className="rounded border border-emerald-500/35 bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-extrabold tracking-wider text-emerald-400">WIN</span>
              )}
            </div>
            <div className={`font-mono text-5xl leading-none font-extrabold tabular-nums ${awayWon ? 'text-zinc-400' : 'text-white'}`}>{calcHomeScore}</div>
          </div>
          <div className="flex flex-col items-center gap-1 rounded-lg border border-zinc-800 bg-[#09090b] px-4 py-2">
            <span className="text-xs font-extrabold tracking-wider text-zinc-400">{match.status === 'live' ? 'LIVE' : 'FINAL'}</span>
            <span className="font-mono text-[11px] text-zinc-500 tabular-nums">{diff !== 0 ? `${diff > 0 ? '+' : ''}${diff} PTS` : 'VS'}</span>
          </div>
          <div className="text-center">
            <div className="mb-1 inline-flex items-center gap-2">
              <span className={`text-sm font-extrabold tracking-wider uppercase ${homeWon ? 'text-zinc-400' : 'text-rose-400'}`}>{awayDisplay}</span>
              {awayWon && (
                <span className="rounded border border-emerald-500/35 bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-extrabold tracking-wider text-emerald-400">WIN</span>
              )}
            </div>
            <div className={`font-mono text-5xl leading-none font-extrabold tabular-nums ${homeWon ? 'text-zinc-400' : 'text-white'}`}>{calcAwayScore}</div>
          </div>
        </div>

        <div className="space-y-3.5 rounded-xl border border-zinc-800 bg-[#111114] p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-[#38bdf8]" />
              <span className="text-sm font-extrabold tracking-wide text-white uppercase">{homeDisplay}</span>
            </div>
            <span className="font-mono text-xs font-bold text-[#38bdf8] tabular-nums">{calcHomeScore} PTS</span>
          </div>
          <table className="w-full border-collapse tabular-nums">
            <thead>
              {renderHead(
                <>
                  <th className={`${thStyle} w-[40px]`}>#</th>
                  <th className="border-r border-zinc-800 bg-[#18181b] px-2.5 py-2 text-left font-sans text-[10px] font-bold tracking-wider whitespace-nowrap text-zinc-400 uppercase">Player</th>
                  <th className={thStyle}>MIN</th>
                </>,
              )}
            </thead>
            <tbody>
              {playerStats.map(({ p, matchNumber, stats: s, minutes, minsText }, idx) => (
                <tr key={p.id} className={idx % 2 === 1 ? 'bg-[#18181b]/45' : ''}>
                  <td className={`${tdNum} font-semibold text-zinc-400`}>{matchNumber ?? '—'}</td>
                  <td className={`${tdBase} px-2.5 text-left font-sans font-semibold text-zinc-100`}>{p.name}</td>
                  <td className={`${tdNum} text-zinc-400`}>{minsText || minFmt(minutes)}</td>
                  <td className={`${tdNum} font-extrabold text-white`}>{s.pts}</td>
                  {renderCells(s)}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-zinc-700 bg-[#18181b] font-extrabold text-white">
                <td className={tdNum} />
                <td className={`${tdBase} px-2.5 text-left font-sans`}>TEAM TOTAL</td>
                <td className={tdNum}>—</td>
                <td className={tdNum}>{ts.pts}</td>
                {renderCells(ts)}
              </tr>
            </tfoot>
          </table>
          {renderBreakdown(homeTeamStat, awayTeamStat, calcHomeScore, awayDisplay)}
        </div>

        <div className="space-y-3.5 rounded-xl border border-zinc-800 bg-[#111114] p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
              <span className="text-sm font-extrabold tracking-wide text-white uppercase">{awayDisplay}</span>
            </div>
            <span className="font-mono text-xs font-bold text-zinc-400 tabular-nums">{calcAwayScore} PTS</span>
          </div>
          {awayNormalizedList.length > 0 ? (
            <table className="w-full border-collapse tabular-nums">
              <thead>
                {renderHead(
                  <>
                    <th className={`${thStyle} w-[40px]`}>#</th>
                    <th className="border-r border-zinc-800 bg-[#18181b] px-2.5 py-2 text-left font-sans text-[10px] font-bold tracking-wider whitespace-nowrap text-zinc-400 uppercase">Player</th>
                    <th className={thStyle}>MIN</th>
                  </>,
                )}
              </thead>
              <tbody>
                {awayNormalizedList.map(({ ap, s }, idx) => (
                  <tr key={`${ap.name || 'away'}-${idx}`} className={idx % 2 === 1 ? 'bg-[#18181b]/45' : ''}>
                    <td className={`${tdNum} font-semibold text-zinc-400`}>{ap.number ?? '—'}</td>
                    <td className={`${tdBase} px-2.5 text-left font-sans font-semibold text-zinc-100`}>{ap.name}</td>
                    <td className={`${tdNum} text-zinc-400`}>{ap.minsText || minFmt(ap.minutes)}</td>
                    <td className={`${tdNum} font-extrabold text-white`}>{s.pts}</td>
                    {renderCells(s)}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-zinc-700 bg-[#18181b] font-extrabold text-white">
                  <td className={tdNum} />
                  <td className={`${tdBase} px-2.5 text-left font-sans`}>TEAM TOTAL</td>
                  <td className={tdNum}>—</td>
                  <td className={tdNum}>{awayTotalS.pts}</td>
                  {renderCells(awayTotalS)}
                </tr>
              </tfoot>
            </table>
          ) : (
            <table className="w-full border-collapse tabular-nums">
              <thead>
                {renderHead(<th className="border-r border-zinc-800 bg-[#18181b] px-2.5 py-2 text-left font-sans text-[10px] font-bold tracking-wider whitespace-nowrap text-zinc-400 uppercase">Team</th>)}
              </thead>
              <tbody>
                <tr>
                  <td className={`${tdBase} px-2.5 text-left font-sans font-bold text-rose-400`}>{awayDisplay}</td>
                  <td className={`${tdNum} font-extrabold text-white`}>{oppS.pts}</td>
                  {renderCells(oppS)}
                </tr>
              </tbody>
            </table>
          )}
          {renderBreakdown(awayTeamStat, homeTeamStat, calcAwayScore, homeDisplay)}
        </div>

        <div className="flex items-center justify-between border-t border-zinc-800 pt-3 text-[11px] text-zinc-500">
          <span>Generated by <strong className="text-zinc-400">Your Stats</strong></span>
          <span className="font-mono">{[match.competition, dateLabel].filter(Boolean).join(' · ')}</span>
        </div>
      </div>
    </div>
  );
}

/** Dedicated DOM host for legacy shot chart markup so React never collides with innerHTML writes. */
function MatchShotChartBridge({
  mergedGs,
  homeName,
  awayName,
}: {
  mergedGs: Record<string, unknown>;
  homeName: string;
  awayName: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const win = window as unknown as Record<string, unknown>;
    win._currentGsData = mergedGs;
    win._currentGsTeams = { home: homeName, away: awayName };
    win._filterMatchShotChart = _filterMatchShotChart;
    win.setBoxScoreShotChartViewMode = setBoxScoreShotChartViewMode;
    win.toggleBoxScoreShotChartZonePct = toggleBoxScoreShotChartZonePct;
    el.innerHTML = _renderMatchShotChart(mergedGs, homeName, awayName);
    _filterMatchShotChart();
  }, [mergedGs, homeName, awayName]);

  return <div ref={ref} />;
}

export function BoxScoreDetailPage() {
  const { pushToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [match, setMatch] = useState<Match | null>(null);
  const [teamName, setTeamName] = useState('My Team');
  const [players, setPlayers] = useState<Player[]>([]);
  const [roster, setRoster] = useState<MatchRoster[]>([]);
  const [pmStats, setPmStats] = useState<PlayerMatchStat[]>([]);
  const [teamStatsRows, setTeamStatsRows] = useState<TeamMatchStat[]>([]);
  const [gsData, setGsData] = useState<GsMatchData | null>(null);
  const [shotChartData, setShotChartData] = useState<unknown[]>([]);
  const [activeTab, setActiveTab] = useState<'boxscore' | 'shotchart'>(() => (
    (state as Record<string, unknown>).bsTab === 'shotchart' ? 'shotchart' : 'boxscore'
  ));
  const [matchId, setMatchId] = useState<string | null>(() => state.selectedMatchId || null);
  const [exporting, setExporting] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);

  // React to match ID changes pushed via router history while staying mounted
  useEffect(() => {
    const onRoute = () => {
      setMatchId(state.selectedMatchId || null);
      setActiveTab((state as Record<string, unknown>).bsTab === 'shotchart' ? 'shotchart' : 'boxscore');
    };
    window.addEventListener('ys:route-change', onRoute);
    return () => window.removeEventListener('ys:route-change', onRoute);
  }, []);

  const loadDetail = useCallback(async (targetId: string | null) => {
    if (!targetId) {
      setMatch(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const m = (await txGet('matches', targetId)) as Match | null;
      if (!m) {
        setMatch(null);
        state.bsView = 'list';
        await navigate('boxscore', { historyMode: 'replace' });
        return;
      }
      const [allPlayers, matchRoster, gs, pms, tmsRows, defaultName] = await Promise.all([
        txGetAll('players') as Promise<Player[]>,
        txGetAll('match_rosters', 'match_id', m.id) as Promise<MatchRoster[]>,
        _getGsMatchData(m.id) as Promise<GsMatchData | null>,
        txGetAll('player_match_stats', 'match_id', m.id) as Promise<PlayerMatchStat[]>,
        txGetAll('team_match_stats', 'match_id', m.id) as Promise<TeamMatchStat[]>,
        getSetting('team_name'),
      ]);
      const shots = await _getMatchShotChartData(m, allPlayers, gs);
      const resolvedTeamName = String(defaultName || 'My Team');

      if (state.bsTeam) {
        _saveBoxScoreFilters();
      } else if (!_loadSavedBoxScoreFilters()) {
        try {
          const { metaByMatch } = await loadMatchMetaMap([m], getSetting);
          const mMeta = (metaByMatch as Record<string, Record<string, string | undefined>>)[m.id] || {};
          sessionStorage.setItem(_BS_FILTER_STORAGE_KEY, JSON.stringify({
            bsYear: mMeta.year || '',
            bsCompetition: mMeta.competition || m.competition || '',
            bsLevel: mMeta.level || '',
            bsAgeGroup: mMeta.ageGroup || '',
            bsGender: mMeta.gender || '',
            bsTeam: m.home_team || resolvedTeamName,
          }));
        } catch {
          // Ignore storage errors
        }
      }

      setMatch(m);
      setTeamName(resolvedTeamName);
      setPlayers(allPlayers);
      setRoster(matchRoster);
      setPmStats(pms);
      setTeamStatsRows(Array.isArray(tmsRows) ? tmsRows : []);
      setGsData(gs);
      setShotChartData(Array.isArray(shots) ? shots : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDetail(matchId);
  }, [matchId, loadDetail]);

  const handleBackToList = async () => {
    const saved = _loadSavedBoxScoreFilters() as Record<string, unknown> | null;
    state.bsView = 'list';
    state.selectedMatchId = null;
    (state as Record<string, unknown>).bsTab = 'boxscore';
    if (saved) Object.assign(state, saved);
    await navigate('boxscore');
  };

  const handleSwitchTab = (tab: 'boxscore' | 'shotchart') => {
    (state as Record<string, unknown>).bsTab = tab;
    setActiveTab(tab);
  };

  const handleNumberChange = async (playerId: string, raw: string) => {
    if (!match) return;
    const v = String(raw).trim();
    let num: number | null = null;
    if (v !== '') {
      num = Number(v);
      if (!Number.isInteger(num) || num < 0 || num > 99) {
        pushToast('Jersey number must be between 0 and 99.', 'error');
        await loadDetail(match.id);
        return;
      }
    }

    const rosterIds = roster.map(r => r.player_id);
    const rosterByPid = Object.fromEntries(roster.map(r => [r.player_id, r]));
    const gsHomeNumByName = _buildGsHomeNumberMap(gsData);
    const playerById = Object.fromEntries(players.map(p => [p.id, p]));

    if (num !== null) {
      const dupPid = rosterIds.find(pid => {
        if (pid === playerId) return false;
        const other = playerById[pid];
        if (!other) return false;
        const otherNum = _getMatchPlayerNumber(other, rosterByPid, gsHomeNumByName);
        return otherNum != null && otherNum !== '' && Number(otherNum) === num;
      });
      if (dupPid) {
        const dup = playerById[dupPid];
        pushToast(`Number ${num} is already assigned to ${dup?.name || 'another player'} in this match.`, 'error');
        await loadDetail(match.id);
        return;
      }
    }

    const existingRoster = rosterByPid[playerId];
    if (existingRoster) {
      await txPut('match_rosters', { ...existingRoster, number: num });
      await audit('match_roster', existingRoster.id, 'update', { match_id: match.id, player_id: playerId, number: num });
    } else {
      const newRoster = { id: uuid(), match_id: match.id, player_id: playerId, number: num, created_at: now() };
      await txPut('match_rosters', newRoster);
      await audit('match_roster', newRoster.id, 'create', { match_id: match.id, player_id: playerId, number: num });
    }
    await loadDetail(match.id);
  };

  const computed = useMemo(() => {
    if (!match) return null;
    const pmMap = Object.fromEntries(pmStats.map(s => [s.player_id, s]));
    const rosterIds = roster.length
      ? roster.map(r => r.player_id)
      : [...new Set(pmStats.map(s => s.player_id).filter(Boolean))];
    const rosterPlayers = players.filter(p => rosterIds.includes(p.id));
    const gsHomeBox = gsData?.homeBox || [];
    const gsAwayBox = gsData?.awayBox || [];
    const gsRowByName = Object.fromEntries(
      gsHomeBox.map(r => [String(r.name || '').trim().toLowerCase(), r]),
    );
    const rosterByPid = Object.fromEntries(roster.map(r => [r.player_id, r]));
    const gsHomeNumByName = _buildGsHomeNumberMap(gsData);

    let playerStats: PlayerStatItem[] = rosterPlayers.map(p => {
      const gsRow = gsRowByName[String(p.name || '').trim().toLowerCase()];
      const pms = pmMap[p.id] || null;
      return {
        p,
        matchNumber: _getMatchPlayerNumber(p, rosterByPid, gsHomeNumByName),
        stats: _normalizePlayerBox(gsRow || pms || {}) as BoxRowStats,
        minutes: pms?.minutes ?? gsRow?.minutes ?? null,
        minsText: gsRow?.minsText || null,
        editableNumber: true,
      };
    });

    if (!playerStats.length && gsHomeBox.length) {
      playerStats = gsHomeBox.map((row, idx) => ({
        p: { id: `gs_home_${idx}`, name: row.name || 'Player' },
        matchNumber: row.number ?? null,
        stats: _normalizePlayerBox(row) as BoxRowStats,
        minutes: row.minutes ?? null,
        minsText: row.minsText || null,
        editableNumber: false,
      }));
    }

    playerStats.sort((a, b) => {
      const na = (a.matchNumber == null || a.matchNumber === '') ? Infinity : Number(a.matchNumber);
      const nb = (b.matchNumber == null || b.matchNumber === '') ? Infinity : Number(b.matchNumber);
      return na - nb || String(a.p.name).localeCompare(String(b.p.name));
    });

    const sortedAwayBox = [...gsAwayBox].sort((a, b) => {
      const na = (a?.number == null || a?.number === '') ? Infinity : Number(a.number);
      const nb = (b?.number == null || b?.number === '') ? Infinity : Number(b.number);
      return na - nb || String(a?.name || '').localeCompare(String(b?.name || ''));
    });

    const ts = (gsHomeBox.length
      ? _sumPlayerBoxes(gsHomeBox.map(_normalizePlayerBox))
      : _sumPlayerBoxes(playerStats.map(x => x.stats))) as BoxRowStats;
    const oppStored = match.opp_stats || null;
    const os = (oppStored
      ? _normalizePlayerBox(oppStored)
      : _sumPlayerBoxes(sortedAwayBox.map(_normalizePlayerBox))) as BoxRowStats;

    const hasHomeStats = gsHomeBox.length > 0 || playerStats.some(x => x.stats.fga > 0 || x.stats.fta > 0 || x.stats.pts > 0);
    const calcHomeScore = hasHomeStats ? ts.pts : (match.home_score ?? 0);
    const calcAwayScore = (oppStored || sortedAwayBox.length) ? os.pts : (match.away_score ?? 0);
    const scoreMatch = !hasHomeStats || match.home_score === calcHomeScore || match.home_score == null;

    const awayNormalizedList = sortedAwayBox.map(ap => ({ ap, s: _normalizePlayerBox(ap) as BoxRowStats }));
    const awayTotalS = _sumPlayerBoxes(awayNormalizedList.map(x => x.s)) as BoxRowStats;
    const oppS: BoxRowStats = {
      pts: os.pts ?? calcAwayScore,
      pm2: os.pm2 ?? 0, pa2: os.pa2 ?? 0,
      pm3: os.pm3 ?? 0, pa3: os.pa3 ?? 0,
      ftm: os.ftm ?? 0, fta: os.fta ?? 0,
      orb: os.orb ?? 0, drb: os.drb ?? 0,
      ast: os.ast ?? 0, stl: os.stl ?? 0, blk: os.blk ?? 0,
      tov: os.tov ?? 0, pf: os.pf ?? 0,
      fgm: (os.pm2 ?? 0) + (os.pm3 ?? 0),
      fga: (os.pa2 ?? 0) + (os.pa3 ?? 0),
      trb: (os.orb ?? 0) + (os.drb ?? 0),
    };

    const homeDisplay = match.home_team || teamName;
    const normHome = homeDisplay.trim().toLowerCase();
    const normAway = String(match.opponent || '').trim().toLowerCase();
    const homeTeamStat = teamStatsRows.find(r => String(r.team_id || '') === 'home')
      || teamStatsRows.find(r => String(r.team_name || '').trim().toLowerCase() === normHome)
      || null;
    const awayTeamStat = teamStatsRows.find(r => String(r.team_id || '') === 'away')
      || teamStatsRows.find(r => r !== homeTeamStat && String(r.team_name || '').trim().toLowerCase() === normAway)
      || (homeTeamStat ? teamStatsRows.find(r => r !== homeTeamStat) : null)
      || null;

    return {
      homeDisplay,
      playerStats,
      awayNormalizedList,
      ts,
      awayTotalS,
      oppS,
      oppStored,
      homeTeamStat,
      awayTeamStat,
      calcHomeScore,
      calcAwayScore,
      scoreMatch,
      mergedGsForChart: { ...(gsData || {}), shotChart: shotChartData },
    };
  }, [match, teamName, players, roster, pmStats, teamStatsRows, gsData, shotChartData]);

  if (loading) {
    return (
      <div className="loading">
        <div className="spinner" />
        <span>Loading box score…</span>
      </div>
    );
  }

  if (!match || !computed) return null;

  const {
    homeDisplay, playerStats, awayNormalizedList, ts, awayTotalS, oppS, oppStored,
    homeTeamStat, awayTeamStat, calcHomeScore, calcAwayScore, scoreMatch, mergedGsForChart,
  } = computed;
  const homeWon = calcHomeScore > calcAwayScore;
  const awayWon = calcAwayScore > calcHomeScore;
  const diff = calcHomeScore - calcAwayScore;
  const awayDisplay = match.opponent || 'Away';

  const handleDownloadPng = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const node = exportRef.current;
      if (!node) throw new Error('Export layout not ready.');
      const { toPng } = await import('html-to-image');
      const dataUrl = await toPng(node, {
        pixelRatio: 2,
        backgroundColor: '#09090b',
        cacheBust: true,
      });
      const dateStr = match.date?.split('T')[0] || 'match';
      const link = document.createElement('a');
      link.download = `boxscore-${slugPart(homeDisplay)}-vs-${slugPart(awayDisplay)}-${dateStr}.png`;
      link.href = dataUrl;
      link.click();
      pushToast('Box score PNG downloaded.', 'success');
    } catch (err) {
      pushToast(`Failed to download PNG: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-[1320px] flex-col gap-5">
      <section className="rounded-xl border border-border-subtle bg-surface p-4 sm:px-5 sm:py-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">MATCH BOX SCORE</span>
              {match.status === 'live' && (
                <span className="inline-flex items-center rounded-full border border-red-500/30 bg-red-500/15 px-2 py-0.5 text-[11px] font-semibold text-red-400">
                  LIVE
                </span>
              )}
            </div>
            <h1 className="mt-0.5 text-xl font-extrabold tracking-tight text-white sm:text-2xl">
              {homeDisplay} vs {match.opponent}
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <span className="font-semibold text-slate-200">{match.competition || '—'}</span>
              {match.category && <><span>•</span><span>{match.category}</span></>}
              <span>•</span>
              <span>{match.date?.split('T')[0] || '—'}</span>
              {match.venue && <><span>•</span><span>{match.venue}</span></>}
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => { void handleBackToList(); }}
              className="inline-flex cursor-pointer items-center justify-center rounded-md border border-border-subtle bg-elevated px-2.5 py-1 text-xs font-medium text-zinc-100 transition-colors hover:bg-zinc-800"
            >
              ← Matches
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={() => { void handleDownloadPng(); }}
              className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md border border-transparent bg-brand px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <DownloadIcon size={13} />
              <span>{exporting ? 'Exporting…' : 'Download Box Score'}</span>
            </button>
          </div>
        </div>

        {!scoreMatch && match.home_score != null && (
          <div className="mt-3 flex items-center gap-2 rounded-[10px] border border-amber-court/35 bg-amber-court/15 px-3 py-2 text-xs text-amber-court">
            <AlertIcon size={14} />
            <span>
              Stored score ({match.home_score}) differs from player-stat total ({calcHomeScore}). Player stats are used as the primary source.
            </span>
          </div>
        )}

        <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 rounded-[14px] border border-border-subtle bg-elevated px-2.5 py-3.5 sm:gap-3.5 sm:px-5 sm:py-4">
          <div className="min-w-0 text-center">
            <div className="mb-1.5 inline-flex max-w-full items-center justify-center gap-1.5">
              <span className={`text-xs font-extrabold tracking-wider break-words uppercase ${awayWon ? 'text-slate-400' : 'text-brand-light'}`}>
                {homeDisplay}
              </span>
              {homeWon && (
                <span className="inline-flex items-center rounded-[5px] border border-emerald-500/35 bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-extrabold tracking-wider text-emerald-400">
                  WIN
                </span>
              )}
            </div>
            <div className={`font-mono text-4xl leading-none font-extrabold tabular-nums sm:text-[48px] ${awayWon ? 'text-slate-400' : 'text-white'}`}>
              {calcHomeScore}
            </div>
          </div>

          <div className="flex flex-col items-center gap-1 rounded-[10px] border border-border-subtle bg-surface/85 px-3 py-1.5">
            <span className="text-[11px] font-extrabold tracking-wide text-slate-400">{match.status === 'live' ? 'LIVE' : 'FINAL'}</span>
            <span className="font-mono text-[10px] text-slate-500 tabular-nums">{diff !== 0 ? `${diff > 0 ? '+' : ''}${diff} PTS` : 'VS'}</span>
          </div>

          <div className="min-w-0 text-center">
            <div className="mb-1.5 inline-flex max-w-full items-center justify-center gap-1.5">
              <span className={`text-xs font-extrabold tracking-wider break-words uppercase ${homeWon ? 'text-slate-400' : 'text-rose-400'}`}>
                {match.opponent}
              </span>
              {awayWon && (
                <span className="inline-flex items-center rounded-[5px] border border-emerald-500/35 bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-extrabold tracking-wider text-emerald-400">
                  WIN
                </span>
              )}
            </div>
            <div className={`font-mono text-4xl leading-none font-extrabold tabular-nums sm:text-[48px] ${homeWon ? 'text-slate-400' : 'text-white'}`}>
              {calcAwayScore}
            </div>
          </div>
        </div>
      </section>

      <div className="inline-flex items-center gap-1.5 self-start rounded-xl border border-border-subtle bg-surface p-1" role="tablist">
        <button
          type="button"
          onClick={() => handleSwitchTab('boxscore')}
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[9px] border px-3.5 py-1.5 text-[12.5px] font-bold transition-all ${
            activeTab === 'boxscore'
              ? 'border-brand/45 bg-brand/20 text-brand-light'
              : 'border-transparent bg-transparent text-slate-400 hover:bg-border-subtle/55 hover:text-slate-50'
          }`}
        >
          <StatsIcon size={14} /> Box Score
        </button>
        <button
          type="button"
          onClick={() => handleSwitchTab('shotchart')}
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[9px] border px-3.5 py-1.5 text-[12.5px] font-bold transition-all ${
            activeTab === 'shotchart'
              ? 'border-brand/45 bg-brand/20 text-brand-light'
              : 'border-transparent bg-transparent text-slate-400 hover:bg-border-subtle/55 hover:text-slate-50'
          }`}
        >
          <TargetIcon size={14} /> Shot Chart
          {shotChartData.length > 0 && (
            <span className="rounded-full bg-brand/20 px-1.5 py-0.5 font-mono text-[10.5px] text-brand-light tabular-nums">
              {shotChartData.length}
            </span>
          )}
        </button>
      </div>

      {activeTab === 'shotchart' ? (
        <MatchShotChartBridge mergedGs={mergedGsForChart} homeName={homeDisplay} awayName={match.opponent || 'Away'} />
      ) : (
        <div className="flex flex-col gap-5">
          <div className="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-extrabold text-white">{homeDisplay}</span>
            </div>
            <div className="overflow-x-auto border-t border-border-subtle">
              <table className="w-full border-collapse text-[11.5px] tabular-nums">
                <thead>
                  <FibaHead first={
                    <>
                      <th className={`${TH_CLS} sticky left-0 z-[3] min-w-[42px] bg-surface text-center`}>#</th>
                      <th className={`${TH_CLS} sticky left-[42px] z-[3] max-w-[115px] truncate bg-surface px-2.5 text-left font-sans shadow-[4px_0_10px_-4px_rgba(0,0,0,0.65)] sm:max-w-none sm:px-3`}>Player</th>
                      <th className={TH_NUM_CLS}>MIN</th>
                    </>
                  } />
                </thead>
                <tbody>
                  {playerStats.map(({ p, matchNumber, stats: s, minutes, minsText, editableNumber }) => (
                    <tr key={p.id} className="even:bg-surface/35 hover:bg-brand/10">
                      <td className={`${TD_BASE_CLS} ${STICKY_NO_CLS}`}>
                        {editableNumber ? (
                          <input
                            className="h-6 w-[34px] rounded-md border border-transparent bg-transparent px-0.5 text-center font-mono text-[11px] font-semibold text-slate-400 transition-all hover:border-slate-700 hover:bg-surface/70 hover:text-slate-50 focus:border-brand focus:bg-surface focus:text-white focus:outline-none"
                            type="number"
                            inputMode="numeric"
                            min={0}
                            max={99}
                            step={1}
                            defaultValue={matchNumber ?? ''}
                            key={`${p.id}-${matchNumber ?? ''}`}
                            placeholder="#"
                            title="Enter jersey number"
                            onBlur={e => {
                              const next = e.target.value;
                              if (String(matchNumber ?? '') !== next.trim()) {
                                void handleNumberChange(p.id, next);
                              }
                            }}
                            onKeyDown={e => {
                              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                            }}
                          />
                        ) : (
                          <span className="font-semibold text-slate-400">{matchNumber ?? '—'}</span>
                        )}
                      </td>
                      <td className={`${TD_BASE_CLS} ${STICKY_NAME_CLS} font-semibold text-slate-50`}>{p.name}</td>
                      <td className={`${TD_CLS} text-slate-400`}>{minsText || minFmt(minutes)}</td>
                      <td className={`${TD_CLS} font-extrabold text-white`}>{s.pts}</td>
                      <FibaCells s={s} />
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-border-subtle bg-surface font-extrabold text-white">
                    <td className={`${TD_BASE_CLS} sticky left-0 z-[2] min-w-[42px] bg-surface text-center`} />
                    <td className={`${TD_BASE_CLS} sticky left-[42px] z-[2] bg-surface px-3 text-left font-sans whitespace-nowrap shadow-[4px_0_10px_-4px_rgba(0,0,0,0.65)]`}>TEAM TOTAL</td>
                    <td className={TD_CLS}>—</td>
                    <td className={TD_CLS}>{ts.pts}</td>
                    <FibaCells s={ts} />
                  </tr>
                </tfoot>
              </table>
            </div>
            <TeamScoringBreakdownCards
              teamStat={homeTeamStat}
              oppStat={awayTeamStat}
              teamTotalPts={calcHomeScore}
              oppName={match.opponent || 'Away'}
            />
          </div>

          {awayNormalizedList.length > 0 ? (
            <div className="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-extrabold text-white">{match.opponent}</span>
              </div>
              <div className="overflow-x-auto border-t border-border-subtle">
                <table className="w-full border-collapse text-[11.5px] tabular-nums">
                  <thead>
                    <FibaHead first={
                      <>
                        <th className={`${TH_CLS} sticky left-0 z-[3] min-w-[42px] bg-surface text-center`}>#</th>
                        <th className={`${TH_CLS} sticky left-[42px] z-[3] max-w-[115px] truncate bg-surface px-2.5 text-left font-sans shadow-[4px_0_10px_-4px_rgba(0,0,0,0.65)] sm:max-w-none sm:px-3`}>Player</th>
                        <th className={TH_NUM_CLS}>MIN</th>
                      </>
                    } />
                  </thead>
                  <tbody>
                    {awayNormalizedList.map(({ ap, s }, idx) => (
                      <tr key={`${ap.name || 'away'}-${idx}`} className="even:bg-surface/35 hover:bg-brand/10">
                        <td className={`${TD_BASE_CLS} ${STICKY_NO_CLS} font-semibold text-slate-400`}>{ap.number ?? '—'}</td>
                        <td className={`${TD_BASE_CLS} ${STICKY_NAME_CLS} font-semibold text-slate-50`}>{ap.name}</td>
                        <td className={`${TD_CLS} text-slate-400`}>{ap.minsText || minFmt(ap.minutes)}</td>
                        <td className={`${TD_CLS} font-extrabold text-white`}>{s.pts}</td>
                        <FibaCells s={s} />
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-border-subtle bg-surface font-extrabold text-white">
                      <td className={`${TD_BASE_CLS} sticky left-0 z-[2] min-w-[42px] bg-surface text-center`} />
                      <td className={`${TD_BASE_CLS} sticky left-[42px] z-[2] bg-surface px-3 text-left font-sans whitespace-nowrap shadow-[4px_0_10px_-4px_rgba(0,0,0,0.65)]`}>TEAM TOTAL</td>
                      <td className={TD_CLS}>—</td>
                      <td className={TD_CLS}>{awayTotalS.pts}</td>
                      <FibaCells s={awayTotalS} />
                    </tr>
                  </tfoot>
                </table>
              </div>
              <TeamScoringBreakdownCards
                teamStat={awayTeamStat}
                oppStat={homeTeamStat}
                teamTotalPts={calcAwayScore}
                oppName={homeDisplay}
              />
            </div>
          ) : (
            <div className="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-extrabold text-white">{match.opponent}: Team Stats</span>
                <span className="text-[11px] text-slate-400">{oppStored ? 'Manual input' : 'No data yet'}</span>
              </div>
              <div className="overflow-x-auto border-t border-border-subtle">
                <table className="w-full border-collapse text-[11.5px] tabular-nums">
                  <thead>
                    <FibaHead first={<th className={`${TH_CLS} px-3 text-left font-sans`}>Team</th>} />
                  </thead>
                  <tbody>
                    <tr className="text-rose-300">
                      <td className={`${TD_BASE_CLS} px-3 text-left font-sans font-bold whitespace-nowrap text-rose-400`}>{match.opponent}</td>
                      <td className={`${TD_CLS} font-extrabold text-white`}>{oppS.pts}</td>
                      <FibaCells s={oppS} />
                    </tr>
                  </tbody>
                </table>
              </div>
              {!oppStored && (
                <div className="mt-2 px-0.5 text-[11px] text-slate-400">
                  Click <strong>Edit Stats</strong> → <strong>{match.opponent}</strong> tab to enter opponent stats manually.
                </div>
              )}
              <TeamScoringBreakdownCards
                teamStat={awayTeamStat}
                oppStat={homeTeamStat}
                teamTotalPts={calcAwayScore}
                oppName={homeDisplay}
              />
            </div>
          )}
        </div>
      )}

      {exporting && (
        <BoxScoreExportSheet
          exportRef={exportRef}
          match={match}
          homeDisplay={homeDisplay}
          awayDisplay={awayDisplay}
          calcHomeScore={calcHomeScore}
          calcAwayScore={calcAwayScore}
          homeWon={homeWon}
          awayWon={awayWon}
          diff={diff}
          playerStats={playerStats}
          awayNormalizedList={awayNormalizedList}
          ts={ts}
          awayTotalS={awayTotalS}
          oppS={oppS}
          homeTeamStat={homeTeamStat}
          awayTeamStat={awayTeamStat}
        />
      )}
    </div>
  );
}
