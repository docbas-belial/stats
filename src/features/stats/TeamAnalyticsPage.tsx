import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { openBoxScore } from '@/app/router.js';
import { state } from '@/shared/config/state.js';
import { setActiveTeam, syncActiveTeam } from '@/shared/ui/active-team.js';
import { getFacetedFilterOptions, resolveAutoLevel, sortAgeGroups } from '@/shared/ui/filter-options.js';
import { filterMatchesByScope } from '@/shared/utils/match-utils.js';
import { buildTeamLineupData } from '@/features/players/team-lineup.js';
import { buildTeamAnalyticsMetrics, getTeamAnalyticsBaseData } from '@/features/stats/team-analytics/data.js';
import { renderTeamLineupSection } from '@/features/stats/team-analytics/lineup.js';
import { useFilterScope, writeStoredScope } from '@/shared/hooks/useFilterScope';
import { DownloadIcon, FilterBar, ResetIcon, StatsIcon } from '@/components/ui';
import type { ClubAgeGroup, FilterScope, Gender, Level, Match } from '@/types';

const TA_FILTER_STORAGE_KEY = 'ys_ta_filters_v1';

type FacetMap = Record<'year' | 'competition' | 'level' | 'ageGroup' | 'gender' | 'team', string[]>;

interface TeamAnalyticsBaseData {
  empty: boolean;
  players: unknown[];
  rosters: unknown[];
  pmsList: Array<{ match_id: string; player_id: string }>;
  teamStatsList?: unknown[];
  defaultTeamName: string;
  gsMap: Record<string, unknown>;
  metaByMatch: Record<string, Record<string, string | undefined>>;
  completed: Match[];
  filterRows: Array<{ year: string; competition: string; level: string; ageGroup: string; gender: string; team: string }>;
}

interface ScoringBreakdownCard {
  key: string;
  label: string;
  teamAvg: string;
  oppAvg: string;
  teamTotal: number;
  oppTotal: number;
  teamGames: number;
  oppGames: number;
  share: string | null;
  barPct: number;
  better: boolean;
  hasData: boolean;
}

interface FourFactorCard {
  label: string;
  title: string;
  teamVal: string;
  oppVal: string;
  pct: number;
  better: boolean;
}

interface ShootingRow {
  label: string;
  madeAtt: string;
  pct: string;
  total: number;
  perGame: string;
  share: string;
}

interface GameView {
  m: Match;
  oppLabel: string;
  myScore: number | null;
  oppScore: number | null;
}

interface MetricsResult {
  ts: { fgm: number; fga: number };
  gp: number;
  adv: { offRtg: string | number; defRtg: string | number; pace: string | number; efgPct: string | number; tsPct: string | number };
  advOpp: { efgPct: string | number; tovPct: string | number; ftRate: string | number };
  oppPpg: string | number;
  views: GameView[];
  wins: number;
  losses: number;
  subtitleLevel: string;
  subtitleGender: string;
  drbPct: string;
  spg: string;
  bpg: string;
  pfPg: string;
  netRtgLabel: string;
  netPositive: boolean;
  safeGp: number;
  totalPts: number;
  pctStr: (made: number, att: number) => string;
  shootingRows: ShootingRow[];
  fourFactorCards: FourFactorCard[];
  scoringBreakdown: {
    trackedGp: number;
    totalGp: number;
    cards: ScoringBreakdownCard[];
  };
}

function LegacyLineupBridge({ lineupData, selectedTeam }: { lineupData: unknown; selectedTeam: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    ref.current.innerHTML = renderTeamLineupSection(lineupData, selectedTeam);
  }, [lineupData, selectedTeam]);
  return <div ref={ref} />;
}

