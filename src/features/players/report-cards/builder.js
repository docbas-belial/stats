import {
  aggregatePlayerStats,
  filterMatchesByPlayer,
  computePlayerDerived,
  mergeBoxInto,
  normalizeBoxRow,
  matchRecordKeys,
  pmsRowsByMatch,
  rowsForMatch,
  dedupeMatchesBySourceId,
  resolvePmsTeam,
  fmtMinutesAvg,
  fmtMinutesTotal,
} from '../../../shared/utils/match-utils.js';
import { extractShotHalfCourtPoint, computeShotZones } from '../../stats/shot-heatmap.js';
import {
  normName,
  pctVal,
  computeAtRimFreq,
  derivePlayerArchetype,
  computeRatingsForPool,
} from './ratings.js';

function playerRowMatchesStrong(row, player, targetName) {
  if (player?.id != null && [row.player_id, row.playerId, row.id].some(id => id != null && String(id) === String(player.id))) {
    return true;
  }
  const rowName = normName(row.name);
  if (!rowName || !targetName) return false;
  if (rowName === targetName) return true;
  const targetTokens = targetName.split(/\s+/).filter(Boolean);
  const rowTokens = rowName.split(/\s+/).filter(Boolean);
  const sharedTokens = targetTokens.filter(token => rowTokens.includes(token));
  return targetTokens.length > 0 && sharedTokens.length >= Math.min(2, targetTokens.length);
}

function playerRowMatchesNumber(row, player) {
  if (player?.number == null) return false;
  const targetNum = String(player.number).trim();
  if (!targetNum) return false;
  return [row.number, row.player_number, row.playerNumber, row.no, row.jersey].some(number => (
    number != null && String(number).trim() === targetNum
  ));
}

function buildBadges(playerAgg, teamRanks, eventRanks, eventSize, gameRows) {
  const badges = [];
  if (playerAgg.rpg >= 6 || eventRanks.rpg === 1) {
    const maxReb = Math.max(0, ...gameRows.map(g => g.trb));
    badges.push({
      code: 'G',
      title: 'GLASS CLEANER',
      detail: `${playerAgg.trb} rebounds (${playerAgg.orb} offensive) · #${eventRanks.rpg} of ${eventSize} players · best ${maxReb} REB.`,
    });
  }
  if (teamRanks.ppg === 1 || playerAgg.ppg >= 10) {
    const topGames = gameRows.filter(g => g.isTeamTopScorer).length;
    badges.push({
      code: 'S',
      title: 'GO-TO SCORER',
      detail: `${playerAgg.pts} points (${playerAgg.ppg.toFixed(1)} PPG) · team top scorer in ${topGames}/${gameRows.length} games · PPP ${playerAgg.pppVal != null ? playerAgg.pppVal.toFixed(2) : '—'}.`,
    });
  }
  if (playerAgg.stocksPg >= 2 || (teamRanks.spg <= 2 && teamRanks.bpg <= 2)) {
    badges.push({
      code: 'T',
      title: 'TWO-WAY IMPACT',
      detail: `${playerAgg.stl} steals & ${playerAgg.blk} blocks (${playerAgg.pf} total fouls) · ${playerAgg.stocksPg.toFixed(1)} stocks/game.`,
    });
  }
  if (badges.length < 3 && (playerAgg.apg >= 2.5 || teamRanks.apg === 1)) {
    badges.push({
      code: 'P',
      title: 'PLAYMAKER',
      detail: `${playerAgg.ast} assists (${playerAgg.apg.toFixed(1)} APG) · AST/TO ratio ${playerAgg.tov > 0 ? (playerAgg.ast / playerAgg.tov).toFixed(2) : playerAgg.ast}.`,
    });
  }
  if (badges.length < 3 && (playerAgg.p3PctVal ?? 0) >= 30 && playerAgg.pm3 >= 2) {
    badges.push({
      code: '3',
      title: 'PERIMETER THREAT',
      detail: `${playerAgg.pm3}/${playerAgg.pa3} 3PT (${playerAgg.p3PctVal.toFixed(1)}%).`,
    });
  }
  return badges.slice(0, 3);
}

