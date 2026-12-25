import { state } from '../../shared/config/state.js';
import {
  filterMatchesByScope,
  aggregateTeamMatches,
  aggregatePlayerStats,
  fmtMinutesAvg,
  fmtPctStr,
} from '../../shared/utils/match-utils.js';
import {
  buildHalfCourtSvgMarkup,
  buildHexHeatmapMarkup,
  extractShotHalfCourtPoint,
} from '../stats/shot-heatmap.js';
import { iconCourt, iconFilter, iconSwap } from '../../shared/ui/icons.js';
import { UI_CARD_HEADER_CLS, UI_CARD_TITLE_CLS, UI_FIELD_CLS, UI_LABEL_CLS, uiBadge, uiEmptyState } from '../../shared/ui/ui.js';

const _CATEGORY_KEYS = new Set(['regular', 'friendly', 'playoff', 'tournament']);

const _h2h = {
  mode: 'teams',
  teamA: '',
  teamB: '',
  playerTeamA: '',
  playerTeamB: '',
  playerA: '',
  playerB: '',
  shotMode: 'dots', // 'dots' | 'heatmap'
};

let _cachedH2hShots = null;
let _cachedH2hShotsAt = 0;
let _h2hShotsLoading = false;
const H2H_SHOTS_CACHE_TTL_MS = 60_000;

function _esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
}

