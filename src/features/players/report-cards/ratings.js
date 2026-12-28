import { extractShotHalfCourtPoint, computeShotZones } from '../../stats/shot-heatmap.js';

export function normName(name) {
  return String(name || '').trim().toLowerCase();
}

export function pctVal(m, a) {
  return a > 0 ? (m / a) * 100 : null;
}

/**
 * Compute percentile rank (0..100) of `value` within `values` (higher = better).
 */
export function percentileRank(value, values) {
  const valid = values.filter(v => v != null && !Number.isNaN(v));
  if (!valid.length || value == null || Number.isNaN(value)) return 50;
  if (valid.length === 1) return 75;
  let below = 0;
  let equal = 0;
  for (const v of valid) {
    if (v < value) below++;
    else if (v === value) equal++;
  }
  return Math.round(((below + 0.5 * Math.max(0, equal - 1)) / valid.length) * 100);
}

/**
 * Map a 0..100 percentile to a 40..99 rating scale.
 */
export function percentileToRating(p) {
  const clamped = Math.max(0, Math.min(100, Number(p) || 0));
  return Math.round(40 + (clamped / 100) * 59);
}

export function ratingToGrade(score) {
  if (score >= 92) return 'A+';
  if (score >= 88) return 'A';
  if (score >= 84) return 'A-';
  if (score >= 80) return 'B+';
  if (score >= 76) return 'B';
  if (score >= 72) return 'B-';
  if (score >= 68) return 'C+';
  if (score >= 60) return 'C';
  return 'C-';
}

/**
 * Apply Bayesian sample-size shrinkage toward league-average (50) based on minutes played.
 */
export function applyBayesianShrinkage(rawPercentile, minsSum, priorWeight = 35) {
  const m = Math.max(0, Number(minsSum) || 0);
  const raw = Number(rawPercentile) || 0;
  return (m / (m + priorWeight)) * raw + (priorWeight / (m + priorWeight)) * 50;
}

/**
 * Compute % of FGA in the restricted paint area from shot coordinates, falling back to 2PA/FGA.
 */
export function computeAtRimFreq(playerShots = [], pa2 = 0, fga = 0) {
  if (Array.isArray(playerShots) && playerShots.length > 0) {
    const pts = playerShots.map(extractShotHalfCourtPoint).filter(p => p && !p.isFt);
    if (pts.length > 0) {
      const zones = computeShotZones(pts);
      const paint = zones.find(z => z.id === 'restricted_paint');
      return paint ? (paint.att / pts.length) * 100 : 0;
    }
  }
  return fga > 0 ? (pa2 / fga) * 100 : null;
}

/**
 * Derive a clean scouting archetype tag (without leading '+' icon).
 */
export function derivePlayerArchetype(p) {
  const pct = p.percentiles || {};
  const r = p.ratings || {};
  const hybrid = p.hybrid || {};
  const usg = hybrid.usgPctVal ?? 0;
  const astTo = hybrid.astToRatio ?? 0;
  const threePar = hybrid.threePar ?? 0;
  const atRim = hybrid.atRimFreq ?? (p.fga > 0 ? (p.pa2 / p.fga) * 100 : 0);

  if ((usg >= 22 || pct.scoring >= 68) && pct.playmaking >= 68 && (r.finishing >= 65 || r.shooting >= 65)) {
    return 'PRIMARY CREATOR';
  }
  if (pct.playmaking >= 72 && astTo >= 1.5) {
    return 'FLOOR GENERAL';
  }
  if ((threePar >= 0.30 || ((p.p3PctVal ?? 0) >= 30 && p.pm3 >= 2)) && pct.defense >= 62) {
    return '3&D WING';
  }
  if (atRim >= 55 && r.finishing >= 66 && threePar < 0.25) {
    return 'PAINT FINISHER';
  }
  if (pct.rebound >= 74 || (hybrid.rebPer40 ?? 0) >= 10 || p.rpg >= 7) {
    return 'GLASS CLEANER';
  }
  if (pct.defense >= 68 && (pct.scoring >= 60 || pct.impact >= 65)) {
    return 'TWO-WAY IMPACT';
  }
  if (pct.efficiency >= 68 && pct.scoring >= 58) {
    return 'EFFICIENT SCORER';
  }
  return 'ROTATION PLAYER';
}