function buildZoneInsights(playerShots = []) {
  if (!Array.isArray(playerShots) || !playerShots.length) return { hot: null, cold: null };
  const pts = playerShots.map(extractShotHalfCourtPoint).filter(p => p && !p.isFt);
  if (!pts.length) return { hot: null, cold: null };
  const qualified = computeShotZones(pts).filter(z => z.att >= 3 && z.pct != null);
  if (!qualified.length) return { hot: null, cold: null };

  const hotCandidates = [...qualified]
    .filter(z => z.pct >= (z.id.includes('3') ? 36 : 45))
    .sort((a, b) => b.pct - a.pct || b.att - a.att);
  const coldCandidates = [...qualified]
    .filter(z => z.pct < (z.id.includes('3') ? 25 : 30))
    .sort((a, b) => a.pct - b.pct || b.att - a.att);

  const hot = hotCandidates[0] || null;
  const cold = coldCandidates[0] && coldCandidates[0].id !== hot?.id ? coldCandidates[0] : null;
  return { hot, cold };
}

function buildInsights({ playerAgg, teamRanks, eventRanks, eventSize, gameRows, share, wins, gp, playerShots = [] }) {
  const pct = playerAgg.percentiles;
  const bestGame = [...gameRows].sort((a, b) => b.eff - a.eff || b.pts - a.pts)[0];
  const shotZones = buildZoneInsights(playerShots);

  // 01 Strength
  const strengths = [
    { key: 'rebound', label: 'PAINT DOMINANCE', text: `${playerAgg.rpg.toFixed(1)} REB/G (${(playerAgg.orb / Math.max(1, gp)).toFixed(1)} offensive) · #${eventRanks.rpg} of ${eventSize} event players.`, metric: `${playerAgg.rpg.toFixed(1)}`, unit: 'REB / G' },
    { key: 'scoring', label: 'PRIMARY SCORING ENGINE', text: `${playerAgg.ppg.toFixed(1)} PTS/G (${share.pts.toFixed(1)}% team share) · #${eventRanks.ppg} of ${eventSize} event players.`, metric: `${playerAgg.ppg.toFixed(1)}`, unit: 'PTS / G' },
    { key: 'defense', label: 'DEFENSIVE ANCHOR', text: `${playerAgg.spg.toFixed(1)} STL & ${playerAgg.bpg.toFixed(1)} BLK per game · #${teamRanks.stocks} on team.`, metric: `${playerAgg.stocksPg.toFixed(1)}`, unit: 'STL+BLK / G' },
    { key: 'playmaking', label: 'OFFENSIVE PLAYMAKER', text: `${playerAgg.apg.toFixed(1)} AST/G · #${teamRanks.apg} on team roster.`, metric: `${playerAgg.apg.toFixed(1)}`, unit: 'AST / G' },
  ];
  const topStrength = strengths.sort((a, b) => (pct[b.key] || 0) - (pct[a.key] || 0))[0];

  // 02 Role / Impact
  const starters = gameRows.filter(g => g.role === 'Starter').length;
  const bench = gameRows.filter(g => g.role === 'Bench').length;
  const roleLabel = starters > bench ? 'CONSISTENT STARTER' : bench > 0 ? 'BENCH SPARK' : 'KEY CONTRIBUTOR';
  const roleSub = starters + bench > 0
    ? `${starterText(starters, bench)} · #${teamRanks.eff} team EFF (${playerAgg.effPg.toFixed(1)} EFF/G).`
    : `#${teamRanks.eff} team EFF · #${eventRanks.eff} of ${eventSize} event players.`;

  // 03 Big Game
  const bigGameTitle = bestGame ? `VS ${bestGame.opponent.toUpperCase()}` : 'BEST PERFORMANCE';
  const bigGameDesc = bestGame
    ? `${bestGame.pts} pts, ${bestGame.trb} reb, ${bestGame.ast} ast, ${bestGame.stl} stl (EFF ${bestGame.eff}).`
    : 'No match data available yet.';

  // 04 Weakness / Area to improve
  const weaknesses = [];
  if (playerAgg.fta >= 3 && (playerAgg.ftPctVal ?? 100) < 65) {
    weaknesses.push({
      title: 'FREE THROW ACCURACY',
      desc: `FT ${playerAgg.ftm}/${playerAgg.fta} (${playerAgg.ftPctVal.toFixed(1)}%). Target benchmark >= 70%.`,
      metric: `${playerAgg.ftPctVal.toFixed(0)}%`,
      unit: 'FT%',
    });
  }
  if (playerAgg.pa3 >= 3 && (playerAgg.p3PctVal ?? 100) < 28) {
    weaknesses.push({
      title: '3-POINT SHOOTING',
      desc: `3PT ${playerAgg.pm3}/${playerAgg.pa3} (${playerAgg.p3PctVal.toFixed(1)}%). Improve perimeter consistency.`,
      metric: `${playerAgg.p3PctVal.toFixed(0)}%`,
      unit: '3P%',
    });
  }
  if (playerAgg.tov > 0 && playerAgg.ast / playerAgg.tov < 1) {
    weaknesses.push({
      title: 'BALL SECURITY & PLAYMAKING',
      desc: `AST ${playerAgg.ast} vs TO ${playerAgg.tov} (${(playerAgg.ast / playerAgg.tov).toFixed(2)} ratio). Reduce turnovers.`,
      metric: `${(playerAgg.ast / playerAgg.tov).toFixed(2)}`,
      unit: 'AST/TO',
    });
  }
  if (shotZones.cold) {
    weaknesses.push({
      title: `COLD ZONE: ${shotZones.cold.label.toUpperCase()}`,
      desc: `${shotZones.cold.made}/${shotZones.cold.att} FG (${shotZones.cold.pct}%) from ${shotZones.cold.label}. Improve shot selection & reps.`,
      metric: `${shotZones.cold.pct}%`,
      unit: shotZones.cold.label.toUpperCase(),
    });
  }
  if (!weaknesses.length) {
    weaknesses.push({
      title: 'EFFICIENCY & DISCIPLINE',
      desc: `TS% ${playerAgg.tsPctVal != null ? playerAgg.tsPctVal.toFixed(1) + '%' : '—'} with ${playerAgg.pfPg.toFixed(1)} fouls/game. Maintain consistency.`,
      metric: playerAgg.tsPctVal != null ? `${playerAgg.tsPctVal.toFixed(0)}%` : '—',
      unit: 'TS%',
    });
  }

  const archLabel = playerAgg.archetype || 'ROTATION PLAYER';
  const verdictTitle = wins === gp && gp > 0
    ? `${archLabel} · UNDEFEATED ENGINE.`
    : teamRanks.eff === 1
      ? `${archLabel} · TEAM CORNERSTONE.`
      : `${archLabel}.`;

  const tsStr = playerAgg.tsPctVal != null ? `${playerAgg.tsPctVal.toFixed(1)}% TS` : 'steady efficiency';
  const usgStr = playerAgg.hybrid?.usgPctVal != null ? ` on ${playerAgg.hybrid.usgPctVal.toFixed(1)}% USG` : '';
  const hotZoneStr = shotZones.hot
    ? ` Hot zone: ${shotZones.hot.label} (${shotZones.hot.made}/${shotZones.hot.att}, ${shotZones.hot.pct}% FG).`
    : '';
  const verdictDesc = `${playerAgg.name} profiles as a ${archLabel.toLowerCase()} averaging ${playerAgg.ppg.toFixed(1)} PTS, ${playerAgg.rpg.toFixed(1)} REB, and ${playerAgg.effPg.toFixed(1)} EFF/G (#${eventRanks.eff} in event) with ${tsStr}${usgStr}, accounting for ${share.pts.toFixed(1)}% of ${playerAgg.team}'s scoring.${hotZoneStr}`;

  return {
    verdictTitle,
    verdictDesc,
    shotZones,
    cards: [
      { num: '01', tag: 'STRENGTH', title: topStrength.label, desc: topStrength.text, metric: topStrength.metric, unit: topStrength.unit },
      { num: '02', tag: 'ROLE', title: roleLabel, desc: roleSub, metric: `${playerAgg.effPg.toFixed(1)}`, unit: `EFF / G · #${eventRanks.eff} EVENT` },
      { num: '03', tag: 'BIG GAME', title: bigGameTitle, desc: bigGameDesc, metric: `${bestGame ? bestGame.eff : '—'}`, unit: 'HIGHEST EFF' },
      { num: '04', tag: 'GROWTH AREA', title: weaknesses[0].title, desc: weaknesses[0].desc, metric: weaknesses[0].metric, unit: weaknesses[0].unit },
    ],
  };
}

