// ============================================================
// SCRIMMAGE DATA HELPERS (PURE CALCULATIONS & VALIDATION)
// Scrimmage sessions live in isolated `scrimmage_*` tables,
// completely separate from official `matches` and `player_match_stats`.
// ============================================================

function pct(made, attempts) {
  return attempts > 0 ? `${((made / attempts) * 100).toFixed(1)}%` : '—';
}

function computeEfficiency(s) {
  return (s.pts || 0) + (s.trb || 0) + (s.ast || 0) + (s.stl || 0) + (s.blk || 0)
    - Math.max((s.fga || 0) - (s.fgm || 0), 0)
    - Math.max((s.fta || 0) - (s.ftm || 0), 0)
    - (s.tov || 0);
}

/**
 * Format a Date/ISO string into a local `YYYY-MM-DDTHH:mm` value
 * suitable for `<input type="datetime-local">` without UTC drift.
 * @param {Date | string | number} [value]
 */
export function toLocalDateTimeInput(value = new Date()) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return toLocalDateTimeInput(new Date());
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Convert a local `datetime-local` string into a valid ISO timestamp.
 */
export function localDateTimeToIso(value) {
  if (!value) return new Date().toISOString();
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

export const SCRIMMAGE_SHOTS_KEY = 'ys_scrimmage_shots_v1';

export function readScrimmageShotsMap() {
  try {
    const raw = localStorage.getItem(SCRIMMAGE_SHOTS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writeScrimmageShotsMap(map) {
  try {
    localStorage.setItem(SCRIMMAGE_SHOTS_KEY, JSON.stringify(map || {}));
  } catch {
    // Ignore storage quota errors
  }
}

export function getScrimmageShots(matchId) {
  if (!matchId) return [];
  const map = readScrimmageShotsMap();
  return Array.isArray(map[matchId]) ? map[matchId] : [];
}

export function saveScrimmageShots(matchId, shots) {
  if (!matchId) return;
  const map = readScrimmageShotsMap();
  map[matchId] = Array.isArray(shots) ? shots : [];
  writeScrimmageShotsMap(map);
}

export function getCombinedScrimmageShots(matches = [], selectedMatchId = '') {
  const map = readScrimmageShotsMap();
  if (selectedMatchId) return Array.isArray(map[selectedMatchId]) ? map[selectedMatchId] : [];
  const out = [];
  for (const m of matches) {
    const list = map[m.id];
    if (Array.isArray(list)) {
      for (const s of list) out.push({ ...s, matchId: m.id });
    }
  }
  return out;
}

/** Legacy filter kept for compatibility with existing callers/tests. */
export function filterScrimmageMatches(matches = []) {
  return (Array.isArray(matches) ? matches : [])
    .filter(m => String(m?.category || '').toLowerCase() === 'scrimmage')
    .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
}

export function filterScrimmageSessions(sessions = [], filters = {}) {
  const { category = '', gender = '', years = '', sessionType = '' } = filters;
  return (Array.isArray(sessions) ? sessions : [])
    .filter(s => {
      if (category && s.category !== category) return false;
      if (gender && s.gender !== gender) return false;
      if (years && String(s.years ?? '') !== String(years)) return false;
      if (sessionType && s.session_type !== sessionType) return false;
      return true;
    })
    .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
}

export function filterScrimmageShots(shots = [], filters = {}) {
  const { teamSide = '', period = '', playerKey = '' } = filters;
  return (Array.isArray(shots) ? shots : []).filter(s => {
    const side = s.team_side || s.team || 'home';
    if (teamSide && side !== teamSide) return false;
    if (period && Number(s.period) !== Number(period)) return false;
    if (playerKey) {
      const pid = s.player_id || '';
      const pname = String(s.player_name || s.playerName || '').trim().toLowerCase();
      const target = String(playerKey).trim();
      if (pid && pid === target) return true;
      return pname !== '' && pname === target.toLowerCase();
    }
    return true;
  });
}

export function normalizeShotForChart(shot = {}) {
  return {
    id: shot.id,
    session_id: shot.session_id || shot.matchId || '',
    player_id: shot.player_id || null,
    player_name: shot.player_name || shot.playerName || '',
    playerName: shot.player_name || shot.playerName || '',
    team_side: shot.team_side || shot.team || 'home',
    team: shot.team_side || shot.team || 'home',
    period: Number(shot.period) || 1,
    made: Boolean(shot.made),
    left: Number(shot.pos_left ?? shot.left ?? 50),
    top: Number(shot.pos_top ?? shot.top ?? 50),
  };
}

export function emptyStatLine() {
  return {
    pts: 0, pm2: 0, pa2: 0, pm3: 0, pa3: 0, ftm: 0, fta: 0,
    orb: 0, drb: 0, trb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0,
    fgm: 0, fga: 0,
  };
}

export function normalizeScrimmageStatRow(row = {}) {
  const pm2 = Math.max(0, Number(row.pm2) || 0);
  const pa2 = Math.max(0, Number(row.pa2) || 0);
  const pm3 = Math.max(0, Number(row.pm3) || 0);
  const pa3 = Math.max(0, Number(row.pa3) || 0);
  const ftm = Math.max(0, Number(row.ftm) || 0);
  const fta = Math.max(0, Number(row.fta) || 0);
  const orb = Math.max(0, Number(row.orb) || 0);
  const drb = Math.max(0, Number(row.drb) || 0);
  const trb = orb + drb > 0 || row.trb == null ? orb + drb : Math.max(0, Number(row.trb) || 0);
  const ast = Math.max(0, Number(row.ast) || 0);
  const stl = Math.max(0, Number(row.stl) || 0);
  const blk = Math.max(0, Number(row.blk) || 0);
  const tov = Math.max(0, Number(row.tov) || 0);
  const pf = Math.max(0, Number(row.pf) || 0);
  const pts = pm2 * 2 + pm3 * 3 + ftm;
  const fgm = pm2 + pm3;
  const fga = pa2 + pa3;
  return { pts, pm2, pa2, pm3, pa3, ftm, fta, orb, drb, trb, ast, stl, blk, tov, pf, fgm, fga };
}

export function validateScrimmageStatRow(row = {}) {
  const pm2 = Number(row.pm2) || 0;
  const pa2 = Number(row.pa2) || 0;
  const pm3 = Number(row.pm3) || 0;
  const pa3 = Number(row.pa3) || 0;
  const ftm = Number(row.ftm) || 0;
  const fta = Number(row.fta) || 0;
  const issues = [];
  if (pm2 > pa2) issues.push('2PM > 2PA');
  if (pm3 > pa3) issues.push('3PM > 3PA');
  if (ftm > fta) issues.push('FTM > FTA');
  return issues;
}

export function sumScrimmageStats(rows = []) {
  const tot = emptyStatLine();
  for (const r of rows) {
    const n = normalizeScrimmageStatRow(r);
    tot.pts += n.pts;
    tot.pm2 += n.pm2;
    tot.pa2 += n.pa2;
    tot.pm3 += n.pm3;
    tot.pa3 += n.pa3;
    tot.ftm += n.ftm;
    tot.fta += n.fta;
    tot.orb += n.orb;
    tot.drb += n.drb;
    tot.trb += n.trb;
    tot.ast += n.ast;
    tot.stl += n.stl;
    tot.blk += n.blk;
    tot.tov += n.tov;
    tot.pf += n.pf;
    tot.fgm += n.fgm;
    tot.fga += n.fga;
  }
  return tot;
}

/**
 * Aggregate player stats across one or more scrimmage sessions.
 * Supports both new isolated `scrimmage_player_stats` rows (`session_id`, `player_name`, `team_side`)
 * and legacy `player_match_stats` rows (`match_id`, `player_id`).
 */
export function aggregateScrimmagePlayers(sessions = [], statRows = [], players = [], options = {}) {
  const { teamSide = '' } = options;
  const sessionIds = new Set(sessions.map(s => s.id));
  const playerMap = new Map(players.map(p => [p.id, p]));
  const agg = new Map();

  for (const row of statRows) {
    const sid = row.session_id || row.match_id;
    if (!sessionIds.has(sid)) continue;
    const rowSide = row.team_side || 'home';
    if (teamSide && rowSide !== teamSide) continue;

    const pid = row.player_id || null;
    const fallbackName = String(row.player_name || '').trim();
    const p = pid ? playerMap.get(pid) : null;
    const displayName = p?.name || fallbackName || 'Guest Player';
    const key = pid ? `id:${pid}` : `guest:${displayName.toLowerCase()}`;

    if (!agg.has(key)) {
      agg.set(key, {
        playerId: pid || key,
        isGuest: !pid,
        name: displayName,
        number: p?.number ?? row.jersey_number ?? '',
        gpSet: new Set(),
        totals: emptyStatLine(),
        effTotal: 0,
      });
    }
    const entry = agg.get(key);
    entry.gpSet.add(sid);
    const n = normalizeScrimmageStatRow(row);
    for (const k of Object.keys(entry.totals)) entry.totals[k] += n[k];
    entry.effTotal += computeEfficiency(n);
  }

  return [...agg.values()].map(e => {
    const gp = Math.max(e.gpSet.size, 1);
    const t = e.totals;
    const fgPctVal = t.fga > 0 ? (t.fgm / t.fga) * 100 : 0;
    return {
      playerId: e.playerId,
      isGuest: e.isGuest,
      name: e.name,
      number: e.number,
      gp: e.gpSet.size,
      ...t,
      ppg: t.pts / gp,
      rpg: t.trb / gp,
      apg: t.ast / gp,
      tpg: t.tov / gp,
      fgPct: pct(t.fgm, t.fga),
      fgPctVal,
      p2Pct: pct(t.pm2, t.pa2),
      p3Pct: pct(t.pm3, t.pa3),
      ftPct: pct(t.ftm, t.fta),
      effTotal: e.effTotal,
      effAvg: e.effTotal / gp,
    };
  }).sort((a, b) => b.pts - a.pts || b.effTotal - a.effTotal);
}

export function buildTeamEvaluation(sessions = [], teamTotals = emptyStatLine()) {
  const gp = sessions.length;
  let ptsFor = 0;
  let ptsAgainst = 0;
  let hasRecordedScore = false;
  let wins = 0;
  let losses = 0;
  let ties = 0;

  for (const s of sessions) {
    const hasHome = s.home_score !== null && s.home_score !== undefined && s.home_score !== '';
    const hasAway = s.away_score !== null && s.away_score !== undefined && s.away_score !== '';
    if (hasHome && hasAway) {
      const h = Number(s.home_score);
      const a = Number(s.away_score);
      if (Number.isFinite(h) && Number.isFinite(a)) {
        hasRecordedScore = true;
        ptsFor += h;
        ptsAgainst += a;
        if (h > a) wins++;
        else if (h < a) losses++;
        else ties++;
      }
    }
  }

  // Keep an explicit 0 recorded score instead of falling back to box score sum.
  const effectivePts = hasRecordedScore ? ptsFor : teamTotals.pts;
  const poss = Math.max(teamTotals.fga - teamTotals.orb + teamTotals.tov + 0.44 * teamTotals.fta, 0);
  const validPoss = poss >= 5;
  const offRtg = validPoss ? (effectivePts / poss) * 100 : null;
  const defRtg = validPoss && hasRecordedScore ? (ptsAgainst / poss) * 100 : null;
  const netRtg = offRtg != null && defRtg != null ? offRtg - defRtg : null;
  const efgPct = teamTotals.fga > 0 ? ((teamTotals.fgm + 0.5 * teamTotals.pm3) / teamTotals.fga) * 100 : null;
  const tsDenom = 2 * (teamTotals.fga + 0.44 * teamTotals.fta);
  const tsPct = tsDenom > 0 ? (effectivePts / tsDenom) * 100 : null;
  const astTo = teamTotals.tov > 0 ? teamTotals.ast / teamTotals.tov : (teamTotals.ast > 0 ? teamTotals.ast : null);
  const tovPct = poss > 0 ? (teamTotals.tov / poss) * 100 : null;

  const insights = [];
  if (efgPct != null) {
    if (efgPct >= 52) insights.push({ tone: 'positive', text: `Strong shooting efficiency (${efgPct.toFixed(1)}% eFG%). Keep generating quality looks.` });
    else if (efgPct < 42) insights.push({ tone: 'warn', text: `Low shooting efficiency (${efgPct.toFixed(1)}% eFG%). Focus on shot selection and paint finishes.` });
  }
  if (tovPct != null) {
    if (tovPct >= 20) insights.push({ tone: 'warn', text: `High turnover rate (${tovPct.toFixed(1)}% of possessions). Drill ball security against pressure.` });
    else if (tovPct <= 13) insights.push({ tone: 'positive', text: `Disciplined ball control (${tovPct.toFixed(1)}% TOV%).` });
  }
  if (astTo != null) {
    if (astTo >= 1.5) insights.push({ tone: 'positive', text: `Good ball movement with ${astTo.toFixed(2)} AST/TO ratio.` });
    else if (astTo < 0.9) insights.push({ tone: 'warn', text: `AST/TO ratio is ${astTo.toFixed(2)}. Emphasize extra passes and spacing.` });
  }
  if (teamTotals.fta === 0 && gp > 0 && teamTotals.fga > 0) {
    insights.push({ tone: 'info', text: 'No free throws logged yet. Track drives and fouls drawn for fuller evaluation.' });
  }
  if (hasRecordedScore && teamTotals.pts > 0 && ptsFor !== teamTotals.pts) {
    const diff = teamTotals.pts - ptsFor;
    insights.push({
      tone: 'warn',
      text: `Box score total (${teamTotals.pts} PTS) differs from recorded score (${ptsFor}) by ${diff > 0 ? '+' : ''}${diff}.`,
    });
  }

  return {
    gp,
    wins,
    losses,
    ties,
    ptsFor: effectivePts,
    ptsAgainst,
    hasRecordedScore,
    avgPts: gp > 0 ? effectivePts / gp : 0,
    avgOpp: gp > 0 && hasRecordedScore ? ptsAgainst / gp : 0,
    poss,
    offRtg,
    defRtg,
    netRtg,
    efgPct,
    tsPct,
    astTo,
    tovPct,
    fgPct: pct(teamTotals.fgm, teamTotals.fga),
    p2Pct: pct(teamTotals.pm2, teamTotals.pa2),
    p3Pct: pct(teamTotals.pm3, teamTotals.pa3),
    ftPct: pct(teamTotals.ftm, teamTotals.fta),
    insights,
  };
}

export function buildTop3Rankings(playerRows = [], mode = 'total') {
  const isAvg = mode === 'average';
  const categories = [
    { key: 'pts', label: 'PTS', accent: 'text-emerald-400', val: p => (isAvg ? p.ppg : p.pts), fmt: v => (isAvg ? v.toFixed(1) : String(Math.round(v))) },
    { key: 'fg', label: 'FG%', accent: 'text-blue-400', val: p => (p.fga > 0 ? p.fgPctVal : -1), fmt: v => (v >= 0 ? `${v.toFixed(1)}%` : '—'), minFilter: p => p.fga > 0 },
    { key: 'reb', label: 'REB', accent: 'text-amber-400', val: p => (isAvg ? p.rpg : p.trb), fmt: v => (isAvg ? v.toFixed(1) : String(Math.round(v))) },
    { key: 'ast', label: 'AST', accent: 'text-slate-100', val: p => (isAvg ? p.apg : p.ast), fmt: v => (isAvg ? v.toFixed(1) : String(Math.round(v))) },
    { key: 'tov', label: 'LOW TO', accent: 'text-rose-400', asc: true, val: p => (isAvg ? p.tpg : p.tov), fmt: v => (isAvg ? v.toFixed(1) : String(Math.round(v))), minFilter: p => p.gp > 0 },
    { key: 'eff', label: 'EFF', accent: 'text-brand-light', val: p => (isAvg ? p.effAvg : p.effTotal), fmt: v => (isAvg ? v.toFixed(1) : String(Math.round(v))) },
  ];

  return categories.map(cat => {
    const pool = cat.minFilter ? playerRows.filter(cat.minFilter) : playerRows;
    const leaders = [...pool]
      .sort((a, b) => (cat.asc ? cat.val(a) - cat.val(b) : cat.val(b) - cat.val(a)) || b.effTotal - a.effTotal || b.pts - a.pts)
      .slice(0, 3)
      .map((p, idx) => ({
        rank: idx + 1,
        name: p.name,
        number: p.number,
        gp: p.gp,
        display: cat.fmt(cat.val(p)),
      }));
    return { key: cat.key, label: cat.label, accent: cat.accent, leaders };
  });
}
