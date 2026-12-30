// ============================================================
// VIDEO ANALYSIS → DIGITAL STRATEGY BOARD BRIDGE
// Projects tracked Circle annotations via 3x3 homography into
// native FIBA 1500x1400 Strategy Board frames (PLAY PARTS).
// ============================================================
import { navigate } from '../../app/router.js';
import { getSupabaseClient, isSupabaseEnabled } from '../../shared/db/index.js';
import {
  boardState,
  loadFrameIntoState,
  makeFrame,
  pushUndoSnapshot,
  readSavedPlays,
  setBoardSyncUser,
  writeSavedPlays,
} from '../board/state.js';
import { pushBoardPlayToCloud } from '../board/sync.js';
import { getHomographyAtTime, projectScreenPctToFiba } from './court-homography.js';
import { getAnnotationsForCut } from './telestrator/constants.js';
import { getCirclePositionAtTime } from './telestrator/keyframes.js';
import { fmtTime } from './constants.js';

/** Build evenly spaced sample timestamps across [start, end] capped to keep Board editable. */
export function buildBoardSampleTimes(startSec, endSec, { intervalSec = 1.2, maxFrames = 7 } = {}) {
  const start = Math.max(0, Number(startSec) || 0);
  const end = Math.max(start, Number(endSec) || start);
  const dur = end - start;
  if (dur < 0.25) return [Math.round(start * 100) / 100];

  const idealCount = Math.ceil(dur / Math.max(0.5, intervalSec)) + 1;
  const count = Math.max(2, Math.min(maxFrames, idealCount));
  const times = [];
  for (let i = 0; i < count; i += 1) {
    const t = i === count - 1 ? end : start + (dur * i) / (count - 1);
    times.push(Math.round(t * 100) / 100);
  }
  return times;
}

/** Build a compact label fitting inside Strategy Board offense/defense tokens. */
function buildBoardTokenLabel(ann, fallbackIdx) {
  const jersey = String(ann?.jersey || '').trim();
  if (jersey) return jersey.slice(0, 3);
  const cleanName = String(ann?.name || '').trim();
  if (cleanName) return cleanName.split(/\s+/)[0].slice(0, 3).toUpperCase();
  return String(fallbackIdx + 1);
}

/**
 * Pure converter: transforms a Cut + its overlapping Circle annotations + Court calibration
 * into a Strategy Board play object ready for `SAVED PLAYS` and `PLAY PARTS`.
 * @returns {{ ok: true, play: object } | { ok: false, reason: string }}
 */
export function buildBoardPlayFromCut({
  cut,
  annotations,
  calibration,
  intervalSec = 1.2,
  maxFrames = 7,
}) {
  if (!cut) return { ok: false, reason: 'Cut not found.' };
  const start = Number(cut.start) || 0;
  const end = Math.max(start, Number(cut.end) || start);

  if (!calibration || !getHomographyAtTime(calibration, start)) {
    return { ok: false, reason: 'Calibrate the court first using the Court button.' };
  }

  const cutAnns = getAnnotationsForCut(annotations, cut);
  const circles = cutAnns.filter(a => a?.type === 'circle');
  if (!circles.length) {
    return { ok: false, reason: 'Add at least 1 Player Circle inside this cut first.' };
  }

  const sampleTimes = buildBoardSampleTimes(start, end, { intervalSec, maxFrames });

  const frames = sampleTimes.map((t) => {
    const homography = getHomographyAtTime(calibration, t);
    const tokens = [];
    if (homography?.screenToFiba) {
      circles.forEach((ann, idx) => {
        const pos = getCirclePositionAtTime(ann, t);
        const projected = projectScreenPctToFiba(homography.screenToFiba, pos.x, pos.y);
        if (!projected) return;
        const kind = ann.role === 'defense' ? 'defense' : 'offense';
        tokens.push({
          id: `va_${ann.id || idx}`,
          kind,
          label: buildBoardTokenLabel(ann, idx),
          x: Math.round(projected.x),
          y: Math.round(projected.y),
          ...(kind === 'defense' ? { rotation: 180 } : {}),
        });
      });
    }
    return makeFrame(tokens, [], `${fmtTime(t)}`);
  }).filter(f => f.tokens.length > 0);

  if (!frames.length) {
    return { ok: false, reason: 'Could not project player positions onto the FIBA court.' };
  }

  const baseName = String(cut.tag || 'Play').trim() || 'Play';
  const playName = `${baseName} (${fmtTime(start)}–${fmtTime(end)})`;

  const legend = circles.map((ann, idx) => {
    const roleTag = ann.role === 'defense' ? 'D' : 'O';
    const label = String(ann.name || '').trim() || (ann.jersey ? `#${ann.jersey}` : `P${idx + 1}`);
    return `${label} (${roleTag})`;
  }).join(', ');
  const noteParts = [];
  if (cut.note && String(cut.note).trim() && String(cut.note).trim() !== baseName) {
    noteParts.push(String(cut.note).trim());
  }
  if (legend) noteParts.push(`Players: ${legend}`);

  const play = {
    id: `play_va_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: playName,
    notes: noteParts.join(' · '),
    courtMode: 'half',
    tokens: JSON.parse(JSON.stringify(frames[0].tokens)),
    strokes: [],
    frames,
    updatedAt: new Date().toISOString(),
  };

  return { ok: true, play };
}

/**
 * Save a converted play into Strategy Board's SAVED PLAYS (plus lazy 1-row cloud sync when logged in),
 * load it into the active Board canvas, and navigate to #board.
 */
export async function sendPlayToBoard(play) {
  if (isSupabaseEnabled()) {
    const sb = getSupabaseClient();
    if (sb) {
      try {
        const { data } = await sb.auth.getSession();
        if (data?.session?.user?.id) {
          setBoardSyncUser(data.session.user.id);
        }
      } catch {
        // Proceed locally if auth check fails.
      }
    }
  }

  const plays = readSavedPlays();
  const existingIdx = plays.findIndex(p => p.name.toLowerCase() === play.name.toLowerCase());
  const savedEntry = existingIdx >= 0
    ? { ...plays[existingIdx], ...play, id: plays[existingIdx].id }
    : play;

  if (existingIdx >= 0) plays[existingIdx] = savedEntry;
  else plays.unshift(savedEntry);

  writeSavedPlays(plays);
  pushBoardPlayToCloud(savedEntry);

  pushUndoSnapshot();
  boardState.courtMode = 'half';
  boardState.playName = savedEntry.name;
  boardState.notes = savedEntry.notes || '';
  boardState.frames = JSON.parse(JSON.stringify(savedEntry.frames));
  loadFrameIntoState(0);

  navigate('board');
  return savedEntry;
}
