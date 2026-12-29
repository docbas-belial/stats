// ============================================================
// SCRIMMAGE DATA HELPERS
// Scrimmage matches are stored in `matches` with category === 'scrimmage'.
// Scrimmage shot charts are kept locally in localStorage to avoid
// extra Supabase egress or schema changes.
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

export function filterScrimmageMatches(matches = []) {
  return (Array.isArray(matches) ? matches : [])
    .filter(m => String(m?.category || '').toLowerCase() === 'scrimmage')
    .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
}

export function emptyStatLine() {
  return {
    pts: 0, pm2: 0, pa2: 0, pm3: 0, pa3: 0, ftm: 0, fta: 0,
    orb: 0, drb: 0, trb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0,
    fgm: 0, fga: 0,
  };
}

export function normalizeScrimmageStatRow(row = {}) {
  const pm2 = Number(row.pm2) || 0;
  const pa2 = Number(row.pa2) || 0;
  const pm3 = Number(row.pm3) || 0;
  const pa3 = Number(row.pa3) || 0;
  const ftm = Number(row.ftm) || 0;
  const fta = Number(row.fta) || 0;
  const orb = Number(row.orb) || 0;
  const drb = Number(row.drb) || 0;
  const trb = Number(row.trb) || (orb + drb);
  const ast = Number(row.ast) || 0;
  const stl = Number(row.stl) || 0;
  const blk = Number(row.blk) || 0;
  const tov = Number(row.tov) || 0;
  const pf = Number(row.pf) || 0;
  const pts = Number(row.pts) || (pm2 * 2 + pm3 * 3 + ftm);
  const fgm = pm2 + pm3;
  const fga = pa2 + pa3;
  return { pts, pm2, pa2, pm3, pa3, ftm, fta, orb, drb, trb, ast, stl, blk, tov, pf, fgm, fga };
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

export function aggregateScrimmagePlayers(matches = [], pmsList = [], players = []) {
  const matchIds = new Set(matches.map(m => m.id));
  const playerMap = new Map(players.map(p => [p.id, p]));
  const agg = new Map();

  for (const row of pmsList) {
    if (!matchIds.has(row.match_id)) continue;
    const pid = row.player_id;
    if (!pid) continue;
    const p = playerMap.get(pid);
    if (!agg.has(pid)) {
      agg.set(pid, {
        playerId: pid,
        name: p?.name || 'Player',
        number: p?.number ?? '',
        gpSet: new Set(),
        totals: emptyStatLine(),
        effTotal: 0,
      });
    }
    const entry = agg.get(pid);
    entry.gpSet.add(row.match_id);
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

export function buildTeamEvaluation(matches = [], teamTotals = emptyStatLine()) {
  const gp = matches.length;
  let ptsFor = 0;
  let ptsAgainst = 0;
  let wins = 0;
  let losses = 0;
  let ties = 0;

  for (const m of matches) {
    const h = m.home_score != null ? Number(m.home_score) : null;
    const a = m.away_score != null ? Number(m.away_score) : null;
    if (h != null && a != null) {
      ptsFor += h;
      ptsAgainst += a;
      if (h > a) wins++;
      else if (h < a) losses++;
      else ties++;
    }
  }

  const effectivePts = ptsFor > 0 ? ptsFor : teamTotals.pts;
  const poss = Math.max(teamTotals.fga - teamTotals.orb + teamTotals.tov + 0.44 * teamTotals.fta, 0);
  const offRtg = poss > 0 ? (effectivePts / poss) * 100 : null;
  const defRtg = poss > 0 && ptsAgainst > 0 ? (ptsAgainst / poss) * 100 : null;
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

  return {
    gp,
    wins,
    losses,
    ties,
    ptsFor: effectivePts,
    ptsAgainst,
    avgPts: gp > 0 ? effectivePts / gp : 0,
    avgOpp: gp > 0 ? ptsAgainst / gp : 0,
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
    { key: 'tov', label: 'TO', accent: 'text-rose-400', val: p => (isAvg ? p.tpg : p.tov), fmt: v => (isAvg ? v.toFixed(1) : String(Math.round(v))) },
    { key: 'eff', label: 'EFF', accent: 'text-brand-light', val: p => (isAvg ? p.effAvg : p.effTotal), fmt: v => (isAvg ? v.toFixed(1) : String(Math.round(v))) },
  ];

  return categories.map(cat => {
    const pool = cat.minFilter ? playerRows.filter(cat.minFilter) : playerRows;
    const leaders = [...pool]
      .sort((a, b) => cat.val(b) - cat.val(a) || b.pts - a.pts)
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
