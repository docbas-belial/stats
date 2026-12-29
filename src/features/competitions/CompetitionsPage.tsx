import { useCallback, useEffect, useMemo, useState } from 'react';
import { state } from '@/shared/config/state.js';
import { BSM_CLUB_AGES, BSM_LEVELS, formatGenderLabel } from '@/shared/config/constants.js';
import { getSetting, txGetAll } from '@/shared/db/index.js';
import { aggregatePlayerStats, filterMatchesByScope, loadMatchMetaMap } from '@/shared/utils/match-utils.js';
import { getGlobalFilterScope, updateGlobalFilterScope } from '@/shared/ui/active-team.js';
import { getFacetedFilterOptions, sortAgeGroups } from '@/shared/ui/filter-options.js';
import { computeScheduleCounts } from '@/features/sync-export/competition-sync.js';
import { countCompetitionMatches, deleteCompetitionCascade } from '@/features/matches/competitions/delete.js';
import {
  applyCompetitionFilterChange,
  buildCompetitionLeaders,
  competitionGroupLabel,
  competitionYear,
  computeCompetitionStandings,
  dateValue,
  filterCompetitions,
  getCompetitionFilterOptions,
  groupMatchesByCompetition,
} from '@/features/matches/competitions/standings.js';
import { openPlayerReport } from '@/app/router.js';
import { useModal, useToast } from '@/components/shell';
import {
  CalendarIcon,
  CheckIcon,
  ClockIcon,
  FlameIcon,
  ResetIcon,
  SyncIcon,
  TrashIcon,
  TrophyIcon,
} from '@/components/ui';
import type { Match, Player, PlayerMatchStat } from '@/types';

interface CompScheduleMatch {
  dateIso?: string;
  homeName?: string;
  awayName?: string;
  homeScore?: number | null;
  awayScore?: number | null;
  status: string;
  compName?: string;
}

interface CompetitionItem {
  id: string;
  compId?: string;
  name?: string;
  level?: string;
  ageGroup?: string;
  age_group?: string;
  gender?: string;
  year?: string;
  totalMatches?: number;
  completedMatches?: number;
  lastSyncedAt?: string;
  lastCheckedAt?: string;
  matches?: CompScheduleMatch[];
}

interface CompFilters {
  year: string;
  competition: string;
  level: string;
  ageGroup: string;
  gender: string;
}

type FacetMap = Record<'year' | 'competition' | 'level' | 'ageGroup' | 'gender', string[]>;

const FIELD_CLS =
  'w-full min-h-[44px] sm:min-h-[36px] h-9 rounded-[10px] border border-border-subtle bg-elevated px-3 py-1.5 text-base sm:text-[13px] text-slate-100 outline-none transition-[border-color,box-shadow] focus:border-brand focus:ring-2 focus:ring-brand/25';

function formatSynced(value?: string) {
  const ts = dateValue(value);
  if (ts == null) return 'Never synced';
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (diffMin < 1) return 'Synced just now';
  if (diffMin < 60) return `${diffMin} min ago`;
  if (diffMin < 1440) return `${Math.floor(diffMin / 60)} hr ago`;
  return `${Math.floor(diffMin / 1440)} days ago`;
}

