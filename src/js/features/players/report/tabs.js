import { UI_CARD_CLS, UI_CARD_HEADER_CLS, UI_CARD_TITLE_CLS, escapeHtml } from '../../../../shared/ui/ui.js';
import { fmtMinutesAvg } from '../../../../shared/utils/match-utils.js';
import { buildHexHeatmapMarkup, buildZoneBreakdownHtml } from '../../stats/shot-heatmap.js';
import { fmt1, fmtPct, renderDonutSvg, renderGameByGameChart, renderRadarSvg } from './formatters.js';

// Tab 1: Performance Detail (KPI strip, Game-by-Game chart, Shooting donuts, Points breakdown, Heatmap, Game Log)
export function renderDetailTab(d) {
  const { player, stats, gameRows, eventAvgs, scoringSources, stageSplit } = d;
  const kpis = [
    { label: 'PTS / G', val: fmt1(stats.ppg), color: '#60a5fa' },
    { label: 'AST / G', val: fmt1(stats.apg), color: '#f8fafc' },
    { label: 'REB / G', val: fmt1(stats.rpg), color: '#f8fafc' },
    { label: 'STL / G', val: fmt1(stats.spg), color: '#f8fafc' },
    { label: 'TO / G', val: fmt1(stats.tovPg), color: '#fb7185' },
    { label: 'MIN / G', val: player.minPerGame, color: '#cbd5e1' },
    { label: 'EFF / G', val: fmt1(stats.effPg), color: (stats.effPg ?? 0) >= 0 ? '#34d399' : '#fb7185' },
  ];

  const hasPlusMinus = gameRows.some(g => g.plusMinus != null);
  const hasRole = gameRows.some(g => g.role != null);
  const gpDiv = Math.max(1, Number(player.gp) || gameRows.filter(g => g.hasBoxScore).length || 1);

  return `
    <div class="mb-4 grid grid-cols-2 gap-2 sm:gap-2.5 md:grid-cols-4 min-[900px]:grid-cols-7">
      ${kpis.map(({ label, val, color }) => `
        <div class="rounded-xl border border-border-subtle bg-[#131c31] px-2.5 py-[13px] text-center transition-colors hover:border-blue-500/45">
          <div class="font-mono text-[21px] font-extrabold leading-[1.15] tabular-nums text-blue-400" style="color:${color}">${val}</div>
          <div class="mt-1 text-[10px] font-bold tracking-[0.06em] uppercase text-slate-400">${label}</div>
        </div>
      `).join('')}
    </div>

    <div class="${UI_CARD_CLS} rounded-2xl bg-surface" style="margin-bottom:16px">
      <div class="${UI_CARD_HEADER_CLS}"><span class="${UI_CARD_TITLE_CLS}">Game by Game — Points, Rebounds &amp; EFF</span></div>
      ${renderGameByGameChart(gameRows)}
    </div>

    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px;margin-bottom:16px">
      <div class="${UI_CARD_CLS} rounded-2xl bg-surface">
        <div class="${UI_CARD_HEADER_CLS}"><span class="${UI_CARD_TITLE_CLS}">Shooting Accuracy vs Event Average</span></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
          ${renderDonutSvg('FG%', stats.fgm, stats.fga, stats.fgPctVal, eventAvgs.fgPct)}
          ${renderDonutSvg('2P%', stats.pm2, stats.pa2, stats.p2PctVal, eventAvgs.p2Pct)}
          ${renderDonutSvg('3P%', stats.pm3, stats.pa3, stats.p3PctVal, eventAvgs.p3Pct)}
          ${renderDonutSvg('FT%', stats.ftm, stats.fta, stats.ftPctVal, eventAvgs.ftPct)}
        </div>
      </div>

      <div class="${UI_CARD_CLS} rounded-2xl bg-surface" style="display:flex;flex-direction:column;justify-content:space-between;gap:14px">
        <div>
          <div class="${UI_CARD_HEADER_CLS}"><span class="${UI_CARD_TITLE_CLS}">Points Breakdown</span></div>
          <div style="display:flex;height:22px;border-radius:8px;overflow:hidden;background:#131c31;border:1px solid #1e293b;margin-bottom:12px">
            <div style="width:${scoringSources.pct2.toFixed(1)}%;background:#3b82f6" title="2P: ${scoringSources.pts2} pts"></div>
            <div style="width:${scoringSources.pct3.toFixed(1)}%;background:#f59e0b" title="3P: ${scoringSources.pts3} pts"></div>
            <div style="width:${scoringSources.pctFt.toFixed(1)}%;background:rgba(226,232,240,0.75)" title="FT: ${scoringSources.ptsFt} pts"></div>
          </div>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;font-size:12px">
            <div style="background:#131c31;border:1px solid #1e293b;border-radius:10px;padding:8px 10px">
              <span style="color:#60a5fa;font-size:11px;font-weight:700">2 Points</span>
              <div style="font-family:'JetBrains Mono', monospace;font-weight:800;font-size:14px;color:#f8fafc;margin-top:2px">${scoringSources.pts2} · ${Math.round(scoringSources.pct2)}%</div>
            </div>
            <div style="background:#131c31;border:1px solid #1e293b;border-radius:10px;padding:8px 10px">
              <span style="color:#fbbf24;font-size:11px;font-weight:700">3 Points</span>
              <div style="font-family:'JetBrains Mono', monospace;font-weight:800;font-size:14px;color:#f8fafc;margin-top:2px">${scoringSources.pts3} · ${Math.round(scoringSources.pct3)}%</div>
            </div>
            <div style="background:#131c31;border:1px solid #1e293b;border-radius:10px;padding:8px 10px">
              <span style="color:#cbd5e1;font-size:11px;font-weight:700">Free Throw</span>
              <div style="font-family:'JetBrains Mono', monospace;font-weight:800;font-size:14px;color:#f8fafc;margin-top:2px">${scoringSources.ptsFt} · ${Math.round(scoringSources.pctFt)}%</div>
            </div>
          </div>
        </div>
        ${stageSplit ? `
          <div style="border-top:1px solid #1e293b;padding-top:12px">
            <div style="font-size:11px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:.04em;margin-bottom:8px">Group Stage vs Knockout Stage</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;font-size:12px">
              ${['group', 'knockout'].map(k => {
    const sp = stageSplit[k];
    return `<div style="background:#131c31;border:1px solid #1e293b;padding:8px 10px;border-radius:10px">
                  <div style="font-weight:700;color:#f8fafc;margin-bottom:4px">${k === 'group' ? 'Group' : 'Knockout'} (${sp ? sp.gp : 0} GP)</div>
                  ${sp ? `<div style="color:#cbd5e1">PTS/G: <strong>${fmt1(sp.ppg)}</strong> · FG%: <strong>${fmtPct(sp.fgPct)}</strong></div>
                    <div style="color:#cbd5e1">REB/G: <strong>${fmt1(sp.rpg)}</strong> · EFF/G: <strong>${fmt1(sp.effPg)}</strong></div>` : '<div style="color:#64748b">No data yet</div>'}
                </div>`;
  }).join('')}
            </div>
          </div>` : `
          <div style="border-top:1px solid #1e293b;padding-top:10px;font-size:12px;color:#94a3b8;display:flex;flex-wrap:wrap;gap:12px">
            <span>eFG%: <strong style="color:#f8fafc;font-family:'JetBrains Mono', monospace">${fmtPct(stats.efgPctVal)}</strong></span>
            <span>TS%: <strong style="color:#f8fafc;font-family:'JetBrains Mono', monospace">${fmtPct(stats.tsPctVal)}</strong></span>
            <span>PPP: <strong style="color:#f8fafc;font-family:'JetBrains Mono', monospace">${stats.pppVal != null ? stats.pppVal.toFixed(2) : '—'}</strong></span>
          </div>`}
      </div>
    </div>

    ${d.playerShots?.length ? `
    <div class="${UI_CARD_CLS} rounded-2xl bg-surface" style="margin-bottom:16px">
      <div class="${UI_CARD_HEADER_CLS}" style="flex-wrap:wrap;gap:8px">
        <span class="${UI_CARD_TITLE_CLS}">Shot Heatmap vs Event Average (Half Court)</span>
        <span style="font-family:'JetBrains Mono', monospace;font-size:12px;color:#94a3b8">${d.playerShots.filter(s => s.made).length}/${d.playerShots.length} FG (${((d.playerShots.filter(s => s.made).length / d.playerShots.length) * 100).toFixed(1)}%)</span>
      </div>
      <div class="grid grid-cols-1 lg:grid-cols-[minmax(0,500px)_1fr] gap-5 items-start">
        <div>
          ${buildHexHeatmapMarkup({
    shots: d.playerShots,
    baselineShots: d.eventShots,
    infoElementId: 'pr-heatmap-info',
    maxWidth: '500px',
  })}
        </div>
        ${buildZoneBreakdownHtml(d.playerShots, d.eventShots)}
      </div>
    </div>` : ''}

    <div class="${UI_CARD_CLS} rounded-2xl bg-surface">
      <div class="${UI_CARD_HEADER_CLS}">
        <span class="${UI_CARD_TITLE_CLS}">Box Score Per Game</span>
        <span style="font-size:11px;color:#94a3b8">${gameRows.length} ${gameRows.length === 1 ? 'game' : 'games'}</span>
      </div>
      <div class="rounded-xl border border-border-subtle bg-[#131c31] overflow-hidden [&_table.bs-tbl]:text-[11.5px] [&_table.bs-tbl]:tabular-nums [&_thead_tr]:bg-slate-900/90 [&_thead_tr]:border-b [&_thead_tr]:border-border-subtle [&_thead_tr]:text-slate-400 [&_th]:px-2.5 [&_th]:py-[9px] [&_th]:text-[10.5px] [&_th]:font-bold [&_th]:tracking-[0.04em] [&_th]:uppercase [&_th]:whitespace-nowrap [&_th]:border-r [&_th]:border-slate-800/90 [&_td]:px-2.5 [&_td]:py-2 [&_td]:border-r [&_td]:border-slate-800/85 [&_td]:border-b [&_td]:border-slate-800/70 [&_td]:font-mono [&_th:last-child]:border-r-0 [&_td:last-child]:border-r-0 [&_tbody_tr:nth-child(even)]:bg-slate-900/35 [&_tbody_tr:hover]:bg-blue-500/8 [&_td.col-name]:font-sans [&_td.col-name]:text-left [&_th.col-name]:font-sans [&_th.col-name]:text-left [&_tfoot_tr.ys-row-total]:bg-slate-900 [&_tfoot_tr.ys-row-total]:text-white [&_tfoot_tr.ys-row-total]:font-extrabold [&_tfoot_tr.ys-row-total]:border-t-2 [&_tfoot_tr.ys-row-total]:border-slate-700 [&_tfoot_tr.ys-row-avg]:bg-blue-950/45 [&_tfoot_tr.ys-row-avg]:text-blue-100 [&_tfoot_tr.ys-row-avg]:font-bold [&_tfoot_tr.ys-row-avg]:border-t [&_tfoot_tr.ys-row-avg]:border-border-subtle">
        <div class="overflow-x-auto">
          <table class="bs-tbl">
            <thead>
              <tr>
                <th style="text-align:left;white-space:nowrap">Game</th>
                <th class="col-name" style="white-space:nowrap">Opponent</th>
                <th class="col-name" style="white-space:nowrap">Competition</th>
                ${hasRole ? '<th style="white-space:nowrap">Role</th>' : ''}
                <th class="sep" style="white-space:nowrap">MIN</th><th style="white-space:nowrap">PTS</th>
                <th class="sep" style="white-space:nowrap">FG</th><th style="white-space:nowrap">2P</th><th style="white-space:nowrap">3P</th><th style="white-space:nowrap">FT</th>
                <th class="sep" style="white-space:nowrap">REB</th><th style="white-space:nowrap">AST</th><th style="white-space:nowrap">TO</th><th style="white-space:nowrap">STL</th><th style="white-space:nowrap">BLK</th>
                ${hasPlusMinus ? '<th class="sep" style="white-space:nowrap">+/-</th>' : ''}
                <th class="sep" style="white-space:nowrap">EFF</th>
              </tr>
            </thead>
            <tbody>
              ${(() => {
      // Group consecutive games with the same competition name so competition renders once per group
      const compSpans = new Array(gameRows.length).fill(0);
      let i = 0;
      while (i < gameRows.length) {
        const cName = gameRows[i].competition || '—';
        let j = i + 1;
        while (j < gameRows.length && (gameRows[j].competition || '—') === cName) j++;
        compSpans[i] = j - i;
        i = j;
      }
      return gameRows.map((g, idx) => {
        const span = compSpans[idx];
        const isGroupStart = idx > 0 && span > 0;
        const rowStyle = isGroupStart ? 'border-top:1px solid #334155' : '';
        const missing = value => g.hasBoxScore ? value : '—';
        return `
                    <tr style="${rowStyle}" title="${g.hasBoxScore ? '' : 'Box score data is unavailable for this player in this game'}">
                      <td style="text-align:left;font-weight:700;color:#cbd5e1;white-space:nowrap">${escapeHtml(g.gameLabel)}</td>
                      <td class="col-name" style="font-weight:600;color:#f8fafc;white-space:nowrap">${escapeHtml(g.opponent)}</td>
                      ${span > 0 ? `<td class="col-name" rowspan="${span}" style="vertical-align:middle;white-space:nowrap;color:#94a3b8;font-weight:600;border-left:1px solid #1e293b;border-right:1px solid #1e293b">${escapeHtml(g.competition || '—')}</td>` : ''}
                      ${hasRole ? `<td style="white-space:nowrap;color:#94a3b8">${g.role ? escapeHtml(g.role) : '—'}</td>` : ''}
                      <td class="td-num sep" style="white-space:nowrap;color:#94a3b8">${missing(g.minutes != null ? fmtMinutesAvg(g.minutes, 1) : '—')}</td>
                      <td class="td-num" style="font-weight:800;color:#ffffff;white-space:nowrap">${missing(g.pts)}</td>
                      <td class="td-num sep" style="white-space:nowrap">${missing(`${g.fgm}-${g.fga}`)}</td>
                      <td class="td-num" style="white-space:nowrap">${missing(`${g.pm2}-${g.pa2}`)}</td>
                      <td class="td-num" style="white-space:nowrap">${missing(`${g.pm3}-${g.pa3}`)}</td>
                      <td class="td-num" style="white-space:nowrap">${missing(`${g.ftm}-${g.fta}`)}</td>
                      <td class="td-num sep" style="font-weight:700;color:#f8fafc;white-space:nowrap">${missing(g.trb)}</td>
                      <td class="td-num" style="white-space:nowrap">${missing(g.ast)}</td>
                      <td class="td-num" style="color:#fb7185;white-space:nowrap">${missing(g.tov)}</td>
                      <td class="td-num" style="white-space:nowrap">${missing(g.stl)}</td>
                      <td class="td-num" style="white-space:nowrap">${missing(g.blk)}</td>
                      ${hasPlusMinus ? `<td class="td-num sep" style="white-space:nowrap">${g.plusMinus != null ? (g.plusMinus > 0 ? `+${g.plusMinus}` : g.plusMinus) : '—'}</td>` : ''}
                      <td class="td-num sep" style="font-weight:800;white-space:nowrap;color:${g.eff >= 0 ? '#34d399' : '#fb7185'}">${missing(g.eff)}</td>
                    </tr>`;
      }).join('');
    })()}
            </tbody>
            <tfoot>
              <tr class="ys-row-total">
                <td colspan="${hasRole ? 4 : 3}" class="col-name" style="white-space:nowrap">TOTAL (${player.gp} GP)</td>
                <td class="td-num sep" style="white-space:nowrap">${player.minTotal}</td>
                <td class="td-num" style="white-space:nowrap">${stats.pts}</td>
                <td class="td-num sep" style="white-space:nowrap">${stats.fgm}-${stats.fga}</td>
                <td class="td-num" style="white-space:nowrap">${stats.pm2}-${stats.pa2}</td>
                <td class="td-num" style="white-space:nowrap">${stats.pm3}-${stats.pa3}</td>
                <td class="td-num" style="white-space:nowrap">${stats.ftm}-${stats.fta}</td>
                <td class="td-num sep" style="white-space:nowrap">${stats.trb}</td>
                <td class="td-num" style="white-space:nowrap">${stats.ast}</td>
                <td class="td-num" style="white-space:nowrap">${stats.tov}</td>
                <td class="td-num" style="white-space:nowrap">${stats.stl}</td>
                <td class="td-num" style="white-space:nowrap">${stats.blk}</td>
                ${hasPlusMinus ? '<td class="td-num sep" style="white-space:nowrap">—</td>' : ''}
                <td class="td-num sep" style="white-space:nowrap">${stats.eff}</td>
              </tr>
              <tr class="ys-row-avg">
                <td colspan="${hasRole ? 4 : 3}" class="col-name" style="white-space:nowrap">PER GAME AVG</td>
                <td class="td-num sep" style="white-space:nowrap">${player.minPerGame}</td>
                <td class="td-num" style="white-space:nowrap">${fmt1(stats.ppg)}</td>
                <td class="td-num sep" style="color:#60a5fa;white-space:nowrap">${fmtPct(stats.fgPctVal)}</td>
                <td class="td-num" style="white-space:nowrap">${fmtPct(stats.p2PctVal)}</td>
                <td class="td-num" style="white-space:nowrap">${fmtPct(stats.p3PctVal)}</td>
                <td class="td-num" style="white-space:nowrap">${fmtPct(stats.ftPctVal)}</td>
                <td class="td-num sep" style="white-space:nowrap">${fmt1(stats.rpg)}</td>
                <td class="td-num" style="white-space:nowrap">${fmt1(stats.apg)}</td>
                <td class="td-num" style="white-space:nowrap">${fmt1(stats.tovPg)}</td>
                <td class="td-num" style="white-space:nowrap">${fmt1(stats.spg)}</td>
                <td class="td-num" style="white-space:nowrap">${(stats.blk / gpDiv).toFixed(1)}</td>
                ${hasPlusMinus ? '<td class="td-num sep" style="white-space:nowrap">—</td>' : ''}
                <td class="td-num sep" style="color:#34d399;white-space:nowrap">${fmt1(stats.effPg)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>`;
}

