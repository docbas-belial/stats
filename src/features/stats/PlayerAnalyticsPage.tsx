import { useCallback, useEffect, useMemo, useState } from 'react';
import { state } from '@/js/shared/config/state.js';
import { setActiveTeam, syncActiveTeam } from '@/js/shared/ui/active-team.js';
import { getFacetedFilterOptions, resolveAutoLevel, sortAgeGroups } from '@/js/shared/ui/filter-options.js';
import { filterMatchesByScope, fmtMinutesAvg, fmtMinutesTotal, fmtPctStr } from '@/js/shared/utils/match-utils.js';
import { buildPlayerAnalyticsRows, getPlayerAnalyticsBaseData } from '@/js/features/stats/player-analytics/data.js';
import { showPlayerAnalyticsFibaModal } from '@/js/features/stats/player-analytics/modal.js';
import { useFilterScope, writeStoredScope } from '@/shared/hooks/useFilterScope';
import { DownloadIcon, FilterBar, ResetIcon, UsersIcon } from '@/components/ui';
import type { ClubAgeGroup, FilterScope, Gender, Level, Match } from '@/types';

const PA_FILTER_STORAGE_KEY = 'ys_pa_filters_v1';

type ViewMode = 'all' | 'shooting' | 'allaround';
type FacetMap = Record<'year' | 'competition' | 'level' | 'ageGroup' | 'gender' | 'team', string[]>;

interface PlayerStatBox {
  gp: number;
  minsSum: number;
  minsGp: number;
  pts: number;
  fgm: number;
  fga: number;
  pm2: number;
  pa2: number;
  pm3: number;
  pa3: number;
  ftm: number;
  fta: number;
  trb: number;
  ast: number;
  stl: number;
  blk: number;
  tov: number;
  eff: number;
  efgPctVal: number | null;
  tsPctVal: number | null;
  pppVal: number | null;
}

interface AnalyticsRow {
  p: { id: string | null; name: string; number: string | number | null; position: string };
  s: PlayerStatBox;
}

interface PlayerAnalyticsBaseData {
  empty: boolean;
  players: unknown[];
  rosters: unknown[];
  pmsMap: Record<string, unknown>;
  gsMap: Record<string, unknown>;
  metaByMatch: Record<string, Record<string, string | undefined>>;
  done: Match[];
  filterRows: Array<{ year: string; competition: string; level: string; ageGroup: string; gender: string; team: string }>;
}

const TH_CLS = 'px-2 py-2.5 text-[10.5px] whitespace-nowrap cursor-pointer select-none transition-colors hover:text-white hover:bg-slate-800/80 text-center font-bold uppercase tracking-wider';
const TD_CLS = 'px-2 py-2.5 text-[12.5px] whitespace-nowrap text-center font-mono tabular-nums';

