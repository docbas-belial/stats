// ============================================================
// SCRIMMAGE BOX SCORE SCANNER HELPERS
// Compresses images client-side, calls /api/scan-boxscore,
// applies FG - 3P fallback math, and auto-matches players.
// ============================================================

export const ALLOWED_SCAN_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
];

const MAX_PDF_BYTES = 6 * 1024 * 1024;

function toNonNegInt(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.max(0, n) : null;
}

function normalizeName(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeJersey(value) {
  return String(value ?? '')
    .replace(/^#/, '')
    .trim();
}

function tokenOverlapScore(a, b) {
  const tokensA = new Set(normalizeName(a).split(' ').filter(t => t.length >= 2));
  const tokensB = new Set(normalizeName(b).split(' ').filter(t => t.length >= 2));
  if (!tokensA.size || !tokensB.size) return 0;
  let shared = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) shared++;
  }
  return (2 * shared) / (tokensA.size + tokensB.size);
}

/**
 * Normalize one player row returned by Gemini Vision.
 * Applies `2P = FG - 3P` when only total FG & 3P columns are present,
 * and `DRB = TRB - ORB` when only TRB/ORB are provided.
 */
export function normalizeScannedPlayerRow(raw = {}) {
  const fgm = toNonNegInt(raw.fgm);
  const fga = toNonNegInt(raw.fga);
  const pm3 = toNonNegInt(raw.pm3) ?? 0;
  const pa3 = toNonNegInt(raw.pa3) ?? 0;

  let pm2 = toNonNegInt(raw.pm2);
  let pa2 = toNonNegInt(raw.pa2);
  if (pm2 === null) {
    pm2 = fgm !== null ? Math.max(0, fgm - pm3) : 0;
  }
  if (pa2 === null) {
    pa2 = fga !== null ? Math.max(0, fga - pa3) : 0;
  }

  const ftm = toNonNegInt(raw.ftm) ?? 0;
  const fta = toNonNegInt(raw.fta) ?? 0;
  const orb = toNonNegInt(raw.orb) ?? 0;
  const rawDrb = toNonNegInt(raw.drb);
  const rawTrb = toNonNegInt(raw.trb);
  const drb = rawDrb !== null ? rawDrb : (rawTrb !== null ? Math.max(0, rawTrb - orb) : 0);

  return {
    jersey_number: normalizeJersey(raw.jersey_number),
    player_name: String(raw.name || raw.player_name || '').trim() || 'Unknown Player',
    pm2,
    pa2,
    pm3,
    pa3,
    ftm,
    fta,
    orb,
    drb,
    ast: toNonNegInt(raw.ast) ?? 0,
    stl: toNonNegInt(raw.stl) ?? 0,
    blk: toNonNegInt(raw.blk) ?? 0,
    tov: toNonNegInt(raw.tov) ?? 0,
    pf: toNonNegInt(raw.pf) ?? 0,
    scannedPts: toNonNegInt(raw.pts),
    scannedTrb: rawTrb,
  };
}

/**
 * Attempt to match a scanned player row against the read-only `players` roster.
 */
