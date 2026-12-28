import { useEffect, useMemo, useState } from 'react';
import { openBoxScore } from '@/js/app/router.js';
import { state } from '@/js/shared/config/state.js';
import { getSetting, txGetAll } from '@/js/shared/db/index.js';
import { setActiveTeam, syncActiveTeam } from '@/js/shared/ui/active-team.js';
import { getFacetedFilterOptions, resolveAutoLevel, sortAgeGroups } from '@/js/shared/ui/filter-options.js';
import { loadMatchMetaMap } from '@/js/shared/utils/match-utils.js';
import {
  _clearSavedBoxScoreFilters,
  _loadSavedBoxScoreFilters,
  _normalizePlayerBox,
  _saveBoxScoreFilters,
  _sumPlayerBoxes,
} from '@/js/features/stats/boxscore/helpers.js';
import { useFilterScope } from '@/shared/hooks/useFilterScope';
import { FilterBar, ResetIcon, StatsIcon } from '@/components/ui';
import type { ClubAgeGroup, FilterScope, Gender, Level, Match } from '@/types';

type FacetMap = Record<'year' | 'competition' | 'level' | 'ageGroup' | 'gender' | 'team', string[]>;

interface GsEntry {
  homeBox?: unknown[];
  awayBox?: unknown[];
}