// Tab 2: Team Contribution (Points share, team rank tiles, share bars, roster comparison, team journey)
export function renderTeamContributionTab(d) {
  const { player, stats, share, teamRanks, teamPool, gameRows } = d;
  const rankTiles = [
    ['PTS / G', teamRanks.ppg],
    ['REBOUND', teamRanks.rpg],
    ['OFF. REB', teamRanks.orbPg],
    ['BLOCK / G', teamRanks.bpg],
    ['EFF / G', teamRanks.eff],
    ['PPP', teamRanks.ppp],
    ['2P%', teamRanks.p2Pct],
    ['AST / TO', teamRanks.astTov],
  ];
  const shareBars = [
    ['Blocks', share.blk],
    ['Steals', share.stl],
    ['FT Attempts', share.fta],
    ['Rebounds', share.trb],
    ['Points', share.pts],
    ['FG Attempts', share.fga],
    ['Off. Rebounds', share.orb],
    ['Assists', share.ast],
  ];
  const maxBar = Math.max(30, ...shareBars.map(x => x[1]));
  const rosterByPpg = [...teamPool].sort((a, b) => b.ppg - a.ppg);
  const maxRosterPpg = Math.max(1, ...rosterByPpg.map(p => p.ppg));
  const maxRosterRpg = Math.max(1, ...rosterByPpg.map(p => p.rpg));

  return `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px;margin-bottom:16px">
      <div class="${UI_CARD_CLS} rounded-2xl bg-surface" style="display:flex;flex-direction:column;justify-content:center">
        <div style="font-size:11px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:.06em">Team Points Share</div>
        <div style="font-family:'JetBrains Mono', monospace;font-size:44px;font-weight:900;color:#60a5fa;line-height:1.1;margin:8px 0">${share.pts.toFixed(1)}%</div>
        <div style="font-size:12px;color:#cbd5e1">
          <strong>${stats.pts}</strong> points of team total · Ranked <strong>#${teamRanks.ppg}</strong> of ${teamPool.length} roster players.
        </div>
      </div>

      <div class="${UI_CARD_CLS} rounded-2xl bg-surface">
        <div class="${UI_CARD_HEADER_CLS}"><span class="${UI_CARD_TITLE_CLS}">Team Rank</span></div>
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px">
          ${rankTiles.map(([label, rk]) => {
    const top = rk <= 3;
    return `<div style="background:${top ? 'rgba(59,130,246,0.18)' : '#131c31'};border:1px solid ${top ? 'rgba(59,130,246,0.55)' : '#1e293b'};border-radius:10px;padding:10px 6px;text-align:center">
              <div style="font-family:'JetBrains Mono', monospace;font-size:20px;font-weight:900;color:${top ? '#60a5fa' : '#f8fafc'}">#${rk}</div>
              <div style="font-size:10px;font-weight:700;color:#94a3b8;margin-top:2px">${label}</div>
            </div>`;
  }).join('')}
        </div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px;margin-bottom:16px">
      <div class="${UI_CARD_CLS} rounded-2xl bg-surface">
        <div class="${UI_CARD_HEADER_CLS}">
          <span class="${UI_CARD_TITLE_CLS}">Share of Team Total</span>
          <span style="font-size:10.5px;color:#94a3b8">| Equal share (${share.equalShare.toFixed(1)}%)</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:9px">
          ${shareBars.map(([label, val]) => `
            <div style="display:grid;grid-template-columns:95px 1fr 48px;align-items:center;gap:8px;font-size:12px">
              <span style="color:#cbd5e1">${label}</span>
              <div style="position:relative;height:12px;background:#131c31;border:1px solid #1e293b;border-radius:4px;overflow:hidden">
                <div style="width:${Math.min(100, (val / maxBar) * 100).toFixed(1)}%;height:100%;background:#3b82f6;border-radius:3px"></div>
                <div style="position:absolute;top:0;bottom:0;left:${Math.min(98, (share.equalShare / maxBar) * 100).toFixed(1)}%;width:1.5px;background:rgba(255,255,255,0.7)"></div>
              </div>
              <span style="text-align:right;font-family:'JetBrains Mono', monospace;font-weight:700;color:#f8fafc;font-variant-numeric:tabular-nums">${val.toFixed(1)}%</span>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="${UI_CARD_CLS} rounded-2xl bg-surface">
        <div class="${UI_CARD_HEADER_CLS}">
          <span class="${UI_CARD_TITLE_CLS}">PTS &amp; REB / G — ${escapeHtml(player.team)}</span>
          <span style="font-size:10.5px;color:#94a3b8">
            <span style="color:#60a5fa">■</span> PTS &nbsp;<span style="color:#fbbf24">■</span> REB
          </span>
        </div>
        <div style="display:flex;flex-direction:column;gap:7px;max-height:290px;overflow-y:auto">
          ${rosterByPpg.map(rp => {
    const isMe = rp.name.toLowerCase() === player.name.toLowerCase();
    return `<div style="display:grid;grid-template-columns:120px 1fr 36px 1fr 34px;align-items:center;gap:6px;font-size:11.5px;${isMe ? 'font-weight:800;color:#60a5fa' : 'color:#cbd5e1'}">
              <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(rp.name)}</span>
              <div style="height:8px;background:#131c31;border-radius:3px;overflow:hidden">
                <div style="width:${((rp.ppg / maxRosterPpg) * 100).toFixed(1)}%;height:100%;background:${isMe ? '#3b82f6' : 'rgba(148,163,184,0.65)'}"></div>
              </div>
              <span style="text-align:right;font-family:'JetBrains Mono', monospace;font-variant-numeric:tabular-nums">${rp.ppg.toFixed(1)}</span>
              <div style="height:8px;background:#131c31;border-radius:3px;overflow:hidden">
                <div style="width:${((rp.rpg / maxRosterRpg) * 100).toFixed(1)}%;height:100%;background:${isMe ? '#f59e0b' : 'rgba(148,163,184,0.45)'}"></div>
              </div>
              <span style="text-align:right;font-family:'JetBrains Mono', monospace;font-variant-numeric:tabular-nums">${rp.rpg.toFixed(1)}</span>
            </div>`;
  }).join('')}
        </div>
      </div>
    </div>

    <div class="${UI_CARD_CLS} rounded-2xl bg-surface">
      <div class="${UI_CARD_HEADER_CLS}"><span class="${UI_CARD_TITLE_CLS}">Team Journey</span></div>
      <div style="display:flex;gap:12px;overflow-x:auto;padding-bottom:6px">
        ${gameRows.map(g => `
          <div style="min-width:130px;flex:1;background:#131c31;border:1px solid #1e293b;border-radius:12px;padding:12px;text-align:center">
            <div style="font-size:10px;color:#94a3b8;font-weight:700">${escapeHtml(g.gameLabel.toUpperCase())}</div>
            <div style="width:42px;height:42px;border-radius:50%;background:#3b82f6;color:#fff;font-family:'JetBrains Mono', monospace;font-size:16px;font-weight:900;display:flex;align-items:center;justify-content:center;margin:8px auto">${g.pts}</div>
            <div style="font-family:'JetBrains Mono', monospace;font-size:13px;font-weight:800;color:${g.isWin ? '#34d399' : g.isWin === false ? '#fb7185' : '#f8fafc'}">
              ${g.isWin ? 'W' : g.isWin === false ? 'L' : ''} ${g.myScore ?? '—'}–${g.oppScore ?? '—'}
            </div>
            <div style="font-size:11px;color:#94a3b8;margin-top:2px">vs ${escapeHtml(g.opponent)}</div>
            <div style="font-family:'JetBrains Mono', monospace;font-size:10px;color:#fbbf24;margin-top:4px;font-weight:700">EFF ${g.eff}</div>
          </div>
        `).join('')}
      </div>
    </div>`;
}

// Tab 3: Player Rating (OVR card, attribute ratings, badges, roster OVR leaderboard)
export function renderRatingTab(d) {
  const { player, stats, teamRanks, eventRanks, eventSize, teamPool, badges } = d;
  const r = stats.ratings;
  const ovrRoster = [...teamPool].sort((a, b) => b.ratings.ovr - a.ratings.ovr);
  const subRatings = [
    ['FINISHING', r.finishing, '#3b82f6'],
    ['SHOOTING', r.shooting, '#10b981'],
    ['PLAYMAKING', r.playmaking, '#f59e0b'],
    ['DEFENSE', r.defense, '#f43f5e'],
  ];

  return `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px;margin-bottom:16px">
      <div class="${UI_CARD_CLS} rounded-2xl bg-surface">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:16px">
          <div>
            <div style="font-size:12px;font-weight:700;color:#60a5fa">${player.number != null ? `#${player.number}` : 'PLAYER'} · ${escapeHtml(player.position || 'Roster')}</div>
            <div style="font-size:22px;font-weight:900;color:#f8fafc;line-height:1.2">${escapeHtml(player.name)}</div>
            <div style="font-size:12px;color:#94a3b8;margin-top:4px">${escapeHtml(player.team)} · ${player.gp}/${player.teamGp} GP · ${player.minTotal} MIN</div>
          </div>
          <div style="text-align:center;background:#131c31;border:2px solid #3b82f6;border-radius:14px;padding:10px 14px;min-width:82px">
            <div style="font-size:10px;font-weight:700;color:#94a3b8">OVR</div>
            <div style="font-family:'JetBrains Mono', monospace;font-size:28px;font-weight:900;color:#60a5fa;line-height:1">${r.ovr}</div>
            <div style="font-size:11px;font-weight:800;color:#34d399">${escapeHtml(r.ovrGrade)}</div>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:14px;text-align:center">
          <div style="background:#131c31;border:1px solid #1e293b;padding:8px;border-radius:10px">
            <div style="font-size:10px;font-weight:700;color:#94a3b8">OFFENSE</div>
            <div style="font-size:18px;font-weight:900;color:#f8fafc">${escapeHtml(r.offenseGrade)}</div>
          </div>
          <div style="background:#131c31;border:1px solid #1e293b;padding:8px;border-radius:10px">
            <div style="font-size:10px;font-weight:700;color:#94a3b8">IMPACT</div>
            <div style="font-size:18px;font-weight:900;color:#f8fafc">${escapeHtml(r.impactGrade)}</div>
          </div>
          <div style="background:#131c31;border:1px solid #1e293b;padding:8px;border-radius:10px">
            <div style="font-size:10px;font-weight:700;color:#94a3b8">DEFENSE</div>
            <div style="font-size:18px;font-weight:900;color:#f8fafc">${escapeHtml(r.defenseGrade)}</div>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:14px;text-align:center">
          ${subRatings.map(([label, val, color]) => `
            <div style="background:#131c31;border:1px solid #1e293b;border-top:3px solid ${color};border-radius:10px;padding:10px 4px">
              <div style="font-family:'JetBrains Mono', monospace;font-size:22px;font-weight:900;color:#f8fafc">${val}</div>
              <div style="font-size:9.5px;color:#94a3b8;font-weight:700">${label}</div>
            </div>
          `).join('')}
        </div>

        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;text-align:center;font-size:12px">
          <div style="background:#131c31;border:1px solid #1e293b;padding:8px;border-radius:10px"><div style="color:#94a3b8;font-size:10px">TEAM RANK</div><strong style="font-family:'JetBrains Mono', monospace;color:#f8fafc">#${teamRanks.ovr}</strong></div>
          <div style="background:#131c31;border:1px solid #1e293b;padding:8px;border-radius:10px"><div style="color:#94a3b8;font-size:10px">EVENT RANK</div><strong style="font-family:'JetBrains Mono', monospace;color:#f8fafc">#${eventRanks.ovr}/${eventSize}</strong></div>
          <div style="background:#131c31;border:1px solid #1e293b;padding:8px;border-radius:10px"><div style="color:#94a3b8;font-size:10px">WIN %</div><strong style="font-family:'JetBrains Mono', monospace;color:#f8fafc">${player.winPct}%</strong></div>
          <div style="background:#131c31;border:1px solid #1e293b;padding:8px;border-radius:10px"><div style="color:#94a3b8;font-size:10px">TOTAL EFF</div><strong style="font-family:'JetBrains Mono', monospace;color:#f8fafc">${stats.eff}</strong></div>
        </div>
      </div>

      <div class="${UI_CARD_CLS} rounded-2xl bg-surface">
        <div class="${UI_CARD_HEADER_CLS}"><span class="${UI_CARD_TITLE_CLS}">Badges &amp; Attributes</span></div>
        <div style="display:flex;flex-direction:column;gap:8px">
          ${badges.length ? badges.map(b => `
            <div style="display:flex;gap:10px;align-items:flex-start;background:#131c31;border:1px solid #1e293b;border-radius:10px;padding:10px">
              <div style="width:28px;height:28px;border-radius:7px;background:#3b82f6;color:#fff;font-family:'JetBrains Mono', monospace;font-weight:900;font-size:12px;display:flex;align-items:center;justify-content:center;flex-shrink:0">${escapeHtml(b.code)}</div>
              <div>
                <div style="font-size:12px;font-weight:800;color:#f8fafc">${escapeHtml(b.title)}</div>
                <div style="font-size:11.5px;color:#94a3b8">${escapeHtml(b.detail)}</div>
              </div>
            </div>
          `).join('') : '<div style="color:#64748b;font-size:12px">No special badges earned in this scope yet.</div>'}
        </div>
      </div>
    </div>

    <div class="${UI_CARD_CLS} rounded-2xl bg-surface">
      <div class="${UI_CARD_HEADER_CLS}"><span class="${UI_CARD_TITLE_CLS}">OVR Roster — ${escapeHtml(player.team)}</span></div>
      <div style="display:flex;flex-direction:column;gap:6px">
        ${ovrRoster.map((rp, idx) => {
    const isMe = rp.name.toLowerCase() === player.name.toLowerCase();
    return `<div style="display:grid;grid-template-columns:28px 1fr minmax(90px,220px) 36px;align-items:center;gap:10px;padding:7px 10px;border-radius:10px;font-size:12.5px;${isMe ? 'background:rgba(59,130,246,0.16);border:1px solid rgba(59,130,246,0.4);font-weight:800;color:#60a5fa' : 'background:#131c31;border:1px solid #1e293b;color:#cbd5e1'}">
            <span style="font-family:'JetBrains Mono', monospace;font-weight:700">#${idx + 1}</span>
            <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(rp.name)}</span>
            <div style="height:8px;background:rgba(255,255,255,0.06);border-radius:4px;overflow:hidden">
              <div style="width:${rp.ratings.ovr}%;height:100%;background:${isMe ? '#3b82f6' : 'rgba(148,163,184,0.65)'}"></div>
            </div>
            <span style="text-align:right;font-family:'JetBrains Mono', monospace;font-weight:700;font-variant-numeric:tabular-nums">${rp.ratings.ovr}</span>
          </div>`;
  }).join('')}
      </div>
    </div>`;
}

// Tab 4: Recap & Insights (Skill radar + automated scouting verdict + 4 key insight cards)
export function renderRecapTab(d) {
  const { stats, insights } = d;
  return `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(290px,1fr));gap:16px;margin-bottom:16px">
      <div class="${UI_CARD_CLS} rounded-2xl bg-surface">
        <div class="${UI_CARD_HEADER_CLS}"><span class="${UI_CARD_TITLE_CLS}">Skill Profile</span></div>
        ${renderRadarSvg(stats.percentiles)}
      </div>
      <div class="${UI_CARD_CLS} rounded-2xl bg-surface" style="display:flex;flex-direction:column;justify-content:center;background:linear-gradient(145deg,#0b1120 0%,#131c31 100%)">
        <div style="font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#60a5fa;margin-bottom:6px">SCOUTING VERDICT</div>
        <div style="font-size:26px;font-weight:900;line-height:1.18;color:#f8fafc;margin-bottom:12px">${escapeHtml(insights.verdictTitle)}</div>
        <div style="font-size:13px;color:#cbd5e1;line-height:1.6">${escapeHtml(insights.verdictDesc)}</div>
      </div>
    </div>

    <div class="${UI_CARD_CLS} rounded-2xl bg-surface">
      <div class="${UI_CARD_HEADER_CLS}"><span class="${UI_CARD_TITLE_CLS}">4 Key Insights</span></div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:12px">
        ${insights.cards.map(c => `
          <div style="background:#131c31;border:1px solid #1e293b;border-radius:12px;padding:14px;display:flex;flex-direction:column;justify-content:space-between;gap:10px">
            <div>
              <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
                <span style="font-family:'JetBrains Mono', monospace;font-size:20px;font-weight:900;color:#60a5fa">${escapeHtml(c.num)}</span>
                <div>
                  <div style="font-size:10px;font-weight:700;color:#94a3b8">${escapeHtml(c.tag)}</div>
                  <div style="font-size:13px;font-weight:800;color:#f8fafc">${escapeHtml(c.title)}</div>
                </div>
              </div>
              <div style="font-size:12px;color:#cbd5e1;line-height:1.5">${escapeHtml(c.desc)}</div>
            </div>
            <div style="border-top:1px solid #1e293b;padding-top:8px;display:flex;align-items:baseline;gap:8px">
              <span style="font-family:'JetBrains Mono', monospace;font-size:22px;font-weight:900;color:#60a5fa">${escapeHtml(c.metric)}</span>
              <span style="font-size:10px;font-weight:700;color:#94a3b8">${escapeHtml(c.unit)}</span>
            </div>
          </div>
        `).join('')}
      </div>
    </div>`;
}
