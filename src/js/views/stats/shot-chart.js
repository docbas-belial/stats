import { buildHexHeatmapMarkup, buildZoneBreakdownHtml } from '../../services/shot-heatmap.js';
import { loadMatchMetaMap, extractMatchYear, normalizeGender } from '../../core/match-utils.js';
import { getFacetedFilterOptions } from '../../core/filter-options.js';
import { setActiveTeam, syncActiveTeam } from '../../core/active-team.js';
import { iconReset, iconTarget } from '../../core/icons.js';
import { UI_FIELD_CLS, uiBadge, uiButton } from '../../core/ui.js';

// ============================================================
// SHOOTING CHART (Multi-Match / Competition / Team / Player)
// ============================================================
let _shotChartViewMode = 'dots'; // 'dots' | 'heatmap'
let _shotChartShowZonePct = true;
const MAX_SCATTER_DOTS = 500;

function _cleanPlayerLabel(str) {
  return String(str || '').trim().replace(/^[.\u2022]+\s*/, '').replace(/\s+/g, ' ');
}

function _normTokenStr(str) {
  return _cleanPlayerLabel(str).toLowerCase();
}

function _isSameTeamName(a, b) {
  const na = _normTokenStr(a);
  const nb = _normTokenStr(b);
  if (!na || !nb) return false;
  return na === nb || na.includes(nb) || nb.includes(na);
}

function _arePlayerNamesCompatible(rawA, rawB, sameJersey = false) {
  const a = _normTokenStr(rawA);
  const b = _normTokenStr(rawB);
  if (!a || !b) return false;
  if (a === b) return true;

  const tokA = a.split(' ');
  const tokB = b.split(' ');
  if (tokA.length === 1 || tokB.length === 1) {
    const short = tokA.length === 1 ? tokA : tokB;
    const long = tokA.length === 1 ? tokB : tokA;
    return short.every(token => long.includes(token));
  }
  if (tokA.length < 2 || tokB.length < 2) return false;

  if (tokA[0] !== tokB[0] || tokA[tokA.length - 1] !== tokB[tokB.length - 1]) {
    return false;
  }

  if (sameJersey) return true;

  const midA = tokA.slice(1, -1);
  const midB = tokB.slice(1, -1);
  if (!midA.length || !midB.length) return true;

  const shortMid = midA.length <= midB.length ? midA : midB;
  const longMid = midA.length <= midB.length ? midB : midA;
  return shortMid.every((t, idx) => {
    const target = longMid[idx] || longMid[longMid.length - 1];
    return target === t
      || (t.length === 1 && target.startsWith(t))
      || (target.length === 1 && t.startsWith(target));
  });
}

function _dedupeShotPlayerNames(shots) {
  const byTeam = new Map();
  for (const s of shots) {
    const tKey = _normTokenStr(s.teamName || '__default__');
    if (!byTeam.has(tKey)) byTeam.set(tKey, []);
    byTeam.get(tKey).push(s);
  }

  for (const teamShots of byTeam.values()) {
    const variantsMap = new Map();
    for (const s of teamShots) {
      const clean = _cleanPlayerLabel(s.playerName);
      if (!clean) continue;
      const no = s.playerNo != null ? String(s.playerNo).trim() : '';
      const key = `${no}\u0000${clean}`;
      const cur = variantsMap.get(key);
      if (cur) cur.count++;
      else variantsMap.set(key, { name: clean, no, count: 1 });
    }

    const variants = [...variantsMap.values()].sort(
      (a, b) => b.name.length - a.name.length || b.count - a.count,
    );

    const canonicalGroups = [];
    for (const v of variants) {
      const matchGroup = canonicalGroups.find(g => {
        const sameNo = Boolean(v.no && g.no && v.no === g.no);
        return _arePlayerNamesCompatible(v.name, g.canonicalName, sameNo);
      });
      if (matchGroup) {
        matchGroup.aliases.add(v.name);
        if (!matchGroup.no && v.no) matchGroup.no = v.no;
      } else {
        canonicalGroups.push({
          canonicalName: v.name,
          no: v.no,
          aliases: new Set([v.name]),
        });
      }
    }

    const groupByAliasNo = new Map();
    const groupByAlias = new Map();
    for (const g of canonicalGroups) {
      for (const alias of g.aliases) {
        if (!groupByAlias.has(alias)) groupByAlias.set(alias, g.canonicalName);
        if (g.no) groupByAliasNo.set(`${g.no}\u0000${alias}`, g.canonicalName);
      }
    }

    for (const s of teamShots) {
      const clean = _cleanPlayerLabel(s.playerName);
      if (!clean) continue;
      const no = s.playerNo != null ? String(s.playerNo).trim() : '';
      s.playerName = (no && groupByAliasNo.get(`${no}\u0000${clean}`))
        || groupByAlias.get(clean)
        || clean;
    }
  }
}

function _extractGsMatchIdFromRecord(m, gs) {
  const candidates = [
    m?.gs_match_id,
    m?.external_id,
    gs?.gsMatchId,
    gs?.matchId,
  ];
  for (const c of candidates) {
    if (c != null && String(c).trim() !== '') return String(c).trim();
  }
  const idStr = String(m?.id || '');
  const mPrefix = idStr.match(/^(?:gs[_-])?(\d+)$/i);
  if (mPrefix) return mPrefix[1];
  const mTail = idStr.match(/[_-](\d{5,})$/);
  if (mTail) return mTail[1];
  return '';
}

