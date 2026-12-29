import { loadMatchMetaMap, extractMatchYear, normalizeGender } from '../../../shared/utils/match-utils.js';
import { getGlobalFilterScope } from '../../../shared/ui/active-team.js';
import { iconReset, iconTarget } from '../../../shared/ui/icons.js';
import { UI_FIELD_CLS, uiButton } from '../../../shared/ui/ui.js';
import {
  _cleanPlayerLabel,
  _normTokenStr,
  _isSameTeamName,
  _arePlayerNamesCompatible,
  _dedupeShotPlayerNames,
  _extractGsMatchIdFromRecord,
} from './normalize.js';
import {
  _modeBtnCls,
  getShotChartViewMode,
  getShotChartShowZonePct,
  _bindShotChartInteractions,
  setGlobalShotChartViewMode,
  toggleGlobalShotChartZonePct,
  filterGlobalShotChart,
} from './canvas.js';
import {
  onGlobalShotChartLevelChange,
  onGlobalShotChartScopeChange,
  onGlobalShotChartTeamChange,
  resetGlobalShotChartFilters,
} from './filters.js';

/** @param {HTMLElement | null} [targetEl] */
async function renderShotChartPage(targetEl = null) {
  const globalScope = getGlobalFilterScope();
  const activeTeam = globalScope.team || '';
  const content = targetEl || document.getElementById('content');
  if (!content) return;
  content.innerHTML = '<div class="loading"><div class="spinner"></div> Loading…</div>';

  if (typeof window !== 'undefined' && typeof window.ensureMatchShotsLoaded === 'function') {
    await window.ensureMatchShotsLoaded();
  }

  const rev = (typeof window !== 'undefined' && typeof window.getDbRevision === 'function')
    ? window.getDbRevision()
    : -1;
  const existingCache = window._shotChartCache;
  const fastCacheHit = rev >= 0 && existingCache?.dbRev === rev && Array.isArray(existingCache.normalizedShots);

  let allShots;
  let compSet;
  let teamSet;
  let yearSet;
  let matchLabels;

  if (fastCacheHit) {
    allShots = existingCache.normalizedShots;
    compSet = new Set(existingCache.comps);
    teamSet = new Set(existingCache.teams);
    yearSet = new Set(existingCache.years);
    matchLabels = existingCache.matchLabels || [];
  } else {
    const [matches, matchShots, competitions, savedCompetitions, playersList, matchRosters, playerMatchStats] = await Promise.all([
      txGetAll('matches'),
      txGetAll('match_shots').catch(() => []),
      txGetAll('competitions').catch(() => []),
      getSetting('gs_competitions', []).catch(() => []),
      txGetAll('players').catch(() => []),
      txGetAll('match_rosters').catch(() => []),
      txGetAll('player_match_stats').catch(() => []),
    ]);

    const completed = matches.filter(m => m.status === 'completed' || m.status === 'archived' || m.status === 'live');
    completed.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

    matchLabels = completed.map(m => {
      const dateStr = m.date ? m.date.split('T')[0] : '';
      const homeName = m.home_team || 'Home';
      const awayName = m.opponent || 'Away';
      return { id: String(m.id), label: [dateStr, `${homeName} vs ${awayName}`].filter(Boolean).join(' · ') };
    });
    matchLabels.sort((a, b) => new Date(b.label.split('·')[0] || 0) - new Date(a.label.split('·')[0] || 0));

    const lastSyncTimestamp = matchShots.reduce((latest, shot) => {
      const syncedAt = String(shot?.synced_at || '');
      return syncedAt > latest ? syncedAt : latest;
    }, '');
    const shotChartCacheKey = `${completed.length}:${matchShots.length}:${lastSyncTimestamp}`;
    const cacheHit = existingCache?.key === shotChartCacheKey;

    if (cacheHit) {
      allShots = existingCache.normalizedShots;
      compSet = new Set(existingCache.comps);
      teamSet = new Set(existingCache.teams);
      yearSet = new Set(existingCache.years);
      existingCache.dbRev = rev;
      existingCache.matchLabels = matchLabels;
    } else {
      const canonicalPlayers = playersList
        .filter(p => p?.name)
        .map(p => ({
          id: String(p.id || ''),
          name: _cleanPlayerLabel(p.name),
          team: _cleanPlayerLabel(p.team || p.team_name || ''),
          normTeam: _normTokenStr(_cleanPlayerLabel(p.team || p.team_name || '')),
          no: p.number != null ? String(p.number).trim() : (p.jersey_number != null ? String(p.jersey_number).trim() : ''),
        }));
      const canonicalById = new Map(canonicalPlayers.filter(p => p.id).map(p => [p.id, p]));
      for (const row of playerMatchStats) {
        const id = String(row?.player_id || '');
        const name = _cleanPlayerLabel(row?.player_name || row?.name);
        if (!name || (id && canonicalById.has(id))) continue;
        const candidate = { id, name, team: '', normTeam: '', no: row?.number != null ? String(row.number).trim() : '' };
        canonicalPlayers.push(candidate);
        if (id) canonicalById.set(id, candidate);
      }

      const playersByNormTeam = new Map();
      const teamlessPlayers = [];
      const playersByNo = new Map();
      for (const p of canonicalPlayers) {
        if (p.normTeam) {
          let list = playersByNormTeam.get(p.normTeam);
          if (!list) { list = []; playersByNormTeam.set(p.normTeam, list); }
          list.push(p);
        } else {
          teamlessPlayers.push(p);
        }
        if (p.no) {
          let byNo = playersByNo.get(p.no);
          if (!byNo) { byNo = []; playersByNo.set(p.no, byNo); }
          byNo.push(p);
        }
      }

      const rosterByMatchAndNo = new Map();
      for (const r of matchRosters) {
        const mid = String(r.match_id || '');
        const no = r.jersey_number != null ? String(r.jersey_number).trim() : (r.number != null ? String(r.number).trim() : '');
        const pObj = canonicalById.get(String(r.player_id || ''));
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
        let list;
        if (!teamKey) {
          list = canonicalPlayers;
        } else {
          const exact = playersByNormTeam.get(teamKey);
          if (exact) {
            list = [...exact, ...teamlessPlayers];
          } else {
            list = [...teamlessPlayers];
            for (const [k, teamList] of playersByNormTeam.entries()) {
              if (_isSameTeamName(k, teamKey)) list.push(...teamList);
            }
          }
        }
        teamCandidatesCache.set(teamKey, list);
        return list;
      };
      const resolveCanonicalPlayerName = (matchId, teamName, playerNo, rawName) => {
        const cleanRaw = _cleanPlayerLabel(rawName);
        if (!cleanRaw) return '';
        const noStr = playerNo != null ? String(playerNo).trim() : '';
        const teamKey = _normTokenStr(teamName);
        const cacheKey = `${matchId}\u0000${teamKey}\u0000${noStr}\u0000${_normTokenStr(cleanRaw)}`;
        if (resolvedNameCache.has(cacheKey)) return resolvedNameCache.get(cacheKey);

        let resolved = cleanRaw;
        if (matchId && noStr) {
          const rosterCandidates = rosterByMatchAndNo.get(`${matchId}_${noStr}`) || [];
          const hitRoster = rosterCandidates.find(p => _arePlayerNamesCompatible(cleanRaw, p.name, true));
          if (hitRoster) resolved = hitRoster.name;
        }

        if (resolved === cleanRaw && noStr) {
          const noCandidates = playersByNo.get(noStr) || [];
          const byNoAndName = noCandidates.find(p => (!p.normTeam || !teamKey || p.normTeam === teamKey || _isSameTeamName(p.team, teamName)) && _arePlayerNamesCompatible(cleanRaw, p.name, true));
          if (byNoAndName) resolved = byNoAndName.name;
        }

        if (resolved === cleanRaw) {
          const teamCandidates = getTeamCandidates(teamName);
          const byName = teamCandidates.find(p => _arePlayerNamesCompatible(cleanRaw, p.name, false));
          if (byName) resolved = byName.name;
        }

        resolvedNameCache.set(cacheKey, resolved);
        return resolved;
      };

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

      allShots = [];
      compSet = new Set();
      teamSet = new Set();
      yearSet = new Set();

      const CHUNK_SIZE = 2000;
      for (let i = 0; i < matchShots.length; i++) {
        if (i > 0 && i % CHUNK_SIZE === 0) {
          await new Promise(r => setTimeout(r, 0));
        }
        const s = matchShots[i];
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
        ageGroup: s.ageGroup || '',
        gender: s.gender || '',
        team: s.teamName || '',
      }));
      window._shotChartCache = {
        dbRev: rev,
        key: shotChartCacheKey,
        normalizedShots: allShots,
        competitionFgAverages,
        facetRows,
        matchLabels,
        comps: [...compSet],
        teams: [...teamSet],
        years: [...yearSet],
      };
    }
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

  const compOptions = [];
  const seenComps = new Set();
  for (const c of comps) {
    let dispName = c;
    const cleanName = c.replace(/^Competition #/, '').trim();
    const finalName = seenComps.has(cleanName) ? '' : (dispName || cleanName);
    if (finalName && !seenComps.has(finalName)) {
      seenComps.add(finalName);
      compOptions.push(`<option value="${c.replace(/"/g, '&quot;')}" ${globalScope.competition === c ? 'selected' : ''}>${finalName}</option>`);
    }
  }

  const teamOptions = teams.map(t => `<option value="${t.replace(/"/g, '&quot;')}" ${activeTeam === t ? 'selected' : ''}>${t}</option>`).join('');
  const viewMode = getShotChartViewMode();
  const showZonePct = getShotChartShowZonePct();

  content.innerHTML = `
  <div class="flex flex-col gap-5">
    <section class="p-4 sm:px-5 sm:py-4 border border-subtle rounded-xl bg-surface">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div class="text-[11px] font-semibold tracking-wider uppercase text-zinc-400">SHOOTING CHART</div>
          <h1 class="text-lg sm:text-xl font-extrabold text-white tracking-tight mt-0.5 mb-0">Shot Analysis</h1>
        </div>
        <div class="inline-flex flex-wrap items-center gap-1 rounded-lg border border-subtle bg-elevated p-1">
          <button type="button" id="gsc-mode-dots" class="${_modeBtnCls(viewMode === 'dots')}" onclick="setGlobalShotChartViewMode('dots')">Dots · Full Court</button>
          <button type="button" id="gsc-mode-heatmap" class="${_modeBtnCls(viewMode === 'heatmap')}" onclick="setGlobalShotChartViewMode('heatmap')">Heatmap · Half Court</button>
          <label id="gsc-zone-pct-wrap" class="items-center gap-1.5 px-2 text-xs font-semibold text-slate-300 cursor-pointer select-none" style="display:${viewMode === 'heatmap' ? 'inline-flex' : 'none'}">
            <input type="checkbox" id="gsc-zone-pct" class="accent-brand cursor-pointer" ${showZonePct ? 'checked' : ''} onchange="toggleGlobalShotChartZonePct(this.checked)">
            <span>Zone %</span>
          </label>
        </div>
      </div>

      <div id="gsc-summary-badges" class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs mt-2.5 tabular-nums text-zinc-400"></div>

      <div class="mt-2.5 pt-2.5 gap-2 ys-shared-filter-grid grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 border-t border-subtle/80">
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Year</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="gsc-year" onchange="onGlobalShotChartScopeChange(true)">
            <option value="">All Years</option>
            ${years.map(y => `<option value="${y}" ${globalScope.year === y ? 'selected' : ''}>${y}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Competition</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="gsc-comp" onchange="onGlobalShotChartScopeChange(true)">
            <option value="">All Competitions</option>
            ${compOptions.join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Level</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="gsc-level" onchange="onGlobalShotChartLevelChange()">
            <option value="">All Levels</option>
            ${BSM_LEVELS.map(lv => `<option value="${lv}" ${globalScope.level === lv ? 'selected' : ''}>${lv}</option>`).join('')}
          </select>
        </label>
        <label id="gsc-age-filter-wrap" class="flex flex-col gap-1.5" style="display:${globalScope.level === 'Club' ? '' : 'none'}">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Age Group</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="gsc-age" onchange="onGlobalShotChartScopeChange(true)">
            <option value="">All U8–U18</option>
            ${BSM_CLUB_AGES.map(a => `<option value="${a}" ${globalScope.ageGroup === a ? 'selected' : ''}>${a}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Gender</span>
          <select class="${UI_FIELD_CLS} h-9 rounded-[10px]" id="gsc-gender" onchange="onGlobalShotChartScopeChange(true)">
            <option value="">All Genders</option>
            <option value="Putra" ${globalScope.gender === 'Putra' ? 'selected' : ''}>Men</option>
            <option value="Putri" ${globalScope.gender === 'Putri' ? 'selected' : ''}>Women</option>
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

      <div class="mt-2.5 gap-2 ys-shared-filter-grid grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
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
    <div id="gsc-dots-container" style="${viewMode === 'dots' ? '' : 'display:none'}">
      <div class="sc-court-wrap mx-auto aspect-[28/15] h-auto">
        <svg class="sc-court-svg" viewBox="0 0 2800 1500" preserveAspectRatio="xMidYMid meet">
          <rect x="0" y="0" width="2800" height="1500" fill="#0f1115" />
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

    <div id="gsc-heatmap-container" style="${viewMode === 'heatmap' ? '' : 'display:none'}"></div>
    </section>
  </div>`;

  _bindShotChartInteractions();
  onGlobalShotChartScopeChange();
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
