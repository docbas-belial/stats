import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { state } from '@/js/shared/config/state.js';
import { getSetting, now, txGet, txGetAll, txPut } from '@/js/shared/db/index.js';
import { buildHexHeatmapMarkup, buildZoneBreakdownHtml } from '@/js/features/stats/shot-heatmap.js';
import {
  aggregateScrimmagePlayers,
  buildTeamEvaluation,
  buildTop3Rankings,
  filterScrimmageMatches,
  getCombinedScrimmageShots,
  getScrimmageShots,
  saveScrimmageShots,
  sumScrimmageStats,
} from '@/js/features/scrimmage/data.js';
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
import type { Match, Player, PlayerMatchStat } from '@/types';
import { NewScrimmageForm, PlayerStatForm } from './ScrimmageModals';

type ScrimmageTab = 'boxscore' | 'evaluation' | 'top3';
type ShotMode = 'dots' | 'heatmap';

interface ScrimmageShot {
  id: string;
  left: number;
  top: number;
  made: boolean;
  team: 'home' | 'away';
  period: number;
  playerName: string;
}

const SELECT_CLS =
  'h-9 rounded-[7px] border border-border-subtle bg-elevated px-2.5 text-xs text-slate-100 outline-none focus:border-brand';

function fmtNum(val: number | null | undefined, digits = 1) {
  return val == null || !Number.isFinite(val) ? '—' : val.toFixed(digits);
}

