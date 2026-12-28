import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { canWriteData } from '@/js/app/auth.js';
import { navigate, showManualStatsModal } from '@/js/app/router.js';
import { state } from '@/js/shared/config/state.js';
import { audit, getSetting, now, txGet, txGetAll, txPut, uuid } from '@/js/shared/db/index.js';
import { loadMatchMetaMap } from '@/js/shared/utils/match-utils.js';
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
} from '@/js/features/stats/boxscore/helpers.js';
import {
  _filterMatchShotChart,
  _renderMatchShotChart,
  setBoxScoreShotChartViewMode,
  toggleBoxScoreShotChartZonePct,
} from '@/js/features/stats/boxscore/shot-chart.js';
import { exportBoxScoreCSV } from '@/js/features/stats/boxscore/detail.js';
import { useToast } from '@/components/shell';
import { AlertIcon, EditIcon, StatsIcon, TargetIcon } from '@/components/ui';
import type { Match, MatchRoster, Player, PlayerMatchStat } from '@/types';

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
const TD_CLS = 'p-2 border-r border-border-subtle/85 border-b border-border-subtle/70 font-mono text-right last:border-r-0';
const STICKY_NO_CLS = 'sticky left-0 z-[2] min-w-[42px] text-center bg-elevated';
const STICKY_NAME_CLS = 'sticky left-[42px] z-[2] bg-elevated shadow-[4px_0_10px_-4px_rgba(0,0,0,0.65)] font-sans text-left px-2.5 sm:px-3 max-w-[115px] sm:max-w-none truncate whitespace-nowrap';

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

