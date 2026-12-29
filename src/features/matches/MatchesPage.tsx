import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { canWriteData } from '@/app/auth.js';
import { openBoxScore, showManualStatsModal } from '@/app/router.js';
import { BSM_LEVELS, formatGenderLabel, isMixGenderAllowed, normalizeGenderForLevel } from '@/shared/config/constants.js';
import { state } from '@/shared/config/state.js';
import { audit, getSetting, txDelete, txGet, txGetAll, txPut } from '@/shared/db/index.js';
import { getGlobalFilterScope, updateGlobalFilterScope } from '@/shared/ui/active-team.js';
import { getFacetedFilterOptions, sortAgeGroups } from '@/shared/ui/filter-options.js';
import {
  extractMatchAgeGroup,
  extractMatchYear,
  filterMatchesByScope,
  loadMatchMetaMap,
  normalizeGender,
} from '@/shared/utils/match-utils.js';
import { renderHeadToHeadTab } from '@/features/matches/h2h.js';
import { renderLeaderboardTab } from '@/features/matches/leaderboard.js';
import { useModal, useToast } from '@/components/shell';
import {
  CalendarIcon,
  FilterIcon,
  PlayIcon,
  ResetIcon,
  StatsIcon,
  TrashIcon,
} from '@/components/ui';
import type { Match } from '@/types';
import { MatchFormModal } from './MatchFormModal';

type GamesTab = 'matches' | 'h2h' | 'leaderboard';

interface GamesScope {
  year: string;
  competition: string;
  level: string;
  ageGroup: string;
  gender: string;
}

interface MatchMeta {
  year?: string;
  competition?: string;
  level?: string;
  ageGroup?: string;
  gender?: string;
}

type FacetMap = Record<'year' | 'competition' | 'level' | 'ageGroup' | 'gender' | 'team', string[]>;

const CATEGORY_KEYS = new Set(['regular', 'friendly', 'playoff', 'tournament']);
const MATCH_PAGE_SIZE = 40;

const FIELD_CLS =
  'w-full min-h-[44px] sm:min-h-[36px] h-9 rounded-[10px] border border-border-subtle bg-elevated px-3 py-1.5 text-base sm:text-[13px] text-slate-100 outline-none transition-[border-color,box-shadow] focus:border-brand focus:ring-2 focus:ring-brand/25';

function genderLabel(g?: string) {
  return formatGenderLabel(normalizeGender(g) || g);
}

function formatScopeBadge(scope: GamesScope) {
  const parts: string[] = [];
  if (scope.year) parts.push(scope.year);
  if (scope.competition) {
    parts.push(CATEGORY_KEYS.has(scope.competition)
      ? scope.competition[0].toUpperCase() + scope.competition.slice(1)
      : scope.competition);
  }
  if (scope.level) parts.push(scope.level);
  if (scope.level === 'Club' && scope.ageGroup) parts.push(scope.ageGroup);
  if (scope.gender) parts.push(genderLabel(scope.gender));
  return parts.length ? parts.join(' · ') : 'All Matches';
}

function scopeFilterArgs(scope: GamesScope, extra: Record<string, string> = {}) {
  const rawComp = scope.competition || '';
  const isCat = CATEGORY_KEYS.has(rawComp);
  return {
    year: scope.year || '',
    competition: isCat ? '' : rawComp,
    category: isCat ? rawComp : '',
    level: scope.level || '',
    ageGroup: scope.ageGroup || '',
    gender: scope.gender || '',
    ...extra,
  };
}

function hasActiveScope(scope: GamesScope) {
  return Boolean(scope.year || scope.competition || scope.level || scope.ageGroup || scope.gender);
}

