import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatGenderLabel, isMixGenderAllowed } from '@/shared/config/constants.js';
import { state } from '@/shared/config/state.js';
import { normalizeGender } from '@/shared/utils/match-utils.js';
import { getFacetedFilterOptions, pruneScopeForTeam, resolveAutoLevel, sortAgeGroups } from '@/shared/ui/filter-options.js';
import { setActiveTeam, syncActiveTeam } from '@/shared/ui/active-team.js';
import {
  buildTeamProfileData,
  getTeamMatchGender,
  getTeamMatchLevel,
  getTeamsBaseData,
} from '@/features/players/teams/data.js';
import { useFilterScope, writeStoredScope } from '@/shared/hooks/useFilterScope';
import { DownloadIcon, FilterBar, ShieldIcon, XIcon } from '@/components/ui';
import type { ClubAgeGroup, FilterScope, Gender, Level } from '@/types';

const TEAMS_FILTER_STORAGE_KEY = 'ys_teams_filters_v1';

interface TeamMatchView {
  m: { id: string; date?: string | null };
  myScore: number | null;
  oppScore: number | null;
  oppLabel: string;
}

interface TeamPlayerRow {
  id: string | null;
  name: string;
  gp: number;
  pts: number;
  fgm: number;
  fga: number;
  trb: number;
  ast: number;
  tov: number;
  effTotal: number;
  ppg: number;
  rpg: number;
  effAvg: number;
  fgPctVal: number;
}

interface CompSummary {
  name: string;
  level: string;
  gender: string;
  gp: number;
  w: number;
  l: number;
  pts: number;
  oppPts: number;
}

interface TeamProfileResult {
  views: TeamMatchView[];
  wins: number;
  losses: number;
  winRate: string;
  avgPts: string;
  avgOpp: string;
  diffNum: number | null;
  avgDiff: string;
  last5: TeamMatchView[];
  recentForm: string;
  offRtg: string | number;
  defRtg: string | number;
  netRtg: string | number;
  netRtgPositive: boolean;
  efgPct: string;
  compList: CompSummary[];
  teamPlayersList: TeamPlayerRow[];
}

interface TeamsBaseData {
  gsByMatch: Record<string, { ageGroup?: string; level?: string; gender?: string } | undefined>;
  metaByMatch: Record<string, { year?: string; competition?: string; level?: string; ageGroup?: string; gender?: string } | undefined>;
  uniqueCompleted: Array<{
    id: string;
    date?: string | null;
    home_team?: string | null;
    opponent?: string | null;
    competition?: string | null;
    ageGroup?: string;
  }>;
  filterRows: Array<{
    year: string;
    competition: string;
    level: string;
    ageGroup: string;
    gender: string;
    team: string;
  }>;
  getMatchCompetition: (match: unknown, gs?: unknown) => null;
}

type FacetedOptions = Record<'year' | 'competition' | 'level' | 'ageGroup' | 'gender' | 'team', string[]>;

const PERFORMANCE_CATEGORIES = [
  { key: 'pts', label: 'PTS', accent: 'text-emerald-400', fg: false, total: (p: TeamPlayerRow) => p.pts, average: (p: TeamPlayerRow) => p.ppg },
  { key: 'fg', label: 'FG%', accent: 'text-blue-400', fg: true, total: (p: TeamPlayerRow) => p.fgPctVal, average: (p: TeamPlayerRow) => p.fgPctVal },
  { key: 'reb', label: 'REB', accent: 'text-amber-400', fg: false, total: (p: TeamPlayerRow) => p.trb, average: (p: TeamPlayerRow) => p.rpg },
  { key: 'ast', label: 'AST', accent: 'text-purple-400', fg: false, total: (p: TeamPlayerRow) => p.ast, average: (p: TeamPlayerRow) => p.ast / p.gp },
  { key: 'tov', label: 'TO', accent: 'text-rose-400', fg: false, total: (p: TeamPlayerRow) => p.tov, average: (p: TeamPlayerRow) => p.tov / p.gp },
  { key: 'eff', label: 'EFF', accent: 'text-cyan-400', fg: false, total: (p: TeamPlayerRow) => p.effTotal, average: (p: TeamPlayerRow) => p.effAvg },
] as const;