function FibaHead({ first }: { first: React.ReactNode }) {
  return (
    <tr className="border-b border-border-subtle bg-surface/90 text-slate-400">
      {first}
      <th className={TH_CLS}>PTS</th>
      <th className={TH_CLS}>FGA</th><th className={TH_CLS}>FGM</th><th className={TH_CLS}>FG%</th>
      <th className={TH_CLS}>2PT M</th><th className={TH_CLS}>2PT A</th><th className={TH_CLS}>2PT%</th>
      <th className={TH_CLS}>3PT M</th><th className={TH_CLS}>3PT A</th><th className={TH_CLS}>3PT%</th>
      <th className={TH_CLS}>FT A</th><th className={TH_CLS}>FT M</th><th className={TH_CLS}>FT%</th>
      <th className={TH_CLS}>ORB</th><th className={TH_CLS}>DRB</th><th className={TH_CLS}>REB</th>
      <th className={TH_CLS}>AST</th><th className={TH_CLS}>TO</th><th className={TH_CLS}>STL</th>
      <th className={TH_CLS}>BLK</th><th className={TH_CLS}>PF</th><th className={TH_CLS}>EFF</th>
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

function AvgCells({ s, div }: { s: BoxRowStats; div: number }) {
  return (
    <>
      <td className={TD_CLS}>{(s.fga / div).toFixed(1)}</td><td className={TD_CLS}>{(s.fgm / div).toFixed(1)}</td><td className={`${TD_CLS} text-brand-light`}>{pct(s.fgm, s.fga)}</td>
      <td className={TD_CLS}>{(s.pm2 / div).toFixed(1)}</td><td className={TD_CLS}>{(s.pa2 / div).toFixed(1)}</td><td className={TD_CLS}>{pct(s.pm2, s.pa2)}</td>
      <td className={TD_CLS}>{(s.pm3 / div).toFixed(1)}</td><td className={TD_CLS}>{(s.pa3 / div).toFixed(1)}</td><td className={TD_CLS}>{pct(s.pm3, s.pa3)}</td>
      <td className={TD_CLS}>{(s.fta / div).toFixed(1)}</td><td className={TD_CLS}>{(s.ftm / div).toFixed(1)}</td><td className={TD_CLS}>{pct(s.ftm, s.fta)}</td>
      <td className={TD_CLS}>{(s.orb / div).toFixed(1)}</td><td className={TD_CLS}>{(s.drb / div).toFixed(1)}</td><td className={TD_CLS}>{(s.trb / div).toFixed(1)}</td>
      <td className={TD_CLS}>{(s.ast / div).toFixed(1)}</td>
      <td className={TD_CLS}>{(s.tov / div).toFixed(1)}</td>
      <td className={TD_CLS}>{(s.stl / div).toFixed(1)}</td><td className={TD_CLS}>{(s.blk / div).toFixed(1)}</td>
      <td className={TD_CLS}>{(s.pf / div).toFixed(1)}</td>
      <td className={`${TD_CLS} text-emerald-400`}>{(effOf(s) / div).toFixed(1)}</td>
    </>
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
  const [gsData, setGsData] = useState<GsMatchData | null>(null);
  const [shotChartData, setShotChartData] = useState<unknown[]>([]);
  const [activeTab, setActiveTab] = useState<'boxscore' | 'shotchart'>(() => (
    (state as Record<string, unknown>).bsTab === 'shotchart' ? 'shotchart' : 'boxscore'
  ));
  const [matchId, setMatchId] = useState<string | null>(() => state.selectedMatchId || null);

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
      const [allPlayers, matchRoster, gs, pms, defaultName] = await Promise.all([
        txGetAll('players') as Promise<Player[]>,
        txGetAll('match_rosters', 'match_id', m.id) as Promise<MatchRoster[]>,
        _getGsMatchData(m.id) as Promise<GsMatchData | null>,
        txGetAll('player_match_stats', 'match_id', m.id) as Promise<PlayerMatchStat[]>,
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

    const activeCount = playerStats.filter(
      x => x.stats.fga > 0 || x.stats.fta > 0 || x.stats.trb > 0 || x.stats.ast > 0 || (x.minutes != null && Number(x.minutes) > 0),
    ).length || playerStats.length || 1;
    const awayActiveCount = awayNormalizedList.filter(
      x => x.s.fga > 0 || x.s.fta > 0 || x.s.trb > 0 || x.s.ast > 0 || (x.ap.minutes != null && Number(x.ap.minutes) > 0),
    ).length || awayNormalizedList.length || 1;

    return {
      homeDisplay: match.home_team || teamName,
      playerStats,
      awayNormalizedList,
      ts,
      awayTotalS,
      oppS,
      oppStored,
      calcHomeScore,
      calcAwayScore,
      scoreMatch,
      activeCount,
      awayActiveCount,
      mergedGsForChart: { ...(gsData || {}), shotChart: shotChartData },
    };
  }, [match, teamName, players, roster, pmStats, gsData, shotChartData]);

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
    calcHomeScore, calcAwayScore, scoreMatch, activeCount, awayActiveCount, mergedGsForChart,
  } = computed;
  const homeWon = calcHomeScore > calcAwayScore;
  const awayWon = calcAwayScore > calcHomeScore;
  const diff = calcHomeScore - calcAwayScore;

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
            {canWriteData() && (
              <button
                type="button"
                onClick={() => { void showManualStatsModal(match.id); }}
                className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md border border-amber-court/30 bg-amber-court/15 px-2.5 py-1 text-xs font-medium text-amber-court transition-colors hover:bg-amber-court/25"
              >
                <EditIcon size={13} /> Edit Stats
              </button>
            )}
            <button
              type="button"
              onClick={() => { void exportBoxScoreCSV(); }}
              className="inline-flex cursor-pointer items-center justify-center rounded-md border border-border-subtle bg-elevated px-2.5 py-1 text-xs font-medium text-zinc-100 transition-colors hover:bg-zinc-800"
            >
              CSV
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
            <span className="text-[11px] font-extrabold tracking-widest text-slate-400">{match.status === 'live' ? 'LIVE' : 'FINAL'}</span>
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
              <span className="text-[11px] text-slate-400">{playerStats.length} players · sorted by jersey #</span>
            </div>
            <div className="overflow-x-auto border-t border-border-subtle">
              <table className="w-full border-collapse text-[11.5px] tabular-nums">
                <thead>
                  <FibaHead first={
                    <>
                      <th className={`${TH_CLS} sticky left-0 z-[3] min-w-[42px] bg-surface text-center`}>#</th>
                      <th className={`${TH_CLS} sticky left-[42px] z-[3] max-w-[115px] truncate bg-surface px-2.5 text-left font-sans shadow-[4px_0_10px_-4px_rgba(0,0,0,0.65)] sm:max-w-none sm:px-3`}>Player</th>
                      <th className={TH_CLS}>MIN</th>
                    </>
                  } />
                </thead>
                <tbody>
                  {playerStats.map(({ p, matchNumber, stats: s, minutes, minsText, editableNumber }) => (
                    <tr key={p.id} className="even:bg-surface/35 hover:bg-brand/10">
                      <td className={`${TD_CLS} ${STICKY_NO_CLS}`}>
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
                      <td className={`${TD_CLS} ${STICKY_NAME_CLS} font-semibold text-slate-50`}>{p.name}</td>
                      <td className={`${TD_CLS} text-slate-400`}>{minsText || minFmt(minutes)}</td>
                      <td className={`${TD_CLS} font-extrabold text-white`}>{s.pts}</td>
                      <FibaCells s={s} />
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-border-subtle bg-surface font-extrabold text-white">
                    <td className={`${TD_CLS} sticky left-0 z-[2] min-w-[42px] bg-surface text-center`} />
                    <td className={`${TD_CLS} sticky left-[42px] z-[2] bg-surface px-3 text-left font-sans whitespace-nowrap shadow-[4px_0_10px_-4px_rgba(0,0,0,0.65)]`}>TEAM TOTAL</td>
                    <td className={TD_CLS}>—</td>
                    <td className={TD_CLS}>{ts.pts}</td>
                    <FibaCells s={ts} />
                  </tr>
                  <tr className="border-t border-border-subtle bg-brand/15 font-bold text-blue-100">
                    <td className={`${TD_CLS} sticky left-0 z-[2] min-w-[42px] bg-surface text-center`} />
                    <td className={`${TD_CLS} sticky left-[42px] z-[2] bg-surface px-3 text-left font-sans whitespace-nowrap shadow-[4px_0_10px_-4px_rgba(0,0,0,0.65)]`}>PLAYER AVG ({activeCount})</td>
                    <td className={TD_CLS}>—</td>
                    <td className={TD_CLS}>{(ts.pts / activeCount).toFixed(1)}</td>
                    <AvgCells s={ts} div={activeCount} />
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {awayNormalizedList.length > 0 ? (
            <div className="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-extrabold text-white">{match.opponent}</span>
                <span className="text-[11px] text-slate-400">{awayNormalizedList.length} players · sorted by jersey #</span>
              </div>
              <div className="overflow-x-auto border-t border-border-subtle">
                <table className="w-full border-collapse text-[11.5px] tabular-nums">
                  <thead>
                    <FibaHead first={
                      <>
                        <th className={`${TH_CLS} sticky left-0 z-[3] min-w-[42px] bg-surface text-center`}>#</th>
                        <th className={`${TH_CLS} sticky left-[42px] z-[3] max-w-[115px] truncate bg-surface px-2.5 text-left font-sans shadow-[4px_0_10px_-4px_rgba(0,0,0,0.65)] sm:max-w-none sm:px-3`}>Player</th>
                        <th className={TH_CLS}>MIN</th>
                      </>
                    } />
                  </thead>
                  <tbody>
                    {awayNormalizedList.map(({ ap, s }, idx) => (
                      <tr key={`${ap.name || 'away'}-${idx}`} className="even:bg-surface/35 hover:bg-brand/10">
                        <td className={`${TD_CLS} ${STICKY_NO_CLS} font-semibold text-slate-400`}>{ap.number ?? '—'}</td>
                        <td className={`${TD_CLS} ${STICKY_NAME_CLS} font-semibold text-slate-50`}>{ap.name}</td>
                        <td className={`${TD_CLS} text-slate-400`}>{ap.minsText || minFmt(ap.minutes)}</td>
                        <td className={`${TD_CLS} font-extrabold text-white`}>{s.pts}</td>
                        <FibaCells s={s} />
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-border-subtle bg-surface font-extrabold text-white">
                      <td className={`${TD_CLS} sticky left-0 z-[2] min-w-[42px] bg-surface text-center`} />
                      <td className={`${TD_CLS} sticky left-[42px] z-[2] bg-surface px-3 text-left font-sans whitespace-nowrap shadow-[4px_0_10px_-4px_rgba(0,0,0,0.65)]`}>TEAM TOTAL</td>
                      <td className={TD_CLS}>—</td>
                      <td className={TD_CLS}>{awayTotalS.pts}</td>
                      <FibaCells s={awayTotalS} />
                    </tr>
                    <tr className="border-t border-border-subtle bg-brand/15 font-bold text-blue-100">
                      <td className={`${TD_CLS} sticky left-0 z-[2] min-w-[42px] bg-surface text-center`} />
                      <td className={`${TD_CLS} sticky left-[42px] z-[2] bg-surface px-3 text-left font-sans whitespace-nowrap shadow-[4px_0_10px_-4px_rgba(0,0,0,0.65)]`}>PLAYER AVG ({awayActiveCount})</td>
                      <td className={TD_CLS}>—</td>
                      <td className={TD_CLS}>{(awayTotalS.pts / awayActiveCount).toFixed(1)}</td>
                      <AvgCells s={awayTotalS} div={awayActiveCount} />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-extrabold text-white">{match.opponent} — Team Stats</span>
                <span className="text-[11px] text-slate-400">{oppStored ? 'Manual input' : 'No data yet'}</span>
              </div>
              <div className="overflow-x-auto border-t border-border-subtle">
                <table className="w-full border-collapse text-[11.5px] tabular-nums">
                  <thead>
                    <FibaHead first={<th className={`${TH_CLS} px-3 text-left font-sans`}>Team</th>} />
                  </thead>
                  <tbody>
                    <tr className="text-rose-300">
                      <td className={`${TD_CLS} px-3 text-left font-sans font-bold whitespace-nowrap text-rose-400`}>{match.opponent}</td>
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
            </div>
          )}
        </div>
      )}
    </div>
  );
}