function _bindShotChartInteractions() {
  const dotsLayer = document.getElementById('gsc-dots-layer');
  const hoverInfo = document.getElementById('gsc-hover-info');
  if (dotsLayer && !dotsLayer._boundTip) {
    dotsLayer._boundTip = true;
    const handleDot = e => {
      const dot = e.target?.closest?.('.sc-dot');
      if (dot && hoverInfo) hoverInfo.textContent = dot.getAttribute('data-tip') || '';
    };
    dotsLayer.addEventListener('click', handleDot);
    dotsLayer.addEventListener('mouseover', handleDot);
  }

  const heatWrap = document.getElementById('gsc-heatmap-container');
  if (heatWrap && !heatWrap._boundTip) {
    heatWrap._boundTip = true;
    const handleHex = e => {
      const poly = e.target?.closest?.('polygon[data-tip]');
      if (!poly) return;
      const infoId = poly.getAttribute('data-info-id') || 'gsc-heatmap-info';
      const el = document.getElementById(infoId);
      if (el) el.textContent = poly.getAttribute('data-tip') || '';
    };
    heatWrap.addEventListener('click', handleHex);
    heatWrap.addEventListener('mouseover', handleHex);
  }
}

const _modeBtnCls = active =>
  `inline-flex items-center justify-center font-medium transition-colors cursor-pointer px-2.5 py-1 text-xs gap-1.5 rounded-md ${active ? 'bg-brand hover:bg-blue-500 text-white border border-transparent' : 'bg-elevated hover:bg-slate-800 text-slate-100 border border-border-subtle'}`;

function setGlobalShotChartViewMode(mode) {
  _shotChartViewMode = mode === 'heatmap' ? 'heatmap' : 'dots';
  const btnDots = document.getElementById('gsc-mode-dots');
  const btnHeat = document.getElementById('gsc-mode-heatmap');
  if (btnDots) btnDots.className = _modeBtnCls(_shotChartViewMode === 'dots');
  if (btnHeat) btnHeat.className = _modeBtnCls(_shotChartViewMode === 'heatmap');

  const dotsWrap = document.getElementById('gsc-dots-container');
  const heatWrap = document.getElementById('gsc-heatmap-container');
  const zonePctWrap = document.getElementById('gsc-zone-pct-wrap');
  if (dotsWrap) dotsWrap.style.display = _shotChartViewMode === 'dots' ? '' : 'none';
  if (heatWrap) heatWrap.style.display = _shotChartViewMode === 'heatmap' ? '' : 'none';
  if (zonePctWrap) zonePctWrap.style.display = _shotChartViewMode === 'heatmap' ? 'inline-flex' : 'none';

  filterGlobalShotChart();
}

function toggleGlobalShotChartZonePct(checked) {
  _shotChartShowZonePct = Boolean(checked);
  filterGlobalShotChart();
}

