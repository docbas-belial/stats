import { useEffect, useMemo, useState } from 'react';
import { uuid } from '@/shared/db/index.js';
import { CheckIcon, PlusIcon, SaveIcon, TrashIcon } from '@/components/ui';
import type { Player } from '@/types';
import { normalizeScrimmageStatRow, sumScrimmageStats, validateScrimmageStatRow } from './data.js';
import { replaceScrimmagePlayerStats } from './store.js';
import type { ScrimmageSession, ScrimmageStatRecord, ScrimmageTeamSide } from './types';

const STAT_COLS = [
  { key: 'pm2', label: '2PM' },
  { key: 'pa2', label: '2PA' },
  { key: 'pm3', label: '3PM' },
  { key: 'pa3', label: '3PA' },
  { key: 'ftm', label: 'FTM' },
  { key: 'fta', label: 'FTA' },
  { key: 'orb', label: 'ORB' },
  { key: 'drb', label: 'DRB' },
  { key: 'ast', label: 'AST' },
  { key: 'stl', label: 'STL' },
  { key: 'blk', label: 'BLK' },
  { key: 'tov', label: 'TOV' },
  { key: 'pf', label: 'PF' },
] as const;

type StatKey = (typeof STAT_COLS)[number]['key'];

interface EditableRow extends Record<StatKey, number> {
  id: string;
  player_id: string | null;
  player_name: string;
  jersey_number: string;
  created_at?: string;
}

interface ScrimmageBoxScoreGridProps {
  session: ScrimmageSession;
  teamSide: ScrimmageTeamSide;
  stats: ScrimmageStatRecord[];
  players: Player[];
  onSideChange: (side: ScrimmageTeamSide) => void;
  onSaved: (side: ScrimmageTeamSide, rows: ScrimmageStatRecord[]) => void;
  onSyncScore: (side: ScrimmageTeamSide, pts: number) => Promise<void>;
  onError: (msg: string) => void;
}

function toEditableRow(r: ScrimmageStatRecord): EditableRow {
  const n = normalizeScrimmageStatRow(r);
  return {
    id: r.id,
    player_id: r.player_id || null,
    player_name: r.player_name || '',
    jersey_number: r.jersey_number != null ? String(r.jersey_number) : '',
    pm2: n.pm2,
    pa2: n.pa2,
    pm3: n.pm3,
    pa3: n.pa3,
    ftm: n.ftm,
    fta: n.fta,
    orb: n.orb,
    drb: n.drb,
    ast: n.ast,
    stl: n.stl,
    blk: n.blk,
    tov: n.tov,
    pf: n.pf,
    created_at: r.created_at,
  };
}

