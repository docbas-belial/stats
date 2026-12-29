import { formatGenderLabel } from '../../../shared/config/constants.js';

export const logo = `<svg viewBox="0 0 180 124" width="38" height="28" xmlns="http://www.w3.org/2000/svg" aria-label="YS"><defs><linearGradient id="yr" x2="1" y2="1"><stop stop-color="#ef4444"/><stop offset="1" stop-color="#7f1d1d"/></linearGradient><linearGradient id="yg" x2="1" y2="1"><stop stop-color="#fef08a"/><stop offset=".5" stop-color="#f59e0b"/><stop offset="1" stop-color="#b45309"/></linearGradient></defs><path d="M76 18C110 8 152 24 166 56 148 34 114 20 76 18Z" fill="url(#yr)"/><path d="M68 22C114-4 174 18 174 66c0 16-8 28-20 36 8-12 12-24 12-38 0-40-50-58-98-42Z" fill="url(#yg)"/><polygon points="22,46 62,46 78,66 62,78" fill="url(#yr)"/><polygon points="128,46 106,46 62,78 34,116 74,86" fill="#b91c1c"/><path d="M168 62h-60c-14 0-24 6-34 18h48c12 0 14 10 0 14H64c-16 0-28 10-38 24 18-10 38-14 62-14h40c26 0 38-18 22-30h-46l10-6h46Z" fill="url(#yg)"/></svg>`;
export const esc = value => String(value ?? '—').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const num = value => Number.isFinite(Number(value)) ? Number(value) : 0;

/**
 * Renders SVG trend charts for Team Trends tab (Score Comparison & Shooting Accuracy)
 * matching the preview layout in both Dark PNG and Light A4 PDF modes.
 */
