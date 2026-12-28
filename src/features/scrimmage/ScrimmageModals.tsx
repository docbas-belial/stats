import { useState, type FormEvent } from 'react';
import { now, txPut, uuid } from '@/js/shared/db/index.js';
import { normalizeScrimmageStatRow } from '@/js/features/scrimmage/data.js';
import type { Player, PlayerMatchStat } from '@/types';

const FIELD_CLS =
  'w-full min-h-[44px] sm:min-h-[38px] rounded-[7px] border border-border-subtle bg-elevated px-3 py-[7px] text-base sm:text-[13px] text-slate-100 outline-none transition-[border-color,box-shadow] focus:border-brand focus:ring-2 focus:ring-brand/25';
const LABEL_CLS = 'block text-xs font-semibold text-slate-300 mb-1.5';
const GROUP_CLS = 'mb-3.5';

interface NewScrimmageFormProps {
  teamName: string;
  onCreated: (matchId: string) => void;
  onCancel: () => void;
  onError: (msg: string) => void;
}

export function NewScrimmageForm({ teamName, onCreated, onCancel, onError }: NewScrimmageFormProps) {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 16));
  const [opponent, setOpponent] = useState('');
  const [venue, setVenue] = useState('');
  const [comp, setComp] = useState('Scrimmage');
  const [homeScore, setHomeScore] = useState('0');
  const [awayScore, setAwayScore] = useState('0');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedOpp = opponent.trim();
    if (!trimmedOpp) {
      onError('Opponent or unit name is required');
      return;
    }
    setSaving(true);
    try {
      const id = uuid();
      await txPut('matches', {
        id,
        date: date || now(),
        home_team: teamName,
        opponent: trimmedOpp,
        competition: comp.trim() || 'Scrimmage',
        venue: venue.trim() || null,
        category: 'scrimmage',
        quarter_duration: 10,
        status: 'completed',
        home_score: parseInt(homeScore, 10) || 0,
        away_score: parseInt(awayScore, 10) || 0,
        notes: notes.trim(),
        created_at: now(),
        updated_at: now(),
      });
      onCreated(id);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to create scrimmage session');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={e => { void handleSubmit(e); }}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className={GROUP_CLS}>
          <label className={LABEL_CLS} htmlFor="scr-date">Date &amp; Time</label>
          <input className={FIELD_CLS} id="scr-date" type="datetime-local" value={date} onChange={e => setDate(e.target.value)} />
        </div>
        <div className={GROUP_CLS}>
          <label className={LABEL_CLS} htmlFor="scr-opp">Opponent / Unit *</label>
          <input className={FIELD_CLS} id="scr-opp" placeholder="e.g. Squad B / Visiting Club" value={opponent} onChange={e => setOpponent(e.target.value)} />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className={GROUP_CLS}>
          <label className={LABEL_CLS} htmlFor="scr-venue">Venue</label>
          <input className={FIELD_CLS} id="scr-venue" placeholder="Gym / court name" value={venue} onChange={e => setVenue(e.target.value)} />
        </div>
        <div className={GROUP_CLS}>
          <label className={LABEL_CLS} htmlFor="scr-comp">Label / Group</label>
          <input className={FIELD_CLS} id="scr-comp" placeholder="e.g. Pre-Season Scrimmage" value={comp} onChange={e => setComp(e.target.value)} />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className={GROUP_CLS}>
          <label className={LABEL_CLS} htmlFor="scr-hscore">Our Score ({teamName})</label>
          <input className={FIELD_CLS} id="scr-hscore" type="number" min="0" value={homeScore} onChange={e => setHomeScore(e.target.value)} />
        </div>
        <div className={GROUP_CLS}>
          <label className={LABEL_CLS} htmlFor="scr-ascore">Opponent Score</label>
          <input className={FIELD_CLS} id="scr-ascore" type="number" min="0" value={awayScore} onChange={e => setAwayScore(e.target.value)} />
        </div>
      </div>
      <div className={GROUP_CLS}>
        <label className={LABEL_CLS} htmlFor="scr-notes">Notes / Focus</label>
        <textarea
          className={`${FIELD_CLS} min-h-[76px] resize-y`}
          id="scr-notes"
          placeholder="e.g. Full-court press, transition offense, spacing"
          value={notes}
          onChange={e => setNotes(e.target.value)}
        />
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle pt-4">
        <button
          type="button"
          className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-lg border border-border-subtle bg-elevated px-3.5 py-2 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-800 sm:min-h-0 sm:flex-none"
          onClick={onCancel}
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-lg border border-transparent bg-brand px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:opacity-50 sm:min-h-0 sm:flex-none"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  );
}

