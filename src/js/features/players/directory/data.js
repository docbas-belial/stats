import { state } from '../../../../shared/config/state.js';
import { extractMatchYear } from '../player-report.js';
import {
  dedupeMatchesBySourceId,
  extractMatchMeta,
  loadMatchMetaMap,
  matchRecordKeys,
  normalizeBoxRow,
  resolvePmsTeam,
} from '../../../../shared/utils/match-utils.js';

export const PLAYERS_FILTER_STORAGE_KEY = 'ys_players_filters_v1';

export const safeHtml = value => (typeof escapeHtml === 'function'
  ? escapeHtml(value)
  : String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])));

export const encodeParam = val => encodeURIComponent(String(val ?? '')).replace(/'/g, '%27');

export function _persistPlayersFilters() {
  try {
    sessionStorage.setItem(PLAYERS_FILTER_STORAGE_KEY, JSON.stringify({
      year: state.playersYear || '',
      comp: state.playersComp || '',
      level: state.playersLevel || '',
      ageGroup: state.playersAgeGroup || '',
      gender: state.playersGender || '',
      team: state.playersTeam || '',
    }));
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function _restorePlayersFiltersIfNeeded() {
  if (state.playersYear || state.playersComp || state.playersLevel || state.playersAgeGroup || state.playersGender || state.playersTeam) {
    return;
  }
  try {
    const raw = sessionStorage.getItem(PLAYERS_FILTER_STORAGE_KEY) || sessionStorage.getItem('ys_teams_filters_v1');
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== 'object') return;
    state.playersYear = saved.year || '';
    state.playersComp = saved.comp || saved.competition || '';
    state.playersLevel = saved.level || '';
    state.playersAgeGroup = saved.ageGroup || '';
    state.playersGender = saved.gender || '';
    state.playersTeam = saved.team || '';
  } catch {
    // Ignore malformed session data
  }
}

export function _fmtMinutes(totalMins, divisor = 1) {
  if (!divisor || totalMins == null || totalMins <= 0) return '—';
  const mins = totalMins / divisor;
  const totalSec = Math.round(mins * 60);
  const mm = Math.floor(totalSec / 60);
  const ss = totalSec % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function _fmtMinutesAvg(totalMins, gp) {
  return _fmtMinutes(totalMins, gp);
}

export async function _buildPlayerDirectoryData() {
  const rev = (typeof window !== 'undefined' && typeof window.getDbRevision === 'function')
    ? window.getDbRevision()
    : -1;
  if (rev >= 0 && window._playerDirCache && window._playerDirCache._rev === rev) {
    return window._playerDirCache;
  }

  const [players, matches, rosters, pmStats] = await Promise.all([
    txGetAll('players'),
    txGetAll('matches'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
  ]);

  const rawCompleted = matches.filter(m => m.status === 'completed' || m.status === 'archived');
  const { gsMap, metaByMatch } = await loadMatchMetaMap(rawCompleted, getSetting);
  const completed = dedupeMatchesBySourceId(rawCompleted, gsMap, metaByMatch);

  // Index player_match_stats by match + player
  const pmsMap = {};
  for (const s of pmStats) {
    pmsMap[`${s.match_id}_${s.player_id || s.player_name}`] = s;
  }

  // Index player by id & lowercase name for Genius Sports box score matching
  const playerById = {};
  const playerByName = {};
  for (const p of players) {
    playerById[p.id] = p;
    const k = String(p.name || '').trim().toLowerCase();
    if (k && !playerByName[k]) playerByName[k] = p;
  }

  const careerByPid = {};
  const ensureCareer = pid => {
    if (!careerByPid[pid]) {
      careerByPid[pid] = {
        gp: 0, minsSum: 0, minsGp: 0,
        pts: 0, fgm: 0, fga: 0, pm3: 0, pa3: 0, orb: 0, drb: 0, trb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, fta: 0, ftm: 0,
        teams: new Set(),
        competitions: new Set(),
        levels: new Set(),
        genders: new Set(),
        entries: [],
      };
    }
    return careerByPid[pid];
  };

  const addEntry = (pid, playerObj, { team, competition, level, ageGroup, gender, year, minutes, stats }) => {
    const c = ensureCareer(pid);
    const effLevel = level || playerObj?.level || '';
    const effGender = gender || playerObj?.gender || '';
    const minsNum = (minutes != null && !isNaN(Number(minutes))) ? Number(minutes) : null;

    c.gp += 1;
    if (minsNum !== null) {
      c.minsSum += minsNum;
      c.minsGp += 1;
    }
    c.pts += stats.pts;
    c.fgm += stats.fgm;
    c.fga += stats.fga;
    c.pm3 += stats.pm3;
    c.pa3 += stats.pa3 || 0;
    c.ftm += stats.ftm;
    c.fta += stats.fta;
    c.orb += stats.orb || 0;
    c.drb += stats.drb;
    c.trb += stats.trb;
    c.ast += stats.ast;
    c.stl += stats.stl;
    c.blk += stats.blk;
    c.tov += stats.tov;
    c.pf += stats.pf;

    if (team) c.teams.add(team);
    if (competition) c.competitions.add(competition);
    if (effLevel) c.levels.add(effLevel);
    if (effGender) c.genders.add(effGender);

    c.entries.push({
      team: team || '',
      competition: competition || '',
      level: effLevel,
      ageGroup: ageGroup || '',
      gender: effGender,
      year: year || '',
      minutes: minsNum,
      pts: stats.pts,
      fgm: stats.fgm,
      fga: stats.fga,
      pm3: stats.pm3,
      pa3: stats.pa3 || 0,
      ftm: stats.ftm,
      fta: stats.fta,
      orb: stats.orb || 0,
      drb: stats.drb,
      trb: stats.trb,
      ast: stats.ast,
      stl: stats.stl,
      blk: stats.blk,
      tov: stats.tov,
      pf: stats.pf,
    });
  };

  const allTeamsSet = new Set();
  const allCompsSet = new Set();
  const allYearsSet = new Set();

  for (const m of completed) {
    if (m.home_team) allTeamsSet.add(m.home_team);
    if (m.opponent) allTeamsSet.add(m.opponent);

    const gs = gsMap[m.id];
    const meta = metaByMatch[m.id] || extractMatchMeta(m, gs);
    const mComp = meta.competition || m.competition;
    if (mComp) allCompsSet.add(mComp);

    const mLevel = meta.level;
    const mAgeGroup = meta.ageGroup;
    const mGender = meta.gender;
    const mYear = meta.year || extractMatchYear(m);
    if (mYear) allYearsSet.add(mYear);

    if (gs && (gs.homeBox?.length || gs.awayBox?.length)) {
      const processBox = (box, teamLabel) => {
        for (const row of (box || [])) {
          const p = playerByName[String(row.name || '').trim().toLowerCase()];
          if (!p) continue;
          const fgm = row.fgm != null ? row.fgm : ((row.pm2 || 0) + (row.pm3 || 0));
          const fga = row.fga != null ? row.fga : ((row.pa2 || 0) + (row.pa3 || 0));
          const orb = row.orb != null ? row.orb : 0;
          const drb = row.drb != null ? row.drb : 0;
          const trb = row.trb != null ? row.trb : (orb + drb);
          addEntry(p.id, p, {
            team: teamLabel,
            competition: mComp,
            level: mLevel,
            ageGroup: mAgeGroup,
            gender: mGender,
            year: mYear,
            minutes: row.minutes,
            stats: {
              pts: row.pts || 0,
              fgm,
              fga,
              pm3: row.pm3 || 0,
              pa3: row.pa3 || 0,
              ftm: row.ftm || 0,
              fta: row.fta || 0,
              orb,
              drb,
              trb,
              ast: row.ast || 0,
              stl: row.stl || 0,
              blk: row.blk || 0,
              tov: row.tov || 0,
              pf: row.pf || 0,
            },
          });
        }
      };
      processBox(gs.homeBox, m.home_team || gs.homeTeamName);
      processBox(gs.awayBox, m.opponent || gs.awayTeamName);
    } else {
      const matchKeys = new Set(matchRecordKeys(m, gs));
      const rosterRows = rosters.filter(r => matchKeys.has(String(r.match_id ?? '').trim()));
      const rosterByPid = Object.fromEntries(rosterRows.filter(r => r.player_id).map(r => [r.player_id, r]));
      const statsRows = pmStats.filter(s => matchKeys.has(String(s.match_id ?? '').trim()));
      const pmsByPlayer = new Map();
      for (const s of statsRows) {
        const p = playerById[s.player_id]
          || playerByName[String(s.player_name || s.name || '').trim().toLowerCase()];
        if (p) pmsByPlayer.set(p.id, s);
      }
      const pids = new Set([...Object.keys(rosterByPid), ...pmsByPlayer.keys()]);

      for (const pid of pids) {
        const p = playerById[pid] || playerByName[String(pid).trim().toLowerCase()];
        if (!p) continue;
        const pms = pmsByPlayer.get(p.id) || null;
        const team = resolvePmsTeam(m, pms, rosterByPid[p.id], 'My Team');
        const box = normalizeBoxRow(pms || {});
        const pm2 = box.pm2;
        const pa2 = box.pa2;
        const pm3 = box.pm3;
        const pa3 = box.pa3;
        const orb = box.orb;
        const drb = box.drb;
        addEntry(pid, p, {
          team,
          competition: mComp,
          level: mLevel,
          ageGroup: mAgeGroup,
          gender: mGender,
          year: mYear,
          minutes: pms?.minutes,
          stats: {
            pts: box.pts,
            fgm: pm2 + pm3,
            fga: pa2 + pa3,
            pm3,
            pa3,
            ftm: box.ftm,
            fta: box.fta,
            orb,
            drb,
            trb: orb + drb,
            ast: box.ast,
            stl: box.stl,
            blk: box.blk,
            tov: box.tov,
            pf: box.pf,
          },
        });
      }
    }
  }

  const result = {
    _rev: rev,
    players,
    careerByPid,
    allTeams: [...allTeamsSet].sort((a, b) => a.localeCompare(b)),
    allComps: [...allCompsSet].sort((a, b) => a.localeCompare(b)),
    allYears: [...allYearsSet].sort((a, b) => b.localeCompare(a)),
    completed,
    gsMap,
    rosters,
    pmsMap,
  };
  if (rev >= 0 && typeof window !== 'undefined') window._playerDirCache = result;
  return result;
}

// Older syncs accidentally created opponent box-score players in the roster
// table. They have a jersey number but no local roster/history, while a real
// manually-added new player normally has no imported jersey number yet. Keep
// those legacy rows out of the "new roster" bucket without deleting data.
export function _isLegacyOpponentOrphan(player, careerByPid) {
  if (careerByPid[player.id]?.entries?.length) return false;
  return player.number != null && !player.position && !player.height && !player.dob && !player.notes;
}

export function _aggregateScopedEntries(entries, { year = '', comp = '', level = '', ageGroup = '', gender = '', team = '' } = {}) {
  const matching = (entries || []).filter(e =>
    (!year || e.year === year) &&
    (!comp || e.competition === comp) &&
    (!level || e.level === level) &&
    (!(level === 'Club' && ageGroup) || e.ageGroup === ageGroup) &&
    (!gender || e.gender === gender) &&
    (!team || e.team === team)
  );
  if (!matching.length) return null;

  const agg = {
    gp: 0, minsSum: 0, minsGp: 0,
    pts: 0, fgm: 0, fga: 0, pm3: 0, pa3: 0, orb: 0, drb: 0, trb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, fta: 0, ftm: 0,
    teams: new Set(),
    competitions: new Set(),
  };
  for (const e of matching) {
    agg.gp += 1;
    if (e.minutes !== null && e.minutes !== undefined && !isNaN(Number(e.minutes))) {
      agg.minsSum += Number(e.minutes);
      agg.minsGp += 1;
    }
    agg.pts += e.pts;
    agg.fgm += e.fgm;
    agg.fga += e.fga;
    agg.pm3 += e.pm3;
    agg.pa3 += e.pa3 || 0;
    agg.ftm += e.ftm;
    agg.fta += e.fta;
    agg.orb += e.orb || 0;
    agg.drb += e.drb || 0;
    agg.trb += e.trb;
    agg.ast += e.ast;
    agg.stl += e.stl;
    agg.blk += e.blk;
    agg.tov += e.tov;
    agg.pf += e.pf || 0;
    if (e.team) agg.teams.add(e.team);
    if (e.competition) agg.competitions.add(e.competition);
  }
  return agg;
}