/** Temporary bridge for legacy shot-heatmap HTML until Stage 4 migrates it to React. */
function LegacyHeatmapBridge({ shots }: { shots: ScrimmageShot[] }) {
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
function LegacyZoneBreakdownBridge({ shots }: { shots: ScrimmageShot[] }) {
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
  const [matches, setMatches] = useState<Match[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  const [pmsList, setPmsList] = useState<PlayerMatchStat[]>([]);
  const [shotsVersion, setShotsVersion] = useState(0);

  const [tab, setTab] = useState<ScrimmageTab>(() => (
    ['boxscore', 'evaluation', 'top3'].includes(state.scrimmageTab) ? (state.scrimmageTab as ScrimmageTab) : 'boxscore'
  ));
  const [matchId, setMatchId] = useState<string>(() => state.scrimmageMatchId || '');
  const [metric, setMetric] = useState<'total' | 'average'>(() => (
    state.scrimmageMetric === 'average' ? 'average' : 'total'
  ));

  const [shotViewMode, setShotViewMode] = useState<ShotMode>('dots');
  const [shotTeam, setShotTeam] = useState<'home' | 'away'>('home');
  const [shotResult, setShotResult] = useState<'made' | 'missed'>('made');
  const [shotQuarter, setShotQuarter] = useState<number>(1);
  const [shotPlayer, setShotPlayer] = useState<string>('');
  const [evalNotes, setEvalNotes] = useState<string>('');

  const loadData = useCallback(async () => {
    try {
      const [allMatches, allPlayers, allPms] = await Promise.all([
        txGetAll('matches') as Promise<Match[]>,
        txGetAll('players') as Promise<Player[]>,
        txGetAll('player_match_stats') as Promise<PlayerMatchStat[]>,
      ]);
      const scrims = filterScrimmageMatches(allMatches) as Match[];
      setMatches(scrims);
      setPlayers(allPlayers);
      setPmsList(allPms);
      setMatchId(prev => {
        const valid = prev && scrims.some(m => m.id === prev) ? prev : '';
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

  const activeMatch = matchId ? matches.find(m => m.id === matchId) || null : null;

  useEffect(() => {
    setEvalNotes(activeMatch?.notes || '');
  }, [activeMatch?.id, activeMatch?.notes]);

  const handleSetTab = (next: ScrimmageTab) => {
    state.scrimmageTab = next;
    setTab(next);
  };

  const handleSetMatch = (next: string) => {
    state.scrimmageMatchId = next;
    setMatchId(next);
  };

  const handleSetMetric = (next: 'total' | 'average') => {
    state.scrimmageMetric = next;
    setMetric(next);
  };

  const handleOpenNewScrimmage = async () => {
    const teamName = String((await getSetting('team_name')) || 'My Team');
    openModal({
      title: 'New Scrimmage Session',
      hideFooter: true,
      content: (
        <NewScrimmageForm
          teamName={teamName}
          onCancel={closeModal}
          onError={msg => pushToast(msg, 'error')}
          onCreated={async (newId) => {
            state.scrimmageMatchId = newId;
            setMatchId(newId);
            closeModal();
            pushToast('Scrimmage session created', 'success');
            await loadData();
          }}
        />
      ),
    });
  };

  const handleOpenPlayerStatModal = async (targetMatchId: string, playerId: string | null = null) => {
    if (!targetMatchId) {
      pushToast('Select a specific scrimmage session first', 'info');
      return;
    }
    const existingStats = (await txGetAll('player_match_stats', 'match_id', targetMatchId)) as PlayerMatchStat[];
    openModal({
      title: playerId ? 'Edit Player Scrimmage Stats' : 'Add Player Stats',
      hideFooter: true,
      content: (
        <PlayerStatForm
          matchId={targetMatchId}
          players={players}
          existingStats={existingStats}
          initialPlayerId={playerId}
          onCancel={closeModal}
          onError={msg => pushToast(msg, 'error')}
          onSaved={async () => {
            closeModal();
            pushToast('Player stats saved', 'success');
            await loadData();
          }}
        />
      ),
    });
  };

  const handleSaveNotes = async () => {
    if (!activeMatch) return;
    const rec = await txGet('matches', activeMatch.id);
    if (!rec) return;
    await txPut('matches', { ...rec, notes: evalNotes, updated_at: now() });
    pushToast('Evaluation notes saved', 'success');
    await loadData();
  };

  const handleCourtClick = (event: MouseEvent<SVGSVGElement>) => {
    if (!matchId) {
      pushToast('Select a specific scrimmage session to log shots', 'info');
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const left = Math.max(0, Math.min(100, ((event.clientX - rect.left) / Math.max(rect.width, 1)) * 100));
    const top = Math.max(0, Math.min(100, ((event.clientY - rect.top) / Math.max(rect.height, 1)) * 100));
    const current = getScrimmageShots(matchId) as ScrimmageShot[];
    current.push({
      id: `ss_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      left: Number(left.toFixed(2)),
      top: Number(top.toFixed(2)),
      made: shotResult === 'made',
      team: shotTeam,
      period: shotQuarter,
      playerName: shotPlayer,
    });
    saveScrimmageShots(matchId, current);
    setShotsVersion(v => v + 1);
  };

  const handleUndoShot = () => {
    if (!matchId) return;
    const current = getScrimmageShots(matchId) as ScrimmageShot[];
    if (!current.length) return;
    current.pop();
    saveScrimmageShots(matchId, current);
    setShotsVersion(v => v + 1);
  };

  const handleClearShots = () => {
    if (!matchId) return;
    saveScrimmageShots(matchId, []);
    setShotsVersion(v => v + 1);
    pushToast('Scrimmage shots cleared', 'info');
  };

  if (loading) {
    return (
      <div className="loading">
        <div className="spinner" />
        <span>Loading scrimmages…</span>
      </div>
    );
  }

  const scopedMatches = activeMatch ? [activeMatch] : matches;
  const scopedIds = new Set(scopedMatches.map(m => m.id));
  const scopedStats = pmsList.filter(r => scopedIds.has(r.match_id));
  const teamTotals = sumScrimmageStats(scopedStats);
  const playerRows = aggregateScrimmagePlayers(scopedMatches, pmsList, players);
  // Read shots whenever shotsVersion or match selection changes
  void shotsVersion;
  const shots = getCombinedScrimmageShots(matches, matchId) as ScrimmageShot[];
  const evalData = buildTeamEvaluation(scopedMatches, teamTotals);
  const madeCount = shots.filter(s => s.made).length;
  const fgPct = shots.length > 0 ? `${((madeCount / shots.length) * 100).toFixed(1)}%` : '—';

  const tabBtnCls = (active: boolean) =>
    `inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap border-b-2 px-4 py-2.5 text-[13px] transition-colors ${
      active ? 'border-brand font-semibold text-brand-light' : 'border-transparent font-medium text-slate-400 hover:text-slate-100'
    }`;

  return (
    <div className="mx-auto flex max-w-[1320px] flex-col gap-5">
      <section className="rounded-xl border border-border-subtle bg-surface p-4 sm:px-5 sm:py-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">SCRIMMAGE</div>
            <h1 className="mt-0.5 text-lg font-extrabold tracking-tight text-white sm:text-xl">
              {activeMatch ? `${activeMatch.home_team || 'Team'} vs ${activeMatch.opponent}` : 'Scrimmage Sessions'}
            </h1>
            {activeMatch && (
              <div className="mt-1 text-xs text-slate-400">
                {(activeMatch.date || '').slice(0, 10)} · Score {activeMatch.home_score ?? 0} – {activeMatch.away_score ?? 0}
                {activeMatch.venue ? ` · ${activeMatch.venue}` : ''}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {matches.length > 0 && (
              <select
                className={`${SELECT_CLS} min-w-[200px]`}
                value={matchId}
                onChange={e => handleSetMatch(e.target.value)}
              >
                <option value="">All Scrimmages ({matches.length})</option>
                {matches.map(m => (
                  <option key={m.id} value={m.id}>
                    {(m.date || '').slice(0, 10)} · vs {m.opponent} ({m.home_score ?? 0}-{m.away_score ?? 0})
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => { void handleOpenNewScrimmage(); }}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-transparent bg-brand px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-500"
            >
              <PlusIcon size={13} />
              <span>New Scrimmage</span>
            </button>
          </div>
        </div>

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

      {matches.length === 0 ? (
        <section className="rounded-2xl border border-border-subtle bg-surface px-6 py-12 text-center">
          <div className="mx-auto mb-3 inline-flex h-12 w-12 items-center justify-center rounded-xl border border-border-subtle bg-elevated text-brand-light">
            <CourtIcon size={24} />
          </div>
          <h2 className="m-0 text-base font-extrabold text-white">No Scrimmage Sessions Yet</h2>
          <div className="mx-auto mt-1.5 max-w-[440px] text-xs text-slate-400">
            Create your first scrimmage session to track Box Score, Shooting Chart, Team Evaluation, and Top 3 Performance.
          </div>
          <div className="mt-4">
            <button
              type="button"
              onClick={() => { void handleOpenNewScrimmage(); }}
              className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-transparent bg-brand px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500"
            >
              <PlusIcon size={14} />
              <span>Create Scrimmage</span>
            </button>
          </div>
        </section>
      ) : tab === 'evaluation' ? (
        <div className="flex flex-col gap-5">
          <section className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
            <div className="rounded-xl border border-border-subtle bg-card px-4 py-3.5">
              <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">Record</div>
              <div className="mt-1.5 font-mono text-2xl font-extrabold text-emerald-400 tabular-nums">
                {evalData.wins}–{evalData.losses}{evalData.ties ? `–${evalData.ties}` : ''}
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
              <div className="mt-1.5 font-mono text-2xl font-extrabold text-purple-400 tabular-nums">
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
              {shots.length > 0 && <LegacyZoneBreakdownBridge shots={shots} />}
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

              {activeMatch && (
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
                    className="min-h-[110px] w-full resize-y rounded-[7px] border border-border-subtle bg-elevated px-3 py-2 text-xs text-slate-100 outline-none focus:border-brand"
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
                      {metric === 'average' ? 'Per Game' : 'Total'}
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
              {activeMatch ? (
                <button
                  type="button"
                  onClick={() => { void handleOpenPlayerStatModal(activeMatch.id); }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-transparent bg-brand px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-blue-500"
                >
                  <PlusIcon size={13} />
                  <span>Add Player Stats</span>
                </button>
              ) : (
                <span className="text-xs text-slate-400">Select a scrimmage above to edit player stats</span>
              )}
            </div>

            {playerRows.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border-subtle bg-elevated/40 px-5 py-8 text-center text-xs text-slate-400">
                No player stats recorded for this scrimmage yet.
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
                      {activeMatch && <th className="px-2.5 py-2.5 text-right">Edit</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle tabular-nums">
                    {playerRows.map((p: {
                      playerId: string;
                      name: string;
                      number: string | number;
                      gp: number;
                      pts: number;
                      pm2: number;
                      pa2: number;
                      pm3: number;
                      pa3: number;
                      ftm: number;
                      fta: number;
                      fgPct: string;
                      trb: number;
                      ast: number;
                      stl: number;
                      blk: number;
                      tov: number;
                      pf: number;
                      effTotal: number;
                    }) => (
                      <tr key={p.playerId} className="hover:bg-elevated/50">
                        <td className="px-3 py-2.5 font-semibold whitespace-nowrap text-slate-100">
                          {p.number ? <span className="mr-1.5 font-mono text-xs text-slate-400">#{p.number}</span> : null}
                          {p.name}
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
                        <td className="px-2.5 py-2.5 text-right font-semibold text-cyan-400">{p.effTotal}</td>
                        {activeMatch && (
                          <td className="px-2.5 py-2.5 text-right">
                            <button
                              type="button"
                              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-border-subtle bg-elevated text-slate-300 hover:text-white"
                              title="Edit stats"
                              onClick={() => { void handleOpenPlayerStatModal(activeMatch.id, p.playerId); }}
                            >
                              <EditIcon size={12} />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-2 text-sm font-extrabold text-white">
                  <TargetIcon size={16} /> Shooting Chart
                </span>
                <span className="rounded-md border border-border-subtle bg-elevated px-2 py-0.5 font-mono text-xs text-slate-300">
                  {madeCount}/{shots.length} ({fgPct})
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

            {activeMatch ? (
              <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-border-subtle bg-elevated/60 p-2.5">
                <span className="mr-1 text-[11px] font-bold tracking-wider text-slate-400 uppercase">Log Shot</span>
                <select className={`${SELECT_CLS} h-8`} value={shotTeam} onChange={e => setShotTeam(e.target.value as 'home' | 'away')}>
                  <option value="home">Our Team</option>
                  <option value="away">Opponent</option>
                </select>
                <select className={`${SELECT_CLS} h-8`} value={shotResult} onChange={e => setShotResult(e.target.value as 'made' | 'missed')}>
                  <option value="made">Made</option>
                  <option value="missed">Missed</option>
                </select>
                <select className={`${SELECT_CLS} h-8`} value={shotQuarter} onChange={e => setShotQuarter(Number(e.target.value) || 1)}>
                  {[1, 2, 3, 4].map(q => (
                    <option key={q} value={q}>Q{q}</option>
                  ))}
                </select>
                <select className={`${SELECT_CLS} h-8 min-w-[140px]`} value={shotPlayer} onChange={e => setShotPlayer(e.target.value)}>
                  <option value="">No Player</option>
                  {players.map(p => (
                    <option key={p.id} value={p.name}>
                      {p.number ? `#${p.number} ` : ''}{p.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleUndoShot}
                  className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-border-subtle bg-card px-2.5 text-xs font-semibold text-slate-200 hover:text-white"
                >
                  <ResetIcon size={12} />
                  <span>Undo</span>
                </button>
                <button
                  type="button"
                  onClick={handleClearShots}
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

            {shotViewMode === 'dots' ? (
              <>
                <div className="relative aspect-[28/15] w-full overflow-hidden rounded-xl border border-border-subtle bg-elevated">
                  <svg
                    className={`block h-full w-full ${activeMatch ? 'cursor-crosshair' : ''}`}
                    viewBox="0 0 2800 1500"
                    preserveAspectRatio="xMidYMid meet"
                    onClick={handleCourtClick}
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
                    {shots.map(s => {
                      const isHome = s.team !== 'away';
                      const color = isHome
                        ? (s.made ? '#10b981' : '#ef4444')
                        : (s.made ? '#3b82f6' : '#f59e0b');
                      const tip = `${isHome ? 'Our Team' : 'Opponent'} · Q${s.period || 1} · ${s.made ? 'Made' : 'Missed'}${s.playerName ? ` · ${s.playerName}` : ''}`;
                      return (
                        <span
                          key={s.id}
                          title={tip}
                          className="pointer-events-auto absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#0f1115]"
                          style={{ left: `${s.left}%`, top: `${s.top}%`, backgroundColor: color }}
                        />
                      );
                    })}
                  </div>
                </div>
                <div className="mt-2.5 flex flex-wrap items-center justify-center gap-4 text-[11px] text-slate-400">
                  <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />Our Team Made</span>
                  <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-red-500" />Our Team Missed</span>
                  <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-blue-500" />Opponent Made</span>
                  <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-amber-court" />Opponent Missed</span>
                </div>
              </>
            ) : shots.length > 0 ? (
              <LegacyHeatmapBridge shots={shots} />
            ) : (
              <div className="rounded-xl border border-dashed border-border-subtle bg-elevated/40 px-5 py-9 text-center text-xs text-slate-400">
                Log shots in Dots mode to generate the half-court heatmap.
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
