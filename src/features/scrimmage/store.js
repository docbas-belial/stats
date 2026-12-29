// ============================================================
// SCRIMMAGE STORE — LAZY-LOADED ISOLATED SUPABASE TABLES
// Reads/writes `scrimmage_sessions`, `scrimmage_player_stats`,
// and `scrimmage_shots` only when the Scrimmage page is opened.
// Mirrors to localStorage as an offline / fallback cache.
// ============================================================

import { getSupabaseClient, isSupabaseEnabled, uuid } from '@/shared/db/index.js';
import { normalizeGenderForLevel } from '@/shared/config/constants.js';
import { normalizeScrimmageStatRow } from './data.js';

const LOCAL_SESSIONS_KEY = 'ys_scrimmage_sessions_v2';
const LOCAL_STATS_KEY = 'ys_scrimmage_stats_v2';
const LOCAL_SHOTS_KEY = 'ys_scrimmage_shots_v2';

function readLocal(key, fallback = []) {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : fallback;
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function writeLocal(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

function getClient() {
  if (!isSupabaseEnabled()) return null;
  return getSupabaseClient();
}

function friendlyDbError(err) {
  const msg = String(err?.message || err || '').trim();
  if (/row-level security|permission denied/i.test(msg)) {
    return 'Admin account required to modify scrimmage records.';
  }
  if (/does not exist|schema cache/i.test(msg)) {
    return 'Scrimmage tables are not ready in Supabase yet.';
  }
  return msg || 'Database request failed.';
}

function sanitizeSessionPayload(input = {}) {
  const category = input.category || 'Club';
  const rawGender = input.gender || 'Putra';
  const gender = normalizeGenderForLevel(category, rawGender, 'Putra');
  const quarters = Math.min(12, Math.max(1, parseInt(input.quarters, 10) || 4));
  const quarterMinutes = Math.min(60, Math.max(1, parseInt(input.quarter_minutes, 10) || 10));
  const yearNum = input.years !== '' && input.years != null ? parseInt(input.years, 10) : new Date().getFullYear();
  const status = input.status === 'completed' ? 'completed' : 'scheduled';
  const parseScore = v => {
    if (status !== 'completed' || v === '' || v == null) return null;
    const n = parseInt(v, 10);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  const nowIso = new Date().toISOString();

  return {
    id: input.id || uuid(),
    session_type: input.session_type === 'internal' ? 'internal' : 'scrimmage',
    home_team: String(input.home_team || '').trim(),
    away_team: String(input.away_team || '').trim(),
    category,
    gender,
    years: Number.isFinite(yearNum) && yearNum >= 1990 && yearNum <= 2100 ? yearNum : null,
    quarters,
    quarter_minutes: quarterMinutes,
    date: input.date || nowIso,
    venue: String(input.venue || '').trim() || null,
    status,
    home_score: parseScore(input.home_score),
    away_score: parseScore(input.away_score),
    notes: String(input.notes || '').trim() || null,
    source: input.source === 'scan' ? 'scan' : 'manual',
    created_at: input.created_at || nowIso,
    updated_at: nowIso,
  };
}

export async function loadScrimmageWorkspace() {
  const sb = getClient();
  if (!sb) {
    return {
      sessions: readLocal(LOCAL_SESSIONS_KEY),
      stats: readLocal(LOCAL_STATS_KEY),
      shots: readLocal(LOCAL_SHOTS_KEY),
      mode: 'local',
      error: '',
    };
  }

  try {
    const [sessRes, statsRes, shotsRes] = await Promise.all([
      sb
        .from('scrimmage_sessions')
        .select('*')
        .order('date', { ascending: false }),
      sb
        .from('scrimmage_player_stats')
        .select('*'),
      sb
        .from('scrimmage_shots')
        .select('*')
        .order('created_at', { ascending: true }),
    ]);

    if (sessRes.error) throw sessRes.error;
    if (statsRes.error) throw statsRes.error;
    if (shotsRes.error) throw shotsRes.error;

    const sessions = sessRes.data || [];
    const stats = statsRes.data || [];
    const shots = shotsRes.data || [];

    writeLocal(LOCAL_SESSIONS_KEY, sessions);
    writeLocal(LOCAL_STATS_KEY, stats);
    writeLocal(LOCAL_SHOTS_KEY, shots);

    return { sessions, stats, shots, mode: 'cloud', error: '' };
  } catch (err) {
    return {
      sessions: readLocal(LOCAL_SESSIONS_KEY),
      stats: readLocal(LOCAL_STATS_KEY),
      shots: readLocal(LOCAL_SHOTS_KEY),
      mode: 'local',
      error: friendlyDbError(err),
    };
  }
}

export async function saveScrimmageSession(input) {
  const record = sanitizeSessionPayload(input);
  const sb = getClient();

  if (sb) {
    const { data, error } = await sb
      .from('scrimmage_sessions')
      .upsert(record, { onConflict: 'id' })
      .select('*')
      .single();
    if (error) throw new Error(friendlyDbError(error));
    const saved = data || record;
    const local = readLocal(LOCAL_SESSIONS_KEY).filter(s => s.id !== saved.id);
    writeLocal(LOCAL_SESSIONS_KEY, [saved, ...local]);
    return saved;
  }

  const local = readLocal(LOCAL_SESSIONS_KEY).filter(s => s.id !== record.id);
  writeLocal(LOCAL_SESSIONS_KEY, [record, ...local]);
  return record;
}

export async function deleteScrimmageSession(sessionId) {
  if (!sessionId) return;
  const sb = getClient();
  if (sb) {
    const { error } = await sb
      .from('scrimmage_sessions')
      .delete()
      .eq('id', sessionId);
    if (error) throw new Error(friendlyDbError(error));
  }
  writeLocal(LOCAL_SESSIONS_KEY, readLocal(LOCAL_SESSIONS_KEY).filter(s => s.id !== sessionId));
  writeLocal(LOCAL_STATS_KEY, readLocal(LOCAL_STATS_KEY).filter(s => s.session_id !== sessionId));
  writeLocal(LOCAL_SHOTS_KEY, readLocal(LOCAL_SHOTS_KEY).filter(s => s.session_id !== sessionId));
}

export async function replaceScrimmagePlayerStats(sessionId, teamSide, rows = []) {
  if (!sessionId) throw new Error('Session ID is required.');
  const side = teamSide === 'away' ? 'away' : 'home';
  const nowIso = new Date().toISOString();

  const cleanRows = rows
    .filter(r => String(r.player_name || '').trim() !== '' || Boolean(r.player_id))
    .map(r => {
      const n = normalizeScrimmageStatRow(r);
      return {
        id: r.id || uuid(),
        session_id: sessionId,
        player_id: r.player_id || null,
        team_side: side,
        player_name: String(r.player_name || 'Guest Player').trim(),
        jersey_number: r.jersey_number != null && String(r.jersey_number).trim() !== '' ? String(r.jersey_number).trim() : null,
        pts: n.pts,
        pm2: n.pm2,
        pa2: n.pa2,
        pm3: n.pm3,
        pa3: n.pa3,
        ftm: n.ftm,
        fta: n.fta,
        orb: n.orb,
        drb: n.drb,
        trb: n.trb,
        ast: n.ast,
        stl: n.stl,
        blk: n.blk,
        tov: n.tov,
        pf: n.pf,
        created_at: r.created_at || nowIso,
        updated_at: nowIso,
      };
    });

  const sb = getClient();
  if (sb) {
    const existingRes = await sb
      .from('scrimmage_player_stats')
      .select('id')
      .eq('session_id', sessionId)
      .eq('team_side', side);
    if (existingRes.error) throw new Error(friendlyDbError(existingRes.error));

    const keepIds = new Set(cleanRows.map(r => r.id));
    const toDelete = (existingRes.data || []).map(r => r.id).filter(id => !keepIds.has(id));

    if (cleanRows.length > 0) {
      const { error: upsertErr } = await sb
        .from('scrimmage_player_stats')
        .upsert(cleanRows, { onConflict: 'id' });
      if (upsertErr) throw new Error(friendlyDbError(upsertErr));
    }

    if (toDelete.length > 0) {
      const { error: delErr } = await sb
        .from('scrimmage_player_stats')
        .delete()
        .in('id', toDelete);
      if (delErr) throw new Error(friendlyDbError(delErr));
    }
  }

  const others = readLocal(LOCAL_STATS_KEY).filter(
    r => !(r.session_id === sessionId && (r.team_side || 'home') === side),
  );
  writeLocal(LOCAL_STATS_KEY, [...others, ...cleanRows]);
  return cleanRows;
}

export async function addScrimmageShot(input) {
  const record = {
    id: input.id || uuid(),
    session_id: input.session_id,
    player_id: input.player_id || null,
    player_name: String(input.player_name || '').trim() || null,
    team_side: input.team_side === 'away' ? 'away' : 'home',
    period: Math.max(1, parseInt(input.period, 10) || 1),
    made: Boolean(input.made),
    pos_left: Math.max(0, Math.min(100, Number(input.pos_left) || 0)),
    pos_top: Math.max(0, Math.min(100, Number(input.pos_top) || 0)),
    created_at: new Date().toISOString(),
  };

  const sb = getClient();
  if (sb) {
    const { data, error } = await sb
      .from('scrimmage_shots')
      .insert(record)
      .select('*')
      .single();
    if (error) throw new Error(friendlyDbError(error));
    const saved = data || record;
    writeLocal(LOCAL_SHOTS_KEY, [...readLocal(LOCAL_SHOTS_KEY), saved]);
    return saved;
  }

  writeLocal(LOCAL_SHOTS_KEY, [...readLocal(LOCAL_SHOTS_KEY), record]);
  return record;
}

export async function deleteScrimmageShot(shotId) {
  if (!shotId) return;
  const sb = getClient();
  if (sb) {
    const { error } = await sb
      .from('scrimmage_shots')
      .delete()
      .eq('id', shotId);
    if (error) throw new Error(friendlyDbError(error));
  }
  writeLocal(LOCAL_SHOTS_KEY, readLocal(LOCAL_SHOTS_KEY).filter(s => s.id !== shotId));
}

export async function clearScrimmageShots(sessionId, teamSide = '') {
  if (!sessionId) return;
  const sb = getClient();
  if (sb) {
    let query = sb.from('scrimmage_shots').delete().eq('session_id', sessionId);
    if (teamSide) query = query.eq('team_side', teamSide);
    const { error } = await query;
    if (error) throw new Error(friendlyDbError(error));
  }
  writeLocal(
    LOCAL_SHOTS_KEY,
    readLocal(LOCAL_SHOTS_KEY).filter(s => {
      if (s.session_id !== sessionId) return true;
      return teamSide ? (s.team_side || 'home') !== teamSide : false;
    }),
  );
}