export function matchScannedPlayerToRoster(scannedRow, players = [], usedIds = new Set()) {
  const sName = normalizeName(scannedRow?.player_name || scannedRow?.name);
  const sNum = normalizeJersey(scannedRow?.jersey_number);
  const pool = (Array.isArray(players) ? players : []).filter(p => p?.id && !usedIds.has(p.id));

  if (!sName && !sNum) {
    return { player_id: null, matchType: 'unmatched' };
  }

  // 1. Exact normalized name match
  if (sName) {
    const exact = pool.find(p => normalizeName(p.name) === sName);
    if (exact) return { player_id: exact.id, matchType: 'exact_name' };
  }

  // 2. Same jersey number + any name overlap
  if (sNum) {
    const sameNum = pool.filter(p => normalizeJersey(p.number) === sNum);
    if (sameNum.length > 0 && sName) {
      let best = null;
      let bestScore = 0;
      for (const p of sameNum) {
        const score = tokenOverlapScore(sName, p.name);
        if (score > bestScore) {
          bestScore = score;
          best = p;
        }
      }
      if (best && bestScore >= 0.4) {
        return { player_id: best.id, matchType: 'number_name' };
      }
    }
  }

  // 3. Strong fuzzy token match
  if (sName) {
    let best = null;
    let bestScore = 0;
    for (const p of pool) {
      const score = tokenOverlapScore(sName, p.name);
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    if (best && bestScore >= 0.65) {
      return { player_id: best.id, matchType: 'fuzzy_name' };
    }
  }

  return { player_id: null, matchType: 'unmatched' };
}

/**
 * Convert scanned team players into review rows matched against `players`.
 */
export function buildReviewRowsFromScan(rawPlayers = [], players = [], makeId = () => `scan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`) {
  const usedIds = new Set();
  return (Array.isArray(rawPlayers) ? rawPlayers : []).map(raw => {
    const n = normalizeScannedPlayerRow(raw);
    const match = matchScannedPlayerToRoster(n, players, usedIds);
    if (match.player_id) usedIds.add(match.player_id);
    const linkedPlayer = match.player_id ? players.find(p => p.id === match.player_id) : null;

    return {
      id: makeId(),
      skip: false,
      player_id: match.player_id,
      matchType: match.matchType,
      player_name: linkedPlayer?.name || n.player_name,
      scanned_name: n.player_name,
      jersey_number: n.jersey_number || (linkedPlayer?.number != null ? String(linkedPlayer.number) : ''),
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
      scannedPts: n.scannedPts,
      scannedTrb: n.scannedTrb,
    };
  });
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Prepare a PDF or compressed JPEG payload for `/api/scan-boxscore`.
 */
export async function prepareFileForScan(file, maxSide = 1600, quality = 0.82) {
  if (!file) throw new Error('Select a box score file first.');
  const mimeType = String(file.type || '').toLowerCase();
  if (!ALLOWED_SCAN_MIME_TYPES.includes(mimeType)) {
    throw new Error('Unsupported file format. Please select a PDF, JPG, PNG, or WebP file.');
  }

  if (mimeType === 'application/pdf') {
    if (file.size > MAX_PDF_BYTES) {
      throw new Error('PDF is larger than 6 MB. Try exporting a smaller file or uploading a screenshot.');
    }
    const buffer = await file.arrayBuffer();
    return {
      mimeType: 'application/pdf',
      data: arrayBufferToBase64(buffer),
      originalBytes: file.size,
      compressedBytes: file.size,
    };
  }

  // Compress images via canvas to stay fast and cheap
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not decode image file.'));
    el.src = dataUrl;
  });

  const scale = Math.min(1, maxSide / Math.max(img.width, img.height, 1));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available in this browser.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const jpegDataUrl = canvas.toDataURL('image/jpeg', quality);
  const base64 = jpegDataUrl.split(',')[1] || '';
  const compressedBytes = Math.floor((base64.length * 3) / 4);

  return {
    mimeType: 'image/jpeg',
    data: base64,
    originalBytes: file.size,
    compressedBytes,
  };
}

/**
 * Send compressed file payload to `/api/scan-boxscore` and return structured box score data.
 */
export async function scanBoxScoreFile(file) {
  const prepared = await prepareFileForScan(file);
  const resp = await fetch('/api/scan-boxscore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mimeType: prepared.mimeType,
      data: prepared.data,
    }),
  });

  const payload = await resp.json().catch(() => null);
  if (!resp.ok) {
    throw new Error(payload?.error || `Scan failed (HTTP ${resp.status}).`);
  }

  return {
    date: payload?.date || null,
    venue: payload?.venue || null,
    teams: Array.isArray(payload?.teams) ? payload.teams : [],
    model: payload?.model || '',
    originalBytes: prepared.originalBytes,
    compressedBytes: prepared.compressedBytes,
    mimeType: prepared.mimeType,
  };
}
