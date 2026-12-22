import { createClient } from '@supabase/supabase-js';
import {
  buildPlayerMatchEntries,
  computePlayerScopeStats,
  extractMatchYear,
} from '../src/js/services/player-report.js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || 'https://dlgnymimhnlopanlqwph.supabase.co';
const SUPABASE_KEY = process.env.VITE_SUPABASE_KEY || process.env.SUPABASE_KEY || 'sb_publishable_ovaOlZ7YJ7bTD9GTRRR0Zw_JfJgDSas';

const IN_CHUNK_SIZE = 100;
const MAX_CONCURRENCY = 4;
const PMS_COLUMNS = 'match_id, player_id, minutes, pts, pm2, pa2, pm3, pa3, ftm, fta, orb, drb, trb, ast, stl, blk, tov, pf';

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

async function fetchPlayerCandidateRecords(sb, playerId) {
  const [rostersRes, pmsRes] = await Promise.all([
    sb
      .from('match_rosters')
      .select('match_id, player_id')
      .eq('player_id', playerId),
    sb
      .from('player_match_stats')
      .select(PMS_COLUMNS)
      .eq('player_id', playerId),
  ]);
  if (rostersRes.error) throw rostersRes.error;
  if (pmsRes.error) throw pmsRes.error;
  return {
    rosters: rostersRes.data || [],
    pmsList: pmsRes.data || [],
  };
}

async function fetchCompletedMatchesByIds(sb, matchIds) {
  if (!matchIds.length) return [];
  const chunks = chunkArray(matchIds, IN_CHUNK_SIZE);
  const responses = await runWithConcurrency(
    chunks.map(chunk => () =>
      sb
        .from('matches')
        .select('id, date, created_at, competition, home_team, opponent, status')
        .in('id', chunk)
        .in('status', ['completed', 'archived'])
    )
  );
  const all = [];
  for (const res of responses) {
    if (res.error) throw res.error;
    all.push(...(res.data || []));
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

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=300');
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

    // 2. Fetch player profile and only the matches linked to this player
    const [playerRes, { rosters, pmsList }] = await Promise.all([
      sb.from('players').select('id, name, number, position, status').eq('id', playerId).maybeSingle(),
      fetchPlayerCandidateRecords(sb, playerId),
    ]);

    if (playerRes.error) throw playerRes.error;
    if (!playerRes.data) {
      return res.status(404).json({ error: 'Player not found' });
    }

    const player = playerRes.data;
    const candidateMatchIds = [...new Set([
      ...rosters.map(r => r.match_id),
      ...pmsList.map(s => s.match_id),
    ].filter(Boolean))];
    const completed = await fetchCompletedMatchesByIds(sb, candidateMatchIds);

    // Only pull gs_match_* when a match lacks full player_match_stats (e.g., roster-only entry)
    const pmsMatchIdSet = new Set(pmsList.map(s => String(s.match_id)));
    const gsLookupIds = completed.filter(m => !pmsMatchIdSet.has(String(m.id))).map(m => m.id);
    const gsMap = await fetchGsMapForMatches(sb, gsLookupIds);

    const pmsMap = {};
    for (const s of pmsList) {
      pmsMap[`${s.match_id}_${s.player_id}`] = s;
    }

    const entries = buildPlayerMatchEntries({
      player,
      completed,
      gsMap,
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
