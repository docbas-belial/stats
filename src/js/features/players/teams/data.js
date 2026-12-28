import {
  aggregateTeamMatches,
  inferMatchGender,
  inferMatchLevel,
  loadMatchMetaMap,
  dedupeMatchesBySourceId,
  normalizeGender,
  normalizeMatchLevel,
  resolvePmsTeam,
} from '../../../../shared/utils/match-utils.js';

export function getTeamMatchGender(match, gs, compMeta = null) {
  return normalizeGender(
    gs?.gender || gs?.category || gs?.division
    || match.gender || match.category || match.division
    || compMeta?.gender || compMeta?.category || compMeta?.division,
    inferMatchGender({
      ...match,
      competition: compMeta?.name || match.competition,
      category: [match.category, compMeta?.category].filter(Boolean).join(' '),
      division: [match.division, compMeta?.division].filter(Boolean).join(' '),
    }),
  );
}

export function getTeamMatchLevel(match, gs, compMeta = null) {
  return normalizeMatchLevel(
    gs?.level || match.level || compMeta?.level,
    inferMatchLevel({
      ...match,
      competition: compMeta?.name || match.competition,
      category: [match.category, compMeta?.category].filter(Boolean).join(' '),
      division: [match.division, compMeta?.division].filter(Boolean).join(' '),
    }),
  );
}

let _teamsBaseCache = { rev: -1, data: null };

