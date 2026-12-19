import { state } from '../../config/state.js';
import { BSM_LEVELS, BSM_CLUB_AGES, isMixGenderAllowed, normalizeGenderForLevel } from '../../config/constants.js';
import { txGetAll, getSetting } from '../../core/db.js';
import { UI_CARD_CLS, UI_CARD_HEADER_CLS, UI_CARD_TITLE_CLS, escapeHtml, toast } from '../../core/ui.js';
import { loadMatchMetaMap, filterMatchesByScope, filterMatchesByPlayer, aggregatePlayerStats, fmtMinutesAvg, dedupeMatchesBySourceId } from '../../core/match-utils.js';
import { downloadElementAsJpg } from '../../services/player-report.js';
import { buildPlayerReportData, computeAtRimFreq, derivePlayerArchetype } from '../../services/player-report-cards.js';
import { buildHexHeatmapMarkup, buildHalfCourtSvgMarkup, buildZoneBreakdownHtml, buildCompactZoneGridHtml, extractShotHalfCourtPoint } from '../../services/shot-heatmap.js';
import { getFacetedFilterOptions } from '../../core/filter-options.js';
import { setActiveTeam, syncActiveTeam } from '../../core/active-team.js';
import {
  iconReset,
  iconCard,
  iconStats,
  iconDownload,
  iconX,
  iconUsers,
  iconTrophy,
  iconTarget,
} from '../../core/icons.js';

const fmt1 = v => (v == null || Number.isNaN(v) ? '—' : Number(v).toFixed(1));
const fmtPct = v => (v == null || Number.isNaN(v) ? '—' : `${Math.round(v)}%`);
const fmtPct1 = v => (v == null || Number.isNaN(v) ? '—' : `${Number(v).toFixed(1)}%`);
const formatShortTeamCode = (name) => {
  const clean = String(name || 'OPP').trim().replace(/[^a-zA-Z0-9\s]/g, '');
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    const code = words.map(w => w[0]).join('').toUpperCase().slice(0, 4);
    if (code.length >= 3) return code;
  }
  return (clean.replace(/\s+/g, '').toUpperCase().slice(0, 4)) || 'OPP';
};
let _playerCardCourtMode = 'dots'; // 'dots' | 'heatmap'

// Render donut gauge comparing player shooting percentage against event average
function renderDonutSvg(label, made, att, pct, eventPct) {
  const val = pct == null ? 0 : Math.max(0, Math.min(100, pct));
  const r = 30;
  const c = 2 * Math.PI * r;
  const dash = (val / 100) * c;
  const above = pct != null && eventPct != null && pct >= eventPct;
  const stroke = above ? '#3b82f6' : '#64748b';
  return `
    <div style="display:flex;align-items:center;gap:12px;padding:10px 12px;background:#131c31;border:1px solid #1e293b;border-radius:12px">
      <svg width="74" height="74" viewBox="0 0 74 74" style="flex-shrink:0">
        <circle cx="37" cy="37" r="${r}" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="7"/>
        <circle cx="37" cy="37" r="${r}" fill="none" stroke="${stroke}" stroke-width="7"
          stroke-dasharray="${dash.toFixed(1)} ${c.toFixed(1)}" stroke-linecap="round"
          transform="rotate(-90 37 37)"/>
        <text x="37" y="41" text-anchor="middle" fill="#f8fafc" font-family="'JetBrains Mono', monospace" font-size="13.5" font-weight="800">${pct == null ? '—' : `${Math.round(pct)}%`}</text>
      </svg>
      <div style="min-width:0">
        <div style="font-size:13px;font-weight:800;color:#f8fafc">${escapeHtml(label)}</div>
        <div style="font-family:'JetBrains Mono', monospace;font-size:12px;color:#cbd5e1;font-variant-numeric:tabular-nums">${made}/${att}</div>
        <div style="font-size:11px;color:${above ? '#34d399' : '#64748b'}">Event Avg ${eventPct == null ? '—' : `${Math.round(eventPct)}%`}</div>
      </div>
    </div>`;
}

// Render SVG column + EFF trendline chart across games
function renderGameByGameChart(gameRows) {
  if (!gameRows.length) return '<div style="color:#64748b;font-size:12px">No game data</div>';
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
        <line x1="16" y1="${barBase}" x2="${w - 16}" y2="${barBase}" stroke="#1e293b" stroke-width="1"/>
        <path d="${effLine}" fill="none" stroke="#f59e0b" stroke-width="2" stroke-dasharray="3 3"/>
        ${effPoints.map(p => `
          <circle cx="${p.x}" cy="${p.y}" r="11" fill="#131c31" stroke="#f59e0b" stroke-width="1.8"/>
          <text x="${p.x}" y="${p.y + 3.5}" text-anchor="middle" fill="#fbbf24" font-family="'JetBrains Mono', monospace" font-size="9.5" font-weight="800">${p.eff}</text>
        `).join('')}
        ${gameRows.map((g, i) => {
    const cx = 16 + i * colW + colW / 2;
    const ptsH = Math.max(4, (g.pts / maxStat) * barMaxH);
    const rebH = Math.max(4, (g.trb / maxStat) * barMaxH);
    const shortOpp = g.opponent.length > 11 ? `${g.opponent.slice(0, 10)}…` : g.opponent;
    return `
            <g>
              <title>${escapeHtml(g.gameLabel)} vs ${escapeHtml(g.opponent)} — ${g.pts} PTS, ${g.trb} REB, EFF ${g.eff}</title>
              <rect x="${cx - 18}" y="${barBase - ptsH}" width="15" height="${ptsH}" rx="3" fill="#3b82f6"/>
              <text x="${cx - 10.5}" y="${barBase - ptsH - 4}" text-anchor="middle" fill="#93c5fd" font-family="'JetBrains Mono', monospace" font-size="10" font-weight="700">${g.pts}</text>
              <rect x="${cx + 3}" y="${barBase - rebH}" width="15" height="${rebH}" rx="3" fill="rgba(226,232,240,0.82)"/>
              <text x="${cx + 10.5}" y="${barBase - rebH - 4}" text-anchor="middle" fill="#f8fafc" font-family="'JetBrains Mono', monospace" font-size="10" font-weight="700">${g.trb}</text>
              <text x="${cx}" y="${barBase + 15}" text-anchor="middle" fill="#f8fafc" font-size="10" font-weight="700">${escapeHtml(g.gameLabel)}</text>
              <text x="${cx}" y="${barBase + 29}" text-anchor="middle" fill="#94a3b8" font-size="8.8">vs ${escapeHtml(shortOpp)}</text>
            </g>
          `;
  }).join('')}
      </svg>
    </div>
    <div style="display:flex;gap:14px;justify-content:flex-end;font-size:11px;color:#94a3b8;margin-top:6px">
      <span><span style="display:inline-block;width:9px;height:9px;background:#3b82f6;border-radius:2px;margin-right:4px"></span>PTS</span>
      <span><span style="display:inline-block;width:9px;height:9px;background:rgba(226,232,240,0.82);border-radius:2px;margin-right:4px"></span>REB</span>
      <span><span style="display:inline-block;width:9px;height:9px;border:1.5px solid #f59e0b;border-radius:50%;margin-right:4px"></span>EFF</span>
    </div>`;
}

// Render 7-axis skill percentile radar chart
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
      <text x="${x.toFixed(1)}" y="${(y - 3).toFixed(1)}" text-anchor="middle" fill="#94a3b8" font-size="9" font-weight="700">${ax.label}</text>
      <text x="${x.toFixed(1)}" y="${(y + 9).toFixed(1)}" text-anchor="middle" fill="#60a5fa" font-family="'JetBrains Mono', monospace" font-size="9.5" font-weight="800">${val}</text>
    `;
  }).join('');

  return `
    <svg viewBox="0 0 300 280" style="width:100%;max-width:300px;height:auto;display:block;margin:0 auto">
      ${rings}
      ${spokes}
      <polygon points="${polyPts}" fill="rgba(59,130,246,0.28)" stroke="#3b82f6" stroke-width="2.2"/>
      ${labels}
    </svg>`;
}