export function ScrimmageBoxScoreGrid({
  session,
  teamSide,
  stats,
  players,
  onSideChange,
  onSaved,
  onSyncScore,
  onError,
}: ScrimmageBoxScoreGridProps) {
  const initialRows = useMemo(
    () =>
      stats
        .filter(r => r.session_id === session.id && (r.team_side || 'home') === teamSide)
        .map(toEditableRow),
    [stats, session.id, teamSide],
  );

  const [rows, setRows] = useState<EditableRow[]>(initialRows);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [rosterPick, setRosterPick] = useState('');

  useEffect(() => {
    setRows(initialRows);
    setDirty(false);
    setRosterPick('');
  }, [initialRows]);

  const sortedPlayers = useMemo(
    () => [...players].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))),
    [players],
  );

  const usedPlayerIds = useMemo(
    () => new Set(rows.map(r => r.player_id).filter(Boolean) as string[]),
    [rows],
  );

  const totals = sumScrimmageStats(rows);
  const warnCount = rows.filter(r => validateScrimmageStatRow(r).length > 0).length;
  const recordedScore = teamSide === 'home' ? session.home_score : session.away_score;
  const fgPct = totals.fga > 0 ? `${((totals.fgm / totals.fga) * 100).toFixed(1)}%` : '—';

  const updateRowField = <K extends keyof EditableRow>(idx: number, key: K, value: EditableRow[K]) => {
    setRows(prev => prev.map((row, i) => (i === idx ? { ...row, [key]: value } : row)));
    setDirty(true);
  };

  const handleAddRosterPlayer = (playerId: string) => {
    setRosterPick('');
    if (!playerId) return;
    const p = players.find(item => item.id === playerId);
    if (!p || usedPlayerIds.has(p.id)) return;
    setRows(prev => [
      ...prev,
      {
        id: uuid(),
        player_id: p.id,
        player_name: p.name,
        jersey_number: p.number != null ? String(p.number) : '',
        pm2: 0, pa2: 0, pm3: 0, pa3: 0, ftm: 0, fta: 0,
        orb: 0, drb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0,
      },
    ]);
    setDirty(true);
  };

  const handleAddGuestRow = () => {
    setRows(prev => [
      ...prev,
      {
        id: uuid(),
        player_id: null,
        player_name: '',
        jersey_number: '',
        pm2: 0, pa2: 0, pm3: 0, pa3: 0, ftm: 0, fta: 0,
        orb: 0, drb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0,
      },
    ]);
    setDirty(true);
  };

  const handleRemoveRow = (idx: number) => {
    setRows(prev => prev.filter((_, i) => i !== idx));
    setDirty(true);
  };

  const handleSave = async () => {
    const emptyGuest = rows.some(r => !r.player_id && !r.player_name.trim());
    if (emptyGuest) {
      onError('Enter a name for every guest player row or remove blank rows.');
      return;
    }
    setSaving(true);
    try {
      const saved = (await replaceScrimmagePlayerStats(session.id, teamSide, rows)) as ScrimmageStatRecord[];
      setDirty(false);
      onSaved(teamSide, saved);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save box score');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Top Controls */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-border-subtle bg-elevated p-0.5 text-xs">
            <button
              type="button"
              onClick={() => onSideChange('home')}
              className={`cursor-pointer rounded-md px-3 py-1 font-semibold transition ${
                teamSide === 'home' ? 'bg-brand text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Home: {session.home_team}
            </button>
            <button
              type="button"
              onClick={() => onSideChange('away')}
              className={`cursor-pointer rounded-md px-3 py-1 font-semibold transition ${
                teamSide === 'away' ? 'bg-brand text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Away: {session.away_team}
            </button>
          </div>
          {warnCount > 0 ? (
            <span className="rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-300">
              {warnCount} row{warnCount === 1 ? '' : 's'} need check
            </span>
          ) : rows.length > 0 ? (
            <span className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-xs font-semibold text-emerald-300">
              <CheckIcon size={12} /> Valid
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            className="h-8 rounded-md border border-border-subtle bg-elevated px-2 text-xs text-slate-100 outline-none focus:border-brand"
            value={rosterPick}
            onChange={e => handleAddRosterPlayer(e.target.value)}
            aria-label="Add roster player"
          >
            <option value="">+ Add Roster Player…</option>
            {sortedPlayers.map(p => (
              <option key={p.id} value={p.id} disabled={usedPlayerIds.has(p.id)}>
                {p.number ? `#${p.number} ` : ''}{p.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleAddGuestRow}
            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-border-subtle bg-elevated px-2.5 text-xs font-medium text-slate-200 hover:bg-slate-800 hover:text-white"
          >
            <PlusIcon size={12} /> Guest Row
          </button>
          <button
            type="button"
            onClick={() => { void onSyncScore(teamSide, totals.pts); }}
            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-border-subtle bg-elevated px-2.5 text-xs font-medium text-slate-200 hover:bg-slate-800 hover:text-white"
            title="Update session score from box score points sum"
          >
            Sync Score ({totals.pts})
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => { void handleSave(); }}
            className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-md px-3 text-xs font-semibold text-white transition disabled:opacity-50 ${
              dirty ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-brand hover:bg-blue-500'
            }`}
          >
            <SaveIcon size={12} />
            <span>{saving ? 'Saving…' : dirty ? 'Save Changes' : 'Save Box Score'}</span>
          </button>
        </div>
      </div>

      {/* Score check strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-elevated/50 px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-slate-400">
            Recorded Score: <strong className="font-mono text-slate-100 tabular-nums">{recordedScore ?? '—'}</strong>
          </span>
          <span className="text-slate-400">
            Box Score Sum: <strong className="font-mono text-brand-light tabular-nums">{totals.pts}</strong>
          </span>
          {recordedScore != null && totals.pts !== recordedScore && (
            <span className="rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-300">
              Diff {totals.pts - recordedScore > 0 ? '+' : ''}{totals.pts - recordedScore}
            </span>
          )}
          {recordedScore != null && totals.pts === recordedScore && (
            <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-semibold text-emerald-300">
              Matches Score
            </span>
          )}
        </div>
        <span className="text-[11px] text-slate-400">Use Tab to move across cells</span>
      </div>

      {/* Editable Table */}
      {rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border-subtle bg-elevated/40 px-5 py-8 text-center text-xs text-slate-400">
          Add a roster player or guest row above to start entering box score stats for {teamSide === 'home' ? session.home_team : session.away_team}.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border-subtle">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="bg-elevated text-[11px] font-bold tracking-wider text-slate-400 uppercase">
              <tr>
                <th className="min-w-[180px] px-3 py-2.5">Player</th>
                {STAT_COLS.map(col => (
                  <th key={col.key} className="px-1.5 py-2.5 text-center">{col.label}</th>
                ))}
                <th className="px-2 py-2.5 text-right">TRB</th>
                <th className="px-2 py-2.5 text-right">PTS</th>
                <th className="px-2 py-2.5 text-center">Check</th>
                <th className="px-2 py-2.5 text-center" aria-label="Remove row" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle tabular-nums">
              {rows.map((r, idx) => {
                const n = normalizeScrimmageStatRow(r);
                const issues = validateScrimmageStatRow(r);
                const rowHasIssue = issues.length > 0;
                return (
                  <tr key={r.id} className={rowHasIssue ? 'bg-amber-500/10' : 'hover:bg-elevated/40'}>
                    <td className="px-2.5 py-1.5 whitespace-nowrap">
                      {r.player_id ? (
                        <div className="flex items-center gap-1.5">
                          {r.jersey_number && (
                            <span className="font-mono text-xs text-slate-400">#{r.jersey_number}</span>
                          )}
                          <span className="font-semibold text-slate-100">{r.player_name}</span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            placeholder="#"
                            value={r.jersey_number}
                            onChange={e => updateRowField(idx, 'jersey_number', e.target.value)}
                            className="w-10 rounded border border-border-subtle bg-card px-1.5 py-1 text-center font-mono text-xs text-slate-100 outline-none focus:border-brand"
                          />
                          <input
                            type="text"
                            placeholder="Guest player name"
                            value={r.player_name}
                            onChange={e => updateRowField(idx, 'player_name', e.target.value)}
                            className="w-32 rounded border border-border-subtle bg-card px-2 py-1 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-brand"
                          />
                          <span className="rounded border border-border-subtle bg-elevated px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
                            Guest
                          </span>
                        </div>
                      )}
                    </td>
                    {STAT_COLS.map(col => {
                      const bad =
                        ((col.key === 'pm2' || col.key === 'pa2') && r.pm2 > r.pa2) ||
                        ((col.key === 'pm3' || col.key === 'pa3') && r.pm3 > r.pa3) ||
                        ((col.key === 'ftm' || col.key === 'fta') && r.ftm > r.fta);
                      return (
                        <td key={col.key} className="px-1 py-1 text-center">
                          <input
                            type="number"
                            min="0"
                            value={r[col.key]}
                            onFocus={e => e.target.select()}
                            onChange={e => updateRowField(idx, col.key, Math.max(0, parseInt(e.target.value, 10) || 0))}
                            className={`w-11 rounded border py-1 text-center font-mono text-xs outline-none focus:border-brand ${
                              bad
                                ? 'border-rose-500 bg-rose-500/10 text-rose-300'
                                : 'border-border-subtle bg-card text-slate-100'
                            }`}
                          />
                        </td>
                      );
                    })}
                    <td className="px-2 py-1.5 text-right font-mono font-semibold text-slate-200">{n.trb}</td>
                    <td className="px-2 py-1.5 text-right font-mono font-bold text-emerald-400">{n.pts}</td>
                    <td className="px-2 py-1.5 text-center whitespace-nowrap">
                      {rowHasIssue ? (
                        <span className="rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-rose-300">
                          {issues[0]}
                        </span>
                      ) : (
                        <span className="text-[11px] font-semibold text-emerald-400">OK</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <button
                        type="button"
                        onClick={() => handleRemoveRow(idx)}
                        className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-slate-400 hover:bg-elevated hover:text-rose-300"
                        title="Remove player row"
                      >
                        <TrashIcon size={12} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t border-border-subtle bg-elevated font-bold tabular-nums">
              <tr>
                <td className="px-3 py-2 text-slate-100">
                  TEAM TOTAL <span className="font-normal text-slate-400">(FG {totals.fgm}/{totals.fga} · {fgPct})</span>
                </td>
                {STAT_COLS.map(col => (
                  <td key={col.key} className="px-1 py-2 text-center font-mono text-slate-200">
                    {totals[col.key]}
                  </td>
                ))}
                <td className="px-2 py-2 text-right font-mono text-slate-100">{totals.trb}</td>
                <td className="px-2 py-2 text-right font-mono text-emerald-400">{totals.pts}</td>
                <td colSpan={2} className="px-2 py-2 text-center text-[11px]">
                  {warnCount > 0 ? (
                    <span className="text-amber-300">{warnCount} warn</span>
                  ) : (
                    <span className="text-emerald-400">Ready</span>
                  )}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
