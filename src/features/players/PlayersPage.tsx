import { useCallback, useEffect, useMemo, useState } from 'react';
import { canWriteData } from '@/app/auth.js';
import { formatGenderLabel, isMixGenderAllowed } from '@/shared/config/constants.js';
import { state } from '@/shared/config/state.js';
import { audit, now, txGet, txPut } from '@/shared/db/index.js';
import { setActiveTeam, syncActiveTeam } from '@/shared/ui/active-team.js';
import { getFacetedFilterOptions, pruneScopeForTeam, resolveAutoLevel, sortAgeGroups } from '@/shared/ui/filter-options.js';
import {
  _aggregateScopedEntries,
  _buildPlayerDirectoryData,
  _isLegacyOpponentOrphan,
  PLAYERS_FILTER_STORAGE_KEY,
} from '@/features/players/directory/data.js';
import { useFilterScope, writeStoredScope } from '@/shared/hooks/useFilterScope';
import { useModal, useToast } from '@/components/shell';
import { BasketballIcon, CardIcon, LinkIcon, PlusIcon, XIcon } from '@/components/ui';
import type { ClubAgeGroup, FilterScope, Gender, Level, Player } from '@/types';
import { PlayerFormModal } from './PlayerFormModal';
import { PlayersTable, type PlayerAggStats, type PlayerSortKey } from './PlayersTable';

interface CareerEntry {
  year: string;
  competition: string;
  level: string;
  ageGroup: string;
  gender: string;
  team: string;
}

interface PlayerDirCache {
  players: Player[];
  careerByPid: Record<string, { entries?: CareerEntry[] } | undefined>;
}

type FacetedOptions = Record<'year' | 'competition' | 'level' | 'ageGroup' | 'gender' | 'team', string[]>;

const SEARCH_FIELD_CLS =
  'w-full min-h-[44px] sm:min-h-[36px] h-9 rounded-[10px] border border-border-subtle bg-elevated px-3 py-1.5 text-base sm:text-[13px] text-slate-100 outline-none transition-[border-color,box-shadow] focus:border-brand focus:ring-2 focus:ring-brand/25';