async function renderShotChartPage() {
  const activeTeam = syncActiveTeam('');
  const content = document.getElementById('content');
  content.innerHTML = '<div class="loading"><div class="spinner"></div> Loading…</div>';

  if (typeof window !== 'undefined' && typeof window.ensureMatchShotsLoaded === 'function') {
    await window.ensureMatchShotsLoaded();
  }

  const [matches, matchShots, competitions, savedCompetitions, playersList, matchRosters, playerMatchStats] = await Promise.all([
    txGetAll('matches'),
    txGetAll('match_shots').catch(() => []),
    txGetAll('competitions').catch(() => []),
    getSetting('gs_competitions', []).catch(() => []),
    txGetAll('players').catch(() => []),
    txGetAll('match_rosters').catch(() => []),
    txGetAll('player_match_stats').catch(() => []),
  ]);

  const canonicalPlayers = playersList
    .filter(p => p?.name)
    .map(p => ({
      id: String(p.id || ''),
      name: _cleanPlayerLabel(p.name),
      team: _cleanPlayerLabel(p.team || p.team_name || ''),
      no: p.number != null ? String(p.number).trim() : (p.jersey_number != null ? String(p.jersey_number).trim() : ''),
    }));
  const canonicalById = new Map(canonicalPlayers.filter(p => p.id).map(p => [p.id, p]));
  for (const row of playerMatchStats) {
    const id = String(row?.player_id || '');
    const name = _cleanPlayerLabel(row?.player_name || row?.name);
    if (!name || (id && canonicalById.has(id))) continue;
    const candidate = { id, name, team: '', no: row?.number != null ? String(row.number).trim() : '' };
    canonicalPlayers.push(candidate);
    if (id) canonicalById.set(id, candidate);
  }
  const playerById = new Map(canonicalPlayers.map(p => [p.id, p]));

  const rosterByMatchAndNo = new Map();
  for (const r of matchRosters) {
    const mid = String(r.match_id || '');
    const no = r.jersey_number != null ? String(r.jersey_number).trim() : (r.number != null ? String(r.number).trim() : '');
    const pObj = playerById.get(String(r.player_id || '')) || canonicalById.get(String(r.player_id || ''));
    if (mid && no && pObj) {
      const key = `${mid}_${no}`;
      if (!rosterByMatchAndNo.has(key)) rosterByMatchAndNo.set(key, []);
      rosterByMatchAndNo.get(key).push(pObj);
    }
  }

  const resolvedNameCache = new Map();
  const teamCandidatesCache = new Map();
  const getTeamCandidates = (teamName) => {
    const teamKey = _normTokenStr(teamName);
    if (teamCandidatesCache.has(teamKey)) return teamCandidatesCache.get(teamKey);
    const list = canonicalPlayers.filter(p => !p.team || !teamName || _isSameTeamName(p.team, teamName));
    teamCandidatesCache.set(teamKey, list);
    return list;
  };
  function resolveCanonicalPlayerName(matchId, teamName, playerNo, rawName) {
    const cleanRaw = _cleanPlayerLabel(rawName);
    if (!cleanRaw) return '';
    const noStr = playerNo != null ? String(playerNo).trim() : '';
    const cacheKey = `${matchId}\u0000${_normTokenStr(teamName)}\u0000${noStr}\u0000${_normTokenStr(cleanRaw)}`;
    if (resolvedNameCache.has(cacheKey)) return resolvedNameCache.get(cacheKey);

    let resolved = cleanRaw;
    if (matchId && noStr) {
      const rosterCandidates = rosterByMatchAndNo.get(`${matchId}_${noStr}`) || [];
      const hitRoster = rosterCandidates.find(p => _arePlayerNamesCompatible(cleanRaw, p.name, true));
      if (hitRoster) {
        resolved = hitRoster.name;
      }
    }

    if (resolved === cleanRaw) {
      const teamCandidates = getTeamCandidates(teamName);
      if (noStr) {
        const byNoAndName = teamCandidates.find(p => p.no === noStr && _arePlayerNamesCompatible(cleanRaw, p.name, true));
        if (byNoAndName) resolved = byNoAndName.name;
      }
      if (resolved === cleanRaw) {
        const byName = teamCandidates.find(p => _arePlayerNamesCompatible(cleanRaw, p.name, false));
        if (byName) resolved = byName.name;
      }
    }

    resolvedNameCache.set(cacheKey, resolved);
    return resolved;
  }

  const completed = matches.filter(m => m.status === 'completed' || m.status === 'archived' || m.status === 'live');
  completed.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

  const compById = new Map();
  const compByName = new Map();
  for (const c of [...competitions, ...(Array.isArray(savedCompetitions) ? savedCompetitions : [])]) {
    if (c?.name) compByName.set(String(c.name).trim().toLowerCase(), c);
    for (const key of [c?.id, c?.gs_comp_id, c?.competition_id, c?.compId, c?.gsCompId]) {
      if (key != null && String(key).trim()) compById.set(String(key).trim(), c);
    }
  }
  for (const m of completed) {
    const name = m?.competition_name || m?.competition;
    if (!name || /^\w{8}-\w{4}-\w{4}-\w{4}-\w{12}$/.test(String(name))) continue;
    for (const key of [m?.competition_id, m?.competitionId]) {
      if (key != null && String(key).trim() && !compById.has(String(key).trim())) {
        compById.set(String(key).trim(), { name: String(name).trim(), year: m?.year });
      }
    }
  }
  const findCompetition = (...values) => values
    .filter(value => value != null && String(value).trim())
    .map(value => compById.get(String(value).trim()) || compByName.get(String(value).trim().toLowerCase()))
    .find(Boolean) || null;

  const { gsMap, metaByMatch } = await loadMatchMetaMap(completed, getSetting);

  const matchMetaByGsId = new Map();
  completed.forEach(m => {
    const gs = gsMap[m.id] || null;
    const gid = _extractGsMatchIdFromRecord(m, gs);
    if (gid) matchMetaByGsId.set(gid, { m, gs });
    if (gs?.gsMatchId) matchMetaByGsId.set(String(gs.gsMatchId), { m, gs });
    matchMetaByGsId.set(String(m.id), { m, gs });
  });

  const lastSyncTimestamp = matchShots.reduce((latest, shot) => {
    const syncedAt = String(shot?.synced_at || '');
    return syncedAt > latest ? syncedAt : latest;
  }, '');
  const shotChartCacheKey = `${completed.length}:${matchShots.length}:${lastSyncTimestamp}`;
  const shotChartCache = window._shotChartCache;
  const cacheHit = shotChartCache?.key === shotChartCacheKey;
  const allShots = cacheHit ? shotChartCache.normalizedShots : [];
  const compSet = cacheHit ? new Set(shotChartCache.comps) : new Set();
  const teamSet = cacheHit ? new Set(shotChartCache.teams) : new Set();
  const yearSet = cacheHit ? new Set(shotChartCache.years) : new Set();

  if (!cacheHit) for (const s of matchShots) {
    const gid = String(s.gs_match_id || '');

    const meta = matchMetaByGsId.get(gid);
    const m = meta?.m;
    const matchMeta = m ? metaByMatch[m.id] || {} : {};
    const compObj = findCompetition(s.competition_id, s.competitionId);
    const matchCompObj = findCompetition(
      m?.competition_id, m?.competitionId, m?.competition,
    );
    const rawComp = String(m?.competition || '').trim();
    const compName = matchMeta.competition || matchCompObj?.name || compObj?.name
      || (rawComp && !/^\w{8}-\w{4}-\w{4}-\w{4}-\w{12}$/.test(rawComp) ? rawComp : '')
      || '(No Competition)';
    const homeName = m?.home_team || 'Home';
    const awayName = m?.opponent || 'Away';
    const dateStr = m?.date ? m.date.split('T')[0] : '';
    const yearStr = matchMeta.year || extractMatchYear(m) || (matchCompObj?.year ? String(matchCompObj.year) : '') || (compObj?.year ? String(compObj.year) : '');
    const levelStr = matchMeta.level || m?.level || matchCompObj?.level || compObj?.level || '';
    const ageStr = matchMeta.ageGroup || m?.ageGroup || matchCompObj?.ageGroup || compObj?.ageGroup || '';
    const genderStr = normalizeGender(matchMeta.gender || m?.gender || matchCompObj?.gender || compObj?.gender || '');

    const rawTeam = (s.team_name || '').trim();
    const tNorm = rawTeam.toLowerCase();
    const homeNorm = homeName.trim().toLowerCase();
    const awayNorm = awayName.trim().toLowerCase();
    const isAway = Boolean(tNorm && awayNorm && (tNorm === awayNorm || (tNorm.includes(awayNorm) && !tNorm.includes(homeNorm))));

    const teamName = rawTeam || (isAway ? awayName : homeName);
    const oppName = isAway ? homeName : awayName;

    const period = Number(s.quarter) || 1;
    const nx = Number(s.norm_x) || 0;
    const ny = Number(s.norm_y) || 0;
    const matchIdStr = String(m?.id || gid);
    const rawPlayerName = s.player_name || (s.player_number != null ? `#${s.player_number}` : '');
    const resolvedPlayerName = resolveCanonicalPlayerName(matchIdStr, teamName, s.player_number, rawPlayerName);

    compSet.add(compName);
    if (teamName) teamSet.add(teamName);
    if (yearStr) yearSet.add(yearStr);

    allShots.push({
      matchId: matchIdStr,
      date: dateStr,
      competition: compName,
      gender: genderStr,
      level: levelStr,
      ageGroup: ageStr,
      year: yearStr,
      homeName,
      awayName,
      teamName,
      oppName,
      isAway,
      period,
      nx,
      ny,
      playerNo: s.player_number ?? '',
      playerName: resolvedPlayerName,
      shotDesc: s.shot_type || 'FG',
      made: Boolean(s.made),
      left: nx,
      top: 100 - ny,
    });
  }

  if (!cacheHit) {
    _dedupeShotPlayerNames(allShots);
    const competitionFgAverages = {};
    for (const shot of allShots) {
      const bucket = competitionFgAverages[shot.competition] || { made: 0, attempts: 0 };
      bucket.made += shot.made ? 1 : 0;
      bucket.attempts++;
      competitionFgAverages[shot.competition] = bucket;
    }
    for (const bucket of Object.values(competitionFgAverages)) {
      bucket.fgPct = bucket.attempts ? (bucket.made / bucket.attempts) * 100 : 0;
    }
    const facetRows = allShots.map(s => ({
      year: s.year || '',
      competition: s.competition || '',
      level: s.level || '',
      gender: s.gender || '',
      team: s.teamName || '',
    }));
    window._shotChartCache = {
      key: shotChartCacheKey,
      normalizedShots: allShots,
      competitionFgAverages,
      facetRows,
      comps: [...compSet],
      teams: [...teamSet],
      years: [...yearSet],
    };
  }

  if (!allShots.length) {
    content.innerHTML = `
    <div class="flex flex-col gap-5">
      <section class="p-4 sm:px-6 sm:py-5.5 border border-subtle rounded-2xl bg-surface text-center">
        <div class="px-5 py-8">
          <div class="w-12 h-12 rounded-2xl bg-brand/15 border border-brand/30 text-brand-light flex items-center justify-center mx-auto mb-3">${iconTarget(24)}</div>
          <div class="text-base font-extrabold text-white">No Shooting Chart Data Yet</div>
          <div class="text-[13px] text-slate-400 mt-1.5">
            Sync matches from <strong class="text-slate-200">Sync Competitions</strong> first to view shooting charts.
          </div>
        </div>
      </section>
    </div>`;
    return;
  }

  window._globalShotChartData = allShots;

  const comps = [...compSet].sort((a, b) => a.localeCompare(b));
  const teams = [...teamSet].sort((a, b) => a.localeCompare(b));
  const years = [...yearSet].sort((a, b) => b.localeCompare(a));

  // Build match label map: matchId -> "date · home vs away" using actual team names/scores from matches
  const matchLabels = [];
  for (const m of completed) {
    const dateStr = m.date ? m.date.split('T')[0] : '';
    const homeName = m.home_team || 'Home';
    const awayName = m.opponent || 'Away';
    const label = [dateStr, `${homeName} vs ${awayName}`].filter(Boolean).join(' · ');
    matchLabels.push({ id: String(m.id), label });
  }
  matchLabels.sort((a, b) => new Date(b.label.split('·')[0] || 0) - new Date(a.label.split('·')[0] || 0));

  const compOptions = [];
  const seenComps = new Set();
  for (const c of comps) {
    let dispName = c;
    const cleanName = c.replace(/^Competition #/, '').trim();
    const finalName = seenComps.has(cleanName) ? '' : (dispName || cleanName);
    if (finalName && !seenComps.has(finalName)) {
      seenComps.add(finalName);
      compOptions.push(`<option value="${c.replace(/"/g, '&quot;')}">${finalName}</option>`);
    }
  }

  // Build team options from teamSet
  const teamOptions = teams.map(t => `<option value="${t.replace(/"/g, '&quot;')}" ${activeTeam === t ? 'selected' : ''}>${t}</option>`).join('');

  content.innerHTML = `
  <div class="flex flex-col gap-5">
    <section class="p-4 sm:px-5 sm:py-4 border border-subtle rounded-xl bg-surface">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <span class="px-2 py-0.5 rounded-md bg-brand/20 border border-brand/40 text-brand-light text-[10px] font-extrabold tracking-wider uppercase">YOUR STATS</span>
            <span class="text-xs font-extrabold tracking-wider uppercase text-slate-300">SHOOTING CHART</span>
          </div>
          <h1 class="text-lg sm:text-xl font-extrabold text-white tracking-tight mt-1 mb-0">Shot Analysis</h1>
          <div class="text-xs text-slate-400 mt-0.5">Explore shot locations by competition, team, player &amp; game situation</div>
        </div>
        <div class="inline-flex flex-wrap items-center gap-1 rounded-lg border border-subtle bg-slate-900/70 p-1">
          <button type="button" id="gsc-mode-dots" class="${_modeBtnCls(_shotChartViewMode === 'dots')}" onclick="setGlobalShotChartViewMode('dots')">Dots · Full Court</button>
          <button type="button" id="gsc-mode-heatmap" class="${_modeBtnCls(_shotChartViewMode === 'heatmap')}" onclick="setGlobalShotChartViewMode('heatmap')">Heatmap · Half Court</button>
          <label id="gsc-zone-pct-wrap" class="items-center gap-1.5 px-2 text-xs font-semibold text-slate-300 cursor-pointer select-none" style="display:${_shotChartViewMode === 'heatmap' ? 'inline-flex' : 'none'}">
            <input type="checkbox" id="gsc-zone-pct" class="accent-brand cursor-pointer" ${_shotChartShowZonePct ? 'checked' : ''} onchange="toggleGlobalShotChartZonePct(this.checked)">
            <span>Zone %</span>
          </label>
        </div>
      </div>

      <div id="gsc-summary-badges" class="flex flex-wrap gap-2 text-xs mt-3 tabular-nums"></div>

      <div class="mt-3 pt-3 gap-2.5 sm:gap-3 ys-shared-filter-grid grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 border-t border-subtle/80">
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Year</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="gsc-year" onchange="onGlobalShotChartScopeChange()">
            <option value="">All Years</option>
            ${years.map(y => `<option value="${y}">${y}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Competition</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="gsc-comp" onchange="onGlobalShotChartScopeChange()">
            <option value="">All Competitions</option>
            ${compOptions.join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Level</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="gsc-level" onchange="onGlobalShotChartLevelChange()">
            <option value="">All Levels</option>
            ${BSM_LEVELS.map(lv => `<option value="${lv}">${lv}</option>`).join('')}
          </select>
        </label>
        <label id="gsc-age-filter-wrap" class="flex flex-col gap-1.5" style="display:none">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Age Group</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="gsc-age" onchange="onGlobalShotChartScopeChange()">
            <option value="">All U8–U18</option>
            ${BSM_CLUB_AGES.map(a => `<option value="${a}">${a}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Gender</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="gsc-gender" onchange="onGlobalShotChartScopeChange()">
            <option value="">All Genders</option>
            <option value="Putra">Men</option>
            <option value="Putri">Women</option>
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-brand-light">Team</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="gsc-team" onchange="onGlobalShotChartTeamChange(this.value)">
            <option value="">All Teams</option>
            ${teamOptions}
          </select>
        </label>
      </div>

      <div class="mt-3 gap-2.5 sm:gap-3 ys-shared-filter-grid grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Match</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="gsc-match" onchange="onGlobalShotChartScopeChange()">
            <option value="">All Matches</option>
            ${matchLabels.map(m => `<option value="${m.id.replace(/"/g, '&quot;')}">${m.label}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Player</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="gsc-player" onchange="filterGlobalShotChart()">
            <option value="">All Players</option>
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Period</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="gsc-period" onchange="filterGlobalShotChart()">
            <option value="">All Quarters</option>
            <option value="1">Q1</option>
            <option value="2">Q2</option>
            <option value="3">Q3</option>
            <option value="4">Q4</option>
            <option value="ot">OT</option>
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Result</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="gsc-result" onchange="filterGlobalShotChart()">
            <option value="">Made &amp; Missed</option>
            <option value="made">Made Only</option>
            <option value="missed">Missed Only</option>
          </select>
        </label>
        <div class="flex items-end">
          ${uiButton({ label: 'Reset Filters', icon: iconReset(14), variant: 'secondary', size: 'sm', className: 'w-full', onclick: 'resetGlobalShotChartFilters()' })}
        </div>
      </div>
    </section>

    <section class="p-4 sm:px-6 sm:py-5.5 border border-subtle rounded-2xl bg-surface">
    <div id="gsc-dots-container" style="${_shotChartViewMode === 'dots' ? '' : 'display:none'}">
      <div class="sc-court-wrap mx-auto aspect-[28/15] h-auto">
        <svg class="sc-court-svg" viewBox="0 0 2800 1500" preserveAspectRatio="xMidYMid meet">
          <rect x="0" y="0" width="2800" height="1500" fill="#131c2e" />
          <rect x="1" y="1" width="2798" height="1498" fill="none" stroke="#334155" stroke-width="5" />
          <line x1="1400" y1="0" x2="1400" y2="1500" stroke="#334155" stroke-width="5" />
          <circle cx="1400" cy="750" r="180" fill="none" stroke="#334155" stroke-width="5" />
          <rect x="0" y="505" width="580" height="490" fill="rgba(59,130,246,0.06)" stroke="#334155" stroke-width="5" />
          <path d="M 580 570 A 180 180 0 0 1 580 930" fill="none" stroke="#334155" stroke-width="5" />
          <path d="M 580 570 A 180 180 0 0 0 580 930" fill="none" stroke="#334155" stroke-width="5" stroke-dasharray="24 24" />
          <path d="M 0 90 L 299 90 A 675 675 0 0 1 299 1410 L 0 1410" fill="none" stroke="#475569" stroke-width="5" />
          <path d="M 120 625 L 157.5 625 A 125 125 0 0 1 157.5 875 L 120 875" fill="none" stroke="#334155" stroke-width="4" />
          <line x1="120" y1="660" x2="120" y2="840" stroke="#94a3b8" stroke-width="8" />
          <circle cx="157.5" cy="750" r="22.5" fill="none" stroke="#f59e0b" stroke-width="7" />
          <rect x="2220" y="505" width="580" height="490" fill="rgba(239,68,68,0.06)" stroke="#334155" stroke-width="5" />
          <path d="M 2220 570 A 180 180 0 0 0 2220 930" fill="none" stroke="#334155" stroke-width="5" />
          <path d="M 2220 570 A 180 180 0 0 1 2220 930" fill="none" stroke="#334155" stroke-width="5" stroke-dasharray="24 24" />
          <path d="M 2800 90 L 2501 90 A 675 675 0 0 0 2501 1410 L 2800 1410" fill="none" stroke="#475569" stroke-width="5" />
          <path d="M 2680 625 L 2642.5 625 A 125 125 0 0 0 2642.5 875 L 2680 875" fill="none" stroke="#334155" stroke-width="4" />
          <line x1="2680" y1="660" x2="2680" y2="840" stroke="#94a3b8" stroke-width="8" />
          <circle cx="2642.5" cy="750" r="22.5" fill="none" stroke="#f59e0b" stroke-width="7" />
        </svg>
        <div id="gsc-dots-layer"></div>
      </div>

      <div id="gsc-hover-info" class="mt-2.5 text-xs text-slate-300 text-center min-h-[18px]">
        Select a competition or team above to display shots on the court.
      </div>
      <div class="flex gap-4 justify-center mt-2 text-[11px] text-slate-400 flex-wrap">
        <span class="inline-flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block"></span><span>Made</span></span>
        <span class="inline-flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block"></span><span>Missed</span></span>
      </div>
    </div>

    <div id="gsc-heatmap-container" style="${_shotChartViewMode === 'heatmap' ? '' : 'display:none'}"></div>
    </section>
  </div>`;

  _bindShotChartInteractions();
  onGlobalShotChartScopeChange();
}

function _syncShotChartMixGenderOption(level) {
  const sel = document.getElementById('gsc-gender');
  if (!sel || typeof sel.querySelector !== 'function') return;
  const opt = sel.querySelector('option[value="MIX"]');
  if (isMixGenderAllowed(level)) {
    if (!opt && typeof sel.insertAdjacentHTML === 'function') {
      sel.insertAdjacentHTML('beforeend', '<option value="MIX">MIX</option>');
    }
  } else if (opt) {
    const wasMix = sel.value === 'MIX';
    opt.remove();
    if (wasMix) sel.value = '';
  }
}

function onGlobalShotChartLevelChange() {
  const lv = document.getElementById('gsc-level')?.value || '';
  const ageEl = document.getElementById('gsc-age');
  const ageWrap = document.getElementById('gsc-age-filter-wrap');
  if (ageWrap) ageWrap.style.display = lv === 'Club' ? '' : 'none';
  if (ageEl && lv !== 'Club') ageEl.value = '';
  _syncShotChartMixGenderOption(lv);
  onGlobalShotChartScopeChange();
}

function onGlobalShotChartScopeChange() {
  const allShots = window._globalShotChartData || [];
  const compF = document.getElementById('gsc-comp')?.value || '';
  const levelF = document.getElementById('gsc-level')?.value || '';
  const ageF = document.getElementById('gsc-age')?.value || '';
  const yearF = document.getElementById('gsc-year')?.value || '';
  const teamF = document.getElementById('gsc-team')?.value || '';
  const genderF = document.getElementById('gsc-gender')?.value || '';
  const matchF = document.getElementById('gsc-match')?.value || '';
  const teamSel = document.getElementById('gsc-team');
  const matchSel = document.getElementById('gsc-match');
  const playerSel = document.getElementById('gsc-player');

  const cached = window._shotChartCache;
  const facetRows = cached?.normalizedShots === allShots && Array.isArray(cached.facetRows)
    ? cached.facetRows
    : allShots.map(s => ({ year: s.year || '', competition: s.competition || '', level: s.level || '', gender: s.gender || '', team: s.teamName || '' }));
  const facetOptions = getFacetedFilterOptions(facetRows, { year: yearF, competition: compF, level: levelF, gender: genderF, team: teamF });
  const syncFacet = (id, field, selected, label, display = value => value) => {
    const select = document.getElementById(id);
    if (!select) return;
    const values = facetOptions[field].sort((a, b) => a.localeCompare(b));
    const active = values.includes(selected) ? selected : '';
    select.innerHTML = `<option value="">${label}</option>` + values.map(value => `<option value="${String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}" ${active === value ? 'selected' : ''}>${display(value)}</option>`).join('');
    if (selected && active !== selected) select.value = '';
  };
  syncFacet('gsc-year', 'year', yearF, 'All Years');
  syncFacet('gsc-comp', 'competition', compF, 'All Competitions');
  syncFacet('gsc-level', 'level', levelF, 'All Levels');
  syncFacet('gsc-gender', 'gender', genderF, 'All Genders', value => value === 'Putra' ? 'Men' : value === 'Putri' ? 'Women' : value);
  syncFacet('gsc-team', 'team', teamF, 'All Teams');

  let scopedNoTeam = allShots;
  if (compF) scopedNoTeam = scopedNoTeam.filter(s => s.competition === compF);
  if (levelF) scopedNoTeam = scopedNoTeam.filter(s => s.level === levelF);
  if (levelF === 'Club' && ageF) scopedNoTeam = scopedNoTeam.filter(s => s.ageGroup === ageF);
  if (yearF) scopedNoTeam = scopedNoTeam.filter(s => s.year === yearF);
  if (genderF) scopedNoTeam = scopedNoTeam.filter(s => s.gender === genderF);

  let activeTeam = teamF;
  if (teamSel) {
    const teams = [...new Set(scopedNoTeam.map(s => s.teamName).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    if (activeTeam && !teams.includes(activeTeam)) activeTeam = '';
    teamSel.innerHTML = `<option value="">All Teams</option>` +
      teams.map(t => `<option value="${t.replace(/"/g, '&quot;')}" ${activeTeam === t ? 'selected' : ''}>${t}</option>`).join('');
  }

  const scopedByTeam = activeTeam ? scopedNoTeam.filter(s => s.teamName === activeTeam) : scopedNoTeam;

  let activeMatch = matchF;
  if (matchSel) {
    const matchMap = new Map();
    for (const s of scopedByTeam) {
      const mid = String(s.matchId || '');
      if (!mid || matchMap.has(mid)) continue;
      const matchup = `${s.homeName || 'Home'} vs ${s.awayName || 'Away'}`;
      const label = [s.date, matchup].filter(Boolean).join(' · ');
      matchMap.set(mid, { id: mid, date: s.date || '', label });
    }
    const matchOpts = [...matchMap.values()].sort((a, b) => b.date.localeCompare(a.date));
    if (activeMatch && !matchMap.has(activeMatch)) activeMatch = '';
    matchSel.innerHTML = `<option value="">All Matches (${matchOpts.length})</option>` +
      matchOpts.map(mt => `<option value="${mt.id.replace(/"/g, '&quot;')}" ${activeMatch === mt.id ? 'selected' : ''}>${mt.label}</option>`).join('');
  }

  const scoped = activeMatch
    ? scopedByTeam.filter(s => String(s.matchId || '') === activeMatch)
    : scopedByTeam;

  if (playerSel) {
    const prev = playerSel.value;
    const players = [...new Set(scoped.map(s => s.playerName).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    playerSel.innerHTML = `<option value="">All Players (${players.length})</option>` +
      players.map(p => `<option value="${p.replace(/"/g, '&quot;')}" ${prev === p ? 'selected' : ''}>${p}</option>`).join('');
  }

  filterGlobalShotChart();
}

function onGlobalShotChartTeamChange(team) {
  setActiveTeam(team);
  onGlobalShotChartScopeChange();
}

function resetGlobalShotChartFilters() {
  setActiveTeam('');
  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  setVal('gsc-comp', '');
  setVal('gsc-level', '');
  setVal('gsc-age', '');
  const ageWrap = document.getElementById('gsc-age-filter-wrap');
  if (ageWrap) ageWrap.style.display = 'none';
  setVal('gsc-year', '');
  setVal('gsc-team', '');
  setVal('gsc-gender', '');
  setVal('gsc-match', '');
  setVal('gsc-player', '');
  setVal('gsc-period', '');
  setVal('gsc-result', '');
  onGlobalShotChartScopeChange();
}

function filterGlobalShotChart() {
  const allShots = window._globalShotChartData || [];
  const layer = document.getElementById('gsc-dots-layer');
  const heatWrap = document.getElementById('gsc-heatmap-container');
  const badges = document.getElementById('gsc-summary-badges');
  const hoverInfo = document.getElementById('gsc-hover-info');
  if (!layer) return;

  const compF = document.getElementById('gsc-comp')?.value || '';
  const levelF = document.getElementById('gsc-level')?.value || '';
  const ageF = document.getElementById('gsc-age')?.value || '';
  const yearF = document.getElementById('gsc-year')?.value || '';
  const teamF = document.getElementById('gsc-team')?.value || '';
  const genderF = document.getElementById('gsc-gender')?.value || '';
  const matchF = document.getElementById('gsc-match')?.value || '';
  const playerF = document.getElementById('gsc-player')?.value || '';
  const perF = document.getElementById('gsc-period')?.value || '';
  const resF = document.getElementById('gsc-result')?.value || '';

  if (!compF && !teamF && !matchF && !playerF) {
    layer.innerHTML = '';
    if (badges) badges.innerHTML = '';
    if (hoverInfo) hoverInfo.textContent = 'Select a competition or team above to display shots on the court.';
    if (heatWrap) {
      heatWrap.innerHTML = `<div class="px-5 py-9 text-center text-slate-400 text-[13px]">Select a competition or team above to display the shooting heatmap.</div>`;
    }
    return;
  }

  const competitionScope = allShots.filter(s => {
    if (compF && s.competition !== compF) return false;
    if (levelF && s.level !== levelF) return false;
    if (levelF === 'Club' && ageF && s.ageGroup !== ageF) return false;
    if (yearF && s.year !== yearF) return false;
    if (genderF && s.gender !== genderF) return false;
    return true;
  });

  const filtered = competitionScope.filter(s => {
    if (teamF && s.teamName !== teamF) return false;
    if (matchF && String(s.matchId || '') !== matchF) return false;
    if (playerF && s.playerName !== playerF) return false;
    if (perF === 'ot' && s.period <= 4) return false;
    if (perF && perF !== 'ot' && String(s.period) !== perF) return false;
    if (resF === 'made' && !s.made) return false;
    if (resF === 'missed' && s.made) return false;
    return true;
  });

  let madeCount = 0;
  for (const s of filtered) {
    if (s.made) madeCount++;
  }
  const fgPct = filtered.length ? ((madeCount / filtered.length) * 100).toFixed(1) + '%' : '—';
  if (badges) {
    badges.innerHTML = `
      ${uiBadge(`Total: ${filtered.length}`, { tone: 'brand' })}
      ${uiBadge(`Made: ${madeCount}`, { tone: 'success' })}
      ${uiBadge(`Missed: ${filtered.length - madeCount}`, { tone: 'danger' })}
      ${uiBadge(`FG%: ${fgPct}`, { tone: 'neutral' })}`;
  }

  if (_shotChartViewMode === 'dots') {
    const cappedShots = filtered.length > MAX_SCATTER_DOTS
      ? filtered.slice(filtered.length - MAX_SCATTER_DOTS)
      : filtered;

    if (hoverInfo) {
      hoverInfo.textContent = filtered.length > MAX_SCATTER_DOTS
        ? `Showing latest ${MAX_SCATTER_DOTS} of ${filtered.length} shots for smooth performance. Narrow filters or switch to Heatmap for all shots.`
        : 'Hover or click a shot dot to view details.';
    }

    const frag = document.createDocumentFragment();
    for (const s of cappedShots) {
      let left = s.left;
      let top = s.top;
      if (s.nx != null && s.ny != null) {
        const isSecondHalf = s.period >= 3;
        const flipCourt = teamF ? isSecondHalf : (s.isAway ? !isSecondHalf : isSecondHalf);
        left = flipCourt ? (100 - s.nx) : s.nx;
        top = flipCourt ? s.ny : (100 - s.ny);
      }
      const qLabel = s.period <= 4 ? `Q${s.period}` : `OT${s.period - 4}`;
      const label = `[${s.date} · ${s.homeName || 'Home'} vs ${s.awayName || 'Away'}] ${qLabel} · #${s.playerNo || '?'} ${s.playerName || ''} (${s.teamName}) — ${s.shotDesc} (${s.made ? 'MADE' : 'MISSED'})`;
      const span = document.createElement('span');
      span.className = `sc-dot ${s.made ? 'made' : 'missed'}`;
      span.style.top = `${top}%`;
      span.style.left = `${left}%`;
      if (s.made) span.style.zIndex = '2';
      span.setAttribute('data-tip', label);
      frag.appendChild(span);
    }
    layer.replaceChildren(frag);
  } else if (heatWrap) {
    if (hoverInfo) hoverInfo.textContent = 'Hover or tap a hexagon zone to inspect FG% vs Event Average.';
    const baseShots = competitionScope.length ? competitionScope : allShots;
    heatWrap.innerHTML = `
      <div class="grid grid-cols-1 lg:grid-cols-[minmax(0,480px)_1fr] gap-5 items-start">
        <div>
          ${buildHexHeatmapMarkup({
            shots: filtered,
            baselineShots: baseShots,
            infoElementId: 'gsc-heatmap-info',
            maxWidth: '480px',
            showZonePct: _shotChartShowZonePct,
          })}
        </div>
        ${buildZoneBreakdownHtml(filtered, baseShots)}
      </div>`;
  }
}

Object.assign(window, {
  renderShotChartPage,
  setGlobalShotChartViewMode,
  toggleGlobalShotChartZonePct,
  onGlobalShotChartLevelChange,
  onGlobalShotChartScopeChange,
  onGlobalShotChartTeamChange,
  resetGlobalShotChartFilters,
  filterGlobalShotChart,
});
export { renderShotChartPage };