export function BoxScoreListPage() {
  const [loading, setLoading] = useState(true);
  const [matches, setMatches] = useState<Match[]>([]);
  const [teamName, setTeamName] = useState('My Team');
  const [gsMap, setGsMap] = useState<Record<string, GsEntry | undefined>>({});
  const [metaByMatch, setMetaByMatch] = useState<Record<string, Record<string, string | undefined>>>({});

  const { scope, setScope, updateField, reset, hasFilters } = useFilterScope({
    initialScope: (() => {
      const saved = _loadSavedBoxScoreFilters() as Record<string, string> | null;
      return {
        year: state.bsYear || saved?.bsYear || '',
        competition: state.bsCompetition || saved?.bsCompetition || '',
        level: (state.bsLevel || saved?.bsLevel || '') as Level | '',
        ageGroup: (state.bsAgeGroup || saved?.bsAgeGroup || '') as ClubAgeGroup | '',
        gender: (state.bsGender || saved?.bsGender || '') as Gender | '',
        team: syncActiveTeam('bsTeam') || state.bsTeam || saved?.bsTeam || '',
      };
    })(),
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [allMatches, defaultName] = await Promise.all([
          txGetAll('matches') as Promise<Match[]>,
          getSetting('team_name'),
        ]);
        const completed = (Array.isArray(allMatches) ? allMatches : [])
          .filter(m => m.status === 'completed' || m.status === 'live' || m.status === 'archived')
          .sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());
        const metaRes = await loadMatchMetaMap(completed, getSetting);
        if (!cancelled) {
          setMatches(completed);
          setTeamName(String(defaultName || 'My Team'));
          setGsMap((metaRes.gsMap || {}) as Record<string, GsEntry | undefined>);
          setMetaByMatch((metaRes.metaByMatch || {}) as Record<string, Record<string, string | undefined>>);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const derived = useMemo(() => {
    const filterRows = matches.flatMap(m => {
      const meta = metaByMatch[m.id] || {};
      const base = {
        year: meta.year || '',
        competition: meta.competition || m.competition || '',
        level: meta.level || '',
        ageGroup: meta.ageGroup || '',
        gender: meta.gender || '',
      };
      return [...new Set([m.home_team, m.opponent].filter(Boolean))].map(tm => ({ ...base, team: tm }));
    });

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

    let scoped = matches;
    if (effectiveYear) scoped = scoped.filter(m => (metaByMatch[m.id]?.year || '') === effectiveYear);
    if (effectiveComp) scoped = scoped.filter(m => (metaByMatch[m.id]?.competition || m.competition) === effectiveComp);
    if (effectiveLevel) scoped = scoped.filter(m => (metaByMatch[m.id]?.level || '') === effectiveLevel);
    if (effectiveLevel === 'Club' && effectiveAge) scoped = scoped.filter(m => (metaByMatch[m.id]?.ageGroup || '') === effectiveAge);
    if (effectiveGender) scoped = scoped.filter(m => (metaByMatch[m.id]?.gender || '') === effectiveGender);

    const teamSet = new Set(facets.team);
    for (const m of scoped) {
      if (m.home_team) teamSet.add(m.home_team);
      if (m.opponent) teamSet.add(m.opponent);
    }
    const selectedTeam = scope.team && teamSet.has(scope.team) ? scope.team : '';
    const list = selectedTeam
      ? scoped.filter(m => m.home_team === selectedTeam || m.opponent === selectedTeam)
      : [];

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
      list,
      filterOptions: {
        years: [...facets.year].sort((a, b) => b.localeCompare(a)),
        competitions: [...facets.competition].sort((a, b) => a.localeCompare(b)),
        levels: facets.level,
        ageGroups,
        genders: facets.gender,
        teams: [...teamSet].sort((a, b) => a.localeCompare(b)),
      },
    };
  }, [matches, metaByMatch, scope]);

  useEffect(() => {
    const s = derived.effectiveScope;
    state.bsYear = s.year;
    state.bsCompetition = s.competition;
    state.bsLevel = s.level;
    state.bsAgeGroup = s.ageGroup;
    state.bsGender = s.gender;
    state.bsTeam = s.team || '';
    _saveBoxScoreFilters();
  }, [derived.effectiveScope]);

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

  const handleReset = () => {
    setActiveTeam('');
    _clearSavedBoxScoreFilters();
    reset();
  };

  if (loading) {
    return (
      <div className="loading">
        <div className="spinner" />
        <span>Loading box scores…</span>
      </div>
    );
  }

  if (matches.length === 0) {
    return (
      <div className="mx-auto flex max-w-[1320px] flex-col gap-5">
        <section className="flex flex-col items-center justify-center rounded-2xl border border-border-subtle bg-surface px-6 py-11 text-center">
          <div className="mb-2 text-brand-light"><StatsIcon size={28} /></div>
          <div className="text-base font-bold text-slate-100">No completed matches</div>
        </section>
      </div>
    );
  }

  const { effectiveScope, selectedTeam, list, filterOptions } = derived;

  return (
    <div className="mx-auto flex max-w-[1320px] flex-col gap-5">
      <section className="rounded-xl border border-border-subtle bg-surface p-4 sm:px-5 sm:py-4">
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div>
            <div className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">BOX SCORE</div>
            <h1 className="mt-0.5 text-xl font-extrabold tracking-tight text-white sm:text-2xl">Match Box Score</h1>
            {selectedTeam && (
              <div className="mt-1 text-xs text-zinc-400">
                {selectedTeam} · {list.length} {list.length === 1 ? 'match' : 'matches'}
              </div>
            )}
          </div>
          {hasFilters && (
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border-subtle bg-elevated px-2.5 py-1.5 text-xs font-medium text-zinc-100 transition-colors hover:bg-zinc-800"
            >
              <ResetIcon size={13} />
              <span>Reset Filters</span>
            </button>
          )}
        </div>
        <FilterBar
          scope={effectiveScope}
          options={filterOptions}
          onChange={handleFilterChange}
          teamPlaceholder="— Select Team —"
        />
      </section>

      {!selectedTeam ? (
        <section className="flex flex-col items-center justify-center rounded-2xl border border-border-subtle bg-surface px-6 py-11 text-center">
          <div className="mb-2 text-brand-light"><StatsIcon size={28} /></div>
          <div className="text-base font-bold text-slate-100">Select a Team First</div>
          <div className="mt-1 text-[13px] text-slate-400">Choose a team from the filter above to view match box scores.</div>
        </section>
      ) : list.length === 0 ? (
        <section className="rounded-2xl border border-border-subtle bg-surface px-6 py-11 text-center">
          <div className="text-base font-bold text-slate-100">No matches match the selected filters</div>
        </section>
      ) : (
        <div className="flex flex-col gap-2.5">
          {list.map(m => {
            const gs = gsMap[m.id];
            const homeBox = gs?.homeBox || [];
            const awayBox = gs?.awayBox || [];
            const hs = homeBox.length ? _sumPlayerBoxes(homeBox.map(_normalizePlayerBox)).pts : m.home_score;
            const as = (m.opp_stats || awayBox.length)
              ? (m.opp_stats ? _normalizePlayerBox(m.opp_stats).pts : _sumPlayerBoxes(awayBox.map(_normalizePlayerBox)).pts)
              : m.away_score;
            const homeDisplay = m.home_team || teamName;
            const isHomeSelected = selectedTeam === homeDisplay;
            const isAwaySelected = selectedTeam === m.opponent;

            let resCode = '';
            if (hs != null && as != null && (isHomeSelected || isAwaySelected)) {
              const selScore = isHomeSelected ? hs : as;
              const oppScore = isHomeSelected ? as : hs;
              resCode = selScore > oppScore ? 'W' : (selScore < oppScore ? 'L' : 'D');
            }
            const win = hs != null && as != null ? (hs > as ? 'home' : as > hs ? 'away' : '') : '';

            return (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  _saveBoxScoreFilters();
                  void openBoxScore(m.id);
                }}
                className="w-full cursor-pointer rounded-[14px] border border-border-subtle bg-elevated px-4 py-3.5 text-left transition-all duration-150 hover:-translate-y-0.5 hover:border-brand/60 hover:bg-elevated/90"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                  <span>{m.date ? m.date.split('T')[0] : '—'}{m.venue ? ` · ${m.venue}` : ''}</span>
                  <span className="inline-flex items-center gap-1.5">
                    {resCode && (
                      <span
                        className={`inline-flex h-5 min-w-[22px] items-center justify-center rounded-md border px-1.5 font-mono text-[10px] font-extrabold tracking-wider ${
                          resCode === 'W'
                            ? 'border-emerald-500/35 bg-emerald-500/20 text-emerald-400'
                            : resCode === 'L'
                              ? 'border-rose-500/35 bg-rose-500/15 text-rose-400'
                              : 'border-slate-400/30 bg-slate-400/15 text-slate-300'
                        }`}
                      >
                        {resCode}
                      </span>
                    )}
                    {m.status === 'live' ? (
                      <span className="inline-flex items-center rounded-full border border-red-500/30 bg-red-500/15 px-2 py-0.5 text-[11px] font-semibold text-red-400">
                        LIVE
                      </span>
                    ) : m.competition ? (
                      <span className="font-semibold text-slate-300">{m.competition}</span>
                    ) : null}
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3">
                  <div className={`text-right text-sm font-bold ${isHomeSelected ? 'text-brand-light' : 'text-slate-300'}`}>
                    {homeDisplay}
                  </div>
                  <div className="font-mono text-2xl font-extrabold whitespace-nowrap tabular-nums">
                    <span className={win && win !== 'home' ? 'text-slate-500' : 'text-white'}>{hs ?? '—'}</span>
                    {' '}<span className="font-medium text-slate-500">–</span>{' '}
                    <span className={win && win !== 'away' ? 'text-slate-500' : 'text-white'}>{as ?? '—'}</span>
                  </div>
                  <div className={`text-left text-sm font-bold ${isAwaySelected ? 'text-rose-400' : 'text-slate-300'}`}>
                    {m.opponent}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
