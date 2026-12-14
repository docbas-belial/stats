import {
  filterMatchesByScope,
  aggregateTeamMatches,
  aggregatePlayerStats,
  fmtMinutesAvg,
  fmtPctStr,
} from '../../core/match-utils.js';
import { isMixGenderAllowed, normalizeGenderForLevel } from '../../config/constants.js';
import { getFacetedFilterOptions } from '../../core/filter-options.js';

const _h2h = {
  mode: 'teams',
  year: '',
  comp: '',
  level: '',
  ageGroup: '',
  gender: '',
  teamA: '',
  teamB: '',
  playerTeamA: '',
  playerTeamB: '',
  playerA: '',
  playerB: '',
};

function _esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
}

function _num(v) {
  if (v == null || v === 'N/A' || v === '—') return null;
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
  const renderTeamTable = (team, players, peers) => `<div>
    <div style="font-size:12px;font-weight:700;color:var(--text-muted);margin:0 0 8px 2px">${_esc(team)}</div>
    <div class="tbl-wrap"><table style="table-layout:fixed;font-size:12px"><colgroup><col style="width:34px"><col style="width:34%"><col span="6" style="width:auto"></colgroup><thead><tr>
      <th style="width:42px;text-align:center">#</th><th>Player</th><th style="text-align:center">GP</th><th style="text-align:center">PTS/G</th><th style="text-align:center">REB/G</th><th style="text-align:center">AST/G</th><th style="text-align:center">FG%</th><th style="text-align:center">EFF/G</th>
    </tr></thead><tbody>${players.map((p, i) => `<tr>
      ${rankCell(i + 1)}<td>${playerCell(p)}</td><td class="td-num" style="text-align:center">${statCell(p, 'gp', 0)}</td>${metricCell(p, peers[i], 'ppg', q => statCell(q, 'ppg'))}${metricCell(p, peers[i], 'rpg', q => statCell(q, 'rpg'))}${metricCell(p, peers[i], 'apg', q => statCell(q, 'apg'))}${metricCell(p, peers[i], 'fgPctVal', q => pctCell(q, 'fgm', 'fga'))}${metricCell(p, peers[i], 'effPg', q => statCell(q, 'effPg'))}
    </tr>`).join('') || '<tr><td colspan="8" class="td-muted" style="text-align:center">No player stats in scope</td></tr>'}</tbody></table></div>
  </div>`;
  return `<div class="card" style="margin-bottom:16px">
    <div class="card-header"><span class="card-title">Top 5 Players</span></div>
    <div style="display:grid;grid-template-columns:1fr;gap:20px">${renderTeamTable(teamA, topA, topB)}${renderTeamTable(teamB, topB, topA)}</div>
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
        <div class="ys-h2h-vs" style="font-weight:800;color:var(--text-muted);padding-top:18px;font-size:13px">VS</div>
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

  return selectorsHtml + `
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
        <div class="card-header"><span class="card-title">Four Factors (Offense &amp; Defense)</span></div>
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
        <div class="ys-h2h-vs" style="font-weight:800;color:var(--text-muted);padding-top:18px;font-size:13px">VS</div>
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
          <th style="text-align:center;width:35%">${_esc(pA.name)}<div style="font-size:11px;font-weight:400;color:var(--text-muted)">${_esc(pA.team || '')}</div></th>
          <th style="text-align:center;width:30%">Stat (Per Game)</th>
          <th style="text-align:center;width:35%">${_esc(pB.name)}<div style="font-size:11px;font-weight:400;color:var(--text-muted)">${_esc(pB.team || '')}</div></th>
        </tr></thead>
        <tbody>
          ${_cmpRow('GP', pA.gp, pB.gp, { neutral: true })}
          ${_cmpRow('MIN', fmtMinutesAvg(pA.minsSum, pA.minsGp), fmtMinutesAvg(pB.minsSum, pB.minsGp), { neutral: true })}
          ${_cmpRow('PPG', avg(pA.ppg), avg(pB.ppg))}
          ${_cmpRow('RPG', avg(pA.rpg), avg(pB.rpg))}
          ${_cmpRow('APG', avg(pA.apg), avg(pB.apg))}
          ${_cmpRow('SPG', avg(pA.spg), avg(pB.spg))}
          ${_cmpRow('BPG', avg(pA.bpg), avg(pB.bpg))}
          ${_cmpRow('TOV', avg(pA.tovPg), avg(pB.tovPg), { lowerBetter: true })}
          ${_cmpRow('PF', avg(pA.pfPg), avg(pB.pfPg), { lowerBetter: true })}
          ${_cmpRow('FG%', fmtPctStr(pA.fgm, pA.fga), fmtPctStr(pB.fgm, pB.fga))}
          ${_cmpRow('3PT%', fmtPctStr(pA.pm3, pA.pa3), fmtPctStr(pB.pm3, pB.pa3))}
          ${_cmpRow('FT%', fmtPctStr(pA.ftm, pA.fta), fmtPctStr(pB.ftm, pB.fta))}
          ${_cmpRow('eFG%', pA.efgPctVal != null ? pA.efgPctVal.toFixed(1) + '%' : '—', pB.efgPctVal != null ? pB.efgPctVal.toFixed(1) + '%' : '—')}
          ${_cmpRow('TS%', pA.tsPctVal != null ? pA.tsPctVal.toFixed(1) + '%' : '—', pB.tsPctVal != null ? pB.tsPctVal.toFixed(1) + '%' : '—')}
          ${_cmpRow('EFF', avg(pA.effPg), avg(pB.effPg))}
        </tbody>
      </table></div>
    </div>`;
}

export function renderHeadToHeadTab(ctx) {
  const { completed, metaByMatch } = ctx;
  const rows = completed.flatMap(m => {
    const meta = metaByMatch[m.id] || {};
    const base = { year: meta.year || '', competition: meta.competition || m.competition || '', level: meta.level || m.level || '', gender: meta.gender || '' };
    return [...new Set([m.home_team, m.opponent].filter(Boolean))].map(team => ({ ...base, team }));
  });
  const filterOptions = getFacetedFilterOptions(rows, { year: _h2h.year, competition: _h2h.comp, level: _h2h.level, gender: _h2h.gender });
  const years = filterOptions.year.sort((a, b) => b.localeCompare(a));
  const comps = filterOptions.competition.sort((a, b) => a.localeCompare(b));
  const levels = filterOptions.level;
  const genders = filterOptions.gender;

  if (_h2h.year && !years.includes(_h2h.year)) _h2h.year = '';
  if (_h2h.comp && !comps.includes(_h2h.comp)) _h2h.comp = '';

  const scoped = filterMatchesByScope(completed, metaByMatch, {
    year: _h2h.year,
    competition: _h2h.comp,
    level: _h2h.level,
    ageGroup: _h2h.ageGroup,
    gender: _h2h.gender,
  });

  const filterColumnsClass = _h2h.level === 'Club'
    ? 'ys-games-filter-grid grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
    : 'ys-games-filter-grid grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4';
  const filterBar = `
    <section class="ys-games-hero">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <span class="rounded-md bg-blue-600/20 border border-blue-500/40 text-blue-400 text-[10px] font-extrabold tracking-wider uppercase" style="padding:2px 8px">YOUR STATS</span>
            <span class="text-xs font-extrabold tracking-wider uppercase text-slate-300">HEAD-TO-HEAD</span>
          </div>
          <h1 class="text-2xl sm:text-3xl font-extrabold text-white tracking-tight" style="margin:6px 0 0">Compare Teams &amp; Players</h1>
          <div class="text-xs text-slate-400" style="margin-top:4px">${scoped.length} completed matches in scope</div>
        </div>
        <div class="inline-flex flex-wrap gap-1 rounded-lg border border-slate-700 bg-slate-900/70 p-1">
          <button type="button" class="btn btn-sm ${_h2h.mode === 'teams' ? 'btn-primary' : 'btn-secondary'}" onclick="setH2hField('mode', 'teams')">Compare Teams</button>
          <button type="button" class="btn btn-sm ${_h2h.mode === 'players' ? 'btn-primary' : 'btn-secondary'}" onclick="setH2hField('mode', 'players')">Compare Players</button>
        </div>
      </div>
      <div class="${filterColumnsClass} ys-shared-filter-grid border-t border-slate-800/80">
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Year</span>
          <select class="form-select w-full" onchange="setH2hField('year', this.value)">
            <option value="">All Years</option>
            ${years.map(y => `<option value="${_esc(y)}" ${_h2h.year === y ? 'selected' : ''}>${_esc(y)}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Competition</span>
          <select class="form-select w-full" onchange="setH2hField('comp', decodeURIComponent(this.value))">
            <option value="">All Competitions</option>
            ${comps.map(c => `<option value="${encodeURIComponent(c)}" ${_h2h.comp === c ? 'selected' : ''}>${_esc(c)}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Level</span>
          <select class="form-select w-full" onchange="setH2hField('level', this.value)">
            <option value="">All Levels</option>
            ${levels.map(lv => `<option value="${_esc(lv)}" ${_h2h.level === lv ? 'selected' : ''}>${_esc(lv)}</option>`).join('')}
          </select>
        </label>
        ${_h2h.level === 'Club' ? `
          <label class="flex flex-col gap-1.5">
            <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Age Group</span>
            <select class="form-select w-full" onchange="setH2hField('ageGroup', this.value)">
              <option value="">All U8–U18</option>
              ${BSM_CLUB_AGES.map(a => `<option value="${_esc(a)}" ${_h2h.ageGroup === a ? 'selected' : ''}>${_esc(a)}</option>`).join('')}
            </select>
          </label>` : ''}
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Gender</span>
          <select class="form-select w-full" onchange="setH2hField('gender', this.value)">
            <option value="">All Genders</option>
            ${genders.map(g => `<option value="${_esc(g)}" ${_h2h.gender === g ? 'selected' : ''}>${g === 'Putra' ? 'Men' : g === 'Putri' ? 'Women' : _esc(g)}</option>`).join('')}
          </select>
        </label>
      </div>
    </section>`;

  return filterBar + (_h2h.mode === 'players' ? _renderPlayerComparison(ctx, scoped) : _renderTeamComparison(ctx, scoped));
}

export function setH2hField(field, value) {
  _h2h[field] = value;
  if (field === 'level') {
    if (value !== 'Club') _h2h.ageGroup = '';
    _h2h.gender = normalizeGenderForLevel(value, _h2h.gender);
  }
  if (field === 'mode' && value === 'players') {
    if (_h2h.teamA) _h2h.playerTeamA = _h2h.teamA;
    if (_h2h.teamB) _h2h.playerTeamB = _h2h.teamB;
  }
  const container = document.getElementById('games-tab-content');
  if (container && window._gamesCtx) {
    container.innerHTML = renderHeadToHeadTab(window._gamesCtx);
  }
}

Object.assign(window, { setH2hField });
