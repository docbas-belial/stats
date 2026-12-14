import { state } from '../../config/state.js';
import { BSM_LEVELS, BSM_CLUB_AGES, isMixGenderAllowed, normalizeGenderForLevel } from '../../config/constants.js';
import { txGetAll, getSetting } from '../../core/db.js';
import { escapeHtml, toast } from '../../core/ui.js';
import { loadMatchMetaMap, filterMatchesByScope, aggregatePlayerStats, fmtMinutesAvg, dedupeMatchesBySourceId } from '../../core/match-utils.js';
import { downloadElementAsJpg } from '../../services/player-report.js';
import { buildPlayerReportData } from '../../services/player-report-cards.js';
import { buildHexHeatmapMarkup } from '../../services/shot-heatmap.js';

const fmt1 = v => (v == null || Number.isNaN(v) ? '—' : Number(v).toFixed(1));
const fmtPct = v => (v == null || Number.isNaN(v) ? '—' : `${Math.round(v)}%`);

function ensurePlayerReportStyles() {
  if (document.getElementById('ys-pr-page-css')) return;
  const style = document.createElement('style');
  style.id = 'ys-pr-page-css';
  style.textContent = `
    .ys-pr-page { display: flex; flex-direction: column; gap: 16px; }
    .ys-pr-hero { padding: 22px 24px; }
    .ys-pr-hero-filters { margin-top: 16px; padding-top: 16px; gap: 12px; }
    .ys-pr-hero-filters select { height: 36px; padding: 0 12px; font-size: 13px; border-radius: 10px; }
    .ys-pr-empty { padding: 44px 24px; }
    @media (max-width: 640px) {
      .ys-pr-hero { padding: 16px; }
      .ys-pr-hero-filters { gap: 10px; }
    }
  `;
  document.head.append(style);
}

function renderDonutSvg(label, made, att, pct, eventPct) {
  const val = pct == null ? 0 : Math.max(0, Math.min(100, pct));
  const r = 30;
  const c = 2 * Math.PI * r;
  const dash = (val / 100) * c;
  const above = pct != null && eventPct != null && pct >= eventPct;
  const stroke = above ? 'var(--accent-primary)' : 'var(--text-secondary)';
  return `
    <div style="display:flex;align-items:center;gap:12px;padding:10px 12px;background:var(--bg-elevated);border:1px solid var(--border);border-radius:10px">
      <svg width="74" height="74" viewBox="0 0 74 74" style="flex-shrink:0">
        <circle cx="37" cy="37" r="${r}" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="7"/>
        <circle cx="37" cy="37" r="${r}" fill="none" stroke="${stroke}" stroke-width="7"
          stroke-dasharray="${dash.toFixed(1)} ${c.toFixed(1)}" stroke-linecap="round"
          transform="rotate(-90 37 37)"/>
        <text x="37" y="41" text-anchor="middle" fill="var(--text-primary)" font-size="14" font-weight="800">${pct == null ? '—' : `${Math.round(pct)}%`}</text>
      </svg>
      <div style="min-width:0">
        <div style="font-size:13px;font-weight:800;color:var(--text-primary)">${label}</div>
        <div style="font-size:12px;color:var(--text-secondary);font-variant-numeric:tabular-nums">${made}/${att}</div>
        <div style="font-size:11px;color:${above ? 'var(--accent-success-text)' : 'var(--text-muted)'}">Event Avg ${eventPct == null ? '—' : `${Math.round(eventPct)}%`}</div>
      </div>
    </div>`;
}

function renderGameByGameChart(gameRows) {
  if (!gameRows.length) return '<div style="color:var(--text-muted);font-size:12px">No game data</div>';
  const maxStat = Math.max(10, ...gameRows.map(g => Math.max(g.pts, g.trb)));
  const maxEff = Math.max(10, ...gameRows.map(g => Math.abs(g.eff)));
  const colW = Math.max(104, Math.floor(720 / Math.max(1, gameRows.length)));
  const w = Math.max(460, gameRows.length * colW + 32);
  const h = 220;
  const barAreaTop = 68;
  const barBase = 174;
  const barMaxH = barBase - barAreaTop;

  const effPoints = gameRows.map((g, i) => {
    const x = 16 + i * colW + colW / 2;
    const y = 30 - Math.min(14, Math.max(-10, (g.eff / maxEff) * 14));
    return { x, y, eff: g.eff };
  });
  const effLine = effPoints.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return `
    <div style="overflow-x:auto;-webkit-overflow-scrolling:touch">
      <svg viewBox="0 0 ${w} ${h}" style="width:100%;min-width:${Math.max(340, gameRows.length * 92)}px;height:auto;display:block">
        <path d="${effLine}" fill="none" stroke="var(--accent-warning)" stroke-width="2" stroke-dasharray="3 3"/>
        ${effPoints.map(p => `
          <circle cx="${p.x}" cy="${p.y}" r="11" fill="var(--bg-surface)" stroke="var(--accent-warning)" stroke-width="1.8"/>
          <text x="${p.x}" y="${p.y + 3.5}" text-anchor="middle" fill="var(--accent-warning)" font-size="9.5" font-weight="800">${p.eff}</text>
        `).join('')}
        ${gameRows.map((g, i) => {
    const cx = 16 + i * colW + colW / 2;
    const ptsH = Math.max(4, (g.pts / maxStat) * barMaxH);
    const rebH = Math.max(4, (g.trb / maxStat) * barMaxH);
    const shortOpp = g.opponent.length > 11 ? `${g.opponent.slice(0, 10)}…` : g.opponent;
    return `
            <g>
              <title>${escapeHtml(g.gameLabel)} vs ${escapeHtml(g.opponent)} — ${g.pts} PTS, ${g.trb} REB, EFF ${g.eff}</title>
              <rect x="${cx - 18}" y="${barBase - ptsH}" width="15" height="${ptsH}" rx="3" fill="var(--accent-primary)"/>
              <text x="${cx - 10.5}" y="${barBase - ptsH - 4}" text-anchor="middle" fill="var(--accent-primary-text)" font-size="10" font-weight="700">${g.pts}</text>
              <rect x="${cx + 3}" y="${barBase - rebH}" width="15" height="${rebH}" rx="3" fill="rgba(226,232,240,0.82)"/>
              <text x="${cx + 10.5}" y="${barBase - rebH - 4}" text-anchor="middle" fill="var(--text-primary)" font-size="10" font-weight="700">${g.trb}</text>
              <text x="${cx}" y="${barBase + 15}" text-anchor="middle" fill="var(--text-primary)" font-size="10" font-weight="700">${escapeHtml(g.gameLabel)}</text>
              <text x="${cx}" y="${barBase + 29}" text-anchor="middle" fill="var(--text-muted)" font-size="8.8">vs ${escapeHtml(shortOpp)}</text>
            </g>
          `;
  }).join('')}
      </svg>
    </div>
    <div style="display:flex;gap:14px;justify-content:flex-end;font-size:11px;color:var(--text-muted);margin-top:4px">
      <span><span style="display:inline-block;width:9px;height:9px;background:var(--accent-primary);border-radius:2px;margin-right:4px"></span>PTS</span>
      <span><span style="display:inline-block;width:9px;height:9px;background:rgba(226,232,240,0.82);border-radius:2px;margin-right:4px"></span>REB</span>
      <span><span style="display:inline-block;width:9px;height:9px;border:1.5px solid var(--accent-warning);border-radius:50%;margin-right:4px"></span>EFF</span>
    </div>`;
}