// Tab 1: Performance Detail (KPI strip, Game-by-Game chart, Shooting donuts, Points breakdown, Heatmap, Game Log)
function renderDetailTab(d) {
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
function renderRatingTab(d) {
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
function renderRecapTab(d) {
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

let _autoPickPlayer = false;
let _latestPlayerReport = null;

const _PR_CARD_FORMAT_KEY = 'ys_pr_card_format';

function _getSelectedCardFormat() {
  if (state.prCardFormat === 'scouting-16x9' || state.prCardFormat === 'pro-4x5') {
    return state.prCardFormat;
  }
  try {
    const saved = localStorage.getItem(_PR_CARD_FORMAT_KEY);
    if (saved === 'scouting-16x9' || saved === 'pro-4x5') {
      state.prCardFormat = saved;
      return saved;
    }
  } catch (_) { }
  state.prCardFormat = 'pro-4x5';
  return 'pro-4x5';
}

function changePlayerCardFormat(fmt) {
  state.prCardFormat = fmt === 'scouting-16x9' ? 'scouting-16x9' : 'pro-4x5';
  try {
    localStorage.setItem(_PR_CARD_FORMAT_KEY, state.prCardFormat);
  } catch (_) { }
  const modal = document.getElementById('ys-pr-card-preview-modal');
  if (modal) openPlayerCardPreviewModal();
}

function changePlayerCardCourtMode(mode) {
  _playerCardCourtMode = mode === 'heatmap' ? 'heatmap' : 'dots';
  const modal = document.getElementById('ys-pr-card-preview-modal');
  if (modal) openPlayerCardPreviewModal();
}

// Standalone SVG radar with explicit colors for reliable JPG rasterization
function _buildCardRadarSvg(percentiles = {}) {
  const axes = [
    { key: 'scoring', label: 'SCORING' },
    { key: 'efficiency', label: 'EFF' },
    { key: 'threePoint', label: '3PT' },
    { key: 'rebound', label: 'REB' },
    { key: 'playmaking', label: 'PLY' },
    { key: 'defense', label: 'DEF' },
    { key: 'impact', label: 'IMPACT' },
  ];
  const cx = 220;
  const cy = 205;
  const maxR = 136;
  const n = axes.length;
  const pt = (i, r) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  };
  const rings = [0.25, 0.5, 0.75, 1].map(f => {
    const pts = axes.map((_, i) => pt(i, maxR * f).map(v => v.toFixed(1)).join(',')).join(' ');
    return `<polygon points="${pts}" fill="none" stroke="rgba(255,255,255,0.1)" stroke-width="1.2"/>`;
  }).join('');
  const spokes = axes.map((_, i) => {
    const [x, y] = pt(i, maxR);
    return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="rgba(255,255,255,0.1)" stroke-width="1.2"/>`;
  }).join('');
  const polyPts = axes.map((ax, i) => {
    const v = Math.max(8, percentiles[ax.key] ?? 50);
    return pt(i, (v / 100) * maxR).map(nVal => nVal.toFixed(1)).join(',');
  }).join(' ');
  const labels = axes.map((ax, i) => {
    const [x, y] = pt(i, maxR + 30);
    const val = Math.round(percentiles[ax.key] ?? 50);
    return `
      <text x="${x.toFixed(1)}" y="${(y - 4).toFixed(1)}" text-anchor="middle" fill="#cbd5e1" font-family="Inter, sans-serif" font-size="11.5" font-weight="800">${ax.label}</text>
      <text x="${x.toFixed(1)}" y="${(y + 12).toFixed(1)}" text-anchor="middle" fill="#60a5fa" font-family="'JetBrains Mono', monospace" font-size="12.5" font-weight="800">${val}</text>
    `;
  }).join('');

  return `
    <svg viewBox="0 0 440 410" style="width:100%;max-width:440px;height:auto;display:block;margin:0 auto">
      ${rings}
      ${spokes}
      <polygon points="${polyPts}" fill="rgba(59,130,246,0.3)" stroke="#3b82f6" stroke-width="2.6"/>
      ${labels}
    </svg>`;
}

// Mini half-court shot map (or shooting zones fallback) for Option 3 Scouting One-Pager
function _buildCardMiniCourtHtml(d, { maxWidth = '340px' } = {}) {
  const shots = d.playerShots || [];
  const { stats } = d;
  if (shots.length) {
    const made = shots.filter(s => s.made).length;
    const fgPct = ((made / shots.length) * 100).toFixed(1);
    const courtMaxW = maxWidth === '340px' ? '265px' : maxWidth;
    const zoneGrid = buildCompactZoneGridHtml(shots);

    if (_playerCardCourtMode === 'heatmap') {
      return `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <span style="font-size:11px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#94a3b8">HALF-COURT HEATMAP + ZONE %</span>
          <span style="font-family:'JetBrains Mono',monospace;font-size:12px;font-weight:800;color:#34d399">${made}/${shots.length} FG (${fgPct}%)</span>
        </div>
        <div style="border-radius:14px;background:#131c31;border:1px solid #1e293b;padding:10px">
          ${buildHexHeatmapMarkup({
        shots,
        baselineShots: d.eventShots,
        infoElementId: 'pr-card-heatmap-info',
        maxWidth: courtMaxW,
        showZonePct: true,
        showInfoText: false,
      })}
          ${zoneGrid}
        </div>`;
    }

    // Reuse the heatmap projection so dot placement matches the Shooting Chart heatmap exactly
    const dots = shots.map(extractShotHalfCourtPoint).filter(Boolean).map(p => {
      const fill = p.made ? '#10b981' : '#f43f5e';
      return `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="26" fill="${fill}" fill-opacity="0.92" stroke="#0b1120" stroke-width="6"/>`;
    }).join('');

    return `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
        <span style="font-size:11px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#94a3b8">HALF-COURT SHOT MAP</span>
        <span style="font-family:'JetBrains Mono',monospace;font-size:12px;font-weight:800;color:#34d399">${made}/${shots.length} FG (${fgPct}%)</span>
      </div>
      <div style="border-radius:14px;background:#131c31;border:1px solid #1e293b;padding:10px">
        <div style="width:100%;max-width:${courtMaxW};margin:0 auto;border-radius:10px;overflow:hidden;border:1px solid #1e293b;background:#131c2e">
          ${buildHalfCourtSvgMarkup({ shotDotsMarkup: dots, svgStyle: 'width:100%;height:auto;display:block' })}
        </div>
        <div style="display:flex;justify-content:center;gap:16px;margin-top:6px;font-size:11px;font-weight:700;color:#94a3b8">
          <span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#10b981;margin-right:5px"></span>MADE (${made})</span>
          <span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#f43f5e;margin-right:5px"></span>MISSED (${shots.length - made})</span>
        </div>
        ${zoneGrid}
      </div>`;
  }

  const splits = [
    { label: 'FIELD GOAL (FG%)', made: stats.fgm, att: stats.fga, pct: stats.fgPctVal, color: '#3b82f6' },
    { label: '2-POINT (2PT%)', made: stats.pm2, att: stats.pa2, pct: stats.p2PctVal, color: '#60a5fa' },
    { label: '3-POINT (3PT%)', made: stats.pm3, att: stats.pa3, pct: stats.p3PctVal, color: '#f59e0b' },
    { label: 'FREE THROW (FT%)', made: stats.ftm, att: stats.fta, pct: stats.ftPctVal, color: '#10b981' },
  ];
  return `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
      <span style="font-size:11px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#94a3b8">SHOOTING EFFICIENCY SPLITS</span>
      <span style="font-family:'JetBrains Mono',monospace;font-size:12px;font-weight:800;color:#e2e8f0">${stats.fgm}/${stats.fga} FG</span>
    </div>
    <div style="border-radius:14px;background:#131c31;border:1px solid #1e293b;padding:14px;display:flex;flex-direction:column;gap:11px">
      ${splits.map(sp => {
    const w = sp.pct == null ? 0 : Math.max(0, Math.min(100, sp.pct));
    return `<div>
          <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px">
            <span style="font-weight:700;color:#cbd5e1">${sp.label}</span>
            <span style="font-family:'JetBrains Mono',monospace;font-weight:800;color:#ffffff">${sp.made}/${sp.att} · ${fmtPct(sp.pct)}</span>
          </div>
          <div style="height:8px;border-radius:999px;background:#0b1120;overflow:hidden">
            <div style="width:${w.toFixed(1)}%;height:100%;background:${sp.color};border-radius:999px"></div>
          </div>
        </div>`;
  }).join('')}
    </div>`;
}

// Option 1: Pro Trading Card (4:5 IG Feed — 1080 x 1350 px)
function _buildProTradingCardHtml(d) {
  const { player, stats, share, teamRanks, badges, gameRows } = d;
  const r = stats.ratings;
  const h = stats.hybrid || {};
  const archetype = stats.archetype || 'ROTATION PLAYER';
  const scopeLabel = [state.prCompetition, state.prYear].filter(Boolean).join(' · ') || 'SEASON PERFORMANCE';
  const jerseyTxt = player.number != null ? `#${player.number}` : 'PLAYER';
  const watermarkTxt = player.number != null ? `${player.number}` : 'YS';
  const recentGames = gameRows.slice(-5);
  const maxGamePts = Math.max(1, ...recentGames.map(g => g.pts || 0));
  const astToStr = h.astToRatio != null ? h.astToRatio.toFixed(2) : (stats.ast / Math.max(1, stats.tov)).toFixed(2);

  const shootingBars = [
    { label: 'FG%', made: stats.fgm, att: stats.fga, pct: stats.fgPctVal, color: '#3b82f6' },
    { label: '2P%', made: stats.pm2, att: stats.pa2, pct: stats.p2PctVal, color: '#60a5fa' },
    { label: '3P%', made: stats.pm3, att: stats.pa3, pct: stats.p3PctVal, color: '#f59e0b' },
    { label: 'FT%', made: stats.ftm, att: stats.fta, pct: stats.ftPctVal, color: '#10b981' },
  ];

  const subRatings = [
    { label: 'FIN', val: r.finishing, color: '#60a5fa' },
    { label: 'SHT', val: r.shooting, color: '#34d399' },
    { label: 'PLY', val: r.playmaking, color: '#fbbf24' },
    { label: 'DEF', val: r.defense, color: '#fb7185' },
  ];

  return `
  <div style="width:1080px;height:1350px;box-sizing:border-box;padding:54px;background-color:#0b1120;background-image:radial-gradient(circle at 88% 10%, rgba(59,130,246,0.22), transparent 46%),linear-gradient(to right, rgba(255,255,255,0.025) 1px, transparent 1px),linear-gradient(to bottom, rgba(255,255,255,0.025) 1px, transparent 1px);background-size:100% 100%, 36px 36px, 36px 36px;color:#f8fafc;font-family:'Inter',system-ui,-apple-system,sans-serif;display:flex;flex-direction:column;justify-content:space-between;position:relative;overflow:hidden;border:2px solid #1e293b">
    <div style="position:absolute;right:-16px;top:95px;font-family:'JetBrains Mono',monospace;font-size:340px;font-weight:900;line-height:1;color:rgba(255,255,255,0.032);pointer-events:none;user-select:none">${escapeHtml(watermarkTxt)}</div>

    <!-- Header & OVR Shield -->
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:24px;position:relative;z-index:2">
      <div style="min-width:0;flex:1">
        <div style="display:inline-flex;align-items:center;gap:8px;padding:6px 14px;border-radius:9px;background:rgba(59,130,246,0.18);border:1px solid rgba(59,130,246,0.45)">
          <span style="font-size:13px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#60a5fa">${escapeHtml(scopeLabel)}</span>
        </div>

        <div style="display:flex;align-items:center;gap:12px;margin-top:22px">
          <span style="font-family:'JetBrains Mono',monospace;font-size:18px;font-weight:800;padding:4px 12px;border-radius:8px;background:#131c31;border:1px solid #334155;color:#e2e8f0">${escapeHtml(jerseyTxt)}</span>
          <span style="font-size:15px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#94a3b8">${escapeHtml(player.position || 'ROSTER')}</span>
        </div>

        <div style="font-size:46px;font-weight:900;letter-spacing:-0.02em;line-height:1.12;color:#ffffff;margin-top:10px;text-transform:uppercase;word-break:break-word">${escapeHtml(player.name)}</div>
        <div style="font-size:18px;font-weight:700;color:#cbd5e1;margin-top:8px">
          ${escapeHtml(player.team)} <span style="color:#64748b;font-weight:500">· ${player.gp}/${player.teamGp} GP · ${escapeHtml(player.minPerGame)} MIN/G</span>
        </div>
      </div>

      <div style="flex-shrink:0;width:146px;padding:18px 14px;border-radius:24px;background:#131c31;border:3px solid #3b82f6;text-align:center;box-shadow:0 16px 35px rgba(0,0,0,0.55)">
        <div style="font-size:13px;font-weight:800;letter-spacing:.14em;color:#94a3b8">OVR</div>
        <div style="font-family:'JetBrains Mono',monospace;font-size:64px;font-weight:900;line-height:1;color:#60a5fa;margin:6px 0">${r.ovr}</div>
        <div style="font-size:14px;font-weight:800;letter-spacing:.06em;color:#34d399">${escapeHtml(r.ovrGrade)}</div>
      </div>
    </div>

    <!-- Primary 4 KPI Strip -->
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:16px;position:relative;z-index:2">
      <div style="border-radius:18px;background:#131c31;border:1px solid #1e293b;padding:22px 14px;text-align:center">
        <div style="font-family:'JetBrains Mono',monospace;font-size:42px;font-weight:900;line-height:1;color:#60a5fa">${fmt1(stats.ppg)}</div>
        <div style="font-size:13px;font-weight:800;letter-spacing:.08em;color:#94a3b8;margin-top:8px">PTS / G</div>
      </div>
      <div style="border-radius:18px;background:#131c31;border:1px solid #1e293b;padding:22px 14px;text-align:center">
        <div style="font-family:'JetBrains Mono',monospace;font-size:42px;font-weight:900;line-height:1;color:#ffffff">${fmt1(stats.rpg)}</div>
        <div style="font-size:13px;font-weight:800;letter-spacing:.08em;color:#94a3b8;margin-top:8px">REB / G</div>
      </div>
      <div style="border-radius:18px;background:#131c31;border:1px solid #1e293b;padding:22px 14px;text-align:center">
        <div style="font-family:'JetBrains Mono',monospace;font-size:42px;font-weight:900;line-height:1;color:#ffffff">${fmt1(stats.apg)}</div>
        <div style="font-size:13px;font-weight:800;letter-spacing:.08em;color:#94a3b8;margin-top:8px">AST / G</div>
      </div>
      <div style="border-radius:18px;background:#131c31;border:1px solid #1e293b;padding:22px 14px;text-align:center">
        <div style="font-family:'JetBrains Mono',monospace;font-size:42px;font-weight:900;line-height:1;color:${(stats.effPg ?? 0) >= 0 ? '#34d399' : '#fb7185'}">${fmt1(stats.effPg)}</div>
        <div style="font-size:13px;font-weight:800;letter-spacing:.08em;color:#94a3b8;margin-top:8px">EFF / G</div>
      </div>
    </div>

    <!-- Shooting Splits + Attribute Profile -->
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px;position:relative;z-index:2">
      <div style="border-radius:20px;background:#131c31;border:1px solid #1e293b;padding:24px;display:flex;flex-direction:column;justify-content:space-between;gap:14px">
        <div style="font-size:13px;font-weight:800;letter-spacing:.08em;color:#94a3b8">SHOOTING SPLITS</div>
        ${shootingBars.map(sb => {
    const w = sb.pct == null ? 0 : Math.max(0, Math.min(100, sb.pct));
    return `<div>
            <div style="display:flex;justify-content:space-between;font-family:'JetBrains Mono',monospace;font-size:15px;margin-bottom:6px">
              <span style="color:#cbd5e1;font-weight:700">${sb.label} <span style="color:#64748b;font-size:13px">(${sb.made}/${sb.att})</span></span>
              <span style="font-weight:800;color:#ffffff">${fmtPct(sb.pct)}</span>
            </div>
            <div style="height:10px;border-radius:999px;background:#0b1120;overflow:hidden">
              <div style="width:${w.toFixed(1)}%;height:100%;background:${sb.color};border-radius:999px"></div>
            </div>
          </div>`;
  }).join('')}
      </div>

      <div style="border-radius:20px;background:#131c31;border:1px solid #1e293b;padding:24px;display:flex;flex-direction:column;justify-content:space-between">
        <div style="font-size:13px;font-weight:800;letter-spacing:.08em;color:#94a3b8">RATING PROFILE</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:12px 0">
          ${subRatings.map(sr => `
            <div style="border-radius:14px;background:#0b1120;border:1px solid #1e293b;padding:14px 16px;display:flex;align-items:center;justify-content:space-between">
              <span style="font-size:14px;font-weight:800;letter-spacing:.06em;color:#94a3b8">${sr.label}</span>
              <span style="font-family:'JetBrains Mono',monospace;font-size:28px;font-weight:900;color:${sr.color}">${sr.val}</span>
            </div>
          `).join('')}
        </div>
        <div style="border-top:1px solid #1e293b;padding-top:12px;display:flex;flex-direction:column;gap:8px;font-family:'JetBrains Mono',monospace">
          <div style="display:flex;justify-content:space-between;font-size:12.5px;color:#cbd5e1">
            <span>eFG% <strong style="color:#ffffff">${fmtPct1(stats.efgPctVal)}</strong></span>
            <span>TS% <strong style="color:#34d399">${fmtPct1(stats.tsPctVal)}</strong></span>
            <span>AST/TO <strong style="color:#fbbf24">${astToStr}</strong></span>
          </div>
          <div style="display:flex;justify-content:space-between;font-size:13.5px;color:#94a3b8">
            <span>TEAM RANK: <strong style="color:#ffffff">#${teamRanks.ppg}</strong></span>
            <span>PTS SHARE: <strong style="color:#60a5fa">${share.pts.toFixed(1)}%</strong></span>
          </div>
        </div>
      </div>
    </div>

    <!-- Recent Game Log Strip & Shot Chart -->
    ${(recentGames.length || d.playerShots?.length) ? `
    <div style="display:grid;grid-template-columns:${recentGames.length && d.playerShots?.length ? '1fr 310px' : '1fr'};gap:20px;align-items:stretch;position:relative;z-index:2">
      ${recentGames.length ? `
      <div style="border-radius:20px;background:#131c31;border:1px solid #1e293b;padding:20px 22px;display:flex;flex-direction:column;justify-content:space-between;gap:12px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <span style="font-size:13px;font-weight:800;letter-spacing:.08em;color:#94a3b8">GAME LOG SNAPSHOT</span>
          <span style="font-family:'JetBrains Mono',monospace;font-size:12px;color:#64748b">STL ${fmt1(stats.spg)} · BLK ${(stats.blk / Math.max(1, player.gp)).toFixed(1)} · STOCKS ${fmt1(stats.stocksPg)}</span>
        </div>
        <div style="display:grid;grid-template-columns:repeat(${recentGames.length},1fr);gap:8px;align-items:end;height:70px;padding:8px 4px 4px;border-radius:12px;background:#0b1120;border:1px solid #1e293b">
          ${recentGames.map(g => {
    const barH = g.hasBoxScore ? Math.max(8, Math.round(((g.pts || 0) / maxGamePts) * 40)) : 4;
    const barColor = g.isWin ? '#10b981' : '#3b82f6';
    return `<div style="display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;gap:4px">
              <span style="font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:800;color:#cbd5e1;line-height:1">${g.hasBoxScore ? g.pts : '—'}</span>
              <div style="width:26px;height:${barH}px;border-radius:5px 5px 2px 2px;background:${barColor}"></div>
            </div>`;
  }).join('')}
        </div>
        <div style="display:grid;grid-template-columns:repeat(${recentGames.length},1fr);gap:8px">
          ${recentGames.map(g => {
    const teamCode = formatShortTeamCode(g.opponent);
    return `<div style="border-radius:12px;background:#0b1120;border:1px solid #1e293b;padding:10px 6px;text-align:center">
              <div style="font-size:11px;font-weight:800;color:#60a5fa">${escapeHtml(g.gameLabel)}</div>
              <div style="font-family:'JetBrains Mono',monospace;font-size:18px;font-weight:900;color:#ffffff;margin:4px 0">${g.hasBoxScore ? `${g.pts} PTS` : '—'}</div>
              <div style="font-family:'JetBrains Mono',monospace;font-size:10.5px;font-weight:700;color:#94a3b8">vs ${escapeHtml(teamCode)} · ${g.trb}R/${g.eff}E</div>
            </div>`;
  }).join('')}
        </div>
      </div>` : ''}
      ${d.playerShots?.length ? `<div>${_buildCardMiniCourtHtml(d, { maxWidth: '240px' })}</div>` : ''}
    </div>` : ''}

    <!-- Footer Badges & Branding -->
    <div style="border-top:1px solid #1e293b;padding-top:22px;display:flex;align-items:center;justify-content:space-between;gap:16px;position:relative;z-index:2">
      <div style="display:flex;flex-wrap:wrap;gap:10px">
        <span style="padding:8px 14px;border-radius:10px;background:rgba(59,130,246,0.16);border:1px solid rgba(59,130,246,0.42);font-size:13px;font-weight:800;letter-spacing:.05em;color:#60a5fa">${escapeHtml(archetype)}</span>
        ${badges.slice(0, 2).map(b => `<span style="padding:8px 14px;border-radius:10px;background:#131c31;border:1px solid #334155;font-size:13px;font-weight:800;color:#e2e8f0">${escapeHtml(b.title.toUpperCase())}</span>`).join('')}
      </div>
      <div style="text-align:right;flex-shrink:0">
        <div style="font-size:16px;font-weight:900;letter-spacing:.08em;color:#ffffff">YOUR STATS</div>
        <div style="font-family:'JetBrains Mono',monospace;font-size:12px;color:#64748b">statsyour.vercel.app</div>
      </div>
    </div>
  </div>`;
}

// Option 3: Scouting One-Pager (16:9 Landscape — 1600 x 900 px)
function _buildScoutingOnePagerHtml(d) {
  const { player, stats, share, teamRanks, eventRanks, eventSize, insights, scoringSources } = d;
  const r = stats.ratings;
  const h = stats.hybrid || {};
  const archetype = stats.archetype || 'ROTATION PLAYER';
  const scopeLabel = [state.prCompetition, state.prYear].filter(Boolean).join(' · ') || 'SCOUTING PROFILE';
  const jerseyTxt = player.number != null ? `#${player.number}` : 'PLAYER';
  const astToStr = h.astToRatio != null ? h.astToRatio.toFixed(2) : (stats.ast / Math.max(1, stats.tov)).toFixed(2);
  const usgStr = h.usgPctVal != null ? `${h.usgPctVal.toFixed(1)}%` : '—';
  const atRimStr = h.atRimFreq != null ? `${Math.round(h.atRimFreq)}%` : '—';
  const ftrStr = h.ftr != null ? h.ftr.toFixed(2) : '—';

  const splits = [
    { label: 'FG%', made: stats.fgm, att: stats.fga, pct: stats.fgPctVal, color: '#60a5fa' },
    { label: '2P%', made: stats.pm2, att: stats.pa2, pct: stats.p2PctVal, color: '#93c5fd' },
    { label: '3P%', made: stats.pm3, att: stats.pa3, pct: stats.p3PctVal, color: '#fbbf24' },
    { label: 'FT%', made: stats.ftm, att: stats.fta, pct: stats.ftPctVal, color: '#34d399' },
  ];

  return `
  <div style="width:1600px;height:900px;box-sizing:border-box;padding:42px 46px;background-color:#0b1120;background-image:radial-gradient(circle at 90% 8%, rgba(59,130,246,0.2), transparent 45%),linear-gradient(to right, rgba(255,255,255,0.022) 1px, transparent 1px),linear-gradient(to bottom, rgba(255,255,255,0.022) 1px, transparent 1px);background-size:100% 100%, 32px 32px, 32px 32px;color:#f8fafc;font-family:'Inter',system-ui,-apple-system,sans-serif;display:grid;grid-template-columns:1fr 1.06fr 1fr;gap:34px;border:2px solid #1e293b">

    <!-- COLUMN 1: Identity, OVR, 3 Pillar Grades, Shooting Splits & Scouting Verdict -->
    <div style="display:flex;flex-direction:column;gap:16px;border-right:1px solid #1e293b;padding-right:34px;min-width:0">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;flex-shrink:0">
        <span style="display:inline-flex;align-items:center;padding:5px 12px;border-radius:8px;background:rgba(59,130,246,0.18);border:1px solid rgba(59,130,246,0.45);font-size:11.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#60a5fa">${escapeHtml(scopeLabel)}</span>
        <span style="display:inline-flex;align-items:center;padding:5px 12px;border-radius:8px;background:rgba(16,185,129,0.14);border:1px solid rgba(16,185,129,0.4);font-size:11.5px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#34d399">${escapeHtml(archetype)}</span>
      </div>

      <div style="display:flex;align-items:center;gap:18px;flex-shrink:0">
        <div style="width:94px;height:94px;border-radius:20px;background:#131c31;border:2.5px solid #3b82f6;display:flex;flex-direction:column;align-items:center;justify-content:center;flex-shrink:0">
          <span style="font-size:11px;font-weight:800;letter-spacing:.1em;color:#94a3b8">OVR</span>
          <span style="font-family:'JetBrains Mono',monospace;font-size:40px;font-weight:900;line-height:1;color:#60a5fa;margin:2px 0">${r.ovr}</span>
          <span style="font-size:11px;font-weight:800;color:#34d399">${escapeHtml(r.ovrGrade)}</span>
        </div>
        <div style="min-width:0">
          <div style="font-family:'JetBrains Mono',monospace;font-size:14px;font-weight:800;color:#60a5fa">${escapeHtml(jerseyTxt)} · ${escapeHtml(player.position || 'ROSTER')}</div>
          <div style="font-size:28px;font-weight:900;line-height:1.15;color:#ffffff;margin-top:4px;word-break:break-word">${escapeHtml(player.name)}</div>
          <div style="font-size:14px;color:#94a3b8;margin-top:4px">${escapeHtml(player.team)} · ${player.gp}/${player.teamGp} GP</div>
        </div>
      </div>

      <!-- 3 Pillar Grades -->
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;text-align:center;flex-shrink:0">
        <div style="border-radius:14px;background:#131c31;border:1px solid #1e293b;padding:12px 8px">
          <div style="font-size:11px;font-weight:800;letter-spacing:.06em;color:#94a3b8">OFFENSE</div>
          <div style="font-size:26px;font-weight:900;color:#ffffff;margin-top:4px">${escapeHtml(r.offenseGrade)}</div>
        </div>
        <div style="border-radius:14px;background:#131c31;border:1px solid #1e293b;padding:12px 8px">
          <div style="font-size:11px;font-weight:800;letter-spacing:.06em;color:#94a3b8">IMPACT</div>
          <div style="font-size:26px;font-weight:900;color:#34d399;margin-top:4px">${escapeHtml(r.impactGrade)}</div>
        </div>
        <div style="border-radius:14px;background:#131c31;border:1px solid #1e293b;padding:12px 8px">
          <div style="font-size:11px;font-weight:800;letter-spacing:.06em;color:#94a3b8">DEFENSE</div>
          <div style="font-size:26px;font-weight:900;color:#fbbf24;margin-top:4px">${escapeHtml(r.defenseGrade)}</div>
        </div>
      </div>

      <!-- Compact 4-Column Shooting Splits -->
      <div style="border-radius:14px;background:#131c31;border:1px solid #1e293b;padding:14px 16px;flex-shrink:0">
        <div style="font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#94a3b8;margin-bottom:10px">SHOOTING SPLITS</div>
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;text-align:center">
          ${splits.map(sp => `
            <div style="border-radius:10px;background:#0b1120;border:1px solid #1e293b;padding:10px 4px">
              <div style="font-size:10.5px;font-weight:800;color:#94a3b8">${sp.label}</div>
              <div style="font-family:'JetBrains Mono',monospace;font-size:18px;font-weight:900;color:${sp.color};margin:3px 0">${fmtPct1(sp.pct)}</div>
              <div style="font-family:'JetBrains Mono',monospace;font-size:10.5px;color:#64748b">${sp.made}/${sp.att}</div>
            </div>
          `).join('')}
        </div>
      </div>

      <!-- Scouting Verdict (fills remaining height cleanly) -->
      <div style="flex:1;border-radius:16px;background:#131c31;border:1px solid #1e293b;padding:20px;display:flex;flex-direction:column;justify-content:center">
        <div style="font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#60a5fa;margin-bottom:8px">SCOUTING VERDICT</div>
        <div style="font-size:18px;font-weight:900;line-height:1.25;color:#ffffff">${escapeHtml(insights.verdictTitle)}</div>
        <div style="font-size:13.5px;color:#cbd5e1;line-height:1.6;margin-top:8px">${escapeHtml(insights.verdictDesc)}</div>
      </div>

      <div style="border-top:1px solid #1e293b;padding-top:14px;display:flex;justify-content:space-between;align-items:center;font-size:12px;flex-shrink:0">
        <span style="font-weight:900;letter-spacing:.08em;color:#ffffff">YOUR STATS</span>
        <span style="font-family:'JetBrains Mono',monospace;color:#94a3b8">TEAM #${teamRanks.ovr} · EVENT #${eventRanks.ovr}/${eventSize}</span>
      </div>
    </div>

    <!-- COLUMN 2: 7-Axis Skill Percentile Radar & Hybrid Efficiency -->
    <div style="display:flex;flex-direction:column;gap:16px;border-right:1px solid #1e293b;padding-right:34px;min-width:0">
      <div style="flex:1;display:flex;flex-direction:column;min-height:0">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-shrink:0">
          <span style="font-size:13px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#cbd5e1">SKILL PERCENTILE RADAR</span>
          <span style="font-size:12px;color:#64748b">vs Event Pool</span>
        </div>
        <div style="flex:1;border-radius:18px;background:#131c31;border:1px solid #1e293b;padding:16px 12px;display:flex;align-items:center;justify-content:center">
          ${_buildCardRadarSvg(stats.percentiles)}
        </div>
      </div>

      <div style="flex-shrink:0">
        <div style="font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#94a3b8;margin-bottom:10px">HYBRID EFFICIENCY &amp; ROLE</div>
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;text-align:center">
          <div style="border-radius:12px;background:#131c31;border:1px solid #1e293b;padding:14px 8px">
            <div style="font-size:11px;font-weight:700;color:#94a3b8">eFG%</div>
            <div style="font-family:'JetBrains Mono',monospace;font-size:20px;font-weight:900;color:#ffffff;margin-top:4px">${fmtPct1(stats.efgPctVal)}</div>
          </div>
          <div style="border-radius:12px;background:#131c31;border:1px solid #1e293b;padding:14px 8px">
            <div style="font-size:11px;font-weight:700;color:#94a3b8">TS%</div>
            <div style="font-family:'JetBrains Mono',monospace;font-size:20px;font-weight:900;color:#34d399;margin-top:4px">${fmtPct1(stats.tsPctVal)}</div>
          </div>
          <div style="border-radius:12px;background:#131c31;border:1px solid #1e293b;padding:14px 8px">
            <div style="font-size:11px;font-weight:700;color:#94a3b8">USG%</div>
            <div style="font-family:'JetBrains Mono',monospace;font-size:20px;font-weight:900;color:#60a5fa;margin-top:4px">${usgStr}</div>
          </div>
          <div style="border-radius:12px;background:#131c31;border:1px solid #1e293b;padding:14px 8px">
            <div style="font-size:11px;font-weight:700;color:#94a3b8">AST/TO</div>
            <div style="font-family:'JetBrains Mono',monospace;font-size:20px;font-weight:900;color:#fbbf24;margin-top:4px">${astToStr}</div>
          </div>
        </div>
      </div>
    </div>

    <!-- COLUMN 3: Per-Game Averages, Shot Map & Scoring Mix -->
    <div style="display:flex;flex-direction:column;gap:16px;min-width:0">
      <div style="flex-shrink:0">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
          <span style="font-size:13px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#cbd5e1">PER GAME AVERAGES</span>
          <span style="font-family:'JetBrains Mono',monospace;font-size:12px;color:#94a3b8">${escapeHtml(player.minPerGame)} MIN/G · ${share.pts.toFixed(1)}% PTS</span>
        </div>
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;text-align:center">
          <div style="border-radius:14px;background:#131c31;border:1px solid #1e293b;padding:14px 6px">
            <div style="font-family:'JetBrains Mono',monospace;font-size:26px;font-weight:900;color:#60a5fa">${fmt1(stats.ppg)}</div>
            <div style="font-size:11px;font-weight:800;color:#94a3b8;margin-top:4px">PTS</div>
          </div>
          <div style="border-radius:14px;background:#131c31;border:1px solid #1e293b;padding:14px 6px">
            <div style="font-family:'JetBrains Mono',monospace;font-size:26px;font-weight:900;color:#ffffff">${fmt1(stats.rpg)}</div>
            <div style="font-size:11px;font-weight:800;color:#94a3b8;margin-top:4px">REB</div>
          </div>
          <div style="border-radius:14px;background:#131c31;border:1px solid #1e293b;padding:14px 6px">
            <div style="font-family:'JetBrains Mono',monospace;font-size:26px;font-weight:900;color:#ffffff">${fmt1(stats.apg)}</div>
            <div style="font-size:11px;font-weight:800;color:#94a3b8;margin-top:4px">AST</div>
          </div>
          <div style="border-radius:14px;background:#131c31;border:1px solid #1e293b;padding:14px 6px">
            <div style="font-family:'JetBrains Mono',monospace;font-size:26px;font-weight:900;color:#34d399">${fmt1(stats.effPg)}</div>
            <div style="font-size:11px;font-weight:800;color:#94a3b8;margin-top:4px">EFF</div>
          </div>
        </div>
      </div>

      <div style="flex:1;display:flex;flex-direction:column;justify-content:center;min-height:0">
        ${_buildCardMiniCourtHtml(d)}
      </div>

      <!-- Scoring Breakdown Bar + Compact Footer Strip -->
      <div style="border-radius:14px;background:#131c31;border:1px solid #1e293b;padding:14px 16px;flex-shrink:0">
        <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:800;color:#94a3b8;margin-bottom:8px">
          <span>SCORING MIX</span>
          <span style="font-family:'JetBrains Mono',monospace;color:#cbd5e1">2P ${Math.round(scoringSources.pct2)}% · 3P ${Math.round(scoringSources.pct3)}% · FT ${Math.round(scoringSources.pctFt)}%</span>
        </div>
        <div style="height:10px;border-radius:999px;overflow:hidden;display:flex;background:#0b1120">
          <div style="width:${scoringSources.pct2.toFixed(1)}%;background:#3b82f6"></div>
          <div style="width:${scoringSources.pct3.toFixed(1)}%;background:#f59e0b"></div>
          <div style="width:${scoringSources.pctFt.toFixed(1)}%;background:#cbd5e1"></div>
        </div>
        <div style="border-top:1px solid #1e293b;margin-top:12px;padding-top:10px;display:grid;grid-template-columns:repeat(3,1fr);gap:8px;text-align:center;font-family:'JetBrains Mono',monospace">
          <div>
            <div style="font-size:10px;color:#94a3b8;font-weight:700">AT-RIM FREQ</div>
            <div style="font-size:14px;font-weight:900;color:#60a5fa;margin-top:2px">${atRimStr}</div>
          </div>
          <div>
            <div style="font-size:10px;color:#94a3b8;font-weight:700">FTr</div>
            <div style="font-size:14px;font-weight:900;color:#ffffff;margin-top:2px">${ftrStr}</div>
          </div>
          <div>
            <div style="font-size:10px;color:#94a3b8;font-weight:700">STOCKS/G</div>
            <div style="font-size:14px;font-weight:900;color:#34d399;margin-top:2px">${fmt1(stats.stocksPg)}</div>
          </div>
        </div>
      </div>
    </div>
  </div>`;
}

function closePlayerCardPreviewModal() {
  document.getElementById('ys-pr-card-preview-modal')?.remove();
}

function openPlayerCardPreviewModal() {
  if (!_latestPlayerReport) return;
  closePlayerCardPreviewModal();
  const fmt = _getSelectedCardFormat();
  const isLandscape = fmt === 'scouting-16x9';
  const cardW = isLandscape ? 1600 : 1080;
  const cardH = isLandscape ? 900 : 1350;
  const maxStageW = Math.min(window.innerWidth - 72, 900);
  const maxStageH = Math.min(window.innerHeight - 170, 620);
  const scale = Math.min(maxStageW / cardW, maxStageH / cardH, 1);
  const scaledW = Math.round(cardW * scale);
  const scaledH = Math.round(cardH * scale);
  const cardMarkup = isLandscape
    ? _buildScoutingOnePagerHtml(_latestPlayerReport)
    : _buildProTradingCardHtml(_latestPlayerReport);

  const modal = document.createElement('div');
  modal.id = 'ys-pr-card-preview-modal';
  modal.className = 'fixed inset-0 z-[9999] bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4';
  modal.onclick = (e) => {
    if (e.target === modal) closePlayerCardPreviewModal();
  };
  modal.innerHTML = `
    <div class="w-full max-w-[980px] max-h-[92vh] flex flex-col rounded-2xl border border-border-subtle bg-surface shadow-2xl overflow-hidden">
      <div class="px-4 py-3.5 border-b border-border-subtle flex items-center justify-between gap-2.5 flex-wrap">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="text-[13px] font-extrabold text-slate-50">Player Card Export Preview</span>
          <div class="inline-flex gap-1 p-1 rounded-xl bg-elevated border border-border-subtle">
            <button type="button" class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${!isLandscape ? 'bg-brand text-white' : 'text-slate-300 hover:bg-card hover:text-white'}" onclick="changePlayerCardFormat('pro-4x5')">${iconCard(14)} Pro Card (4:5)</button>
            <button type="button" class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${isLandscape ? 'bg-brand text-white' : 'text-slate-300 hover:bg-card hover:text-white'}" onclick="changePlayerCardFormat('scouting-16x9')">${iconStats(14)} Scouting Sheet (16:9)</button>
          </div>
          <div class="inline-flex gap-1 p-1 rounded-xl bg-elevated border border-border-subtle">
            <button type="button" class="inline-flex items-center px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${_playerCardCourtMode === 'dots' ? 'bg-brand text-white' : 'text-slate-300 hover:bg-card hover:text-white'}" onclick="changePlayerCardCourtMode('dots')">Dots</button>
            <button type="button" class="inline-flex items-center px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${_playerCardCourtMode === 'heatmap' ? 'bg-brand text-white' : 'text-slate-300 hover:bg-card hover:text-white'}" onclick="changePlayerCardCourtMode('heatmap')">Heatmap + %</button>
          </div>
        </div>
        <div class="flex items-center gap-2">
          <button type="button" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-brand hover:bg-blue-500 text-white transition-colors" onclick="exportPlayerReportJpg('${fmt}')">${iconDownload(14)} Download JPG</button>
          <button type="button" class="inline-flex items-center justify-center p-1.5 rounded-lg bg-elevated hover:bg-card border border-border-subtle text-slate-300 hover:text-white transition-colors" aria-label="Close preview" onclick="closePlayerCardPreviewModal()">${iconX(14)}</button>
        </div>
      </div>
      <div class="flex-1 overflow-auto p-5 flex items-start justify-center bg-[#060a14]">
        <div style="width:${scaledW}px;height:${scaledH}px;position:relative;overflow:hidden;border-radius:14px;box-shadow:0 20px 50px rgba(0,0,0,0.65)">
          <div style="width:${cardW}px;height:${cardH}px;transform:scale(${scale.toFixed(4)});transform-origin:top left">
            ${cardMarkup}
          </div>
        </div>
      </div>
    </div>`;
  document.body.append(modal);
}

async function resetPlayerReportFilters() {
  state.prYear = '';
  state.prCompetition = '';
  state.prLevel = '';
  state.prAgeGroup = '';
  state.prGender = '';
  state.prTeam = '';
  setActiveTeam('');
  state.prPlayer = '';
  await renderPlayerReportPage();
}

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
    const nextTeam = decodeURIComponent(value);
    state.prTeam = setActiveTeam(nextTeam);
    if (nextTeam) {
      state.prPlayer = '';
      _autoPickPlayer = true;
    } else {
      _autoPickPlayer = false;
    }
  }
  if (type === 'player') state.prPlayer = decodeURIComponent(value);
  if ((type === 'player' && state.prPlayer) || (type === 'team' && state.prTeam)) {
    const loaderHtml = '<div class="rounded-2xl border border-border-subtle bg-surface px-6 py-12 flex items-center justify-center"><div class="loading"><div class="spinner"></div> Loading player report…</div></div>';
    const exportRoot = document.getElementById('pr-export-root');
    if (exportRoot) {
      exportRoot.innerHTML = loaderHtml;
    } else {
      const container = document.querySelector('#content > div');
      if (container && container.lastElementChild) {
        container.lastElementChild.outerHTML = loaderHtml;
      }
    }
    await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
  }
  await renderPlayerReportPage();
}

function _renderPlayerReportTabBody(report, activeTab) {
  if (activeTab === 'detail') return renderDetailTab(report);
  if (activeTab === 'team') return renderTeamContributionTab(report);
  if (activeTab === 'rating') return renderRatingTab(report);
  return renderRecapTab(report);
}

async function changePlayerReportTab(tab) {
  state.prTab = tab;
  const bodyEl = document.getElementById('pr-tab-body');
  if (_latestPlayerReport && bodyEl) {
    const activeTab = ['detail', 'team', 'rating', 'recap'].includes(tab) ? tab : 'detail';
    document.querySelectorAll('[data-pr-tab]').forEach(btn => {
      const isActive = btn.getAttribute('data-pr-tab') === activeTab;
      btn.className = `inline-flex items-center gap-1.5 px-[13px] py-[7px] rounded-[9px] text-[12.5px] font-bold whitespace-nowrap cursor-pointer border transition-all ${isActive ? 'text-blue-300 bg-brand/20 border-blue-500/45' : 'text-slate-400 bg-transparent border-transparent hover:text-slate-50 hover:bg-slate-800/65'}`;
    });
    bodyEl.innerHTML = _renderPlayerReportTabBody(_latestPlayerReport, activeTab);
    return;
  }
  await renderPlayerReportPage();
}

async function exportPlayerReportJpg(formatOverride) {
  if (!_latestPlayerReport) return;
  const fmt = formatOverride || _getSelectedCardFormat();
  const isLandscape = fmt === 'scouting-16x9';
  const cardW = isLandscape ? 1600 : 1080;
  const cardH = isLandscape ? 900 : 1350;

  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-12000px;top:0;width:${cardW}px;height:${cardH}px;z-index:-1;pointer-events:none;background:#0b1120;`;
  host.innerHTML = isLandscape
    ? _buildScoutingOnePagerHtml(_latestPlayerReport)
    : _buildProTradingCardHtml(_latestPlayerReport);
  document.body.append(host);

  try {
    if (document.fonts?.ready) {
      await Promise.race([
        document.fonts.ready,
        new Promise(resolve => setTimeout(resolve, 350)),
      ]);
    }
    const targetEl = host.firstElementChild || host;
    const tag = isLandscape ? 'scouting_16x9' : 'card_4x5';
    const scope = [state.prYear, state.prCompetition, state.prTeam, tag].filter(Boolean).join('_');
    await downloadElementAsJpg(targetEl, state.prPlayer || 'player_report', scope);
    toast(`${isLandscape ? 'Scouting Sheet (16:9)' : 'Pro Card (4:5)'} JPG downloaded!`, 'success');
  } catch (err) {
    console.error('[PlayerReport] JPG export error:', err);
    toast('Failed to generate JPG', 'error');
  } finally {
    host.remove();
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
  if (typeof window !== 'undefined' && typeof window.ensureMatchShotsLoaded === 'function') {
    await window.ensureMatchShotsLoaded();
  }
  const rows = await txGetAll('match_shots').catch(() => []);
  _cachedMatchShots = rows;
  _cachedMatchShotsAt = now;
  return rows;
}

let _prBaseCache = { rev: -1, data: null };
let _prRosterAggCache = { key: '', rows: null };
let _prScopedShotsCache = { key: '', rows: null };
const _prReportCache = new Map();

async function _getPlayerReportBaseData() {
  const rev = (typeof window !== 'undefined' && typeof window.getDbRevision === 'function')
    ? window.getDbRevision()
    : -1;
  if (rev >= 0 && _prBaseCache.rev === rev && _prBaseCache.data) {
    return _prBaseCache.data;
  }

  const [players, matches, rosters, pmsList] = await Promise.all([
    txGetAll('players'),
    txGetAll('matches'),
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
  ]);
  const done = matches.filter(m => m.status === 'completed' || m.status === 'archived');
  if (!done.length) {
    const empty = { empty: true, players, rosters, pmsMap: {}, gsMap: {}, metaByMatch: {}, reportMatches: [], filterRows: [] };
    if (rev >= 0) _prBaseCache = { rev, data: empty };
    return empty;
  }

  const { gsMap, metaByMatch } = await loadMatchMetaMap(done, getSetting);
  const reportMatches = dedupeMatchesBySourceId(done, gsMap);
  const filterRows = reportMatches.flatMap(m => {
    const meta = metaByMatch[m.id] || {};
    const base = { year: meta.year || '', competition: meta.competition || m.competition || '', level: meta.level || m.level || '', gender: meta.gender || '' };
    return [...new Set([m.home_team, m.opponent].filter(Boolean))].map(team => ({ ...base, team }));
  });
  const pmsMap = Object.fromEntries(pmsList.map(s => [`${s.match_id}_${s.player_id}`, s]));

  const data = { empty: false, players, rosters, pmsMap, gsMap, metaByMatch, reportMatches, filterRows };
  if (rev >= 0) _prBaseCache = { rev, data };
  return data;
}

export async function renderPlayerReportPage() {
  syncActiveTeam('prTeam');
  const content = document.getElementById('content');
  const {
    empty, players, rosters, pmsMap, gsMap, metaByMatch, reportMatches, filterRows,
  } = await _getPlayerReportBaseData();

  if (empty) {
    content.innerHTML = `<div class="flex flex-col gap-5"><section class="px-6 py-11 rounded-2xl border border-border-subtle bg-surface text-center"><div class="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-elevated border border-border-subtle text-brand-light mb-3">${iconStats(24)}</div><div class="text-base font-bold text-slate-100">No completed matches yet</div></section></div>`;
    return;
  }

  const filterOptions = getFacetedFilterOptions(filterRows, { year: state.prYear, competition: state.prCompetition, level: state.prLevel, gender: state.prGender, team: state.prTeam });

  const years = filterOptions.year.sort((a, b) => b.localeCompare(a));
  if (state.prYear && !years.includes(state.prYear)) state.prYear = '';

  const preCompScoped = filterMatchesByScope(reportMatches, metaByMatch, {
    year: state.prYear,
    level: state.prLevel,
    ageGroup: state.prAgeGroup,
    gender: state.prGender,
  });
  const comps = filterOptions.competition.sort((a, b) => a.localeCompare(b));
  if (state.prCompetition && !comps.includes(state.prCompetition)) {
    state.prCompetition = '';
  }

  const scoped = filterMatchesByScope(preCompScoped, metaByMatch, {
    competition: state.prCompetition,
  });

  const teams = filterOptions.team.sort((a, b) => a.localeCompare(b));
  let availableYears = years;
  let availableComps = comps;
  let availableLevels = filterOptions.level;
  let availableGenders = filterOptions.gender;
  let availableTeams = teams;
  if (state.prTeam && !teams.includes(state.prTeam)) {
    state.prTeam = '';
    state.prPlayer = '';
    setActiveTeam('');
  }
  if (!state.prTeam && teams.length === 1) {
    state.prTeam = teams[0];
    _autoPickPlayer = true;
  }

  const rev = (typeof window !== 'undefined' && typeof window.getDbRevision === 'function')
    ? window.getDbRevision()
    : -1;
  const rosterAggKey = `${rev}:${state.prYear}|${state.prCompetition}|${state.prLevel}|${state.prAgeGroup}|${state.prGender}|${state.prTeam}`;
  let rawTeamPlayers;
  if (rev >= 0 && _prRosterAggCache.key === rosterAggKey && _prRosterAggCache.rows) {
    rawTeamPlayers = _prRosterAggCache.rows;
  } else {
    rawTeamPlayers = state.prTeam
      ? aggregatePlayerStats(
        scoped.filter(m => m.home_team === state.prTeam || m.opponent === state.prTeam),
        { gsMap, players, rosters, pmsMap, teamFilter: state.prTeam },
      )
      : aggregatePlayerStats(scoped, { gsMap, players, rosters, pmsMap });
    if (rev >= 0) _prRosterAggCache = { key: rosterAggKey, rows: rawTeamPlayers };
  }
  const teamPlayersByName = new Map();
  for (const p of rawTeamPlayers) {
    const key = String(p.name || '').trim().toLowerCase();
    if (key && !teamPlayersByName.has(key)) teamPlayersByName.set(key, p);
  }
  const teamPlayers = [...teamPlayersByName.values()].sort((a, b) => a.name.localeCompare(b.name));

  if (state.prPlayer && !teamPlayers.some(p => p.name.toLowerCase() === state.prPlayer.toLowerCase())) {
    state.prPlayer = '';
  }
  if (!state.prPlayer && _autoPickPlayer && teamPlayers.length) {
    state.prPlayer = [...teamPlayers].sort((a, b) => b.effPg - a.effPg)[0].name;
  }
  _autoPickPlayer = false;

  if (state.prPlayer) {
    const playerMatches = filterMatchesByPlayer(reportMatches, {
      gsMap,
      players,
      rosters,
      pmsMap,
      teamFilter: state.prTeam,
      playerName: state.prPlayer,
    });
    const playerFilterRows = playerMatches.flatMap(m => {
      const meta = metaByMatch[m.id] || {};
      const base = {
        year: meta.year || '',
        competition: meta.competition || m.competition || '',
        level: meta.level || m.level || '',
        gender: meta.gender || '',
      };
      const rowTeams = state.prTeam
        ? [state.prTeam]
        : [...new Set([m.home_team, m.opponent].filter(Boolean))];
      return rowTeams.map(team => ({ ...base, team }));
    });
    const playerFilterOptions = getFacetedFilterOptions(playerFilterRows, {
      year: state.prYear,
      competition: state.prCompetition,
      level: state.prLevel,
      gender: state.prGender,
      team: state.prTeam,
    });
    availableYears = playerFilterOptions.year.sort((a, b) => b.localeCompare(a));
    availableComps = playerFilterOptions.competition.sort((a, b) => a.localeCompare(b));
    availableLevels = playerFilterOptions.level;
    availableGenders = playerFilterOptions.gender;
    if (!state.prTeam) {
      availableTeams = playerFilterOptions.team.sort((a, b) => a.localeCompare(b));
    }
  }

  const hasActiveFilter = Boolean(
    state.prYear || state.prCompetition || state.prLevel || state.prAgeGroup || state.prGender || state.prTeam || state.prPlayer,
  );
  const selectedCardFmt = _getSelectedCardFormat();

  const filterColumnsClass = state.prLevel === 'Club'
    ? 'mt-4 pt-4 gap-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 border-t border-border-subtle'
    : 'mt-4 pt-4 gap-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 border-t border-border-subtle';
  const selectClass = 'h-9 px-3 text-[13px] rounded-[10px] bg-elevated border border-border-subtle text-slate-100 w-full focus:outline-none focus:border-brand disabled:opacity-50';
  const filterBar = `
    <section class="p-4 sm:px-5 sm:py-4 rounded-xl border border-border-subtle bg-surface">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <span class="px-2 py-0.5 rounded-md bg-blue-600/20 border border-blue-500/40 text-brand-light text-[10px] font-extrabold tracking-wider uppercase">YOUR STATS</span>
            <span class="text-xs font-extrabold tracking-wider uppercase text-slate-300">PLAYER REPORT</span>
          </div>
          <h1 class="text-lg sm:text-xl font-extrabold text-white tracking-tight mt-1 mb-0">Player Performance</h1>
          <div class="text-xs text-slate-400 mt-0.5">Filter by season, competition, team &amp; player</div>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          ${hasActiveFilter ? `<button type="button" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-elevated hover:bg-card border border-border-subtle text-slate-200 transition-colors" onclick="resetPlayerReportFilters()">${iconReset(14)} Reset Filters</button>` : ''}
          ${state.prPlayer ? `
            <div class="inline-flex items-center gap-2 flex-wrap">
              <select class="h-8 px-2.5 text-xs font-bold rounded-lg bg-elevated border border-border-subtle text-slate-200 focus:outline-none focus:border-brand" aria-label="Player Card Format" onchange="changePlayerCardFormat(this.value)">
                <option value="pro-4x5" ${selectedCardFmt === 'pro-4x5' ? 'selected' : ''}>Pro Card (4:5 IG)</option>
                <option value="scouting-16x9" ${selectedCardFmt === 'scouting-16x9' ? 'selected' : ''}>Scouting Sheet (16:9)</option>
              </select>
              <button type="button" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-elevated hover:bg-card border border-border-subtle text-slate-200 transition-colors" onclick="openPlayerCardPreviewModal()">${iconCard(14)} Preview</button>
              <button type="button" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-brand hover:bg-blue-500 text-white transition-colors" onclick="exportPlayerReportJpg()">${iconDownload(14)} Download JPG</button>
            </div>` : ''}
        </div>
      </div>

      <div class="${filterColumnsClass}">
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Year</span>
          <select class="${selectClass}" onchange="changePlayerReportFilter('year', this.value)">
            <option value="">All Years</option>
            ${availableYears.map(y => `<option value="${y}" ${state.prYear === y ? 'selected' : ''}>${y}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Competition</span>
          <select class="${selectClass}" onchange="changePlayerReportFilter('comp', this.value)">
            <option value="">All Competitions</option>
            ${availableComps.map(c => `<option value="${encodeURIComponent(c)}" ${state.prCompetition === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Level</span>
          <select class="${selectClass}" onchange="changePlayerReportFilter('level', this.value)">
            <option value="">All Levels</option>
            ${availableLevels.map(lv => `<option value="${lv}" ${state.prLevel === lv ? 'selected' : ''}>${lv}</option>`).join('')}
          </select>
        </label>
        ${state.prLevel === 'Club' ? `
          <label class="flex flex-col gap-1.5">
            <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Age Group</span>
            <select class="${selectClass}" onchange="changePlayerReportFilter('ageGroup', this.value)">
              <option value="">All U8–U18</option>
              ${BSM_CLUB_AGES.map(a => `<option value="${a}" ${state.prAgeGroup === a ? 'selected' : ''}>${a}</option>`).join('')}
            </select>
          </label>` : ''}
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Gender</span>
          <select class="${selectClass}" onchange="changePlayerReportFilter('gender', this.value)">
            <option value="">All Genders</option>
            ${availableGenders.map(g => `<option value="${g}" ${state.prGender === g ? 'selected' : ''}>${g === 'Putra' ? 'Men' : g === 'Putri' ? 'Women' : g}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-brand-light">Team</span>
          <select class="${selectClass}" onchange="changePlayerReportFilter('team', this.value)">
            <option value="">All Teams</option>
            ${availableTeams.map(t => `<option value="${encodeURIComponent(t)}" ${state.prTeam === t ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-brand-light">Player</span>
          <select class="${selectClass}" onchange="changePlayerReportFilter('player', this.value)" ${!teamPlayers.length ? 'disabled' : ''}>
            <option value="">— Select Player —</option>
            ${teamPlayers.map(p => `<option value="${encodeURIComponent(p.name)}" ${state.prPlayer.toLowerCase() === p.name.toLowerCase() ? 'selected' : ''}>${p.number != null ? `#${p.number} ` : ''}${escapeHtml(p.name)}</option>`).join('')}
          </select>
        </label>
      </div>
    </section>`;

  if (!state.prPlayer) {
    _latestPlayerReport = null;
    content.innerHTML = `<div class="flex flex-col gap-5">${filterBar}
      <section class="px-6 py-11 rounded-2xl border border-border-subtle bg-surface text-center">
        <div class="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-elevated border border-border-subtle text-brand-light mb-3">${iconUsers(24)}</div>
        <div class="text-base font-bold text-slate-100">Select Team or Player</div>
        <div class="text-[13px] text-slate-400 mt-1">Choose a team to filter its roster, or pick any player directly to view all their games.</div>
      </section></div>`;
    return;
  }

  const scopeKey = `${rev}:${state.prYear}|${state.prCompetition}|${state.prLevel}|${state.prAgeGroup}|${state.prGender}|${state.prTeam}`;
  const playerCacheKey = `${scopeKey}|${String(state.prPlayer || '').trim().toLowerCase()}`;
  if (rev >= 0 && _prReportCache.has(playerCacheKey)) {
    const cachedReport = _prReportCache.get(playerCacheKey);
    _latestPlayerReport = cachedReport;
    const tabs = [
      ['detail', `${iconStats(14)} Performance Detail`],
      ['team', `${iconUsers(14)} Team Contribution`],
      ['rating', `${iconTrophy(14)} Player Rating`],
      ['recap', `${iconTarget(14)} Recap & Insights`],
    ];
    const activeTab = tabs.some(([id]) => id === state.prTab) ? state.prTab : 'detail';
    const body = _renderPlayerReportTabBody(cachedReport, activeTab);
    const ovrVal = cachedReport.stats?.ratings?.ovr;
    content.innerHTML = `<div class="flex flex-col gap-5">${filterBar}
    <div id="pr-export-root">
      <div class="mb-4 p-4 sm:px-5 sm:py-4 border border-border-subtle rounded-2xl bg-surface flex justify-between items-center flex-wrap gap-3.5">
        <div style="display:flex;align-items:center;gap:12px;min-width:0">
          <div class="inline-flex items-center justify-center min-w-[44px] h-11 px-2.5 rounded-xl bg-brand/16 border border-blue-500/40 text-blue-400 font-mono text-base font-extrabold shrink-0">${cachedReport.player.number != null ? `#${cachedReport.player.number}` : 'PL'}</div>
          <div style="min-width:0">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <span style="font-size:19px;font-weight:900;color:#f8fafc;line-height:1.2">${escapeHtml(cachedReport.player.name)}</span>
              ${ovrVal != null ? `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 font-mono text-[11px] font-extrabold">OVR ${ovrVal}</span>` : ''}
            </div>
            <div style="font-size:12px;color:#94a3b8;margin-top:3px">
              <strong style="color:#cbd5e1">${escapeHtml(cachedReport.player.team)}</strong>${state.prCompetition ? ` · ${escapeHtml(state.prCompetition)}` : ''}${state.prYear ? ` · ${escapeHtml(state.prYear)}` : ''} · ${cachedReport.player.gp} GP
            </div>
          </div>
        </div>
        <div class="inline-flex items-center gap-1.5 p-1 rounded-xl bg-[#131c31] border border-border-subtle max-w-full overflow-x-auto" role="tablist" data-export-ignore="true">
          ${tabs.map(([id, label]) => `
            <button type="button" data-pr-tab="${id}" class="inline-flex items-center gap-1.5 px-[13px] py-[7px] rounded-[9px] text-[12.5px] font-bold whitespace-nowrap cursor-pointer border transition-all ${activeTab === id ? 'text-blue-300 bg-brand/20 border-blue-500/45' : 'text-slate-400 bg-transparent border-transparent hover:text-slate-50 hover:bg-slate-800/65'}" onclick="changePlayerReportTab('${id}')">${label}</button>
          `).join('')}
        </div>
      </div>
      <div id="pr-tab-body">${body}</div>
    </div></div>`;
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
    _latestPlayerReport = null;
    content.innerHTML = `<div class="flex flex-col gap-5">${filterBar}<section class="px-6 py-11 rounded-2xl border border-border-subtle bg-surface text-center"><div class="text-base font-bold text-slate-100">No player data found for the selected filters</div></section></div>`;
    return;
  }

  const matchShots = await _loadMatchShotsCached();

  const scopedShotsKey = `${scopeKey}:${matchShots.length}`;
  let eventShots;
  if (_prScopedShotsCache.key === scopedShotsKey && _prScopedShotsCache.rows) {
    eventShots = _prScopedShotsCache.rows;
  } else {
    const scopedMatchIds = new Set(scoped.map(m => String(m.id || '')).filter(Boolean));
    const scopedGsIds = new Set(
      scoped.map(m => {
        const gs = gsMap[m.id];
        const raw = m?.gs_match_id ?? m?.external_id ?? gs?.gsMatchId ?? gs?.matchId ?? '';
        if (raw !== '' && raw != null) return String(raw).trim();
        const hit = String(m?.id || '').match(/(\d{5,})$/);
        return hit ? hit[1] : '';
      }).filter(Boolean),
    );
    eventShots = matchShots.filter(s =>
      scopedGsIds.has(String(s.gs_match_id || '')) || scopedMatchIds.has(String(s.match_id || s.matchId || '')),
    );
    _prScopedShotsCache = { key: scopedShotsKey, rows: eventShots };
  }
  const normName = str => String(str || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const targetTeam = normName(state.prTeam);
  const targetPlayer = normName(report.player.name);
  const targetNo = report.player.number != null ? String(report.player.number).trim() : '';

  report.eventShots = eventShots;
  report.playerShots = eventShots.filter(s => {
    const st = normName(s.team_name);
    if (st && targetTeam && st !== targetTeam && !st.includes(targetTeam) && !targetTeam.includes(st)) return false;
    if (targetTeam && targetNo && s.player_number != null && String(s.player_number).trim() === targetNo) return true;
    return normName(s.player_name) === targetPlayer;
  });
  if (report.stats?.hybrid) {
    report.stats.hybrid.atRimFreq = computeAtRimFreq(report.playerShots, report.stats.pa2, report.stats.fga);
    report.stats.archetype = derivePlayerArchetype(report.stats);
  }
  _latestPlayerReport = report;
  if (rev >= 0) {
    if (_prReportCache.size >= 20) _prReportCache.delete(_prReportCache.keys().next().value);
    _prReportCache.set(playerCacheKey, report);
  }

  const tabs = [
    ['detail', `${iconStats(14)} Performance Detail`],
    ['team', `${iconUsers(14)} Team Contribution`],
    ['rating', `${iconTrophy(14)} Player Rating`],
    ['recap', `${iconTarget(14)} Recap & Insights`],
  ];
  const activeTab = tabs.some(([id]) => id === state.prTab) ? state.prTab : 'detail';

  const body = _renderPlayerReportTabBody(report, activeTab);

  const ovrVal = report.stats?.ratings?.ovr;

  content.innerHTML = `<div class="flex flex-col gap-5">${filterBar}
    <div id="pr-export-root">
      <div class="mb-4 p-4 sm:px-5 sm:py-4 border border-border-subtle rounded-2xl bg-surface flex justify-between items-center flex-wrap gap-3.5">
        <div style="display:flex;align-items:center;gap:12px;min-width:0">
          <div class="inline-flex items-center justify-center min-w-[44px] h-11 px-2.5 rounded-xl bg-brand/16 border border-blue-500/40 text-blue-400 font-mono text-base font-extrabold shrink-0">${report.player.number != null ? `#${report.player.number}` : 'PL'}</div>
          <div style="min-width:0">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <span style="font-size:19px;font-weight:900;color:#f8fafc;line-height:1.2">${escapeHtml(report.player.name)}</span>
              ${ovrVal != null ? `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 font-mono text-[11px] font-extrabold">OVR ${ovrVal}</span>` : ''}
            </div>
            <div style="font-size:12px;color:#94a3b8;margin-top:3px">
              <strong style="color:#cbd5e1">${escapeHtml(report.player.team)}</strong>${state.prCompetition ? ` · ${escapeHtml(state.prCompetition)}` : ''}${state.prYear ? ` · ${escapeHtml(state.prYear)}` : ''} · ${report.player.gp} GP
            </div>
          </div>
        </div>
        <div class="inline-flex items-center gap-1.5 p-1 rounded-xl bg-[#131c31] border border-border-subtle max-w-full overflow-x-auto" role="tablist" data-export-ignore="true">
          ${tabs.map(([id, label]) => `
            <button type="button" data-pr-tab="${id}" class="inline-flex items-center gap-1.5 px-[13px] py-[7px] rounded-[9px] text-[12.5px] font-bold whitespace-nowrap cursor-pointer border transition-all ${activeTab === id ? 'text-blue-300 bg-brand/20 border-blue-500/45' : 'text-slate-400 bg-transparent border-transparent hover:text-slate-50 hover:bg-slate-800/65'}" onclick="changePlayerReportTab('${id}')">${label}</button>
          `).join('')}
        </div>
      </div>
      <div id="pr-tab-body">${body}</div>
    </div></div>`;
}

Object.assign(window, {
  resetPlayerReportFilters,
  changePlayerReportFilter,
  changePlayerReportTab,
  changePlayerCardFormat,
  changePlayerCardCourtMode,
  openPlayerCardPreviewModal,
  closePlayerCardPreviewModal,
  exportPlayerReportJpg,
  renderPlayerReportPage,
});
