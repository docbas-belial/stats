import { state } from '../../config/state.js';
import {
  filterMatchesByScope,
  aggregateTeamMatches,
  aggregatePlayerStats,
  fmtMinutesAvg,
  fmtPctStr,
} from '../../core/match-utils.js';
import {
  buildHalfCourtSvgMarkup,
  buildHexHeatmapMarkup,
  extractShotHalfCourtPoint,
} from '../../services/shot-heatmap.js';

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

function _cmpRow(label, valA, valB, { lowerBetter = false, neutral = false } = {}) {
  const a = _num(valA);
  const b = _num(valB);
  let winA = false;
  let winB = false;
  if (!neutral && a != null && b != null && a !== b) {
    winA = lowerBetter ? a < b : a > b;
    winB = lowerBetter ? b < a : b > a;
  }
  const styleA = winA ? 'font-weight:700;color:var(--accent-success)' : '';
  const styleB = winB ? 'font-weight:700;color:var(--accent-success)' : '';
  return `<tr>
    <td class="td-num" style="text-align:center;${styleA}">${_esc(valA)}</td>
    <td style="text-align:center;color:var(--text-muted);font-size:12px;font-weight:600">${_esc(label)}</td>
    <td class="td-num" style="text-align:center;${styleB}">${_esc(valB)}</td>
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
    ? `<div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${_esc(p.name)}">${_esc(p.name)}</div><div style="font-size:11px;color:var(--text-muted)">${p.gp} GP</div>`
    : '—';
  const statCell = (p, key, digits = 1) => p ? Number(p[key] || 0).toFixed(digits) : '—';
  const pctCell = (p, made, attempted) => p ? fmtPctStr(p[made], p[attempted]) : '—';
  const metricCell = (p, peer, key, formatter, lowerBetter = false) => {
    if (!p) return '<td class="td-num" style="text-align:center">—</td>';
    const value = Number(p[key]);
    const peerValue = peer ? Number(peer[key]) : null;
    const better = Number.isFinite(value) && Number.isFinite(peerValue) && value !== peerValue
      && (lowerBetter ? value < peerValue : value > peerValue);
    return `<td class="td-num" style="text-align:center;${better ? 'font-weight:700;color:var(--accent-success)' : ''}">${formatter(p)}</td>`;
  };
  const rankCell = rank => `<td class="td-num" style="text-align:center;font-weight:700;color:var(--text-muted)">${rank}</td>`;
  const renderTeamTable = (team, players, peers) => `<div style="min-width:0">
    <div style="font-size:12px;font-weight:700;color:var(--text-muted);margin:0 0 8px 2px">${_esc(team)}</div>
    <div class="tbl-wrap"><table style="table-layout:fixed;font-size:12px"><colgroup><col style="width:30px"><col style="width:32%"><col span="5" style="width:auto"></colgroup><thead><tr>
      <th style="text-align:center">#</th><th>Player</th><th style="text-align:center">PTS/G</th><th style="text-align:center">REB/G</th><th style="text-align:center">AST/G</th><th style="text-align:center">FG%</th><th style="text-align:center">EFF/G</th>
    </tr></thead><tbody>${players.map((p, i) => `<tr>
      ${rankCell(i + 1)}<td>${playerCell(p)}</td>${metricCell(p, peers[i], 'ppg', q => statCell(q, 'ppg'))}${metricCell(p, peers[i], 'rpg', q => statCell(q, 'rpg'))}${metricCell(p, peers[i], 'apg', q => statCell(q, 'apg'))}${metricCell(p, peers[i], 'fgPctVal', q => pctCell(q, 'fgm', 'fga'))}${metricCell(p, peers[i], 'effPg', q => statCell(q, 'effPg'))}
    </tr>`).join('') || '<tr><td colspan="7" class="td-muted" style="text-align:center">No player stats in scope</td></tr>'}</tbody></table></div>
  </div>`;
  return `<div class="card" style="margin-bottom:16px">
    <div class="card-header"><span class="card-title">Top 5 Players</span></div>
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">${renderTeamTable(teamA, topA, topB)}${renderTeamTable(teamB, topB, topA)}</div>
  </div>`;
}

