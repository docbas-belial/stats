import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { state } from '@/shared/config/state.js';
import { BSM_GENDERS, BSM_LEVELS, formatGenderLabel } from '@/shared/config/constants.js';
import { getSetting, txGetAll } from '@/shared/db/index.js';
import { buildHexHeatmapMarkup, buildZoneBreakdownHtml } from '@/features/stats/shot-heatmap.js';
import {
  aggregateScrimmagePlayers,
  buildTeamEvaluation,
  buildTop3Rankings,
  filterScrimmageSessions,
  filterScrimmageShots,
  normalizeShotForChart,
  sumScrimmageStats,
} from './data.js';
import {
  addScrimmageShot,
  clearScrimmageShots,
  deleteScrimmageSession,
  deleteScrimmageShot,
  loadScrimmageWorkspace,
  saveScrimmageSession,
} from './store.js';
import { useModal, useToast } from '@/components/shell';
import {
  AlertIcon,
  CheckIcon,
  CourtIcon,
  EditIcon,
  PlusIcon,
  ResetIcon,
  SaveIcon,
  StatsIcon,
  TargetIcon,
  TrashIcon,
  TrophyIcon,
} from '@/components/ui';
import type { Player } from '@/types';
import { ScrimmageSessionForm } from './ScrimmageModals';
import { ScrimmageBoxScoreGrid } from './ScrimmageBoxScoreGrid';
import { ScrimmageScanPanel } from './ScrimmageScanPanel';
import type {
  AggregatedScrimmagePlayer,
  ScrimmageSession,
  ScrimmageShotRecord,
  ScrimmageStatRecord,
  ScrimmageTeamSide,
} from './types';

type ScrimmageTab = 'boxscore' | 'evaluation' | 'top3';
type ShotMode = 'dots' | 'heatmap';

interface ChartShot {
  id: string;
  session_id: string;
  player_id: string | null;
  player_name: string;
  playerName: string;
  team_side: ScrimmageTeamSide;
  team: ScrimmageTeamSide;
  period: number;
  made: boolean;
  left: number;
  top: number;
}

const SELECT_CLS =
  'h-9 rounded-[7px] border border-border-subtle bg-elevated px-2.5 text-xs text-slate-100 outline-none focus:border-brand';

function fmtNum(val: number | null | undefined, digits = 1) {
  return val == null || !Number.isFinite(val) ? '—' : val.toFixed(digits);
}

/** Temporary bridge for legacy shot-heatmap HTML until Stage 4 migrates it to React. */
function LegacyHeatmapBridge({ shots }: { shots: ChartShot[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    ref.current.innerHTML =
      `${buildHexHeatmapMarkup({ shots, infoElementId: 'scr-heatmap-info', showZonePct: true })}` +
      `${buildZoneBreakdownHtml(shots)}`;
  }, [shots]);
  return <div ref={ref} />;
}

/** Temporary bridge for legacy zone breakdown HTML until Stage 4 migrates it to React. */
function LegacyZoneBreakdownBridge({ shots }: { shots: ChartShot[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    ref.current.innerHTML = buildZoneBreakdownHtml(shots);
  }, [shots]);
  return <div ref={ref} className="mt-4" />;
}