function _buildHybridBase(p, teamTotalsByName) {
  const mins = p.minsSum || 0;
  const gp = Math.max(1, p.gp || 0);
  const per40 = val => (mins > 0 ? (val / mins) * 40 : null);
  const astToRatio = p.ast / Math.max(1, p.tov);
  const ftr = p.fga > 0 ? p.fta / p.fga : null;
  const threePar = p.fga > 0 ? p.pa3 / p.fga : null;
  const atRimFreq = p.fga > 0 ? (p.pa2 / p.fga) * 100 : null;

  const teamKey = normName(p.team);
  const tm = teamTotalsByName.get(teamKey);
  let usgPctVal = null;
  if (tm && mins > 0 && tm.minsSum > 0) {
    const playerPoss = p.fga + 0.44 * p.fta + p.tov;
    const teamPoss = tm.fga + 0.44 * tm.fta + tm.tov;
    if (teamPoss > 0) {
      usgPctVal = 100 * (playerPoss * (tm.minsSum / 5)) / (mins * teamPoss);
    }
  }

  return {
    ptsPer40: per40(p.pts),
    rebPer40: per40(p.trb),
    astPer40: per40(p.ast),
    stocksPer40: per40(p.stl + p.blk),
    effPer40: per40(p.eff),
    fgaPer40: per40(p.fga),
    pm2Per40: per40(p.pm2),
    drbPer40: per40(p.drb),
    stlPer40: per40(p.stl),
    orbPer40: per40(p.orb),
    astToRatio,
    ftr,
    threePar,
    atRimFreq,
    usgPctVal,
    fgaPg: p.fga / gp,
  };
}

