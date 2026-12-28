import { state } from '../../../../shared/config/state.js';
import { escapeHtml, toast } from '../../../../shared/ui/ui.js';
import { downloadElementAsJpg } from '../player-report.js';
import { buildHexHeatmapMarkup, buildHalfCourtSvgMarkup, buildCompactZoneGridHtml, extractShotHalfCourtPoint } from '../../stats/shot-heatmap.js';
import { iconCard, iconStats, iconDownload, iconX } from '../../../../shared/ui/icons.js';
import { fmt1, fmtPct, fmtPct1, formatShortTeamCode } from './formatters.js';

export const _PR_CARD_FORMAT_KEY = 'ys_pr_card_format';

export function _getSelectedCardFormat() {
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
function _buildCardMiniCourtHtml(d, { maxWidth = '340px', courtMode = 'dots' } = {}) {
  const shots = d.playerShots || [];
  const { stats } = d;
  if (shots.length) {
    const made = shots.filter(s => s.made).length;
    const fgPct = ((made / shots.length) * 100).toFixed(1);
    const courtMaxW = maxWidth === '340px' ? '265px' : maxWidth;
    const zoneGrid = buildCompactZoneGridHtml(shots);

    if (courtMode === 'heatmap') {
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
export function _buildProTradingCardHtml(d, courtMode = 'dots') {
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
      ${d.playerShots?.length ? `<div>${_buildCardMiniCourtHtml(d, { maxWidth: '240px', courtMode })}</div>` : ''}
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
export function _buildScoutingOnePagerHtml(d, courtMode = 'dots') {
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
        ${_buildCardMiniCourtHtml(d, { courtMode })}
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

export function closePlayerCardPreviewModal() {
  document.getElementById('ys-pr-card-preview-modal')?.remove();
}

export function openPlayerCardPreviewModal(report, courtMode = 'dots') {
  if (!report) return;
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
    ? _buildScoutingOnePagerHtml(report, courtMode)
    : _buildProTradingCardHtml(report, courtMode);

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
            <button type="button" class="inline-flex items-center px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${courtMode === 'dots' ? 'bg-brand text-white' : 'text-slate-300 hover:bg-card hover:text-white'}" onclick="changePlayerCardCourtMode('dots')">Dots</button>
            <button type="button" class="inline-flex items-center px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${courtMode === 'heatmap' ? 'bg-brand text-white' : 'text-slate-300 hover:bg-card hover:text-white'}" onclick="changePlayerCardCourtMode('heatmap')">Heatmap + %</button>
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

export async function exportPlayerReportJpg(report, formatOverride, courtMode = 'dots') {
  if (!report) return;
  const fmt = formatOverride || _getSelectedCardFormat();
  const isLandscape = fmt === 'scouting-16x9';
  const cardW = isLandscape ? 1600 : 1080;
  const cardH = isLandscape ? 900 : 1350;

  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-12000px;top:0;width:${cardW}px;height:${cardH}px;z-index:-1;pointer-events:none;background:#0b1120;`;
  host.innerHTML = isLandscape
    ? _buildScoutingOnePagerHtml(report, courtMode)
    : _buildProTradingCardHtml(report, courtMode);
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