export function PlayerAnalyticsPage() {
  const [loading, setLoading] = useState(true);
  const [baseData, setBaseData] = useState<PlayerAnalyticsBaseData | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('all');
  const [statMode, setStatMode] = useState<'average' | 'total'>('average');
  const [sortKey, setSortKey] = useState<string>('number');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const { scope, setScope, updateField, reset, hasFilters } = useFilterScope({
    storageKey: PA_FILTER_STORAGE_KEY,
    initialScope: {
      year: state.paYear || '',
      competition: state.paCompetition || '',
      level: (state.paLevel || '') as Level | '',
      ageGroup: (state.paAgeGroup || '') as ClubAgeGroup | '',
      gender: (state.paGender || '') as Gender | '',
      team: syncActiveTeam('paTeam') || state.paTeam || '',
    },
  });

  const syncLegacyState = useCallback((next: FilterScope) => {
    state.paYear = next.year;
    state.paCompetition = next.competition;
    state.paLevel = next.level;
    state.paAgeGroup = next.ageGroup;
    state.paGender = next.gender;
    state.paTeam = next.team || '';
    writeStoredScope(PA_FILTER_STORAGE_KEY, next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const next = (await getPlayerAnalyticsBaseData()) as PlayerAnalyticsBaseData;
        if (!cancelled) setBaseData(next);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const derived = useMemo(() => {
    if (!baseData || baseData.empty) return null;
    const { done, filterRows, metaByMatch, gsMap, players, rosters, pmsMap } = baseData;
    const facets = getFacetedFilterOptions(filterRows, {
      year: scope.year,
      competition: scope.competition,
      level: scope.level,
      ageGroup: scope.level === 'Club' ? scope.ageGroup : '',
      gender: scope.gender,
      team: scope.team || '',
    }) as FacetMap;

    const effectiveLevel = resolveAutoLevel(scope.team || '', scope.level, facets.level) as Level | '';
    const ageGroups = sortAgeGroups(facets.ageGroup) as string[];
    const effectiveAge = effectiveLevel === 'Club' && scope.ageGroup && ageGroups.includes(scope.ageGroup) ? scope.ageGroup : '';
    const effectiveYear = scope.year && facets.year.includes(scope.year) ? scope.year : '';
    const effectiveComp = scope.competition && facets.competition.includes(scope.competition) ? scope.competition : '';
    const effectiveGender = scope.gender && facets.gender.includes(scope.gender) ? scope.gender : '';

    const scoped = filterMatchesByScope(done, metaByMatch, {
      year: effectiveYear,
      competition: effectiveComp,
      level: effectiveLevel,
      ageGroup: effectiveAge,
      gender: effectiveGender,
    }) as Match[];

    const teamSet = new Set<string>();
    for (const m of scoped) {
      if (m.home_team) teamSet.add(m.home_team);
      if (m.opponent) teamSet.add(m.opponent);
    }
    const effectiveTeam = scope.team && teamSet.has(scope.team) ? scope.team : '';
    const filteredMatches = effectiveTeam
      ? scoped.filter(m => m.home_team === effectiveTeam || m.opponent === effectiveTeam)
      : scoped;

    const built = buildPlayerAnalyticsRows({
      filteredMatches,
      gsMap,
      players,
      rosters,
      pmsMap,
      team: effectiveTeam,
      sortKey,
      sortDir,
      statMode,
    }) as unknown as {
      rows: AnalyticsRow[];
      activeRows: AnalyticsRow[];
      topScorer: AnalyticsRow | null;
      topEff: AnalyticsRow | null;
      topTs: AnalyticsRow | null;
      topReb: AnalyticsRow | null;
      topAst: AnalyticsRow | null;
      tot: PlayerStatBox;
    };

    const effectiveScope: FilterScope = {
      year: effectiveYear,
      competition: effectiveComp,
      level: effectiveLevel,
      ageGroup: effectiveAge as ClubAgeGroup | '',
      gender: effectiveGender as Gender | '',
      team: effectiveTeam,
    };

    return {
      effectiveScope,
      filteredMatches,
      built,
      filterOptions: {
        years: [...facets.year].sort((a, b) => b.localeCompare(a)),
        competitions: [...facets.competition].sort((a, b) => a.localeCompare(b)),
        levels: facets.level,
        ageGroups,
        genders: facets.gender,
        teams: [...teamSet].sort((a, b) => a.localeCompare(b)),
      },
    };
  }, [baseData, scope, sortKey, sortDir, statMode]);

  useEffect(() => {
    if (!derived) return;
    syncLegacyState(derived.effectiveScope);
    const s = derived.effectiveScope;
    const scopeParts = [
      s.year,
      s.competition,
      s.level,
      s.ageGroup,
      s.gender === 'Putra' ? 'Men' : s.gender === 'Putri' ? 'Women' : s.gender,
    ].filter(Boolean);
    (window as unknown as Record<string, unknown>)._paCtx = {
      rows: derived.built.rows,
      team: s.team || '',
      scopeLabel: scopeParts.join(' · '),
    };
  }, [derived, syncLegacyState]);

  const handleFilterChange = <K extends keyof FilterScope>(field: K, value: FilterScope[K]) => {
    if (field === 'team') {
      const nextTeam = setActiveTeam(String(value || ''));
      setScope(prev => ({
        ...prev,
        team: nextTeam,
        ...(nextTeam ? { year: '', competition: '', level: '', ageGroup: '', gender: '' } : {}),
      }));
      return;
    }
    updateField(field, value);
  };

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'number' || key === 'name' ? 'asc' : 'desc');
    }
  };

  const handleExport = () => {
    const active = derived?.effectiveScope || scope;
    syncLegacyState(active);
    try {
      sessionStorage.setItem('ys_vrc_prefill_v1', JSON.stringify({
        year: active.year,
        competition: active.competition,
        level: active.level,
        ageGroup: active.ageGroup,
        gender: active.gender,
        team: active.team || '',
        section: 'Player Analytics',
      }));
    } catch {
      // Ignore storage errors
    }
    void window.navigate?.('export');
  };

  if (loading) {
    return (
      <div className="loading">
        <div className="spinner" />
        <span>Loading player analytics…</span>
      </div>
    );
  }

  if (!baseData || baseData.empty || !derived) {
    return (
      <div className="mx-auto flex max-w-[1320px] flex-col gap-5">
        <section className="rounded-2xl border border-subtle bg-surface px-6 py-11 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-brand/30 bg-brand/15 text-brand-light">
            <UsersIcon size={24} />
          </div>
          <h2 className="m-0 text-base font-extrabold text-white">No Completed Matches</h2>
          <div className="mt-1 text-xs text-slate-400">
            Record or sync completed matches first to unlock player analytics.
          </div>
        </section>
      </div>
    );
  }

  const { effectiveScope, filteredMatches, built, filterOptions } = derived;
  const { rows, topScorer, topEff, topTs, topReb, topAst, tot } = built;
  const isTotal = statMode === 'total';
  const showShooting = viewMode === 'all' || viewMode === 'shooting';
  const showAllAround = viewMode === 'all' || viewMode === 'allaround';
  const ind = (k: string) => (sortKey === k ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '');

  const fmtStat = (v: number, gp: number) => (gp > 0 ? (isTotal ? String(Math.round(v)) : (v / gp).toFixed(1)) : '—');
  const fmtEffVal = (s: PlayerStatBox) => (s.gp > 0 ? (isTotal ? String(Math.round(s.eff)) : (s.eff / s.gp).toFixed(1)) : '—');
  const fmtAstTov = (s: PlayerStatBox) => (s.tov > 0 ? (s.ast / s.tov).toFixed(2) : (s.ast > 0 ? '∞' : '—'));
  const fmtMin = (s: PlayerStatBox) => (s.minsGp > 0 ? (isTotal ? fmtMinutesTotal(s.minsSum, true) : fmtMinutesAvg(s.minsSum, s.minsGp)) : '—');

  const renderCells = (s: PlayerStatBox, gpVal: number) => (
    <>
      <td className={`${TD_CLS} text-slate-300`}>{gpVal || '—'}</td>
      <td className={`${TD_CLS} text-slate-300`}>{fmtMin(s)}</td>
      <td className={`${TD_CLS} font-bold text-brand-light`}>{fmtStat(s.pts, gpVal)}</td>
      {showShooting && (
        <>
          <td className={`${TD_CLS} text-slate-200`}>{fmtPctStr(s.fgm, s.fga)}</td>
          <td className={`${TD_CLS} text-slate-200`}>{fmtPctStr(s.pm2, s.pa2)}</td>
          <td className={`${TD_CLS} text-slate-200`}>{fmtPctStr(s.pm3, s.pa3)}</td>
          <td className={`${TD_CLS} text-slate-200`}>{fmtPctStr(s.ftm, s.fta)}</td>
        </>
      )}
      {showAllAround && (
        <>
          <td className={`${TD_CLS} font-semibold text-slate-200`}>{fmtStat(s.trb, gpVal)}</td>
          <td className={`${TD_CLS} text-slate-200`}>{fmtStat(s.ast, gpVal)}</td>
          <td className={`${TD_CLS} text-slate-300`}>{fmtStat(s.stl, gpVal)}</td>
          <td className={`${TD_CLS} text-slate-300`}>{fmtStat(s.blk, gpVal)}</td>
          {isTotal && <td className={`${TD_CLS} text-rose-400`}>{fmtStat(s.tov, gpVal)}</td>}
          <td className={`${TD_CLS} text-slate-300`}>{fmtAstTov(s)}</td>
        </>
      )}
      {showShooting && (
        <>
          <td className={`${TD_CLS} font-semibold text-cyan-400`}>{s.efgPctVal != null ? `${s.efgPctVal.toFixed(1)}%` : '—'}</td>
          <td className={`${TD_CLS} font-semibold text-cyan-300`}>{s.tsPctVal != null ? `${s.tsPctVal.toFixed(1)}%` : '—'}</td>
          <td className={`${TD_CLS} font-bold text-amber-court`}>{s.pppVal != null ? s.pppVal.toFixed(2) : '—'}</td>
        </>
      )}
      {showAllAround && (
        <td className={`${TD_CLS} font-bold ${s.eff >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{fmtEffVal(s)}</td>
      )}
    </>
  );

  return (
    <div className="mx-auto flex max-w-[1320px] flex-col gap-5">
      <section className="rounded-xl border border-subtle bg-surface p-4 sm:px-5 sm:py-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">PLAYER ANALYTICS</span>
              <span className="rounded-full border border-subtle bg-elevated px-2 py-0.5 font-mono text-[11px] font-semibold text-zinc-300 tabular-nums">
                {rows.length} Players
              </span>
            </div>
            <h1 className="mt-0.5 mb-0 text-lg font-extrabold tracking-tight text-white sm:text-xl">
              {effectiveScope.team || 'All Teams'}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-transparent bg-brand px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-500"
            >
              <DownloadIcon size={14} />
              <span>Export PNG / PDF</span>
            </button>
            {hasFilters && (
              <button
                type="button"
                onClick={() => { setActiveTeam(''); reset(); }}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border-subtle bg-elevated px-2.5 py-1.5 text-xs font-medium text-zinc-100 transition-colors hover:bg-zinc-800"
              >
                <ResetIcon size={14} />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        <FilterBar
          scope={effectiveScope}
          options={filterOptions}
          onChange={handleFilterChange}
          teamPlaceholder="All Teams"
        />
      </section>

      {rows.length > 0 && (
        <section className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
          <div className="rounded-xl border border-subtle bg-elevated px-4.5 py-4">
            <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">Top Scorer</div>
            <div className="mt-1.5 font-mono text-2xl leading-tight font-extrabold text-brand-light tabular-nums">
              {topScorer ? `${(topScorer.s.pts / topScorer.s.gp).toFixed(1)} PPG` : '—'}
            </div>
            <div className="mt-1 truncate text-xs text-slate-300">{topScorer?.p.name || '—'}</div>
          </div>
          <div className="rounded-xl border border-subtle bg-elevated px-4.5 py-4">
            <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">Top Efficiency</div>
            <div className="mt-1.5 font-mono text-2xl leading-tight font-extrabold text-emerald-400 tabular-nums">
              {topEff ? `${(topEff.s.eff / topEff.s.gp).toFixed(1)} EFF` : '—'}
            </div>
            <div className="mt-1 truncate text-xs text-slate-300">{topEff?.p.name || '—'}</div>
          </div>
          <div className="rounded-xl border border-subtle bg-elevated px-4.5 py-4">
            <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">True Shooting</div>
            <div className="mt-1.5 font-mono text-2xl leading-tight font-extrabold text-cyan-300 tabular-nums">
              {topTs?.s.tsPctVal != null ? `${topTs.s.tsPctVal.toFixed(1)}%` : '—'}
            </div>
            <div className="mt-1 truncate text-xs text-slate-300">{topTs?.p.name || '—'}</div>
          </div>
          <div className="rounded-xl border border-subtle bg-elevated px-4.5 py-4">
            <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">Board / Playmaker</div>
            <div className="mt-1.5 font-mono text-lg leading-tight font-extrabold text-amber-court tabular-nums">
              {topReb ? `${(topReb.s.trb / topReb.s.gp).toFixed(1)} REB` : '—'}
            </div>
            <div className="mt-1 truncate text-xs text-slate-300">
              {topReb?.p.name || '—'}
              {topAst ? ` · AST: ${topAst.p.name.split(' ')[0]} (${(topAst.s.ast / topAst.s.gp).toFixed(1)})` : ''}
            </div>
          </div>
        </section>
      )}

      <section className="rounded-2xl border border-subtle bg-surface p-4 sm:px-5.5 sm:py-5">
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-extrabold tracking-wider text-slate-200 uppercase">
              Player Efficiency &amp; Splits ({rows.length})
            </span>
            <span className="hidden text-[11px] text-slate-500 sm:inline">• Click row for FIBA box score · Click column header to sort</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex gap-1 rounded-xl border border-subtle bg-elevated p-1">
              {(['average', 'total'] as const).map(mode => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setStatMode(mode)}
                  className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    statMode === mode ? 'bg-brand text-white shadow' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {mode === 'average' ? 'Per Game' : 'Total'}
                </button>
              ))}
            </div>
            <div className="inline-flex flex-wrap gap-1 rounded-xl border border-subtle bg-elevated p-1">
              {([
                ['all', 'All Stats'],
                ['shooting', 'Shooting & Efficiency'],
                ['allaround', 'All-Around & Defense'],
              ] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setViewMode(id)}
                  className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    viewMode === id ? 'bg-brand text-white shadow' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {rows.length > 0 ? (
          <div className="overflow-hidden rounded-xl border border-subtle bg-elevated">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-subtle bg-slate-900/80 text-slate-400">
                    <th className={TH_CLS} onClick={() => handleSort('number')}>#{ind('number')}</th>
                    <th className={`${TH_CLS} sticky left-0 z-[3] border-r border-subtle bg-slate-900 text-left`} onClick={() => handleSort('name')}>Player{ind('name')}</th>
                    <th className={TH_CLS} onClick={() => handleSort('gp')}>GP{ind('gp')}</th>
                    <th className={TH_CLS} onClick={() => handleSort('min')}>MIN{ind('min')}</th>
                    <th className={TH_CLS} onClick={() => handleSort('ppg')}>{isTotal ? 'PTS' : 'PPG'}{ind('ppg')}</th>
                    {showShooting && (
                      <>
                        <th className={TH_CLS} onClick={() => handleSort('fgPct')}>FG%{ind('fgPct')}</th>
                        <th className={TH_CLS} onClick={() => handleSort('p2Pct')}>2P%{ind('p2Pct')}</th>
                        <th className={TH_CLS} onClick={() => handleSort('p3Pct')}>3P%{ind('p3Pct')}</th>
                        <th className={TH_CLS} onClick={() => handleSort('ftPct')}>FT%{ind('ftPct')}</th>
                      </>
                    )}
                    {showAllAround && (
                      <>
                        <th className={TH_CLS} onClick={() => handleSort('rpg')}>{isTotal ? 'REB' : 'RPG'}{ind('rpg')}</th>
                        <th className={TH_CLS} onClick={() => handleSort('apg')}>{isTotal ? 'AST' : 'APG'}{ind('apg')}</th>
                        <th className={TH_CLS} onClick={() => handleSort('spg')}>{isTotal ? 'STL' : 'SPG'}{ind('spg')}</th>
                        <th className={TH_CLS} onClick={() => handleSort('bpg')}>{isTotal ? 'BLK' : 'BPG'}{ind('bpg')}</th>
                        {isTotal && <th className={TH_CLS} onClick={() => handleSort('tov')}>TOV{ind('tov')}</th>}
                        <th className={TH_CLS} onClick={() => handleSort('astTov')}>AST/TO{ind('astTov')}</th>
                      </>
                    )}
                    {showShooting && (
                      <>
                        <th className={TH_CLS} onClick={() => handleSort('efgPct')}>eFG%{ind('efgPct')}</th>
                        <th className={TH_CLS} onClick={() => handleSort('tsPct')}>TS%{ind('tsPct')}</th>
                        <th className={TH_CLS} onClick={() => handleSort('ppp')}>PPP{ind('ppp')}</th>
                      </>
                    )}
                    {showAllAround && <th className={TH_CLS} onClick={() => handleSort('eff')}>EFF{ind('eff')}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-subtle/80">
                  {rows.map(({ p, s }, idx) => {
                    const initials = (p.name || '?').split(' ').map(part => part[0]).join('').slice(0, 2).toUpperCase();
                    return (
                      <tr
                        key={`${p.id || p.name}-${idx}`}
                        onClick={() => showPlayerAnalyticsFibaModal(idx)}
                        title="Click for full FIBA box score"
                        className="group cursor-pointer transition hover:bg-blue-950/35"
                      >
                        <td className={`${TD_CLS} text-slate-400`}>{p.number != null && p.number !== '' ? p.number : '—'}</td>
                        <td className="sticky left-0 z-[2] border-r border-subtle bg-elevated px-2 py-2.5 text-left text-[12.5px] whitespace-nowrap transition-colors group-hover:bg-blue-950/80">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <div className="inline-flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-lg border border-brand/35 bg-brand/20 text-[11px] font-extrabold tracking-wider text-brand-light">
                              {initials}
                            </div>
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span className="truncate font-semibold text-white">{p.name}</span>
                              {p.position && (
                                <span className="rounded bg-slate-800 px-1.5 py-px font-mono text-[10px] text-slate-300">{p.position}</span>
                              )}
                            </div>
                          </div>
                        </td>
                        {renderCells(s, s.gp)}
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="border-t-2 border-subtle bg-slate-900/90 font-extrabold text-white">
                  <tr>
                    <td className={`${TD_CLS} text-slate-400`}>—</td>
                    <td className="sticky left-0 z-[2] border-r border-subtle bg-slate-900 px-2 py-2.5 text-left text-[12.5px] whitespace-nowrap text-brand-light">
                      TEAM TOTAL ({rows.length} PL)
                    </td>
                    {renderCells(tot, filteredMatches.length)}
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        ) : (
          <div className="px-6 py-11 text-center">
            <div className="text-sm font-bold text-white">No player stats found for the selected filters</div>
            <div className="mt-1 text-xs text-slate-400">Try adjusting the year, competition, level, or gender filters above.</div>
          </div>
        )}
      </section>
    </div>
  );
}