export function computeRatingsForPool(poolStats) {
  // Aggregate team totals for USG% calculation across pool
  const teamTotalsByName = new Map();
  for (const p of poolStats) {
    const tk = normName(p.team);
    if (!tk) continue;
    const cur = teamTotalsByName.get(tk) || { fga: 0, fta: 0, tov: 0, minsSum: 0 };
    cur.fga += p.fga || 0;
    cur.fta += p.fta || 0;
    cur.tov += p.tov || 0;
    cur.minsSum += p.minsSum || 0;
    teamTotalsByName.set(tk, cur);
  }

  const enriched = poolStats.map(p => ({
    ...p,
    hybrid: _buildHybridBase(p, teamTotalsByName),
  }));

  // Filter qualified pool for percentiles (at least 10 total mins if minutes exist, else all gp > 0)
  const hasAnyMins = enriched.some(p => p.minsSum > 0);
  const qualified = enriched.filter(p => (hasAnyMins ? p.minsSum >= 10 || p.gp > 0 : p.gp > 0));
  const ref = qualified.length ? qualified : enriched;

  const rateVal = (p, per40Key, pgFallback) => (hasAnyMins ? (p.hybrid[per40Key] ?? 0) : pgFallback(p));

  const vals = {
    ptsRate: ref.map(p => rateVal(p, 'ptsPer40', x => x.ppg)),
    pm2Rate: ref.map(p => rateVal(p, 'pm2Per40', x => (x.gp > 0 ? x.pm2 / x.gp : 0))),
    p2Pct: ref.map(p => p.p2PctVal ?? 0),
    efg: ref.map(p => p.efgPctVal ?? 0),
    p3Pct: ref.map(p => p.p3PctVal ?? 0),
    ftPct: ref.map(p => p.ftPctVal ?? 0),
    ts: ref.map(p => p.tsPctVal ?? 0),
    fgaRate: ref.map(p => rateVal(p, 'fgaPer40', x => x.hybrid.fgaPg)),
    astRate: ref.map(p => rateVal(p, 'astPer40', x => x.apg)),
    astTo: ref.map(p => p.hybrid.astToRatio),
    rebRate: ref.map(p => rateVal(p, 'rebPer40', x => x.rpg)),
    orbRate: ref.map(p => rateVal(p, 'orbPer40', x => (x.gp > 0 ? x.orb / x.gp : 0))),
    drbRate: ref.map(p => rateVal(p, 'drbPer40', x => (x.gp > 0 ? x.drb / x.gp : 0))),
    stlRate: ref.map(p => rateVal(p, 'stlPer40', x => x.spg)),
    stocksRate: ref.map(p => rateVal(p, 'stocksPer40', x => x.stocksPg)),
    effRate: ref.map(p => rateVal(p, 'effPer40', x => x.effPg)),
  };

  const shrink = (raw, p) => (hasAnyMins ? applyBayesianShrinkage(raw, p.minsSum, 35) : raw);

  return enriched.map(p => {
    const ptsRate = rateVal(p, 'ptsPer40', x => x.ppg);
    const pm2Rate = rateVal(p, 'pm2Per40', x => (x.gp > 0 ? x.pm2 / x.gp : 0));
    const fgaRate = rateVal(p, 'fgaPer40', x => x.hybrid.fgaPg);
    const astRate = rateVal(p, 'astPer40', x => x.apg);
    const rebRate = rateVal(p, 'rebPer40', x => x.rpg);
    const orbRate = rateVal(p, 'orbPer40', x => (x.gp > 0 ? x.orb / x.gp : 0));
    const drbRate = rateVal(p, 'drbPer40', x => (x.gp > 0 ? x.drb / x.gp : 0));
    const stlRate = rateVal(p, 'stlPer40', x => x.spg);
    const stocksRate = rateVal(p, 'stocksPer40', x => x.stocksPg);
    const effRate = rateVal(p, 'effPer40', x => x.effPg);

    const finishingRaw = 0.50 * percentileRank(ptsRate, vals.ptsRate)
      + 0.30 * percentileRank(pm2Rate, vals.pm2Rate)
      + 0.20 * percentileRank(p.p2PctVal ?? 0, vals.p2Pct);
    const shootingRaw = 0.35 * percentileRank(p.tsPctVal ?? 0, vals.ts)
      + 0.25 * percentileRank(p.efgPctVal ?? 0, vals.efg)
      + 0.20 * percentileRank(fgaRate, vals.fgaRate)
      + 0.10 * percentileRank(p.p3PctVal ?? 0, vals.p3Pct)
      + 0.10 * percentileRank(p.ftPctVal ?? 0, vals.ftPct);
    const playmakingRaw = 0.60 * percentileRank(astRate, vals.astRate)
      + 0.40 * percentileRank(p.hybrid.astToRatio, vals.astTo);
    const defenseRaw = 0.50 * percentileRank(stocksRate, vals.stocksRate)
      + 0.30 * percentileRank(drbRate, vals.drbRate)
      + 0.20 * percentileRank(stlRate, vals.stlRate);

    const finishingPct = shrink(finishingRaw, p);
    const shootingPct = shrink(shootingRaw, p);
    const playmakingPct = shrink(playmakingRaw, p);
    const defensePct = shrink(defenseRaw, p);

    const finishing = percentileToRating(finishingPct);
    const shooting = percentileToRating(shootingPct);
    const playmaking = percentileToRating(playmakingPct);
    const defense = percentileToRating(defensePct);
    const ovr = Math.round(0.30 * finishing + 0.25 * shooting + 0.20 * playmaking + 0.25 * defense);

    const offenseScore = Math.round(0.55 * finishing + 0.45 * shooting);
    const impactPct = shrink(percentileRank(effRate, vals.effRate), p);
    const impactScore = percentileToRating(impactPct);

    const percentiles = {
      scoring: Math.round(shrink(percentileRank(ptsRate, vals.ptsRate), p)),
      efficiency: Math.round(shrink(percentileRank(p.tsPctVal ?? 0, vals.ts), p)),
      threePoint: Math.round(shrink(percentileRank(p.p3PctVal ?? 0, vals.p3Pct), p)),
      rebound: Math.round(shrink(0.6 * percentileRank(rebRate, vals.rebRate) + 0.4 * percentileRank(orbRate, vals.orbRate), p)),
      playmaking: Math.round(playmakingPct),
      defense: Math.round(defensePct),
      impact: Math.round(impactPct),
    };

    const withRatings = {
      ...p,
      ratings: {
        ovr,
        finishing,
        shooting,
        playmaking,
        defense,
        offenseGrade: ratingToGrade(offenseScore),
        impactGrade: ratingToGrade(impactScore),
        defenseGrade: ratingToGrade(defense),
        ovrGrade: ratingToGrade(ovr),
      },
      percentiles,
    };

    return {
      ...withRatings,
      archetype: derivePlayerArchetype(withRatings),
    };
  });
}