export function trendSvg(games, key, oppKey, title, type = 'line', isPdf = false) {
  if (!games.length) {
    return `<div class="mt-4 rounded-xl ${isPdf ? 'bg-slate-50 border border-slate-400' : 'bg-[#131c31] border border-slate-800'} p-4 text-xs text-slate-400">No scored match data available.</div>`;
  }

  const scoreValues = games.flatMap(g => [num(g[key]), num(g[oppKey])]);
  const W = 820;
  const H = type === 'shoot' ? 255 : 265;
  const padL = 56;
  const padR = 28;
  const padT = 26;
  const padB = 56;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const n = games.length;

  const x = i => padL + 24 + (n < 2 ? (plotW - 48) / 2 : (i * (plotW - 48)) / (n - 1));
  const minY = type === 'shoot' ? 0 : Math.max(0, Math.floor(Math.min(...scoreValues) / 10) * 10 - 10);
  const maxY = type === 'shoot' ? 100 : Math.ceil(Math.max(...scoreValues) / 10) * 10 + 10;
  const y = v => padT + plotH - ((num(v) - minY) / (maxY - minY || 1)) * plotH;

  const gridColor = isPdf ? '#cbd5e1' : '#1e293b';
  const axisText = isPdf ? '#475569' : '#94a3b8';
  const labelMain = isPdf ? '#0f172a' : '#f8fafc';
  const labelHalo = isPdf ? '#ffffff' : '#0c1426';
  const teamColor = '#3b82f6';
  const oppColor = type === 'shoot' ? (isPdf ? '#d97706' : '#f59e0b') : (isPdf ? '#e11d48' : '#fb7185');

  const sampleStep = Math.max(1, Math.ceil(n / 9));
  const showLabel = i => i % sampleStep === 0 || i === n - 1;
  const ticks = type === 'shoot'
    ? [0, 25, 50, 75, 100]
    : Array.from({ length: 5 }, (_, i) => Math.round(minY + ((maxY - minY) * i) / 4));

  const grid = ticks.map(v => `
    <line x1="${padL}" y1="${y(v)}" x2="${W - padR}" y2="${y(v)}" stroke="${gridColor}" stroke-width="1" stroke-dasharray="4 4"/>
    <text x="${padL - 10}" y="${y(v) + 3.5}" text-anchor="end" fill="${axisText}" font-family="JetBrains Mono, monospace" font-size="10.5">${v}${type === 'shoot' ? '%' : ''}</text>
  `).join('');

  const sub = type === 'shoot'
    ? 'Field goal & free throw consistency across completed matches'
    : 'Team score comparison across selected matches (Home & Away)';

  let chart = '';
  if (type === 'shoot') {
    const barWidth = n > 12 ? Math.max(6, Math.min(42, ((plotW - 48) / Math.max(1, n - 1)) * 0.65)) : 42;
    const bars = games.map((g, i) => {
      const xx = x(i);
      const yy = y(g.fgPct);
      const barH = Math.max(0, padT + plotH - yy);
      const fill = isPdf ? (g.res === 'W' ? '#dbeafe' : '#e2e8f0') : (g.res === 'W' ? '#1e3a8a' : '#1e293b');
      const stroke = isPdf ? (g.res === 'W' ? '#93c5fd' : '#cbd5e1') : (g.res === 'W' ? '#3b82f6' : '#475569');
      const barTextColor = isPdf ? (g.res === 'W' ? '#1e3a8a' : '#334155') : (g.res === 'W' ? '#e0f2fe' : '#cbd5e1');
      return `
        <rect x="${xx - barWidth / 2}" y="${yy}" width="${barWidth}" height="${barH}" rx="${Math.min(6, barWidth / 2)}" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>
        ${showLabel(i) ? `
          <text x="${xx}" y="${yy + barH / 2 + 3.5}" text-anchor="middle" fill="${barTextColor}" font-family="JetBrains Mono, monospace" font-size="10" font-weight="800">${num(g.fgPct).toFixed(1)}%</text>
          <text x="${xx}" y="${H - 20}" text-anchor="middle" fill="${labelMain}" font-family="JetBrains Mono, monospace" font-size="10.5" font-weight="700">${esc(g.game)}</text>
          <text x="${xx}" y="${H - 7}" text-anchor="middle" fill="${axisText}" font-family="Inter, sans-serif" font-size="9">${esc(g.shortOpp)}</text>
        ` : ''}
      `;
    }).join('');

    const ftLine = games.map((g, i) => `${x(i)},${y(g.ftPct)}`).join(' ');
    const ftNodes = games.map((g, i) => showLabel(i) ? `
      <circle cx="${x(i)}" cy="${y(g.ftPct)}" r="4.5" fill="${oppColor}" stroke="${isPdf ? '#ffffff' : '#0b1120'}" stroke-width="2"/>
      <rect x="${x(i) - 18}" y="${y(g.ftPct) - 22}" width="36" height="15" rx="4" fill="${isPdf ? '#fffbeb' : '#09101f'}" stroke="${isPdf ? '#d97706' : '#f59e0b'}" stroke-width="1.2"/>
      <text x="${x(i)}" y="${y(g.ftPct) - 11.5}" text-anchor="middle" fill="${isPdf ? '#b45309' : '#fbbf24'}" font-family="JetBrains Mono, monospace" font-size="9.5" font-weight="800">${num(g.ftPct).toFixed(1)}%</text>
    ` : '').join('');

    chart = `${grid}<line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="${gridColor}"/>${bars}<polyline fill="none" stroke="${oppColor}" stroke-width="2.5" points="${ftLine}"/>${ftNodes}`;
  } else {
    const team = games.map((g, i) => `${x(i)},${y(g.pts)}`).join(' ');
    const opp = games.map((g, i) => `${x(i)},${y(g.oppPts)}`).join(' ');
    const area = `${x(0)},${padT + plotH} ${team} ${x(n - 1)},${padT + plotH}`;
    const nodes = games.map((g, i) => `
      <circle cx="${x(i)}" cy="${y(g.oppPts)}" r="4.5" fill="${oppColor}" stroke="${isPdf ? '#ffffff' : '#0b1120'}" stroke-width="2"/>
      ${showLabel(i) ? `<text x="${x(i)}" y="${y(g.oppPts) + 15}" text-anchor="middle" fill="${oppColor}" stroke="${labelHalo}" stroke-width="3" paint-order="stroke" font-family="JetBrains Mono, monospace" font-size="10.5" font-weight="700">${num(g.oppPts)}</text>` : ''}
      <circle cx="${x(i)}" cy="${y(g.pts)}" r="5.5" fill="${teamColor}" stroke="${isPdf ? '#ffffff' : '#0b1120'}" stroke-width="2"/>
      ${showLabel(i) ? `
        <text x="${x(i)}" y="${y(g.pts) - 10}" text-anchor="middle" fill="${labelMain}" stroke="${labelHalo}" stroke-width="3" paint-order="stroke" font-family="JetBrains Mono, monospace" font-size="11.5" font-weight="800">${num(g.pts)}</text>
        <text x="${x(i)}" y="${H - 22}" text-anchor="middle" fill="${labelMain}" font-family="JetBrains Mono, monospace" font-size="10.5" font-weight="700">${esc(g.game)}</text>
        <text x="${x(i)}" y="${H - 8}" text-anchor="middle" fill="${axisText}" font-family="Inter, sans-serif" font-size="9">${esc(g.shortOpp)}</text>
      ` : ''}
    `).join('');

    chart = `${grid}<line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="${gridColor}"/><polygon points="${area}" fill="rgba(59, 130, 246, 0.10)"/><polyline fill="none" stroke="${oppColor}" stroke-width="2.2" stroke-dasharray="6 4" points="${opp}"/><polyline fill="none" stroke="${teamColor}" stroke-width="3" points="${team}"/>${nodes}`;
  }

  const legendHtml = type === 'shoot'
    ? `<span class="flex items-center gap-1.5 ${isPdf ? 'text-slate-800' : 'text-slate-200'}"><span class="ys-legend-swatch-fg ${isPdf ? 'is-pdf' : ''}"></span> FG%</span>
       <span class="flex items-center gap-1.5 ${isPdf ? 'text-slate-700' : 'text-slate-300'}"><span class="ys-legend-swatch-ft"></span> FT%</span>`
    : `<span class="flex items-center gap-1.5 ${isPdf ? 'text-slate-800' : 'text-slate-200'}"><span class="ys-legend-swatch-team"></span> Team</span>
       <span class="flex items-center gap-1.5 ${isPdf ? 'text-slate-700' : 'text-slate-300'}"><span class="ys-legend-swatch-opp ${isPdf ? 'is-pdf' : ''}"></span> Opponent</span>`;

  return `
    <div class="mt-4 rounded-xl ${isPdf ? 'bg-slate-50 border border-slate-400' : 'bg-[#131c31] border border-slate-800'} p-4">
      <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div>
          <div class="text-xs font-bold uppercase tracking-wider ${isPdf ? 'text-slate-900' : 'text-white'}">${esc(title)}</div>
          <div class="text-[11px] ${isPdf ? 'text-slate-600' : 'text-slate-400'}">${sub}</div>
        </div>
        <div class="flex items-center gap-4 text-[11px] font-semibold">${legendHtml}</div>
      </div>
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" xmlns="http://www.w3.org/2000/svg">${chart}</svg>
    </div>
  `;
}