export function PlayersPage() {
  const { openModal, closeModal } = useModal();
  const { pushToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [dirData, setDirData] = useState<PlayerDirCache | null>(null);
  const [search, setSearch] = useState(() => state.playersSearch || '');
  const [statMode, setStatMode] = useState<'average' | 'total'>('average');
  const [sortKey, setSortKey] = useState<PlayerSortKey>('number');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [statusMenuPid, setStatusMenuPid] = useState<string | null>(null);

  const { scope, setScope, updateField, reset } = useFilterScope({
    storageKey: PLAYERS_FILTER_STORAGE_KEY,
    initialScope: {
      year: state.playersYear || '',
      competition: state.playersComp || '',
      level: (state.playersLevel || '') as Level | '',
      ageGroup: (state.playersAgeGroup || '') as ClubAgeGroup | '',
      gender: (state.playersGender || '') as Gender | '',
      team: syncActiveTeam('playersTeam') || state.playersTeam || '',
    },
  });

  const loadDirectory = useCallback(async () => {
    try {
      const next = (await _buildPlayerDirectoryData()) as PlayerDirCache;
      setDirData(next);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  useEffect(() => {
    if (!statusMenuPid) return;
    const onDocClick = () => setStatusMenuPid(null);
    const id = window.setTimeout(() => document.addEventListener('click', onDocClick), 10);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener('click', onDocClick);
    };
  }, [statusMenuPid]);

  const derived = useMemo(() => {
    if (!dirData) return null;
    const { players, careerByPid } = dirData;
    const rawTeam = scope.team || '';
    const isUnplayedSelected = rawTeam === '__no_match__';
    const facetTeam = isUnplayedSelected ? '' : rawTeam;

    const facetRows = players.flatMap(p => (careerByPid[p.id]?.entries || []).map(e => ({
      year: e.year || '',
      competition: e.competition || '',
      level: e.level || '',
      ageGroup: e.ageGroup || '',
      gender: e.gender || '',
      team: e.team || '',
    })));

    const facetOptions = getFacetedFilterOptions(facetRows, {
      year: scope.year,
      competition: scope.competition,
      level: scope.level,
      ageGroup: scope.level === 'Club' ? scope.ageGroup : '',
      gender: scope.gender,
      team: facetTeam,
    }) as FacetedOptions;

    const effectiveLevel = resolveAutoLevel(facetTeam, scope.level, facetOptions.level) as Level | '';
    const availableAges = sortAgeGroups(facetOptions.ageGroup) as string[];
    const effectiveAge = effectiveLevel === 'Club' && scope.ageGroup && availableAges.includes(scope.ageGroup)
      ? scope.ageGroup
      : '';
    const effectiveYear = scope.year && facetOptions.year.includes(scope.year) ? scope.year : '';
    const effectiveComp = scope.competition && facetOptions.competition.includes(scope.competition) ? scope.competition : '';
    const effectiveGender = scope.gender && facetOptions.gender.includes(scope.gender) ? scope.gender : '';

    const teamCounts = new Map<string, number>();
    const scopedTeamsSet = new Set<string>();
    for (const p of players) {
      const entries = careerByPid[p.id]?.entries;
      if (!entries) continue;
      const seen = new Set<string>();
      for (const e of entries) {
        if (effectiveYear && e.year !== effectiveYear) continue;
        if (effectiveComp && e.competition !== effectiveComp) continue;
        if (effectiveLevel && e.level !== effectiveLevel) continue;
        if (effectiveLevel === 'Club' && effectiveAge && e.ageGroup !== effectiveAge) continue;
        if (effectiveGender && e.gender !== effectiveGender) continue;
        if (e.team) {
          scopedTeamsSet.add(e.team);
          seen.add(e.team);
        }
      }
      for (const t of seen) teamCounts.set(t, (teamCounts.get(t) || 0) + 1);
    }

    const effectiveTeam = isUnplayedSelected
      ? '__no_match__'
      : (rawTeam && scopedTeamsSet.has(rawTeam) ? rawTeam : '');

    const q = search.trim().toLowerCase();
    const matchesSearch = (p: Player) => (
      !q || (p.name || '').toLowerCase().includes(q) || String(p.number ?? '').includes(q)
    );
    const matchesUnplayedMeta = (p: Player) => (
      (!effectiveLevel || !p.level || p.level === effectiveLevel)
      && (!effectiveGender || !p.gender || p.gender === effectiveGender)
    );

    const statsByPid: Record<string, PlayerAggStats | undefined> = {};
    let visiblePlayers: Player[] = [];
    let unplayedPlayers: Player[] = [];

    if (effectiveTeam === '__no_match__') {
      visiblePlayers = players.filter(p => (
        !_isLegacyOpponentOrphan(p, careerByPid)
        && !(careerByPid[p.id]?.entries?.length)
        && matchesSearch(p)
        && matchesUnplayedMeta(p)
      ));
    } else if (effectiveTeam) {
      for (const p of players) {
        if (!matchesSearch(p)) continue;
        const scoped = _aggregateScopedEntries(careerByPid[p.id]?.entries, {
          year: effectiveYear,
          comp: effectiveComp,
          level: effectiveLevel,
          ageGroup: effectiveAge,
          gender: effectiveGender,
          team: effectiveTeam,
        }) as PlayerAggStats | null;
        if (!scoped) continue;
        statsByPid[p.id] = scoped;
        visiblePlayers.push(p);
      }
    } else if (q) {
      for (const p of players) {
        if (!matchesSearch(p)) continue;
        const entries = careerByPid[p.id]?.entries;
        if (entries?.length) {
          const scoped = _aggregateScopedEntries(entries, {
            year: effectiveYear,
            comp: effectiveComp,
            level: effectiveLevel,
            ageGroup: effectiveAge,
            gender: effectiveGender,
            team: '',
          }) as PlayerAggStats | null;
          if (!scoped) continue;
          statsByPid[p.id] = scoped;
          visiblePlayers.push(p);
        } else if (!effectiveYear && !effectiveComp && !effectiveAge && !_isLegacyOpponentOrphan(p, careerByPid) && matchesUnplayedMeta(p)) {
          visiblePlayers.push(p);
        }
      }
    } else if (!effectiveYear && !effectiveComp && !effectiveAge) {
      unplayedPlayers = players
        .filter(p => !_isLegacyOpponentOrphan(p, careerByPid) && !(careerByPid[p.id]?.entries?.length) && matchesUnplayedMeta(p))
        .sort((a, b) => String(a.name).localeCompare(String(b.name)));
    }

    const subtitleParts: string[] = [];
    if (effectiveComp) subtitleParts.push(effectiveComp);
    if (effectiveLevel) subtitleParts.push(effectiveLevel === 'Club' && effectiveAge ? `Club (${effectiveAge})` : effectiveLevel);
    if (effectiveGender) subtitleParts.push(formatGenderLabel(effectiveGender));
    if (effectiveYear) subtitleParts.push(effectiveYear);

    const effectiveScope: FilterScope = {
      year: effectiveYear,
      competition: effectiveComp,
      level: effectiveLevel,
      ageGroup: effectiveAge as ClubAgeGroup | '',
      gender: effectiveGender as Gender | '',
      team: effectiveTeam,
    };

    const quickPickTeams = [...teamCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 6);

    return {
      effectiveScope,
      subtitle: subtitleParts.join(' • '),
      hasTableMode: Boolean(effectiveTeam || q),
      visiblePlayers,
      unplayedPlayers,
      statsByPid,
      quickPickTeams,
      totalCount: players.length,
      filterOptions: {
        years: [...facetOptions.year].sort((a, b) => b.localeCompare(a)),
        competitions: [...facetOptions.competition].sort((a, b) => a.localeCompare(b)),
        levels: facetOptions.level,
        ageGroups: availableAges,
        genders: facetOptions.gender,
        teams: [...scopedTeamsSet].sort((a, b) => a.localeCompare(b)),
      },
    };
  }, [dirData, scope, search]);

  useEffect(() => {
    if (!derived) return;
    const s = derived.effectiveScope;
    state.playersSearch = search;
    state.playersYear = s.year;
    state.playersComp = s.competition;
    state.playersLevel = s.level;
    state.playersAgeGroup = s.ageGroup;
    state.playersGender = s.gender;
    state.playersTeam = s.team === '__no_match__' ? '' : (s.team || '');
    writeStoredScope(PLAYERS_FILTER_STORAGE_KEY, { ...s, team: s.team === '__no_match__' ? '' : s.team });
  }, [derived, search]);

  const handleFilterChange = <K extends keyof FilterScope>(field: K, value: FilterScope[K]) => {
    if (field === 'team') {
      const raw = String(value || '');
      if (raw === '__no_match__') {
        setScope(prev => ({ ...prev, team: '__no_match__' }));
        return;
      }
      const nextTeam = setActiveTeam(raw);
      const facetRows = dirData
        ? dirData.players.flatMap(p => (dirData.careerByPid[p.id]?.entries || []).map(e => ({
            year: e.year || '',
            competition: e.competition || '',
            level: e.level || '',
            ageGroup: e.ageGroup || '',
            gender: e.gender || '',
            team: e.team || '',
          })))
        : [];
      setScope(prev => pruneScopeForTeam(facetRows, prev, nextTeam) as FilterScope);
      return;
    }
    updateField(field, value);
  };

  const handleReset = () => {
    setSearch('');
    setActiveTeam('');
    reset();
  };

  const handleSort = (key: PlayerSortKey) => {
    if (sortKey === key) {
      setSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'number' || key === 'name' ? 'asc' : 'desc');
    }
  };

  const handleOpenAddPlayer = () => {
    openModal({
      title: 'Add Player',
      hideFooter: true,
      content: (
        <PlayerFormModal
          onCancel={closeModal}
          onError={msg => pushToast(msg, 'error')}
          onSaved={async (name, isEdit) => {
            closeModal();
            pushToast(`Player ${isEdit ? 'updated' : 'added'}: ${name}`, 'success');
            await loadDirectory();
          }}
        />
      ),
    });
  };

  const handleSetStatus = async (playerId: string, nextStatus: 'active' | 'inactive') => {
    setStatusMenuPid(null);
    const player = await txGet('players', playerId);
    if (!player || player.status === nextStatus) return;
    await txPut('players', { ...player, status: nextStatus, updated_at: now() });
    await audit('player', playerId, nextStatus, {});
    pushToast(`${player.name} → ${nextStatus}`, 'success');
    await loadDirectory();
  };

  const handleOpenPlayerStats = (playerId: string) => {
    void import('@/features/players/directory/stats-modal.js').then(m => m.showPlayerStats(playerId));
  };

  const handleExportRoster = () => {
    const s = derived?.effectiveScope || scope;
    try {
      sessionStorage.setItem('ys_vrc_prefill_v1', JSON.stringify({
        year: s.year,
        competition: s.competition,
        level: s.level,
        ageGroup: s.ageGroup,
        gender: s.gender,
        team: s.team && s.team !== '__no_match__' ? s.team : '',
        section: 'Box Score',
      }));
    } catch {
      // Ignore storage errors
    }
    void window.navigate?.('export');
  };

  if (loading || !derived) {
    return (
      <div className="loading">
        <div className="spinner" />
        <span>Loading players…</span>
      </div>
    );
  }

  const { effectiveScope, subtitle, hasTableMode, visiblePlayers, unplayedPlayers, statsByPid, quickPickTeams, totalCount, filterOptions } = derived;
  const isClub = effectiveScope.level === 'Club';
  const isUnplayedMode = effectiveScope.team === '__no_match__';
  const isLevelLocked = Boolean(effectiveScope.team) && !isUnplayedMode && filterOptions.levels.length === 1;
  const genderOptions = isMixGenderAllowed(effectiveScope.level) && !filterOptions.genders.includes('MIX')
    ? [...filterOptions.genders, 'MIX']
    : filterOptions.genders;
  const hasFilters = Boolean(search || effectiveScope.year || effectiveScope.competition || effectiveScope.level || effectiveScope.ageGroup || effectiveScope.gender || effectiveScope.team);
  const heroTitle = effectiveScope.team === '__no_match__'
    ? 'New Roster (Not Yet Playing)'
    : (effectiveScope.team || 'Player Directory');

  return (
    <div className="mx-auto flex max-w-[1320px] flex-col gap-5">
      <section className="rounded-xl border border-border-subtle bg-surface p-4 sm:px-5 sm:py-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">PLAYERS</span>
              <span className="rounded-full border border-border-subtle bg-elevated px-2 py-0.5 font-mono text-[11px] font-semibold text-zinc-300 tabular-nums">
                {totalCount} Total
              </span>
            </div>
            <h1 className="mt-0.5 mb-0 text-lg font-extrabold tracking-tight text-white sm:text-xl">{heroTitle}</h1>
            {subtitle && <div className="mt-0.5 text-xs text-zinc-400">{subtitle}</div>}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {effectiveScope.team && effectiveScope.team !== '__no_match__' && (
              <button
                type="button"
                onClick={handleExportRoster}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border-subtle bg-elevated px-2.5 py-1.5 text-xs font-medium text-zinc-100 transition-colors hover:bg-zinc-800"
              >
                <CardIcon size={14} />
                <span>Export Roster</span>
              </button>
            )}
            {canWriteData() && (
              <>
                <button
                  type="button"
                  onClick={() => { void import('@/features/sync-export/merge.js').then(m => m.showMergeTeamsModal()); }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border-subtle bg-elevated px-2.5 py-1.5 text-xs font-medium text-zinc-100 transition-colors hover:bg-zinc-800"
                >
                  <LinkIcon size={14} />
                  <span>Merge Teams</span>
                </button>
                <button
                  type="button"
                  onClick={() => { void import('@/features/sync-export/merge.js').then(m => m.showMergePlayersModal()); }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border-subtle bg-elevated px-2.5 py-1.5 text-xs font-medium text-zinc-100 transition-colors hover:bg-zinc-800"
                >
                  <LinkIcon size={14} />
                  <span>Merge Players</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenAddPlayer}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-transparent bg-brand px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-500"
                >
                  <PlusIcon size={14} />
                  <span>Add Player</span>
                </button>
              </>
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

        <div className={`mt-4 grid gap-3 border-t border-border-subtle/80 pt-4 ${isClub ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-7' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6'}`}>
          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Search</span>
            <input
              className={SEARCH_FIELD_CLS}
              placeholder="Name or #…"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Year</span>
            <select
              className={`${SEARCH_FIELD_CLS} disabled:cursor-not-allowed disabled:opacity-60`}
              disabled={isUnplayedMode}
              title={isUnplayedMode ? 'Not applicable for players with no matches yet' : undefined}
              value={isUnplayedMode ? '' : effectiveScope.year}
              onChange={e => handleFilterChange('year', e.target.value)}
            >
              <option value="">All Years</option>
              {filterOptions.years.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Competition</span>
            <select
              className={`${SEARCH_FIELD_CLS} disabled:cursor-not-allowed disabled:opacity-60`}
              disabled={isUnplayedMode}
              title={isUnplayedMode ? 'Not applicable for players with no matches yet' : undefined}
              value={isUnplayedMode ? '' : effectiveScope.competition}
              onChange={e => handleFilterChange('competition', e.target.value)}
            >
              <option value="">All Competitions</option>
              {filterOptions.competitions.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Level</span>
            <select
              className={`${SEARCH_FIELD_CLS} disabled:cursor-not-allowed disabled:opacity-75`}
              disabled={isLevelLocked}
              title={isLevelLocked ? 'Fixed level for the selected team' : undefined}
              value={effectiveScope.level}
              onChange={e => handleFilterChange('level', e.target.value as Level | '')}
            >
              {!isLevelLocked && <option value="">All Levels</option>}
              {filterOptions.levels.map(lv => <option key={lv} value={lv}>{lv}</option>)}
            </select>
          </label>

          {isClub && (
            <label className="flex flex-col gap-1.5">
              <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Age Group</span>
              <select
                className={`${SEARCH_FIELD_CLS} disabled:cursor-not-allowed disabled:opacity-60`}
                disabled={isUnplayedMode}
                title={isUnplayedMode ? 'Not applicable for players with no matches yet' : undefined}
                value={isUnplayedMode ? '' : effectiveScope.ageGroup}
                onChange={e => handleFilterChange('ageGroup', e.target.value as ClubAgeGroup | '')}
              >
                <option value="">U8–U18</option>
                {filterOptions.ageGroups.map(a => <option key={a} value={a}>{a}</option>)}
              </select>
            </label>
          )}

          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Gender</span>
            <select className={SEARCH_FIELD_CLS} value={effectiveScope.gender} onChange={e => handleFilterChange('gender', e.target.value as Gender | '')}>
              <option value="">All Genders</option>
              {genderOptions.map(g => (
                <option key={g} value={g}>{formatGenderLabel(g)}</option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] font-bold tracking-wider text-brand-light uppercase">Team</span>
            <select className={SEARCH_FIELD_CLS} value={effectiveScope.team || ''} onChange={e => handleFilterChange('team', e.target.value)}>
              <option value="">— Select Team —</option>
              <option value="__no_match__">Not Yet Playing (New Roster)</option>
              {filterOptions.teams.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
        </div>
      </section>

      {hasTableMode ? (
        <PlayersTable
          active={visiblePlayers.filter(p => p.status === 'active')}
          inactive={visiblePlayers.filter(p => p.status !== 'active')}
          statsByPid={statsByPid}
          statMode={statMode}
          sortKey={sortKey}
          sortDir={sortDir}
          statusMenuPid={statusMenuPid}
          onChangeStatMode={setStatMode}
          onSort={handleSort}
          onOpenPlayerStats={handleOpenPlayerStats}
          onToggleStatusMenu={setStatusMenuPid}
          onSetStatus={handleSetStatus}
          onAddPlayer={handleOpenAddPlayer}
        />
      ) : (
        <>
          <section className="rounded-2xl border border-border-subtle bg-surface px-6 py-11 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-brand/30 bg-brand/15 text-brand-light">
              <BasketballIcon size={24} />
            </div>
            <h2 className="m-0 text-base font-extrabold text-white sm:text-lg">Select a Team to View Players</h2>
            <div className="mx-auto mt-1.5 max-w-[460px] text-xs text-slate-400 sm:text-sm">
              Choose a team from the filter bar above, search by player name, or tap one of the active teams below.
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
                    <span className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-slate-400 tabular-nums">{count} PL</span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {unplayedPlayers.length > 0 && (
            <div className="flex flex-col gap-3">
              <div className="text-[11px] font-extrabold tracking-[0.06em] text-slate-400 uppercase">
                Not Yet Playing / New Roster ({unplayedPlayers.length})
              </div>
              <PlayersTable
                active={unplayedPlayers.filter(p => p.status === 'active')}
                inactive={unplayedPlayers.filter(p => p.status !== 'active')}
                statsByPid={{}}
                statMode={statMode}
                sortKey={sortKey}
                sortDir={sortDir}
                statusMenuPid={statusMenuPid}
                onChangeStatMode={setStatMode}
                onSort={handleSort}
                onOpenPlayerStats={handleOpenPlayerStats}
                onToggleStatusMenu={setStatusMenuPid}
                onSetStatus={handleSetStatus}
                onAddPlayer={handleOpenAddPlayer}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
