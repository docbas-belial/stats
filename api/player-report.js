import { createClient } from '@supabase/supabase-js';
import {
  buildPlayerMatchEntries,
  computePlayerScopeStats,
  extractMatchYear,
} from '../src/js/services/player-report.js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || 'https://dlgnymimhnlopanlqwph.supabase.co';
const SUPABASE_KEY = process.env.VITE_SUPABASE_KEY || process.env.SUPABASE_KEY || 'sb_publishable_ovaOlZ7YJ7bTD9GTRRR0Zw_JfJgDSas';

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
}

export default async function handler(req, res) {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const token = String(req.query?.token || '').trim();
  if (!/^[a-zA-Z0-9_-]{6,64}$/.test(token)) {
    return res.status(400).json({ error: 'Invalid share token' });
  }

  try {
    const sb = createClient(SUPABASE_URL, SUPABASE_KEY);

    // 1. Verify share token is enabled and mapped to a single playerId
    const { data: tokenRow, error: tokenErr } = await sb
      .from('settings')
      .select('value, updated_at')
      .eq('key', `share_token_${token}`)
      .maybeSingle();

    if (tokenErr) throw tokenErr;
    const shareCfg = tokenRow?.value;
    if (!shareCfg || !shareCfg.enabled || !shareCfg.playerId) {
      return res.status(404).json({ error: 'Shared player report not found or disabled' });
    }

    const playerId = shareCfg.playerId;

    // 2. Fetch ONLY this player and their own match records
    const [playerRes, matchesRes, eventsRes, rostersRes, pmsRes, gsRes] = await Promise.all([
      sb.from('players').select('id, name, number, position, status').eq('id', playerId).maybeSingle(),
      sb.from('matches').select('id, date, created_at, competition, home_team, opponent, status').in('status', ['completed', 'archived']),
      sb.from('game_events').select('match_id, player_id, team, type, voided').eq('player_id', playerId),
      sb.from('match_rosters').select('match_id, player_id').eq('player_id', playerId),
      sb.from('player_match_stats').select('match_id, player_id, minutes').eq('player_id', playerId),
      sb.from('settings').select('key, value').like('key', 'gs_match_%'),
    ]);

    if (playerRes.error) throw playerRes.error;
    if (!playerRes.data) {
      return res.status(404).json({ error: 'Player not found' });
    }
    if (matchesRes.error) throw matchesRes.error;
    if (eventsRes.error) throw eventsRes.error;
    if (rostersRes.error) throw rostersRes.error;
    if (pmsRes.error) throw pmsRes.error;
    if (gsRes.error) throw gsRes.error;

    const player = playerRes.data;
    const completed = matchesRes.data || [];
    const gsMap = {};
    for (const row of (gsRes.data || [])) {
      const matchId = String(row.key || '').replace(/^gs_match_/, '');
      if (matchId) gsMap[matchId] = row.value;
    }

    const pmsMap = {};
    for (const s of (pmsRes.data || [])) {
      pmsMap[`${s.match_id}_${s.player_id}`] = s;
    }

    const entries = buildPlayerMatchEntries({
      player,
      completed,
      gsMap,
      events: eventsRes.data || [],
      rosters: rostersRes.data || [],
      pmsMap,
    });

    const years = [...new Set(entries.map(x => extractMatchYear(x.m)).filter(Boolean))].sort((a, b) => b.localeCompare(a));
    const competitions = [...new Set(entries.map(x => x.m.competition).filter(Boolean))].sort();
    const teams = [...new Set(entries.map(x => x.team).filter(Boolean))].sort();

    // Optional server-side scope filter for API consumers
    const yearFilter = String(req.query?.year || '').trim();
    const compFilter = String(req.query?.competition || '').trim();
    const teamFilter = String(req.query?.team || '').trim();
    const summaryStats = computePlayerScopeStats(entries, compFilter, teamFilter, yearFilter);

    return res.status(200).json({
      player: {
        id: player.id,
        name: player.name,
        number: player.number ?? null,
        position: player.position || '',
      },
      updatedAt: new Date().toISOString(),
      filters: { years, competitions, teams },
      summary: {
        gp: summaryStats.gp,
        ppg: summaryStats.avg(summaryStats.s.pts),
        rpg: summaryStats.avg(summaryStats.s.trb),
        apg: summaryStats.avg(summaryStats.s.ast),
        spg: summaryStats.avg(summaryStats.s.stl),
        bpg: summaryStats.avg(summaryStats.s.blk),
        effTotal: summaryStats.eff,
        effAvg: summaryStats.effAvg,
        efgPct: summaryStats.efgPct,
        tsPct: summaryStats.tsPct,
        minTotal: summaryStats.minTotal,
        minPerGame: summaryStats.minPerGame,
        totals: summaryStats.s,
      },
      entries: entries.map(({ m, team, row }) => ({
        matchId: m.id,
        date: m.date || m.created_at || null,
        year: extractMatchYear(m),
        competition: m.competition || '',
        team: team || '',
        opponent: team === m.home_team ? m.opponent : m.home_team,
        row,
      })),
    });
  } catch (err) {
    console.error('[api/player-report]', err);
    return res.status(500).json({ error: 'Failed to load player report' });
  }
}