function starterText(starters, bench) {
  const parts = [];
  if (bench > 0) parts.push(`${bench}x off bench`);
  if (starters > 0) parts.push(`${starters}x starter`);
  return parts.join(', ');
}

function rankOf(list, targetKey, getter) {
  const sorted = [...list].sort((a, b) => (getter(b) ?? -Infinity) - (getter(a) ?? -Infinity));
  const idx = sorted.findIndex(x => x.key === targetKey);
  return idx >= 0 ? idx + 1 : list.length;
}

/**
 * Build complete 4-card player report dataset from scoped matches.
 */
export function buildPlayerReportData({
  scopedMatches = [],
  teamName = '',
  playerName = '',
  gsMap = {},
  players = [],
  rosters = [],
  pmsMap = {},
  playerShots = [],
} = {}) {
  if (!scopedMatches.length || !playerName) return null;

  scopedMatches = dedupeMatchesBySourceId(scopedMatches, gsMap);
  const pmsByMatch = pmsRowsByMatch(pmsMap);

  const targetLower = normName(playerName);

  // 1. Event-wide player pool (for event averages, event rank, percentiles, OVR)
  const rawEventPool = aggregatePlayerStats(scopedMatches, {
    gsMap, players, rosters, pmsMap,
  });
  const ratedEventPool = computeRatingsForPool(rawEventPool);

  // 2. Team-filtered matches & team pool (or all player matches when teamName is omitted)
  const teamMatches = (teamName
    ? scopedMatches.filter(m => normName(m.home_team) === normName(teamName) || normName(m.opponent) === normName(teamName))
    : filterMatchesByPlayer(scopedMatches, { gsMap, players, rosters, pmsMap, playerName })
  ).sort((a, b) => String(a.date || a.created_at || '').localeCompare(String(b.date || b.created_at || '')));

  const rawTeamPool = teamName
    ? aggregatePlayerStats(teamMatches, {
      gsMap, players, rosters, pmsMap, teamFilter: teamName,
    })
    : rawEventPool;
  // Attach event ratings to each team player
  const ratedByKey = new Map(ratedEventPool.map(p => [p.key, p]));
  const teamPool = computeRatingsForPool(rawTeamPool).map(tp => {
    const evMatch = ratedByKey.get(tp.key) || ratedEventPool.find(e => normName(e.name) === normName(tp.name));
    return evMatch ? { ...tp, ratings: evMatch.ratings, percentiles: evMatch.percentiles, archetype: evMatch.archetype } : tp;
  });

  const matchingPlayers = teamPool.filter(p => normName(p.name) === targetLower);
  let playerAgg = matchingPlayers[0] || null;
  if (!teamName && matchingPlayers.length > 1) {
    const merged = {
      ...matchingPlayers[0],
      teams: [...new Set(matchingPlayers.flatMap(p => p.teams || (p.team ? [p.team] : [])))],
      gp: 0,
      minsSum: 0,
      minsGp: 0,
      pts: 0, fgm: 0, fga: 0, pm2: 0, pa2: 0, pm3: 0, pa3: 0, ftm: 0, fta: 0,
      orb: 0, drb: 0, trb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, plus_minus: 0,
    };
    for (const mp of matchingPlayers) {
      merged.gp += mp.gp || 0;
      merged.minsSum += mp.minsSum || 0;
      merged.minsGp += mp.minsGp || 0;
      mergeBoxInto(merged, mp);
    }
    const derived = computePlayerDerived(merged);
    const rated = computeRatingsForPool([
      ...ratedEventPool.filter(p => normName(p.name) !== targetLower),
      { ...merged, ...derived },
    ]).find(p => normName(p.name) === targetLower);
    playerAgg = rated || { ...merged, ...derived };
  }
  if (!playerAgg) return null;

  const playerObj = players.find(p => normName(p.name) === targetLower) || {};

  // 3. Per-game rows for the target player + team journey
  const gameRows = [];
  let teamTotal = { pts: 0, trb: 0, orb: 0, ast: 0, stl: 0, blk: 0, fga: 0, fta: 0, tov: 0, minsSum: 0 };
  let wins = 0;

  for (let i = 0; i < teamMatches.length; i++) {
    const m = teamMatches[i];
    const gs = gsMap[m.id];
    const matchesStrong = r => playerRowMatchesStrong(r, playerObj, targetLower);
    const matchesNumber = r => playerRowMatchesNumber(r, playerObj);
    let matchTeamName = teamName;
    if (!matchTeamName) {
      if (gs && (gs.homeBox?.length || gs.awayBox?.length)) {
        if ((gs.homeBox || []).some(matchesStrong)) matchTeamName = m.home_team || 'My Team';
        else if ((gs.awayBox || []).some(matchesStrong)) matchTeamName = m.opponent || 'Opponent';
        else if (playerObj.team && (m.home_team || '').toLowerCase() === playerObj.team.toLowerCase()) matchTeamName = m.home_team || 'My Team';
        else if (playerObj.team && (m.opponent || '').toLowerCase() === playerObj.team.toLowerCase()) matchTeamName = m.opponent || 'Opponent';
        else if ((gs.homeBox || []).some(matchesNumber)) matchTeamName = m.home_team || 'My Team';
        else if ((gs.awayBox || []).some(matchesNumber)) matchTeamName = m.opponent || 'Opponent';
      }
      if (!matchTeamName) {
        const rec = rowsForMatch(pmsByMatch, m, gs).find(row => matchesStrong({ ...row, name: row.player_name || row.name }));
        if (rec) {
          const roster = rosters.find(r => matchRecordKeys(m, gs).includes(String(r.match_id)) && String(r.player_id || '') === String(rec.player_id || ''));
          matchTeamName = resolvePmsTeam(m, rec, roster, 'My Team');
        }
      }
      matchTeamName ||= m.home_team || 'My Team';
    }
    const isAway = normName(m.opponent) === normName(matchTeamName) && normName(m.home_team) !== normName(matchTeamName);
    const myScore = isAway ? m.away_score : m.home_score;
    const oppScore = isAway ? m.home_score : m.away_score;
    const opponent = isAway ? (m.home_team || 'Opponent') : (m.opponent || 'Opponent');
    const isWin = myScore != null && oppScore != null ? myScore > oppScore : null;
    if (isWin) wins++;

    let myBox = [];
    if (gs && (gs.homeBox?.length || gs.awayBox?.length)) {
      myBox = (isAway ? gs.awayBox : gs.homeBox) || [];
    } else {
      const rosterByPid = {};
      for (const r of rosters) if (r.match_id === m.id && r.player_id) rosterByPid[r.player_id] = r;
      const pids = new Set(Object.keys(rosterByPid));
      for (const s of Object.values(pmsMap)) {
        if (s.match_id === m.id && s.player_id) pids.add(s.player_id);
      }
      for (const pid of pids) {
        const pRec = players.find(p => p.id === pid);
        if (!pRec) continue;
        const pms = pmsMap[`${m.id}_${pid}`] || null;
        const team = resolvePmsTeam(m, pms, rosterByPid[pid], 'My Team');
        if (team !== matchTeamName) continue;
        myBox.push({
          name: pRec.name,
          ...(pms || {}),
          minutes: pms?.minutes ?? null,
          plus_minus: pms?.plus_minus ?? null,
          is_starter: pms?.is_starter ?? null,
        });
      }
    }

    let maxPtsInGame = 0;
    for (const r of myBox) {
      const nr = normalizeBoxRow(r);
      teamTotal.pts += nr.pts;
      teamTotal.trb += nr.trb;
      teamTotal.orb += nr.orb;
      teamTotal.ast += nr.ast;
      teamTotal.stl += nr.stl;
      teamTotal.blk += nr.blk;
      teamTotal.fga += nr.fga;
      teamTotal.fta += nr.fta;
      teamTotal.tov += nr.tov;
      if (nr.minutes != null && !isNaN(Number(nr.minutes))) teamTotal.minsSum += Number(nr.minutes);
      if (nr.pts > maxPtsInGame) maxPtsInGame = nr.pts;
    }

    const pmsRows = rowsForMatch(pmsByMatch, m, gs).filter(row => {
      const roster = rosters.find(r => matchRecordKeys(m, gs).includes(String(r.match_id))
        && String(r.player_id || '') === String(row.player_id || ''));
      return normName(resolvePmsTeam(m, row, roster, 'My Team')) === normName(matchTeamName);
    }).map(row => ({ ...row, name: row.player_name || row.name }));
    const strongBox = myBox.filter(matchesStrong);
    const strongPms = pmsRows.filter(matchesStrong);
    const candidates = (strongBox.length || strongPms.length)
      ? [...strongBox, ...strongPms]
      : [...myBox.filter(matchesNumber), ...pmsRows.filter(matchesNumber)];
    const rowQuality = row => {
      const nr = normalizeBoxRow(row);
      return (Number(nr.minutes) || 0) * 1000
        + ['pts', 'fgm', 'fga', 'pm2', 'pa2', 'pm3', 'pa3', 'ftm', 'fta', 'orb', 'drb', 'trb', 'ast', 'stl', 'blk', 'tov', 'pf']
          .reduce((sum, key) => sum + Math.abs(Number(nr[key]) || 0), 0);
    };
    let rawPlayerRow = candidates.sort((a, b) => rowQuality(b) - rowQuality(a))[0];
    rawPlayerRow ||= { name: playerObj.name || playerName };
    {
      const nr = normalizeBoxRow(rawPlayerRow);
      const derived = computePlayerDerived({ ...nr, gp: 1, minsSum: nr.minutes || 0, minsGp: nr.minutes != null ? 1 : 0 });
      const roleVal = rawPlayerRow.is_starter === true ? 'Starter' : rawPlayerRow.is_starter === false ? 'Bench' : null;
      gameRows.push({
        gameLabel: m.round_label || `Game ${i + 1}`,
        date: m.date || '',
        competition: m.competition || '',
        team: matchTeamName || '',
        hasBoxScore: Boolean(rawPlayerRow),
        opponent,
        stage: m.stage || null,
        myScore,
        oppScore,
        isWin,
        role: roleVal,
        plusMinus: rawPlayerRow.plus_minus ?? rawPlayerRow.plusMinus ?? null,
        ...nr,
        fgPct: pctVal(nr.fgm, nr.fga),
        p2Pct: pctVal(nr.pm2, nr.pa2),
        p3Pct: pctVal(nr.pm3, nr.pa3),
        ftPct: pctVal(nr.ftm, nr.fta),
        eff: derived.eff,
        isTeamTopScorer: nr.pts > 0 && nr.pts === maxPtsInGame,
      });
    }
  }

  // 4. Event Shooting Averages
  const evTotals = rawEventPool.reduce((acc, p) => {
    acc.fgm += p.fgm; acc.fga += p.fga;
    acc.pm2 += p.pm2; acc.pa2 += p.pa2;
    acc.pm3 += p.pm3; acc.pa3 += p.pa3;
    acc.ftm += p.ftm; acc.fta += p.fta;
    return acc;
  }, { fgm: 0, fga: 0, pm2: 0, pa2: 0, pm3: 0, pa3: 0, ftm: 0, fta: 0 });

  const eventAvgs = {
    fgPct: pctVal(evTotals.fgm, evTotals.fga),
    p2Pct: pctVal(evTotals.pm2, evTotals.pa2),
    p3Pct: pctVal(evTotals.pm3, evTotals.pa3),
    ftPct: pctVal(evTotals.ftm, evTotals.fta),
  };

  // 5. Team Share & Ranks
  const shareOf = (val, tot) => (tot > 0 ? (val / tot) * 100 : 0);
  const share = {
    pts: shareOf(playerAgg.pts, teamTotal.pts),
    trb: shareOf(playerAgg.trb, teamTotal.trb),
    orb: shareOf(playerAgg.orb, teamTotal.orb),
    ast: shareOf(playerAgg.ast, teamTotal.ast),
    stl: shareOf(playerAgg.stl, teamTotal.stl),
    blk: shareOf(playerAgg.blk, teamTotal.blk),
    fga: shareOf(playerAgg.fga, teamTotal.fga),
    fta: shareOf(playerAgg.fta, teamTotal.fta),
    equalShare: teamPool.length > 0 ? 100 / teamPool.length : 0,
  };

  const teamRanks = {
    ppg: rankOf(teamPool, playerAgg.key, p => p.ppg),
    rpg: rankOf(teamPool, playerAgg.key, p => p.rpg),
    orbPg: rankOf(teamPool, playerAgg.key, p => (p.gp > 0 ? p.orb / p.gp : 0)),
    bpg: rankOf(teamPool, playerAgg.key, p => p.bpg),
    spg: rankOf(teamPool, playerAgg.key, p => p.spg),
    apg: rankOf(teamPool, playerAgg.key, p => p.apg),
    eff: rankOf(teamPool, playerAgg.key, p => p.effPg),
    ppp: rankOf(teamPool, playerAgg.key, p => p.pppVal ?? -1),
    p2Pct: rankOf(teamPool, playerAgg.key, p => p.p2PctVal ?? -1),
    astTov: rankOf(teamPool, playerAgg.key, p => (p.tov > 0 ? p.ast / p.tov : p.ast)),
    stocks: rankOf(teamPool, playerAgg.key, p => p.stocksPg),
    ovr: rankOf(teamPool, playerAgg.key, p => p.ratings.ovr),
  };

  const eventRanks = {
    ppg: rankOf(ratedEventPool, playerAgg.key, p => p.ppg),
    rpg: rankOf(ratedEventPool, playerAgg.key, p => p.rpg),
    eff: rankOf(ratedEventPool, playerAgg.key, p => p.effPg),
    ovr: rankOf(ratedEventPool, playerAgg.key, p => p.ratings.ovr),
  };

  // 6. Scoring source breakdown
  const pts2 = playerAgg.pm2 * 2;
  const pts3 = playerAgg.pm3 * 3;
  const ptsFt = playerAgg.ftm;
  const ptsTot = Math.max(1, playerAgg.pts);
  const scoringSources = {
    pts2, pct2: (pts2 / ptsTot) * 100,
    pts3, pct3: (pts3 / ptsTot) * 100,
    ptsFt, pctFt: (ptsFt / ptsTot) * 100,
  };

  // Refine USG% using exact team totals and At-Rim Freq using shot coordinates
  if (playerAgg.minsSum > 0 && teamTotal.minsSum > 0) {
    const playerPoss = playerAgg.fga + 0.44 * playerAgg.fta + playerAgg.tov;
    const teamPoss = teamTotal.fga + 0.44 * teamTotal.fta + teamTotal.tov;
    if (teamPoss > 0) {
      playerAgg.hybrid.usgPctVal = 100 * (playerPoss * (teamTotal.minsSum / 5)) / (playerAgg.minsSum * teamPoss);
    }
  }
  playerAgg.hybrid.atRimFreq = computeAtRimFreq(playerShots, playerAgg.pa2, playerAgg.fga);
  playerAgg.archetype = derivePlayerArchetype(playerAgg);

  const badges = buildBadges(playerAgg, teamRanks, eventRanks, ratedEventPool.length, gameRows);
  const insights = buildInsights({
    playerAgg,
    teamRanks,
    eventRanks,
    eventSize: ratedEventPool.length,
    gameRows,
    share,
    wins,
    gp: teamMatches.length,
    playerShots,
  });

  // 7. Stage split (Group vs Knockout if stage is populated)
  const groupGames = gameRows.filter(g => g.stage === 'group');
  const knockoutGames = gameRows.filter(g => g.stage === 'knockout');
  const summarizeSplit = rows => {
    if (!rows.length) return null;
    const sum = rows.reduce((a, r) => ({
      pts: a.pts + r.pts, fgm: a.fgm + r.fgm, fga: a.fga + r.fga, trb: a.trb + r.trb, eff: a.eff + r.eff,
    }), { pts: 0, fgm: 0, fga: 0, trb: 0, eff: 0 });
    return {
      gp: rows.length,
      ppg: sum.pts / rows.length,
      fgPct: pctVal(sum.fgm, sum.fga),
      rpg: sum.trb / rows.length,
      effPg: sum.eff / rows.length,
    };
  };

  const stageSplit = (groupGames.length || knockoutGames.length)
    ? { group: summarizeSplit(groupGames), knockout: summarizeSplit(knockoutGames) }
    : null;

  return {
    player: {
      name: playerAgg.name,
      number: playerAgg.number ?? playerObj.number ?? null,
      position: playerObj.position || '',
      team: teamName || (playerAgg.teams?.length === 1 ? playerAgg.teams[0] : (playerAgg.teams?.join(' / ') || 'All Teams')),
      gp: playerAgg.gp,
      teamGp: teamMatches.length,
      wins,
      winPct: teamMatches.length > 0 ? Math.round((wins / teamMatches.length) * 100) : 0,
      minPerGame: fmtMinutesAvg(playerAgg.minsSum, playerAgg.minsGp),
      minTotal: fmtMinutesTotal(playerAgg.minsSum, playerAgg.minsGp > 0),
    },
    stats: playerAgg,
    gameRows,
    eventAvgs,
    eventSize: ratedEventPool.length,
    eventRanks,
    teamPool,
    teamRanks,
    share,
    scoringSources,
    stageSplit,
    badges,
    insights,
  };
}