export function TeamsPage() {
  const [loading, setLoading] = useState(true);
  const [baseData, setBaseData] = useState<TeamsBaseData | null>(null);
  const [profile, setProfile] = useState<TeamProfileResult | null>(null);
  const [topMetric, setTopMetric] = useState<'total' | 'average'>(() => (
    state.teamsMetric === 'average' ? 'average' : 'total'
  ));

  const { scope, setScope, updateField, reset, hasFilters } = useFilterScope({
    storageKey: TEAMS_FILTER_STORAGE_KEY,
    initialScope: {
      year: state.teamsYear || '',
      competition: state.teamsComp || '',
      level: (state.teamsLevel || '') as Level | '',
      ageGroup: (state.teamsAgeGroup || '') as ClubAgeGroup | '',
      gender: (state.teamsGender || '') as Gender | '',
      team: syncActiveTeam('teamsTeam') || state.teamsTeam || '',
    },
  });

  const syncLegacyState = useCallback((nextScope: FilterScope, metric: 'total' | 'average') => {
    state.teamsYear = nextScope.year;
    state.teamsComp = nextScope.competition;
    state.teamsLevel = nextScope.level;
    state.teamsAgeGroup = nextScope.ageGroup;
    state.teamsGender = nextScope.gender;
    state.teamsTeam = nextScope.team || '';
    state.teamsMetric = metric;
    writeStoredScope(TEAMS_FILTER_STORAGE_KEY, nextScope, { metric });
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = (await getTeamsBaseData()) as TeamsBaseData;
        if (!cancelled) setBaseData(data);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const derived = useMemo(() => {
    if (!baseData) return null;
    const { gsByMatch, metaByMatch, uniqueCompleted, filterRows, getMatchCompetition } = baseData;
    const filterOptions = getFacetedFilterOptions(filterRows, {
      year: scope.year,
      competition: scope.competition,
      level: scope.level,
      ageGroup: scope.level === 'Club' ? scope.ageGroup : '',
      gender: normalizeGender(scope.gender),
      team: scope.team || '',
    }) as FacetedOptions;

    const effectiveLevel = resolveAutoLevel(scope.team || '', scope.level, filterOptions.level) as Level | '';
    const availableAges = sortAgeGroups(filterOptions.ageGroup) as string[];
    const effectiveAge = effectiveLevel === 'Club' && scope.ageGroup && availableAges.includes(scope.ageGroup)
      ? scope.ageGroup
      : '';

    const yearByMatch: Record<string, string> = {};
    const levelByMatch: Record<string, string> = {};
    const ageByMatch: Record<string, string> = {};
    const compSet = new Set<string>();
    const yearSet = new Set<string>();
    const teamMatchCounts = new Map<string, number>();

    for (const m of uniqueCompleted) {
      const gs = gsByMatch[m.id];
      const compMeta = getMatchCompetition(m, gs);
      const yr = metaByMatch[m.id]?.year || (m.date || '').slice(0, 4) || '';
      const lv = metaByMatch[m.id]?.level || getTeamMatchLevel(m, gs, compMeta);
      const ag = metaByMatch[m.id]?.ageGroup || gs?.ageGroup || m.ageGroup || '';
      const gd = metaByMatch[m.id]?.gender || getTeamMatchGender(m, gs, compMeta);
      yearByMatch[m.id] = yr;
      levelByMatch[m.id] = lv;
      ageByMatch[m.id] = ag;

      const competition = metaByMatch[m.id]?.competition || m.competition;
      if (competition) compSet.add(competition);
      if (yr) yearSet.add(yr);

      if (effectiveLevel && lv !== effectiveLevel) continue;
      if (effectiveLevel === 'Club' && effectiveAge && ag !== effectiveAge) continue;
      if (scope.year && yr !== scope.year) continue;
      if (scope.competition && competition !== scope.competition) continue;
      if (scope.gender && normalizeGender(gd) !== normalizeGender(scope.gender)) continue;

      if (m.home_team) teamMatchCounts.set(m.home_team, (teamMatchCounts.get(m.home_team) || 0) + 1);
      if (m.opponent) teamMatchCounts.set(m.opponent, (teamMatchCounts.get(m.opponent) || 0) + 1);
    }

    const selectedTeam = scope.team && teamMatchCounts.has(scope.team) ? scope.team : '';
    const effectiveComp = scope.competition && compSet.has(scope.competition) ? scope.competition : '';
    const effectiveYear = scope.year && yearSet.has(scope.year) ? scope.year : '';
    const normGender = normalizeGender(scope.gender);
    const effectiveGender = normGender && (filterOptions.gender.includes(normGender) || (normGender === 'MIX' && isMixGenderAllowed(effectiveLevel)))
      ? normGender
      : '';

    let teamMatches = [] as TeamsBaseData['uniqueCompleted'];
    if (selectedTeam) {
      const target = selectedTeam.trim().toLowerCase();
      teamMatches = uniqueCompleted.filter(m => (
        String(m.home_team || '').trim().toLowerCase() === target
        || String(m.opponent || '').trim().toLowerCase() === target
      ));
      if (effectiveLevel) teamMatches = teamMatches.filter(m => levelByMatch[m.id] === effectiveLevel);
      if (effectiveLevel === 'Club' && effectiveAge) teamMatches = teamMatches.filter(m => ageByMatch[m.id] === effectiveAge);
      if (effectiveYear) teamMatches = teamMatches.filter(m => yearByMatch[m.id] === effectiveYear);
      if (effectiveComp) teamMatches = teamMatches.filter(m => (metaByMatch[m.id]?.competition || m.competition) === effectiveComp);
      if (effectiveGender) teamMatches = teamMatches.filter(m => normalizeGender(metaByMatch[m.id]?.gender) === effectiveGender);
    }

    const teamLevelSet = new Set<string>();
    const teamGenderSet = new Set<string>();
    for (const m of teamMatches) {
      const lv = levelByMatch[m.id];
      const gd = normalizeGender(metaByMatch[m.id]?.gender);
      if (lv) teamLevelSet.add(lv);
      if (gd) teamGenderSet.add(gd);
    }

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
      teamMatches,
      subtitleLevel: effectiveLevel || ([...teamLevelSet].join(' / ') || 'All Levels'),
      subtitleGender: formatGenderLabel(effectiveGender) || ([...teamGenderSet].map(formatGenderLabel).join(' / ') || 'All Genders'),
      quickPickTeams: [...teamMatchCounts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 6),
      filterOptions: {
        years: [...filterOptions.year].sort((a: string, b: string) => b.localeCompare(a)),
        competitions: [...filterOptions.competition].sort((a: string, b: string) => a.localeCompare(b)),
        levels: filterOptions.level as string[],
        ageGroups: availableAges,
        genders: filterOptions.gender as string[],
        teams: [...filterOptions.team].sort((a: string, b: string) => a.localeCompare(b)),
      },
    };
  }, [baseData, scope]);

  useEffect(() => {
    if (!derived) return;
    syncLegacyState(derived.effectiveScope, topMetric);
  }, [derived, topMetric, syncLegacyState]);

  useEffect(() => {
    if (!baseData || !derived?.selectedTeam) {
      setProfile(null);
      return;
    }
    let cancelled = false;
    (async () => {
      const next = (await buildTeamProfileData(derived.selectedTeam, derived.teamMatches, baseData)) as TeamProfileResult;
      if (!cancelled) setProfile(next);
    })();
    return () => { cancelled = true; };
  }, [baseData, derived]);

  const handleFilterChange = <K extends keyof FilterScope>(field: K, value: FilterScope[K]) => {
    if (field === 'team') {
      const nextTeam = setActiveTeam(String(value || ''));
      setScope(prev => pruneScopeForTeam(baseData?.filterRows || [], prev, nextTeam) as FilterScope);
      return;
    }
    updateField(field, value);
  };

  const handleReset = () => {
    setActiveTeam('');
    reset();
  };

  const handleExportReport = () => {
    const activeScope = derived?.effectiveScope || scope;
    syncLegacyState(activeScope, topMetric);
    try {
      sessionStorage.setItem('ys_vrc_prefill_v1', JSON.stringify({
        year: activeScope.year,
        competition: activeScope.competition,
        level: activeScope.level,
        ageGroup: activeScope.ageGroup,
        gender: activeScope.gender,
        team: activeScope.team || '',
      }));
    } catch {
      // Ignore storage errors in restricted environments
    }
    void window.navigate?.('export');
  };

  if (loading || !derived) {
    return (
      <div className="loading">
        <div className="spinner" />
        <span>Loading teams…</span>
      </div>
    );
  }

  const { selectedTeam, effectiveScope, subtitleLevel, subtitleGender, quickPickTeams, filterOptions } = derived;

  return (
    <div className="mx-auto flex max-w-[1320px] flex-col gap-5">
      <section className="rounded-xl border border-border-subtle bg-surface p-4 sm:px-5 sm:py-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">TEAM PROFILE</div>
            <h1 className="mt-0.5 mb-0 text-lg font-extrabold tracking-tight text-white sm:text-xl">
              {selectedTeam || 'Team Overview'}
            </h1>
            {selectedTeam && (
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                <span className="font-semibold text-zinc-200">{effectiveScope.competition || 'All Competitions'}</span>
                <span>•</span>
                <span>{subtitleLevel}</span>
                <span>•</span>
                <span>{subtitleGender}</span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedTeam && (
              <button
                type="button"
                onClick={handleExportReport}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-transparent bg-brand px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-500"
              >
                <DownloadIcon size={14} />
                <span>Export PNG / PDF</span>
              </button>
            )}
            {hasFilters && (
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border-subtle bg-elevated px-2.5 py-1.5 text-xs font-medium text-zinc-100 transition-colors hover:bg-zinc-800"
              >
                <XIcon size={14} />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        <FilterBar
          scope={effectiveScope}
          options={filterOptions}
          onChange={handleFilterChange}
        />
      </section>

      {!selectedTeam ? (
        <section className="rounded-2xl border border-border-subtle bg-surface px-6 py-11 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-brand/30 bg-brand/15 text-brand-light">
            <ShieldIcon size={24} />
          </div>
          <h2 className="m-0 text-base font-extrabold text-white sm:text-lg">Select a Team First</h2>
          <div className="mx-auto mt-1.5 max-w-[460px] text-xs text-slate-400 sm:text-sm">
            Choose a team from the filter bar above or tap one of the active teams below to inspect its full profile and performance leaders.
          </div>
          {quickPickTeams.length > 0 && (
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              {quickPickTeams.map(([tm, count]) => (
                <button
                  key={tm}
                  type="button"
                  onClick={() => handleFilterChange('team', tm)}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-border-subtle bg-card px-3.5 py-2 text-xs font-bold text-slate-200 transition hover:border-brand/50 hover:bg-brand/20 hover:text-white"
                >
                  <span>{tm}</span>
                  <span className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-slate-400 tabular-nums">{count} GP</span>
                </button>
              ))}
            </div>
          )}
        </section>
      ) : !profile ? (
        <div className="loading">
          <div className="spinner" />
          <span>Loading team profile…</span>
        </div>
      ) : (
        <>
          <section className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
            <div className="rounded-xl border border-border-subtle bg-card px-4.5 py-4">
              <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">Total Players</div>
              <div className="mt-1.5 font-mono text-2xl leading-[1.15] font-extrabold text-brand-light tabular-nums sm:text-3xl">
                {profile.teamPlayersList.length}
              </div>
              <div className="mt-1.5 text-xs text-slate-400">Players on active roster</div>
            </div>

            <div className="rounded-xl border border-border-subtle bg-card px-4.5 py-4">
              <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">Competitions</div>
              <div className="mt-1.5 font-mono text-2xl leading-[1.15] font-extrabold text-purple-400 tabular-nums sm:text-3xl">
                {profile.compList.length}
              </div>
              <div className="mt-1.5 text-xs text-slate-400">{profile.views.length} total matches</div>
            </div>

            <div className="rounded-xl border border-border-subtle bg-card px-4.5 py-4">
              <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">Record</div>
              <div className="mt-1.5 font-mono text-2xl leading-[1.15] font-extrabold text-emerald-400 tabular-nums sm:text-3xl">
                {profile.wins}–{profile.losses}
              </div>
              <div className="mt-1.5 text-xs text-slate-400">Win Rate: {profile.winRate}</div>
            </div>

            <div className="rounded-xl border border-border-subtle bg-card px-4.5 py-4">
              <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">Avg Points</div>
              <div className="mt-1.5 font-mono text-2xl leading-[1.15] font-extrabold text-amber-court tabular-nums sm:text-3xl">
                {profile.avgPts}
              </div>
              <div className="mt-1.5 text-xs text-slate-400">
                Opp: {profile.avgOpp} PPG • Diff{' '}
                <span className={`font-mono font-bold tabular-nums ${profile.diffNum != null && profile.diffNum >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {profile.avgDiff}
                </span>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-border-subtle bg-surface px-5.5 py-5">
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-extrabold tracking-wider text-slate-200 uppercase">Last 5 Matches</span>
                <span className="hidden text-[11px] text-slate-500 sm:inline">• Click any match to inspect box score</span>
              </div>
              <span className="font-mono text-xs text-slate-400">
                Recent Form: <strong className="text-slate-200">{profile.recentForm}</strong>
              </span>
            </div>

            {profile.last5.length > 0 ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
                {profile.last5.map(v => {
                  const win = (v.myScore || 0) > (v.oppScore || 0);
                  const dateLabel = v.m.date && !Number.isNaN(Date.parse(v.m.date))
                    ? new Date(v.m.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
                    : '—';
                  return (
                    <button
                      key={v.m.id}
                      type="button"
                      onClick={() => { void window.openBoxScore?.(v.m.id); }}
                      className="flex cursor-pointer items-center justify-between gap-1.5 rounded-xl border border-border-subtle bg-card px-3.5 py-3 text-left transition hover:border-brand/60 sm:flex-col sm:items-stretch"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`rounded px-2 py-0.5 text-[10px] font-extrabold ${win ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'}`}>
                          {win ? 'W' : 'L'}
                        </span>
                        <span className="font-mono text-[11px] text-slate-400">{dateLabel}</span>
                      </div>
                      <div className="truncate text-xs font-semibold text-slate-200" title={v.oppLabel}>{v.oppLabel}</div>
                      <div className="font-mono text-sm font-extrabold text-white tabular-nums">
                        {v.myScore ?? '—'} - {v.oppScore ?? '—'}
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="py-6 text-center text-xs text-slate-400">No completed matches in this scope.</div>
            )}
          </section>

          <section className="rounded-2xl border border-border-subtle bg-surface px-5.5 py-5">
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold tracking-wider text-slate-200 uppercase">Top 3 Team Performance</span>
              <div className="inline-flex gap-1 rounded-xl border border-border-subtle bg-card p-1">
                {(['total', 'average'] as const).map(mode => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setTopMetric(mode)}
                    className={`cursor-pointer rounded-lg px-3.5 py-[5px] text-xs font-semibold transition ${
                      topMetric === mode ? 'bg-brand text-white shadow' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {mode === 'total' ? 'Total' : 'Average'}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {PERFORMANCE_CATEGORIES.map(category => {
                const value = (p: TeamPlayerRow) => category[topMetric](p);
                const topPlayers = [...profile.teamPlayersList]
                  .filter(p => p.gp > 0 && (!category.fg || p.fga > 0))
                  .sort((a, b) => value(b) - value(a))
                  .slice(0, 3);

                return (
                  <div key={category.key} className="min-w-0 rounded-xl border border-border-subtle bg-card px-4 py-3.5">
                    <div className="mb-2.5 flex items-center justify-between">
                      <span className={`text-xs font-extrabold tracking-wider uppercase ${category.accent}`}>{category.label}</span>
                      <span className="font-mono text-[10px] text-slate-500 uppercase">{topMetric === 'average' ? 'Per Game' : 'Total'}</span>
                    </div>
                    {topPlayers.length > 0 ? (
                      <div className="divide-y divide-border-subtle/80">
                        {topPlayers.map((p, idx) => (
                          <div
                            key={p.id || p.name}
                            onClick={p.id ? () => {
                              void import('@/features/players/directory/stats-modal.js').then(m => m.showPlayerStats(p.id!));
                            } : undefined}
                            className={`flex min-w-0 items-center justify-between gap-2 py-1.5 ${p.id ? 'cursor-pointer transition hover:text-brand-light' : ''}`}
                          >
                            <span className="flex min-w-0 flex-1 items-center gap-1.5 text-xs font-medium text-slate-200">
                              <span className="shrink-0 font-mono text-slate-500">{idx + 1}.</span>
                              <span className="truncate">{p.name}</span>
                              <span className="shrink-0 rounded bg-elevated px-1.5 py-px font-mono text-[10px] text-slate-400 tabular-nums">{p.gp} GP</span>
                            </span>
                            <span className="font-mono text-xs font-extrabold whitespace-nowrap text-white tabular-nums">
                              {category.fg ? (
                                <>
                                  {value(p).toFixed(1)}% <span className="font-normal text-slate-400">({p.fgm}/{p.fga})</span>
                                </>
                              ) : value(p).toFixed(1)}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="py-2 text-xs text-slate-500">No data</div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <section className="rounded-2xl border border-border-subtle bg-surface px-5.5 py-5">
              <div className="mb-3.5 flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold tracking-wider text-slate-200 uppercase">Efficiency Snapshot</span>
                <span className="font-mono text-[10px] text-slate-500">Per 100 Poss</span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-border-subtle bg-card px-4 py-3.5">
                  <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Off Rating</div>
                  <div className="mt-1.5 font-mono text-2xl leading-[1.15] font-extrabold text-emerald-400 tabular-nums">{profile.offRtg}</div>
                </div>
                <div className="rounded-xl border border-border-subtle bg-card px-4 py-3.5">
                  <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Def Rating</div>
                  <div className="mt-1.5 font-mono text-2xl leading-[1.15] font-extrabold text-brand-light tabular-nums">{profile.defRtg}</div>
                </div>
                <div className="rounded-xl border border-border-subtle bg-card px-4 py-3.5">
                  <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Net Rating</div>
                  <div className={`mt-1.5 font-mono text-2xl leading-[1.15] font-extrabold tabular-nums ${profile.netRtgPositive ? 'text-amber-court' : 'text-rose-400'}`}>
                    {profile.netRtg}
                  </div>
                </div>
                <div className="rounded-xl border border-border-subtle bg-card px-4 py-3.5">
                  <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Effective FG%</div>
                  <div className="mt-1.5 font-mono text-2xl leading-[1.15] font-extrabold text-white tabular-nums">{profile.efgPct}</div>
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-border-subtle bg-surface px-5.5 py-5 lg:col-span-2">
              <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-extrabold tracking-wider text-slate-200 uppercase">Competitions</span>
                  <span className="hidden text-[11px] text-slate-500 sm:inline">• Click row to filter competition</span>
                </div>
                {effectiveScope.competition && (
                  <button
                    type="button"
                    onClick={() => handleFilterChange('competition', '')}
                    className="cursor-pointer rounded-lg border border-brand/40 bg-brand/20 px-2.5 py-[3px] text-[11px] font-semibold text-brand-light hover:text-white"
                  >
                    Show All Competitions
                  </button>
                )}
              </div>
              {profile.compList.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400">No competitions yet</div>
              ) : (
                <div className="overflow-hidden rounded-xl border border-border-subtle bg-card">
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-border-subtle bg-surface/70 text-slate-400">
                          <th className="px-3.5 py-2.5 text-left text-[11px] font-bold tracking-wider uppercase">Competition</th>
                          <th className="px-3.5 py-2.5 text-left text-[11px] font-bold tracking-wider uppercase">Level</th>
                          <th className="px-3.5 py-2.5 text-center text-[11px] font-bold tracking-wider uppercase">GP</th>
                          <th className="px-3.5 py-2.5 text-center text-[11px] font-bold tracking-wider uppercase">W–L</th>
                          <th className="px-3.5 py-2.5 text-center text-[11px] font-bold tracking-wider uppercase">PPG</th>
                          <th className="px-3.5 py-2.5 text-center text-[11px] font-bold tracking-wider uppercase">Opp PPG</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-subtle/80">
                        {profile.compList.map(c => (
                          <tr
                            key={c.name}
                            onClick={() => handleFilterChange('competition', c.name)}
                            className={`cursor-pointer transition hover:bg-elevated/70 ${effectiveScope.competition === c.name ? 'bg-brand/15' : ''}`}
                          >
                            <td className="px-3.5 py-[11px] text-[13px] font-semibold text-white">
                              <span className="inline-flex items-center gap-1.5">
                                <span>{c.name}</span>
                                <span className="text-[11px] text-brand-light">→</span>
                              </span>
                            </td>
                            <td className="px-3.5 py-[11px] text-[13px] text-slate-400">
                              {c.level}{c.gender !== '—' ? ` · ${formatGenderLabel(c.gender)}` : ''}
                            </td>
                            <td className="px-3.5 py-[11px] text-center font-mono text-[13px] text-slate-200 tabular-nums">{c.gp}</td>
                            <td className="px-3.5 py-[11px] text-center font-mono text-[13px] font-bold text-emerald-400 tabular-nums">{c.w}–{c.l}</td>
                            <td className="px-3.5 py-[11px] text-center font-mono text-[13px] font-semibold text-white tabular-nums">{(c.pts / c.gp).toFixed(1)}</td>
                            <td className="px-3.5 py-[11px] text-center font-mono text-[13px] text-slate-400 tabular-nums">{(c.oppPts / c.gp).toFixed(1)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