export function ScrimmagePage() {
  const { openModal, closeModal } = useModal();
  const { pushToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [syncMode, setSyncMode] = useState<'cloud' | 'local'>('cloud');
  const [syncError, setSyncError] = useState('');
  const [sessions, setSessions] = useState<ScrimmageSession[]>([]);
  const [stats, setStats] = useState<ScrimmageStatRecord[]>([]);
  const [rawShots, setRawShots] = useState<ScrimmageShotRecord[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);

  const [tab, setTab] = useState<ScrimmageTab>(() => (
    ['boxscore', 'evaluation', 'top3'].includes(state.scrimmageTab) ? (state.scrimmageTab as ScrimmageTab) : 'boxscore'
  ));
  const [sessionId, setSessionId] = useState<string>(() => state.scrimmageMatchId || '');
  const [metric, setMetric] = useState<'total' | 'average'>(() => (
    state.scrimmageMetric === 'average' ? 'average' : 'total'
  ));

  // History filters
  const [filterCategory, setFilterCategory] = useState('');
  const [filterGender, setFilterGender] = useState('');
  const [filterYear, setFilterYear] = useState('');
  const [filterType, setFilterType] = useState('');

  // Team side scope for grid / evaluation / top 3
  const [teamSide, setTeamSide] = useState<ScrimmageTeamSide>('home');

  // Shot chart view + filters
  const [shotViewMode, setShotViewMode] = useState<ShotMode>('dots');
  const [shotFilterTeam, setShotFilterTeam] = useState<'all' | ScrimmageTeamSide>('home');
  const [shotFilterPeriod, setShotFilterPeriod] = useState<string>('');
  const [shotFilterPlayer, setShotFilterPlayer] = useState<string>('');
  const [selectedShotId, setSelectedShotId] = useState<string>('');

  // Shot logging controls
  const [logTeam, setLogTeam] = useState<ScrimmageTeamSide>('home');
  const [logResult, setLogResult] = useState<'made' | 'missed'>('made');
  const [logPeriod, setLogPeriod] = useState<number>(1);
  const [logPlayerId, setLogPlayerId] = useState<string>('');

  const [evalNotes, setEvalNotes] = useState('');
  const [scanOpen, setScanOpen] = useState(false);
  const [scanDefaultTeam, setScanDefaultTeam] = useState('');

  const loadData = useCallback(async () => {
    try {
      const [workspace, allPlayers] = await Promise.all([
        loadScrimmageWorkspace(),
        txGetAll('players') as Promise<Player[]>,
      ]);
      const loadedSessions = workspace.sessions as ScrimmageSession[];
      setSessions(loadedSessions);
      setStats(workspace.stats as ScrimmageStatRecord[]);
      setRawShots(workspace.shots as ScrimmageShotRecord[]);
      setSyncMode(workspace.mode as 'cloud' | 'local');
      setSyncError(workspace.error || '');
      setPlayers(allPlayers);
      setSessionId(prev => {
        const valid = prev && loadedSessions.some(s => s.id === prev) ? prev : '';
        state.scrimmageMatchId = valid;
        return valid;
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredSessions = useMemo(
    () =>
      filterScrimmageSessions(sessions, {
        category: filterCategory,
        gender: filterGender,
        years: filterYear,
        sessionType: filterType,
      }) as ScrimmageSession[],
    [sessions, filterCategory, filterGender, filterYear, filterType],
  );

  const availableYears = useMemo(() => {
    const yrs = new Set<string>();
    for (const s of sessions) {
      if (s.years != null) yrs.add(String(s.years));
    }
    return [...yrs].sort((a, b) => Number(b) - Number(a));
  }, [sessions]);

  const activeSession = sessionId ? sessions.find(s => s.id === sessionId) || null : null;

  useEffect(() => {
    setEvalNotes(activeSession?.notes || '');
    setSelectedShotId('');
  }, [activeSession?.id, activeSession?.notes]);

  const handleSetTab = (next: ScrimmageTab) => {
    state.scrimmageTab = next;
    setTab(next);
  };

  const handleSetSession = (next: string) => {
    state.scrimmageMatchId = next;
    setSessionId(next);
  };

  const handleSetMetric = (next: 'total' | 'average') => {
    state.scrimmageMetric = next;
    setMetric(next);
  };

  const handleOpenScanner = async (forExisting = false) => {
    if (!forExisting) {
      const defaultTeam = String((await getSetting('team_name')) || '');
      setScanDefaultTeam(defaultTeam);
    }
    setScanOpen(true);
  };

  const handleOpenSessionModal = async (editing?: ScrimmageSession | null) => {
    const defaultTeam = editing ? '' : String((await getSetting('team_name')) || '');
    openModal({
      title: editing ? 'Edit Scrimmage Session' : 'New Scrimmage Session',
      hideFooter: true,
      content: (
        <ScrimmageSessionForm
          initialSession={editing || null}
          defaultHomeTeam={defaultTeam}
          onCancel={closeModal}
          onError={msg => pushToast(msg, 'error')}
          onOpenScanner={() => {
            closeModal();
            setScanDefaultTeam(defaultTeam);
            setScanOpen(true);
          }}
          onSaved={async saved => {
            setSessions(prev => {
              const rest = prev.filter(s => s.id !== saved.id);
              return [saved, ...rest].sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());
            });
            state.scrimmageMatchId = saved.id;
            setSessionId(saved.id);
            closeModal();
            pushToast(editing ? 'Scrimmage session updated' : 'Scrimmage session created', 'success');
          }}
        />
      ),
    });
  };

  const handleDeleteSession = (session: ScrimmageSession) => {
    openModal({
      title: 'Delete Scrimmage Session',
      confirmLabel: 'Delete',
      content: (
        <p className="text-sm text-slate-300">
          Delete <strong className="text-white">{session.home_team} vs {session.away_team}</strong> and all its scrimmage box score rows and shot charts? Official player and match records will not be affected.
        </p>
      ),
      onConfirm: async () => {
        try {
          await deleteScrimmageSession(session.id);
          setSessions(prev => prev.filter(s => s.id !== session.id));
          setStats(prev => prev.filter(r => r.session_id !== session.id));
          setRawShots(prev => prev.filter(s => s.session_id !== session.id));
          if (sessionId === session.id) {
            state.scrimmageMatchId = '';
            setSessionId('');
          }
          closeModal();
          pushToast('Scrimmage session deleted', 'info');
        } catch (err) {
          pushToast(err instanceof Error ? err.message : 'Failed to delete session', 'error');
        }
      },
    });
  };

  const handleSyncScore = async (side: ScrimmageTeamSide, pts: number) => {
    if (!activeSession) return;
    try {
      const saved = (await saveScrimmageSession({
        ...activeSession,
        status: 'completed',
        home_score: side === 'home' ? pts : activeSession.home_score,
        away_score: side === 'away' ? pts : activeSession.away_score,
      })) as ScrimmageSession;
      setSessions(prev => prev.map(s => (s.id === saved.id ? saved : s)));
      pushToast(`Synced ${side === 'home' ? saved.home_team : saved.away_team} score to ${pts}`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to sync score', 'error');
    }
  };

  const handleSaveNotes = async () => {
    if (!activeSession) return;
    try {
      const saved = (await saveScrimmageSession({
        ...activeSession,
        notes: evalNotes,
      })) as ScrimmageSession;
      setSessions(prev => prev.map(s => (s.id === saved.id ? saved : s)));
      pushToast('Evaluation notes saved', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to save notes', 'error');
    }
  };

  const handleCourtClick = async (event: MouseEvent<SVGSVGElement>) => {
    if (!activeSession) {
      pushToast('Select a specific scrimmage session to log shots', 'info');
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const left = Math.max(0, Math.min(100, ((event.clientX - rect.left) / Math.max(rect.width, 1)) * 100));
    const top = Math.max(0, Math.min(100, ((event.clientY - rect.top) / Math.max(rect.height, 1)) * 100));
    const selectedPlayer = logPlayerId ? players.find(p => p.id === logPlayerId) : null;

    try {
      const saved = (await addScrimmageShot({
        session_id: activeSession.id,
        player_id: selectedPlayer?.id || null,
        player_name: selectedPlayer?.name || null,
        team_side: logTeam,
        period: logPeriod,
        made: logResult === 'made',
        pos_left: Number(left.toFixed(2)),
        pos_top: Number(top.toFixed(2)),
      })) as ScrimmageShotRecord;
      setRawShots(prev => [...prev, saved]);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to save shot', 'error');
    }
  };

  const handleDeleteSelectedShot = async (shotId: string) => {
    try {
      await deleteScrimmageShot(shotId);
      setRawShots(prev => prev.filter(s => s.id !== shotId));
      setSelectedShotId('');
      pushToast('Shot removed', 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to remove shot', 'error');
    }
  };

  const handleUndoShot = async () => {
    if (!activeSession) return;
    const sessionShots = rawShots.filter(s => s.session_id === activeSession.id);
    const last = sessionShots[sessionShots.length - 1];
    if (!last) return;
    await handleDeleteSelectedShot(last.id);
  };

  const handleClearShots = async () => {
    if (!activeSession) return;
    const targetSide = shotFilterTeam === 'all' ? '' : shotFilterTeam;
    try {
      await clearScrimmageShots(activeSession.id, targetSide);
      setRawShots(prev =>
        prev.filter(s => {
          if (s.session_id !== activeSession.id) return true;
          return targetSide ? (s.team_side || 'home') !== targetSide : false;
        }),
      );
      setSelectedShotId('');
      pushToast('Scrimmage shots cleared', 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to clear shots', 'error');
    }
  };

  const scopedSessions = useMemo(
    () => (activeSession ? [activeSession] : filteredSessions),
    [activeSession, filteredSessions],
  );
  const scopedSessionIds = useMemo(() => new Set(scopedSessions.map(s => s.id)), [scopedSessions]);

  const scopedStats = useMemo(
    () => stats.filter(r => scopedSessionIds.has(r.session_id) && (r.team_side || 'home') === teamSide),
    [stats, scopedSessionIds, teamSide],
  );
  const teamTotals = useMemo(() => sumScrimmageStats(scopedStats), [scopedStats]);
  const playerRows = useMemo(
    () => aggregateScrimmagePlayers(scopedSessions, stats, players, { teamSide }) as AggregatedScrimmagePlayer[],
    [scopedSessions, stats, players, teamSide],
  );

  // Scoped shots with proper team/period/player filtering
  const scopedRawShots = useMemo(
    () => rawShots.filter(s => scopedSessionIds.has(s.session_id)),
    [rawShots, scopedSessionIds],
  );
  const filteredShots = useMemo(() => {
    const filtered = filterScrimmageShots(scopedRawShots, {
      teamSide: shotFilterTeam === 'all' ? '' : shotFilterTeam,
      period: shotFilterPeriod,
      playerKey: shotFilterPlayer,
    });
    return filtered.map(normalizeShotForChart) as ChartShot[];
  }, [scopedRawShots, shotFilterTeam, shotFilterPeriod, shotFilterPlayer]);

  const evalData = useMemo(
    () => buildTeamEvaluation(scopedSessions, teamTotals),
    [scopedSessions, teamTotals],
  );

  const madeCount = filteredShots.filter(s => s.made).length;
  const fgPct = filteredShots.length > 0 ? `${((madeCount / filteredShots.length) * 100).toFixed(1)}%` : '—';
  const selectedShot = selectedShotId ? filteredShots.find(s => s.id === selectedShotId) || null : null;

  const periodCount = activeSession ? Math.max(4, activeSession.quarters || 4) : 4;
  const sortedPlayers = useMemo(
    () => [...players].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))),
    [players],
  );
  const shotPlayerOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of scopedRawShots) {
      const key = s.player_id || s.player_name || '';
      if (!key) continue;
      const p = s.player_id ? players.find(pl => pl.id === s.player_id) : null;
      const label = p ? `${p.number ? `#${p.number} ` : ''}${p.name}` : (s.player_name || 'Player');
      map.set(key, label);
    }
    return [...map.entries()];
  }, [scopedRawShots, players]);

  if (loading) {
    return (
      <div className="loading">
        <div className="spinner" />
        <span>Loading scrimmages…</span>
      </div>
    );
  }

  const tabBtnCls = (active: boolean) =>
    `inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap border-b-2 px-4 py-2.5 text-[13px] transition-colors ${
      active ? 'border-brand font-semibold text-brand-light' : 'border-transparent font-medium text-slate-400 hover:text-slate-100'
    }`;

  return (
    <div className="mx-auto flex max-w-[1320px] flex-col gap-5">
      <section className="rounded-xl border border-border-subtle bg-surface p-4 sm:px-5 sm:py-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">SCRIMMAGE</span>
              {activeSession && (
                <span className="rounded border border-border-subtle bg-elevated px-1.5 py-0.5 text-[10px] font-semibold text-slate-300 uppercase">
                  {activeSession.session_type === 'internal' ? 'Internal Scrimmage' : 'Scrimmage'}
                </span>
              )}
              <span
                className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                  syncMode === 'cloud'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                }`}
              >
                {syncMode === 'cloud' ? 'Isolated Cloud DB' : 'Local Cache'}
              </span>
            </div>
            <h1 className="mt-0.5 text-lg font-extrabold tracking-tight text-white sm:text-xl">
              {activeSession ? `${activeSession.home_team} vs ${activeSession.away_team}` : 'Scrimmage Sessions'}
            </h1>
            {activeSession && (
              <div className="mt-1 text-xs text-slate-400">
                {(activeSession.date || '').slice(0, 10)}
                {' · '}
                {activeSession.category} · {formatGenderLabel(activeSession.gender)}
                {activeSession.years ? ` · ${activeSession.years}` : ''}
                {` · ${activeSession.quarters} × ${activeSession.quarter_minutes} min`}
                {activeSession.home_score != null && activeSession.away_score != null
                  ? ` · Score ${activeSession.home_score} – ${activeSession.away_score}`
                  : ' · Scheduled'}
                {activeSession.venue ? ` · ${activeSession.venue}` : ''}
              </div>
            )}
            {syncError && (
              <div className="mt-1.5 text-xs text-amber-300">{syncError}</div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {sessions.length > 0 && (
              <select
                className={`${SELECT_CLS} min-w-[200px]`}
                value={sessionId}
                onChange={e => handleSetSession(e.target.value)}
              >
                <option value="">All Scrimmages ({filteredSessions.length})</option>
                {filteredSessions.map(s => (
                  <option key={s.id} value={s.id}>
                    {(s.date || '').slice(0, 10)} · {s.home_team} vs {s.away_team}
                    {s.home_score != null && s.away_score != null ? ` (${s.home_score}-${s.away_score})` : ''}
                  </option>
                ))}
              </select>
            )}
            {activeSession && (
              <>
                <button
                  type="button"
                  onClick={() => { void handleOpenSessionModal(activeSession); }}
                  className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-md border border-border-subtle bg-elevated px-2.5 text-xs font-medium text-slate-200 hover:bg-slate-800 hover:text-white"
                  title="Edit session"
                >
                  <EditIcon size={13} />
                  <span>Edit</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteSession(activeSession)}
                  className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-md border border-border-subtle bg-elevated px-2.5 text-xs font-medium text-rose-300 hover:bg-rose-500/15"
                  title="Delete session"
                >
                  <TrashIcon size={13} />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => { void handleOpenScanner(Boolean(activeSession)); }}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-brand/40 bg-brand/15 px-3 text-xs font-semibold text-brand-light transition-colors hover:bg-brand/25"
            >
              <TargetIcon size={13} />
              <span>Scan Box Score</span>
            </button>
            <button
              type="button"
              onClick={() => { void handleOpenSessionModal(null); }}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-transparent bg-brand px-3 text-xs font-semibold text-white transition-colors hover:bg-blue-500"
            >
              <PlusIcon size={13} />
              <span>New Scrimmage</span>
            </button>
          </div>
        </div>

        {/* History Filter Row (shown when sessions exist) */}
        {sessions.length > 0 && !activeSession && (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border-subtle pt-3 text-xs">
            <span className="font-semibold tracking-wider text-slate-400 uppercase">Filter</span>
            <select className={`${SELECT_CLS} h-8`} value={filterCategory} onChange={e => setFilterCategory(e.target.value)}>
              <option value="">All Categories</option>
              {BSM_LEVELS.map(level => (
                <option key={level} value={level}>{level}</option>
              ))}
            </select>
            <select className={`${SELECT_CLS} h-8`} value={filterGender} onChange={e => setFilterGender(e.target.value)}>
              <option value="">All Genders</option>
              {BSM_GENDERS.map(g => (
                <option key={g} value={g}>{formatGenderLabel(g)}</option>
              ))}
            </select>
            <select className={`${SELECT_CLS} h-8`} value={filterYear} onChange={e => setFilterYear(e.target.value)}>
              <option value="">All Years</option>
              {availableYears.map(y => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
            <select className={`${SELECT_CLS} h-8`} value={filterType} onChange={e => setFilterType(e.target.value)}>
              <option value="">All Types</option>
              <option value="scrimmage">Scrimmage</option>
              <option value="internal">Internal Scrimmage</option>
            </select>
          </div>
        )}

        <div className="mt-3 flex gap-1 overflow-x-auto border-t border-border-subtle pt-1">
          <button type="button" className={tabBtnCls(tab === 'boxscore')} onClick={() => handleSetTab('boxscore')}>
            <TargetIcon size={13} />
            <span>Box Score &amp; Shooting Chart</span>
          </button>
          <button type="button" className={tabBtnCls(tab === 'evaluation')} onClick={() => handleSetTab('evaluation')}>
            <StatsIcon size={13} />
            <span>Team Evaluation</span>
          </button>
          <button type="button" className={tabBtnCls(tab === 'top3')} onClick={() => handleSetTab('top3')}>
            <TrophyIcon size={13} />
            <span>Top 3 Performance</span>
          </button>
        </div>
      </section>

      {scanOpen && (
        <ScrimmageScanPanel
          existingSession={activeSession}
          players={players}
          defaultHomeTeam={scanDefaultTeam}
          onCancel={() => setScanOpen(false)}
          onError={msg => pushToast(msg, 'error')}
          onSaved={(savedSession, savedStats) => {
            setSessions(prev => {
              const rest = prev.filter(s => s.id !== savedSession.id);
              return [savedSession, ...rest].sort(
                (a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime(),
              );
            });
            setStats(prev => {
              const touchedSides = new Set(savedStats.map(r => r.team_side || 'home'));
              const rest = prev.filter(
                r => !(r.session_id === savedSession.id && touchedSides.has(r.team_side || 'home')),
              );
              return [...rest, ...savedStats];
            });
            state.scrimmageMatchId = savedSession.id;
            setSessionId(savedSession.id);
            setScanOpen(false);
            handleSetTab('boxscore');
            pushToast('Scanned box score saved to scrimmage database', 'success');
          }}
        />
      )}

      {sessions.length === 0 ? (
        scanOpen ? null : (
        <section className="rounded-2xl border border-border-subtle bg-surface px-6 py-12 text-center">
          <div className="mx-auto mb-3 inline-flex h-12 w-12 items-center justify-center rounded-xl border border-border-subtle bg-elevated text-brand-light">
            <CourtIcon size={24} />
          </div>
          <h2 className="m-0 text-base font-extrabold text-white">No Scrimmage Sessions Yet</h2>
          <div className="mx-auto mt-1.5 max-w-[460px] text-xs text-slate-400">
            Create your first isolated scrimmage session to track Box Score, Shooting Chart, Team Evaluation, and Top 3 Performance without affecting official match records.
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => { void handleOpenScanner(false); }}
              className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-brand/40 bg-brand/15 px-3.5 py-2 text-sm font-medium text-brand-light transition-colors hover:bg-brand/25"
            >
              <TargetIcon size={14} />
              <span>Scan Box Score</span>
            </button>
            <button
              type="button"
              onClick={() => { void handleOpenSessionModal(null); }}
              className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-transparent bg-brand px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500"
            >
              <PlusIcon size={14} />
              <span>Create Scrimmage</span>
            </button>
          </div>
        </section>
        )
      ) : tab === 'evaluation' ? (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-400">Evaluating stats for:</span>
            <div className="inline-flex rounded-lg border border-border-subtle bg-elevated p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setTeamSide('home')}
                className={`cursor-pointer rounded-md px-3 py-1 font-semibold transition ${
                  teamSide === 'home' ? 'bg-brand text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {activeSession ? activeSession.home_team : 'Home Side'}
              </button>
              <button
                type="button"
                onClick={() => setTeamSide('away')}
                className={`cursor-pointer rounded-md px-3 py-1 font-semibold transition ${
                  teamSide === 'away' ? 'bg-brand text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {activeSession ? activeSession.away_team : 'Away Side'}
              </button>
            </div>
          </div>

          <section className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
            <div className="rounded-xl border border-border-subtle bg-card px-4 py-3.5">
              <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">Record</div>
              <div className="mt-1.5 font-mono text-2xl font-extrabold text-emerald-400 tabular-nums">
                {evalData.hasRecordedScore
                  ? `${evalData.wins}–${evalData.losses}${evalData.ties ? `–${evalData.ties}` : ''}`
                  : '—'}
              </div>
              <div className="mt-1 text-xs text-slate-400">{evalData.gp} scrimmage{evalData.gp === 1 ? '' : 's'}</div>
            </div>
            <div className="rounded-xl border border-border-subtle bg-card px-4 py-3.5">
              <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">OFF / DEF RTG</div>
              <div className="mt-1.5 font-mono text-2xl font-extrabold text-brand-light tabular-nums">
                {fmtNum(evalData.offRtg)} / {fmtNum(evalData.defRtg)}
              </div>
              <div className="mt-1 text-xs text-slate-400">
                NET: {evalData.netRtg != null ? `${evalData.netRtg >= 0 ? '+' : ''}${evalData.netRtg.toFixed(1)}` : '—'}
              </div>
            </div>
            <div className="rounded-xl border border-border-subtle bg-card px-4 py-3.5">
              <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">eFG% / TS%</div>
              <div className="mt-1.5 font-mono text-2xl font-extrabold text-amber-court tabular-nums">
                {evalData.efgPct != null ? `${evalData.efgPct.toFixed(1)}%` : '—'} / {evalData.tsPct != null ? `${evalData.tsPct.toFixed(1)}%` : '—'}
              </div>
              <div className="mt-1 text-xs text-slate-400">FG {evalData.fgPct} · 3PT {evalData.p3Pct}</div>
            </div>
            <div className="rounded-xl border border-border-subtle bg-card px-4 py-3.5">
              <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">AST/TO · TOV%</div>
              <div className="mt-1.5 font-mono text-2xl font-extrabold text-slate-100 tabular-nums">
                {fmtNum(evalData.astTo, 2)} · {evalData.tovPct != null ? `${evalData.tovPct.toFixed(1)}%` : '—'}
              </div>
              <div className="mt-1 text-xs text-slate-400">{teamTotals.ast} AST · {teamTotals.tov} TOV</div>
            </div>
          </section>

          <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
              <div className="mb-3 text-xs font-extrabold tracking-wider text-slate-200 uppercase">Shooting Splits &amp; Board Work</div>
              <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
                {[
                  { label: '2PT', value: evalData.p2Pct, sub: `${teamTotals.pm2}/${teamTotals.pa2}` },
                  { label: '3PT', value: evalData.p3Pct, sub: `${teamTotals.pm3}/${teamTotals.pa3}` },
                  { label: 'FT', value: evalData.ftPct, sub: `${teamTotals.ftm}/${teamTotals.fta}` },
                  { label: 'Rebounds', value: String(teamTotals.trb), sub: `${teamTotals.orb} O / ${teamTotals.drb} D` },
                  { label: 'Defense', value: String(teamTotals.stl + teamTotals.blk), sub: `${teamTotals.stl} STL / ${teamTotals.blk} BLK` },
                  { label: 'Fouls', value: String(teamTotals.pf), sub: `Est. Poss: ${fmtNum(evalData.poss, 1)}` },
                ].map(item => (
                  <div key={item.label} className="rounded-lg border border-border-subtle bg-elevated p-3">
                    <div className="text-slate-400">{item.label}</div>
                    <div className="mt-1 font-mono text-base font-bold text-slate-100">{item.value}</div>
                    <div className="text-slate-400">{item.sub}</div>
                  </div>
                ))}
              </div>
              {filteredShots.length > 0 && <LegacyZoneBreakdownBridge shots={filteredShots} />}
            </div>

            <div className="flex flex-col gap-4 rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
              <div>
                <div className="mb-2.5 text-xs font-extrabold tracking-wider text-slate-200 uppercase">Automated Coaching Takeaways</div>
                {evalData.insights.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-border-subtle bg-elevated/40 px-3 py-4 text-xs text-slate-400">
                    Record box score stats to generate automatic team evaluation notes.
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {evalData.insights.map((ins: { tone: string; text: string }, idx: number) => (
                      <div
                        key={idx}
                        className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                          ins.tone === 'positive'
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                            : ins.tone === 'warn'
                              ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                              : 'border-border-subtle bg-elevated text-slate-300'
                        }`}
                      >
                        <span className="mt-0.5 shrink-0">
                          {ins.tone === 'positive' ? <CheckIcon size={13} /> : <AlertIcon size={13} />}
                        </span>
                        <span>{ins.text}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {activeSession && (
                <div className="border-t border-border-subtle pt-3">
                  <div className="mb-2 flex items-center justify-between">
                    <label htmlFor="scr-eval-notes" className="text-xs font-extrabold tracking-wider text-slate-200 uppercase">Coach Notes</label>
                    <button
                      type="button"
                      onClick={() => { void handleSaveNotes(); }}
                      className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md bg-brand px-2.5 text-[11px] font-semibold text-white hover:bg-blue-500"
                    >
                      <SaveIcon size={12} />
                      <span>Save Notes</span>
                    </button>
                  </div>
                  <textarea
                    id="scr-eval-notes"
                    className="min-h-[110px] w-full resize-y rounded-[7px] border border-border-subtle bg-elevated px-3 py-2 font-sans text-xs text-slate-100 outline-none focus:border-brand"
                    placeholder="Write key takeaways, defensive coverages, rotation notes, and next-practice drills…"
                    value={evalNotes}
                    onChange={e => setEvalNotes(e.target.value)}
                  />
                </div>
              )}
            </div>
          </section>
        </div>
      ) : tab === 'top3' ? (
        <section className="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
            <span className="inline-flex items-center gap-2 text-sm font-extrabold text-white">
              <TrophyIcon size={16} /> Top 3 Performance
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-border-subtle bg-elevated p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setTeamSide('home')}
                  className={`cursor-pointer rounded-md px-2.5 py-1 font-semibold transition ${
                    teamSide === 'home' ? 'bg-brand text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {activeSession ? activeSession.home_team : 'Home'}
                </button>
                <button
                  type="button"
                  onClick={() => setTeamSide('away')}
                  className={`cursor-pointer rounded-md px-2.5 py-1 font-semibold transition ${
                    teamSide === 'away' ? 'bg-brand text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {activeSession ? activeSession.away_team : 'Away'}
                </button>
              </div>
              <div className="inline-flex rounded-lg border border-border-subtle bg-elevated p-0.5">
                {(['total', 'average'] as const).map(mode => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => handleSetMetric(mode)}
                    className={`cursor-pointer rounded-md px-3 py-1 text-xs font-semibold transition ${
                      metric === mode ? 'bg-brand text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {mode === 'total' ? 'Total' : 'Per Game'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {playerRows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border-subtle bg-elevated/40 px-5 py-10 text-center text-xs text-slate-400">
              Add player stats in the Box Score tab to rank Top 3 performers.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {buildTop3Rankings(playerRows, metric).map((group: {
                key: string;
                label: string;
                accent: string;
                leaders: Array<{ rank: number; name: string; display: string }>;
              }) => (
                <div key={group.key} className="rounded-xl border border-border-subtle bg-card p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <span className={`text-xs font-extrabold tracking-wider uppercase ${group.accent}`}>{group.label}</span>
                    <span className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                      {group.key === 'tov' ? 'Fewest' : (metric === 'average' ? 'Per Game' : 'Total')}
                    </span>
                  </div>
                  <div className="flex flex-col gap-2">
                    {group.leaders.length === 0 ? (
                      <div className="text-xs text-slate-500">No qualifying data</div>
                    ) : (
                      group.leaders.map(leader => (
                        <div key={`${group.key}-${leader.rank}`} className="flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-elevated px-3 py-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold ${
                                leader.rank === 1 ? 'bg-amber-500/20 text-amber-court' : 'bg-slate-700/60 text-slate-300'
                              }`}
                            >
                              {leader.rank}
                            </span>
                            <span className="truncate text-xs font-semibold text-slate-100">{leader.name}</span>
                          </div>
                          <span className={`font-mono text-sm font-extrabold tabular-nums ${group.accent}`}>{leader.display}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : (
        <div className="flex flex-col gap-5">
          {/* Session History Cards when viewing All Scrimmages */}
          {!activeSession && filteredSessions.length > 0 && (
            <section className="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-sm font-extrabold text-white">Session History</span>
                <span className="text-xs text-slate-400">{filteredSessions.length} session{filteredSessions.length === 1 ? '' : 's'}</span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {filteredSessions.map(s => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => handleSetSession(s.id)}
                    className="flex cursor-pointer flex-col gap-2 rounded-xl border border-border-subtle bg-card p-3.5 text-left transition hover:border-brand/60 hover:bg-elevated/60"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span>{(s.date || '').slice(0, 10)}</span>
                      <span className="rounded border border-border-subtle bg-elevated px-1.5 py-0.5 font-semibold uppercase">
                        {s.session_type === 'internal' ? 'Internal' : 'Scrimmage'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-bold text-white">{s.home_team} vs {s.away_team}</span>
                      <span className="shrink-0 font-mono text-sm font-extrabold text-emerald-400 tabular-nums">
                        {s.home_score != null && s.away_score != null ? `${s.home_score}–${s.away_score}` : '—'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                      <span>{s.category}</span>
                      <span>·</span>
                      <span>{formatGenderLabel(s.gender)}</span>
                      <span>·</span>
                      <span>{s.quarters} × {s.quarter_minutes}m</span>
                      {s.source === 'scan' && (
                        <span className="rounded border border-brand/30 bg-brand/10 px-1.5 py-0.5 font-semibold text-brand-light">Scan</span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Box Score Section: Inline Editor for single session, Aggregated Table for All */}
          <section className="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-2 text-sm font-extrabold text-white">
                  <StatsIcon size={16} /> Scrimmage Box Score
                </span>
                <span className="rounded-md border border-border-subtle bg-elevated px-2 py-0.5 font-mono text-xs text-slate-300">
                  {teamTotals.pts} PTS · {teamTotals.trb} REB · {teamTotals.ast} AST
                </span>
              </div>
              {!activeSession && (
                <div className="inline-flex rounded-lg border border-border-subtle bg-elevated p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setTeamSide('home')}
                    className={`cursor-pointer rounded-md px-2.5 py-1 font-semibold transition ${
                      teamSide === 'home' ? 'bg-brand text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Home Side
                  </button>
                  <button
                    type="button"
                    onClick={() => setTeamSide('away')}
                    className={`cursor-pointer rounded-md px-2.5 py-1 font-semibold transition ${
                      teamSide === 'away' ? 'bg-brand text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Away Side
                  </button>
                </div>
              )}
            </div>

            {activeSession ? (
              <ScrimmageBoxScoreGrid
                session={activeSession}
                teamSide={teamSide}
                stats={stats}
                players={players}
                onSideChange={setTeamSide}
                onSyncScore={handleSyncScore}
                onError={msg => pushToast(msg, 'error')}
                onSaved={(side, savedRows) => {
                  setStats(prev => [
                    ...prev.filter(r => !(r.session_id === activeSession.id && (r.team_side || 'home') === side)),
                    ...savedRows,
                  ]);
                  pushToast('Box score saved', 'success');
                }}
              />
            ) : playerRows.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border-subtle bg-elevated/40 px-5 py-8 text-center text-xs text-slate-400">
                Select a session card above to enter or edit player stats.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-border-subtle">
                <table className="w-full border-collapse text-left text-[13px]">
                  <thead className="bg-elevated text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                    <tr>
                      <th className="px-3 py-2.5">Player</th>
                      <th className="px-2.5 py-2.5 text-right">GP</th>
                      <th className="px-2.5 py-2.5 text-right">PTS</th>
                      <th className="px-2.5 py-2.5 text-right">2PT</th>
                      <th className="px-2.5 py-2.5 text-right">3PT</th>
                      <th className="px-2.5 py-2.5 text-right">FT</th>
                      <th className="px-2.5 py-2.5 text-right">FG%</th>
                      <th className="px-2.5 py-2.5 text-right">REB</th>
                      <th className="px-2.5 py-2.5 text-right">AST</th>
                      <th className="px-2.5 py-2.5 text-right">STL</th>
                      <th className="px-2.5 py-2.5 text-right">BLK</th>
                      <th className="px-2.5 py-2.5 text-right">TO</th>
                      <th className="px-2.5 py-2.5 text-right">PF</th>
                      <th className="px-2.5 py-2.5 text-right">EFF</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle tabular-nums">
                    {playerRows.map(p => (
                      <tr key={p.playerId} className="hover:bg-elevated/50">
                        <td className="px-3 py-2.5 font-semibold whitespace-nowrap text-slate-100">
                          {p.number ? <span className="mr-1.5 font-mono text-xs text-slate-400">#{p.number}</span> : null}
                          {p.name}
                          {p.isGuest && (
                            <span className="ml-1.5 rounded border border-border-subtle bg-elevated px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
                              Guest
                            </span>
                          )}
                        </td>
                        <td className="px-2.5 py-2.5 text-right text-slate-400">{p.gp}</td>
                        <td className="px-2.5 py-2.5 text-right font-bold text-emerald-400">{p.pts}</td>
                        <td className="px-2.5 py-2.5 text-right text-slate-300">{p.pm2}/{p.pa2}</td>
                        <td className="px-2.5 py-2.5 text-right text-slate-300">{p.pm3}/{p.pa3}</td>
                        <td className="px-2.5 py-2.5 text-right text-slate-300">{p.ftm}/{p.fta}</td>
                        <td className="px-2.5 py-2.5 text-right text-blue-400">{p.fgPct}</td>
                        <td className="px-2.5 py-2.5 text-right text-slate-200">{p.trb}</td>
                        <td className="px-2.5 py-2.5 text-right text-slate-200">{p.ast}</td>
                        <td className="px-2.5 py-2.5 text-right text-slate-300">{p.stl}</td>
                        <td className="px-2.5 py-2.5 text-right text-slate-300">{p.blk}</td>
                        <td className="px-2.5 py-2.5 text-right text-rose-400">{p.tov}</td>
                        <td className="px-2.5 py-2.5 text-right text-slate-400">{p.pf}</td>
                        <td className="px-2.5 py-2.5 text-right font-semibold text-brand-light">{p.effTotal}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Shooting Chart Section with Team/Period/Player filters */}
          <section className="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-2 text-sm font-extrabold text-white">
                  <TargetIcon size={16} /> Shooting Chart
                </span>
                <span className="rounded-md border border-border-subtle bg-elevated px-2 py-0.5 font-mono text-xs text-slate-300">
                  {madeCount}/{filteredShots.length} ({fgPct})
                </span>
              </div>
              <div className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-elevated p-1">
                {(['dots', 'heatmap'] as const).map(mode => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setShotViewMode(mode)}
                    className={`inline-flex cursor-pointer items-center rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                      shotViewMode === mode ? 'bg-brand text-white' : 'bg-elevated text-slate-300 hover:bg-card hover:text-white'
                    }`}
                  >
                    {mode === 'dots' ? 'Dots · Full Court' : 'Heatmap · Half Court'}
                  </button>
                ))}
              </div>
            </div>

            {/* Shot Filter Bar */}
            <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-border-subtle bg-elevated/40 p-2.5 text-xs">
              <span className="font-bold tracking-wider text-slate-400 uppercase">Filter Shots</span>
              <select
                className={`${SELECT_CLS} h-8`}
                value={shotFilterTeam}
                onChange={e => setShotFilterTeam(e.target.value as 'all' | ScrimmageTeamSide)}
              >
                <option value="home">{activeSession ? activeSession.home_team : 'Home Team'}</option>
                <option value="away">{activeSession ? activeSession.away_team : 'Away Team'}</option>
                <option value="all">Both Teams</option>
              </select>
              <select
                className={`${SELECT_CLS} h-8`}
                value={shotFilterPeriod}
                onChange={e => setShotFilterPeriod(e.target.value)}
              >
                <option value="">All Periods</option>
                {Array.from({ length: periodCount }, (_, i) => i + 1).map(q => (
                  <option key={q} value={String(q)}>Q{q}</option>
                ))}
              </select>
              <select
                className={`${SELECT_CLS} h-8 min-w-[140px]`}
                value={shotFilterPlayer}
                onChange={e => setShotFilterPlayer(e.target.value)}
              >
                <option value="">All Players</option>
                {shotPlayerOptions.map(([key, label]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
              </select>
            </div>

            {activeSession ? (
              <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-border-subtle bg-elevated/60 p-2.5">
                <span className="mr-1 text-[11px] font-bold tracking-wider text-slate-400 uppercase">Log Shot</span>
                <select className={`${SELECT_CLS} h-8`} value={logTeam} onChange={e => setLogTeam(e.target.value as ScrimmageTeamSide)}>
                  <option value="home">{activeSession.home_team}</option>
                  <option value="away">{activeSession.away_team}</option>
                </select>
                <select className={`${SELECT_CLS} h-8`} value={logResult} onChange={e => setLogResult(e.target.value as 'made' | 'missed')}>
                  <option value="made">Made</option>
                  <option value="missed">Missed</option>
                </select>
                <select className={`${SELECT_CLS} h-8`} value={logPeriod} onChange={e => setLogPeriod(Number(e.target.value) || 1)}>
                  {Array.from({ length: periodCount }, (_, i) => i + 1).map(q => (
                    <option key={q} value={q}>Q{q}</option>
                  ))}
                </select>
                <select className={`${SELECT_CLS} h-8 min-w-[140px]`} value={logPlayerId} onChange={e => setLogPlayerId(e.target.value)}>
                  <option value="">No Player</option>
                  {sortedPlayers.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.number ? `#${p.number} ` : ''}{p.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => { void handleUndoShot(); }}
                  className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-border-subtle bg-card px-2.5 text-xs font-semibold text-slate-200 hover:text-white"
                >
                  <ResetIcon size={12} />
                  <span>Undo</span>
                </button>
                <button
                  type="button"
                  onClick={() => { void handleClearShots(); }}
                  className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-border-subtle bg-card px-2.5 text-xs font-semibold text-rose-300 hover:text-rose-200"
                >
                  <TrashIcon size={12} />
                  <span>Clear</span>
                </button>
              </div>
            ) : (
              <div className="mb-3 text-xs text-slate-400">
                Select a specific scrimmage session above to click the court and log shots.
              </div>
            )}

            {selectedShot && (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-brand/40 bg-brand/10 px-3 py-2 text-xs">
                <span className="text-slate-200">
                  <strong>{selectedShot.team_side === 'home' ? (activeSession?.home_team || 'Home') : (activeSession?.away_team || 'Away')}</strong>
                  {' · '}Q{selectedShot.period}
                  {' · '}{selectedShot.made ? 'Made' : 'Missed'}
                  {selectedShot.player_name ? ` · ${selectedShot.player_name}` : ''}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => { void handleDeleteSelectedShot(selectedShot.id); }}
                    className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/15 px-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/25"
                  >
                    <TrashIcon size={11} /> Delete Shot
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedShotId('')}
                    className="cursor-pointer rounded-md px-2 py-1 text-slate-400 hover:text-white"
                  >
                    Close
                  </button>
                </div>
              </div>
            )}

            {shotViewMode === 'dots' ? (
              <>
                <div className="relative aspect-[28/15] w-full overflow-hidden rounded-xl border border-border-subtle bg-elevated">
                  <svg
                    className={`block h-full w-full ${activeSession ? 'cursor-crosshair' : ''}`}
                    viewBox="0 0 2800 1500"
                    preserveAspectRatio="xMidYMid meet"
                    onClick={e => { void handleCourtClick(e); }}
                  >
                    <rect x="0" y="0" width="2800" height="1500" fill="#0f1115" />
                    <rect x="1" y="1" width="2798" height="1498" fill="none" stroke="#334155" strokeWidth="5" />
                    <line x1="1400" y1="0" x2="1400" y2="1500" stroke="#334155" strokeWidth="5" />
                    <circle cx="1400" cy="750" r="180" fill="none" stroke="#334155" strokeWidth="5" />
                    <rect x="0" y="505" width="580" height="490" fill="rgba(59,130,246,0.06)" stroke="#334155" strokeWidth="5" />
                    <path d="M 580 570 A 180 180 0 0 1 580 930" fill="none" stroke="#334155" strokeWidth="5" />
                    <path d="M 580 570 A 180 180 0 0 0 580 930" fill="none" stroke="#334155" strokeWidth="5" strokeDasharray="24 24" />
                    <path d="M 0 90 L 299 90 A 675 675 0 0 1 299 1410 L 0 1410" fill="none" stroke="#475569" strokeWidth="5" />
                    <path d="M 120 625 L 157.5 625 A 125 125 0 0 1 157.5 875 L 120 875" fill="none" stroke="#334155" strokeWidth="4" />
                    <line x1="120" y1="660" x2="120" y2="840" stroke="#94a3b8" strokeWidth="8" />
                    <circle cx="157.5" cy="750" r="22.5" fill="none" stroke="#f59e0b" strokeWidth="7" />
                    <rect x="2220" y="505" width="580" height="490" fill="rgba(239,68,68,0.06)" stroke="#334155" strokeWidth="5" />
                    <path d="M 2220 570 A 180 180 0 0 0 2220 930" fill="none" stroke="#334155" strokeWidth="5" />
                    <path d="M 2220 570 A 180 180 0 0 1 2220 930" fill="none" stroke="#334155" strokeWidth="5" strokeDasharray="24 24" />
                    <path d="M 2800 90 L 2501 90 A 675 675 0 0 0 2501 1410 L 2800 1410" fill="none" stroke="#475569" strokeWidth="5" />
                    <path d="M 2680 625 L 2642.5 625 A 125 125 0 0 0 2642.5 875 L 2680 875" fill="none" stroke="#334155" strokeWidth="4" />
                    <line x1="2680" y1="660" x2="2680" y2="840" stroke="#94a3b8" strokeWidth="8" />
                    <circle cx="2642.5" cy="750" r="22.5" fill="none" stroke="#f59e0b" strokeWidth="7" />
                  </svg>
                  <div className="pointer-events-none absolute inset-0">
                    {filteredShots.map(s => {
                      const isHome = s.team_side !== 'away';
                      const isSelected = s.id === selectedShotId;
                      const color = isHome
                        ? (s.made ? '#10b981' : '#ef4444')
                        : (s.made ? '#3b82f6' : '#f59e0b');
                      const tip = `${isHome ? 'Home' : 'Away'} · Q${s.period || 1} · ${s.made ? 'Made' : 'Missed'}${s.player_name ? ` · ${s.player_name}` : ''}`;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          title={tip}
                          aria-label={tip}
                          onClick={ev => {
                            ev.stopPropagation();
                            setSelectedShotId(s.id);
                          }}
                          className={`pointer-events-auto absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-full border-2 transition ${
                            isSelected ? 'scale-125 border-white ring-2 ring-brand' : 'border-[#0f1115]'
                          }`}
                          style={{ left: `${s.left}%`, top: `${s.top}%`, backgroundColor: color }}
                        />
                      );
                    })}
                  </div>
                </div>
                <div className="mt-2.5 flex flex-wrap items-center justify-center gap-4 text-[11px] text-slate-400">
                  <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />Home Made</span>
                  <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-red-500" />Home Missed</span>
                  <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-blue-500" />Away Made</span>
                  <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-amber-court" />Away Missed</span>
                </div>
              </>
            ) : filteredShots.length > 0 ? (
              <LegacyHeatmapBridge shots={filteredShots} />
            ) : (
              <div className="rounded-xl border border-dashed border-border-subtle bg-elevated/40 px-5 py-9 text-center text-xs text-slate-400">
                No shots match the selected filters. Log shots in Dots mode to generate the half-court heatmap.
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