function _normName(str) {
  return String(str || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function _getActiveScope() {
  const s = state.gamesScope || {};
  const rawComp = s.competition || '';
  const isCat = _CATEGORY_KEYS.has(rawComp);
  return {
    year: s.year || '',
    competition: isCat ? '' : rawComp,
    category: isCat ? rawComp : '',
    level: s.level || '',
    ageGroup: s.ageGroup || '',
    gender: s.gender || '',
  };
}

function _num(v) {
  if (v == null || v === 'N/A' || v === '—' || v === '∞') return null;
  const n = parseFloat(String(v).replace('%', ''));
  return Number.isFinite(n) ? n : null;
}

const _SEG_BASE_CLS = 'h-7 cursor-pointer whitespace-nowrap rounded-[7px] border-0 px-2.5 text-xs font-bold transition-colors';
function _segBtnClass(isActive) {
  return `${_SEG_BASE_CLS} ${isActive ? 'active bg-brand text-white' : 'bg-transparent text-slate-400 hover:text-slate-200'}`;
}

function _cmpRow(label, valA, valB, { lowerBetter = false, neutral = false } = {}) {
  const a = _num(valA);
  const b = _num(valB);
  let winA = false;
  let winB = false;
  if (!neutral && a != null && b != null && a !== b) {
    winA = lowerBetter ? a < b : a > b;
    winB = lowerBetter ? b < a : b > a;
  }
  const clsA = winA ? 'font-bold text-emerald-400' : '';
  const clsB = winB ? 'font-bold text-emerald-400' : '';
  return `<tr>
    <td class="td-num text-center tabular-nums ${clsA}">${_esc(valA)}</td>
    <td class="text-center text-xs font-semibold text-slate-400">${_esc(label)}</td>
    <td class="td-num text-center tabular-nums ${clsB}">${_esc(valB)}</td>
  </tr>`;
}

function _fmtAstTo(p) {
  if (p.tov > 0) return (p.ast / p.tov).toFixed(2);
  if (p.ast > 0) return `${p.ast.toFixed(0)}:0`;
  return '—';
}

function _fmtRatePct(num, den) {
  if (!den || den <= 0) return '—';
  return `${((num / den) * 100).toFixed(1)}%`;
}

function _factorValue(stats, opponent, factor) {
  const { fgm = 0, fga = 0, pm3 = 0, fta = 0, tov = 0, orb = 0 } = stats || {};
  if (factor === 'efg') return fga > 0 ? `${((fgm + 0.5 * pm3) / fga * 100).toFixed(1)}%` : 'N/A';
  if (factor === 'tov') {
    const denom = fga + 0.44 * fta + tov;
    return denom > 0 ? `${(tov / denom * 100).toFixed(1)}%` : 'N/A';
  }
  if (factor === 'orb') {
    const oppDrb = opponent?.drb || 0;
    if (oppDrb > 0) return `${(orb / (orb + oppDrb) * 100).toFixed(1)}%`;
    const gp = stats?.gp || 0;
    return gp > 0 ? `${(orb / gp).toFixed(1)}` : 'N/A';
  }
  if (factor === 'ftr') return fga > 0 ? `${(fta / fga * 100).toFixed(1)}%` : 'N/A';
  return 'N/A';
}

function _renderTopPlayers(teamA, teamB, playersAgg) {
  const topFor = team => playersAgg
    .filter(p => p.team === team || p.teams?.includes(team))
    .sort((a, b) => b.effPg - a.effPg || b.ppg - a.ppg || a.name.localeCompare(b.name))
    .slice(0, 5);
  const topA = topFor(teamA);
  const topB = topFor(teamB);
  const playerCell = p => p
    ? `<div class="truncate font-semibold" title="${_esc(p.name)}">${_esc(p.name)}</div><div class="text-[11px] text-slate-400">${p.gp} GP</div>`
    : '—';
  const statCell = (p, key, digits = 1) => p ? Number(p[key] || 0).toFixed(digits) : '—';
  const pctCell = (p, made, attempted) => p ? fmtPctStr(p[made], p[attempted]) : '—';
  const metricCell = (p, peer, key, formatter, lowerBetter = false) => {
    if (!p) return '<td class="td-num text-center tabular-nums">—</td>';
    const value = Number(p[key]);
    const peerValue = peer ? Number(peer[key]) : null;
    const better = Number.isFinite(value) && Number.isFinite(peerValue) && value !== peerValue
      && (lowerBetter ? value < peerValue : value > peerValue);
    return `<td class="td-num text-center tabular-nums ${better ? 'font-bold text-emerald-400' : ''}">${formatter(p)}</td>`;
  };
  const rankCell = rank => `<td class="td-num text-center font-bold tabular-nums text-slate-400">${rank}</td>`;
  const renderTeamTable = (team, players, peers) => `<div class="min-w-0">
    <div class="mb-2 ml-0.5 text-xs font-bold text-slate-400">${_esc(team)}</div>
    <div class="overflow-x-auto rounded-[10px] border border-border-subtle bg-surface"><table class="w-full table-fixed text-xs"><colgroup><col class="w-[30px]"><col class="w-[32%]"><col span="5" class="w-auto"></colgroup><thead><tr>
      <th class="text-center">#</th><th>Player</th><th class="text-center">PTS/G</th><th class="text-center">REB/G</th><th class="text-center">AST/G</th><th class="text-center">FG%</th><th class="text-center">EFF/G</th>
    </tr></thead><tbody>${players.map((p, i) => `<tr>
      ${rankCell(i + 1)}<td>${playerCell(p)}</td>${metricCell(p, peers[i], 'ppg', q => statCell(q, 'ppg'))}${metricCell(p, peers[i], 'rpg', q => statCell(q, 'rpg'))}${metricCell(p, peers[i], 'apg', q => statCell(q, 'apg'))}${metricCell(p, peers[i], 'fgPctVal', q => pctCell(q, 'fgm', 'fga'))}${metricCell(p, peers[i], 'effPg', q => statCell(q, 'effPg'))}
    </tr>`).join('') || '<tr><td colspan="7" class="td-muted text-center">No player stats in scope</td></tr>'}</tbody></table></div>
  </div>`;
  return `<div class="mb-5 rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5 shadow-sm">
    <div class="${UI_CARD_HEADER_CLS}"><span class="${UI_CARD_TITLE_CLS}">Top 5 Players</span></div>
    <div class="grid grid-cols-1 gap-5 lg:grid-cols-2">${renderTeamTable(teamA, topA, topB)}${renderTeamTable(teamB, topB, topA)}</div>
  </div>`;
}

function _renderTeamHistoryCard(teamName, views) {
  const sorted = [...views].sort((a, b) => new Date(b.m.date || 0) - new Date(a.m.date || 0));
  return `
    <div class="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5 shadow-sm">
      <div class="${UI_CARD_HEADER_CLS}">
        <span class="${UI_CARD_TITLE_CLS}">Match History — ${_esc(teamName)} (${sorted.length})</span>
        <span class="text-xs text-slate-400">Click row for Box Score</span>
      </div>
      ${sorted.length ? `
        <div class="overflow-x-auto rounded-[10px] border border-border-subtle bg-surface"><table>
          <thead><tr><th>Date</th><th>Opponent</th><th>Score</th><th class="text-center">Result</th></tr></thead>
          <tbody>
            ${sorted.map(v => {
              const hasScore = v.myScore != null && v.oppScore != null;
              let resLabel = '—';
              let resTone = 'neutral';
              if (hasScore) {
                if (v.myScore > v.oppScore) {
                  resLabel = 'W';
                  resTone = 'success';
                } else if (v.myScore < v.oppScore) {
                  resLabel = 'L';
                  resTone = 'danger';
                } else {
                  resLabel = 'D';
                }
              }
              return `<tr class="cursor-pointer transition-colors hover:bg-brand/10" onclick="openBoxScore('${_esc(v.m.id)}')">
                <td class="whitespace-nowrap">${v.m.date ? _esc(v.m.date.split('T')[0]) : '—'}</td>
                <td>${_esc(v.oppLabel)}</td>
                <td class="whitespace-nowrap font-bold tabular-nums">${v.myScore ?? '—'}–${v.oppScore ?? '—'}</td>
                <td class="text-center">${uiBadge(resLabel, { tone: resTone })}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table></div>` : uiEmptyState({ title: 'No matches in scope', className: 'p-5' })}
    </div>`;
}

function _renderTapeBanner(teamA, aggA, teamB, aggB, direct) {
  let winsA = 0;
  let winsB = 0;
  for (const m of direct) {
    const hs = m.home_score;
    const as = m.away_score;
    if (hs == null || as == null || hs === as) continue;
    const winner = hs > as ? m.home_team : m.opponent;
    if (winner === teamA) winsA++;
    else if (winner === teamB) winsB++;
  }
  const netA = aggA.adv.netRtg;
  const netB = aggB.adv.netRtg;
  const seriesLabel = direct.length ? `${winsA} – ${winsB}` : 'No Meetings';
  const seriesSub = direct.length
    ? `${direct.length} direct ${direct.length === 1 ? 'meeting' : 'meetings'}`
    : 'Not yet played in scope';

  return `
    <section class="mb-5 grid grid-cols-1 items-center gap-4 rounded-2xl border border-border-subtle bg-gradient-to-br from-brand/15 via-surface to-emerald-500/12 p-4 text-center sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:p-5 sm:text-left">
      <div class="min-w-0">
        <div class="text-[11px] font-bold uppercase tracking-[0.06em] text-brand-light">Team A</div>
        <div class="truncate text-lg font-extrabold text-white">${_esc(teamA)}</div>
        <div class="mt-1.5 flex flex-wrap justify-center gap-2.5 text-xs text-slate-300 sm:justify-start">
          <span><strong class="tabular-nums">${aggA.wins}–${aggA.losses}</strong> W–L</span>
          <span>Net Rtg <strong class="tabular-nums">${_esc(netA)}</strong></span>
        </div>
      </div>
      <div class="rounded-xl border border-border-subtle bg-elevated/80 px-4.5 py-2 text-center">
        <div class="text-[10px] font-extrabold uppercase tracking-[0.08em] text-slate-400">Tale of the Tape</div>
        <div class="mt-0.5 text-[22px] font-black tabular-nums text-white">${seriesLabel}</div>
        <div class="text-[11px] text-slate-400">${seriesSub}</div>
      </div>
      <div class="min-w-0 sm:text-right">
        <div class="text-[11px] font-bold uppercase tracking-[0.06em] text-emerald-400">Team B</div>
        <div class="truncate text-lg font-extrabold text-white">${_esc(teamB)}</div>
        <div class="mt-1.5 flex flex-wrap justify-center gap-2.5 text-xs text-slate-300 sm:justify-end">
          <span>Net Rtg <strong class="tabular-nums">${_esc(netB)}</strong></span>
          <span><strong class="tabular-nums">${aggB.wins}–${aggB.losses}</strong> W–L</span>
        </div>
      </div>
    </section>`;
}

function _renderTeamComparison(ctx, scoped) {
  const teamSet = new Set();
  for (const m of scoped) {
    if (m.home_team) teamSet.add(m.home_team);
    if (m.opponent) teamSet.add(m.opponent);
  }
  const teams = [...teamSet].sort((a, b) => a.localeCompare(b));

  if (_h2h.teamA && !teamSet.has(_h2h.teamA)) _h2h.teamA = '';
  if (_h2h.teamB && !teamSet.has(_h2h.teamB)) _h2h.teamB = '';

  const selectorsHtml = `
    <section class="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
      <div class="grid grid-cols-1 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <div>
          <label class="${UI_LABEL_CLS}">Team A</label>
          <select class="${UI_FIELD_CLS}" onchange="setH2hField('teamA', this.value)">
            <option value="">— Select Team A —</option>
            ${teams.map(t => `<option value="${_esc(t)}" ${_h2h.teamA === t ? 'selected' : ''}>${_esc(t)}</option>`).join('')}
          </select>
        </div>
        <div class="flex flex-row items-center justify-center gap-1 py-0 sm:flex-col sm:pb-0.5">
          <button type="button" class="inline-flex h-[34px] w-[34px] cursor-pointer items-center justify-center rounded-full border border-border-subtle bg-elevated text-slate-200 transition-colors hover:border-brand hover:bg-brand/20 hover:text-white" title="Swap Team A and Team B" aria-label="Swap Team A and Team B" onclick="swapH2hTeams()">${iconSwap(15)}</button>
        </div>
        <div>
          <label class="${UI_LABEL_CLS}">Team B</label>
          <select class="${UI_FIELD_CLS}" onchange="setH2hField('teamB', this.value)">
            <option value="">— Select Team B —</option>
            ${teams.map(t => `<option value="${_esc(t)}" ${_h2h.teamB === t ? 'selected' : ''}>${_esc(t)}</option>`).join('')}
          </select>
        </div>
      </div>
    </section>`;

  if (!_h2h.teamA || !_h2h.teamB) {
    return selectorsHtml + uiEmptyState({
      icon: iconSwap(22),
      title: 'Select Team A & Team B',
      description: 'Choose two teams above to compare Ratings, Four Factors, and Match History.',
      className: 'rounded-2xl border border-border-subtle bg-surface',
    });
  }

  const mA = scoped.filter(m => m.home_team === _h2h.teamA || m.opponent === _h2h.teamA);
  const mB = scoped.filter(m => m.home_team === _h2h.teamB || m.opponent === _h2h.teamB);
  const aggOpts = {
    gsMap: ctx.gsMap,
    defaultTeamName: ctx.defaultTeamName,
    rosters: ctx.rosters,
    pmsMap: ctx.pmsMap,
  };
  const aggA = aggregateTeamMatches(mA, _h2h.teamA, aggOpts);
  const aggB = aggregateTeamMatches(mB, _h2h.teamB, aggOpts);
  const playersAgg = aggregatePlayerStats(scoped, {
    gsMap: ctx.gsMap,
    players: ctx.players,
    rosters: ctx.rosters,
    pmsMap: ctx.pmsMap,
    defaultTeamName: ctx.defaultTeamName,
  });

  const pctOrNa = v => (v === 'N/A' ? 'N/A' : `${v}%`);
  const direct = scoped
    .filter(m =>
      (m.home_team === _h2h.teamA && m.opponent === _h2h.teamB)
      || (m.home_team === _h2h.teamB && m.opponent === _h2h.teamA))
    .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

  const directHtml = direct.length ? `
    <div class="mb-5 rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5 shadow-sm">
      <div class="${UI_CARD_HEADER_CLS}">
        <span class="${UI_CARD_TITLE_CLS}">Direct Head-to-Head (${direct.length})</span>
        <span class="text-xs text-slate-400">Click a match to open Box Score</span>
      </div>
      <div class="overflow-x-auto rounded-[10px] border border-border-subtle bg-surface"><table>
        <thead><tr><th>Date</th><th>Competition</th><th>Matchup</th><th>Score</th><th>Winner</th></tr></thead>
        <tbody>
          ${direct.map(m => {
            const hs = m.home_score;
            const as = m.away_score;
            const winner = hs != null && as != null
              ? (hs > as ? m.home_team : as > hs ? m.opponent : 'Draw')
              : '—';
            return `<tr class="cursor-pointer transition-colors hover:bg-brand/10" onclick="openBoxScore('${_esc(m.id)}')">
              <td class="whitespace-nowrap">${m.date ? _esc(m.date.split('T')[0]) : '—'}</td>
              <td class="td-muted">${_esc(m.competition || '—')}</td>
              <td class="font-semibold">${_esc(m.home_team || '—')} vs ${_esc(m.opponent || '—')}</td>
              <td class="font-bold tabular-nums">${hs ?? '—'}–${as ?? '—'}</td>
              <td>${uiBadge(winner, { tone: winner === _h2h.teamA ? 'brand' : winner === _h2h.teamB ? 'success' : 'neutral' })}</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table></div>
    </div>` : '';

  return selectorsHtml + _renderTapeBanner(_h2h.teamA, aggA, _h2h.teamB, aggB, direct) + `
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5">
      <div class="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5 shadow-sm">
        <div class="${UI_CARD_HEADER_CLS}"><span class="${UI_CARD_TITLE_CLS}">Ratings &amp; Scoring</span></div>
        <div class="overflow-x-auto rounded-[10px] border border-border-subtle bg-surface"><table>
          <thead><tr>
            <th class="w-[34%] text-center">${_esc(_h2h.teamA)}</th>
            <th class="w-[32%] text-center">Metric</th>
            <th class="w-[34%] text-center">${_esc(_h2h.teamB)}</th>
          </tr></thead>
          <tbody>
            ${_cmpRow('GP', aggA.gp, aggB.gp, { neutral: true })}
            ${_cmpRow('W–L', `${aggA.wins}–${aggA.losses}`, `${aggB.wins}–${aggB.losses}`, { neutral: true })}
            ${_cmpRow('PPG', aggA.ppg, aggB.ppg)}
            ${_cmpRow('Opp PPG', aggA.oppPpg, aggB.oppPpg, { lowerBetter: true })}
            ${_cmpRow('Off Rating', aggA.adv.offRtg, aggB.adv.offRtg)}
            ${_cmpRow('Def Rating', aggA.adv.defRtg, aggB.adv.defRtg, { lowerBetter: true })}
            ${_cmpRow('Net Rating', aggA.adv.netRtg, aggB.adv.netRtg)}
            ${_cmpRow('Pace', aggA.adv.pace, aggB.adv.pace, { neutral: true })}
          </tbody>
        </table></div>
      </div>

      <div class="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5 shadow-sm">
        <div class="${UI_CARD_HEADER_CLS}"><span class="${UI_CARD_TITLE_CLS}">Four Factors</span></div>
        <div class="overflow-x-auto rounded-[10px] border border-border-subtle bg-surface"><table>
          <thead><tr>
            <th class="w-[34%] text-center">${_esc(_h2h.teamA)}</th>
            <th class="w-[32%] text-center">Factor</th>
            <th class="w-[34%] text-center">${_esc(_h2h.teamB)}</th>
          </tr></thead>
          <tbody>
            ${_cmpRow('eFG%', _factorValue(aggA.ts, aggA.os, 'efg'), _factorValue(aggB.ts, aggB.os, 'efg'))}
            ${_cmpRow('TOV%', _factorValue(aggA.ts, aggA.os, 'tov'), _factorValue(aggB.ts, aggB.os, 'tov'), { lowerBetter: true })}
            ${_cmpRow('ORB%', _factorValue(aggA.ts, aggA.os, 'orb'), _factorValue(aggB.ts, aggB.os, 'orb'))}
            ${_cmpRow('FTR', _factorValue(aggA.ts, aggA.os, 'ftr'), _factorValue(aggB.ts, aggB.os, 'ftr'))}
            ${_cmpRow('Opp eFG%', pctOrNa(aggA.advOpp.efgPct), pctOrNa(aggB.advOpp.efgPct), { lowerBetter: true })}
            ${_cmpRow('Opp TOV%', pctOrNa(aggA.advOpp.tovPct), pctOrNa(aggB.advOpp.tovPct))}
            ${_cmpRow('DRB%', pctOrNa(aggA.drbPct), pctOrNa(aggB.drbPct))}
            ${_cmpRow('Opp FT Rate', aggA.advOpp.ftRate, aggB.advOpp.ftRate, { lowerBetter: true })}
          </tbody>
        </table></div>
      </div>
    </div>

    ${_renderTopPlayers(_h2h.teamA, _h2h.teamB, playersAgg)}

    ${directHtml}

    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
      ${_renderTeamHistoryCard(_h2h.teamA, aggA.views)}
      ${_renderTeamHistoryCard(_h2h.teamB, aggB.views)}
    </div>`;
}

function _getCachedShots(ctx) {
  if (Array.isArray(ctx?.matchShots)) return ctx.matchShots;
  if (_cachedH2hShots && Date.now() - _cachedH2hShotsAt < H2H_SHOTS_CACHE_TTL_MS) {
    return _cachedH2hShots;
  }
  return null;
}

function _ensureH2hShotsLoaded() {
  if (typeof txGetAll !== 'function') return;
  if (_h2hShotsLoading) return;
  if (_cachedH2hShots && Date.now() - _cachedH2hShotsAt < H2H_SHOTS_CACHE_TTL_MS) return;
  _h2hShotsLoading = true;
  const loader = (typeof window !== 'undefined' && typeof window.ensureMatchShotsLoaded === 'function')
    ? window.ensureMatchShotsLoaded().catch(() => false)
    : Promise.resolve();
  loader.then(() => txGetAll('match_shots'))
    .then(rows => {
      _cachedH2hShots = Array.isArray(rows) ? rows : [];
      _cachedH2hShotsAt = Date.now();
    })
    .catch(() => {
      _cachedH2hShots = [];
      _cachedH2hShotsAt = Date.now();
    })
    .finally(() => {
      _h2hShotsLoading = false;
      const container = document.getElementById('games-tab-content');
      if (container && window._gamesCtx && _h2h.mode === 'players' && _h2h.playerA && _h2h.playerB) {
        container.innerHTML = renderHeadToHeadTab(window._gamesCtx);
      }
    });
}

function _filterEventShotsForScope(allShots, scoped, gsMap) {
  const scopedMatchIds = new Set(scoped.map(m => String(m.id)));
  const scopedGsIds = new Set(
    scoped.map(m => {
      const gs = gsMap?.[m.id];
      if (gs?.gs_match_id) return String(gs.gs_match_id);
      const hit = String(m.notes || '').match(/\[gs_match_id:([^\]]+)\]/i);
      return hit ? hit[1] : '';
    }).filter(Boolean),
  );
  return allShots.filter(s =>
    scopedGsIds.has(String(s.gs_match_id || '')) || scopedMatchIds.has(String(s.match_id || s.matchId || '')),
  );
}

function _shotsForPlayer(eventShots, player) {
  const targetTeam = _normName(player.team);
  const targetName = _normName(player.name);
  const targetNo = player.number != null ? String(player.number).trim() : '';
  return eventShots.filter(s => {
    const st = _normName(s.team_name);
    if (st && targetTeam && st !== targetTeam && !st.includes(targetTeam) && !targetTeam.includes(st)) return false;
    if (targetNo && s.player_number != null && String(s.player_number).trim() === targetNo) return true;
    return _normName(s.player_name) === targetName;
  });
}

function _renderSinglePlayerCourt(player, shots, eventShots, infoId) {
  if (!shots.length) {
    return `<div class="min-w-0">
      <div class="mb-2 flex items-center justify-between">
        <span class="text-[13px] font-bold text-white">${_esc(player.name)}</span>
        <span class="text-[11px] text-slate-400">0 shots</span>
      </div>
      <div class="rounded-xl border border-border-subtle bg-elevated px-4 py-7 text-center text-xs text-slate-400">
        No shot coordinates recorded in this scope.
      </div>
    </div>`;
  }

  const made = shots.filter(s => s.made).length;
  const fgPct = ((made / shots.length) * 100).toFixed(1);

  if (_h2h.shotMode === 'heatmap') {
    return `<div class="min-w-0">
      <div class="mb-2 flex items-center justify-between">
        <span class="text-[13px] font-bold text-white">${_esc(player.name)}</span>
        <span class="text-xs font-bold tabular-nums text-emerald-400">${made}/${shots.length} FG (${fgPct}%)</span>
      </div>
      <div class="rounded-xl border border-border-subtle bg-elevated p-2.5">
        ${buildHexHeatmapMarkup({
          shots,
          baselineShots: eventShots,
          infoElementId: infoId,
          maxWidth: '380px',
          showZonePct: true,
          showInfoText: true,
        })}
      </div>
    </div>`;
  }

  const dots = shots.map(extractShotHalfCourtPoint).filter(Boolean).map(p => {
    const fill = p.made ? '#10b981' : '#f43f5e';
    return `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="26" fill="${fill}" fill-opacity="0.92" stroke="#0b1120" stroke-width="6"/>`;
  }).join('');

  return `<div class="min-w-0">
    <div class="mb-2 flex items-center justify-between">
      <span class="text-[13px] font-bold text-white">${_esc(player.name)}</span>
      <span class="text-xs font-bold tabular-nums text-emerald-400">${made}/${shots.length} FG (${fgPct}%)</span>
    </div>
    <div class="rounded-xl border border-border-subtle bg-elevated p-2.5">
      <div class="mx-auto w-full max-w-[380px] overflow-hidden rounded-[10px] border border-border-subtle bg-elevated">
        ${buildHalfCourtSvgMarkup({ shotDotsMarkup: dots, svgStyle: 'width:100%;height:auto;display:block' })}
      </div>
      <div class="mt-2 flex justify-center gap-4 text-[11px] font-bold text-slate-400">
        <span class="inline-flex items-center gap-1.5"><span class="inline-block h-2 w-2 rounded-full bg-emerald-500"></span>MADE (${made})</span>
        <span class="inline-flex items-center gap-1.5"><span class="inline-block h-2 w-2 rounded-full bg-rose-500"></span>MISSED (${shots.length - made})</span>
      </div>
    </div>
  </div>`;
}

function _renderShotComparisonCard(ctx, scoped, pA, pB) {
  const allShots = _getCachedShots(ctx);
  if (!allShots) {
    _ensureH2hShotsLoaded();
  }
  const eventShots = allShots ? _filterEventShotsForScope(allShots, scoped, ctx.gsMap) : [];
  const shotsA = allShots ? _shotsForPlayer(eventShots, pA) : [];
  const shotsB = allShots ? _shotsForPlayer(eventShots, pB) : [];

  return `
    <div class="mt-4 rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5 shadow-sm">
      <div class="${UI_CARD_HEADER_CLS} flex-wrap gap-2.5">
        <span class="${UI_CARD_TITLE_CLS}">Shot Location Comparison</span>
        <div class="inline-flex h-9 items-center gap-0.5 rounded-[10px] border border-border-subtle bg-elevated/85 p-0.5" role="group" aria-label="Shot Map Mode">
          <button type="button" class="${_segBtnClass(_h2h.shotMode === 'dots')}" onclick="setH2hField('shotMode', 'dots')">Dots</button>
          <button type="button" class="${_segBtnClass(_h2h.shotMode === 'heatmap')}" onclick="setH2hField('shotMode', 'heatmap')">Heatmap + %</button>
        </div>
      </div>
      ${!allShots ? `
        <div class="p-6 text-center text-[13px] text-slate-400">Loading shot locations…</div>
      ` : `
        <div class="grid grid-cols-1 gap-5 lg:grid-cols-2">
          ${_renderSinglePlayerCourt(pA, shotsA, eventShots, 'h2h-shot-info-a')}
          ${_renderSinglePlayerCourt(pB, shotsB, eventShots, 'h2h-shot-info-b')}
        </div>
      `}
    </div>`;
}

function _playerHeaderHtml(p) {
  const nameHtml = p.id
    ? `<button type="button" onclick="openH2hPlayer('${_esc(p.id)}')" class="cursor-pointer border-0 bg-transparent p-0 font-bold text-brand-light underline decoration-brand-light/35 underline-offset-[3px]">${_esc(p.name)}</button>`
    : `<span>${_esc(p.name)}</span>`;
  return `${nameHtml}<div class="text-[11px] font-normal text-slate-400">${_esc(p.team || '')}</div>`;
}

function _renderPlayerComparison(ctx, scoped) {
  const teamSet = new Set();
  for (const m of scoped) {
    if (m.home_team) teamSet.add(m.home_team);
    if (m.opponent) teamSet.add(m.opponent);
  }
  const teams = [...teamSet].sort((a, b) => a.localeCompare(b));

  if (_h2h.playerTeamA && !teamSet.has(_h2h.playerTeamA)) _h2h.playerTeamA = '';
  if (_h2h.playerTeamB && !teamSet.has(_h2h.playerTeamB)) _h2h.playerTeamB = '';

  const playersAgg = aggregatePlayerStats(scoped, {
    gsMap: ctx.gsMap,
    players: ctx.players,
    rosters: ctx.rosters,
    pmsMap: ctx.pmsMap,
    defaultTeamName: ctx.defaultTeamName,
  }).sort((a, b) => a.name.localeCompare(b.name) || (a.team || '').localeCompare(b.team || ''));

  const filterByTeam = team => (
    team
      ? playersAgg.filter(p => p.team === team || p.teams?.includes(team))
      : playersAgg
  );
  const playersA = filterByTeam(_h2h.playerTeamA);
  const playersB = filterByTeam(_h2h.playerTeamB);

  const byKey = new Map(playersAgg.map(p => [p.key, p]));
  if (_h2h.playerA && !playersA.some(p => p.key === _h2h.playerA)) _h2h.playerA = '';
  if (_h2h.playerB && !playersB.some(p => p.key === _h2h.playerB)) _h2h.playerB = '';

  const optLabel = p => `${p.name}${p.team ? ` (${p.team})` : ''} — ${p.gp} GP`;

  const selectorsHtml = `
    <section class="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
      <div class="grid grid-cols-1 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <div>
          <label class="${UI_LABEL_CLS}">Team A</label>
          <select class="${UI_FIELD_CLS} mb-2" onchange="setH2hField('playerTeamA', this.value)">
            <option value="">All Teams</option>
            ${teams.map(t => `<option value="${_esc(t)}" ${_h2h.playerTeamA === t ? 'selected' : ''}>${_esc(t)}</option>`).join('')}
          </select>
          <label class="${UI_LABEL_CLS} !mb-1">Player A</label>
          <select class="${UI_FIELD_CLS}" onchange="setH2hField('playerA', this.value)">
            <option value="">— Select Player A —</option>
            ${playersA.map(p => `<option value="${_esc(p.key)}" ${_h2h.playerA === p.key ? 'selected' : ''}>${_esc(optLabel(p))}</option>`).join('')}
          </select>
        </div>
        <div class="flex flex-row items-center justify-center gap-1 py-0 text-[13px] font-extrabold text-slate-400 sm:flex-col sm:pb-2.5">VS</div>
        <div>
          <label class="${UI_LABEL_CLS}">Team B</label>
          <select class="${UI_FIELD_CLS} mb-2" onchange="setH2hField('playerTeamB', this.value)">
            <option value="">All Teams</option>
            ${teams.map(t => `<option value="${_esc(t)}" ${_h2h.playerTeamB === t ? 'selected' : ''}>${_esc(t)}</option>`).join('')}
          </select>
          <label class="${UI_LABEL_CLS} !mb-1">Player B</label>
          <select class="${UI_FIELD_CLS}" onchange="setH2hField('playerB', this.value)">
            <option value="">— Select Player B —</option>
            ${playersB.map(p => `<option value="${_esc(p.key)}" ${_h2h.playerB === p.key ? 'selected' : ''}>${_esc(optLabel(p))}</option>`).join('')}
          </select>
        </div>
      </div>
    </section>`;

  const pA = byKey.get(_h2h.playerA);
  const pB = byKey.get(_h2h.playerB);

  if (!pA || !pB) {
    return selectorsHtml + uiEmptyState({
      icon: iconCourt(22),
      title: 'Select Player A & Player B',
      description: playersAgg.length ? 'Choose any two players in scope (same or different teams) to compare side by side.' : 'No player stats found in the selected filter scope.',
      className: 'rounded-2xl border border-border-subtle bg-surface',
    });
  }

  const avg = v => v.toFixed(1);
  return selectorsHtml + `
    <div class="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5 shadow-sm">
      <div class="${UI_CARD_HEADER_CLS}"><span class="${UI_CARD_TITLE_CLS}">Player Scouting Comparison</span></div>
      <div class="overflow-x-auto rounded-[10px] border border-border-subtle bg-surface"><table>
        <thead><tr>
          <th class="w-[35%] text-center">${_playerHeaderHtml(pA)}</th>
          <th class="w-[30%] text-center">Stat (Per Game)</th>
          <th class="w-[35%] text-center">${_playerHeaderHtml(pB)}</th>
        </tr></thead>
        <tbody>
          ${_cmpRow('GP', pA.gp, pB.gp, { neutral: true })}
          ${_cmpRow('MIN', fmtMinutesAvg(pA.minsSum, pA.minsGp), fmtMinutesAvg(pB.minsSum, pB.minsGp), { neutral: true })}
          ${_cmpRow('PPG', avg(pA.ppg), avg(pB.ppg))}
          ${_cmpRow('RPG', avg(pA.rpg), avg(pB.rpg))}
          ${_cmpRow('APG', avg(pA.apg), avg(pB.apg))}
          ${_cmpRow('SPG', avg(pA.spg), avg(pB.spg))}
          ${_cmpRow('BPG', avg(pA.bpg), avg(pB.bpg))}
          ${_cmpRow('Stocks/G', avg(pA.stocksPg), avg(pB.stocksPg))}
          ${_cmpRow('TOV', avg(pA.tovPg), avg(pB.tovPg), { lowerBetter: true })}
          ${_cmpRow('AST/TO', _fmtAstTo(pA), _fmtAstTo(pB))}
          ${_cmpRow('PF', avg(pA.pfPg), avg(pB.pfPg), { lowerBetter: true })}
          ${_cmpRow('FG%', fmtPctStr(pA.fgm, pA.fga), fmtPctStr(pB.fgm, pB.fga))}
          ${_cmpRow('3PT%', fmtPctStr(pA.pm3, pA.pa3), fmtPctStr(pB.pm3, pB.pa3))}
          ${_cmpRow('FT%', fmtPctStr(pA.ftm, pA.fta), fmtPctStr(pB.ftm, pB.fta))}
          ${_cmpRow('3PAr', _fmtRatePct(pA.pa3, pA.fga), _fmtRatePct(pB.pa3, pB.fga), { neutral: true })}
          ${_cmpRow('FTr', _fmtRatePct(pA.fta, pA.fga), _fmtRatePct(pB.fta, pB.fga), { neutral: true })}
          ${_cmpRow('eFG%', pA.efgPctVal != null ? pA.efgPctVal.toFixed(1) + '%' : '—', pB.efgPctVal != null ? pB.efgPctVal.toFixed(1) + '%' : '—')}
          ${_cmpRow('TS%', pA.tsPctVal != null ? pA.tsPctVal.toFixed(1) + '%' : '—', pB.tsPctVal != null ? pB.tsPctVal.toFixed(1) + '%' : '—')}
          ${_cmpRow('EFF', avg(pA.effPg), avg(pB.effPg))}
        </tbody>
      </table></div>
    </div>` + _renderShotComparisonCard(ctx, scoped, pA, pB);
}

function _hasActiveScope() {
  const s = state.gamesScope || {};
  return Boolean(s.year || s.competition || s.level || s.ageGroup || s.gender);
}

function _renderScopePromptCard(helperText) {
  return uiEmptyState({
    icon: iconFilter(24),
    title: 'Select a Competition or Filter Above',
    description: helperText,
    className: 'rounded-2xl border border-border-subtle bg-surface',
  });
}

export function renderHeadToHeadTab(ctx) {
  if (!_hasActiveScope()) {
    return _renderScopePromptCard('Choose a competition, year, level, or gender to compare teams or players.');
  }

  const { completed, metaByMatch } = ctx;
  const scoped = filterMatchesByScope(completed, metaByMatch, _getActiveScope());

  const headerBar = `
    <section class="rounded-b-2xl border border-border-subtle bg-card px-4 py-3.5 sm:px-5">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="inline-flex h-9 items-center gap-0.5 rounded-[10px] border border-border-subtle bg-elevated/85 p-0.5" role="group" aria-label="Comparison Mode">
          <button type="button" class="${_segBtnClass(_h2h.mode === 'teams')}" onclick="setH2hField('mode', 'teams')">Compare Teams</button>
          <button type="button" class="${_segBtnClass(_h2h.mode === 'players')}" onclick="setH2hField('mode', 'players')">Compare Players</button>
        </div>
        <span class="text-xs text-slate-400">${scoped.length} completed matches in scope</span>
      </div>
    </section>`;

  return headerBar + (_h2h.mode === 'players' ? _renderPlayerComparison(ctx, scoped) : _renderTeamComparison(ctx, scoped));
}

export function swapH2hTeams() {
  const prevA = _h2h.teamA;
  _h2h.teamA = _h2h.teamB;
  _h2h.teamB = prevA;
  const container = document.getElementById('games-tab-content');
  if (container && window._gamesCtx) {
    container.innerHTML = renderHeadToHeadTab(window._gamesCtx);
  }
}

export function setH2hField(field, value) {
  _h2h[field] = value;
  if (field === 'mode' && value === 'players') {
    if (_h2h.teamA) _h2h.playerTeamA = _h2h.teamA;
    if (_h2h.teamB) _h2h.playerTeamB = _h2h.teamB;
  }
  const container = document.getElementById('games-tab-content');
  if (container && window._gamesCtx) {
    container.innerHTML = renderHeadToHeadTab(window._gamesCtx);
  }
}

export async function openH2hPlayer(playerId) {
  if (!playerId) return;
  if (typeof window.showPlayerStats !== 'function') {
    await import('../players/directory/index.js');
  }
  if (typeof window.showPlayerStats === 'function') {
    await window.showPlayerStats(playerId);
  }
}

Object.assign(window, { setH2hField, swapH2hTeams, openH2hPlayer });