function renderRadarSvg(percentiles) {
  const axes = [
    { key: 'scoring', label: 'SCORING' },
    { key: 'efficiency', label: 'EFFICIENCY' },
    { key: 'threePoint', label: '3-POINT' },
    { key: 'rebound', label: 'REBOUND' },
    { key: 'playmaking', label: 'PLAYMAKING' },
    { key: 'defense', label: 'DEFENSE' },
    { key: 'impact', label: 'EFF / IMPACT' },
  ];
  const cx = 150;
  const cy = 138;
  const maxR = 88;
  const n = axes.length;
  const pt = (i, r) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  };
  const rings = [0.25, 0.5, 0.75, 1].map(f => {
    const pts = axes.map((_, i) => pt(i, maxR * f).map(v => v.toFixed(1)).join(',')).join(' ');
    return `<polygon points="${pts}" fill="none" stroke="rgba(255,255,255,0.09)" stroke-width="1"/>`;
  }).join('');
  const spokes = axes.map((_, i) => {
    const [x, y] = pt(i, maxR);
    return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="rgba(255,255,255,0.09)" stroke-width="1"/>`;
  }).join('');
  const polyPts = axes.map((ax, i) => {
    const v = Math.max(8, percentiles[ax.key] ?? 50);
    return pt(i, (v / 100) * maxR).map(nVal => nVal.toFixed(1)).join(',');
  }).join(' ');
  const labels = axes.map((ax, i) => {
    const [x, y] = pt(i, maxR + 22);
    const val = percentiles[ax.key] ?? 50;
    return `
      <text x="${x.toFixed(1)}" y="${(y - 3).toFixed(1)}" text-anchor="middle" fill="var(--text-secondary)" font-size="9" font-weight="700">${ax.label}</text>
      <text x="${x.toFixed(1)}" y="${(y + 9).toFixed(1)}" text-anchor="middle" fill="var(--accent-primary-text)" font-size="9.5" font-weight="800">${val}</text>
    `;
  }).join('');

  return `
    <svg viewBox="0 0 300 280" style="width:100%;max-width:300px;height:auto;display:block;margin:0 auto">
      ${rings}
      ${spokes}
      <polygon points="${polyPts}" fill="rgba(59,130,246,0.28)" stroke="var(--accent-primary)" stroke-width="2.2"/>
      ${labels}
    </svg>`;
}

function renderDetailTab(d) {
  const { player, stats, gameRows, eventAvgs, scoringSources, stageSplit } = d;
  const kpis = [
    ['PTS / G', fmt1(stats.ppg)],
    ['AST / G', fmt1(stats.apg)],
    ['REB / G', fmt1(stats.rpg)],
    ['STL / G', fmt1(stats.spg)],
    ['TO / G', fmt1(stats.tovPg)],
    ['MIN / G', player.minPerGame],
    ['EFF / G', fmt1(stats.effPg)],
  ];

  const hasPlusMinus = gameRows.some(g => g.plusMinus != null);
  const hasRole = gameRows.some(g => g.role != null);

  return `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(105px,1fr));gap:8px;margin-bottom:16px">
      ${kpis.map(([label, val]) => `
        <div style="background:var(--bg-elevated);border:1px solid var(--border);border-radius:10px;padding:12px 10px;text-align:center">
          <div style="font-size:22px;font-weight:800;color:var(--accent-primary-text);font-variant-numeric:tabular-nums">${val}</div>
          <div style="font-size:10px;color:var(--text-muted);letter-spacing:.06em;margin-top:2px">${label}</div>
        </div>
      `).join('')}
    </div>

    <div class="card" style="margin-bottom:16px">
      <div class="card-header"><span class="card-title">Game by Game — Points, Rebounds &amp; EFF</span></div>
      ${renderGameByGameChart(gameRows)}
    </div>

    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px;margin-bottom:16px">
      <div class="card">
        <div class="card-header"><span class="card-title">Shooting Accuracy vs Event Average</span></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
          ${renderDonutSvg('FG%', stats.fgm, stats.fga, stats.fgPctVal, eventAvgs.fgPct)}
          ${renderDonutSvg('2P%', stats.pm2, stats.pa2, stats.p2PctVal, eventAvgs.p2Pct)}
          ${renderDonutSvg('3P%', stats.pm3, stats.pa3, stats.p3PctVal, eventAvgs.p3Pct)}
          ${renderDonutSvg('FT%', stats.ftm, stats.fta, stats.ftPctVal, eventAvgs.ftPct)}
        </div>
      </div>

      <div class="card" style="display:flex;flex-direction:column;justify-content:space-between;gap:14px">
        <div>
          <div class="card-header"><span class="card-title">Points Breakdown</span></div>
          <div style="display:flex;height:22px;border-radius:6px;overflow:hidden;background:var(--bg-elevated);margin-bottom:10px">
            <div style="width:${scoringSources.pct2.toFixed(1)}%;background:var(--accent-primary)" title="2P: ${scoringSources.pts2} pts"></div>
            <div style="width:${scoringSources.pct3.toFixed(1)}%;background:var(--accent-warning)" title="3P: ${scoringSources.pts3} pts"></div>
            <div style="width:${scoringSources.pctFt.toFixed(1)}%;background:rgba(226,232,240,0.65)" title="FT: ${scoringSources.ptsFt} pts"></div>
          </div>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;font-size:12px">
            <div><span style="color:var(--text-muted)">2 Points</span><div style="font-weight:800;font-size:15px">${scoringSources.pts2} · ${Math.round(scoringSources.pct2)}%</div></div>
            <div><span style="color:var(--text-muted)">3 Points</span><div style="font-weight:800;font-size:15px">${scoringSources.pts3} · ${Math.round(scoringSources.pct3)}%</div></div>
            <div><span style="color:var(--text-muted)">Free Throw</span><div style="font-weight:800;font-size:15px">${scoringSources.ptsFt} · ${Math.round(scoringSources.pctFt)}%</div></div>
          </div>
        </div>
        ${stageSplit ? `
          <div style="border-top:1px solid var(--border);padding-top:12px">
            <div style="font-size:11px;font-weight:700;color:var(--text-muted);text-transform:uppercase;margin-bottom:8px">Group Stage vs Knockout Stage</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;font-size:12px">
              ${['group', 'knockout'].map(k => {
    const sp = stageSplit[k];
    return `<div style="background:var(--bg-elevated);padding:8px 10px;border-radius:8px">
                  <div style="font-weight:700;margin-bottom:4px">${k === 'group' ? 'Group' : 'Knockout'} (${sp ? sp.gp : 0} GP)</div>
                  ${sp ? `<div>PTS/G: <strong>${fmt1(sp.ppg)}</strong> · FG%: <strong>${fmtPct(sp.fgPct)}</strong></div>
                    <div>REB/G: <strong>${fmt1(sp.rpg)}</strong> · EFF/G: <strong>${fmt1(sp.effPg)}</strong></div>` : '<div style="color:var(--text-muted)">No data yet</div>'}
                </div>`;
  }).join('')}
            </div>
          </div>` : `
          <div style="border-top:1px solid var(--border);padding-top:10px;font-size:12px;color:var(--text-muted)">
            Advanced: <strong>eFG%</strong> ${fmtPct(stats.efgPctVal)} · <strong>TS%</strong> ${fmtPct(stats.tsPctVal)} · <strong>PPP</strong> ${stats.pppVal != null ? stats.pppVal.toFixed(2) : '—'}
          </div>`}
      </div>
    </div>

    ${d.playerShots?.length ? `
    <div class="card" style="margin-bottom:16px">
      <div class="card-header" style="flex-wrap:wrap;gap:8px">
        <span class="card-title">Shot Heatmap vs Event Average (Half Court)</span>
        <span style="font-size:12px;color:var(--text-muted)">${d.playerShots.filter(s => s.made).length}/${d.playerShots.length} FG (${((d.playerShots.filter(s => s.made).length / d.playerShots.length) * 100).toFixed(1)}%)</span>
      </div>
      ${buildHexHeatmapMarkup({
    shots: d.playerShots,
    baselineShots: d.eventShots,
    infoElementId: 'pr-heatmap-info',
    maxWidth: '520px',
  })}
    </div>` : ''}

    <div class="card">
      <div class="card-header"><span class="card-title">Box Score Per Game</span></div>
      <div class="tbl-wrap">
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
        const rowStyle = isGroupStart ? 'border-top:1px solid var(--border)' : '';
        const missing = value => g.hasBoxScore ? value : '—';
        return `
                  <tr style="${rowStyle}" title="${g.hasBoxScore ? '' : 'Box score data is unavailable for this player in this game'}">
                    <td style="text-align:left;font-weight:700;white-space:nowrap">${escapeHtml(g.gameLabel)}</td>
                    <td class="col-name" style="white-space:nowrap">${escapeHtml(g.opponent)}</td>
                    ${span > 0 ? `<td class="col-name" rowspan="${span}" style="vertical-align:middle;white-space:nowrap;color:var(--text-secondary);font-weight:600;border-left:1px solid var(--border);border-right:1px solid var(--border)">${escapeHtml(g.competition || '—')}</td>` : ''}
                    ${hasRole ? `<td style="white-space:nowrap">${g.role ? escapeHtml(g.role) : '—'}</td>` : ''}
                    <td class="td-num sep" style="white-space:nowrap">${missing(g.minutes != null ? fmtMinutesAvg(g.minutes, 1) : '—')}</td>
                    <td class="td-num" style="font-weight:700;white-space:nowrap">${missing(g.pts)}</td>
                    <td class="td-num sep" style="white-space:nowrap">${missing(`${g.fgm}-${g.fga}`)}</td>
                    <td class="td-num" style="white-space:nowrap">${missing(`${g.pm2}-${g.pa2}`)}</td>
                    <td class="td-num" style="white-space:nowrap">${missing(`${g.pm3}-${g.pa3}`)}</td>
                    <td class="td-num" style="white-space:nowrap">${missing(`${g.ftm}-${g.fta}`)}</td>
                    <td class="td-num sep" style="white-space:nowrap">${missing(g.trb)}</td>
                    <td class="td-num" style="white-space:nowrap">${missing(g.ast)}</td>
                    <td class="td-num" style="white-space:nowrap">${missing(g.tov)}</td>
                    <td class="td-num" style="white-space:nowrap">${missing(g.stl)}</td>
                    <td class="td-num" style="white-space:nowrap">${missing(g.blk)}</td>
                    ${hasPlusMinus ? `<td class="td-num sep" style="white-space:nowrap">${g.plusMinus != null ? (g.plusMinus > 0 ? `+${g.plusMinus}` : g.plusMinus) : '—'}</td>` : ''}
                    <td class="td-num sep" style="font-weight:700;white-space:nowrap;color:${g.eff >= 0 ? 'var(--accent-success-text)' : 'var(--accent-danger-text)'}">${missing(g.eff)}</td>
                  </tr>`;
      }).join('');
    })()}
          </tbody>
          <tfoot style="background:var(--bg-elevated);font-weight:700">
            <tr>
              <td colspan="${hasRole ? 4 : 3}" style="text-align:left;white-space:nowrap">TOTAL</td>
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
          </tfoot>
        </table>
      </div>
    </div>`;
}

function renderTeamContributionTab(d) {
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
      <div class="card" style="display:flex;flex-direction:column;justify-content:center">
        <div style="font-size:11px;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:.06em">Team Points Share</div>
        <div style="font-size:44px;font-weight:900;color:var(--accent-primary-text);line-height:1.1;margin:8px 0">${share.pts.toFixed(1)}%</div>
        <div style="font-size:12px;color:var(--text-secondary)">
          <strong>${stats.pts}</strong> points of team total · Ranked <strong>#${teamRanks.ppg}</strong> of ${teamPool.length} roster players.
        </div>
      </div>

      <div class="card">
        <div class="card-header"><span class="card-title">Team Rank</span></div>
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px">
          ${rankTiles.map(([label, rk]) => {
    const top = rk <= 3;
    return `<div style="background:${top ? 'rgba(59,130,246,0.18)' : 'var(--bg-elevated)'};border:1px solid ${top ? 'var(--accent-primary)' : 'var(--border)'};border-radius:8px;padding:10px 6px;text-align:center">
              <div style="font-size:20px;font-weight:900;color:${top ? 'var(--accent-primary-text)' : 'var(--text-primary)'}">#${rk}</div>
              <div style="font-size:10px;color:var(--text-muted);margin-top:2px">${label}</div>
            </div>`;
  }).join('')}
        </div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px;margin-bottom:16px">
      <div class="card">
        <div class="card-header"><span class="card-title">Share of Team Total</span></div>
        <div style="display:flex;flex-direction:column;gap:9px">
          ${shareBars.map(([label, val]) => `
            <div style="display:grid;grid-template-columns:95px 1fr 48px;align-items:center;gap:8px;font-size:12px">
              <span style="color:var(--text-secondary)">${label}</span>
              <div style="position:relative;height:12px;background:var(--bg-elevated);border-radius:4px;overflow:hidden">
                <div style="width:${Math.min(100, (val / maxBar) * 100).toFixed(1)}%;height:100%;background:var(--accent-primary);border-radius:4px"></div>
                <div style="position:absolute;top:0;bottom:0;left:${Math.min(98, (share.equalShare / maxBar) * 100).toFixed(1)}%;width:1.5px;background:rgba(255,255,255,0.6)"></div>
              </div>
              <span style="text-align:right;font-weight:700;font-variant-numeric:tabular-nums">${val.toFixed(1)}%</span>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="card">
        <div class="card-header"><span class="card-title">Points &amp; Rebounds Per Game — ${escapeHtml(player.team)} Roster</span></div>
        <div style="display:flex;flex-direction:column;gap:7px;max-height:290px;overflow-y:auto">
          ${rosterByPpg.map(rp => {
    const isMe = rp.name.toLowerCase() === player.name.toLowerCase();
    return `<div style="display:grid;grid-template-columns:120px 1fr 36px 1fr 34px;align-items:center;gap:6px;font-size:11.5px;${isMe ? 'font-weight:800;color:var(--accent-primary-text)' : 'color:var(--text-secondary)'}">
              <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(rp.name)}</span>
              <div style="height:8px;background:var(--bg-elevated);border-radius:3px;overflow:hidden">
                <div style="width:${((rp.ppg / maxRosterPpg) * 100).toFixed(1)}%;height:100%;background:${isMe ? 'var(--accent-primary)' : 'rgba(148,163,184,0.65)'}"></div>
              </div>
              <span style="text-align:right;font-variant-numeric:tabular-nums">${rp.ppg.toFixed(1)}</span>
              <div style="height:8px;background:var(--bg-elevated);border-radius:3px;overflow:hidden">
                <div style="width:${((rp.rpg / maxRosterRpg) * 100).toFixed(1)}%;height:100%;background:${isMe ? 'var(--accent-warning)' : 'rgba(148,163,184,0.45)'}"></div>
              </div>
              <span style="text-align:right;font-variant-numeric:tabular-nums">${rp.rpg.toFixed(1)}</span>
            </div>`;
  }).join('')}
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header"><span class="card-title">Team Journey</span></div>
      <div style="display:flex;gap:12px;overflow-x:auto;padding-bottom:6px">
        ${gameRows.map(g => `
          <div style="min-width:130px;flex:1;background:var(--bg-elevated);border:1px solid var(--border);border-radius:10px;padding:12px;text-align:center">
            <div style="font-size:10px;color:var(--text-muted);font-weight:700">${escapeHtml(g.gameLabel.toUpperCase())}</div>
            <div style="width:42px;height:42px;border-radius:50%;background:var(--accent-primary);color:#fff;font-size:16px;font-weight:900;display:flex;align-items:center;justify-content:center;margin:8px auto">${g.pts}</div>
            <div style="font-size:13px;font-weight:800;color:${g.isWin ? 'var(--accent-success-text)' : g.isWin === false ? 'var(--accent-danger-text)' : 'var(--text-primary)'}">
              ${g.isWin ? 'W' : g.isWin === false ? 'L' : ''} ${g.myScore ?? '—'}–${g.oppScore ?? '—'}
            </div>
            <div style="font-size:11px;color:var(--text-muted);margin-top:2px">vs ${escapeHtml(g.opponent)}</div>
            <div style="font-size:10px;color:var(--accent-warning);margin-top:4px;font-weight:700">EFF ${g.eff}</div>
          </div>
        `).join('')}
      </div>
    </div>`;
}

function renderRatingTab(d) {
  const { player, stats, teamRanks, eventRanks, eventSize, teamPool, badges } = d;
  const r = stats.ratings;
  const ovrRoster = [...teamPool].sort((a, b) => b.ratings.ovr - a.ratings.ovr);
  const subRatings = [
    ['FINISHING', r.finishing, 'var(--accent-primary)'],
    ['SHOOTING', r.shooting, 'var(--accent-success)'],
    ['PLAYMAKING', r.playmaking, 'var(--accent-warning)'],
    ['DEFENSE', r.defense, 'var(--accent-danger)'],
  ];

  return `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px;margin-bottom:16px">
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:16px">
          <div>
            <div style="font-size:12px;font-weight:700;color:var(--accent-primary-text)">${player.number != null ? `#${player.number}` : 'PLAYER'} · ${escapeHtml(player.position || 'Roster')}</div>
            <div style="font-size:22px;font-weight:900;color:var(--text-primary);line-height:1.2">${escapeHtml(player.name)}</div>
            <div style="font-size:12px;color:var(--text-muted);margin-top:4px">${escapeHtml(player.team)} · ${player.gp}/${player.teamGp} GP · ${player.minTotal} MIN</div>
          </div>
          <div style="text-align:center;background:var(--bg-elevated);border:2px solid var(--accent-primary);border-radius:14px;padding:10px 14px;min-width:82px">
            <div style="font-size:10px;font-weight:700;color:var(--text-muted)">OVR</div>
            <div style="font-size:28px;font-weight:900;color:var(--accent-primary-text);line-height:1">${r.ovr}</div>
            <div style="font-size:11px;font-weight:700;color:var(--accent-success-text)">${r.ovrGrade}</div>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:14px;text-align:center">
          <div style="background:var(--bg-elevated);padding:8px;border-radius:8px">
            <div style="font-size:10px;color:var(--text-muted)">OFFENSE</div>
            <div style="font-size:18px;font-weight:900">${r.offenseGrade}</div>
          </div>
          <div style="background:var(--bg-elevated);padding:8px;border-radius:8px">
            <div style="font-size:10px;color:var(--text-muted)">IMPACT</div>
            <div style="font-size:18px;font-weight:900">${r.impactGrade}</div>
          </div>
          <div style="background:var(--bg-elevated);padding:8px;border-radius:8px">
            <div style="font-size:10px;color:var(--text-muted)">DEFENSE</div>
            <div style="font-size:18px;font-weight:900">${r.defenseGrade}</div>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:14px;text-align:center">
          ${subRatings.map(([label, val, color]) => `
            <div style="background:var(--bg-elevated);border-top:3px solid ${color};border-radius:8px;padding:10px 4px">
              <div style="font-size:22px;font-weight:900">${val}</div>
              <div style="font-size:9.5px;color:var(--text-muted);font-weight:700">${label}</div>
            </div>
          `).join('')}
        </div>

        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;text-align:center;font-size:12px">
          <div style="background:var(--bg-elevated);padding:8px;border-radius:8px"><div style="color:var(--text-muted);font-size:10px">TEAM RANK</div><strong>#${teamRanks.ovr}</strong></div>
          <div style="background:var(--bg-elevated);padding:8px;border-radius:8px"><div style="color:var(--text-muted);font-size:10px">EVENT RANK</div><strong>#${eventRanks.ovr}/${eventSize}</strong></div>
          <div style="background:var(--bg-elevated);padding:8px;border-radius:8px"><div style="color:var(--text-muted);font-size:10px">WIN %</div><strong>${player.winPct}%</strong></div>
          <div style="background:var(--bg-elevated);padding:8px;border-radius:8px"><div style="color:var(--text-muted);font-size:10px">TOTAL EFF</div><strong>${stats.eff}</strong></div>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><span class="card-title">Badges &amp; Attributes</span></div>
        <div style="display:flex;flex-direction:column;gap:8px">
          ${badges.length ? badges.map(b => `
            <div style="display:flex;gap:10px;align-items:flex-start;background:var(--bg-elevated);border:1px solid var(--border);border-radius:8px;padding:10px">
              <div style="width:28px;height:28px;border-radius:6px;background:var(--accent-primary);color:#fff;font-weight:900;font-size:12px;display:flex;align-items:center;justify-content:center;flex-shrink:0">${b.code}</div>
              <div>
                <div style="font-size:12px;font-weight:800;color:var(--text-primary)">${b.title}</div>
                <div style="font-size:11.5px;color:var(--text-secondary)">${b.detail}</div>
              </div>
            </div>
          `).join('') : '<div style="color:var(--text-muted);font-size:12px">No special badges earned in this scope yet.</div>'}
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header"><span class="card-title">OVR Roster — ${escapeHtml(player.team)}</span></div>
      <div style="display:flex;flex-direction:column;gap:6px">
        ${ovrRoster.map((rp, idx) => {
    const isMe = rp.name.toLowerCase() === player.name.toLowerCase();
    return `<div style="display:grid;grid-template-columns:28px 1fr minmax(90px,220px) 36px;align-items:center;gap:10px;padding:6px 10px;border-radius:8px;font-size:12.5px;${isMe ? 'background:rgba(59,130,246,0.14);font-weight:800;color:var(--accent-primary-text)' : 'background:var(--bg-elevated);color:var(--text-secondary)'}">
            <span style="font-weight:700">#${idx + 1}</span>
            <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(rp.name)}</span>
            <div style="height:8px;background:rgba(255,255,255,0.06);border-radius:4px;overflow:hidden">
              <div style="width:${rp.ratings.ovr}%;height:100%;background:${isMe ? 'var(--accent-primary)' : 'rgba(148,163,184,0.65)'}"></div>
            </div>
            <span style="text-align:right;font-weight:700;font-variant-numeric:tabular-nums">${rp.ratings.ovr}</span>
          </div>`;
  }).join('')}
      </div>
    </div>`;
}

function renderRecapTab(d) {
  const { stats, insights } = d;
  return `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(290px,1fr));gap:16px;margin-bottom:16px">
      <div class="card">
        <div class="card-header"><span class="card-title">Skill Profile</span></div>
        ${renderRadarSvg(stats.percentiles)}
      </div>
      <div class="card" style="display:flex;flex-direction:column;justify-content:center;background:linear-gradient(135deg,var(--bg-surface),var(--bg-elevated))">
        <div style="font-size:28px;font-weight:900;line-height:1.15;color:var(--text-primary);margin-bottom:12px">${escapeHtml(insights.verdictTitle)}</div>
        <div style="font-size:13px;color:var(--text-secondary);line-height:1.6">${escapeHtml(insights.verdictDesc)}</div>
      </div>
    </div>

    <div class="card">
      <div class="card-header"><span class="card-title">4 Key Insights</span></div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:12px">
        ${insights.cards.map(c => `
          <div style="background:var(--bg-elevated);border:1px solid var(--border);border-radius:10px;padding:14px;display:flex;flex-direction:column;justify-content:space-between;gap:10px">
            <div>
              <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
                <span style="font-size:20px;font-weight:900;color:var(--accent-primary-text)">${c.num}</span>
                <div>
                  <div style="font-size:10px;font-weight:700;color:var(--text-muted)">${c.tag}</div>
                  <div style="font-size:13px;font-weight:800;color:var(--text-primary)">${escapeHtml(c.title)}</div>
                </div>
              </div>
              <div style="font-size:12px;color:var(--text-secondary);line-height:1.5">${escapeHtml(c.desc)}</div>
            </div>
            <div style="border-top:1px solid var(--border);padding-top:8px;display:flex;align-items:baseline;gap:8px">
              <span style="font-size:22px;font-weight:900;color:var(--accent-primary-text)">${c.metric}</span>
              <span style="font-size:10px;font-weight:700;color:var(--text-muted)">${c.unit}</span>
            </div>
          </div>
        `).join('')}
      </div>
    </div>`;
}

let _autoPickPlayer = false;

async function changePlayerReportFilter(type, value) {
  if (type === 'year') state.prYear = value;
  if (type === 'comp') state.prCompetition = decodeURIComponent(value);
  if (type === 'level') {
    state.prLevel = value;
    if (value !== 'Club') state.prAgeGroup = '';
    state.prGender = normalizeGenderForLevel(value, state.prGender);
  }
  if (type === 'ageGroup') state.prAgeGroup = value;
  if (type === 'gender') state.prGender = value;
  if (type === 'team') {
    state.prTeam = decodeURIComponent(value);
    state.prPlayer = '';
    _autoPickPlayer = Boolean(state.prTeam);
  }
  if (type === 'player') {
    state.prPlayer = decodeURIComponent(value);
    _autoPickPlayer = false;
  }
  await renderPlayerReportPage();
}

function changePlayerReportTab(tab) {
  state.prTab = tab;
  renderPlayerReportPage();
}

async function exportPlayerReportJpg() {
  const el = document.getElementById('pr-export-root');
  if (!el) return;
  try {
    const scope = [state.prYear, state.prCompetition, state.prTeam, state.prTab].filter(Boolean).join('_');
    await downloadElementAsJpg(el, state.prPlayer || 'player_report', scope);
    toast('JPG downloaded!', 'success');
  } catch (err) {
    console.error('[PlayerReport] JPG export error:', err);
    toast('Failed to generate JPG', 'error');
  }
}
let _cachedMatchShots = null;
let _cachedMatchShotsAt = 0;
const MATCH_SHOTS_CACHE_TTL_MS = 60_000;

async function _loadMatchShotsCached() {
  const now = Date.now();
  if (_cachedMatchShots && now - _cachedMatchShotsAt < MATCH_SHOTS_CACHE_TTL_MS) {
    return _cachedMatchShots;
  }
  const rows = await txGetAll('match_shots').catch(() => []);
  _cachedMatchShots = rows;
  _cachedMatchShotsAt = now;
  return rows;
}

export async function renderPlayerReportPage() {
  ensurePlayerReportStyles();
  const content = document.getElementById('content');
  const [players, matches, rosters, pmsList, matchShots] = await Promise.all([
    txGetAll('players'),
    txGetAll('matches'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
    _loadMatchShotsCached(),
  ]);

  const done = matches.filter(m => m.status === 'completed' || m.status === 'archived');
  if (!done.length) {
    content.innerHTML = `<div class="ys-pr-page"><section class="ys-pr-empty rounded-2xl border border-slate-800 bg-[#0b1120] text-center"><div class="empty-state-icon">📋</div><div class="empty-state-title">No completed matches yet</div></section></div>`;
    return;
  }

  const { gsMap, metaByMatch } = await loadMatchMetaMap(done, getSetting);
  const reportMatches = dedupeMatchesBySourceId(done, gsMap);
  const pmsMap = Object.fromEntries(pmsList.map(s => [`${s.match_id}_${s.player_id}`, s]));

  const yearSet = new Set();
  for (const m of reportMatches) {
    const yr = metaByMatch[m.id]?.year;
    if (yr) yearSet.add(yr);
  }
  const years = [...yearSet].sort((a, b) => b.localeCompare(a));
  if (state.prYear && !yearSet.has(state.prYear)) state.prYear = '';

  const preCompScoped = filterMatchesByScope(reportMatches, metaByMatch, {
    year: state.prYear,
    level: state.prLevel,
    ageGroup: state.prAgeGroup,
    gender: state.prGender,
  });
  const compSet = new Set();
  for (const m of preCompScoped) {
    const name = metaByMatch[m.id]?.competition || m.competition;
    if (name) compSet.add(name);
  }
  const comps = [...compSet].sort((a, b) => a.localeCompare(b));
  if (state.prCompetition && !compSet.has(state.prCompetition)) {
    state.prCompetition = '';
  }

  const scoped = filterMatchesByScope(preCompScoped, metaByMatch, {
    competition: state.prCompetition,
  });

  const teamSet = new Set();
  for (const m of scoped) {
    if (m.home_team) teamSet.add(m.home_team);
    if (m.opponent) teamSet.add(m.opponent);
  }
  const teams = [...teamSet].sort((a, b) => a.localeCompare(b));
  if (state.prTeam && !teamSet.has(state.prTeam)) {
    state.prTeam = '';
    state.prPlayer = '';
  }
  if (!state.prTeam && teams.length === 1) {
    state.prTeam = teams[0];
    _autoPickPlayer = true;
  }

  const teamPlayers = state.prTeam
    ? aggregatePlayerStats(
      scoped.filter(m => m.home_team === state.prTeam || m.opponent === state.prTeam),
      { gsMap, players, rosters, pmsMap, teamFilter: state.prTeam },
    ).sort((a, b) => a.name.localeCompare(b.name))
    : [];

  if (state.prPlayer && !teamPlayers.some(p => p.name.toLowerCase() === state.prPlayer.toLowerCase())) {
    state.prPlayer = '';
  }
  if (!state.prPlayer && _autoPickPlayer && teamPlayers.length) {
    state.prPlayer = [...teamPlayers].sort((a, b) => b.effPg - a.effPg)[0].name;
  }
  _autoPickPlayer = false;

  const filterColumnsClass = state.prLevel === 'Club'
    ? 'ys-pr-hero-filters grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7'
    : 'ys-pr-hero-filters grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6';
  const filterBar = `
    <section class="ys-pr-hero rounded-2xl border border-slate-800 bg-gradient-to-br from-[#0b1120] via-[#0e1629] to-[#090e1c] shadow-xl">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <span class="rounded-md bg-blue-600/20 border border-blue-500/40 text-blue-400 text-[10px] font-extrabold tracking-wider uppercase" style="padding:2px 8px">YOUR STATS</span>
            <span class="text-xs font-extrabold tracking-wider uppercase text-slate-300">PLAYER REPORT</span>
          </div>
          <h1 class="text-2xl sm:text-3xl font-extrabold text-white tracking-tight" style="margin:6px 0 0">Player Performance</h1>
          <div class="text-xs text-slate-400" style="margin-top:4px">Filter by season, competition, team &amp; player</div>
        </div>
        ${state.prTeam && state.prPlayer ? `<button type="button" class="btn btn-primary btn-sm" onclick="exportPlayerReportJpg()">Download JPG</button>` : ''}
      </div>

      <div class="${filterColumnsClass} ys-shared-filter-grid border-t border-slate-800/80">
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Year</span>
          <select class="form-select w-full" onchange="changePlayerReportFilter('year', this.value)">
            <option value="">All Years</option>
            ${years.map(y => `<option value="${y}" ${state.prYear === y ? 'selected' : ''}>${y}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Competition</span>
          <select class="form-select w-full" onchange="changePlayerReportFilter('comp', this.value)">
            <option value="">All Competitions</option>
            ${comps.map(c => `<option value="${encodeURIComponent(c)}" ${state.prCompetition === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Level</span>
          <select class="form-select w-full" onchange="changePlayerReportFilter('level', this.value)">
            <option value="">All Levels</option>
            ${BSM_LEVELS.map(lv => `<option value="${lv}" ${state.prLevel === lv ? 'selected' : ''}>${lv}</option>`).join('')}
          </select>
        </label>
        ${state.prLevel === 'Club' ? `
          <label class="flex flex-col gap-1.5">
            <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Age Group</span>
            <select class="form-select w-full" onchange="changePlayerReportFilter('ageGroup', this.value)">
              <option value="">All U8–U18</option>
              ${BSM_CLUB_AGES.map(a => `<option value="${a}" ${state.prAgeGroup === a ? 'selected' : ''}>${a}</option>`).join('')}
            </select>
          </label>` : ''}
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Gender</span>
          <select class="form-select w-full" onchange="changePlayerReportFilter('gender', this.value)">
            <option value="">All Genders</option>
            <option value="Putra" ${state.prGender === 'Putra' ? 'selected' : ''}>Men</option>
            <option value="Putri" ${state.prGender === 'Putri' ? 'selected' : ''}>Women</option>
            ${isMixGenderAllowed(state.prLevel) ? `<option value="MIX" ${state.prGender === 'MIX' ? 'selected' : ''}>MIX</option>` : ''}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-blue-400">Team</span>
          <select class="form-select w-full" onchange="changePlayerReportFilter('team', this.value)">
            <option value="">— Select Team —</option>
            ${teams.map(t => `<option value="${encodeURIComponent(t)}" ${state.prTeam === t ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Player</span>
          <select class="form-select w-full" onchange="changePlayerReportFilter('player', this.value)" ${!teamPlayers.length ? 'disabled' : ''}>
            <option value="">— Select Player —</option>
            ${teamPlayers.map(p => `<option value="${encodeURIComponent(p.name)}" ${state.prPlayer.toLowerCase() === p.name.toLowerCase() ? 'selected' : ''}>${p.number != null ? `#${p.number} ` : ''}${escapeHtml(p.name)}</option>`).join('')}
          </select>
        </label>
      </div>
    </section>`;

  if (!state.prTeam || !state.prPlayer) {
    content.innerHTML = `<div class="ys-pr-page">${filterBar}
      <section class="ys-pr-empty rounded-2xl border border-slate-800 bg-[#0b1120] text-center">
        <div class="empty-state-icon">📋</div>
        <div class="empty-state-title">Select Team &amp; Player</div>
        <div style="font-size:13px;color:var(--text-muted);margin-top:4px">Choose a team and player from the filters above, or click a player name from Player Analytics.</div>
      </section></div>`;
    return;
  }

  const report = buildPlayerReportData({
    scopedMatches: scoped,
    teamName: state.prTeam,
    playerName: state.prPlayer,
    gsMap,
    players,
    rosters,
    pmsMap,
  });

  if (!report) {
    content.innerHTML = `<div class="ys-pr-page">${filterBar}<section class="ys-pr-empty rounded-2xl border border-slate-800 bg-[#0b1120] text-center"><div class="empty-state-title">No player data found for the selected filters</div></section></div>`;
    return;
  }

  const scopedGsIds = new Set(
    scoped.map(m => {
      const gs = gsMap[m.id];
      const raw = m?.gs_match_id ?? m?.external_id ?? gs?.gsMatchId ?? gs?.matchId ?? '';
      if (raw !== '' && raw != null) return String(raw).trim();
      const hit = String(m?.id || '').match(/(\d{5,})$/);
      return hit ? hit[1] : '';
    }).filter(Boolean),
  );
  const eventShots = matchShots.filter(s => scopedGsIds.has(String(s.gs_match_id || '')));
  const normName = str => String(str || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const targetTeam = normName(state.prTeam);
  const targetPlayer = normName(report.player.name);
  const targetNo = report.player.number != null ? String(report.player.number).trim() : '';

  report.eventShots = eventShots;
  report.playerShots = eventShots.filter(s => {
    const st = normName(s.team_name);
    if (st && targetTeam && st !== targetTeam && !st.includes(targetTeam) && !targetTeam.includes(st)) return false;
    if (targetNo && s.player_number != null && String(s.player_number).trim() === targetNo) return true;
    return normName(s.player_name) === targetPlayer;
  });

  const tabs = [
    ['detail', 'Performance Detail'],
    ['team', 'Team Contribution'],
    ['rating', 'Player Rating'],
    ['recap', 'Recap & Insights'],
  ];
  const activeTab = tabs.some(([id]) => id === state.prTab) ? state.prTab : 'detail';

  let body = '';
  if (activeTab === 'detail') body = renderDetailTab(report);
  else if (activeTab === 'team') body = renderTeamContributionTab(report);
  else if (activeTab === 'rating') body = renderRatingTab(report);
  else body = renderRecapTab(report);

  content.innerHTML = `<div class="ys-pr-page">${filterBar}
    <div id="pr-export-root">
      <div class="card" style="margin-bottom:14px;padding:12px 16px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
        <div>
          <div style="font-size:18px;font-weight:900;color:var(--text-primary)">
            ${report.player.number != null ? `#${report.player.number} ` : ''}${escapeHtml(report.player.name)}
          </div>
          <div style="font-size:12px;color:var(--text-muted)">
            ${escapeHtml(report.player.team)}${state.prCompetition ? ` · ${escapeHtml(state.prCompetition)}` : ''}${state.prYear ? ` · ${escapeHtml(state.prYear)}` : ''} · ${report.player.gp} GP
          </div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap" data-export-ignore="true">
          ${tabs.map(([id, label]) => `
            <button type="button" class="btn btn-sm ${activeTab === id ? 'btn-primary' : 'btn-secondary'}" onclick="changePlayerReportTab('${id}')">${label}</button>
          `).join('')}
        </div>
      </div>
      ${body}
    </div></div>`;
}

Object.assign(window, {
  changePlayerReportFilter,
  changePlayerReportTab,
  exportPlayerReportJpg,
  renderPlayerReportPage,
});
