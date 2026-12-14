import { aggregatePlayerStats } from '../../core/match-utils.js';
import { loadMatchMetaMap, filterMatchesByScope, aggregateTeamMatches, rowsForMatch, resolvePmsTeam, pmsRowsByMatch } from '../../core/match-utils.js';
import { renderReportStage, exportReportStage, ensureReportStyles } from '../../services/tab-export.js';
import { setActiveTeam, syncActiveTeam } from '../../core/active-team.js';

let _reportsSubtab = 'visual';
let _vrcSection = 'Team Overview';
let _vrcFormat = 'png';
let _vrcBoxMode = 'Total';
let _vrcCourtMode = 'dots';
let _vrcFilters = { year: '', competition: '', level: '', ageGroup: '', gender: '', team: '' };
let _vrcData = null;

const safe = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const vrcSections = ['Team Overview', 'Team Analytics', 'Player Analytics', 'Box Score', 'Shooting Chart', 'Team Trends'];
const vrcYear = (match, meta = {}) => String(meta.year || match.year || (match.date || '').slice(0, 4) || '');

/**
 * Extracts the GameStats / external match ID consistently with shot-chart.js.
 */
function extractGsMatchId(match, gs = {}) {
  const candidates = [
    gs?.gsMatchId,
    gs?.matchId,
    gs?.gs_match_id,
    match?.gs_match_id,
    match?.external_id,
    _vrcData?.gsIdByMatchId?.[match?.id],
  ];
  for (const c of candidates) {
    if (c != null && String(c).trim() !== '') return String(c).trim();
  }
  const idStr = String(match?.id || '');
  const mPrefix = idStr.match(/^(?:gs[_-])?(\d+)$/i);
  if (mPrefix) return mPrefix[1];
  const mTail = idStr.match(/[_-](\d{5,})$/);
  if (mTail) return mTail[1];
  return '';
}

/**
 * Converts shot coordinates (0-100% scale from match_shots, 0-1 normalized, or raw 2800x1500)
 * into 0-100 percentage coordinates matching shot-chart.js.
 */
function normalizeShotPercent(shot) {
  const rawX = Number(shot?.norm_x) || 0;
  const rawY = Number(shot?.norm_y) || 0;

  if (rawX <= 1 && rawY <= 1 && (rawX !== 0 || rawY !== 0)) {
    return { nx: rawX * 100, ny: rawY * 100 };
  }
  if (rawX <= 100 && rawY <= 100) {
    return { nx: rawX, ny: rawY };
  }
  return {
    nx: (rawX / 2800) * 100,
    ny: (rawY / 1500) * 100,
  };
}

/**
 * Maps a shot onto the 2800x1500 full-court SVG coordinate space.
 * When flipSecondHalf is true (Full Court Dots view for a single team), Q3+ shots
 * are mirrored to match shot-chart.js orientation.
 */
function toFullCourtCoords(shot, flipSecondHalf = false) {
  const { nx, ny } = normalizeShotPercent(shot);
  const period = Number(shot?.quarter) || 1;
  const isSecondHalf = flipSecondHalf && period >= 3;
  const leftPct = isSecondHalf ? (100 - nx) : nx;
  const topPct = isSecondHalf ? ny : (100 - ny);

  return {
    x: Math.max(0, Math.min(2800, (leftPct / 100) * 2800)),
    y: Math.max(0, Math.min(1500, (topPct / 100) * 1500)),
  };
}