function _renderTeamHistoryCard(teamName, views) {
  const sorted = [...views].sort((a, b) => new Date(b.m.date || 0) - new Date(a.m.date || 0));
  return `
    <div class="card">
      <div class="card-header">
        <span class="card-title">Match History — ${_esc(teamName)} (${sorted.length})</span>
        <span style="font-size:12px;color:var(--text-muted)">Click row for Box Score</span>
      </div>
      ${sorted.length ? `
        <div class="tbl-wrap"><table>
          <thead><tr><th>Date</th><th>Opponent</th><th>Score</th><th style="text-align:center">Result</th></tr></thead>
          <tbody>
            ${sorted.map(v => {
              const hasScore = v.myScore != null && v.oppScore != null;
              let resLabel = '—';
              let resClass = 'badge-gray';
              if (hasScore) {
                if (v.myScore > v.oppScore) {
                  resLabel = 'W';
                  resClass = 'badge-green';
                } else if (v.myScore < v.oppScore) {
                  resLabel = 'L';
                  resClass = 'badge-red';
                } else {
                  resLabel = 'D';
                }
              }
              return `<tr style="cursor:pointer" onclick="openBoxScore('${_esc(v.m.id)}')">
                <td style="white-space:nowrap">${v.m.date ? _esc(v.m.date.split('T')[0]) : '—'}</td>
                <td>${_esc(v.oppLabel)}</td>
                <td style="font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap">${v.myScore ?? '—'}–${v.oppScore ?? '—'}</td>
                <td style="text-align:center"><span class="badge ${resClass}">${resLabel}</span></td>
              </tr>`;
            }).join('')}
          </tbody>
        </table></div>` : `<div class="empty-state" style="padding:20px"><div class="empty-state-title">No matches in scope</div></div>`}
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
    <section class="ys-tape-banner" style="margin-bottom:16px">
      <div style="min-width:0">
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#60a5fa">Team A</div>
        <div style="font-size:18px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${_esc(teamA)}</div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:6px;font-size:12px;color:#cbd5e1;justify-content:inherit">
          <span><strong>${aggA.wins}–${aggA.losses}</strong> W–L</span>
          <span>Net Rtg <strong>${_esc(netA)}</strong></span>
        </div>
      </div>
      <div style="text-align:center;padding:8px 18px;border-radius:12px;border:1px solid #334155;background:rgba(15,23,42,.8)">
        <div style="font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#94a3b8">Tale of the Tape</div>
        <div style="font-size:22px;font-weight:900;color:#fff;font-variant-numeric:tabular-nums;margin-top:2px">${seriesLabel}</div>
        <div style="font-size:11px;color:#94a3b8">${seriesSub}</div>
      </div>
      <div style="min-width:0;text-align:right">
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#34d399">Team B</div>
        <div style="font-size:18px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${_esc(teamB)}</div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:6px;font-size:12px;color:#cbd5e1;justify-content:flex-end">
          <span>Net Rtg <strong>${_esc(netB)}</strong></span>
          <span><strong>${aggB.wins}–${aggB.losses}</strong> W–L</span>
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
    <section class="ys-games-selector-panel">
      <div class="ys-h2h-team-grid">
        <div>
          <label class="form-label">Team A</label>
          <select class="form-select w-full" onchange="setH2hField('teamA', this.value)">
            <option value="">— Select Team A —</option>
            ${teams.map(t => `<option value="${_esc(t)}" ${_h2h.teamA === t ? 'selected' : ''}>${_esc(t)}</option>`).join('')}
          </select>
        </div>
        <div class="ys-h2h-vs-col">
          <button type="button" class="ys-h2h-swap-btn" title="Swap Team A and Team B" aria-label="Swap Team A and Team B" onclick="swapH2hTeams()">⇄</button>
        </div>
        <div>
          <label class="form-label">Team B</label>
          <select class="form-select w-full" onchange="setH2hField('teamB', this.value)">
            <option value="">— Select Team B —</option>
            ${teams.map(t => `<option value="${_esc(t)}" ${_h2h.teamB === t ? 'selected' : ''}>${_esc(t)}</option>`).join('')}
          </select>
        </div>
      </div>
    </section>`;

  if (!_h2h.teamA || !_h2h.teamB) {
    return selectorsHtml + `
      <section class="ys-games-selector-panel empty-state text-center">
        <div class="empty-state-icon">⚔️</div>
        <div class="empty-state-title">Select Team A &amp; Team B</div>
        <div style="font-size:13px;color:var(--text-muted);margin-top:4px">Choose two teams above to compare Ratings, Four Factors, and Match History.</div>
      </section>`;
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
    <div class="card" style="margin-bottom:16px">
      <div class="card-header">
        <span class="card-title">Direct Head-to-Head (${direct.length})</span>
        <span style="font-size:12px;color:var(--text-muted)">Click a match to open Box Score</span>
      </div>
      <div class="tbl-wrap"><table>
        <thead><tr><th>Date</th><th>Competition</th><th>Matchup</th><th>Score</th><th>Winner</th></tr></thead>
        <tbody>
          ${direct.map(m => {
            const hs = m.home_score;
            const as = m.away_score;
            const winner = hs != null && as != null
              ? (hs > as ? m.home_team : as > hs ? m.opponent : 'Draw')
              : '—';
            return `<tr style="cursor:pointer" onclick="openBoxScore('${_esc(m.id)}')">
              <td style="white-space:nowrap">${m.date ? _esc(m.date.split('T')[0]) : '—'}</td>
              <td class="td-muted">${_esc(m.competition || '—')}</td>
              <td style="font-weight:600">${_esc(m.home_team || '—')} vs ${_esc(m.opponent || '—')}</td>
              <td style="font-weight:700;font-variant-numeric:tabular-nums">${hs ?? '—'}–${as ?? '—'}</td>
              <td><span class="badge ${winner === _h2h.teamA ? 'badge-blue' : winner === _h2h.teamB ? 'badge-green' : 'badge-gray'}">${_esc(winner)}</span></td>
            </tr>`;
          }).join('')}
        </tbody>
      </table></div>
    </div>` : '';

  return selectorsHtml + _renderTapeBanner(_h2h.teamA, aggA, _h2h.teamB, aggB, direct) + `
    <div class="grid-2" style="margin-bottom:16px">
      <div class="card">
        <div class="card-header"><span class="card-title">Ratings &amp; Scoring</span></div>
        <div class="tbl-wrap"><table>
          <thead><tr>
            <th style="text-align:center;width:34%">${_esc(_h2h.teamA)}</th>
            <th style="text-align:center;width:32%">Metric</th>
            <th style="text-align:center;width:34%">${_esc(_h2h.teamB)}</th>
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

      <div class="card">
        <div class="card-header"><span class="card-title">Four Factors</span></div>
        <div class="tbl-wrap"><table>
          <thead><tr>
            <th style="text-align:center;width:34%">${_esc(_h2h.teamA)}</th>
            <th style="text-align:center;width:32%">Factor</th>
            <th style="text-align:center;width:34%">${_esc(_h2h.teamB)}</th>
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

    <div class="grid-2">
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
  txGetAll('match_shots')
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
    return `<div style="min-width:0">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
        <span style="font-size:13px;font-weight:700;color:#fff">${_esc(player.name)}</span>
        <span style="font-size:11px;color:var(--text-muted)">0 shots</span>
      </div>
      <div style="border-radius:12px;background:#131c31;border:1px solid #1e293b;padding:28px 16px;text-align:center;color:var(--text-muted);font-size:12px">
        No shot coordinates recorded in this scope.
      </div>
    </div>`;
  }

  const made = shots.filter(s => s.made).length;
  const fgPct = ((made / shots.length) * 100).toFixed(1);

  if (_h2h.shotMode === 'heatmap') {
    return `<div style="min-width:0">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
        <span style="font-size:13px;font-weight:700;color:#fff">${_esc(player.name)}</span>
        <span style="font-size:12px;font-weight:700;color:#34d399;font-variant-numeric:tabular-nums">${made}/${shots.length} FG (${fgPct}%)</span>
      </div>
      <div style="border-radius:12px;background:#131c31;border:1px solid #1e293b;padding:10px">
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

  return `<div style="min-width:0">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
      <span style="font-size:13px;font-weight:700;color:#fff">${_esc(player.name)}</span>
      <span style="font-size:12px;font-weight:700;color:#34d399;font-variant-numeric:tabular-nums">${made}/${shots.length} FG (${fgPct}%)</span>
    </div>
    <div style="border-radius:12px;background:#131c31;border:1px solid #1e293b;padding:10px">
      <div style="width:100%;max-width:380px;margin:0 auto;border-radius:10px;overflow:hidden;border:1px solid #1e293b;background:#131c2e">
        ${buildHalfCourtSvgMarkup({ shotDotsMarkup: dots, svgStyle: 'width:100%;height:auto;display:block' })}
      </div>
      <div style="display:flex;justify-content:center;gap:16px;margin-top:8px;font-size:11px;font-weight:700;color:#94a3b8">
        <span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#10b981;margin-right:5px"></span>MADE (${made})</span>
        <span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#f43f5e;margin-right:5px"></span>MISSED (${shots.length - made})</span>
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
    <div class="card" style="margin-top:16px">
      <div class="card-header" style="flex-wrap:wrap;gap:10px">
        <span class="card-title">Shot Location Comparison</span>
        <div class="ys-segmented" role="group" aria-label="Shot Map Mode">
          <button type="button" class="ys-seg-btn ${_h2h.shotMode === 'dots' ? 'active' : ''}" onclick="setH2hField('shotMode', 'dots')">Dots</button>
          <button type="button" class="ys-seg-btn ${_h2h.shotMode === 'heatmap' ? 'active' : ''}" onclick="setH2hField('shotMode', 'heatmap')">Heatmap + %</button>
        </div>
      </div>
      ${!allShots ? `
        <div style="padding:24px;text-align:center;color:var(--text-muted);font-size:13px">Loading shot locations…</div>
      ` : `
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
          ${_renderSinglePlayerCourt(pA, shotsA, eventShots, 'h2h-shot-info-a')}
          ${_renderSinglePlayerCourt(pB, shotsB, eventShots, 'h2h-shot-info-b')}
        </div>
      `}
    </div>`;
}

function _playerHeaderHtml(p) {
  const nameHtml = p.id
    ? `<button type="button" onclick="openH2hPlayer('${_esc(p.id)}')" style="background:none;border:none;padding:0;color:var(--accent-primary-text);font:inherit;font-weight:700;cursor:pointer;text-decoration:underline;text-decoration-color:rgba(96,165,250,.35);text-underline-offset:3px">${_esc(p.name)}</button>`
    : `<span>${_esc(p.name)}</span>`;
  return `${nameHtml}<div style="font-size:11px;font-weight:400;color:var(--text-muted)">${_esc(p.team || '')}</div>`;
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
    <section class="ys-games-selector-panel">
      <div class="ys-h2h-team-grid">
        <div>
          <label class="form-label">Team A</label>
          <select class="form-select w-full" style="margin-bottom:8px" onchange="setH2hField('playerTeamA', this.value)">
            <option value="">All Teams</option>
            ${teams.map(t => `<option value="${_esc(t)}" ${_h2h.playerTeamA === t ? 'selected' : ''}>${_esc(t)}</option>`).join('')}
          </select>
          <label class="form-label" style="margin-bottom:4px">Player A</label>
          <select class="form-select w-full" onchange="setH2hField('playerA', this.value)">
            <option value="">— Select Player A —</option>
            ${playersA.map(p => `<option value="${_esc(p.key)}" ${_h2h.playerA === p.key ? 'selected' : ''}>${_esc(optLabel(p))}</option>`).join('')}
          </select>
        </div>
        <div class="ys-h2h-vs-col" style="font-weight:800;color:var(--text-muted);font-size:13px;padding-bottom:10px">VS</div>
        <div>
          <label class="form-label">Team B</label>
          <select class="form-select w-full" style="margin-bottom:8px" onchange="setH2hField('playerTeamB', this.value)">
            <option value="">All Teams</option>
            ${teams.map(t => `<option value="${_esc(t)}" ${_h2h.playerTeamB === t ? 'selected' : ''}>${_esc(t)}</option>`).join('')}
          </select>
          <label class="form-label" style="margin-bottom:4px">Player B</label>
          <select class="form-select w-full" onchange="setH2hField('playerB', this.value)">
            <option value="">— Select Player B —</option>
            ${playersB.map(p => `<option value="${_esc(p.key)}" ${_h2h.playerB === p.key ? 'selected' : ''}>${_esc(optLabel(p))}</option>`).join('')}
          </select>
        </div>
      </div>
    </section>`;

  const pA = byKey.get(_h2h.playerA);
  const pB = byKey.get(_h2h.playerB);

  if (!pA || !pB) {
    return selectorsHtml + `
      <section class="ys-games-selector-panel empty-state text-center">
        <div class="empty-state-icon">🏀</div>
        <div class="empty-state-title">Select Player A &amp; Player B</div>
        <div style="font-size:13px;color:var(--text-muted);margin-top:4px">${playersAgg.length ? 'Choose any two players in scope (same or different teams) to compare side by side.' : 'No player stats found in the selected filter scope.'}</div>
      </section>`;
  }

  const avg = v => v.toFixed(1);
  return selectorsHtml + `
    <div class="card">
      <div class="card-header"><span class="card-title">Player Scouting Comparison</span></div>
      <div class="tbl-wrap"><table>
        <thead><tr>
          <th style="text-align:center;width:35%">${_playerHeaderHtml(pA)}</th>
          <th style="text-align:center;width:30%">Stat (Per Game)</th>
          <th style="text-align:center;width:35%">${_playerHeaderHtml(pB)}</th>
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

const _FILTER_PROMPT_ICON = `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>`;

function _hasActiveScope() {
  const s = state.gamesScope || {};
  return Boolean(s.year || s.competition || s.level || s.ageGroup || s.gender);
}

function _renderScopePromptCard(helperText) {
  return `<div class="card empty-state ys-matches-empty text-center" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px">
    <div style="width:48px;height:48px;border-radius:14px;border:1px solid #1e293b;background:rgba(30,41,59,.45);color:#64748b;display:inline-flex;align-items:center;justify-content:center;margin-bottom:4px">${_FILTER_PROMPT_ICON}</div>
    <div class="empty-state-title">Select a Competition or Filter Above</div>
    <div style="font-size:13px;color:var(--text-muted)">${_esc(helperText)}</div>
  </div>`;
}

export function renderHeadToHeadTab(ctx) {
  if (!_hasActiveScope()) {
    return _renderScopePromptCard('Choose a competition, year, level, or gender to compare teams or players.');
  }

  const { completed, metaByMatch } = ctx;
  const scoped = filterMatchesByScope(completed, metaByMatch, _getActiveScope());

  const headerBar = `
    <section class="ys-games-hero">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="ys-segmented" role="group" aria-label="Comparison Mode">
          <button type="button" class="ys-seg-btn ${_h2h.mode === 'teams' ? 'active' : ''}" onclick="setH2hField('mode', 'teams')">Compare Teams</button>
          <button type="button" class="ys-seg-btn ${_h2h.mode === 'players' ? 'active' : ''}" onclick="setH2hField('mode', 'players')">Compare Players</button>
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
    await import('../roster/players.js');
  }
  if (typeof window.showPlayerStats === 'function') {
    await window.showPlayerStats(playerId);
  }
}

Object.assign(window, { setH2hField, swapH2hTeams, openH2hPlayer });