export function reportCard(isPdf, content, extra = '') {
  return `<div class="rounded-xl ${isPdf ? 'bg-slate-50 border border-slate-400' : 'bg-[#131c31] border border-slate-800'} ${extra}">${content}</div>`;
}

export function sectionHeading(title, isPdf, sub = '') {
  return `<div class="flex items-center justify-between mb-2.5"><span class="text-xs font-bold uppercase tracking-wider ${isPdf ? 'text-slate-800' : 'text-slate-300'}">${title}</span>${sub ? `<span class="text-[11px] font-mono-num ${isPdf ? 'text-slate-600' : 'text-slate-400'}">${sub}</span>` : ''}</div>`;
}

export function brandLogo(height = 22) {
  return `<svg viewBox="0 0 180 124" style="height:${height}px;width:auto;display:inline-block;vertical-align:middle" xmlns="http://www.w3.org/2000/svg" aria-label="YS Logo"><defs><linearGradient id="ysRedGrad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#ef4444"/><stop offset="55%" stop-color="#b91c1c"/><stop offset="100%" stop-color="#7f1d1d"/></linearGradient><linearGradient id="ysRedShadow" x1="0%" y1="100%" x2="100%" y2="0%"><stop offset="0%" stop-color="#7f1d1d"/><stop offset="100%" stop-color="#dc2626"/></linearGradient><linearGradient id="ysGoldGrad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#fef08a"/><stop offset="45%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#b45309"/></linearGradient></defs><path d="M 76 18 C 110 8, 152 24, 166 56 C 148 34, 114 20, 76 18 Z" fill="url(#ysRedGrad)"/><path d="M 88 46 C 114 28, 146 30, 166 46 C 146 38, 116 38, 88 46 Z" fill="url(#ysRedGrad)"/><path d="M 126 14 C 138 28, 142 46, 132 60 C 136 46, 132 30, 126 14 Z" fill="url(#ysRedShadow)"/><path d="M 146 20 C 156 34, 158 50, 150 62 C 152 48, 150 34, 146 20 Z" fill="url(#ysRedShadow)"/><path d="M 68 22 C 114 -4, 174 18, 174 66 C 174 82, 166 94, 154 102 C 162 90, 166 78, 166 64 C 166 24, 116 6, 68 22 Z" fill="url(#ysGoldGrad)"/><polygon points="22,46 62,46 78,66 62,78" fill="url(#ysRedGrad)"/><polygon points="128,46 106,46 62,78 34,116 74,86" fill="url(#ysRedShadow)"/><polygon points="62,46 78,66 72,71 56,50" fill="#fca5a5" fill-opacity=".35"/><path d="M 168 62 L 108 62 C 94 62 84 68 74 80 L 122 80 C 134 80 136 90 122 94 L 64 94 C 48 94 36 104 26 118 C 44 108 64 104 88 104 L 128 104 C 154 104 166 86 150 74 L 104 74 L 114 68 L 160 68 Z" fill="url(#ysGoldGrad)"/></svg>`;
}

