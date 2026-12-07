import { createClient } from '@supabase/supabase-js';
import {
  buildPlayerMatchEntries,
  computePlayerScopeStats,
  extractMatchYear,
} from '../src/js/services/player-report.js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || 'https://dlgnymimhnlopanlqwph.supabase.co';
const SUPABASE_KEY = process.env.VITE_SUPABASE_KEY || process.env.SUPABASE_KEY || 'sb_publishable_ovaOlZ7YJ7bTD9GTRRR0Zw_JfJgDSas';

const MATCH_PAGE_SIZE = 1000;
const IN_CHUNK_SIZE = 100;
const MAX_CONCURRENCY = 4;

async function runWithConcurrency(tasks, limit = MAX_CONCURRENCY) {
  const results = new Array(tasks.length);
  let nextIdx = 0;
  async function worker() {
    while (nextIdx < tasks.length) {
      const idx = nextIdx++;
      results[idx] = await tasks[idx]();
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return results;
}

function chunkArray(arr, size = IN_CHUNK_SIZE) {
  const chunks = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

async function fetchAllCompletedMatches(sb) {
  const all = [];
  for (let from = 0; ; from += MATCH_PAGE_SIZE) {
    const { data, error } = await sb
      .from('matches')
      .select('id, date, created_at, competition, home_team, opponent, status')
      .in('status', ['completed', 'archived'])
      .order('id', { ascending: true })
      .range(from, from + MATCH_PAGE_SIZE - 1);
    if (error) throw error;
    const rows = data || [];
    all.push(...rows);
    if (rows.length < MATCH_PAGE_SIZE) break;
  }
  return all;
}

async function fetchGsMapForMatches(sb, matchIds) {
  if (!matchIds.length) return {};
  const keys = matchIds.map(id => `gs_match_${id}`);
  const chunks = chunkArray(keys, IN_CHUNK_SIZE);
  const responses = await runWithConcurrency(
    chunks.map(chunk => () =>
      sb
        .from('settings')
        .select('key, homeBox:value->homeBox, awayBox:value->awayBox, homeTeamName:value->homeTeamName, awayTeamName:value->awayTeamName')
        .in('key', chunk)
    )
  );
  const gsMap = {};
  for (const res of responses) {
    if (res.error) throw res.error;
    for (const row of (res.data || [])) {
      const matchId = String(row.key || '').replace(/^gs_match_/, '');
      if (matchId) {
        gsMap[matchId] = {
          homeBox: row.homeBox || [],
          awayBox: row.awayBox || [],
          homeTeamName: row.homeTeamName || '',
          awayTeamName: row.awayTeamName || '',
        };
      }
    }
  }
  return gsMap;
}

async function fetchNonGsPlayerRecords(sb, playerId, nonGsMatchIds) {
  if (!nonGsMatchIds.length) {
    return { events: [], rosters: [], pmsList: [] };
  }
  const chunks = chunkArray(nonGsMatchIds, IN_CHUNK_SIZE);
  const tasks = [];
  for (const chunk of chunks) {
    tasks.push(async () => ({
      kind: 'events',
      res: await sb
        .from('game_events')
        .select('match_id, player_id, team, type, voided')
        .eq('player_id', playerId)
        .in('match_id', chunk),
    }));
    tasks.push(async () => ({
      kind: 'rosters',
      res: await sb
        .from('match_rosters')
        .select('match_id, player_id')
        .eq('player_id', playerId)
        .in('match_id', chunk),
    }));
    tasks.push(async () => ({
      kind: 'pms',
      res: await sb
        .from('player_match_stats')
        .select('match_id, player_id, minutes')
        .eq('player_id', playerId)
        .in('match_id', chunk),
    }));
  }
  const results = await runWithConcurrency(tasks);
  const events = [];
  const rosters = [];
  const pmsList = [];
  for (const { kind, res } of results) {
    if (res.error) throw res.error;
    const rows = res.data || [];
    if (kind === 'events') events.push(...rows);
    else if (kind === 'rosters') rosters.push(...rows);
    else pmsList.push(...rows);
  }
  return { events, rosters, pmsList };
}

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

    // 2. Fetch player profile and completed/archived matches
    const [playerRes, completed] = await Promise.all([
      sb.from('players').select('id, name, number, position, status').eq('id', playerId).maybeSingle(),
      fetchAllCompletedMatches(sb),
    ]);

    if (playerRes.error) throw playerRes.error;
    if (!playerRes.data) {
      return res.status(404).json({ error: 'Player not found' });
    }

    const player = playerRes.data;
    const gsMap = await fetchGsMapForMatches(sb, completed.map(m => m.id));

    // Only query game_events / match_rosters / player_match_stats for matches without Genius Sports boxscores
    const nonGsMatchIds = completed
      .filter(m => {
        const gs = gsMap[m.id];
        return !(gs && (gs.homeBox?.length || gs.awayBox?.length));
      })
      .map(m => m.id);

    const { events, rosters, pmsList } = await fetchNonGsPlayerRecords(sb, playerId, nonGsMatchIds);

    const pmsMap = {};
    for (const s of pmsList) {
      pmsMap[`${s.match_id}_${s.player_id}`] = s;
    }

    const entries = buildPlayerMatchEntries({
      player,
      completed,
      gsMap,
      events,
      rosters,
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