export function TeamAnalyticsPage() {
  const [loading, setLoading] = useState(true);
  const [baseData, setBaseData] = useState<TeamAnalyticsBaseData | null>(null);
  const [tab, setTab] = useState<'metrics' | 'lineup'>('metrics');

  const { scope, setScope, updateField, reset, hasFilters } = useFilterScope({
    storageKey: TA_FILTER_STORAGE_KEY,
    initialScope: {
      year: state.taYear || '',
      competition: state.taCompetition || '',
      level: (state.taLevel || '') as Level | '',
      ageGroup: (state.taAgeGroup || '') as ClubAgeGroup | '',
      gender: (state.taGender || '') as Gender | '',
      team: syncActiveTeam('taTeam') || state.taTeam || '',
    },
  });

  const syncLegacyState = useCallback((next: FilterScope) => {
    state.taYear = next.year;
    state.taCompetition = next.competition;
    state.taLevel = next.level;
    state.taAgeGroup = next.ageGroup;
    state.taGender = next.gender;
    state.taTeam = next.team || '';
    writeStoredScope(TA_FILTER_STORAGE_KEY, next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const next = (await getTeamAnalyticsBaseData()) as TeamAnalyticsBaseData;
        if (!cancelled) setBaseData(next);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const derived = useMemo(() => {
    if (!baseData || baseData.empty) return null;
    const { completed, filterRows, metaByMatch, gsMap, defaultTeamName, rosters, pmsList, teamStatsList, players } = baseData;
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

    const scoped = filterMatchesByScope(completed, metaByMatch, {
      year: effectiveYear,
      competition: effectiveComp,
      level: effectiveLevel,
      ageGroup: effectiveAge,
      gender: effectiveGender,
    }) as Match[];

    const teamCounts = new Map<string, number>();
    for (const m of scoped) {
      if (m.home_team) teamCounts.set(m.home_team, (teamCounts.get(m.home_team) || 0) + 1);
      if (m.opponent) teamCounts.set(m.opponent, (teamCounts.get(m.opponent) || 0) + 1);
    }

    const selectedTeam = scope.team && teamCounts.has(scope.team) ? scope.team : '';
    const filtered = selectedTeam
      ? scoped.filter(m => (
          String(m.home_team || '').trim().toLowerCase() === selectedTeam.trim().toLowerCase()
          || String(m.opponent || '').trim().toLowerCase() === selectedTeam.trim().toLowerCase()
        ))
      : [];

    const pmsMap = Object.fromEntries(pmsList.map(s => [`${s.match_id}_${s.player_id}`, s]));
    const metrics = buildTeamAnalyticsMetrics(filtered, selectedTeam, {
      gsMap,
      defaultTeamName,
      rosters,
      pmsMap,
      teamStatsList: teamStatsList || [],
      metaByMatch,
      levelFilter: effectiveLevel,
      genderFilter: effectiveGender,
    }) as MetricsResult;

    const lineupData = selectedTeam && filtered.length && tab === 'lineup'
      ? buildTeamLineupData({
          matches: filtered as never[],
          teamName: selectedTeam,
          gsMap,
          players: players as never[],
          rosters: rosters as never[],
          pmsMap,
        })
      : null;

    const effectiveScope: FilterScope = {
      year: effectiveYear,
      competition: effectiveComp,
      level: effectiveLevel,
      ageGroup: effectiveAge as ClubAgeGroup | '',
      gender: effectiveGender as Gender | '',
      team: selectedTeam,
    };

    return {
      effectiveScope,
      selectedTeam,
      filtered,
      metrics,
      lineupData,
      quickPickTeams: [...teamCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 6),
      filterOptions: {
        years: [...facets.year].sort((a, b) => b.localeCompare(a)),
        competitions: [...facets.competition].sort((a, b) => a.localeCompare(b)),
        levels: facets.level,
        ageGroups,
        genders: facets.gender,
        teams: [...teamCounts.keys()].sort((a, b) => a.localeCompare(b)),
      },
    };
  }, [baseData, scope, tab]);

  useEffect(() => {
    if (!derived) return;
    syncLegacyState(derived.effectiveScope);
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
        section: 'Team Analytics',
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
        <span>Loading team analytics…</span>
      </div>
    );
  }

  if (!baseData || baseData.empty || !derived) {
    return (
      <div className="mx-auto flex max-w-[1320px] flex-col gap-5">
        <section className="rounded-2xl border border-subtle bg-surface px-6 py-11 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-brand/30 bg-brand/15 text-brand-light">
            <StatsIcon size={24} />
          </div>
          <h2 className="m-0 text-base font-extrabold text-white">No Completed Matches</h2>
          <div className="mt-1 text-xs text-slate-400">
            Record or sync completed matches first to unlock team analytics.
          </div>
        </section>
      </div>
    );
  }

  const { effectiveScope, selectedTeam, filtered, metrics, lineupData, quickPickTeams, filterOptions } = derived;

  return (
    <div className="mx-auto flex max-w-[1320px] flex-col gap-5">
      <section className="rounded-xl border border-subtle bg-surface p-4 sm:px-5 sm:py-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">TEAM ANALYTICS</span>
              {selectedTeam && (
                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-400 tabular-nums">
                  {metrics.wins}–{metrics.losses}
                </span>
              )}
            </div>
            <h1 className="mt-0.5 mb-0 text-lg font-extrabold tracking-tight text-white sm:text-xl">
              {selectedTeam || 'Team Analytics'}
            </h1>
            {selectedTeam && (
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                <span className="font-semibold text-zinc-200">{effectiveScope.competition || 'All Competitions'}</span>
                <span>•</span>
                <span>{metrics.subtitleLevel}</span>
                <span>•</span>
                <span>{metrics.subtitleGender}</span>
                <span>•</span>
                <span className="font-mono text-zinc-300">{filtered.length} {filtered.length === 1 ? 'Match' : 'Matches'}</span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedTeam && (
              <button
                type="button"
                onClick={handleExport}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-transparent bg-brand px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-500"
              >
                <DownloadIcon size={14} />
                <span>Export PNG / PDF</span>
              </button>
            )}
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

        <FilterBar scope={effectiveScope} options={filterOptions} onChange={handleFilterChange} />
      </section>

      {!selectedTeam ? (
        <section className="rounded-2xl border border-subtle bg-surface px-6 py-11 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-brand/30 bg-brand/15 text-brand-light">
            <StatsIcon size={24} />
          </div>
          <h2 className="m-0 text-base font-extrabold text-white sm:text-lg">Select a Team First</h2>
          <div className="mx-auto mt-1.5 max-w-[460px] text-xs text-slate-400 sm:text-sm">
            Choose a team from the filter bar above or tap one of the active teams below to inspect Four Factors, defensive metrics &amp; lineups.
          </div>
          {quickPickTeams.length > 0 && (
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              {quickPickTeams.map(([tm, count]) => (
                <button
                  key={tm}
                  type="button"
                  onClick={() => handleFilterChange('team', tm)}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-subtle bg-elevated px-3.5 py-2 text-xs font-bold text-slate-200 transition hover:border-brand/50 hover:bg-brand/20 hover:text-white"
                >
                  <span>{tm}</span>
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">{count} GP</span>
                </button>
              ))}
            </div>
          )}
        </section>
      ) : filtered.length === 0 ? (
        <section className="rounded-2xl border border-subtle bg-surface px-6 py-11 text-center">
          <div className="text-sm font-bold text-white">No matches match the selected filters</div>
          <div className="mt-1 text-xs text-slate-400">Try clearing one of the filters above to broaden the match scope.</div>
        </section>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex gap-1 rounded-xl border border-subtle bg-surface p-1">
              {([
                ['metrics', 'Team Metrics'],
                ['lineup', 'Lineup & Best 5'],
              ] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`cursor-pointer rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                    tab === id ? 'bg-brand text-white shadow' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="font-mono text-xs text-slate-400">
              Scope: <strong className="text-slate-200">{metrics.gp} {metrics.gp === 1 ? 'Game' : 'Games'}</strong>
            </span>
          </div>

          {tab === 'lineup' ? (
            <LegacyLineupBridge lineupData={lineupData} selectedTeam={selectedTeam} />
          ) : (
            <>
              <section className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
                <div className="rounded-xl border border-subtle bg-elevated px-4.5 py-4">
                  <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">Off Rating</div>
                  <div className="mt-1.5 font-mono text-2xl leading-tight font-extrabold text-emerald-400 tabular-nums sm:text-3xl">{metrics.adv.offRtg}</div>
                  <div className="mt-1.5 text-xs text-slate-400">Points per 100 possessions</div>
                </div>
                <div className="rounded-xl border border-subtle bg-elevated px-4.5 py-4">
                  <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">Def Rating</div>
                  <div className="mt-1.5 font-mono text-2xl leading-tight font-extrabold text-brand-light tabular-nums sm:text-3xl">{metrics.adv.defRtg}</div>
                  <div className="mt-1.5 text-xs text-slate-400">Opponent pts per 100 poss.</div>
                </div>
                <div className="rounded-xl border border-subtle bg-elevated px-4.5 py-4">
                  <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">Net Rating</div>
                  <div className={`mt-1.5 font-mono text-2xl leading-tight font-extrabold tabular-nums sm:text-3xl ${metrics.netPositive ? 'text-amber-court' : 'text-rose-400'}`}>
                    {metrics.netRtgLabel}
                  </div>
                  <div className="mt-1.5 text-xs text-slate-400">Off Rating − Def Rating</div>
                </div>
                <div className="rounded-xl border border-subtle bg-elevated px-4.5 py-4">
                  <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">Pace</div>
                  <div className="mt-1.5 font-mono text-2xl leading-tight font-extrabold text-purple-400 tabular-nums sm:text-3xl">{metrics.adv.pace}</div>
                  <div className="mt-1.5 text-xs text-slate-400">Possessions per 40 min</div>
                </div>
              </section>

              <section className="rounded-2xl border border-subtle bg-surface p-4 sm:px-5.5 sm:py-5">
                <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold tracking-wider text-slate-200 uppercase">Four Factors</span>
                  <span className="font-mono text-[11px] text-slate-400">{selectedTeam} vs Opponents</span>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {metrics.fourFactorCards.map(f => (
                    <div key={f.label} className="rounded-xl border border-subtle bg-elevated p-4">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold text-brand-light">{f.label}</span>
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                          Opp <strong className="text-slate-200">{f.oppVal}</strong>
                        </span>
                      </div>
                      <div className="mt-1.5 font-mono text-2xl font-extrabold text-white tabular-nums">{f.teamVal}</div>
                      <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                        <div className={`h-full rounded-full ${f.better ? 'bg-brand' : 'bg-amber-court'}`} style={{ width: `${f.pct}%` }} />
                      </div>
                      <div className="mt-2 text-[11px] text-slate-400">{f.title}</div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="rounded-2xl border border-subtle bg-surface p-4 sm:px-5.5 sm:py-5">
                <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-extrabold tracking-wider text-slate-200 uppercase">Shooting Breakdown &amp; Efficiency</span>
                  <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums">
                    <span className="rounded-lg border border-subtle bg-elevated px-2.5 py-1 text-slate-300">
                      FG% <strong className="text-white">{metrics.pctStr(metrics.ts.fgm, metrics.ts.fga)}</strong>
                    </span>
                    <span className="rounded-lg border border-subtle bg-elevated px-2.5 py-1 text-slate-300">
                      eFG% <strong className="text-brand-light">{metrics.adv.efgPct !== 'N/A' ? `${metrics.adv.efgPct}%` : 'N/A'}</strong>
                    </span>
                    <span className="rounded-lg border border-subtle bg-elevated px-2.5 py-1 text-slate-300">
                      TS% <strong className="text-emerald-400">{metrics.adv.tsPct !== 'N/A' ? `${metrics.adv.tsPct}%` : 'N/A'}</strong>
                    </span>
                  </div>
                </div>
                <div className="overflow-hidden rounded-xl border border-subtle bg-elevated">
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-subtle bg-slate-900/70 text-slate-400">
                          <th className="px-3.5 py-2.5 text-left text-[11px] font-bold tracking-wider uppercase">Category</th>
                          <th className="px-3.5 py-2.5 text-center text-[11px] font-bold tracking-wider uppercase">Made / Att</th>
                          <th className="px-3.5 py-2.5 text-center text-[11px] font-bold tracking-wider uppercase">Accuracy</th>
                          <th className="px-3.5 py-2.5 text-center text-[11px] font-bold tracking-wider uppercase">Total PTS</th>
                          <th className="px-3.5 py-2.5 text-center text-[11px] font-bold tracking-wider uppercase">Per Game</th>
                          <th className="px-3.5 py-2.5 text-center text-[11px] font-bold tracking-wider uppercase">Pts Share</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-subtle/80">
                        {metrics.shootingRows.map(r => (
                          <tr key={r.label}>
                            <td className="px-3.5 py-2.5 text-left text-[13px] font-semibold text-white">{r.label}</td>
                            <td className="px-3.5 py-2.5 text-center font-mono text-[13px] text-slate-300 tabular-nums">{r.madeAtt}</td>
                            <td className="px-3.5 py-2.5 text-center font-mono text-[13px] font-bold text-brand-light tabular-nums">{r.pct}</td>
                            <td className="px-3.5 py-2.5 text-center font-mono text-[13px] font-bold text-white tabular-nums">{r.total}</td>
                            <td className="px-3.5 py-2.5 text-center font-mono text-[13px] font-semibold text-emerald-400 tabular-nums">{r.perGame}</td>
                            <td className="px-3.5 py-2.5 text-center font-mono text-[13px] text-slate-400 tabular-nums">{r.share}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="border-t border-subtle bg-slate-900/60">
                        <tr>
                          <td className="px-3.5 py-2.5 text-left text-[13px] font-bold text-slate-200">Total Scoring (All FG + FT)</td>
                          <td className="px-3.5 py-2.5 text-center font-mono text-[13px] text-slate-300 tabular-nums">{metrics.ts.fgm} / {metrics.ts.fga} FG</td>
                          <td className="px-3.5 py-2.5 text-center font-mono text-[13px] font-bold text-brand-light tabular-nums">{metrics.pctStr(metrics.ts.fgm, metrics.ts.fga)}</td>
                          <td className="px-3.5 py-2.5 text-center font-mono text-[13px] font-extrabold text-white tabular-nums">{metrics.totalPts}</td>
                          <td className="px-3.5 py-2.5 text-center font-mono text-[13px] font-bold text-emerald-400 tabular-nums">{(metrics.totalPts / metrics.safeGp).toFixed(1)} PPG</td>
                          <td className="px-3.5 py-2.5 text-center font-mono text-[13px] text-slate-300 tabular-nums">{metrics.totalPts ? '100.0%' : '0.0%'}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              </section>

              <section className="rounded-2xl border border-subtle bg-surface p-4 sm:px-5.5 sm:py-5">
                <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold tracking-wider text-slate-200 uppercase">Scoring Breakdown</span>
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-400">
                    {metrics.scoringBreakdown.trackedGp > 0 && metrics.scoringBreakdown.trackedGp < metrics.scoringBreakdown.totalGp && (
                      <span className="rounded-md border border-subtle bg-elevated px-2 py-0.5 text-slate-300 tabular-nums">
                        {metrics.scoringBreakdown.trackedGp} / {metrics.scoringBreakdown.totalGp} Games
                      </span>
                    )}
                    <span>{selectedTeam} vs Opponents · Per Game</span>
                  </div>
                </div>
                {metrics.scoringBreakdown.trackedGp === 0 ? (
                  <div className="rounded-xl border border-subtle bg-elevated px-4 py-5 text-center text-xs text-slate-400">
                    No scoring breakdown data synced for these matches yet. Run <strong className="text-slate-200">Sync Now</strong> in Sync Competitions to populate Points in the Paint, Turnovers, Fastbreak, Second Chance, and Bench points.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                    {metrics.scoringBreakdown.cards.map(c => (
                      <div key={c.key} className="flex flex-col rounded-xl border border-subtle bg-elevated p-4">
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs leading-tight font-extrabold text-brand-light">{c.label}</span>
                          <span className="shrink-0 whitespace-nowrap font-mono text-[11px] text-slate-400 tabular-nums">
                            Opp <strong className="text-slate-200">{c.oppAvg}</strong>
                          </span>
                        </div>
                        <div className="mt-auto pt-2.5">
                          <div className="flex items-baseline gap-1 font-mono text-2xl font-extrabold text-white tabular-nums">
                            <span>{c.teamAvg}</span>
                            {c.hasData && <span className="text-xs font-semibold text-slate-400">PPG</span>}
                          </div>
                          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                            <div className={`h-full rounded-full ${c.better ? 'bg-brand' : 'bg-amber-court'}`} style={{ width: `${c.barPct}%` }} />
                          </div>
                          <div className="mt-2 text-[11px] text-slate-400 tabular-nums">
                            {c.hasData
                              ? `${c.teamTotal} total${c.share ? ` · ${c.share} PTS` : ''}`
                              : 'Not synced'}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="rounded-2xl border border-subtle bg-surface p-4 sm:px-5.5 sm:py-5">
                <div className="mb-3.5 flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold tracking-wider text-slate-200 uppercase">Team Defense</span>
                  <span className="font-mono text-[11px] text-slate-400">{metrics.gp} {metrics.gp === 1 ? 'Match' : 'Matches'}</span>
                </div>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3">
                  {[
                    ['Def Rating', metrics.adv.defRtg, 'Pts allowed / 100 poss.', 'text-brand-light'],
                    ['Opp PPG', metrics.oppPpg, 'Opponent pts / game', 'text-white'],
                    ['Opp eFG%', metrics.advOpp.efgPct !== 'N/A' ? `${metrics.advOpp.efgPct}%` : 'N/A', 'Opponent shooting eff.', 'text-white'],
                    ['Forced TOV%', metrics.advOpp.tovPct !== 'N/A' ? `${metrics.advOpp.tovPct}%` : 'N/A', 'Opp turnovers / play', 'text-emerald-400'],
                    ['DRB%', metrics.drbPct, 'Team DRB / (DRB + Opp ORB)', 'text-emerald-400'],
                    ['Opp FT Rate', metrics.advOpp.ftRate, 'Opp FTA / Opp FGA', 'text-amber-court'],
                    ['SPG', metrics.spg, 'Steals per game', 'text-cyan-400'],
                    ['BPG', metrics.bpg, 'Blocks per game', 'text-purple-400'],
                    ['PF/G', metrics.pfPg, 'Personal fouls / game', 'text-rose-400'],
                  ].map(([label, val, sub, color]) => (
                    <div key={String(label)} className="rounded-xl border border-subtle bg-elevated px-3.5 py-3">
                      <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">{label}</div>
                      <div className={`my-1 font-mono text-xl font-extrabold tabular-nums ${color}`}>{val}</div>
                      <div className="text-[11px] text-slate-400">{sub}</div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="rounded-2xl border border-subtle bg-surface p-4 sm:px-5.5 sm:py-5">
                <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-extrabold tracking-wider text-slate-200 uppercase">Game-by-Game Results</span>
                    <span className="hidden text-[11px] text-slate-500 sm:inline">• Click any row to inspect box score</span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400">Latest {Math.min(15, metrics.views.length)} of {metrics.views.length}</span>
                </div>
                <div className="overflow-hidden rounded-xl border border-subtle bg-elevated">
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-subtle bg-slate-900/70 text-slate-400">
                          <th className="px-3.5 py-2.5 text-left text-[11px] font-bold tracking-wider uppercase">Date</th>
                          <th className="px-3.5 py-2.5 text-left text-[11px] font-bold tracking-wider uppercase">Opponent</th>
                          <th className="px-3.5 py-2.5 text-center text-[11px] font-bold tracking-wider uppercase">{selectedTeam}</th>
                          <th className="px-3.5 py-2.5 text-center text-[11px] font-bold tracking-wider uppercase">Opp</th>
                          <th className="px-3.5 py-2.5 text-center text-[11px] font-bold tracking-wider uppercase">Margin</th>
                          <th className="px-3.5 py-2.5 text-center text-[11px] font-bold tracking-wider uppercase">Result</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-subtle/80">
                        {metrics.views
                          .slice()
                          .sort((a, b) => new Date(b.m.date || 0).getTime() - new Date(a.m.date || 0).getTime())
                          .slice(0, 15)
                          .map(v => {
                            const m = v.m;
                            const diff = (v.myScore ?? 0) - (v.oppScore ?? 0);
                            const win = diff > 0;
                            const compLabel = baseData.metaByMatch[m.id]?.competition || m.competition;
                            return (
                              <tr
                                key={m.id}
                                onClick={() => { void openBoxScore(m.id); }}
                                className="cursor-pointer transition hover:bg-blue-950/35"
                              >
                                <td className="px-3.5 py-2.5 text-left font-mono text-[13px] whitespace-nowrap text-slate-400">
                                  {m.date?.split('T')[0] || '—'}
                                </td>
                                <td className="px-3.5 py-2.5 text-left text-[13px] font-semibold text-white">
                                  <div>vs {v.oppLabel}</div>
                                  {!effectiveScope.competition && compLabel && (
                                    <div className="text-[11px] font-normal text-slate-400">{compLabel}</div>
                                  )}
                                </td>
                                <td className="px-3.5 py-2.5 text-center font-mono text-[13px] font-bold text-white tabular-nums">{v.myScore ?? '—'}</td>
                                <td className="px-3.5 py-2.5 text-center font-mono text-[13px] text-slate-400 tabular-nums">{v.oppScore ?? '—'}</td>
                                <td className={`px-3.5 py-2.5 text-center font-mono text-[13px] font-bold tabular-nums ${win ? 'text-emerald-400' : 'text-rose-400'}`}>
                                  {diff > 0 ? `+${diff}` : diff}
                                </td>
                                <td className="px-3.5 py-2.5 text-center">
                                  <span className={`inline-flex rounded px-2 py-0.5 text-[10px] font-extrabold ${win ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'}`}>
                                    {win ? 'W' : 'L'}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