function formatMatchDate(value?: string) {
  const ts = dateValue(value);
  if (ts == null) return '—';
  return new Date(ts).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function StatusPill({ label, tone }: { label: string; tone: 'brand' | 'success' | 'danger' }) {
  const cls = tone === 'success'
    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
    : tone === 'danger'
      ? 'bg-red-500/15 text-red-400 border-red-500/30'
      : 'bg-brand/15 text-brand-light border-brand/30';
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${cls}`}>
      {label}
    </span>
  );
}

export function CompetitionsPage() {
  const { openModal, closeModal } = useModal();
  const { pushToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [comps, setComps] = useState<CompetitionItem[]>([]);
  const [allMatches, setAllMatches] = useState<Match[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  const [rosters, setRosters] = useState<unknown[]>([]);
  const [pmsList, setPmsList] = useState<PlayerMatchStat[]>([]);
  const [defaultTeamName, setDefaultTeamName] = useState('My Team');
  const [gsMap, setGsMap] = useState<Record<string, unknown>>({});
  const [metaByMatch, setMetaByMatch] = useState<Record<string, Record<string, string | undefined>>>({});

  const [syncingCompId, setSyncingCompId] = useState<string | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);

  const [filters, setFilters] = useState<CompFilters>(() => {
    const global = getGlobalFilterScope();
    return {
      year: global.year || state.competitionsYear || '',
      competition: global.competition || state.competitionsCompetition || '',
      level: global.level || state.competitionsLevel || '',
      ageGroup: global.ageGroup || state.competitionsAgeGroup || '',
      gender: global.gender || state.competitionsGender || '',
    };
  });
  const [minGpSetting, setMinGpSetting] = useState<number>(() => (
    Math.max(1, parseInt(String(state.competitionsMinGp || 1), 10) || 1)
  ));

  const loadData = useCallback(async () => {
    try {
      const [competitions, matches, allPlayers, allRosters, allPms, teamName] = await Promise.all([
        getSetting('gs_competitions'),
        txGetAll('matches') as Promise<Match[]>,
        txGetAll('players') as Promise<Player[]>,
        txGetAll('match_rosters'),
        txGetAll('player_match_stats') as Promise<PlayerMatchStat[]>,
        getSetting('team_name'),
      ]);
      const matchArr = Array.isArray(matches) ? matches : [];
      const metaResult = await loadMatchMetaMap(matchArr, getSetting);
      setComps(Array.isArray(competitions) ? (competitions as CompetitionItem[]) : []);
      setAllMatches(matchArr);
      setPlayers(Array.isArray(allPlayers) ? allPlayers : []);
      setRosters(Array.isArray(allRosters) ? allRosters : []);
      setPmsList(Array.isArray(allPms) ? allPms : []);
      setDefaultTeamName(String(teamName || 'My Team'));
      setGsMap((metaResult.gsMap || {}) as Record<string, unknown>);
      setMetaByMatch((metaResult.metaByMatch || {}) as Record<string, Record<string, string | undefined>>);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const derived = useMemo(() => {
    const facetRows = [
      ...allMatches.map(m => {
        const meta = metaByMatch[m.id] || {};
        return {
          year: meta.year || '',
          competition: meta.competition || m.competition || '',
          level: meta.level || '',
          ageGroup: meta.ageGroup || '',
          gender: meta.gender || '',
        };
      }),
      ...comps.map(c => ({
        year: competitionYear(c) || '',
        competition: c.name || '',
        level: c.level || '',
        ageGroup: c.age_group || c.ageGroup || '',
        gender: c.gender || '',
      })),
    ];

    const facets = getFacetedFilterOptions(
      facetRows,
      {
        year: filters.year,
        competition: filters.competition,
        level: filters.level,
        ageGroup: filters.level === 'Club' ? filters.ageGroup : '',
        gender: filters.gender,
      },
      ['year', 'competition', 'level', 'ageGroup', 'gender'],
    ) as FacetMap;

    const years = [...facets.year].sort((a, b) => b.localeCompare(a));
    const compNames = [...facets.competition].sort((a, b) => a.localeCompare(b));
    const levels = facets.level.length ? facets.level : BSM_LEVELS;
    const ageGroups = sortAgeGroups(facets.ageGroup).length ? (sortAgeGroups(facets.ageGroup) as string[]) : BSM_CLUB_AGES;

    const effective: CompFilters = {
      year: filters.year && years.includes(filters.year) ? filters.year : '',
      competition: filters.competition && compNames.includes(filters.competition) ? filters.competition : '',
      level: filters.level && BSM_LEVELS.includes(filters.level) ? filters.level : '',
      ageGroup: filters.level === 'Club' && filters.ageGroup && ageGroups.includes(filters.ageGroup) ? filters.ageGroup : '',
      gender: getCompetitionFilterOptions(filters.level).genders.includes(filters.gender) ? filters.gender : '',
    };

    const ongoing = filterCompetitions(comps, { ...effective, status: 'ongoing' }) as CompetitionItem[];
    const scoped = filterMatchesByScope(allMatches, metaByMatch, effective) as Match[];
    const hasFilter = Boolean(effective.year || effective.competition || effective.level || effective.ageGroup || effective.gender);
    const completed = hasFilter ? scoped.filter(m => m.status === 'completed' || m.status === 'archived') : [];

    const pmsMap = hasFilter
      ? Object.fromEntries(pmsList.map(s => [`${s.match_id}_${s.player_id}`, s]))
      : {};
    const playersAgg = hasFilter
      ? (aggregatePlayerStats(completed, {
          gsMap,
          players: players as never[],
          rosters: rosters as never[],
          pmsMap,
          defaultTeamName,
        }) as Array<{ gp: number }>)
      : [];

    const upcoming: CompScheduleMatch[] = [];
    const recent: CompScheduleMatch[] = [];
    for (const comp of ongoing) {
      for (const m of comp.matches || []) {
        const row = { ...m, compName: comp.name || comp.compId };
        if (m.status === 'scheduled' || m.status === 'live') upcoming.push(row);
        else if (m.status === 'completed') recent.push(row);
      }
    }
    upcoming.sort((a, b) => {
      if ((a.status === 'live') !== (b.status === 'live')) return a.status === 'live' ? -1 : 1;
      return (dateValue(a.dateIso) ?? Infinity) - (dateValue(b.dateIso) ?? Infinity);
    });
    recent.sort((a, b) => (dateValue(b.dateIso) ?? 0) - (dateValue(a.dateIso) ?? 0));

    const standingsGroups = hasFilter
      ? (groupMatchesByCompetition(completed, metaByMatch) as Array<{
          year?: string;
          matches: Match[];
        }>)
          .map(group => ({
            ...group,
            label: competitionGroupLabel(group),
            standings: computeCompetitionStandings(group.matches) as Array<{
              rank: number;
              team: string;
              gp: number;
              w: number;
              l: number;
              pts: number;
              pf: number;
              pa: number;
              diff: number;
            }>,
          }))
          .filter(group => group.standings.length > 0)
      : [];

    const maxGp = playersAgg.reduce((max, p) => Math.max(max, p.gp || 0), 0);
    const effectiveMinGp = Math.min(minGpSetting, Math.max(1, maxGp));
    const leaderGroups = hasFilter
      ? (buildCompetitionLeaders(playersAgg, { minGp: effectiveMinGp }) as Array<{
          label: string;
          title: string;
          rows: Array<{ name: string; team?: string; gp: number; valueText: string }>;
        }>)
      : [];

    const gpOptions = [...new Set([1, 2, 3, 5, 10].filter(n => n <= Math.max(1, maxGp)))];
    if (!gpOptions.includes(effectiveMinGp)) gpOptions.push(effectiveMinGp);
    gpOptions.sort((a, b) => a - b);

    return {
      years,
      compNames,
      levels,
      ageGroups,
      effective,
      ongoing,
      scopedCount: scoped.length,
      hasFilter,
      upcoming,
      recent,
      standingsGroups,
      showYearInStandings: new Set(standingsGroups.map(g => g.year).filter(Boolean)).size > 1,
      leaderGroups,
      effectiveMinGp,
      gpOptions,
      hasLeaderRows: leaderGroups.some(g => g.rows.length > 0),
    };
  }, [comps, allMatches, players, rosters, pmsList, defaultTeamName, gsMap, metaByMatch, filters, minGpSetting]);

  useEffect(() => {
    const e = derived.effective;
    state.competitionsYear = e.year;
    state.competitionsCompetition = e.competition;
    state.competitionsLevel = e.level;
    state.competitionsAgeGroup = e.ageGroup;
    state.competitionsGender = e.gender;
    state.competitionsMinGp = minGpSetting;
  }, [derived.effective, minGpSetting]);

  const handleFilterChange = (field: keyof CompFilters, value: string) => {
    setFilters(prev => {
      const next = applyCompetitionFilterChange(prev, field, value) as CompFilters;
      updateGlobalFilterScope(next);
      return next;
    });
  };

  const handleResetFilters = () => {
    const empty: CompFilters = { year: '', competition: '', level: '', ageGroup: '', gender: '' };
    setFilters(empty);
    updateGlobalFilterScope(empty);
  };

  const handleSyncAll = async () => {
    if (syncingAll || syncingCompId != null) return;
    setSyncingAll(true);
    try {
      const mod = await import('@/features/sync-export/sync/index.js');
      await mod.syncOngoingCompetitions();
      await loadData();
    } catch (err) {
      pushToast(`Failed to sync all competitions: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setSyncingAll(false);
    }
  };

  const handleSyncOne = async (compId: string) => {
    if (syncingCompId != null || syncingAll) return;
    setSyncingCompId(compId);
    try {
      const mod = await import('@/features/sync-export/sync/index.js');
      const res = await mod.syncCompetitionNow(compId);
      if (res?.skipped === 'offline') pushToast('Device is offline', 'error');
      else if (res?.skipped === 'busy') pushToast('Another sync is already running', 'info');
      else if (res?.skipped === 'not_found') pushToast('Competition not found', 'error');
      else if (res?.synced > 0) pushToast(`${res.comp?.name || 'Competition'}: ${res.synced} match(es) synced`, 'success');
      else if (res?.autoCompleted) pushToast(`${res.comp?.name || 'Competition'} auto-completed`, 'success');
      else if ((res?.newScheduleMatches || 0) + (res?.updatedScheduleMatches || 0) > 0) {
        pushToast(`${res.comp?.name || 'Competition'} schedule updated`, 'success');
      } else pushToast('Competition is already up to date', 'info');
      await loadData();
    } catch (err) {
      pushToast(`Competition sync failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setSyncingCompId(null);
    }
  };

  const handleDeleteComp = async (compId: string) => {
    if (syncingCompId != null || syncingAll) return;
    const { comp, matchCount } = await countCompetitionMatches(compId);
    if (!comp) {
      pushToast('Competition not found', 'error');
      return;
    }
    const label = comp.name || comp.compId || compId;
    openModal({
      title: 'Delete Competition',
      confirmLabel: 'Delete',
      content: (
        <div className="space-y-2 text-[13px] leading-relaxed text-slate-200">
          <p>Delete competition <strong>{label}</strong> permanently?</p>
          <p className="text-xs text-slate-400">
            This will remove {matchCount} match(es) and all related rosters, player stats, team stats, period scores, events, and shot charts. Player profiles remain intact.
          </p>
        </div>
      ),
      onConfirm: async () => {
        closeModal();
        try {
          const res = await deleteCompetitionCascade(compId);
          if (!res?.deleted) {
            pushToast('Competition not found', 'error');
            return;
          }
          setFilters(prev => (prev.competition === comp.name ? { ...prev, competition: '' } : prev));
          pushToast(`Deleted "${label}" and ${res.deletedMatches} match(es).`, 'success');
          await loadData();
        } catch (err) {
          pushToast(`Failed to delete competition: ${err instanceof Error ? err.message : String(err)}`, 'error');
        }
      },
    });
  };

  const handleOpenPlayerReport = (name: string, team?: string) => {
    const e = derived.effective;
    void openPlayerReport({
      year: e.year,
      competition: e.competition,
      level: e.level,
      ageGroup: e.ageGroup,
      gender: e.gender,
      team: team || '',
      playerName: name,
      tab: 'detail',
    });
  };

  if (loading) {
    return (
      <div className="loading">
        <div className="spinner" />
        <span>Loading competitions…</span>
      </div>
    );
  }

  const filterOpts = getCompetitionFilterOptions(derived.effective.level);

  const renderScheduleTable = (rows: CompScheduleMatch[], emptyText: string) => {
    if (!rows.length) return <div className="py-2.5 text-[13px] text-slate-400">{emptyText}</div>;
    return (
      <div className="overflow-x-auto border-t border-border-subtle">
        <table className="w-full border-collapse text-xs tabular-nums">
          <thead>
            <tr className="border-b border-border-subtle text-left text-[10.5px] tracking-wider text-slate-400 uppercase">
              <th className="py-2 pr-3">Date</th>
              <th className="px-3 py-2">Competition</th>
              <th className="px-3 py-2">Home</th>
              <th className="px-3 py-2 text-right">Score</th>
              <th className="px-3 py-2">Away</th>
              <th className="py-2 pl-3">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 8).map((m, idx) => (
              <tr key={`${m.compName}-${m.dateIso}-${idx}`} className="border-b border-border-subtle/60 hover:bg-elevated/40">
                <td className="py-2 pr-3 whitespace-nowrap text-slate-400">{formatMatchDate(m.dateIso)}</td>
                <td className="px-3 py-2 text-slate-400">{m.compName}</td>
                <td className="px-3 py-2 font-semibold text-slate-100">{m.homeName || 'Home'}</td>
                <td className="px-3 py-2 text-right font-mono font-bold whitespace-nowrap text-white">
                  {m.homeScore ?? '—'} – {m.awayScore ?? '—'}
                </td>
                <td className="px-3 py-2 font-semibold text-slate-100">{m.awayName || 'Away'}</td>
                <td className="py-2 pl-3">
                  <StatusPill
                    label={m.status}
                    tone={m.status === 'completed' ? 'success' : m.status === 'live' ? 'danger' : 'brand'}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div className="mx-auto flex max-w-[1320px] flex-col gap-5">
      <section className="rounded-xl border border-border-subtle bg-surface p-4 sm:px-5 sm:py-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">LIVE COMPETITIONS</div>
            <h1 className="mt-0.5 text-lg font-extrabold tracking-tight text-white sm:text-xl">Competition Center</h1>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs text-slate-400 tabular-nums">
              {derived.ongoing.length} ongoing · {derived.scopedCount} matches in scope
            </span>
            {derived.hasFilter && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-elevated px-2.5 py-1.5 text-xs font-medium text-zinc-100 transition-colors hover:bg-zinc-800"
              >
                <ResetIcon size={13} />
                <span>Reset</span>
              </button>
            )}
            <button
              type="button"
              disabled={syncingAll}
              onClick={() => { void handleSyncAll(); }}
              className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-transparent bg-brand px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {syncingAll ? <ClockIcon size={14} /> : <SyncIcon size={14} />}
              <span>{syncingAll ? 'Syncing All…' : 'Sync All Ongoing'}</span>
            </button>
          </div>
        </div>

        <div className={`mt-3 grid gap-2.5 border-t border-border-subtle/80 pt-3 sm:gap-3 ${filterOpts.showAgeGroup ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4'}`}>
          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Year</span>
            <select className={FIELD_CLS} value={derived.effective.year} onChange={e => handleFilterChange('year', e.target.value)}>
              <option value="">All Years</option>
              {derived.years.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Competition</span>
            <select className={FIELD_CLS} value={derived.effective.competition} onChange={e => handleFilterChange('competition', e.target.value)}>
              <option value="">All Competitions</option>
              {derived.compNames.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Level</span>
            <select className={FIELD_CLS} value={derived.effective.level} onChange={e => handleFilterChange('level', e.target.value)}>
              <option value="">All Levels</option>
              {derived.levels.map(lv => <option key={lv} value={lv}>{lv}</option>)}
            </select>
          </label>
          {filterOpts.showAgeGroup && (
            <label className="flex flex-col gap-1.5">
              <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Age Group</span>
              <select className={FIELD_CLS} value={derived.effective.ageGroup} onChange={e => handleFilterChange('ageGroup', e.target.value)}>
                <option value="">All U8–U18</option>
                {derived.ageGroups.map(age => <option key={age} value={age}>{age}</option>)}
              </select>
            </label>
          )}
          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Gender</span>
            <select className={FIELD_CLS} value={derived.effective.gender} onChange={e => handleFilterChange('gender', e.target.value)}>
              <option value="">All Genders</option>
              <option value="Putra">Men</option>
              <option value="Putri">Women</option>
              {filterOpts.genders.includes('MIX') && <option value="MIX">MIX</option>}
            </select>
          </label>
        </div>
      </section>

      <h2 className="m-0 text-base font-extrabold text-white">Ongoing Competitions</h2>
      {derived.ongoing.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-border-subtle bg-surface px-6 py-11 text-center">
          <div className="mb-2 text-brand-light"><TrophyIcon size={28} /></div>
          <div className="text-base font-bold text-slate-100">No ongoing competitions</div>
          <div className="mt-1 text-[13px] text-slate-400">
            Add a competition from the Sync Competitions page to start tracking its schedule.
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {derived.ongoing.map(comp => {
            const counts = computeScheduleCounts(comp.matches || []);
            const total = counts.total || comp.totalMatches || 0;
            const completed = counts.total ? counts.completed : (comp.completedMatches || 0);
            const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
            const isSyncing = syncingCompId === comp.id;
            const disabled = isSyncing || syncingAll || syncingCompId != null;
            return (
              <div key={comp.id} className="rounded-2xl border border-border-subtle bg-surface px-4 py-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-bold text-slate-100">{comp.name || comp.compId}</div>
                    <div className="mt-0.5 text-[11px] text-slate-400">
                      {[comp.level, comp.ageGroup, formatGenderLabel(comp.gender), comp.year].filter(Boolean).join(' · ') || 'No metadata'}
                    </div>
                  </div>
                  <StatusPill label="Ongoing" tone="brand" />
                </div>
                <div className="mt-3 flex items-baseline justify-between">
                  <span className="text-xs text-slate-400">Match progress</span>
                  <span className="text-[13px] font-bold text-slate-100 tabular-nums">{completed}/{total} completed</span>
                </div>
                <div className="my-2 h-1.5 w-full overflow-hidden rounded-full bg-elevated">
                  <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${pct}%` }} />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                    <ClockIcon size={12} /> {formatSynced(comp.lastSyncedAt || comp.lastCheckedAt)}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => { void handleDeleteComp(comp.id); }}
                      title="Delete competition and all matches"
                      aria-label="Delete competition"
                      className="inline-flex cursor-pointer items-center justify-center rounded-md border border-border-subtle bg-card px-2 py-1 text-xs font-medium text-slate-300 transition-colors hover:border-red-500/60 hover:bg-red-500/15 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <TrashIcon size={13} />
                    </button>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => { void handleSyncOne(comp.id); }}
                      className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                        isSyncing
                          ? 'border border-border-subtle bg-elevated text-slate-100 hover:bg-slate-800'
                          : 'border border-transparent bg-brand text-white hover:bg-blue-500'
                      }`}
                    >
                      {isSyncing ? <ClockIcon size={13} /> : <SyncIcon size={13} />}
                      <span>{isSyncing ? 'Syncing…' : 'Sync Now'}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 text-sm font-extrabold text-white">
            <CalendarIcon size={16} /> Upcoming &amp; Live Matches
          </span>
          <StatusPill label={String(derived.upcoming.length)} tone="brand" />
        </div>
        {renderScheduleTable(derived.upcoming, 'No scheduled matches for this filter.')}
      </div>

      <div className="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 text-sm font-extrabold text-white">
            <CheckIcon size={16} /> Recent Results
          </span>
          <StatusPill label={String(derived.recent.length)} tone="success" />
        </div>
        {renderScheduleTable(derived.recent, 'No completed matches for this filter.')}
      </div>

      {!derived.hasFilter ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-border-subtle bg-surface px-6 py-10 text-center">
          <div className="mb-2 text-brand-light"><TrophyIcon size={26} /></div>
          <div className="text-sm font-bold text-slate-100">Select a filter to view standings &amp; leaders</div>
          <div className="mt-1 text-xs text-slate-400">
            Choose a Year, Competition, Level, or Gender above to load standings tables and player leaders.
          </div>
        </div>
      ) : (
        <>
          {derived.standingsGroups.length === 0 ? (
            <div className="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
              <div className="mb-3 flex items-center gap-2 text-sm font-extrabold text-white">
                <TrophyIcon size={16} /> Team Standings
              </div>
              <div className="px-5 py-7 text-center">
                <div className="text-sm font-bold text-slate-200">No game results yet</div>
                <div className="mt-1 text-[13px] text-slate-400">Standings appear once a completed match has a score.</div>
              </div>
            </div>
          ) : (
            derived.standingsGroups.map((group, gIdx) => (
              <div key={`${group.label}-${group.year || gIdx}`} className="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
                <div className="mb-3 flex items-center gap-2 text-sm font-extrabold text-white">
                  <TrophyIcon size={16} /> {group.label}{derived.showYearInStandings && group.year ? ` · ${group.year}` : ''}
                </div>
                <div className="overflow-x-auto border-t border-border-subtle">
                  <table className="w-full border-collapse text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-border-subtle text-left text-[10.5px] tracking-wider text-slate-400 uppercase">
                        <th className="py-2 pr-2">Rank</th>
                        <th className="px-3 py-2">Team</th>
                        <th className="px-2 py-2 text-right">GP</th>
                        <th className="px-2 py-2 text-right">W</th>
                        <th className="px-2 py-2 text-right">L</th>
                        <th className="px-2 py-2 text-right">PTS</th>
                        <th className="px-2 py-2 text-right">PF</th>
                        <th className="px-2 py-2 text-right">PA</th>
                        <th className="py-2 pl-2 text-right">+/-</th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.standings.map(row => (
                        <tr key={row.team} className="border-b border-border-subtle/60 hover:bg-elevated/40">
                          <td className={`py-2 pr-2 font-bold ${row.rank <= 3 ? 'text-brand-light' : 'text-slate-400'}`}>{row.rank}</td>
                          <td className="px-3 py-2 font-semibold text-slate-100">{row.team}</td>
                          <td className="px-2 py-2 text-right font-mono">{row.gp}</td>
                          <td className="px-2 py-2 text-right font-mono">{row.w}</td>
                          <td className="px-2 py-2 text-right font-mono">{row.l}</td>
                          <td className="px-2 py-2 text-right font-mono font-bold text-white">{row.pts}</td>
                          <td className="px-2 py-2 text-right font-mono">{row.pf}</td>
                          <td className="px-2 py-2 text-right font-mono">{row.pa}</td>
                          <td className={`py-2 pl-2 text-right font-mono font-bold ${row.diff > 0 ? 'text-emerald-400' : row.diff < 0 ? 'text-rose-400' : 'text-slate-400'}`}>
                            {row.diff > 0 ? '+' : ''}{row.diff}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))
          )}

          <div className="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
              <span className="inline-flex items-center gap-2 text-sm font-extrabold text-white">
                <FlameIcon size={16} /> Top Performances
              </span>
              <div className="flex items-center gap-2">
                <label className="text-xs text-slate-400">Min. games</label>
                <select
                  className={`${FIELD_CLS} h-8 !min-h-0 !w-auto min-w-[90px] rounded-lg !px-2.5 text-xs`}
                  value={derived.effectiveMinGp}
                  onChange={e => setMinGpSetting(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  aria-label="Minimum games played"
                >
                  {derived.gpOptions.map(n => <option key={n} value={n}>{n} GP</option>)}
                </select>
              </div>
            </div>

            {derived.hasLeaderRows ? (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                {derived.leaderGroups.map(group => (
                  <div key={group.label} className="min-w-0 overflow-hidden rounded-xl border border-border-subtle bg-elevated px-3.5 py-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <StatusPill label={group.label} tone="brand" />
                      <span className="text-[11px] whitespace-nowrap text-slate-400">{group.title} / game</span>
                    </div>
                    {group.rows.length > 0 ? group.rows.map((p, idx) => (
                      <div key={`${group.label}-${p.name}-${idx}`} className={`flex items-baseline gap-2 py-1 ${idx === 0 ? '' : 'border-t border-border-subtle/70'}`}>
                        <span className="w-4 shrink-0 text-[11px] text-slate-400 tabular-nums">{idx + 1}</span>
                        <span className="min-w-0 flex-1 overflow-hidden">
                          <button
                            type="button"
                            onClick={() => handleOpenPlayerReport(p.name, p.team)}
                            className="block max-w-full cursor-pointer truncate border-0 bg-transparent p-0 text-left text-[13px] font-semibold text-brand-light underline decoration-brand-light/35 underline-offset-[3px] hover:text-white"
                          >
                            {p.name}
                          </button>
                          <span className="block truncate text-[10px] text-slate-400">{p.team || '—'} · {p.gp} GP</span>
                        </span>
                        <span className="shrink-0 font-mono text-sm font-bold text-white tabular-nums">{p.valueText}</span>
                      </div>
                    )) : <div className="py-1.5 text-xs text-slate-400">No qualified players.</div>}
                  </div>
                ))}
              </div>
            ) : (
              <div className="px-5 py-7 text-center">
                <div className="text-sm font-bold text-slate-200">No Top Performer data yet</div>
                <div className="mt-1 text-[13px] text-slate-400">
                  Sync competition box scores or lower the minimum games to see leaders.
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
