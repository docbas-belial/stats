import { useState, type FormEvent } from 'react';
import {
  BSM_GENDERS,
  BSM_LEVELS,
  formatGenderLabel,
  isMixGenderAllowed,
  normalizeGenderForLevel,
} from '@/shared/config/constants.js';
import { localDateTimeToIso, toLocalDateTimeInput } from './data.js';
import { saveScrimmageSession } from './store.js';
import type { ScrimmageSession, ScrimmageSessionType, ScrimmageStatus } from './types';

const FIELD_CLS =
  'w-full min-h-[42px] sm:min-h-[38px] rounded-[7px] border border-border-subtle bg-elevated px-3 py-[7px] text-sm sm:text-[13px] font-sans text-slate-100 placeholder:text-slate-500 outline-none transition-[border-color,box-shadow] focus:border-brand focus:ring-2 focus:ring-brand/25';
const LABEL_CLS = 'block text-xs font-semibold text-slate-300 mb-1.5';

interface ScrimmageSessionFormProps {
  initialSession?: ScrimmageSession | null;
  defaultHomeTeam?: string;
  onSaved: (session: ScrimmageSession) => void;
  onOpenScanner?: () => void;
  onCancel: () => void;
  onError: (msg: string) => void;
}

export function ScrimmageSessionForm({
  initialSession,
  defaultHomeTeam = '',
  onSaved,
  onOpenScanner,
  onCancel,
  onError,
}: ScrimmageSessionFormProps) {
  const isEdit = Boolean(initialSession?.id);
  const [inputMode, setInputMode] = useState<'manual' | 'scan'>('manual');
  const [sessionType, setSessionType] = useState<ScrimmageSessionType>(
    initialSession?.session_type === 'internal' ? 'internal' : 'scrimmage',
  );
  const [homeTeam, setHomeTeam] = useState(initialSession?.home_team || defaultHomeTeam);
  const [awayTeam, setAwayTeam] = useState(initialSession?.away_team || '');
  const [category, setCategory] = useState(initialSession?.category || 'Club');
  const [gender, setGender] = useState<'Putra' | 'Putri' | 'MIX'>(
    (initialSession?.gender as 'Putra' | 'Putri' | 'MIX') || 'Putra',
  );
  const [date, setDate] = useState(() => toLocalDateTimeInput(initialSession?.date || new Date()));
  const [venue, setVenue] = useState(initialSession?.venue || '');
  const [years, setYears] = useState(
    initialSession?.years != null ? String(initialSession.years) : String(new Date().getFullYear()),
  );
  const [quarters, setQuarters] = useState(String(initialSession?.quarters || 4));
  const [quarterMinutes, setQuarterMinutes] = useState(String(initialSession?.quarter_minutes || 10));
  const [status, setStatus] = useState<ScrimmageStatus>(
    initialSession?.status === 'completed' ? 'completed' : 'scheduled',
  );
  const [homeScore, setHomeScore] = useState(
    initialSession?.home_score != null ? String(initialSession.home_score) : '',
  );
  const [awayScore, setAwayScore] = useState(
    initialSession?.away_score != null ? String(initialSession.away_score) : '',
  );
  const [notes, setNotes] = useState(initialSession?.notes || '');
  const [errors, setErrors] = useState<{ homeTeam?: string; awayTeam?: string }>({});
  const [saving, setSaving] = useState(false);

  const allowMix = isMixGenderAllowed(category);
  const qNum = Math.min(12, Math.max(1, parseInt(quarters, 10) || 4));
  const minNum = Math.min(60, Math.max(1, parseInt(quarterMinutes, 10) || 10));

  const handleCategoryChange = (nextCategory: string) => {
    setCategory(nextCategory);
    if (!isMixGenderAllowed(nextCategory) && gender === 'MIX') {
      setGender('Putra');
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedHome = homeTeam.trim();
    const trimmedAway = awayTeam.trim();
    const nextErrors: { homeTeam?: string; awayTeam?: string } = {};
    if (!trimmedHome) nextErrors.homeTeam = 'Team Home is required.';
    if (!trimmedAway) nextErrors.awayTeam = 'Team Away is required.';
    setErrors(nextErrors);
    if (nextErrors.homeTeam || nextErrors.awayTeam) return;

    setSaving(true);
    try {
      const saved = (await saveScrimmageSession({
        id: initialSession?.id,
        session_type: sessionType,
        home_team: trimmedHome,
        away_team: trimmedAway,
        category,
        gender: normalizeGenderForLevel(category, gender, 'Putra'),
        years: years.trim() ? parseInt(years, 10) : null,
        quarters: qNum,
        quarter_minutes: minNum,
        date: localDateTimeToIso(date),
        venue: venue.trim() || null,
        status,
        home_score: status === 'completed' ? homeScore : null,
        away_score: status === 'completed' ? awayScore : null,
        notes: notes.trim() || null,
        source: initialSession?.source || 'manual',
        created_at: initialSession?.created_at,
      })) as ScrimmageSession;
      onSaved(saved);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save scrimmage session');
    } finally {
      setSaving(false);
    }
  };

  const isInternal = sessionType === 'internal';

  return (
    <form onSubmit={e => { void handleSubmit(e); }} className="space-y-3.5">
      {!isEdit && (
        <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-border-subtle bg-elevated p-1">
          <button
            type="button"
            onClick={() => setInputMode('manual')}
            className={`cursor-pointer rounded-md py-1.5 text-xs font-semibold transition ${
              inputMode === 'manual' ? 'bg-card text-white border border-border-subtle' : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Manual Entry
          </button>
          <button
            type="button"
            onClick={() => {
              setInputMode('scan');
              if (onOpenScanner) onOpenScanner();
            }}
            className={`cursor-pointer rounded-md py-1.5 text-xs font-semibold transition ${
              inputMode === 'scan' ? 'bg-card text-white border border-border-subtle' : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Scan Box Score (PDF / Img)
          </button>
        </div>
      )}

      {inputMode === 'scan' && !isEdit && !onOpenScanner && (
        <div className="rounded-lg border border-brand/40 bg-brand/10 px-3 py-2.5 text-xs text-slate-200">
          Use the Scan Box Score button on the Scrimmage page to upload a PDF, JPG, or PNG box score.
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-300">Session Type</span>
        <div className="inline-flex rounded-lg border border-border-subtle bg-elevated p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setSessionType('scrimmage')}
            className={`cursor-pointer rounded-md px-3 py-1 font-semibold transition ${
              !isInternal ? 'bg-brand text-white' : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Scrimmage
          </button>
          <button
            type="button"
            onClick={() => setSessionType('internal')}
            className={`cursor-pointer rounded-md px-3 py-1 font-semibold transition ${
              isInternal ? 'bg-brand text-white' : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Internal Scrimmage
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className={LABEL_CLS} htmlFor="scr-home">Team Home <span className="text-rose-400">*</span></label>
          <input
            className={`${FIELD_CLS} ${errors.homeTeam ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-500/20' : ''}`}
            id="scr-home"
            autoFocus
            placeholder={isInternal ? 'e.g. White / Unit A' : 'e.g. The Lion Surabaya'}
            value={homeTeam}
            onChange={e => {
              setHomeTeam(e.target.value);
              if (errors.homeTeam) setErrors(prev => ({ ...prev, homeTeam: undefined }));
            }}
          />
          {errors.homeTeam && <div className="mt-1 text-xs text-rose-400">{errors.homeTeam}</div>}
        </div>
        <div>
          <label className={LABEL_CLS} htmlFor="scr-away">Team Away <span className="text-rose-400">*</span></label>
          <input
            className={`${FIELD_CLS} ${errors.awayTeam ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-500/20' : ''}`}
            id="scr-away"
            placeholder={isInternal ? 'e.g. Dark / Unit B' : 'e.g. Garuda Club'}
            value={awayTeam}
            onChange={e => {
              setAwayTeam(e.target.value);
              if (errors.awayTeam) setErrors(prev => ({ ...prev, awayTeam: undefined }));
            }}
          />
          {errors.awayTeam && <div className="mt-1 text-xs text-rose-400">{errors.awayTeam}</div>}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className={LABEL_CLS} htmlFor="scr-category">Category</label>
          <select
            className={FIELD_CLS}
            id="scr-category"
            value={category}
            onChange={e => handleCategoryChange(e.target.value)}
          >
            {BSM_LEVELS.map(level => (
              <option key={level} value={level}>{level}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={LABEL_CLS} htmlFor="scr-gender">Gender</label>
          <select
            className={FIELD_CLS}
            id="scr-gender"
            value={gender}
            onChange={e => setGender(e.target.value as 'Putra' | 'Putri' | 'MIX')}
          >
            {BSM_GENDERS.map(g => (
              <option key={g} value={g} disabled={g === 'MIX' && !allowMix}>
                {formatGenderLabel(g)}
              </option>
            ))}
          </select>
          <div className="mt-1 text-[11px] text-slate-400">
            {allowMix ? 'Men, Women, or MIX available.' : `MIX disabled for ${category}.`}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className={LABEL_CLS} htmlFor="scr-date">Date &amp; Time</label>
          <input
            className={FIELD_CLS}
            id="scr-date"
            type="datetime-local"
            value={date}
            onChange={e => setDate(e.target.value)}
          />
        </div>
        <div>
          <label className={LABEL_CLS} htmlFor="scr-venue">Venue</label>
          <input
            className={FIELD_CLS}
            id="scr-venue"
            placeholder="Gym / court name (optional)"
            value={venue}
            onChange={e => setVenue(e.target.value)}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className={LABEL_CLS} htmlFor="scr-years">Years</label>
          <input
            className={`${FIELD_CLS} font-mono tabular-nums`}
            id="scr-years"
            type="number"
            min="1990"
            max="2100"
            placeholder="2026"
            value={years}
            onChange={e => setYears(e.target.value)}
          />
        </div>
        <div>
          <label className={LABEL_CLS} htmlFor="scr-quarters">
            Format <span className="font-mono font-normal text-slate-400">({qNum} × {minNum} min)</span>
          </label>
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            <input
              className={`${FIELD_CLS} text-center font-mono tabular-nums`}
              id="scr-quarters"
              type="number"
              min="1"
              max="12"
              aria-label="Quarters"
              value={quarters}
              onChange={e => setQuarters(e.target.value)}
            />
            <span className="text-xs font-semibold text-slate-400">×</span>
            <input
              className={`${FIELD_CLS} text-center font-mono tabular-nums`}
              id="scr-minutes"
              type="number"
              min="1"
              max="60"
              aria-label="Minutes per quarter"
              value={quarterMinutes}
              onChange={e => setQuarterMinutes(e.target.value)}
            />
          </div>
          <div className="mt-1 flex justify-between px-1 text-[11px] text-slate-400">
            <span>Quarters</span>
            <span>Minutes</span>
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-border-subtle bg-elevated/60 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-semibold text-slate-200">Session Status</div>
            <div className="text-[11px] text-slate-400">Scores stay empty until completed.</div>
          </div>
          <div className="inline-flex rounded-lg border border-border-subtle bg-card p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setStatus('scheduled')}
              className={`cursor-pointer rounded-md px-2.5 py-1 font-semibold transition ${
                status === 'scheduled' ? 'bg-brand text-white' : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Scheduled
            </button>
            <button
              type="button"
              onClick={() => setStatus('completed')}
              className={`cursor-pointer rounded-md px-2.5 py-1 font-semibold transition ${
                status === 'completed' ? 'bg-brand text-white' : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Completed
            </button>
          </div>
        </div>

        {status === 'completed' && (
          <div className="grid grid-cols-2 gap-3 border-t border-border-subtle pt-2.5">
            <div>
              <label className={LABEL_CLS} htmlFor="scr-hscore">Home Score</label>
              <input
                className={`${FIELD_CLS} font-mono tabular-nums`}
                id="scr-hscore"
                type="number"
                min="0"
                placeholder="—"
                value={homeScore}
                onChange={e => setHomeScore(e.target.value)}
              />
            </div>
            <div>
              <label className={LABEL_CLS} htmlFor="scr-ascore">Away Score</label>
              <input
                className={`${FIELD_CLS} font-mono tabular-nums`}
                id="scr-ascore"
                type="number"
                min="0"
                placeholder="—"
                value={awayScore}
                onChange={e => setAwayScore(e.target.value)}
              />
            </div>
          </div>
        )}
      </div>

      <div>
        <label className={LABEL_CLS} htmlFor="scr-notes">Notes / Focus</label>
        <textarea
          className={`${FIELD_CLS} min-h-[72px] resize-y`}
          id="scr-notes"
          placeholder="e.g. Full-court press, transition offense, spacing"
          value={notes}
          onChange={e => setNotes(e.target.value)}
        />
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle pt-4">
        <button
          type="button"
          className="inline-flex min-h-[42px] flex-1 cursor-pointer items-center justify-center rounded-lg border border-border-subtle bg-elevated px-3.5 py-2 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-800 sm:min-h-0 sm:flex-none"
          onClick={onCancel}
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex min-h-[42px] flex-1 cursor-pointer items-center justify-center rounded-lg border border-transparent bg-brand px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-50 sm:min-h-0 sm:flex-none"
        >
          {saving ? 'Saving…' : isEdit ? 'Save Changes' : 'Create Scrimmage'}
        </button>
      </div>
    </form>
  );
}