async function loadVisualReportData() {
  const [matches, players, rosters, pmsList] = await Promise.all([
    txGetAll('matches'),
    txGetAll('players'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
  ]);
  const completed = matches.filter(match => match.status === 'completed' || match.status === 'archived');
  const { gsMap: gsByMatch, metaByMatch } = await loadMatchMetaMap(completed, getSetting);
  const gsIdByMatchId = Object.fromEntries(completed.map(match => [match.id, gsByMatch[match.id]?.gsMatchId]).filter(([, id]) => id));
  _vrcData = { completed, allMatches: matches, players, rosters, pmsList, gsByMatch, gsIdByMatchId, metaByMatch, defaultTeamName: await getSetting('team_name', 'My Team') };
}

function filterOptions(matches, field) {
  const values = new Set();
  for (const match of matches) {
    const meta = _vrcData.metaByMatch[match.id] || {};
    if (field === 'team') {
      if (match.home_team) values.add(match.home_team);
      if (match.opponent) values.add(match.opponent);
    } else {
      const value = field === 'competition' ? (meta.competition || match.competition) : field === 'year' ? vrcYear(match, meta) : meta[field];
      if (value) values.add(String(value));
    }
  }
  return [...values].sort((a, b) => a.localeCompare(b));
}

function renderVisualReportView() {
  const data = _vrcData;
  const select = (field, label, options) => `
    <label class="ys-vrc-filter-label">
      <span>${label}</span>
      <select data-vrc-filter="${field}" class="form-select">
        <option value="">All ${label}s</option>
        ${options.map(value => `<option value="${safe(value)}" ${_vrcFilters[field] === value ? 'selected' : ''}>${safe(value)}</option>`).join('')}
      </select>
    </label>
  `;

  const available = {};
  let scoped = data.completed;
  for (const field of ['year', 'competition', 'level', 'gender', 'team']) {
    available[field] = filterOptions(scoped, field);
    if (_vrcFilters[field]) {
      scoped = scoped.filter(match => {
        const meta = data.metaByMatch[match.id] || {};
        if (field === 'team') return match.home_team === _vrcFilters.team || match.opponent === _vrcFilters.team;
        return String(field === 'competition' ? (meta.competition || match.competition || '') : field === 'year' ? vrcYear(match, meta) : (meta[field] || '')) === _vrcFilters[field];
      });
    }
  }

  const pill = (label, key, active) => `
    <button type="button" data-vrc-section="${key}" class="ys-vrc-pill ${active ? 'is-active' : ''}">${label}</button>
  `;

  const downloadIcon = `
    <svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true">
      <path stroke-linecap="round" stroke-linejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V4"/>
    </svg>
  `;

  return `
    <section class="ys-vrc-workspace">
      <div class="ys-vrc-filters">
        ${select('year', 'Year', available.year)}
        ${select('competition', 'Competition', available.competition)}
        ${select('level', 'Level', available.level)}
        ${select('gender', 'Gender', available.gender)}
        ${select('team', 'Team', available.team)}
      </div>

      <div class="ys-vrc-toolbar no-print">
        <div class="ys-vrc-pill-group">
          ${vrcSections.map(section => pill(section, section, _vrcSection === section)).join('')}
        </div>

        <div class="ys-vrc-actions">
          <div class="ys-vrc-pill-group ys-vrc-format-group">
            <button type="button" data-vrc-format="png" class="ys-vrc-mode-btn ${_vrcFormat === 'png' ? 'is-active' : ''}">PNG Export (Dark Card)</button>
            <button type="button" data-vrc-format="pdf" class="ys-vrc-mode-btn ${_vrcFormat === 'pdf' ? 'is-active' : ''}">PDF Export (A4 Print Sheet)</button>
          </div>
          <button type="button" data-vrc-download class="ys-vrc-download-btn">
            ${downloadIcon}
            <span>${_vrcFormat === 'pdf' ? 'Print / Save PDF' : 'Export PNG'}</span>
          </button>
        </div>
      </div>

      <div id="ysVrcStage" class="ys-vrc-stage"></div>
    </section>
  `;
}

function scopedVrcMatches() {
  const { _vrcFilters: f, _vrcData: d } = { _vrcFilters, _vrcData };
  let list = filterMatchesByScope(d.completed, d.metaByMatch, { year: f.year, competition: f.competition, level: f.level, ageGroup: f.ageGroup, gender: f.gender });
  if (f.team) list = list.filter(match => match.home_team === f.team || match.opponent === f.team);
  const unique = new Map();
  for (const match of list) {
    const gs = d.gsByMatch[match.id] || {};
    const gsId = gs.gsMatchId || gs.matchId || gs.gs_match_id || match.gs_match_id || d.gsIdByMatchId[match.id];
    const team = _vrcFilters.team;
    const away = team && match.opponent === team;
    const opponent = away ? match.home_team : match.opponent;
    const ownScore = away ? match.away_score : match.home_score;
    const oppScore = away ? match.home_score : match.away_score;
    const signature = `${match.date || ''}|${opponent || ''}|${ownScore ?? ''}-${oppScore ?? ''}`;
    const key = gsId ? `gs:${gsId}` : `sig:${signature}`;
    if (!unique.has(key)) unique.set(key, match);
  }
  return [...unique.values()].sort((a, b) => new Date(a.date || 0) - new Date(b.date || 0));
}

async function buildVrcReport() {
  const d = _vrcData;
  const matches = scopedVrcMatches();
  const team = _vrcFilters.team || d.defaultTeamName;
  const pmsMap = Object.fromEntries(d.pmsList.map(row => [`${row.match_id}_${row.player_id}`, row]));
  const pmsByMatch = pmsRowsByMatch(pmsMap);

  const teamRowsForView = (view, gs) => {
    const box = view.mySide === 'away' ? gs.awayBox : gs.homeBox;
    if (box?.length) return box;
    return rowsForMatch(pmsByMatch, view.m, gs).filter(row => {
      const roster = d.rosters.find(item => item.player_id === row.player_id && [view.m.id, gs.gsMatchId, gs.matchId].includes(item.match_id));
      return resolvePmsTeam(view.m, row, roster, d.defaultTeamName) === team;
    });
  };

  const agg = aggregateTeamMatches(matches, team, { gsMap: d.gsByMatch, defaultTeamName: d.defaultTeamName, rosters: d.rosters, pmsMap });
  const games = agg.views.map((view, index) => ({ view, game: `G${index + 1}` }));

  const matchRows = games.map(({ view, game }) => {
    const gs = d.gsByMatch[view.m.id] || {};
    const rows = teamRowsForView(view, gs);
    const fgm = rows.reduce((sum, row) => sum + (Number(row.fgm) || Number(row.pm2) || 0) + (Number(row.pm3) || 0), 0);
    const fga = rows.reduce((sum, row) => sum + (Number(row.fga) || Number(row.pa2) || 0) + (Number(row.pa3) || 0), 0);
    const ftm = rows.reduce((sum, row) => sum + (Number(row.ftm) || 0), 0);
    const fta = rows.reduce((sum, row) => sum + (Number(row.fta) || 0), 0);
    const sum = key => rows.reduce((total, row) => total + (Number(row[key]) || 0), 0);
    const eff = rows.length ? sum('pts') + sum('orb') + sum('drb') + sum('ast') + sum('stl') + sum('blk') - Math.max(0, fga - fgm) - Math.max(0, fta - ftm) - sum('tov') : null;
    return { game, date: view.m.date?.split('T')[0] || '—', opp: view.oppLabel, pts: view.myScore ?? '—', oppPts: view.oppScore ?? '—', fgPct: fga ? (fgm / fga) * 100 : null, ftPct: fta ? (ftm / fta) * 100 : null, teamEff: eff, rows };
  });

  const enrichedPlayers = aggregatePlayerStats(matches, { gsMap: d.gsByMatch, players: d.players, rosters: d.rosters, pmsMap, teamFilter: team, defaultTeamName: d.defaultTeamName }).map(p => {
    const profile = d.players.find(player => p.id != null && String(player.id) === String(p.id))
      || d.players.find(player => p.name && player.name.trim().toLowerCase() === String(p.name).trim().toLowerCase())
      || d.players.find(player => p.number != null && String(player.number) === String(p.number))
      || {};
    const getPct = (made, att) => (att ? `${((made / att) * 100).toFixed(1)}%` : '—');
    return {
      ...p,
      name: p.name || profile.name || `Player${p.number != null ? ` #${p.number}` : ''}`,
      no: p.number || profile.number || '',
      pos: profile.position || profile.pos || '',
      min: p.minsSum || 0,
      reb: p.trb,
      fgPct: getPct(p.fgm, p.fga),
      threePct: getPct(p.pm3, p.pa3),
      ftPct: getPct(p.ftm, p.fta),
      effPerGame: p.effPg,
      ptsPerGame: p.ppg,
      rebPerGame: p.rpg,
      astPerGame: p.apg,
    };
  });

  const bestBy = key => [...enrichedPlayers].sort((a, b) => b[key] - a[key])[0];
  const performers = [
    [bestBy('effPerGame'), 'Highest EFF / G', 'effPerGame', 'EFF/G'],
    [bestBy('ptsPerGame'), 'Top Scorer (PTS / G)', 'ptsPerGame', 'PTS/G'],
    [bestBy('rebPerGame'), 'Top Rebounder (REB / G)', 'rebPerGame', 'REB/G'],
  ]
    .filter(([p]) => p)
    .map(([player, role, key, suffix]) => {
      const gp = Math.max(1, player.gp);
      let statSub = `${(player.pts / gp).toFixed(1)} PTS • ${(player.reb / gp).toFixed(1)} REB • ${(player.ast / gp).toFixed(1)} AST`;
      if (key === 'ptsPerGame') {
        statSub = `${player.fgPct} FG • ${player.threePct} 3P • ${player.ftPct} FT`;
      } else if (key === 'rebPerGame') {
        statSub = `${((player.orb || 0) / gp).toFixed(1)} ORB • ${((player.drb || 0) / gp).toFixed(1)} DRB • ${(player.blk / gp).toFixed(1)} BLK`;
      }
      return {
        role,
        player: player.name,
        pos: `#${player.no || '—'}${player.pos ? ` • ${player.pos}` : ''}`,
        statMain: `${player[key].toFixed(1)} ${suffix}`,
        statSub,
      };
    });

  const makeRow = (category, made, att, totalPts, perGame, share) => ({
    category,
    madeAtt: `${made} / ${att}`,
    pct: att ? `${((made / att) * 100).toFixed(1)}%` : '—',
    totalPts: String(totalPts),
    perGame: `${perGame} PPG`,
    share,
  });

  const totalPts = agg.ts.pts || 0;
  const gp = Math.max(1, agg.gp);
  const shooting = [
    makeRow('2-Point Field Goals', agg.ts.pm2, agg.ts.pa2, agg.ts.pm2 * 2, ((agg.ts.pm2 * 2) / gp).toFixed(1), totalPts ? `${(((agg.ts.pm2 * 2) / totalPts) * 100).toFixed(1)}%` : '0%'),
    makeRow('3-Point Field Goals', agg.ts.pm3, agg.ts.pa3, agg.ts.pm3 * 3, ((agg.ts.pm3 * 3) / gp).toFixed(1), totalPts ? `${(((agg.ts.pm3 * 3) / totalPts) * 100).toFixed(1)}%` : '0%'),
    makeRow('Free Throws', agg.ts.ftm, agg.ts.fta, agg.ts.ftm, (agg.ts.ftm / gp).toFixed(1), totalPts ? `${((agg.ts.ftm / totalPts) * 100).toFixed(1)}%` : '0%'),
  ];

  const percent = value => (Number.isFinite(Number(value)) ? `${Number(value).toFixed(1)}%` : '—');
  const clampPct = val => (Number.isFinite(Number(val)) ? Math.max(12, Math.min(96, Number(val))) : 50);
  const factors = [
    ['eFG%', agg.adv.efgPct, agg.advOpp.efgPct, clampPct(agg.adv.efgPct), 'Effective Field Goal %'],
    ['TOV%', agg.adv.tovPct, agg.advOpp.tovPct, clampPct(100 - Number(agg.adv.tovPct || 0)), 'Turnover Rate (Lower is Better)'],
    ['ORB%', agg.adv.orbPct, agg.advOpp.orbPct, clampPct(agg.adv.orbPct), 'Offensive Rebound %'],
    ['FTR', agg.adv.ftRate, agg.advOpp.ftRate, clampPct(Number(agg.adv.ftRate || 0) * 1.6), 'Free Throw Rate (FTA / FGA)'],
  ].map(([label, value, opp, progress, sub]) => ({ label, val: percent(value), opp: percent(opp), pct: progress, sub }));

  const efficiency = [
    ['Offensive Rating', agg.adv.offRtg, 'ORtg', 'Pts per 100 possessions', 'text-emerald-400', 'text-emerald-700'],
    ['Defensive Rating', agg.adv.defRtg, 'DRtg', 'Opp pts per 100 poss', 'text-blue-400', 'text-blue-700'],
    ['Effective FG%', agg.adv.efgPct, 'eFG%', '3PT-adjusted shooting %', 'text-white', 'text-slate-900'],
    ['True Shooting', agg.adv.tsPct, 'TS%', 'Overall scoring efficiency', 'text-amber-400', 'text-amber-700'],
  ].map(([label, value, unit, sub, accent, pdfAccent]) => ({
    label,
    value: Number.isFinite(Number(value)) ? Number(value).toFixed(1) : '—',
    unit,
    sub,
    accent,
    pdfAccent,
  }));

  const scoredGames = matchRows.filter(row => Number.isFinite(Number(row.pts)) && Number.isFinite(Number(row.oppPts)));
  const margins = scoredGames.map(row => Number(row.pts) - Number(row.oppPts));
  const seasonPoints = scoredGames.map(row => Number(row.pts));
  const validEff = matchRows.map(row => row.teamEff).filter(value => value != null);
  const seasonHigh = seasonPoints.length ? Math.max(...seasonPoints) : null;
  const seasonLow = seasonPoints.length ? Math.min(...seasonPoints) : null;

  const highlights = [
    {
      label: 'Avg Point Margin',
      value: margins.length ? `${margins.reduce((a, b) => a + b, 0) / margins.length > 0 ? '+' : ''}${(margins.reduce((a, b) => a + b, 0) / margins.length).toFixed(1)}` : '—',
      sub: `${agg.ppg} vs ${agg.oppPpg} PPG`,
      accent: 'text-emerald-400',
      pdfAccent: 'text-emerald-700',
    },
    {
      label: 'Season High PTS',
      value: seasonHigh ?? '—',
      sub: seasonHigh == null ? 'No score data' : `G${scoredGames.findIndex(row => Number(row.pts) === seasonHigh) + 1} vs ${scoredGames.find(row => Number(row.pts) === seasonHigh)?.opp}`,
      accent: 'text-white',
      pdfAccent: 'text-slate-900',
    },
    {
      label: 'Season Low PTS',
      value: seasonLow ?? '—',
      sub: seasonLow == null ? 'No score data' : `G${scoredGames.findIndex(row => Number(row.pts) === seasonLow) + 1} vs ${scoredGames.find(row => Number(row.pts) === seasonLow)?.opp}`,
      accent: 'text-rose-400',
      pdfAccent: 'text-rose-700',
    },
    {
      label: 'Peak Team EFF',
      value: validEff.length ? Math.max(...validEff) : '—',
      sub: validEff.length ? `${(validEff.reduce((a, b) => a + b, 0) / validEff.length).toFixed(1)} Avg Team EFF` : 'No box score data',
      accent: 'text-amber-400',
      pdfAccent: 'text-amber-700',
    },
  ];

  const wins = scoredGames.filter(row => Number(row.pts) > Number(row.oppPts)).length;
  const losses = scoredGames.filter(row => Number(row.pts) < Number(row.oppPts)).length;
  const matchTrend = scoredGames.map(row => ({
    game: row.game,
    date: row.date,
    opp: row.opp,
    shortOpp: row.opp.length > 10 ? row.opp.split(/\s+/).slice(0, 2).join(' ') : row.opp,
    pts: Number(row.pts),
    oppPts: Number(row.oppPts),
    res: Number(row.pts) > Number(row.oppPts) ? 'W' : Number(row.pts) < Number(row.oppPts) ? 'L' : 'T',
    fgPct: row.fgPct,
    ftPct: row.ftPct,
    eff: row.teamEff,
  }));

  const netRtgNum = Number(agg.adv.netRtg);
  const netRtgFormatted = Number.isFinite(netRtgNum)
    ? `${netRtgNum > 0 ? '+' : ''}${netRtgNum.toFixed(1)}`
    : (agg.adv.netRtg ?? '—');

  const kpis = [
    { label: 'Record', value: `${wins}-${losses}`, sub: `${scoredGames.length ? ((wins / scoredGames.length) * 100).toFixed(1) : '0.0'}% Win (${scoredGames.length} GP)`, accent: 'text-emerald-400', pdfAccent: 'text-emerald-700' },
    { label: 'Points Per Game', value: agg.ppg, sub: `${scoredGames.reduce((sum, row) => sum + (Number(row.pts) || 0), 0)} Total Points`, accent: 'text-white', pdfAccent: 'text-slate-900' },
    { label: 'Opponent PPG', value: agg.oppPpg, sub: `${scoredGames.reduce((sum, row) => sum + (Number(row.oppPts) || 0), 0)} Points Allowed`, accent: 'text-blue-400', pdfAccent: 'text-blue-700' },
    { label: 'Net Rating', value: netRtgFormatted, sub: `${agg.adv.offRtg ?? '—'} ORtg / ${agg.adv.defRtg ?? '—'} DRtg`, accent: 'text-amber-400', pdfAccent: 'text-amber-700' },
  ];

  const last5 = scoredGames.slice(-5).reverse().map(row => ({
    res: Number(row.pts) > Number(row.oppPts) ? 'W' : Number(row.pts) < Number(row.oppPts) ? 'L' : 'T',
    date: Number.isNaN(Date.parse(row.date)) ? '—' : new Date(row.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
    opp: row.opp,
    score: `${row.pts} - ${row.oppPts}`,
  }));

  const report = {
    team,
    competition: _vrcFilters.competition || 'All Competitions',
    level: _vrcFilters.level || 'All Levels',
    gender: _vrcFilters.gender || 'All Genders',
    year: _vrcFilters.year || new Date().getFullYear(),
    type: 'overview',
    games: matchRows,
    performers,
    kpis,
    last5,
    fourFactors: factors,
    efficiencyCards: efficiency,
    shootingBreakdown: shooting,
    netRtg: agg.adv.netRtg,
    offRtg: agg.adv.offRtg,
    defRtg: agg.adv.defRtg,
    factors,
    efficiency,
    shooting,
    highlights,
    matchTrend,
    mode: _vrcBoxMode,
    gp: agg.gp,
    rows: enrichedPlayers.map(p => ({ ...p, fg: `${p.fgm}/${p.fga}`, three: `${p.pm3}/${p.pa3}`, ft: `${p.ftm}/${p.fta}`, eff: p.eff })),
  };

  if (_vrcSection === 'Team Analytics') report.type = 'analytics';
  if (_vrcSection === 'Team Trends') report.type = 'trends';
  if (_vrcSection === 'Player Analytics') {
    const pctFmt = (m, a) => (a ? `${((m / a) * 100).toFixed(1)}%` : '—');
    const fmtMinSec = (sum, count) => {
      if (!count || sum <= 0) return '—';
      const totalSec = Math.round((sum / count) * 60);
      return `${String(Math.floor(totalSec / 60)).padStart(2, '0')}:${String(totalSec % 60).padStart(2, '0')}`;
    };
    const activePlayers = enrichedPlayers.filter(p => (p.gp || 0) > 0);
    const topPts = [...activePlayers].sort((a, b) => (b.pts / b.gp) - (a.pts / a.gp))[0];
    const topEff = [...activePlayers].sort((a, b) => (b.eff / b.gp) - (a.eff / a.gp))[0];
    const qualShooters = activePlayers.filter(p => p.fga >= 3 && p.tsPctVal != null);
    const topTs = [...(qualShooters.length ? qualShooters : activePlayers.filter(p => p.tsPctVal != null))]
      .sort((a, b) => (b.tsPctVal ?? -1) - (a.tsPctVal ?? -1))[0];
    const topReb = [...activePlayers].sort((a, b) => (b.trb / b.gp) - (a.trb / a.gp))[0];

    report.type = 'playeranalytics';
    report.paLeaders = activePlayers.length ? [
      { label: 'Scoring Leader', value: topPts ? `${(topPts.pts / topPts.gp).toFixed(1)} PPG` : '—', sub: topPts ? `${topPts.name} · ${topPts.pts} PTS` : '—', accent: 'text-blue-400', pdfAccent: 'text-blue-700' },
      { label: 'Efficiency Leader', value: topEff ? `${(topEff.eff / topEff.gp).toFixed(1)} EFF` : '—', sub: topEff ? `${topEff.name} · ${topEff.gp} GP` : '—', accent: 'text-emerald-400', pdfAccent: 'text-emerald-700' },
      { label: 'True Shooting Leader', value: topTs?.tsPctVal != null ? `${topTs.tsPctVal.toFixed(1)}% TS` : '—', sub: topTs ? `${topTs.name}${topTs.efgPctVal != null ? ` · eFG ${topTs.efgPctVal.toFixed(1)}%` : ''}` : '—', accent: 'text-blue-300', pdfAccent: 'text-blue-700' },
      { label: 'Rebound Leader', value: topReb ? `${(topReb.trb / topReb.gp).toFixed(1)} RPG` : '—', sub: topReb ? `${topReb.name} · ${topReb.trb} REB` : '—', accent: 'text-amber-400', pdfAccent: 'text-amber-700' },
    ] : [];

    report.paRows = enrichedPlayers.map(p => {
      const pGp = Math.max(1, p.gp || 1);
      return {
        no: p.no || '—',
        name: p.name,
        gp: p.gp || 0,
        minAvg: fmtMinSec(p.minsSum || 0, p.minsGp || 0),
        ppg: ((p.pts || 0) / pGp).toFixed(1),
        fgPct: pctFmt(p.fgm, p.fga),
        p2Pct: pctFmt(p.pm2, p.pa2),
        p3Pct: pctFmt(p.pm3, p.pa3),
        ftPct: pctFmt(p.ftm, p.fta),
        rpg: ((p.trb || 0) / pGp).toFixed(1),
        apg: ((p.ast || 0) / pGp).toFixed(1),
        spg: ((p.stl || 0) / pGp).toFixed(1),
        bpg: ((p.blk || 0) / pGp).toFixed(1),
        astTov: p.tov > 0 ? (p.ast / p.tov).toFixed(2) : '—',
        efgPct: p.efgPctVal != null ? `${p.efgPctVal.toFixed(1)}%` : '—',
        tsPct: p.tsPctVal != null ? `${p.tsPctVal.toFixed(1)}%` : '—',
        ppp: p.pppVal != null ? p.pppVal.toFixed(2) : '—',
        effPg: ((p.eff || 0) / pGp).toFixed(1),
      };
    });

    const totMinSum = enrichedPlayers.reduce((s, p) => s + (Number(p.minsSum) || 0), 0);
    const totMinGp = enrichedPlayers.some(p => (p.minsGp || 0) > 0) ? gp : 0;
    const totEff = enrichedPlayers.reduce((s, p) => s + (p.eff || 0), 0);
    const totEfg = agg.ts.fga > 0 ? `${(((agg.ts.fgm + 0.5 * agg.ts.pm3) / agg.ts.fga) * 100).toFixed(1)}%` : '—';
    const tsDenom = 2 * (agg.ts.fga + 0.44 * agg.ts.fta);
    const totTs = tsDenom > 0 ? `${((agg.ts.pts / tsDenom) * 100).toFixed(1)}%` : '—';
    const totPoss = agg.ts.fga + 0.44 * agg.ts.fta + agg.ts.tov;
    report.paTotal = {
      gp: agg.gp,
      minAvg: fmtMinSec(totMinSum, totMinGp),
      ppg: (agg.ts.pts / gp).toFixed(1),
      fgPct: pctFmt(agg.ts.fgm, agg.ts.fga),
      p2Pct: pctFmt(agg.ts.pm2, agg.ts.pa2),
      p3Pct: pctFmt(agg.ts.pm3, agg.ts.pa3),
      ftPct: pctFmt(agg.ts.ftm, agg.ts.fta),
      rpg: (agg.ts.trb / gp).toFixed(1),
      apg: (agg.ts.ast / gp).toFixed(1),
      spg: (agg.ts.stl / gp).toFixed(1),
      bpg: (agg.ts.blk / gp).toFixed(1),
      astTov: agg.ts.tov > 0 ? (agg.ts.ast / agg.ts.tov).toFixed(2) : '—',
      efgPct: totEfg,
      tsPct: totTs,
      ppp: totPoss > 0 ? (agg.ts.pts / totPoss).toFixed(2) : '—',
      effPg: (totEff / gp).toFixed(1),
    };
  }
  if (_vrcSection === 'Box Score') {
    const pctFmt = (m, a) => (a ? `${((m / a) * 100).toFixed(1)}%` : '0.0%');
    const fmtMinSec = mins => {
      const totalSec = Math.round((Number(mins) || 0) * 60);
      const m = Math.floor(totalSec / 60);
      const s = totalSec % 60;
      return `${m}:${String(s).padStart(2, '0')}`;
    };
    const totMin = enrichedPlayers.reduce((s, p) => s + (Number(p.min) || 0), 0);
    const totOrb = agg.ts.orb ?? enrichedPlayers.reduce((s, p) => s + (p.orb || 0), 0);
    const totDrb = agg.ts.drb ?? enrichedPlayers.reduce((s, p) => s + (p.drb || 0), 0);
    const totEff = enrichedPlayers.reduce((s, p) => s + (p.eff || 0), 0) || (agg.ts.pts + agg.ts.trb + agg.ts.ast + agg.ts.stl + agg.ts.blk - agg.ts.tov);
    report.type = 'boxscore';
    report.boxScorePlayers = enrichedPlayers.map(p => ({
      no: p.no,
      name: p.name,
      gp: p.gp,
      min: p.min,
      pts: p.pts,
      fgm: p.fgm,
      fga: p.fga,
      fgPct: p.fga ? (p.fgm / p.fga) * 100 : 0,
      tpm: p.pm3,
      tpa: p.pa3,
      threePct: p.pa3 ? (p.pm3 / p.pa3) * 100 : 0,
      ftm: p.ftm,
      fta: p.fta,
      ftPct: p.fta ? (p.ftm / p.fta) * 100 : 0,
      orb: p.orb || 0,
      drb: p.drb || 0,
      ast: p.ast,
      stl: p.stl,
      blk: p.blk,
      tov: p.tov,
      eff: p.eff,
    }));
    report.total = {
      min: fmtMinSec(totMin),
      pts: agg.ts.pts,
      fg: `${agg.ts.fgm}/${agg.ts.fga}`,
      fgPct: pctFmt(agg.ts.fgm, agg.ts.fga),
      three: `${agg.ts.pm3}/${agg.ts.pa3}`,
      threePct: pctFmt(agg.ts.pm3, agg.ts.pa3),
      ft: `${agg.ts.ftm}/${agg.ts.fta}`,
      ftPct: pctFmt(agg.ts.ftm, agg.ts.fta),
      orb: totOrb,
      drb: totDrb,
      reb: agg.ts.trb,
      ast: agg.ts.ast,
      stl: agg.ts.stl,
      blk: agg.ts.blk,
      tov: agg.ts.tov,
      eff: totEff,
    };
    report.average = {
      min: fmtMinSec(totMin / gp),
      pts: (agg.ts.pts / gp).toFixed(1),
      fg: `${(agg.ts.fgm / gp).toFixed(1)}/${(agg.ts.fga / gp).toFixed(1)}`,
      fgPct: pctFmt(agg.ts.fgm, agg.ts.fga),
      three: `${(agg.ts.pm3 / gp).toFixed(1)}/${(agg.ts.pa3 / gp).toFixed(1)}`,
      threePct: pctFmt(agg.ts.pm3, agg.ts.pa3),
      ft: `${(agg.ts.ftm / gp).toFixed(1)}/${(agg.ts.fta / gp).toFixed(1)}`,
      ftPct: pctFmt(agg.ts.ftm, agg.ts.fta),
      orb: (totOrb / gp).toFixed(1),
      drb: (totDrb / gp).toFixed(1),
      reb: (agg.ts.trb / gp).toFixed(1),
      ast: (agg.ts.ast / gp).toFixed(1),
      stl: (agg.ts.stl / gp).toFixed(1),
      blk: (agg.ts.blk / gp).toFixed(1),
      tov: (agg.ts.tov / gp).toFixed(1),
      eff: (totEff / gp).toFixed(1),
    };
  }
  if (_vrcSection === 'Shooting Chart') Object.assign(report, await buildVrcShotChart(games, team));
  return report;
}

async function buildVrcShotChart(games, team) {
  const cached = await Promise.all(games.map(({ view }) => {
    const gs = _vrcData.gsByMatch[view.m.id] || {};
    const id = extractGsMatchId(view.m, gs);
    return id ? txGetAll('match_shots', 'gs_match_id', String(id)) : [];
  }));
  const normTeam = String(team || '').trim().toLowerCase();
  const shots = cached.flat().filter(shot => {
    const shotTeam = String(shot.team_name || '').trim().toLowerCase();
    if (!shotTeam || !normTeam) return true;
    return shotTeam === normTeam || shotTeam.includes(normTeam) || normTeam.includes(shotTeam);
  });
  const group = list => {
    const made = list.filter(s => s.made).length;
    return { label: '', value: list.length ? `${((made / list.length) * 100).toFixed(1)}%` : 'N/A', sub: `${made} / ${list.length} FGM-FGA` };
  };
  const threes = shots.filter(s => /3/i.test(s.shot_type || ''));
  const twos = shots.filter(s => !(/3/i.test(s.shot_type || '')));
  const paint = twos.filter(s => {
    const { x, y } = toFullCourtCoords(s, false);
    const inLeftPaint = x <= 580 && y >= 505 && y <= 995;
    const inRightPaint = x >= 2220 && y >= 505 && y <= 995;
    return inLeftPaint || inRightPaint;
  });
  const accents = [
    ['text-white', 'text-slate-900'],
    ['text-emerald-400', 'text-emerald-700'],
    ['text-blue-400', 'text-blue-700'],
    ['text-amber-400', 'text-amber-700'],
  ];
  const summary = [['Overall FG%', shots], ['2PT FG%', twos], ['3PT FG%', threes], ['Paint FG%', paint]].map(([label, list], i) => ({
    ...group(list),
    label,
    accent: accents[i][0],
    pdfAccent: accents[i][1],
  }));
  const svg = _vrcCourtMode === 'dots' ? fullCourtSvg(shots) : heatCourtSvg(shots);
  return { type: 'shotchart', summary, shotSummary: summary, court: svg, courtMode: _vrcCourtMode };
}

function fullCourtSvg(shots) {
  // Draw missed shots first and made shots on top so made markers remain clearly visible
  const orderedShots = [...shots].sort((a, b) => Number(Boolean(a.made)) - Number(Boolean(b.made)));
  const dots = orderedShots.map(s => {
    const { x: cx, y: cy } = toFullCourtCoords(s, true);
    return s.made
      ? `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="14" fill="#10b981" fill-opacity=".92" stroke="#064e3b" stroke-width="3"/>`
      : `<g stroke="#f43f5e" stroke-width="4.5" stroke-linecap="round"><path d="M${(cx - 11).toFixed(1)} ${(cy - 11).toFixed(1)}l22 22m0-22-22 22"/></g>`;
  }).join('');

  return `
    <div class="court-frame">
      <svg viewBox="0 0 2800 1500" style="width:100%;height:auto;display:block" xmlns="http://www.w3.org/2000/svg">
        <rect width="2800" height="1500" fill="#0c1426"/>
        <rect x="6" y="6" width="2788" height="1488" rx="12" fill="none" stroke="#33507d" stroke-width="6"/>
        <line x1="1400" y1="6" x2="1400" y2="1494" stroke="#33507d" stroke-width="5"/>
        <circle cx="1400" cy="750" r="180" fill="none" stroke="#33507d" stroke-width="5"/>
        <circle cx="1400" cy="750" r="14" fill="#33507d"/>
        <rect x="6" y="505" width="580" height="490" fill="#111d36" fill-opacity=".65" stroke="#33507d" stroke-width="5"/>
        <path d="M586 570A180 180 0 0 1 586 930" fill="none" stroke="#33507d" stroke-width="5"/>
        <path d="M586 570A180 180 0 0 0 586 930" fill="none" stroke="#33507d" stroke-width="4" stroke-dasharray="18 14"/>
        <path d="M157.5 625A125 125 0 0 1 157.5 875" fill="none" stroke="#33507d" stroke-width="5"/>
        <rect x="2214" y="505" width="580" height="490" fill="#111d36" fill-opacity=".65" stroke="#33507d" stroke-width="5"/>
        <path d="M2214 570A180 180 0 0 0 2214 930" fill="none" stroke="#33507d" stroke-width="5"/>
        <path d="M2214 570A180 180 0 0 1 2214 930" fill="none" stroke="#33507d" stroke-width="4" stroke-dasharray="18 14"/>
        <path d="M2642.5 625A125 125 0 0 0 2642.5 875" fill="none" stroke="#33507d" stroke-width="5"/>
        <path d="M6 90L299 90A675 675 0 0 1 299 1410L6 1410M2794 90L2501 90A675 675 0 0 0 2501 1410L2794 1410" fill="none" stroke="#33507d" stroke-width="6"/>
        <line x1="120" y1="660" x2="120" y2="840" stroke="#f59e0b" stroke-width="11" stroke-linecap="round"/>
        <circle cx="157.5" cy="750" r="22.5" fill="none" stroke="#f59e0b" stroke-width="7"/>
        <line x1="2680" y1="660" x2="2680" y2="840" stroke="#f59e0b" stroke-width="11" stroke-linecap="round"/>
        <circle cx="2642.5" cy="750" r="22.5" fill="none" stroke="#f59e0b" stroke-width="7"/>
        ${dots}
      </svg>
    </div>
  `;
}

/**
 * Official 12-Zone FIBA Thermal Half-Court Heatmap matching preview_layout_export_png_pdf_your_stats.html.
 */
function heatCourtSvg(shots) {
  const zoneStats = Array.from({ length: 12 }, () => ({ made: 0, att: 0 }));

  for (const s of shots) {
    const { x: fx, y: fy } = toFullCourtCoords(s, false);

    // Fold both full-court halves onto the top-basket half-court (1500 x 1200, basket at 750, 157.5)
    let hx;
    let hy;
    if (fx <= 1400) {
      hx = fy;
      hy = fx;
    } else {
      hx = 1500 - fy;
      hy = 2800 - fx;
    }

    const dist = Math.hypot(hx - 750, hy - 157.5);
    const is3 = /3/i.test(s.shot_type || '') || (hy <= 299 ? (hx <= 90 || hx >= 1410) : dist >= 675);

    let zoneIdx = 0;
    if (!is3) {
      if (dist <= 125) zoneIdx = 0; // 1. Restricted Area
      else if (hx >= 505 && hx <= 995 && hy <= 580) zoneIdx = 1; // 2. Paint Non-RA
      else if (hx < 505 && hy <= 299) zoneIdx = 2; // 3. Left Baseline Mid-Range
      else if (hx < 560 && hy > 299) zoneIdx = 3; // 4. Left Elbow Mid-Range
      else if (hx >= 505 && hx <= 995 && hy > 580) zoneIdx = 4; // 5. High Post / FT Mid-Range
      else if (hx > 940 && hy > 299) zoneIdx = 5; // 6. Right Elbow Mid-Range
      else zoneIdx = 6; // 7. Right Baseline Mid-Range
    } else if (hy <= 299 && hx <= 90) {
      zoneIdx = 7; // 8. Left Corner 3
    } else if (hy <= 299 && hx >= 1410) {
      zoneIdx = 11; // 12. Right Corner 3
    } else if (hx < 520) {
      zoneIdx = 8; // 9. Left Wing 3
    } else if (hx <= 980) {
      zoneIdx = 9; // 10. Top of the Key 3
    } else {
      zoneIdx = 10; // 11. Right Wing 3
    }

    zoneStats[zoneIdx].att += 1;
    if (s.made) zoneStats[zoneIdx].made += 1;
  }

  const thermalColor = (made, att) => {
    if (!att) return '#1e293b';
    const rate = (made / att) * 100;
    if (rate >= 55) return '#ef4444';
    if (rate >= 46) return '#f97316';
    if (rate >= 40) return '#f59e0b';
    if (rate >= 35) return '#eab308';
    if (rate >= 30) return '#0891b2';
    if (rate >= 24) return '#0284c7';
    return '#2563eb';
  };

  const zoneColors = zoneStats.map(z => thermalColor(z.made, z.att));
  const badgeCoords = [
    { x: 750, y: 215 },
    { x: 750, y: 445 },
    { x: 295, y: 150 },
    { x: 355, y: 470 },
    { x: 750, y: 700 },
    { x: 1145, y: 470 },
    { x: 1205, y: 150 },
    { x: 48, y: 150, sm: true },
    { x: 215, y: 745 },
    { x: 750, y: 1005 },
    { x: 1285, y: 745 },
    { x: 1452, y: 150, sm: true },
  ];

  const badgesHtml = badgeCoords.map((b, i) => {
    const z = zoneStats[i];
    const pctText = z.att ? `${((z.made / z.att) * 100).toFixed(1)}%` : '—';
    const fgText = `${z.made}/${z.att}`;
    const border = zoneColors[i];
    const w = b.sm ? 86 : 114;
    const h = b.sm ? 54 : 62;
    const f1 = b.sm ? 17 : 22;
    const f2 = b.sm ? 13 : 16;
    return `
      <g>
        <rect x="${b.x - w / 2}" y="${b.y - h / 2}" width="${w}" height="${h}" rx="12" fill="#09101f" fill-opacity="0.90" stroke="${border}" stroke-width="3"/>
        <text x="${b.x}" y="${b.y - 3}" text-anchor="middle" fill="#ffffff" font-family="JetBrains Mono, monospace" font-size="${f1}" font-weight="800">${pctText}</text>
        <text x="${b.x}" y="${b.y + (b.sm ? 17 : 20)}" text-anchor="middle" fill="#94a3b8" font-family="JetBrains Mono, monospace" font-size="${f2}" font-weight="600">${fgText}</text>
      </g>
    `;
  }).join('');

  return `
    <div class="court-frame-half">
      <svg viewBox="0 0 1500 1200" style="width:100%;height:auto;display:block" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <clipPath id="ysClipOutside3PT">
            <path fill-rule="evenodd" d="M 0 0 H 1500 V 1200 H 0 Z M 90 0 L 90 299 A 675 675 0 0 0 1410 299 L 1410 0 Z"/>
          </clipPath>
          <clipPath id="ysClipMidRangeRing">
            <path fill-rule="evenodd" d="M 90 0 L 90 299 A 675 675 0 0 0 1410 299 L 1410 0 Z M 505 0 H 995 V 580 H 505 Z"/>
          </clipPath>
        </defs>

        <rect x="0" y="0" width="1500" height="1200" fill="#0c1426"/>

        <g clip-path="url(#ysClipOutside3PT)" fill-opacity="0.46">
          <rect x="0" y="0" width="90" height="299" fill="${zoneColors[7]}"/>
          <rect x="1410" y="0" width="90" height="299" fill="${zoneColors[11]}"/>
          <polygon points="0,299 520,299 520,1200 0,1200" fill="${zoneColors[8]}"/>
          <polygon points="520,299 980,299 980,1200 520,1200" fill="${zoneColors[9]}"/>
          <polygon points="980,299 1500,299 1500,1200 980,1200" fill="${zoneColors[10]}"/>
        </g>

        <g clip-path="url(#ysClipMidRangeRing)" fill-opacity="0.46">
          <rect x="90" y="0" width="415" height="299" fill="${zoneColors[2]}"/>
          <rect x="995" y="0" width="415" height="299" fill="${zoneColors[6]}"/>
          <polygon points="90,299 505,299 505,580 560,860 90,860" fill="${zoneColors[3]}"/>
          <polygon points="995,299 1410,299 1410,860 940,860 995,580" fill="${zoneColors[5]}"/>
          <polygon points="505,580 995,580 940,860 560,860" fill="${zoneColors[4]}"/>
        </g>

        <rect x="505" y="0" width="490" height="580" fill="${zoneColors[1]}" fill-opacity="0.46"/>
        <path d="M 625 0 L 625 157.5 A 125 125 0 0 0 875 157.5 L 875 0 Z" fill="${zoneColors[0]}" fill-opacity="0.54"/>

        <rect x="4" y="4" width="1492" height="1192" rx="10" fill="none" stroke="#33507d" stroke-width="6"/>
        <rect x="505" y="4" width="490" height="576" fill="none" stroke="#33507d" stroke-width="5"/>
        <path d="M 570 580 A 180 180 0 0 0 930 580" fill="none" stroke="#33507d" stroke-width="5"/>
        <path d="M 570 580 A 180 180 0 0 1 930 580" fill="none" stroke="#33507d" stroke-width="4" stroke-dasharray="18 14"/>
        <path d="M 625 157.5 A 125 125 0 0 0 875 157.5" fill="none" stroke="#33507d" stroke-width="5"/>
        <path d="M 90 4 L 90 299 A 675 675 0 0 0 1410 299 L 1410 4" fill="none" stroke="#33507d" stroke-width="6"/>
        <line x1="90" y1="299" x2="505" y2="299" stroke="#33507d" stroke-width="3" stroke-opacity="0.7"/>
        <line x1="995" y1="299" x2="1410" y2="299" stroke="#33507d" stroke-width="3" stroke-opacity="0.7"/>
        <line x1="505" y1="580" x2="560" y2="808" stroke="#33507d" stroke-width="3" stroke-opacity="0.7"/>
        <line x1="995" y1="580" x2="940" y2="808" stroke="#33507d" stroke-width="3" stroke-opacity="0.7"/>
        <line x1="520" y1="794" x2="520" y2="1196" stroke="#33507d" stroke-width="3" stroke-opacity="0.7"/>
        <line x1="980" y1="794" x2="980" y2="1196" stroke="#33507d" stroke-width="3" stroke-opacity="0.7"/>
        <line x1="660" y1="120" x2="840" y2="120" stroke="#f59e0b" stroke-width="11" stroke-linecap="round"/>
        <circle cx="750" cy="157.5" r="22.5" fill="none" stroke="#f59e0b" stroke-width="7"/>

        ${badgesHtml}
      </svg>
    </div>
  `;
}

// ============================================================
// REPORTS & EXPORT
// ============================================================
async function renderReports() {
  ensureReportStyles();
  const content = document.getElementById('content');
  if (!_vrcData) await loadVisualReportData();
  try {
    const prefillRaw = sessionStorage.getItem('ys_vrc_prefill_v1');
    if (prefillRaw) {
      sessionStorage.removeItem('ys_vrc_prefill_v1');
      const prefill = JSON.parse(prefillRaw);
      if (prefill && typeof prefill === 'object') {
        _vrcFilters = {
          year: prefill.year || '',
          competition: prefill.competition || '',
          level: prefill.level || '',
          ageGroup: prefill.ageGroup || '',
          gender: prefill.gender || '',
          team: prefill.team || '',
        };
        if (prefill.section && vrcSections.includes(prefill.section)) {
          _vrcSection = prefill.section;
        }
        _reportsSubtab = 'visual';
      }
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
  _vrcFilters.team = syncActiveTeam('');
  const [seasons] = await Promise.all([txGetAll('seasons')]);
  const data = _vrcData;
  const backup = `<div class="grid-2"><div class="card"><div class="card-header"><span class="card-title">Backup &amp; Data Export</span></div><div style="display:flex;flex-direction:column;gap:8px"><button class="btn btn-secondary" onclick="exportAllJSON()">📦 Full Database Export (JSON)<span style="font-size:11px;color:var(--text-muted);margin-left:4px">0 events, ${data.allMatches.length} matches</span></button><button class="btn btn-secondary" onclick="exportPlayersCSV()">📊 Players CSV</button><button class="btn btn-secondary" onclick="exportMatchesCSV()">📊 Matches CSV</button><button class="btn btn-secondary" onclick="exportEventsCSV()">📊 Events CSV</button><button class="btn btn-secondary" onclick="exportSeasonStatsCSV()">📊 Season Player Stats CSV</button></div></div><div class="card"><div class="card-header"><span class="card-title">Database Summary</span></div><div style="display:flex;flex-direction:column;gap:8px;font-size:13px"><div>Matches <b>${data.allMatches.length}</b></div><div>Players <b>${data.players.length}</b></div><div>Game Events <b>0</b></div><div>Seasons <b>${seasons.length}</b></div></div></div></div>`;
  content.innerHTML = `<div class="ys-vrc-subtabs"><button type="button" class="btn ${_reportsSubtab === 'visual' ? 'btn-primary' : 'btn-secondary'}" data-report-tab="visual">Visual Report Cards</button><button type="button" class="btn ${_reportsSubtab === 'backup' ? 'btn-primary' : 'btn-secondary'}" data-report-tab="backup">Backup &amp; Data Export</button></div>${_reportsSubtab === 'visual' ? renderVisualReportView() : backup}`;
  content.onchange = handleVrcChange;
  content.onclick = handleVrcClick;
  if (_reportsSubtab === 'visual') {
    await updateVrcStage(content);
  }
}

async function updateVrcStage(content) {
  const stage = content.querySelector('#ysVrcStage');
  if (!stage) return;
  if (!_vrcFilters.team) {
    stage.innerHTML = '<div class="card ys-vrc-empty">Choose a team to preview its report cards.</div>';
    return;
  }
  const data = await buildVrcReport();
  renderReportStage(stage, _vrcSection, data, _vrcFormat);
}

function handleVrcChange(event) {
  const field = event.target.dataset.vrcFilter;
  if (!field) return;
  const order = ['year', 'competition', 'level', 'gender', 'team'];
  const index = order.indexOf(field);
  if (field === 'team') {
    const team = setActiveTeam(event.target.value);
    _vrcFilters = { year: '', competition: '', level: '', ageGroup: '', gender: '', team };
  } else {
    _vrcFilters[field] = event.target.value;
  }
  for (const next of order.slice(index + 1)) _vrcFilters[next] = '';
  renderReports();
}

function handleVrcClick(event) {
  const target = event.target.closest('[data-report-tab],[data-vrc-section],[data-vrc-format],[data-vrc-download],[data-vrc-box],[data-vrc-court]');
  if (!target) return;
  if (target.dataset.reportTab) { _reportsSubtab = target.dataset.reportTab; renderReports(); return; }
  if (target.dataset.vrcSection) { _vrcSection = target.dataset.vrcSection; renderReports(); return; }
  if (target.dataset.vrcFormat) { _vrcFormat = target.dataset.vrcFormat; renderReports(); return; }
  if (target.dataset.vrcBox) { _vrcBoxMode = target.dataset.vrcBox; renderReports(); return; }
  if (target.dataset.vrcCourt) { _vrcCourtMode = target.dataset.vrcCourt; renderReports(); return; }
  const stage = document.getElementById('ysVrcStage');
  exportReportStage(stage, _vrcFormat);
}

async function exportAllJSON() {
  const data = {};
  for (const store of Object.keys(STORES)) {
    data[store] = await txGetAll(store);
  }
  const manifest = {
    export_version: '1.0',
    app_version: '1.0.0',
    schema_version: SCHEMA_VERSION,
    exported_at: now(),
    match_count: data.matches?.length || 0,
    player_count: data.players?.length || 0,
    event_count: 0,
  };
  const json = JSON.stringify({ manifest, data }, null, 2);
  downloadFile(`bsm_full_export_${new Date().toISOString().split('T')[0]}.json`, json, 'application/json');
  toast('Full export downloaded', 'success');
}

async function exportPlayersCSV() {
  const players = await txGetAll('players');
  const rows = [['ID', 'Name', 'Number', 'Position', 'Height', 'DOB', 'Hand', 'Status', 'Notes']];
  for (const p of players) rows.push([p.id, p.name, p.number ?? '', p.position || '', p.height || '', p.dob || '', p.dominant_hand || '', p.status, p.notes || '']);
  downloadFile('players.csv', rows.map(r => r.join(',')).join('\n'), 'text/csv');
  toast('Players CSV exported', 'success');
}

async function exportMatchesCSV() {
  const matches = await txGetAll('matches');
  const rows = [['ID', 'Date', 'Opponent', 'Competition', 'Season', 'Venue', 'Category', 'Status', 'Home Score', 'Away Score']];
  for (const m of matches) rows.push([m.id, m.date || '', m.opponent || '', m.competition || '', m.season_id || '', m.venue || '', m.category || '', m.status, m.home_score ?? '', m.away_score ?? '']);
  downloadFile('matches.csv', rows.map(r => r.join(',')).join('\n'), 'text/csv');
  toast('Matches CSV exported', 'success');
}

async function exportEventsCSV() {
  downloadFile('events.csv', '', 'text/csv');
  toast('Events CSV not available - game_events feature removed', 'info');
}

async function exportSeasonStatsCSV() {
  const [matches, players, rosters, pmsList] = await Promise.all([
    txGetAll('matches'),
    txGetAll('players'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
  ]);
  const completed = matches.filter(m => m.status === 'completed' || m.status === 'archived');
  const { gsMap } = await loadMatchMetaMap(completed, getSetting);
  const pmsMap = Object.fromEntries(pmsList.map(s => [`${s.match_id}_${s.player_id}`, s]));
  const agg = aggregatePlayerStats(completed, { gsMap, players, rosters, pmsMap });
  const byName = new Map(agg.map(a => [String(a.name || '').trim().toLowerCase(), a]));
  const rows = [['ID', 'Name', 'Number', 'Position', 'GP', 'PTS', 'FGM', 'FGA', 'FG%', '2PM', '2PA', '3PM', '3PA', '3P%', 'FTM', 'FTA', 'FT%', 'ORB', 'DRB', 'REB', 'AST', 'STL', 'BLK', 'TOV', 'PF']];
  for (const p of players) {
    const s = byName.get(String(p.name || '').trim().toLowerCase()) || {};
    const gp = s.gp || 0;
    rows.push([
      p.id, p.name, p.number ?? '', p.position || '', gp,
      s.pts || 0, s.fgm || 0, s.fga || 0, s.fgPctVal != null ? s.fgPctVal.toFixed(1) : '',
      s.pm2 || 0, s.pa2 || 0, s.pm3 || 0, s.pa3 || 0, s.p3PctVal != null ? s.p3PctVal.toFixed(1) : '',
      s.ftm || 0, s.fta || 0, s.ftPctVal != null ? s.ftPctVal.toFixed(1) : '',
      s.orb || 0, s.drb || 0, s.trb || 0,
      s.ast || 0, s.stl || 0, s.blk || 0, s.tov || 0, s.pf || 0,
    ]);
  }
  downloadFile('season_stats.csv', rows.map(r => r.join(',')).join('\n'), 'text/csv');
  toast('Season stats CSV exported', 'success');
}

function downloadFile(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

Object.assign(window, {
  renderReports,
  exportAllJSON,
  exportPlayersCSV,
  exportMatchesCSV,
  exportEventsCSV,
  exportSeasonStatsCSV,
  downloadFile,
});
export { renderReports };