import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BSM_GENDERS,
  BSM_LEVELS,
  formatGenderLabel,
  isMixGenderAllowed,
  normalizeGenderForLevel,
} from '@/shared/config/constants.js';
import { uuid } from '@/shared/db/index.js';
import { AlertIcon, CheckIcon, PlusIcon, SaveIcon, TrashIcon, XIcon } from '@/components/ui';
import type { Player } from '@/types';
import {
  localDateTimeToIso,
  normalizeScrimmageStatRow,
  sumScrimmageStats,
  toLocalDateTimeInput,
  validateScrimmageStatRow,
} from './data.js';
import { buildReviewRowsFromScan, scanBoxScoreFile } from './scan.js';
import { replaceScrimmagePlayerStats, saveScrimmageSession } from './store.js';
import type {
  ScrimmageSession,
  ScrimmageSessionType,
  ScrimmageStatRecord,
  ScrimmageTeamSide,
} from './types';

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

interface ReviewRow extends Record<StatKey, number> {
  id: string;
  skip: boolean;
  player_id: string | null;
  matchType: string;
  player_name: string;
  scanned_name: string;
  jersey_number: string;
  scannedPts: number | null;
  scannedTrb: number | null;
}

interface ScrimmageScanPanelProps {
  existingSession?: ScrimmageSession | null;
  players: Player[];
  defaultHomeTeam?: string;
  onCancel: () => void;
  onError: (msg: string) => void;
  onSaved: (session: ScrimmageSession, savedStats: ScrimmageStatRecord[]) => void;
}

const INPUT_CLS =
  'h-9 w-full rounded-[7px] border border-border-subtle bg-elevated px-2.5 text-xs font-sans text-slate-100 placeholder:text-slate-500 outline-none focus:border-brand';

