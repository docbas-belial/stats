import { useEffect, useState, type FormEvent } from 'react';
import { audit, getSetting, now, txGetAll, txPut, uuid } from '@/js/shared/db/index.js';
import type { Match } from '@/types';

const FIELD_CLS =
  'w-full min-h-[44px] sm:min-h-[38px] rounded-[7px] border border-border-subtle bg-elevated px-3 py-[7px] text-base sm:text-[13px] text-slate-100 outline-none transition-[border-color,box-shadow] focus:border-brand focus:ring-2 focus:ring-brand/25';
const LABEL_CLS = 'block text-xs font-semibold text-slate-300 mb-1.5';
const GROUP_CLS = 'mb-3.5';

interface SeasonRow {
  id: string;
  name: string;
  is_current?: boolean;
}

interface MatchFormModalProps {
  match?: Match | null;
  onSaved: (isEdit: boolean) => void;
  onCancel: () => void;
  onError: (msg: string) => void;
}

export function MatchFormModal({ match, onSaved, onCancel, onError }: MatchFormModalProps) {
  const [seasons, setSeasons] = useState<SeasonRow[]>([]);
  const [date, setDate] = useState(() => match?.date?.slice(0, 16) || new Date().toISOString().slice(0, 16));
  const [opponent, setOpponent] = useState(match?.opponent || '');
  const [competition, setCompetition] = useState(match?.competition || '');
  const [seasonId, setSeasonId] = useState(match?.season_id || '');
  const [venue, setVenue] = useState(match?.venue || '');
  const [category, setCategory] = useState(match?.category || 'regular');
  const [quarterDuration, setQuarterDuration] = useState(String(match?.quarter_duration || 10));
  const [status, setStatus] = useState(match?.status || 'scheduled');
  const [homeScore, setHomeScore] = useState(match?.home_score != null ? String(match.home_score) : '');
  const [awayScore, setAwayScore] = useState(match?.away_score != null ? String(match.away_score) : '');
  const [notes, setNotes] = useState(match?.notes || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (txGetAll('seasons') as Promise<SeasonRow[]>)
      .then(list => {
        if (cancelled) return;
        const arr = Array.isArray(list) ? list : [];
        setSeasons(arr);
        if (!match?.id) {
          const current = arr.find(s => s.is_current);
          if (current) setSeasonId(current.id);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [match?.id]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedOpp = opponent.trim();
    if (!trimmedOpp) {
      onError('Opponent name required');
      return;
    }
    setSaving(true);
    try {
      const teamName = String((await getSetting('team_name')) || 'My Team');
      const isEdit = Boolean(match?.id);
      const id = match?.id || uuid();
      const parsedHome = homeScore.trim() === '' ? null : parseInt(homeScore, 10);
      const parsedAway = awayScore.trim() === '' ? null : parseInt(awayScore, 10);

      await txPut('matches', {
        id,
        date: date || now(),
        home_team: match?.home_team || teamName,
        opponent: trimmedOpp,
        competition: competition.trim() || null,
        season_id: seasonId || null,
        venue: venue.trim() || null,
        category: category || 'regular',
        quarter_duration: parseInt(quarterDuration, 10) || 10,
        status: status || 'scheduled',
        home_score: parsedHome != null && Number.isFinite(parsedHome) ? parsedHome : null,
        away_score: parsedAway != null && Number.isFinite(parsedAway) ? parsedAway : null,
        notes: notes.trim() || null,
        created_at: match?.created_at || now(),
        updated_at: now(),
      });
      await audit('match', id, isEdit ? 'update' : 'create', { opponent: trimmedOpp });
      onSaved(isEdit);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save match');
    } finally {
      setSaving(false);
    }
  };

  const showScores = match?.status === 'completed' || match?.status === 'live' || status === 'completed';

  return (
    <form onSubmit={e => { void handleSubmit(e); }}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className={GROUP_CLS}>
          <label className={LABEL_CLS} htmlFor="m-date">Date &amp; Time</label>
          <input className={FIELD_CLS} id="m-date" type="datetime-local" value={date} onChange={e => setDate(e.target.value)} />
        </div>
        <div className={GROUP_CLS}>
          <label className={LABEL_CLS} htmlFor="m-opp">Opponent *</label>
          <input className={FIELD_CLS} id="m-opp" placeholder="Opponent team name" value={opponent} onChange={e => setOpponent(e.target.value)} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className={GROUP_CLS}>
          <label className={LABEL_CLS} htmlFor="m-comp">Competition</label>
          <input className={FIELD_CLS} id="m-comp" placeholder="e.g. NBL, Friendly" value={competition} onChange={e => setCompetition(e.target.value)} />
        </div>
        <div className={GROUP_CLS}>
          <label className={LABEL_CLS} htmlFor="m-season">Season</label>
          <select className={FIELD_CLS} id="m-season" value={seasonId} onChange={e => setSeasonId(e.target.value)}>
            <option value="">No season</option>
            {seasons.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className={GROUP_CLS}>
          <label className={LABEL_CLS} htmlFor="m-venue">Venue</label>
          <input className={FIELD_CLS} id="m-venue" placeholder="Gym / arena name" value={venue} onChange={e => setVenue(e.target.value)} />
        </div>
        <div className={GROUP_CLS}>
          <label className={LABEL_CLS} htmlFor="m-cat">Category</label>
          <select className={FIELD_CLS} id="m-cat" value={category} onChange={e => setCategory(e.target.value)}>
            <option value="regular">Regular Season</option>
            <option value="friendly">Friendly</option>
            <option value="scrimmage">Scrimmage</option>
            <option value="playoff">Playoff</option>
            <option value="tournament">Tournament</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className={GROUP_CLS}>
          <label className={LABEL_CLS} htmlFor="m-qdur">Quarter Duration (min)</label>
          <input className={FIELD_CLS} id="m-qdur" type="number" min={5} max={15} value={quarterDuration} onChange={e => setQuarterDuration(e.target.value)} />
        </div>
        <div className={GROUP_CLS}>
          <label className={LABEL_CLS} htmlFor="m-status">Status</label>
          <select className={FIELD_CLS} id="m-status" value={status} onChange={e => setStatus(e.target.value)}>
            <option value="scheduled">Scheduled</option>
            <option value="completed">Completed</option>
          </select>
        </div>
      </div>

      {showScores && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className={GROUP_CLS}>
            <label className={LABEL_CLS} htmlFor="m-hscore">Home Score (Us)</label>
            <input className={FIELD_CLS} id="m-hscore" type="number" value={homeScore} onChange={e => setHomeScore(e.target.value)} />
          </div>
          <div className={GROUP_CLS}>
            <label className={LABEL_CLS} htmlFor="m-ascore">Away Score (Opp)</label>
            <input className={FIELD_CLS} id="m-ascore" type="number" value={awayScore} onChange={e => setAwayScore(e.target.value)} />
          </div>
        </div>
      )}

      <div className={GROUP_CLS}>
        <label className={LABEL_CLS} htmlFor="m-notes">Notes</label>
        <textarea className={`${FIELD_CLS} min-h-[84px] resize-y`} id="m-notes" value={notes} onChange={e => setNotes(e.target.value)} />
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle pt-4">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-lg border border-border-subtle bg-elevated px-3.5 py-2 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-800 sm:min-h-0 sm:flex-none"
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