function StatusBadge({ label, tone }: { label: string; tone: 'brand' | 'success' | 'danger' | 'neutral' }) {
  const cls = tone === 'success'
    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
    : tone === 'danger'
      ? 'bg-red-500/15 text-red-400 border-red-500/30'
      : tone === 'brand'
        ? 'bg-brand/15 text-brand-light border-brand/30'
        : 'bg-elevated text-slate-300 border-border-subtle';
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${cls}`}>
      {label}
    </span>
  );
}

function LegacyGamesTabBridge({
  activeTab,
  scope,
  matches,
  gsMap,
  metaByMatch,
}: {
  activeTab: 'h2h' | 'leaderboard';
  scope: GamesScope;
  matches: Match[];
  gsMap: Record<string, unknown>;
  metaByMatch: Record<string, MatchMeta>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [ctxReady, setCtxReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    state.gamesScope = { ...scope };
    (async () => {
      const win = window as unknown as Record<string, unknown>;
      const existing = win._gamesCtx as { matches?: Match[] } | null;
      let ctx = existing && existing.matches === matches ? existing : null;
      if (!ctx) {
        const [players, rosters, pmsList, defaultTeamName] = await Promise.all([
          txGetAll('players'),
          txGetAll('match_rosters'),
          txGetAll('player_match_stats'),
          getSetting('team_name'),
        ]);
        const completed = matches.filter(m => m.status === 'completed' || m.status === 'archived');
        const pmsMap = Object.fromEntries(
          (pmsList as Array<{ match_id: string; player_id: string }>).map(s => [`${s.match_id}_${s.player_id}`, s]),
        );
        ctx = {
          matches,
          completed,
          gsMap,
          metaByMatch,
          players,
          rosters,
          pmsMap,
          defaultTeamName: String(defaultTeamName || 'My Team'),
        } as { matches?: Match[] };
        win._gamesCtx = ctx;
      }
      if (!cancelled) {
        setCtxReady(true);
        if (ref.current) {
          ref.current.innerHTML = activeTab === 'h2h'
            ? renderHeadToHeadTab(ctx)
            : renderLeaderboardTab(ctx);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [activeTab, scope, matches, gsMap, metaByMatch]);

  return (
    <div className="flex flex-col gap-5">
      {!ctxReady && (
        <div className="loading">
          <div className="spinner" />
          <span>Loading {activeTab === 'h2h' ? 'Head-to-Head' : 'Leaderboard'}…</span>
        </div>
      )}
      <div id="games-tab-content" ref={ref} className={ctxReady ? 'flex flex-col gap-5' : 'hidden'} />
    </div>
  );
}

export function MatchesPage() {
  const { openModal, closeModal } = useModal();
  const { pushToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [matches, setMatches] = useState<Match[]>([]);
  const [gsMap, setGsMap] = useState<Record<string, unknown>>({});
  const [metaByMatch, setMetaByMatch] = useState<Record<string, MatchMeta>>({});

  const [activeTab, setActiveTab] = useState<GamesTab>(() => (
    state.gamesTab === 'h2h' || state.gamesTab === 'leaderboard' ? state.gamesTab : 'matches'
  ));
  const [scope, setScope] = useState<GamesScope>(() => {
    const global = getGlobalFilterScope();
    return {
      year: global.year || state.gamesScope?.year || '',
      competition: global.competition || state.gamesScope?.competition || '',
      level: global.level || state.gamesScope?.level || '',
      ageGroup: global.ageGroup || state.gamesScope?.ageGroup || '',
      gender: global.gender || state.gamesScope?.gender || '',
    };
  });

  const [search, setSearch] = useState('');
  const [team, setTeam] = useState('');
  const [status, setStatus] = useState('all');
  const [result, setResult] = useState('');
  const [limit, setLimit] = useState(MATCH_PAGE_SIZE);

  const loadMatches = useCallback(async () => {
    try {
      const list = (await txGetAll('matches')) as Match[];
      const sorted = (Array.isArray(list) ? list : []).sort(
        (a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime(),
      );
      const metaRes = await loadMatchMetaMap(sorted, getSetting);
      setMatches(sorted);
      setGsMap((metaRes.gsMap || {}) as Record<string, unknown>);
      setMetaByMatch((metaRes.metaByMatch || {}) as Record<string, MatchMeta>);
      const win = window as unknown as Record<string, unknown>;
      win._allMatches = sorted;
      win._matchMeta = metaRes.metaByMatch || {};
      win._gamesCtx = null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMatches();
  }, [loadMatches]);

  useEffect(() => {
    state.gamesTab = activeTab;
  }, [activeTab]);

  useEffect(() => {
    state.gamesScope = { ...scope };
  }, [scope]);

  const facets = useMemo(() => {
    const isCat = CATEGORY_KEYS.has(scope.competition);
    const facetMatches = isCat ? matches.filter(m => String(m.category || '').trim() === scope.competition) : matches;
    const rows = facetMatches.flatMap(m => {
      const meta = metaByMatch[m.id] || {};
      const base = {
        year: meta.year || extractMatchYear(m) || '',
        competition: meta.competition || m.competition || '',
        level: meta.level || '',
        ageGroup: meta.ageGroup || extractMatchAgeGroup(m) || '',
        gender: normalizeGender(meta.gender || ''),
      };
      return [...new Set([m.home_team, m.opponent].filter(Boolean))].map(tm => ({ ...base, team: tm }));
    });
    const selectedComp = isCat ? '' : scope.competition;
    const resultFacets = getFacetedFilterOptions(rows, {
      year: scope.year,
      competition: selectedComp,
      level: scope.level,
      ageGroup: scope.level === 'Club' ? scope.ageGroup : '',
      gender: normalizeGender(scope.gender),
    }) as FacetMap;

    const years = [...new Set(resultFacets.year)].sort((a, b) => b.localeCompare(a));
    const comps = [...new Set(resultFacets.competition)].sort((a, b) => a.localeCompare(b));
    const levels = resultFacets.level.length ? resultFacets.level : [...BSM_LEVELS];
    const ageGroups = sortAgeGroups(resultFacets.ageGroup) as string[];
    return { years, comps, levels, ageGroups };
  }, [matches, metaByMatch, scope]);

  const scopedForTeams = useMemo(
    () => filterMatchesByScope(matches, metaByMatch, scopeFilterArgs(scope)) as Match[],
    [matches, metaByMatch, scope],
  );

  const teamOptions = useMemo(() => {
    const set = new Set<string>();
    for (const m of scopedForTeams) {
      if (m.home_team) set.add(m.home_team);
      if (m.opponent) set.add(m.opponent);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [scopedForTeams]);

  const effectiveTeam = team && teamOptions.includes(team) ? team : '';
  const effectiveResult = effectiveTeam ? result : '';
  const anyFilterActive = Boolean(hasActiveScope(scope) || search.trim() || effectiveTeam || status !== 'all');
  const hasAnyResettableFilter = Boolean(anyFilterActive || effectiveResult);

  useEffect(() => {
    if (team && !teamOptions.includes(team)) {
      setTeam('');
      setResult('');
    }
  }, [team, teamOptions]);

  const filteredMatches = useMemo(() => {
    if (!anyFilterActive) return [];
    let list = filterMatchesByScope(
      matches,
      metaByMatch,
      scopeFilterArgs(scope, { search: search.trim().toLowerCase(), team: effectiveTeam, status }),
    ) as Match[];

    if (effectiveTeam && (effectiveResult === 'W' || effectiveResult === 'L')) {
      list = list.filter(m => {
        const isAway = m.opponent === effectiveTeam && m.home_team !== effectiveTeam;
        const my = isAway ? m.away_score : m.home_score;
        const opp = isAway ? m.home_score : m.away_score;
        if (my == null || opp == null) return false;
        return effectiveResult === 'W' ? my > opp : my < opp;
      });
    }
    return list;
  }, [anyFilterActive, matches, metaByMatch, scope, search, effectiveTeam, status, effectiveResult]);

  const summary = useMemo(() => {
    if (!effectiveTeam) return null;
    const scored = filteredMatches.filter(
      m => m.home_score != null && m.away_score != null && (m.status === 'completed' || m.status === 'archived'),
    );
    if (!scored.length) return null;
    let wins = 0;
    let losses = 0;
    let ptsFor = 0;
    let ptsOpp = 0;
    for (const m of scored) {
      const isAway = m.opponent === effectiveTeam && m.home_team !== effectiveTeam;
      const my = Number(isAway ? m.away_score : m.home_score);
      const opp = Number(isAway ? m.home_score : m.away_score);
      if (!Number.isFinite(my) || !Number.isFinite(opp)) continue;
      ptsFor += my;
      ptsOpp += opp;
      if (my > opp) wins++;
      else if (my < opp) losses++;
    }
    const gp = scored.length;
    const diff = (ptsFor - ptsOpp) / gp;
    return {
      wins,
      losses,
      gp,
      winPct: wins + losses > 0 ? ((wins / (wins + losses)) * 100).toFixed(1) : '0.0',
      ptsFor,
      ptsOpp,
      avgFor: (ptsFor / gp).toFixed(1),
      avgOpp: (ptsOpp / gp).toFixed(1),
      diff,
      diffStr: `${diff >= 0 ? '+' : ''}${diff.toFixed(1)}`,
    };
  }, [effectiveTeam, filteredMatches]);

  const handleScopeChange = (field: keyof GamesScope, value: string) => {
    setLimit(MATCH_PAGE_SIZE);
    setScope(prev => {
      const next: GamesScope = { ...prev, [field]: value };
      if (field === 'level') {
        if (value !== 'Club') next.ageGroup = '';
        next.gender = normalizeGenderForLevel(value, next.gender);
      }
      // Keep match-only category keys ('regular', 'friendly', etc.) local.
      updateGlobalFilterScope({
        year: next.year,
        ...(CATEGORY_KEYS.has(next.competition) ? {} : { competition: next.competition }),
        level: next.level,
        ageGroup: next.ageGroup,
        gender: next.gender,
      });
      return next;
    });
  };

  const handleReset = () => {
    const empty = { year: '', competition: '', level: '', ageGroup: '', gender: '' };
    setScope(empty);
    updateGlobalFilterScope(empty);
    setTeam('');
    setSearch('');
    setStatus('all');
    setResult('');
    setLimit(MATCH_PAGE_SIZE);
  };

  const handleOpenMatchModal = async (matchId?: string) => {
    const existing = matchId ? ((await txGet('matches', matchId)) as Match | null) : null;
    openModal({
      title: matchId ? 'Edit Match' : 'Schedule Match',
      hideFooter: true,
      content: (
        <MatchFormModal
          match={existing}
          onCancel={closeModal}
          onError={msg => pushToast(msg, 'error')}
          onSaved={async isEdit => {
            closeModal();
            pushToast(`Match ${isEdit ? 'updated' : 'scheduled'}`, 'success');
            await loadMatches();
          }}
        />
      ),
    });
  };

  const handleDeleteMatch = (m: Match) => {
    const dateLabel = m.date?.split('T')[0] || '?';
    openModal({
      title: 'Delete Match',
      confirmLabel: 'Delete',
      content: (
        <div className="space-y-2 text-[13px] leading-relaxed text-slate-200">
          <p>Delete the match vs <strong>{m.opponent || 'Opponent'}</strong> ({dateLabel})?</p>
          <p className="text-xs text-slate-400">
            All events, roster entries, and match stats will be permanently removed.
          </p>
        </div>
      ),
      onConfirm: async () => {
        closeModal();
        try {
          const rosters = (await txGetAll('match_rosters', 'match_id', m.id)) as Array<{ id: string }>;
          for (const r of rosters) await txDelete('match_rosters', r.id);
          await txDelete('matches', m.id);
          await audit('match', m.id, 'delete', { opponent: m.opponent, date: dateLabel });
          pushToast(`Match vs ${m.opponent || 'Opponent'} deleted.`, 'success');
          await loadMatches();
        } catch (err) {
          pushToast(`Failed to delete match: ${err instanceof Error ? err.message : String(err)}`, 'error');
        }
      },
    });
  };

  const handleStartLive = async (matchId: string) => {
    const rec = (await txGet('matches', matchId)) as Match | null;
    if (!rec) return;
    const updated = { ...rec, status: 'live', current_period: rec.current_period || 1 };
    (state as Record<string, unknown>).liveMatch = updated;
    await txPut('matches', updated);
    void window.navigate?.('video-analysis');
  };

  if (loading) {
    return (
      <div className="loading">
        <div className="spinner" />
        <span>Loading matches…</span>
      </div>
    );
  }

  const activeGender = normalizeGender(scope.gender);
  const genderPills: Array<[string, string]> = [
    ['', 'All'],
    ['Putra', 'Men'],
    ['Putri', 'Women'],
    ...(isMixGenderAllowed(scope.level) ? [['MIX', 'MIX'] as [string, string]] : []),
  ];
  const visibleMatches = filteredMatches.slice(0, limit);
  const remaining = filteredMatches.length - visibleMatches.length;

  const segBtn = (active: boolean) =>
    `h-7 cursor-pointer whitespace-nowrap rounded-[7px] border-0 px-2.5 text-xs font-bold transition-colors ${
      active ? 'bg-brand text-white' : 'bg-transparent text-slate-400 hover:text-slate-200'
    }`;

  return (
    <div className="mx-auto flex max-w-[1320px] flex-col">
      <div className="mb-5 flex gap-1 overflow-x-auto border-b border-border-subtle" role="tablist">
        {([
          ['matches', 'Matches'],
          ['h2h', 'Head-to-Head'],
          ['leaderboard', 'Competition Leaderboard'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            onClick={() => setActiveTab(id)}
            className={`cursor-pointer border-b-2 px-4 py-2.5 text-[13px] whitespace-nowrap transition-colors ${
              activeTab === id
                ? 'border-brand font-semibold text-brand-light'
                : 'border-transparent font-medium text-slate-400 hover:text-slate-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <section className="mb-5 rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">FILTER</span>
            <StatusBadge label={formatScopeBadge(scope)} tone={hasActiveScope(scope) ? 'brand' : 'neutral'} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {hasAnyResettableFilter && (
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border-subtle bg-elevated px-2.5 py-1 text-xs font-medium text-zinc-100 transition-colors hover:bg-zinc-800"
              >
                <ResetIcon size={13} />
                <span>Reset</span>
              </button>
            )}
            {canWriteData() && (
              <button
                type="button"
                onClick={() => { void handleOpenMatchModal(); }}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-transparent bg-brand px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-blue-500"
              >
                <span>+ New Match</span>
              </button>
            )}
          </div>
        </div>

        <div className="mt-2.5 grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] items-end gap-x-3 gap-y-2.5 border-t border-border-subtle/70 pt-2.5">
          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Year</span>
            <select className={FIELD_CLS} value={scope.year} onChange={e => handleScopeChange('year', e.target.value)}>
              <option value="">All Years</option>
              {facets.years.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Competition</span>
            <select className={FIELD_CLS} value={scope.competition} onChange={e => handleScopeChange('competition', e.target.value)}>
              <option value="">All Competitions</option>
              {facets.comps.map(c => <option key={c} value={c}>{c}</option>)}
              <option value="regular">Regular Season</option>
              <option value="friendly">Friendly</option>
              <option value="playoff">Playoff</option>
              <option value="tournament">Tournament</option>
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Level</span>
            <select className={FIELD_CLS} value={scope.level} onChange={e => handleScopeChange('level', e.target.value)}>
              <option value="">All Levels</option>
              {facets.levels.map(lv => <option key={lv} value={lv}>{lv}</option>)}
            </select>
          </label>
          {scope.level === 'Club' && (
            <label className="flex flex-col gap-1.5">
              <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Age Group</span>
              <select className={FIELD_CLS} value={scope.ageGroup} onChange={e => handleScopeChange('ageGroup', e.target.value)}>
                <option value="">All U8–U18</option>
                {facets.ageGroups.map(a => <option key={a} value={a}>{a}</option>)}
              </select>
            </label>
          )}
          <div className="flex flex-col gap-1.5">
            <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Gender</span>
            <div className="inline-flex h-9 items-center gap-0.5 rounded-[10px] border border-border-subtle bg-elevated/85 p-0.5" role="group" aria-label="Gender Filter">
              {genderPills.map(([val, label]) => (
                <button key={label} type="button" className={segBtn(activeGender === val)} onClick={() => handleScopeChange('gender', val)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {activeTab !== 'matches' ? (
        <LegacyGamesTabBridge
          activeTab={activeTab}
          scope={scope}
          matches={matches}
          gsMap={gsMap}
          metaByMatch={metaByMatch}
        />
      ) : (
        <div className="flex flex-col gap-5">
          <section className="rounded-2xl border border-border-subtle bg-card p-4 sm:p-5">
            <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="flex flex-col gap-1.5">
                <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Search</span>
                <input
                  className={FIELD_CLS}
                  value={search}
                  placeholder="Team or competition…"
                  onChange={e => { setSearch(e.target.value); setLimit(MATCH_PAGE_SIZE); }}
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-[10px] font-bold tracking-wider text-brand-light uppercase">Team</span>
                <select
                  className={FIELD_CLS}
                  value={effectiveTeam}
                  onChange={e => { setTeam(e.target.value); setLimit(MATCH_PAGE_SIZE); }}
                >
                  <option value="">All Teams</option>
                  {teamOptions.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Status</span>
                <select
                  className={FIELD_CLS}
                  value={status}
                  onChange={e => { setStatus(e.target.value); setLimit(MATCH_PAGE_SIZE); }}
                >
                  <option value="all">All Statuses</option>
                  <option value="scheduled">Scheduled</option>
                  <option value="live">Live</option>
                  <option value="completed">Completed</option>
                </select>
              </label>
              {effectiveTeam && (
                <div className="flex flex-col gap-1.5">
                  <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Result</span>
                  <div className="inline-flex h-9 items-center gap-0.5 rounded-[10px] border border-border-subtle bg-elevated/85 p-0.5" role="group" aria-label="Result Filter">
                    {([['', 'All'], ['W', 'W'], ['L', 'L']] as const).map(([val, label]) => (
                      <button key={label} type="button" className={segBtn(effectiveResult === val)} onClick={() => setResult(val)}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            {anyFilterActive && (
              <div className="mt-2 min-h-4 text-right text-xs text-slate-400">
                Showing {filteredMatches.length} {filteredMatches.length === 1 ? 'match' : 'matches'}
              </div>
            )}
          </section>

          {summary && (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <div className="rounded-[10px] border border-border-subtle bg-card px-[18px] py-4 shadow-sm">
                <div className="mb-2 text-[11px] font-semibold tracking-[0.05em] text-slate-400 uppercase">Record (W–L)</div>
                <div className="text-[28px] leading-[1.1] font-extrabold text-blue-400 tabular-nums">{summary.wins}–{summary.losses}</div>
                <div className="mt-0.5 text-[11px] text-slate-400">{summary.winPct}% win rate · {summary.gp} GP</div>
              </div>
              <div className="rounded-[10px] border border-border-subtle bg-card px-[18px] py-4 shadow-sm">
                <div className="mb-2 text-[11px] font-semibold tracking-[0.05em] text-slate-400 uppercase">Avg PTS</div>
                <div className="text-[28px] leading-[1.1] font-extrabold text-slate-100 tabular-nums">{summary.avgFor}</div>
                <div className="mt-0.5 text-[11px] text-slate-400">{summary.ptsFor} total</div>
              </div>
              <div className="rounded-[10px] border border-border-subtle bg-card px-[18px] py-4 shadow-sm">
                <div className="mb-2 text-[11px] font-semibold tracking-[0.05em] text-slate-400 uppercase">Avg OPP PTS</div>
                <div className="text-[28px] leading-[1.1] font-extrabold text-slate-100 tabular-nums">{summary.avgOpp}</div>
                <div className="mt-0.5 text-[11px] text-slate-400">{summary.ptsOpp} total</div>
              </div>
              <div className="rounded-[10px] border border-border-subtle bg-card px-[18px] py-4 shadow-sm">
                <div className="mb-2 text-[11px] font-semibold tracking-[0.05em] text-slate-400 uppercase">Point Diff +/-</div>
                <div className={`text-[28px] leading-[1.1] font-extrabold tabular-nums ${summary.diff > 0 ? 'text-emerald-400' : summary.diff < 0 ? 'text-red-400' : 'text-slate-100'}`}>
                  {summary.diffStr}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">per game</div>
              </div>
            </div>
          )}

          <div className="overflow-hidden overflow-x-auto rounded-2xl border border-border-subtle bg-surface">
            {!anyFilterActive ? (
              <div className="px-6 py-11 text-center">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-brand/30 bg-brand/15 text-brand-light">
                  <FilterIcon size={24} />
                </div>
                <div className="text-base font-extrabold text-white">Select a Competition or Filter Above</div>
                <div className="mt-1 text-xs text-slate-400">
                  Choose a competition, year, level, gender, or team to view matches.
                </div>
              </div>
            ) : filteredMatches.length === 0 ? (
              <div className="px-6 py-11 text-center">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-border-subtle bg-elevated text-slate-400">
                  <CalendarIcon size={22} />
                </div>
                <div className="text-base font-extrabold text-white">No matches found</div>
                <div className="mt-1 text-xs text-slate-400">Try adjusting filters or add a new match.</div>
              </div>
            ) : (
              <>
                <table>
                  <thead>
                    <tr>
                      <th className="px-2.5 py-2 text-[11px] sm:px-3.5 sm:py-2.5">Date</th>
                      <th className="px-2.5 py-2 text-[11px] sm:px-3.5 sm:py-2.5">Matchup</th>
                      <th className="px-2.5 py-2 text-[11px] sm:px-3.5 sm:py-2.5">Competition</th>
                      <th className="px-2.5 py-2 text-[11px] sm:px-3.5 sm:py-2.5">Level</th>
                      <th className="px-2.5 py-2 text-[11px] sm:px-3.5 sm:py-2.5">Score</th>
                      <th className="px-2.5 py-2 text-[11px] sm:px-3.5 sm:py-2.5">Status</th>
                      <th className="px-2.5 py-2 text-[11px] sm:px-3.5 sm:py-2.5">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleMatches.map(m => {
                      const isAway = Boolean(effectiveTeam && m.opponent === effectiveTeam && m.home_team !== effectiveTeam);
                      const myScore = isAway ? m.away_score : m.home_score;
                      const oppScore = isAway ? m.home_score : m.away_score;
                      const win = myScore != null && oppScore != null && myScore > oppScore;
                      const loss = myScore != null && oppScore != null && myScore < oppScore;
                      const matchup = effectiveTeam
                        ? `vs ${(isAway ? m.home_team : m.opponent) || '—'}`
                        : (m.home_team ? `${m.home_team} vs ${m.opponent || '—'}` : (m.opponent || '—'));
                      const meta = metaByMatch[m.id] || {};
                      const lvLabel = [meta.level, meta.ageGroup, genderLabel(meta.gender)].filter(Boolean).join(' · ') || '—';
                      const canOpenBox = m.status === 'completed' || m.status === 'live' || m.status === 'archived';
                      return (
                        <tr
                          key={m.id}
                          className={canOpenBox ? 'cursor-pointer transition-colors hover:bg-brand/10' : ''}
                          onClick={canOpenBox ? () => { void openBoxScore(m.id); } : undefined}
                        >
                          <td className="px-2.5 py-2 text-[13px] whitespace-nowrap sm:px-3.5 sm:py-2.5">{m.date ? m.date.split('T')[0] : '—'}</td>
                          <td className="px-2.5 py-2 text-[13px] font-semibold sm:px-3.5 sm:py-2.5">{matchup}</td>
                          <td className="td-muted px-2.5 py-2 text-[13px] sm:px-3.5 sm:py-2.5">{meta.competition || m.competition || '—'}</td>
                          <td className="td-muted px-2.5 py-2 text-xs sm:px-3.5 sm:py-2.5">{lvLabel}</td>
                          <td className="px-2.5 py-2 text-[13px] whitespace-nowrap sm:px-3.5 sm:py-2.5">
                            <span className="font-bold tabular-nums">{myScore ?? '—'}–{oppScore ?? '—'}</span>
                            {effectiveTeam && m.status === 'completed' && (
                              <span className="ml-1">
                                <StatusBadge label={win ? 'W' : loss ? 'L' : 'D'} tone={win ? 'success' : loss ? 'danger' : 'neutral'} />
                              </span>
                            )}
                          </td>
                          <td className="px-2.5 py-2 text-[13px] sm:px-3.5 sm:py-2.5">
                            <StatusBadge
                              label={m.status || 'scheduled'}
                              tone={m.status === 'live' ? 'danger' : m.status === 'completed' ? 'success' : m.status === 'scheduled' ? 'brand' : 'neutral'}
                            />
                          </td>
                          <td className="px-2.5 py-2 text-[13px] sm:px-3.5 sm:py-2.5" onClick={e => e.stopPropagation()}>
                            <div className="flex flex-nowrap gap-1 whitespace-nowrap">
                              {canWriteData() && m.status === 'scheduled' && (
                                <button
                                  type="button"
                                  onClick={() => { void handleStartLive(m.id); }}
                                  title="Start Live Match"
                                  aria-label="Start Live Match"
                                  className="inline-flex min-w-[28px] cursor-pointer items-center justify-center rounded-md border border-red-500/30 bg-red-500/15 px-1.5 py-1 text-xs font-medium text-red-400 transition-colors hover:bg-red-500/25"
                                >
                                  <PlayIcon size={13} />
                                </button>
                              )}
                              {canWriteData() && (
                                <button
                                  type="button"
                                  onClick={() => { void showManualStatsModal(m.id); }}
                                  title="Input Stats"
                                  aria-label="Input Stats"
                                  className="inline-flex min-w-[28px] cursor-pointer items-center justify-center rounded-md border border-amber-court/30 bg-amber-court/15 px-1.5 py-1 text-xs font-medium text-amber-court transition-colors hover:bg-amber-court/25"
                                >
                                  <StatsIcon size={14} />
                                </button>
                              )}
                              {(m.status === 'completed' || m.status === 'live') && (
                                <button
                                  type="button"
                                  onClick={() => { void openBoxScore(m.id); }}
                                  className="inline-flex cursor-pointer items-center justify-center rounded-md border border-border-subtle bg-elevated px-2.5 py-1 text-xs font-medium text-zinc-100 transition-colors hover:bg-zinc-800"
                                >
                                  Box
                                </button>
                              )}
                              {canWriteData() && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => { void handleOpenMatchModal(m.id); }}
                                    className="inline-flex cursor-pointer items-center justify-center rounded-md border border-border-subtle bg-elevated px-2.5 py-1 text-xs font-medium text-zinc-100 transition-colors hover:bg-zinc-800"
                                  >
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteMatch(m)}
                                    title="Delete match"
                                    aria-label="Delete match"
                                    className="inline-flex min-w-[28px] cursor-pointer items-center justify-center rounded-md border border-transparent bg-red-600/90 px-1.5 py-1 text-xs font-medium text-white transition-colors hover:bg-red-500"
                                  >
                                    <TrashIcon size={14} />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {remaining > 0 && (
                  <div className="flex items-center justify-center gap-2 border-t border-border-subtle px-3 py-3">
                    <button
                      type="button"
                      onClick={() => setLimit(prev => prev + MATCH_PAGE_SIZE)}
                      className="inline-flex cursor-pointer items-center justify-center rounded-md border border-border-subtle bg-elevated px-3 py-1.5 text-xs font-medium text-zinc-100 transition-colors hover:bg-zinc-800"
                    >
                      Show {Math.min(MATCH_PAGE_SIZE, remaining)} more ({remaining} left)
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