function formatBytes(bytes: number) {
  if (!bytes) return '0 KB';
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.round(bytes / 1024)} KB`;
}

export function ScrimmageScanPanel({
  existingSession,
  players,
  defaultHomeTeam = '',
  onCancel,
  onError,
  onSaved,
}: ScrimmageScanPanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fileName, setFileName] = useState('');
  const [fileMime, setFileMime] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [showPreview, setShowPreview] = useState(true);
  const [sizeNote, setSizeNote] = useState('');
  const [hasScan, setHasScan] = useState(false);

  // Session metadata (used when creating new session from scan)
  const [sessionType, setSessionType] = useState<ScrimmageSessionType>(
    existingSession?.session_type === 'internal' ? 'internal' : 'scrimmage',
  );
  const [homeTeam, setHomeTeam] = useState(existingSession?.home_team || defaultHomeTeam);
  const [awayTeam, setAwayTeam] = useState(existingSession?.away_team || '');
  const [homeScore, setHomeScore] = useState(
    existingSession?.home_score != null ? String(existingSession.home_score) : '',
  );
  const [awayScore, setAwayScore] = useState(
    existingSession?.away_score != null ? String(existingSession.away_score) : '',
  );
  const [category, setCategory] = useState(existingSession?.category || 'Club');
  const [gender, setGender] = useState<'Putra' | 'Putri' | 'MIX'>(
    (existingSession?.gender as 'Putra' | 'Putri' | 'MIX') || 'Putra',
  );
  const [dateInput, setDateInput] = useState(() => toLocalDateTimeInput(existingSession?.date || new Date()));
  const [venue, setVenue] = useState(existingSession?.venue || '');
  const [years, setYears] = useState(
    existingSession?.years != null ? String(existingSession.years) : String(new Date().getFullYear()),
  );
  const [quarters, setQuarters] = useState(String(existingSession?.quarters || 4));
  const [quarterMinutes, setQuarterMinutes] = useState(String(existingSession?.quarter_minutes || 10));

  const [reviewSide, setReviewSide] = useState<ScrimmageTeamSide>('home');
  const [homeRows, setHomeRows] = useState<ReviewRow[]>([]);
  const [awayRows, setAwayRows] = useState<ReviewRow[]>([]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const sortedPlayers = useMemo(
    () => [...players].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))),
    [players],
  );

  const allowMix = isMixGenderAllowed(category);

  const handleFile = async (file: File | null | undefined) => {
    if (!file) return;
    setScanning(true);
    setFileName(file.name);
    setFileMime(file.type || '');
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const objectUrl = URL.createObjectURL(file);
    setPreviewUrl(objectUrl);

    try {
      const result = await scanBoxScoreFile(file);
      setSizeNote(`${formatBytes(result.originalBytes)} → ${formatBytes(result.compressedBytes)}`);
      const detectedTeams = Array.isArray(result.teams) ? result.teams : [];
      if (detectedTeams.length === 0) {
        onError('No team box score rows were detected in this file. Try a clearer image or PDF.');
        return;
      }

      const first = detectedTeams[0];
      const second = detectedTeams[1] || null;

      if (!existingSession) {
        if (first?.team_name) setHomeTeam(String(first.team_name).trim());
        if (second?.team_name) setAwayTeam(String(second.team_name).trim());
        if (result.date) setDateInput(toLocalDateTimeInput(`${result.date}T12:00:00`));
        if (result.venue) setVenue(String(result.venue).trim());
      }
      if (first?.score != null) setHomeScore(String(first.score));
      if (second?.score != null) setAwayScore(String(second.score));

      setHomeRows(buildReviewRowsFromScan(first?.players || [], players, uuid) as ReviewRow[]);
      setAwayRows(second ? (buildReviewRowsFromScan(second.players || [], players, uuid) as ReviewRow[]) : []);
      setReviewSide('home');
      setHasScan(true);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to scan box score');
    } finally {
      setScanning(false);
    }
  };

  const handleSwapSides = () => {
    setHomeTeam(awayTeam);
    setAwayTeam(homeTeam);
    setHomeScore(awayScore);
    setAwayScore(homeScore);
    setHomeRows(awayRows);
    setAwayRows(homeRows);
  };

  const activeRows = reviewSide === 'home' ? homeRows : awayRows;
  const setActiveRows = reviewSide === 'home' ? setHomeRows : setAwayRows;

  const updateRow = (idx: number, patch: Partial<ReviewRow>) => {
    setActiveRows(prev => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const handleAddBlankRow = () => {
    setActiveRows(prev => [
      ...prev,
      {
        id: uuid(),
        skip: false,
        player_id: null,
        matchType: 'unmatched',
        player_name: '',
        scanned_name: '',
        jersey_number: '',
        pm2: 0, pa2: 0, pm3: 0, pa3: 0, ftm: 0, fta: 0,
        orb: 0, drb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0,
        scannedPts: null,
        scannedTrb: null,
      },
    ]);
  };

  const includedRows = activeRows.filter(r => !r.skip);
  const totals = sumScrimmageStats(includedRows);
  const activeScoreStr = reviewSide === 'home' ? homeScore : awayScore;
  const activeScoreNum = activeScoreStr.trim() === '' ? null : parseInt(activeScoreStr, 10);
  const warnCount = includedRows.filter(r => {
    const n = normalizeScrimmageStatRow(r);
    const hasBasicErr = validateScrimmageStatRow(r).length > 0;
    const ptsMismatch = r.scannedPts != null && n.pts !== r.scannedPts;
    return hasBasicErr || ptsMismatch;
  }).length;

  const handleSave = async () => {
    const finalHome = (existingSession?.home_team || homeTeam).trim();
    const finalAway = (existingSession?.away_team || awayTeam).trim();
    if (!existingSession && (!finalHome || !finalAway)) {
      onError('Team Home and Team Away names are required before saving.');
      return;
    }

    const activeHome = homeRows.filter(r => !r.skip);
    const activeAway = awayRows.filter(r => !r.skip);
    if (activeHome.length === 0 && activeAway.length === 0) {
      onError('Keep at least one player row to save.');
      return;
    }

    setSaving(true);
    try {
      const homePtsSum = sumScrimmageStats(activeHome).pts;
      const awayPtsSum = sumScrimmageStats(activeAway).pts;
      const parsedHomeScore = homeScore.trim() === '' ? (activeHome.length > 0 ? homePtsSum : null) : parseInt(homeScore, 10);
      const parsedAwayScore = awayScore.trim() === '' ? (activeAway.length > 0 ? awayPtsSum : null) : parseInt(awayScore, 10);

      const savedSession = (await saveScrimmageSession({
        ...(existingSession || {}),
        id: existingSession?.id,
        session_type: existingSession ? existingSession.session_type : sessionType,
        home_team: finalHome,
        away_team: finalAway,
        category: existingSession ? existingSession.category : category,
        gender: existingSession
          ? existingSession.gender
          : normalizeGenderForLevel(category, gender, 'Putra'),
        years: existingSession ? existingSession.years : (years.trim() ? parseInt(years, 10) : null),
        quarters: existingSession ? existingSession.quarters : Math.min(12, Math.max(1, parseInt(quarters, 10) || 4)),
        quarter_minutes: existingSession ? existingSession.quarter_minutes : Math.min(60, Math.max(1, parseInt(quarterMinutes, 10) || 10)),
        date: existingSession ? existingSession.date : localDateTimeToIso(dateInput),
        venue: existingSession ? existingSession.venue : (venue.trim() || null),
        status: 'completed',
        home_score: parsedHomeScore,
        away_score: parsedAwayScore,
        source: 'scan',
      })) as ScrimmageSession;

      const savedAll: ScrimmageStatRecord[] = [];
      if (activeHome.length > 0) {
        const resHome = (await replaceScrimmagePlayerStats(savedSession.id, 'home', activeHome)) as ScrimmageStatRecord[];
        savedAll.push(...resHome);
      }
      if (activeAway.length > 0) {
        const resAway = (await replaceScrimmagePlayerStats(savedSession.id, 'away', activeAway)) as ScrimmageStatRecord[];
        savedAll.push(...resAway);
      }

      onSaved(savedSession, savedAll);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save scanned box score');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-2xl border border-brand/40 bg-surface p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="m-0 text-base font-extrabold text-white">Scan Box Score (PDF / JPG / PNG)</h2>
            <span className="rounded border border-brand/40 bg-brand/15 px-2 py-0.5 text-[10px] font-semibold tracking-wider text-brand-light uppercase">
              Review Before Save
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            Files are processed directly and never stored in Supabase Storage. Official player records stay untouched.
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-border-subtle bg-elevated px-2.5 text-xs font-medium text-slate-300 hover:text-white"
        >
          <XIcon size={13} /> Close Scanner
        </button>
      </div>

      {/* Upload Dropzone */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={e => {
          void handleFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={e => {
          void handleFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {!hasScan && (
        <div
          onDragOver={e => e.preventDefault()}
          onDrop={e => {
            e.preventDefault();
            void handleFile(e.dataTransfer.files?.[0]);
          }}
          className="rounded-xl border-2 border-dashed border-brand/50 bg-elevated/50 px-5 py-10 text-center space-y-3"
        >
          {scanning ? (
            <div className="flex flex-col items-center gap-2">
              <div className="spinner" />
              <div className="text-sm font-semibold text-white">Scanning {fileName}…</div>
              <div className="text-xs text-slate-400">Extracting teams, player rows, and box score numbers.</div>
            </div>
          ) : (
            <>
              <div className="text-sm font-bold text-white">Drag &amp; drop box score PDF, JPG, or PNG here</div>
              <div className="text-xs text-slate-400">Images are automatically compressed (max 1600px JPEG) before upload.</div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-blue-500"
                >
                  Choose File
                </button>
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-card px-4 text-xs font-medium text-slate-200 hover:text-white"
                >
                  Open Camera
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {hasScan && (
        <div className="space-y-4">
          {/* File Status Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-elevated/60 px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="truncate font-semibold text-slate-100">{fileName}</span>
              {sizeNote && <span className="font-mono text-slate-400">({sizeNote})</span>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowPreview(v => !v)}
                className="cursor-pointer rounded-md border border-border-subtle bg-card px-2.5 py-1 text-xs font-medium text-slate-200 hover:text-white"
              >
                {showPreview ? 'Hide Preview' : 'Show Preview'}
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="cursor-pointer rounded-md border border-border-subtle bg-card px-2.5 py-1 text-xs font-medium text-slate-200 hover:text-white"
              >
                Scan Another File
              </button>
              <button
                type="button"
                onClick={handleSwapSides}
                className="cursor-pointer rounded-md border border-border-subtle bg-card px-2.5 py-1 text-xs font-medium text-brand-light hover:text-white"
              >
                Swap Home ↔ Away
              </button>
            </div>
          </div>

          {/* Original File Preview */}
          {showPreview && previewUrl && (
            <div className="rounded-xl border border-border-subtle bg-card p-2">
              {fileMime === 'application/pdf' ? (
                <iframe
                  title="Scanned PDF preview"
                  src={previewUrl}
                  className="h-[320px] w-full rounded-lg border border-border-subtle bg-white"
                />
              ) : (
                <img
                  src={previewUrl}
                  alt="Scanned box score preview"
                  className="mx-auto max-h-[360px] w-auto rounded-lg object-contain"
                />
              )}
            </div>
          )}

          {/* Session Metadata (only when creating a new session) */}
          {!existingSession && (
            <div className="rounded-xl border border-border-subtle bg-card p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold tracking-wider text-slate-300 uppercase">New Session Details</span>
                <div className="inline-flex rounded-lg border border-border-subtle bg-elevated p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setSessionType('scrimmage')}
                    className={`cursor-pointer rounded-md px-2.5 py-1 font-semibold ${
                      sessionType === 'scrimmage' ? 'bg-brand text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Scrimmage
                  </button>
                  <button
                    type="button"
                    onClick={() => setSessionType('internal')}
                    className={`cursor-pointer rounded-md px-2.5 py-1 font-semibold ${
                      sessionType === 'internal' ? 'bg-brand text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Internal Scrimmage
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-400">Team Home *</label>
                  <input className={INPUT_CLS} value={homeTeam} onChange={e => setHomeTeam(e.target.value)} placeholder="Home team" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-400">Team Away *</label>
                  <input className={INPUT_CLS} value={awayTeam} onChange={e => setAwayTeam(e.target.value)} placeholder="Away team" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-400">Category</label>
                  <select
                    className={INPUT_CLS}
                    value={category}
                    onChange={e => {
                      const next = e.target.value;
                      setCategory(next);
                      if (!isMixGenderAllowed(next) && gender === 'MIX') setGender('Putra');
                    }}
                  >
                    {BSM_LEVELS.map(level => <option key={level} value={level}>{level}</option>)}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-400">Gender</label>
                  <select
                    className={INPUT_CLS}
                    value={gender}
                    onChange={e => setGender(e.target.value as 'Putra' | 'Putri' | 'MIX')}
                  >
                    {BSM_GENDERS.map(g => (
                      <option key={g} value={g} disabled={g === 'MIX' && !allowMix}>
                        {formatGenderLabel(g)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-400">Date &amp; Time</label>
                  <input className={INPUT_CLS} type="datetime-local" value={dateInput} onChange={e => setDateInput(e.target.value)} />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-400">Venue</label>
                  <input className={INPUT_CLS} value={venue} onChange={e => setVenue(e.target.value)} placeholder="Gym / court" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-400">Years</label>
                  <input className={`${INPUT_CLS} font-mono`} type="number" value={years} onChange={e => setYears(e.target.value)} />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-400">Format (Q × Min)</label>
                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
                    <input className={`${INPUT_CLS} text-center font-mono`} type="number" min="1" max="12" value={quarters} onChange={e => setQuarters(e.target.value)} />
                    <span className="text-xs text-slate-400">×</span>
                    <input className={`${INPUT_CLS} text-center font-mono`} type="number" min="1" max="60" value={quarterMinutes} onChange={e => setQuarterMinutes(e.target.value)} />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Review Team Switcher + Checks */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-border-subtle bg-elevated p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setReviewSide('home')}
                  className={`cursor-pointer rounded-md px-3 py-1 font-semibold ${
                    reviewSide === 'home' ? 'bg-brand text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Home: {homeTeam || 'Team A'} ({homeRows.filter(r => !r.skip).length})
                </button>
                <button
                  type="button"
                  onClick={() => setReviewSide('away')}
                  className={`cursor-pointer rounded-md px-3 py-1 font-semibold ${
                    reviewSide === 'away' ? 'bg-brand text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Away: {awayTeam || 'Team B'} ({awayRows.filter(r => !r.skip).length})
                </button>
              </div>
              {warnCount > 0 ? (
                <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-300">
                  <AlertIcon size={12} /> {warnCount} row{warnCount === 1 ? '' : 's'} need check
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-xs font-semibold text-emerald-300">
                  <CheckIcon size={12} /> Ready
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-400">
                Score:
                <input
                  type="number"
                  min="0"
                  placeholder="—"
                  value={activeScoreStr}
                  onChange={e => (reviewSide === 'home' ? setHomeScore(e.target.value) : setAwayScore(e.target.value))}
                  className="ml-1.5 h-7 w-16 rounded border border-border-subtle bg-elevated px-2 text-center font-mono text-xs text-slate-100 outline-none focus:border-brand"
                />
              </span>
              <span className="text-slate-400">
                Sum: <strong className="font-mono text-emerald-400 tabular-nums">{totals.pts}</strong>
              </span>
              {activeScoreNum != null && activeScoreNum !== totals.pts && (
                <span className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 font-semibold text-amber-300">
                  Diff {totals.pts - activeScoreNum > 0 ? '+' : ''}{totals.pts - activeScoreNum}
                </span>
              )}
              <button
                type="button"
                onClick={handleAddBlankRow}
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-border-subtle bg-elevated px-2 text-xs font-medium text-slate-200 hover:text-white"
              >
                <PlusIcon size={11} /> Add Row
              </button>
            </div>
          </div>

          {/* Review Editable Grid */}
          <div className="overflow-x-auto rounded-xl border border-border-subtle">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-elevated text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                <tr>
                  <th className="min-w-[230px] px-3 py-2.5">Player &amp; Roster Match</th>
                  {STAT_COLS.map(col => (
                    <th key={col.key} className="px-1.5 py-2.5 text-center">{col.label}</th>
                  ))}
                  <th className="px-2 py-2.5 text-right">TRB</th>
                  <th className="px-2 py-2.5 text-right">PTS</th>
                  <th className="px-2 py-2.5 text-center">Check</th>
                  <th className="px-2 py-2.5 text-center">Skip</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle tabular-nums">
                {activeRows.length === 0 ? (
                  <tr>
                    <td colSpan={STAT_COLS.length + 5} className="px-4 py-8 text-center text-xs text-slate-400">
                      No rows on this side. Click “Add Row” if needed.
                    </td>
                  </tr>
                ) : (
                  activeRows.map((r, idx) => {
                    const n = normalizeScrimmageStatRow(r);
                    const issues = validateScrimmageStatRow(r);
                    const ptsMismatch = r.scannedPts != null && n.pts !== r.scannedPts;
                    const rowWarn = !r.skip && (issues.length > 0 || ptsMismatch);
                    return (
                      <tr key={r.id} className={r.skip ? 'opacity-40' : rowWarn ? 'bg-amber-500/10' : 'hover:bg-elevated/40'}>
                        <td className="px-2.5 py-1.5">
                          <div className="flex flex-col gap-1">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                placeholder="#"
                                value={r.jersey_number}
                                onChange={e => updateRow(idx, { jersey_number: e.target.value })}
                                className="w-10 rounded border border-border-subtle bg-card px-1 py-0.5 text-center font-mono text-xs text-slate-100 outline-none focus:border-brand"
                              />
                              <input
                                type="text"
                                placeholder="Player name"
                                value={r.player_name}
                                onChange={e => updateRow(idx, { player_name: e.target.value })}
                                className="min-w-0 flex-1 rounded border border-border-subtle bg-card px-2 py-0.5 text-xs text-slate-100 outline-none focus:border-brand"
                              />
                            </div>
                            <select
                              className={`h-6 rounded border px-1.5 text-[11px] outline-none ${
                                r.player_id
                                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                                  : 'border-amber-500/40 bg-card text-amber-300'
                              }`}
                              value={r.player_id || ''}
                              onChange={e => {
                                const pid = e.target.value || null;
                                const p = pid ? players.find(pl => pl.id === pid) : null;
                                updateRow(idx, {
                                  player_id: pid,
                                  matchType: pid ? 'manual' : 'unmatched',
                                  player_name: p ? p.name : r.scanned_name || r.player_name,
                                  jersey_number: p?.number != null && !r.jersey_number ? String(p.number) : r.jersey_number,
                                });
                              }}
                            >
                              <option value="">Save as Guest (don&apos;t alter roster)</option>
                              {sortedPlayers.map(p => (
                                <option key={p.id} value={p.id}>
                                  Link: {p.number ? `#${p.number} ` : ''}{p.name}
                                </option>
                              ))}
                            </select>
                          </div>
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
                                disabled={r.skip}
                                value={r[col.key]}
                                onFocus={e => e.target.select()}
                                onChange={e => updateRow(idx, { [col.key]: Math.max(0, parseInt(e.target.value, 10) || 0) })}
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
                        <td className={`px-2 py-1.5 text-right font-mono font-bold ${ptsMismatch ? 'text-amber-300' : 'text-emerald-400'}`}>
                          {n.pts}
                          {ptsMismatch && (
                            <div className="text-[10px] font-normal text-amber-300">sheet: {r.scannedPts}</div>
                          )}
                        </td>
                        <td className="px-2 py-1.5 text-center whitespace-nowrap">
                          {issues.length > 0 ? (
                            <span className="rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-rose-300">
                              {issues[0]}
                            </span>
                          ) : ptsMismatch ? (
                            <span className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-300">
                              PTS≠Sheet
                            </span>
                          ) : (
                            <span className="text-[11px] font-semibold text-emerald-400">OK</span>
                          )}
                        </td>
                        <td className="px-2 py-1.5 text-center">
                          <button
                            type="button"
                            onClick={() => updateRow(idx, { skip: !r.skip })}
                            className={`inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md ${
                              r.skip ? 'bg-slate-700 text-slate-200' : 'text-slate-400 hover:bg-elevated hover:text-rose-300'
                            }`}
                            title={r.skip ? 'Restore row' : 'Skip row'}
                          >
                            <TrashIcon size={12} />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot className="border-t border-border-subtle bg-elevated font-bold tabular-nums">
                <tr>
                  <td className="px-3 py-2 text-slate-100">
                    TOTAL ({includedRows.length} players)
                  </td>
                  {STAT_COLS.map(col => (
                    <td key={col.key} className="px-1 py-2 text-center font-mono text-slate-200">
                      {totals[col.key]}
                    </td>
                  ))}
                  <td className="px-2 py-2 text-right font-mono text-slate-100">{totals.trb}</td>
                  <td className="px-2 py-2 text-right font-mono text-emerald-400">{totals.pts}</td>
                  <td colSpan={2} className="px-2 py-2 text-center text-[11px] text-slate-400">
                    FG {totals.fgm}/{totals.fga}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle pt-3">
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex h-9 cursor-pointer items-center rounded-lg border border-border-subtle bg-elevated px-3.5 text-xs font-medium text-slate-200 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => { void handleSave(); }}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <SaveIcon size={13} />
              <span>{saving ? 'Saving…' : 'Save Scanned Box Score'}</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