const STAT_FIELDS = [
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

type StatKey = (typeof STAT_FIELDS)[number]['key'];

interface PlayerStatFormProps {
  matchId: string;
  players: Player[];
  existingStats: PlayerMatchStat[];
  initialPlayerId?: string | null;
  onSaved: () => void;
  onCancel: () => void;
  onError: (msg: string) => void;
}

export function PlayerStatForm({
  matchId,
  players,
  existingStats,
  initialPlayerId,
  onSaved,
  onCancel,
  onError,
}: PlayerStatFormProps) {
  const existing = initialPlayerId ? existingStats.find(s => s.player_id === initialPlayerId) || null : null;
  const normalized = normalizeScrimmageStatRow(existing || {});
  const [playerId, setPlayerId] = useState(initialPlayerId || '');
  const [values, setValues] = useState<Record<StatKey, string>>(() => ({
    pm2: String(normalized.pm2),
    pa2: String(normalized.pa2),
    pm3: String(normalized.pm3),
    pa3: String(normalized.pa3),
    ftm: String(normalized.ftm),
    fta: String(normalized.fta),
    orb: String(normalized.orb),
    drb: String(normalized.drb),
    ast: String(normalized.ast),
    stl: String(normalized.stl),
    blk: String(normalized.blk),
    tov: String(normalized.tov),
    pf: String(normalized.pf),
  }));
  const [saving, setSaving] = useState(false);

  const parseIntSafe = (val: string) => Math.max(0, parseInt(val, 10) || 0);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const pid = existing ? initialPlayerId : playerId;
    if (!pid) {
      onError('Select a player first');
      return;
    }
    setSaving(true);
    try {
      const pm2 = parseIntSafe(values.pm2);
      const pa2 = Math.max(pm2, parseIntSafe(values.pa2));
      const pm3 = parseIntSafe(values.pm3);
      const pa3 = Math.max(pm3, parseIntSafe(values.pa3));
      const ftm = parseIntSafe(values.ftm);
      const fta = Math.max(ftm, parseIntSafe(values.fta));
      const orb = parseIntSafe(values.orb);
      const drb = parseIntSafe(values.drb);
      const matchExisting = existing || existingStats.find(s => s.player_id === pid);

      await txPut('player_match_stats', {
        id: matchExisting?.id || uuid(),
        match_id: matchId,
        player_id: pid,
        minutes: matchExisting?.minutes ?? null,
        pts: pm2 * 2 + pm3 * 3 + ftm,
        pm2,
        pa2,
        pm3,
        pa3,
        ftm,
        fta,
        orb,
        drb,
        trb: orb + drb,
        ast: parseIntSafe(values.ast),
        stl: parseIntSafe(values.stl),
        blk: parseIntSafe(values.blk),
        tov: parseIntSafe(values.tov),
        pf: parseIntSafe(values.pf),
        created_at: matchExisting?.created_at || now(),
        updated_at: now(),
      });
      onSaved();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save player stats');
    } finally {
      setSaving(false);
    }
  };

  const sortedPlayers = [...players].sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));

  return (
    <form onSubmit={e => { void handleSubmit(e); }}>
      <div className={GROUP_CLS}>
        <label className={LABEL_CLS} htmlFor="scr-st-player">Player *</label>
        <select
          className={FIELD_CLS}
          id="scr-st-player"
          disabled={Boolean(existing)}
          value={playerId}
          onChange={e => setPlayerId(e.target.value)}
        >
          <option value="">Select player…</option>
          {sortedPlayers.map(p => (
            <option key={p.id} value={p.id}>
              {p.number ? `#${p.number} ` : ''}{p.name}
            </option>
          ))}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {STAT_FIELDS.map(field => (
          <div key={field.key} className={GROUP_CLS}>
            <label className={LABEL_CLS} htmlFor={`scr-${field.key}`}>{field.label}</label>
            <input
              className={FIELD_CLS}
              id={`scr-${field.key}`}
              type="number"
              min="0"
              value={values[field.key]}
              onChange={e => setValues(prev => ({ ...prev, [field.key]: e.target.value }))}
            />
          </div>
        ))}
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle pt-4">
        <button
          type="button"
          className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-lg border border-border-subtle bg-elevated px-3.5 py-2 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-800 sm:min-h-0 sm:flex-none"
          onClick={onCancel}
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-lg border border-transparent bg-brand px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:opacity-50 sm:min-h-0 sm:flex-none"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  );
}