export async function getTeamsBaseData() {
  const rev = (typeof window !== 'undefined' && typeof window.getDbRevision === 'function')
    ? window.getDbRevision()
    : -1;
  if (rev >= 0 && _teamsBaseCache.rev === rev && _teamsBaseCache.data) {
    return _teamsBaseCache.data;
  }

  const [matches, players, rosters, pmsList, competitionMetadata] = await Promise.all([
    txGetAll('matches'),
    txGetAll('players'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
    getSetting('gs_competitions', []),
  ]);

  const compById = new Map();
  const compByName = new Map();
  for (const comp of (competitionMetadata || [])) {
    for (const id of [comp.id, comp.compId, comp.gs_comp_id, comp.competition_id]) {
      if (id != null && String(id).trim()) compById.set(String(id).trim(), comp);
    }
    if (comp.name) compByName.set(String(comp.name).trim().toLowerCase(), comp);
  }
  const getMatchCompetition = (match, gs = null) => compById.get(String(
    match.competition_id || gs?.compId || '',
  ).trim())
    || compByName.get(String(match.competition || '').trim().toLowerCase())
    || null;

  const pmsMap = Object.fromEntries(pmsList.map(s => [`${s.match_id}_${s.player_id}`, s]));
  const rostersByMatch = new Map();
  for (const r of rosters) {
    if (!r.match_id) continue;
    let bucket = rostersByMatch.get(r.match_id);
    if (!bucket) { bucket = []; rostersByMatch.set(r.match_id, bucket); }
    bucket.push(r);
  }
  const pmsByMatch = new Map();
  for (const s of pmsList) {
    if (!s.match_id) continue;
    let bucket = pmsByMatch.get(s.match_id);
    if (!bucket) { bucket = []; pmsByMatch.set(s.match_id, bucket); }
    bucket.push(s);
  }
  const completed = matches.filter(m => m.status === 'completed' || m.status === 'archived');
  const { gsMap: gsByMatch, metaByMatch } = await loadMatchMetaMap(completed, getSetting);
  const uniqueCompleted = dedupeMatchesBySourceId(completed, gsByMatch, metaByMatch);
  const filterRows = uniqueCompleted.flatMap(m => {
    const gs = gsByMatch[m.id];
    const compMeta = getMatchCompetition(m, gs);
    const competition = metaByMatch[m.id]?.competition || compMeta?.name || m.competition || '';
    const base = {
      year: metaByMatch[m.id]?.year || (m.date || '').slice(0, 4) || '',
      competition,
      level: metaByMatch[m.id]?.level || getTeamMatchLevel(m, gs, compMeta) || '',
      ageGroup: metaByMatch[m.id]?.ageGroup || gs?.ageGroup || m.ageGroup || '',
      gender: normalizeGender(metaByMatch[m.id]?.gender || getTeamMatchGender(m, gs, compMeta) || ''),
    };
    return [...new Set([m.home_team, m.opponent].filter(Boolean))].map(team => ({ ...base, team }));
  });

  const data = { players, rosters, pmsMap, rostersByMatch, pmsByMatch, gsByMatch, metaByMatch, uniqueCompleted, filterRows, getMatchCompetition };
  if (rev >= 0) _teamsBaseCache = { rev, data };
  return data;
}

export async function buildTeamProfileData(selectedTeam, teamMatches, baseData) {
  const { players, rosters, pmsMap, rostersByMatch, pmsByMatch, gsByMatch, metaByMatch } = baseData;

  const views = teamMatches.map(m => {
    const isAway = String(m.opponent || '').trim().toLowerCase() === String(selectedTeam).trim().toLowerCase()
      && String(m.home_team || '').trim().toLowerCase() !== String(selectedTeam).trim().toLowerCase();
    return {
      m,
      myScore: isAway ? m.away_score : m.home_score,
      oppScore: isAway ? m.home_score : m.away_score,
      oppLabel: isAway ? (m.home_team || 'Home') : m.opponent,
      mySide: isAway ? 'away' : 'home',
      oppSide: isAway ? 'home' : 'away',
    };
  });

  const wins = views.filter(v => (v.myScore || 0) > (v.oppScore || 0)).length;
  const losses = views.length - wins;
  const winRate = views.length ? `${Math.round((wins / views.length) * 100)}%` : '0%';
  const totalPts = views.reduce((a, v) => a + (v.myScore || 0), 0);
  const totalOppPts = views.reduce((a, v) => a + (v.oppScore || 0), 0);
  const avgPts = views.length ? (totalPts / views.length).toFixed(1) : '—';
  const avgOpp = views.length ? (totalOppPts / views.length).toFixed(1) : '—';
  const diffNum = views.length ? (totalPts - totalOppPts) / views.length : null;
  const avgDiff = diffNum != null ? `${diffNum > 0 ? '+' : ''}${diffNum.toFixed(1)}` : '—';
  const last5 = [...views].sort((a, b) => new Date(b.m.date || 0) - new Date(a.m.date || 0)).slice(0, 5);
  const recentForm = last5.map(v => ((v.myScore || 0) > (v.oppScore || 0) ? 'W' : 'L')).join('-') || '—';

  const defaultTeamName = await getSetting('team_name', 'My Team');
  const teamAgg = views.length
    ? aggregateTeamMatches(teamMatches, selectedTeam, { gsMap: gsByMatch, defaultTeamName, rosters, pmsMap })
    : { adv: {} };
  const offRtg = teamAgg.adv?.offRtg ?? '—';
  const defRtg = teamAgg.adv?.defRtg ?? '—';
  const netRtgNum = Number(teamAgg.adv?.netRtg);
  const netRtg = Number.isFinite(netRtgNum) ? `${netRtgNum > 0 ? '+' : ''}${netRtgNum.toFixed(1)}` : (teamAgg.adv?.netRtg ?? '—');
  const netRtgPositive = Number.isFinite(netRtgNum) ? netRtgNum >= 0 : true;
  const efgPct = Number.isFinite(Number(teamAgg.adv?.efgPct)) ? `${Number(teamAgg.adv.efgPct).toFixed(1)}%` : '—';

  const compStats = {};
  for (const v of views) {
    const m = v.m;
    const cName = metaByMatch[m.id]?.competition || m.competition || '(No Competition)';
    const gs = gsByMatch[m.id];
    if (!compStats[cName]) {
      compStats[cName] = {
        name: cName,
        level: metaByMatch[m.id]?.level || gs?.level || m.level || '—',
        gender: metaByMatch[m.id]?.gender || gs?.gender || '—',
        gp: 0,
        w: 0,
        l: 0,
        pts: 0,
        oppPts: 0,
      };
    }
    const cs = compStats[cName];
    cs.gp++;
    if ((v.myScore || 0) > (v.oppScore || 0)) cs.w++; else cs.l++;
    cs.pts += v.myScore || 0;
    cs.oppPts += v.oppScore || 0;
  }
  const compList = Object.values(compStats).sort((a, b) => b.gp - a.gp || a.name.localeCompare(b.name));

  const playerById = new Map(players.map(p => [p.id, p]));
  const playerByName = new Map();
  for (const p of players) {
    const k = String(p.name || '').trim().toLowerCase();
    if (k && !playerByName.has(k)) playerByName.set(k, p);
  }

  const pAgg = {};
  const ensureAgg = (key, name, id = null) => {
    if (!pAgg[key]) {
      pAgg[key] = { id, name, gp: 0, pts: 0, fgm: 0, fga: 0, ftm: 0, fta: 0, drb: 0, trb: 0, ast: 0, stl: 0, blk: 0, tov: 0 };
    }
    return pAgg[key];
  };

  for (const v of views) {
    const m = v.m;
    const gs = gsByMatch[m.id];
    if (gs && (gs.homeBox?.length || gs.awayBox?.length)) {
      const box = v.mySide === 'away' ? gs.awayBox : gs.homeBox;
      for (const row of (box || [])) {
        const rawName = String(row.name || '').trim();
        if (!rawName) continue;
        const pRec = playerByName.get(rawName.toLowerCase());
        const key = pRec ? pRec.id : `name:${rawName.toLowerCase()}`;
        const a = ensureAgg(key, pRec?.name || rawName, pRec?.id || null);
        const fgm = row.fgm != null ? row.fgm : ((row.pm2 || 0) + (row.pm3 || 0));
        const fga = row.fga != null ? row.fga : ((row.pa2 || 0) + (row.pa3 || 0));
        const drb = row.drb != null ? row.drb : 0;
        const trb = row.trb != null ? row.trb : ((row.orb || 0) + drb);
        a.gp++;
        a.pts += row.pts || 0;
        a.fgm += fgm;
        a.fga += fga;
        a.ftm += row.ftm || 0;
        a.fta += row.fta || 0;
        a.drb += drb;
        a.trb += trb;
        a.ast += row.ast || 0;
        a.stl += row.stl || 0;
        a.blk += row.blk || 0;
        a.tov += row.tov || 0;
      }
    } else {
      const rosterByPid = {};
      for (const r of (rostersByMatch.get(m.id) || [])) if (r.player_id) rosterByPid[r.player_id] = r;
      const pids = new Set(Object.keys(rosterByPid));
      for (const s of (pmsByMatch.get(m.id) || [])) if (s.player_id) pids.add(s.player_id);

      for (const pid of pids) {
        const pms = pmsMap[`${m.id}_${pid}`] || null;
        const team = resolvePmsTeam(m, pms, rosterByPid[pid], 'My Team');
        if (team !== selectedTeam) continue;
        const pRec = playerById.get(pid);
        const a = ensureAgg(pid, pRec?.name || 'Unknown', pid);
        a.gp++;
        const pm2 = pms?.pm2 || 0;
        const pa2 = pms?.pa2 || 0;
        const pm3 = pms?.pm3 || 0;
        const pa3 = pms?.pa3 || 0;
        const orb = pms?.orb || 0;
        const drb = pms?.drb || 0;
        a.pts += pms?.pts || 0;
        a.fgm += pm2 + pm3;
        a.fga += pa2 + pa3;
        a.ftm += pms?.ftm || 0;
        a.fta += pms?.fta || 0;
        a.drb += drb;
        a.trb += orb + drb;
        a.ast += pms?.ast || 0;
        a.stl += pms?.stl || 0;
        a.blk += pms?.blk || 0;
        a.tov += pms?.tov || 0;
      }
    }
  }

  const teamPlayersList = Object.values(pAgg).map(a => {
    const effTotal = a.pts + a.trb + a.ast + a.stl + a.blk - a.tov - (a.fga - a.fgm) - (a.fta - a.ftm);
    return {
      ...a,
      effTotal,
      ppg: a.gp > 0 ? a.pts / a.gp : 0,
      rpg: a.gp > 0 ? a.trb / a.gp : 0,
      effAvg: a.gp > 0 ? effTotal / a.gp : 0,
      fgPctVal: a.fga > 0 ? (a.fgm / a.fga) * 100 : 0,
    };
  });

  return {
    views,
    wins,
    losses,
    winRate,
    avgPts,
    avgOpp,
    diffNum,
    avgDiff,
    last5,
    recentForm,
    offRtg,
    defRtg,
    netRtg,
    netRtgPositive,
    efgPct,
    compList,
    teamPlayersList,
  };
}
