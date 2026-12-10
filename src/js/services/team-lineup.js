import { aggregatePlayerStats } from '../core/match-utils.js';

const SLOTS = ['PG', 'SG', 'SF', 'PF', 'C'];

function normPos(pos) {
  const p = String(pos || '').trim().toUpperCase();
  if (SLOTS.includes(p)) return p;
  if (p === 'G') return 'PG';
  if (p === 'F') return 'SF';
  return '';
}

function assignCourtSlots(fivePlayers) {
  const remaining = [...fivePlayers];
  const assigned = new Map();

  // First pass: exact position match
  for (const slot of SLOTS) {
    const idx = remaining.findIndex(p => normPos(p.position) === slot);
    if (idx !== -1) {
      assigned.set(slot, remaining.splice(idx, 1)[0]);
    }
  }
  // Second pass: fill remaining slots
  for (const slot of SLOTS) {
    if (!assigned.has(slot) && remaining.length) {
      assigned.set(slot, remaining.shift());
    }
  }
  return SLOTS.map(slot => ({ slot, player: assigned.get(slot) || null }));
}

/**
 * Compute Top 5 Offense/Defense/Overall & Lineup Recommendations (per 20 min or per game fallback).
 */
export function buildTeamLineupData({
  matches = [],
  teamName = '',
  gsMap = {},
  events = [],
  players = [],
  rosters = [],
  pmsMap = {},
} = {}) {
  if (!matches.length || !teamName) return null;

  const pool = aggregatePlayerStats(matches, {
    gsMap,
    events,
    players,
    rosters,
    pmsMap,
    teamFilter: teamName,
  });
  if (!pool.length) return null;

  const posByName = new Map(
    players.map(p => [String(p.name || '').trim().toLowerCase(), p.position || '']),
  );

  const hasMinutes = pool.some(p => p.minsSum > 0);
  const qualified = hasMinutes
    ? pool.filter(p => p.minsSum >= 20)
    : pool.filter(p => p.gp > 0);
  const activePool = qualified.length >= 5 ? qualified : pool.filter(p => p.gp > 0);

  const scored = activePool.map(p => {
    const usePer20 = hasMinutes && p.minsSum > 0;
    const scale = usePer20 ? (20 / p.minsSum) : (1 / Math.max(1, p.gp));
    const offRaw = (p.pts + 1.5 * p.ast - 1.2 * p.tov + 0.5 * p.orb) * scale;
    const defRaw = (2.0 * p.stl + 2.0 * p.blk + 0.8 * p.drb - 0.5 * p.pf) * scale;
    const ovrRaw = p.eff * scale;

    return {
      ...p,
      position: posByName.get(String(p.name || '').trim().toLowerCase()) || '',
      offScore: Number(offRaw.toFixed(1)),
      defScore: Number(defRaw.toFixed(1)),
      ovrScore: Number(ovrRaw.toFixed(1)),
      pts20: (p.pts * scale).toFixed(1),
      ast20: (p.ast * scale).toFixed(1),
      stl20: (p.stl * scale).toFixed(1),
      blk20: (p.blk * scale).toFixed(1),
      reb20: (p.trb * scale).toFixed(1),
    };
  });

  const topOffense = [...scored].sort((a, b) => b.offScore - a.offScore || b.ppg - a.ppg).slice(0, 5);
  const topDefense = [...scored].sort((a, b) => b.defScore - a.defScore || b.stocksPg - a.stocksPg).slice(0, 5);
  const topOverall = [...scored].sort((a, b) => b.ovrScore - a.ovrScore || b.effPg - a.effPg).slice(0, 5);

  const starting5 = assignCourtSlots(topOverall);
  const s5Players = starting5.map(s => s.player).filter(Boolean);
  const s5OffAvg = s5Players.length
    ? (s5Players.reduce((a, p) => a + p.offScore, 0) / s5Players.length)
    : 0;
  const s5DefAvg = s5Players.length
    ? (s5Players.reduce((a, p) => a + p.defScore, 0) / s5Players.length)
    : 0;

  return {
    basisLabel: hasMinutes ? 'Per 20 Min Played' : 'Per Game',
    minMinutesApplied: hasMinutes && qualified.length >= 5,
    playerCount: scored.length,
    topOffense,
    topDefense,
    topOverall,
    mainDefense: topDefense,
    mainOffense: topOffense,
    starting5,
    balance: {
      offAvg: Number(s5OffAvg.toFixed(1)),
      defAvg: Number(s5DefAvg.toFixed(1)),
    },
  };
}