export function renderHeader(isPdf, section, data) {
  const generated = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  if (isPdf) {
    return `
      <header class="ys-report-header">
        <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div class="flex items-center gap-2">
              <span class="px-2 py-0.5 rounded bg-blue-600 text-white text-[10px] font-extrabold tracking-wider uppercase">YOUR STATS</span>
              <span class="text-xs font-bold tracking-wider uppercase text-blue-300">${esc(section)} REPORT</span>
            </div>
            <h1 class="text-2xl font-extrabold tracking-tight text-white mt-1.5">${esc(data.team)}</h1>
            <div class="flex flex-wrap items-center gap-2 text-xs text-slate-300 mt-1">
              <span class="font-semibold text-white">${esc(data.competition)}</span>
              <span>•</span>
              <span>${esc(data.level)}</span>
              <span>•</span>
              <span>${esc(formatGenderLabel(data.gender) || 'All Genders')}</span>
            </div>
          </div>
          <div class="sm:text-right text-xs">
            <div class="font-mono-num text-slate-300">Generated: <span class="font-semibold text-white">${generated}</span></div>
            <div class="text-[11px] text-blue-300 mt-0.5">Official Team Evaluation Sheet</div>
          </div>
        </div>
      </header>
    `;
  }
  return `
    <header class="ys-report-header">
      <div class="pb-5 border-b border-slate-800">
        <div class="flex items-center gap-2">
          <span class="px-2 py-0.5 rounded-md bg-blue-600/20 border border-blue-500/40 text-blue-400 text-[10px] font-extrabold tracking-wider uppercase">YOUR STATS</span>
          <span class="text-xs font-extrabold tracking-wider uppercase text-slate-300">${esc(section)}</span>
        </div>
        <h1 class="text-2xl sm:text-3xl font-extrabold text-white tracking-tight mt-1.5">${esc(data.team)}</h1>
        <div class="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-1">
          <span class="font-semibold text-slate-200">${esc(data.competition)}</span>
          <span>•</span>
          <span>${esc(data.level)}</span>
          <span>•</span>
          <span>${esc(formatGenderLabel(data.gender) || 'All Genders')}</span>
        </div>
      </div>
    </header>
  `;
}

export function renderFooter(isPdf, data) {
  const dateStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  return `
    <footer class="ys-report-footer">
      <span class="inline-flex items-center gap-2">
        <span>Generated by</span>
        ${brandLogo(22)}
        <span>• Basketball Performance Analytics</span>
      </span>
      <span class="font-mono-num ${isPdf ? '' : 'text-slate-500'}">${esc(data.team)} • ${esc(data.competition)}${isPdf ? ` • ${dateStr}` : ''}</span>
    </footer>
  `;
}
