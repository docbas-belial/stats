import { escapeHtml } from '../../../../shared/ui/ui.js';

export const fmt1 = v => (v == null || Number.isNaN(v) ? '—' : Number(v).toFixed(1));
export const fmtPct = v => (v == null || Number.isNaN(v) ? '—' : `${Math.round(v)}%`);
export const fmtPct1 = v => (v == null || Number.isNaN(v) ? '—' : `${Number(v).toFixed(1)}%`);

export const formatShortTeamCode = (name) => {
  const clean = String(name || 'OPP').trim().replace(/[^a-zA-Z0-9\s]/g, '');
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    const code = words.map(w => w[0]).join('').toUpperCase().slice(0, 4);
    if (code.length >= 3) return code;
  }
  return (clean.replace(/\s+/g, '').toUpperCase().slice(0, 4)) || 'OPP';
};

// Render donut gauge comparing player shooting percentage against event average
export function renderDonutSvg(label, made, att, pct, eventPct) {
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
export function renderGameByGameChart(gameRows) {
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
export function renderRadarSvg(percentiles) {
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
