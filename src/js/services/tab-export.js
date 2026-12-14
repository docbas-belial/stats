import { toPng } from 'html-to-image';

const logo = `<svg viewBox="0 0 180 124" width="38" height="28" xmlns="http://www.w3.org/2000/svg" aria-label="YS"><defs><linearGradient id="yr" x2="1" y2="1"><stop stop-color="#ef4444"/><stop offset="1" stop-color="#7f1d1d"/></linearGradient><linearGradient id="yg" x2="1" y2="1"><stop stop-color="#fef08a"/><stop offset=".5" stop-color="#f59e0b"/><stop offset="1" stop-color="#b45309"/></linearGradient></defs><path d="M76 18C110 8 152 24 166 56 148 34 114 20 76 18Z" fill="url(#yr)"/><path d="M68 22C114-4 174 18 174 66c0 16-8 28-20 36 8-12 12-24 12-38 0-40-50-58-98-42Z" fill="url(#yg)"/><polygon points="22,46 62,46 78,66 62,78" fill="url(#yr)"/><polygon points="128,46 106,46 62,78 34,116 74,86" fill="#b91c1c"/><path d="M168 62h-60c-14 0-24 6-34 18h48c12 0 14 10 0 14H64c-16 0-28 10-38 24 18-10 38-14 62-14h40c26 0 38-18 22-30h-46l10-6h46Z" fill="url(#yg)"/></svg>`;
const esc = value => String(value ?? '—').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = value => Number.isFinite(Number(value)) ? Number(value) : 0;
let boxMode = 'Total';

/**
 * Renders SVG trend charts for Team Trends tab (Score Comparison & Shooting Accuracy)
 * matching the preview layout in both Dark PNG and Light A4 PDF modes.
 */
function trendSvg(games, key, oppKey, title, type = 'line', isPdf = false) {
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

function reportCard(isPdf, content, extra = '') {
  return `<div class="rounded-xl ${isPdf ? 'bg-slate-50 border border-slate-400' : 'bg-[#131c31] border border-slate-800'} ${extra}">${content}</div>`;
}

function sectionHeading(title, isPdf, sub = '') {
  return `<div class="flex items-center justify-between mb-2.5"><span class="text-xs font-bold uppercase tracking-wider ${isPdf ? 'text-slate-800' : 'text-slate-300'}">${title}</span>${sub ? `<span class="text-[11px] font-mono-num ${isPdf ? 'text-slate-600' : 'text-slate-400'}">${sub}</span>` : ''}</div>`;
}

function renderOverview(d, isPdf) {
  const kpis = (d.kpis || []).map(k => reportCard(
    isPdf,
    `<div class="text-[11px] font-semibold uppercase tracking-wider ${isPdf ? 'text-slate-600' : 'text-slate-400'}">${esc(k.label)}</div>
     <div class="text-xl sm:text-2xl font-extrabold font-mono-num ${isPdf ? k.pdfAccent : k.accent} mt-1">${esc(k.value)}</div>
     <div class="text-[11px] ${isPdf ? 'text-slate-600' : 'text-slate-400'} mt-0.5">${esc(k.sub)}</div>`,
    'p-3.5'
  ));

  const last5 = (d.last5 || []).map(m => reportCard(
    isPdf,
    `<div class="flex items-center justify-between gap-2">
       <span class="px-2 py-0.5 rounded text-[10px] font-extrabold ${m.res === 'W'
      ? (isPdf ? 'bg-emerald-100 text-emerald-800 border border-emerald-300' : 'bg-emerald-500/20 text-emerald-400')
      : (isPdf ? 'bg-rose-100 text-rose-800 border border-rose-300' : 'bg-rose-500/20 text-rose-400')}">${esc(m.res)}</span>
       <span class="text-[10px] font-mono-num ${isPdf ? 'text-slate-600' : 'text-slate-400'}">${esc(m.date)}</span>
     </div>
     <div class="text-xs font-semibold ${isPdf ? 'text-slate-800' : 'text-slate-200'} truncate" title="${esc(m.opp)}">${esc(m.opp)}</div>
     <div class="text-sm font-extrabold font-mono-num ${isPdf ? 'text-slate-900' : 'text-white'} sm:pt-0.5">${esc(m.score)}</div>`,
    'p-3 flex sm:flex-col items-center sm:items-stretch justify-between gap-2'
  ));

  const performers = (d.performers || []).map(p => reportCard(
    isPdf,
    `<div class="text-[10px] font-extrabold uppercase tracking-wider ${isPdf ? 'text-blue-700' : 'text-blue-400'}">${esc(p.role)}</div>
     <div class="text-sm font-bold ${isPdf ? 'text-slate-900' : 'text-white'} mt-1">${esc(p.player)}</div>
     <div class="text-[11px] font-mono-num ${isPdf ? 'text-slate-600' : 'text-slate-400'}">${esc(p.pos)}</div>
     <div class="text-xl font-extrabold font-mono-num ${isPdf ? 'text-emerald-700' : 'text-emerald-400'} mt-2.5">${esc(p.statMain)}</div>
     <div class="text-[11px] font-mono-num ${isPdf ? 'text-slate-700' : 'text-slate-300'} mt-0.5">${esc(p.statSub)}</div>`,
    'p-4'
  ));

  const recent = (d.last5 || []).map(m => m.res).join('-') || '—';

  return `
    <div data-vrc-kpis class="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5">${kpis.join('')}</div>
    <div class="mt-5">
      ${sectionHeading('Last 5 Matches', isPdf, `Recent Form: ${recent}`)}
      <div data-vrc-last5 class="grid grid-cols-1 sm:grid-cols-5 gap-2.5">${last5.join('')}</div>
    </div>
    <div class="mt-5">
      ${sectionHeading('Top 3 Performers', isPdf)}
      <div data-vrc-performers class="grid grid-cols-1 sm:grid-cols-3 gap-3">${performers.join('') || '<div class="text-slate-400 text-xs">Player performance data unavailable.</div>'}</div>
    </div>
  `;
}

function renderAnalytics(d, isPdf) {
  const factors = (d.fourFactors || []).map(f => reportCard(
    isPdf,
    `<div class="flex items-center justify-between">
       <span class="text-xs font-extrabold ${isPdf ? 'text-blue-700' : 'text-blue-400'}">${esc(f.label)}</span>
       <span class="text-[10px] font-mono-num ${isPdf ? 'text-slate-600' : 'text-slate-400'}">Opp ${esc(f.opp)}</span>
     </div>
     <div class="text-2xl font-extrabold font-mono-num ${isPdf ? 'text-slate-900' : 'text-white'} mt-1">${esc(f.val)}</div>
     <div class="w-full h-1.5 rounded-full ${isPdf ? 'bg-slate-300' : 'bg-slate-800'} mt-2 overflow-hidden">
       <div class="h-full rounded-full bg-blue-600" style="width:${Math.max(0, Math.min(100, num(f.pct)))}%"></div>
     </div>
     <div class="text-[10px] ${isPdf ? 'text-slate-600' : 'text-slate-400'} mt-1.5">${esc(f.sub)}</div>`,
    'p-3.5'
  ));

  const efficiency = (d.efficiencyCards || []).map(c => reportCard(
    isPdf,
    `<div class="text-[11px] font-semibold uppercase tracking-wider ${isPdf ? 'text-slate-600' : 'text-slate-400'}">${esc(c.label)}</div>
     <div class="flex items-baseline gap-1.5 mt-1">
       <span class="text-xl sm:text-2xl font-extrabold font-mono-num ${isPdf ? c.pdfAccent : c.accent}">${esc(c.value)}</span>
       <span class="text-[11px] font-mono-num ${isPdf ? 'text-slate-600' : 'text-slate-400'}">${esc(c.unit)}</span>
     </div>
     <div class="text-[10px] ${isPdf ? 'text-slate-600' : 'text-slate-400'} mt-0.5">${esc(c.sub)}</div>`,
    'p-3.5'
  ));

  const colBdr = isPdf ? 'border-r border-slate-300' : 'border-r border-slate-800';
  const rows = (d.shootingBreakdown || []).map(r => `
    <tr>
      <td class="px-3.5 py-2.5 text-left font-semibold ${isPdf ? 'text-slate-900' : 'text-white'} ${colBdr}">${esc(r.category)}</td>
      <td class="px-3 py-2.5 text-center font-mono-num ${isPdf ? 'text-slate-700' : 'text-slate-300'} ${colBdr}">${esc(r.madeAtt)}</td>
      <td class="px-3 py-2.5 text-center font-mono-num font-bold ${isPdf ? 'text-blue-700' : 'text-blue-400'} ${colBdr}">${esc(r.pct)}</td>
      <td class="px-3 py-2.5 text-center font-mono-num font-bold ${isPdf ? 'text-slate-900' : 'text-white'} ${colBdr}">${esc(r.totalPts)}</td>
      <td class="px-3 py-2.5 text-center font-mono-num font-semibold ${isPdf ? 'text-emerald-700' : 'text-emerald-400'} ${colBdr}">${esc(r.perGame)}</td>
      <td class="px-3 py-2.5 text-center font-mono-num ${isPdf ? 'text-slate-600' : 'text-slate-400'}">${esc(r.share)}</td>
    </tr>
  `).join('');

  return `
    <div class="mt-5">
      ${sectionHeading('FIBA Four Factors', isPdf)}
      <div data-vrc-four-factors class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">${factors.join('')}</div>
    </div>
    <div class="mt-5">
      ${sectionHeading('Efficiency & Tempo', isPdf)}
      <div data-vrc-efficiency class="grid grid-cols-2 sm:grid-cols-4 gap-3">${efficiency.join('')}</div>
    </div>
    <div class="mt-5">
      ${sectionHeading('Shooting Breakdown', isPdf)}
      <div class="rounded-xl overflow-hidden border ${isPdf ? 'border-slate-400' : 'border-slate-800 bg-[#131c31]'}">
        <div class="overflow-x-auto">
          <table data-vrc-shooting-table class="w-full text-xs border-collapse">
            <colgroup>
              <col style="width:25%">
              <col style="width:15%">
              <col style="width:15%">
              <col style="width:15%">
              <col style="width:15%">
              <col style="width:15%">
            </colgroup>
            <thead>
              <tr class="${isPdf ? 'bg-slate-200 text-slate-800 border-b border-slate-400' : 'bg-slate-900/60 text-slate-400 border-b border-slate-800'}">
                ${['Category', 'Made / Att', 'FG%', 'Total', 'Per Game', 'Pts Share'].map((h, i, arr) => `<th class="${i ? 'px-3 text-center' : 'px-3.5 text-left'} py-2.5 ${i < arr.length - 1 ? colBdr : ''}">${h}</th>`).join('')}
              </tr>
            </thead>
            <tbody class="divide-y ${isPdf ? 'divide-slate-300' : 'divide-slate-800/80'}">${rows}</tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

function renderBoxScore(d, isPdf) {
  const isAvg = d.mode === 'Per Game';
  const players = d.boxScorePlayers || [];
  const fmtMin = val => {
    const totalSec = Math.round(num(val) * 60);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins}:${String(secs).padStart(2, '0')}`;
  };
  const fmt = (value, gp, key = '') => {
    const numeric = num(value);
    const scaled = isAvg ? numeric / Math.max(1, num(gp)) : numeric;
    if (key === 'min') return fmtMin(scaled);
    return isAvg ? scaled.toFixed(1) : String(value ?? '—');
  };
  const calcPct = (made, att) => (att ? `${((made / att) * 100).toFixed(1)}%` : '0.0%');

  const headings = ['#', 'Player', 'GP', 'MIN', 'PTS', 'FG', 'FG%', '3P', '3P%', 'FT', 'FT%', 'ORB', 'DRB', 'REB', 'AST', 'STL', 'BLK', 'TOV', 'EFF'];
  const cellPad = isPdf ? 'px-1 py-2' : 'px-1 py-2';
  const namePad = isPdf ? 'px-2 py-2' : 'px-2.5 py-2';
  const colBdr = isPdf ? 'border-r border-slate-300' : 'border-r border-slate-800/90';

  const row = (p, i) => `
    <tr class="${i % 2 === 1 ? (isPdf ? 'bg-slate-100/75' : 'bg-slate-900/35') : ''}">
      <td class="${cellPad} text-center font-mono-num ${isPdf ? 'text-slate-600' : 'text-slate-400'} ${colBdr}">${esc(p.no)}</td>
      <td class="${namePad} text-left font-semibold ${isPdf ? 'text-slate-900' : 'text-white'} truncate ${colBdr}" title="${esc(p.name)}">${esc(p.name)}</td>
      <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(p.gp)}</td>
      <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(fmt(p.min, p.gp, 'min'))}</td>
      <td class="${cellPad} text-center font-mono-num font-bold ${colBdr}">${esc(fmt(p.pts, p.gp))}</td>
      <td class="${cellPad} text-center font-mono-num whitespace-nowrap ${colBdr}">${esc(fmt(p.fgm, p.gp))}/${esc(fmt(p.fga, p.gp))}</td>
      <td class="${cellPad} text-center font-mono-num font-semibold ${isPdf ? 'text-blue-700' : 'text-blue-400'} ${colBdr}">${calcPct(p.fgm, p.fga)}</td>
      <td class="${cellPad} text-center font-mono-num whitespace-nowrap ${colBdr}">${esc(fmt(p.tpm, p.gp))}/${esc(fmt(p.tpa, p.gp))}</td>
      <td class="${cellPad} text-center font-mono-num ${colBdr}">${calcPct(p.tpm, p.tpa)}</td>
      <td class="${cellPad} text-center font-mono-num whitespace-nowrap ${colBdr}">${esc(fmt(p.ftm, p.gp))}/${esc(fmt(p.fta, p.gp))}</td>
      <td class="${cellPad} text-center font-mono-num ${colBdr}">${calcPct(p.ftm, p.fta)}</td>
      <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(fmt(p.orb, p.gp))}</td>
      <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(fmt(p.drb, p.gp))}</td>
      <td class="${cellPad} text-center font-mono-num font-semibold ${colBdr}">${esc(fmt(num(p.orb) + num(p.drb), p.gp))}</td>
      <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(fmt(p.ast, p.gp))}</td>
      <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(fmt(p.stl, p.gp))}</td>
      <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(fmt(p.blk, p.gp))}</td>
      <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(fmt(p.tov, p.gp))}</td>
      <td class="${cellPad} text-center font-mono-num font-extrabold ${isPdf ? 'text-emerald-700' : 'text-emerald-400'}">${esc(fmt(p.eff, p.gp))}</td>
    </tr>
  `;

  const toggle = `
    <div class="mt-4 flex flex-wrap items-center justify-between gap-2">
      <div class="inline-flex rounded-xl p-1 border ${isPdf ? 'bg-slate-100 border-slate-400' : 'bg-[#131c31] border-slate-800'}">
        <button type="button" data-vrc-box="Total" class="px-3 py-1 rounded-lg text-xs font-semibold transition ${!isAvg ? 'bg-blue-600 text-white shadow' : (isPdf ? 'text-slate-700 hover:text-slate-900' : 'text-slate-400 hover:text-white')}">Total</button>
        <button type="button" data-vrc-box="Per Game" class="px-3 py-1 rounded-lg text-xs font-semibold transition ${isAvg ? 'bg-blue-600 text-white shadow' : (isPdf ? 'text-slate-700 hover:text-slate-900' : 'text-slate-400 hover:text-white')}">Per Game</button>
      </div>
    </div>
  `;

  const tot = d.total || {};
  const avg = d.average || {};
  const fallbackTotMin = players.reduce((sum, p) => sum + num(p.min), 0);
  const teamGp = Math.max(1, num(d.gp) || Math.max(1, ...players.map(p => num(p.gp))));
  const totMinText = tot.min || fmtMin(fallbackTotMin);
  const avgMinText = avg.min || fmtMin(fallbackTotMin / teamGp);

  return `
    ${toggle}
    <div data-vrc-box-score="${esc(d.mode || 'Total')}" class="mt-4 rounded-xl overflow-hidden border ${isPdf ? 'border-slate-400' : 'border-slate-800 bg-[#131c31]'}">
      <div class="overflow-x-auto">
        <table class="w-full ${isPdf ? 'text-[10px]' : 'text-[10px]'} border-collapse">
          <thead>
            <tr class="${isPdf ? 'bg-slate-200 text-slate-800 border-b border-slate-400' : 'bg-slate-900/70 text-slate-400 border-b border-slate-800'}">
              ${headings.map((h, i, arr) => `<th class="${h === 'Player' ? namePad : cellPad} ${h === 'Player' ? 'text-left' : 'text-center'} whitespace-nowrap ${i < arr.length - 1 ? colBdr : ''} ${h === 'EFF' ? (isPdf ? 'text-blue-700' : 'text-blue-400') : ''}">${h}</th>`).join('')}
            </tr>
          </thead>
          <tbody class="divide-y ${isPdf ? 'divide-slate-300' : 'divide-slate-800/80'}">${players.map(row).join('')}</tbody>
          <tfoot class="border-t-2 ${isPdf ? 'border-slate-400' : 'border-slate-700'}">
            <tr class="${isPdf ? 'bg-slate-200 text-slate-900' : 'bg-slate-900/90 text-white'} font-extrabold">
              <td colspan="2" class="${namePad} text-left whitespace-nowrap ${colBdr}">TEAM TOTAL</td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}"></td>
              <td class="${cellPad} text-center font-mono-num whitespace-nowrap ${colBdr}">${esc(totMinText)}</td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.pts)}</td>
              <td class="${cellPad} text-center font-mono-num whitespace-nowrap ${colBdr}">${esc(tot.fg)}</td>
              <td class="${cellPad} text-center font-mono-num ${isPdf ? 'text-blue-700' : 'text-blue-400'} ${colBdr}">${esc(tot.fgPct || '')}</td>
              <td class="${cellPad} text-center font-mono-num whitespace-nowrap ${colBdr}">${esc(tot.three)}</td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.threePct || '')}</td>
              <td class="${cellPad} text-center font-mono-num whitespace-nowrap ${colBdr}">${esc(tot.ft)}</td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.ftPct || '')}</td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.orb ?? '')}</td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.drb ?? '')}</td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.reb)}</td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.ast)}</td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.stl)}</td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.blk)}</td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.tov)}</td>
              <td class="${cellPad} text-center font-mono-num ${isPdf ? 'text-emerald-700' : 'text-emerald-400'}">${esc(tot.eff)}</td>
            </tr>
            <tr class="${isPdf ? 'bg-blue-100/90 text-slate-900 border-t border-slate-400' : 'bg-blue-950/40 text-blue-100 border-t border-slate-800'} font-bold">
              <td colspan="2" class="${namePad} text-left whitespace-nowrap ${colBdr}">TEAM AVERAGE</td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}"></td>
              <td class="${cellPad} text-center font-mono-num whitespace-nowrap ${colBdr}">${esc(avgMinText)}</td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(avg.pts)}</td>
              <td class="${cellPad} text-center font-mono-num whitespace-nowrap ${colBdr}">${esc(avg.fg)}</td>
              <td class="${cellPad} text-center font-mono-num ${isPdf ? 'text-blue-700' : 'text-blue-400'} ${colBdr}">${esc(avg.fgPct || tot.fgPct || '')}</td>
              <td class="${cellPad} text-center font-mono-num whitespace-nowrap ${colBdr}">${esc(avg.three)}</td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(avg.threePct || tot.threePct || '')}</td>
              <td class="${cellPad} text-center font-mono-num whitespace-nowrap ${colBdr}">${esc(avg.ft)}</td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(avg.ftPct || tot.ftPct || '')}</td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(avg.orb ?? '')}</td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(avg.drb ?? '')}</td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(avg.reb)}</td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(avg.ast)}</td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(avg.stl)}</td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(avg.blk)}</td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(avg.tov)}</td>
              <td class="${cellPad} text-center font-mono-num ${isPdf ? 'text-emerald-700' : 'text-emerald-400'}">${esc(avg.eff)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  `;
}

function renderShotChart(d, isPdf) {
  const isDots = d.courtMode === 'dots';
  const toggle = `
    <div class="mt-4 flex flex-wrap items-center justify-between gap-2">
      <div class="inline-flex rounded-xl p-1 border ${isPdf ? 'bg-slate-100 border-slate-400' : 'bg-[#131c31] border-slate-800'}">
        <button type="button" data-vrc-court="dots" class="px-3 py-1 rounded-lg text-xs font-semibold transition ${isDots ? 'bg-blue-600 text-white shadow' : (isPdf ? 'text-slate-700' : 'text-slate-400')}">Dots (Full Court)</button>
        <button type="button" data-vrc-court="heatmap" class="px-3 py-1 rounded-lg text-xs font-semibold transition ${!isDots ? 'bg-blue-600 text-white shadow' : (isPdf ? 'text-slate-700' : 'text-slate-400')}">Heatmap (Half Court)</button>
      </div>
      <div class="flex items-center gap-4 text-[11px] ${isPdf ? 'text-slate-700' : 'text-slate-400'}">
        ${isDots
      ? `<span class="flex items-center gap-1.5"><span class="ys-dot-made"></span> Made</span>
             <span class="flex items-center gap-1.5"><span class="text-rose-500 font-bold">✕</span> Missed</span>`
      : `<span>12-Zone FIBA Thermal Chart • FG% &amp; FGM/FGA</span>`}
      </div>
    </div>
  `;

  const cards = (d.shotSummary || []).map(s => reportCard(
    isPdf,
    `<div class="text-[10px] font-bold uppercase tracking-wider ${isPdf ? 'text-slate-600' : 'text-slate-400'}">${esc(s.label)}</div>
     <div class="text-lg sm:text-xl font-extrabold font-mono-num ${isPdf ? s.pdfAccent : s.accent} mt-0.5">${esc(s.value)}</div>
     <div class="text-[11px] font-mono-num ${isPdf ? 'text-slate-600' : 'text-slate-400'}">${esc(s.sub)}</div>`,
    'p-3'
  ));

  return `
    ${toggle}
    <div class="mt-4">${d.court || '<div class="court-frame p-8 text-center text-slate-400">No shot data available.</div>'}</div>
    ${!isDots ? `<div class="mt-3 flex flex-wrap items-center justify-center gap-2 text-[11px] ${isPdf ? 'text-slate-700' : 'text-slate-400'}"><span class="font-semibold">Cold</span><span class="inline-flex items-center gap-1">${['#2563eb', '#0284c7', '#0891b2', '#eab308', '#f59e0b', '#f97316', '#ef4444'].map(color => `<span class="w-5 h-2.5 rounded" style="background:${color};display:inline-block"></span>`).join('')}</span><span class="font-semibold">Hot (FG%)</span></div>` : ''}
    <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">${cards.join('')}</div>
  `;
}

function renderTrends(d, isPdf) {
  const games = d.matchTrend || [];
  const highlights = (d.highlights || []).map(h => reportCard(
    isPdf,
    `<div class="text-[11px] font-semibold uppercase tracking-wider ${isPdf ? 'text-slate-600' : 'text-slate-400'}">${esc(h.label)}</div>
     <div class="text-xl sm:text-2xl font-extrabold font-mono-num ${isPdf ? h.pdfAccent : h.accent} mt-1">${esc(h.value)}</div>
     <div class="text-[11px] ${isPdf ? 'text-slate-600' : 'text-slate-400'} mt-0.5">${esc(h.sub)}</div>`,
    'p-3.5'
  ));

  const matchIndex = games.map(g => `
    <div class="rounded-lg ${isPdf ? 'bg-slate-50 border border-slate-400' : 'bg-[#131c31] border border-slate-800'} px-2 py-1.5 text-center">
      <div class="flex items-center justify-between text-[10px] font-mono-num">
        <span class="font-bold ${isPdf ? 'text-slate-900' : 'text-white'}">${esc(g.game)}</span>
        <span class="font-extrabold ${g.res === 'W' ? (isPdf ? 'text-emerald-700' : 'text-emerald-400') : (isPdf ? 'text-rose-700' : 'text-rose-400')}">${esc(g.res)}</span>
      </div>
      <div class="text-[10px] font-mono-num font-bold ${isPdf ? 'text-slate-800' : 'text-slate-200'} mt-0.5">${esc(g.pts)}-${esc(g.oppPts)}</div>
      <div class="text-[9px] ${isPdf ? 'text-slate-600' : 'text-slate-400'} truncate">${esc(g.date)}</div>
    </div>
  `).join('');

  return `
    <div data-vrc-trend-highlights class="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5">${highlights.join('')}</div>
    ${trendSvg(games, 'pts', 'oppPts', 'Points Scored vs Opponent Points', 'line', isPdf)}
    ${trendSvg(games, 'fgPct', 'ftPct', 'Shooting Accuracy Trend (FG% & FT%)', 'shoot', isPdf)}
    <div data-vrc-match-index class="mt-4 grid grid-cols-3 sm:grid-cols-9 gap-1.5">${matchIndex}</div>
  `;
}

function renderPlayerAnalyticsReport(d, isPdf) {
  const leaders = (d.paLeaders || []).map(l => reportCard(
    isPdf,
    `<div class="text-[11px] font-semibold uppercase tracking-wider ${isPdf ? 'text-slate-600' : 'text-slate-400'}">${esc(l.label)}</div>
     <div class="text-xl sm:text-2xl font-extrabold font-mono-num ${isPdf ? l.pdfAccent : l.accent} mt-1">${esc(l.value)}</div>
     <div class="text-[11px] ${isPdf ? 'text-slate-600' : 'text-slate-400'} mt-0.5 truncate">${esc(l.sub)}</div>`,
    'p-3.5'
  ));

  const colBdr = isPdf ? 'border-r border-slate-300' : 'border-r border-slate-800/90';
  const cellPad = 'px-1.5 py-2';
  const namePad = 'px-2.5 py-2';
  const headings = ['#', 'Player', 'GP', 'MIN/G', 'PPG', 'FG%', '2PT%', '3PT%', 'FT%', 'RPG', 'APG', 'SPG', 'BPG', 'AST/TOV', 'eFG%', 'TS%', 'PPP', 'EFF'];

  const rows = (d.paRows || []).map((r, i) => `
    <tr class="${i % 2 === 1 ? (isPdf ? 'bg-slate-100/75' : 'bg-slate-900/35') : ''}">
      <td class="${cellPad} text-center font-mono-num ${isPdf ? 'text-slate-600' : 'text-slate-400'} ${colBdr}">${esc(r.no)}</td>
      <td class="${namePad} text-left font-semibold ${isPdf ? 'text-slate-900' : 'text-white'} truncate ${colBdr}">${esc(r.name)}</td>
      <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(r.gp)}</td>
      <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(r.minAvg)}</td>
      <td class="${cellPad} text-center font-mono-num font-bold ${isPdf ? 'text-blue-700' : 'text-blue-400'} ${colBdr}">${esc(r.ppg)}</td>
      <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(r.fgPct)}</td>
      <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(r.p2Pct)}</td>
      <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(r.p3Pct)}</td>
      <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(r.ftPct)}</td>
      <td class="${cellPad} text-center font-mono-num font-semibold ${colBdr}">${esc(r.rpg)}</td>
      <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(r.apg)}</td>
      <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(r.spg)}</td>
      <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(r.bpg)}</td>
      <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(r.astTov)}</td>
      <td class="${cellPad} text-center font-mono-num font-semibold ${isPdf ? 'text-blue-700' : 'text-blue-400'} ${colBdr}">${esc(r.efgPct)}</td>
      <td class="${cellPad} text-center font-mono-num font-semibold ${colBdr}">${esc(r.tsPct)}</td>
      <td class="${cellPad} text-center font-mono-num font-bold ${isPdf ? 'text-amber-700' : 'text-amber-400'} ${colBdr}">${esc(r.ppp)}</td>
      <td class="${cellPad} text-center font-mono-num font-extrabold ${isPdf ? 'text-emerald-700' : 'text-emerald-400'}">${esc(r.effPg)}</td>
    </tr>
  `).join('');

  const tot = d.paTotal || {};

  return `
    ${leaders.length ? `<div data-vrc-kpis class="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5">${leaders.join('')}</div>` : ''}
    <div class="mt-5">
      ${sectionHeading(`Player Efficiency & Splits (${(d.paRows || []).length})`, isPdf, 'Per-Game Averages & Shooting Efficiency')}
      <div data-vrc-player-analytics class="rounded-xl overflow-hidden border ${isPdf ? 'border-slate-400' : 'border-slate-800 bg-[#131c31]'}">
        <div class="overflow-x-auto">
          <table class="w-full text-[10px] border-collapse">
            <thead>
              <tr class="${isPdf ? 'bg-slate-200 text-slate-800 border-b border-slate-400' : 'bg-slate-900/70 text-slate-400 border-b border-slate-800'}">
                ${headings.map((h, i, arr) => `<th class="${h === 'Player' ? namePad : cellPad} ${h === 'Player' ? 'text-left' : 'text-center'} whitespace-nowrap ${i < arr.length - 1 ? colBdr : ''}">${h}</th>`).join('')}
              </tr>
            </thead>
            <tbody class="divide-y ${isPdf ? 'divide-slate-300' : 'divide-slate-800/80'}">${rows}</tbody>
            ${tot.gp ? `
              <tfoot class="border-t-2 ${isPdf ? 'border-slate-400 bg-slate-200 text-slate-900' : 'border-slate-700 bg-slate-900/90 text-white'} font-extrabold">
                <tr>
                  <td colspan="2" class="${namePad} text-left whitespace-nowrap ${colBdr}">TEAM TOTAL (${(d.paRows || []).length} PL)</td>
                  <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.gp)}</td>
                  <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.minAvg)}</td>
                  <td class="${cellPad} text-center font-mono-num ${isPdf ? 'text-blue-700' : 'text-blue-400'} ${colBdr}">${esc(tot.ppg)}</td>
                  <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.fgPct)}</td>
                  <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.p2Pct)}</td>
                  <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.p3Pct)}</td>
                  <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.ftPct)}</td>
                  <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.rpg)}</td>
                  <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.apg)}</td>
                  <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.spg)}</td>
                  <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.bpg)}</td>
                  <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.astTov)}</td>
                  <td class="${cellPad} text-center font-mono-num ${isPdf ? 'text-blue-700' : 'text-blue-400'} ${colBdr}">${esc(tot.efgPct)}</td>
                  <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.tsPct)}</td>
                  <td class="${cellPad} text-center font-mono-num ${isPdf ? 'text-amber-700' : 'text-amber-400'} ${colBdr}">${esc(tot.ppp)}</td>
                  <td class="${cellPad} text-center font-mono-num ${isPdf ? 'text-emerald-700' : 'text-emerald-400'}">${esc(tot.effPg)}</td>
                </tr>
              </tfoot>
            ` : ''}
          </table>
        </div>
      </div>
    </div>
  `;
}

function renderBody(type, d, isPdf = false) {
  if (type === 'overview') return renderOverview(d, isPdf);
  if (type === 'analytics') return renderAnalytics(d, isPdf);
  if (type === 'playeranalytics') return renderPlayerAnalyticsReport(d, isPdf);
  if (type === 'boxscore') return renderBoxScore(d, isPdf);
  if (type === 'shotchart') return renderShotChart(d, isPdf);
  if (type === 'trends') return renderTrends(d, isPdf);
  return d.html || '';
}

export function addTabExport(container, section, data = {}) {
  if (!container || typeof container.querySelector !== 'function' || typeof container.prepend !== 'function') return;
  container.querySelector('[data-tab-export]')?.remove();
  const toolbar = document.createElement('div');
  toolbar.className = 'x-toolbar no-print';
  toolbar.dataset.tabExport = 'true';
  toolbar.innerHTML = `${data.type === 'boxscore' ? `<div class="x-mode"><button type="button" data-box-mode="Total" class="${boxMode === 'Total' ? 'selected' : ''}">Total</button><button type="button" data-box-mode="Per Game" class="${boxMode === 'Per Game' ? 'selected' : ''}">Per Game</button></div>` : ''}<button type="button" data-export="png"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0 5-5m-5 5-5-5M4 17v3h16v-3"/></svg><span>Export PNG</span></button><button type="button" data-export="pdf"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 2h9l5 5v15H6zM14 2v6h6M9 13h8M9 17h8"/></svg><span>Export PDF</span></button>`;
  const header = container.querySelector('.section-header, .card-header') || container;
  header.prepend(toolbar);
  toolbar.addEventListener('click', async event => {
    const modeButton = event.target.closest('[data-box-mode]');
    if (modeButton) {
      boxMode = modeButton.dataset.boxMode;
      toolbar.querySelectorAll('[data-box-mode]').forEach(button => button.classList.toggle('selected', button === modeButton));
      return;
    }
    const action = event.target.closest('[data-export]')?.dataset.export;
    if (!action) return;
    const payload = typeof data === 'function' ? data() : { ...data };
    if (payload.type === 'boxscore') payload.mode = boxMode;
    const mode = action === 'pdf' ? 'pdf' : 'png';
    const team = payload.team || section;
    const year = payload.year || new Date().getFullYear();
    const root = document.createElement('div');
    root.className = `x-report ${mode === 'pdf' ? 'x-pdf' : 'x-png'}`;
    root.innerHTML = `<header class="x-banner"><div class="x-brand">YOUR STATS</div><div class="x-section">${esc(section)}</div></header><div class="x-meta"><h1>${esc(team)}</h1><p>${esc(payload.competition || 'All Competitions')} • ${esc(payload.level || 'All Levels')} • ${esc(payload.gender || 'All Genders')}</p></div><main>${renderBody(payload.type, payload)}</main><footer><span>Generated by</span>${logo}<b>• Basketball Performance Analytics</b></footer>`;
    const host = document.createElement('div');
    host.className = 'x-host';
    host.append(root);
    document.body.append(host);
    try {
      if (mode === 'pdf') {
        const popup = window.open('', '_blank');
        if (!popup) return;
        popup.document.write(`<!doctype html><html><head><title>${esc(team)}_${esc(section)}_${year}</title><style>${css}</style></head><body>${root.outerHTML}<script>window.onload=()=>window.print()<\/script></body></html>`);
        popup.document.close();
        return;
      }
      await document.fonts.ready;
      const url = await toPng(root, { pixelRatio: 2, backgroundColor: '#070d19', cacheBust: true });
      const a = document.createElement('a');
      a.download = `${String(team).replace(/[^\w-]+/g, '_')}_${String(section).replace(/[^\w-]+/g, '_')}_${year}.png`;
      a.href = url;
      a.click();
    } finally {
      host.remove();
    }
  });
}

const css = `*{box-sizing:border-box}.x-toolbar{display:flex;justify-content:flex-end;gap:8px;margin:0 0 10px}.x-toolbar button{display:inline-flex;align-items:center;gap:8px;padding:9px 13px;color:#f8fafc;background:#0b1120;border:1px solid #334155;border-radius:10px;font:600 12px Inter,Arial,sans-serif;cursor:pointer}.x-toolbar button[data-export="png"]{background:#2563eb;border-color:#2563eb}.x-mode{display:flex;gap:3px;margin-right:auto;padding:3px;background:#0b1120;border:1px solid #334155;border-radius:10px}.x-mode button{padding:6px 9px;font-size:11px}.x-mode button.selected{background:#334155}.x-toolbar svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.x-host{position:fixed;left:-12000px;top:0;z-index:-1}.x-report{width:920px;padding:28px;color:#f8fafc;background:radial-gradient(circle at 90% 6%,rgba(59,130,246,.16),transparent 40%),linear-gradient(165deg,#0b1120,#0e1629 60%,#090e1c);border:1px solid #1e293b;border-radius:18px;box-shadow:0 24px 50px -12px #000b;font:13px Inter,Arial,sans-serif}.x-report.x-pdf{width:794px;background:#fff;color:#0f172a;border:1px solid #94a3b8;border-radius:4px;box-shadow:none;padding:0}.x-banner{padding:14px 22px;background:#0b1120;border-bottom:1px solid #cbd5e1;display:flex;align-items:center;justify-content:space-between}.x-brand{background:#1e293b;border:1px solid #475569;border-radius:999px;padding:6px 11px;color:#f8fafc;font-size:10px;font-weight:800;letter-spacing:.12em}.x-section{color:#cbd5e1;text-transform:uppercase;font-size:12px;font-weight:800;letter-spacing:.1em}.x-meta{padding:18px 28px 10px}.x-meta h1{font-size:24px;margin:0 0 5px;font-weight:800}.x-meta p{margin:0;color:#94a3b8;font-size:11px}.x-pdf .x-meta p{color:#475569}.x-report main{padding:8px 28px 24px}.x-report h2{font-size:13px;margin:18px 0 9px;text-transform:uppercase;letter-spacing:.08em}.x-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:9px}.x-card,.x-panel,.x-game,.x-index{border:1px solid #334155;border-radius:10px;background:#131c31;padding:12px}.x-card{min-height:88px;display:flex;flex-direction:column;gap:4px}.x-card small{color:#94a3b8;font-size:9px;text-transform:uppercase;font-weight:700}.x-card strong{font-size:20px;font-weight:800;font-variant-numeric:tabular-nums}.x-card span{font-size:9px;color:#94a3b8}.x-progress{height:5px;background:#1e293b;border-radius:5px;margin-top:5px}.x-progress b{height:100%;display:block;background:#3b82f6;border-radius:5px}.x-strip{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}.x-game{display:grid;grid-template-columns:24px 1fr;gap:4px;font-size:9px}.x-game strong{grid-column:2}.win{color:#34d399}.loss{color:#fb7185}.x-table-wrap{overflow:hidden;border:1px solid #64748b;border-radius:7px}.x-table{width:100%;border-collapse:collapse;font-size:9px}.x-table th,.x-table td{padding:7px 5px;border-right:1px solid #64748b;border-bottom:1px solid #cbd5e1;text-align:left}.x-table th{background:#e2e8f0;color:#0f172a;font-weight:800}.x-table td{background:#fff;color:#0f172a}.x-table.centered th,.x-table.centered td{text-align:center}.x-panel{margin-top:10px;background:#131c31}.x-panel h3{margin:0 0 8px;font-size:11px}.x-panel svg{width:100%;height:auto;display:block}.x-legend{font-size:9px;color:#cbd5e1;display:flex;gap:15px;margin-bottom:5px}.x-legend i{width:12px;height:3px;background:#3b82f6;margin:auto 0 auto -12px}.x-legend b{width:12px;border-top:2px dashed #fb7185;margin:auto 0 auto -12px}.x-index{display:flex;flex-direction:column;gap:3px;text-align:center;font-size:9px}.x-index span{color:#94a3b8}.x-report footer{display:flex;align-items:center;justify-content:center;gap:8px;padding:12px;border-top:1px solid #334155;color:#94a3b8;font-size:9px}.x-report footer svg{width:30px;height:21px}.x-report footer b{font-size:9px;color:#cbd5e1}.x-empty{color:#94a3b8}.x-pdf .x-card,.x-pdf .x-panel,.x-pdf .x-game,.x-pdf .x-index{background:#f8fafc;border-color:#94a3b8;color:#0f172a}.x-pdf .x-card small,.x-pdf .x-card span,.x-pdf .x-index span,.x-pdf .x-legend{color:#475569}.x-pdf .x-panel{border-color:#94a3b8}.x-court{padding:10px}.x-court svg{max-height:400px;object-fit:contain}.x-pdf .x-banner{background:#0b1120}@page{size:A4 portrait;margin:8mm} @media print{body{margin:0;background:#fff}.x-report{width:100%;border:1px solid #94a3b8;border-radius:0;box-shadow:none}.x-host{position:static}.x-toolbar{display:none}}`;

/**
 * Complete self-contained styling for Visual Report Cards (#export workspace + PNG dark card + PDF A4 sheet).
 * Uses String.raw so escaped CSS utility selectors (\:, \., \[, \], \/, \#) are preserved verbatim in the DOM.
 */
const reportCss = String.raw`
/* Workspace & Toolbar Controls */
.ys-vrc-workspace {
  max-width: 1280px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
  font-family: 'Inter', system-ui, -apple-system, sans-serif;
}
.ys-vrc-subtabs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding-bottom: 14px;
  margin-bottom: 16px;
  border-bottom: 1px solid #1e293b;
}
.ys-vrc-filters {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
@media (min-width: 768px) {
  .ys-vrc-filters {
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }
}
.ys-vrc-filter-label {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 12px;
  font-weight: 500;
  color: #94a3b8;
}
.ys-vrc-toolbar {
  background: #0b1120;
  border: 1px solid #1e293b;
  border-radius: 16px;
  padding: 14px;
  margin-bottom: 8px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
@media (min-width: 1120px) {
  .ys-vrc-toolbar {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
  }
}
.ys-vrc-pill-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  background: rgba(15, 23, 42, 0.92);
  padding: 4px;
  border-radius: 12px;
  border: 1px solid #1e293b;
}
.ys-vrc-format-group {
  gap: 4px;
}
.ys-vrc-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.ys-vrc-pill {
  appearance: none;
  border: 1px solid transparent;
  background: transparent;
  color: #94a3b8;
  padding: 6px 14px;
  border-radius: 8px;
  font: 600 12px/1.25 'Inter', system-ui, -apple-system, sans-serif;
  cursor: pointer;
  transition: all 0.15s ease;
}
.ys-vrc-pill:hover {
  color: #ffffff;
}
.ys-vrc-pill.is-active {
  background: #2563eb;
  color: #ffffff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.35);
}
.ys-vrc-mode-btn {
  appearance: none;
  border: 1px solid transparent;
  background: transparent;
  color: #94a3b8;
  padding: 6px 12px;
  border-radius: 8px;
  font: 600 12px/1.25 'Inter', system-ui, -apple-system, sans-serif;
  cursor: pointer;
  transition: all 0.15s ease;
}
.ys-vrc-mode-btn:hover {
  color: #ffffff;
}
.ys-vrc-mode-btn.is-active {
  background: #1e293b;
  color: #ffffff;
  border-color: #334155;
}
.ys-vrc-download-btn {
  appearance: none;
  border: none;
  background: #2563eb;
  color: #ffffff;
  padding: 8px 14px;
  border-radius: 12px;
  font: 600 12px/1.25 'Inter', system-ui, -apple-system, sans-serif;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  box-shadow: 0 10px 15px -3px rgba(37, 99, 235, 0.25);
  transition: background 0.15s ease;
}
.ys-vrc-download-btn:hover {
  background: #3b82f6;
}
.ys-vrc-stage {
  min-height: 256px;
}
.ys-vrc-empty {
  padding: 32px;
  text-align: center;
  color: #94a3b8;
  font-size: 13px;
}

/* Report Card Containers */
.ys-vrc-report {
  box-sizing: border-box;
  font-family: 'Inter', system-ui, -apple-system, sans-serif;
  line-height: 1.4;
}
.ys-vrc-report *, .ys-vrc-report *::before, .ys-vrc-report *::after {
  box-sizing: border-box;
}
.font-mono-num {
  font-family: 'JetBrains Mono', monospace;
  font-variant-numeric: tabular-nums;
}
.png-card {
  max-width: 920px;
  width: 100%;
  margin: 0 auto;
  background:
    radial-gradient(circle at 90% 6%, rgba(59, 130, 246, 0.16), transparent 40%),
    linear-gradient(165deg, #0b1120 0%, #0e1629 60%, #090e1c 100%);
  border: 1px solid #1e293b;
  border-radius: 18px;
  box-shadow: 0 24px 50px -12px rgba(0, 0, 0, 0.75);
  color: #f8fafc;
}
.png-card.p-6 {
  padding: 24px;
}
@media (min-width: 640px) {
  .png-card.sm\:p-7 {
    padding: 28px;
  }
}
.pdf-sheet {
  max-width: 794px;
  width: 100%;
  margin: 0 auto;
  background: #ffffff;
  color: #0f172a;
  border: 1px solid #cbd5e1;
  border-radius: 12px;
  box-shadow: 0 24px 50px -12px rgba(0, 0, 0, 0.75);
  overflow: hidden;
}
.pdf-sheet > div.p-6 {
  padding: 24px;
}
.court-frame {
  width: 100%;
  overflow: hidden;
  border-radius: 12px;
  border: 1px solid #1e293b;
  background: #0c1426;
}
.court-frame-half {
  width: 100%;
  max-width: 620px;
  margin: 0 auto;
  overflow: hidden;
  border-radius: 12px;
  border: 1px solid #1e293b;
  background: #0c1426;
}
.ys-report-header {
  padding: 0;
  border-bottom: 0;
}
.pdf-sheet .ys-report-header {
  background: linear-gradient(90deg, #0b1120 0%, #111c33 50%, #172544 100%);
  color: #ffffff;
  padding: 20px 24px;
  border-bottom: 2px solid #2563eb;
}
.ys-report-footer {
  margin-top: 24px;
  padding-top: 16px;
  border-top: 1px solid rgba(30, 41, 59, 0.9);
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 11px;
  line-height: 16px;
  color: #94a3b8;
}
@media (min-width: 640px) {
  .ys-report-footer {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
  }
}
.pdf-sheet .ys-report-footer {
  border-top: 2px solid #cbd5e1;
  color: #475569;
}

/* Scoped Utility Classes Inside .ys-vrc-report */
.ys-vrc-report h1 {
  margin: 6px 0 0 0;
  font-size: 24px;
  line-height: 32px;
  font-weight: 800;
  letter-spacing: -0.025em;
  color: #ffffff;
}
@media (min-width: 640px) {
  .png-card h1.sm\:text-3xl {
    font-size: 30px;
    line-height: 36px;
  }
}
.ys-vrc-report button {
  appearance: none;
  border: none;
  background: transparent;
  font-family: inherit;
  cursor: pointer;
}
.ys-vrc-report .flex { display: flex; }
.ys-vrc-report .inline-flex { display: inline-flex; }
.ys-vrc-report .flex-col { flex-direction: column; }
.ys-vrc-report .flex-wrap { flex-wrap: wrap; }
.ys-vrc-report .items-center { align-items: center; }
.ys-vrc-report .items-baseline { align-items: baseline; }
.ys-vrc-report .justify-between { justify-content: space-between; }
.ys-vrc-report .justify-center { justify-content: center; }
.ys-vrc-report .grid { display: grid; }
.ys-vrc-report .grid-cols-1 { grid-template-columns: repeat(1, minmax(0, 1fr)); }
.ys-vrc-report .grid-cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.ys-vrc-report .grid-cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }

@media (min-width: 640px) {
  .ys-vrc-report .sm\:flex-row { flex-direction: row; }
  .ys-vrc-report .sm\:flex-col { flex-direction: column; }
  .ys-vrc-report .sm\:items-center { align-items: center; }
  .ys-vrc-report .sm\:items-stretch { align-items: stretch; }
  .ys-vrc-report .sm\:justify-between { justify-content: space-between; }
  .ys-vrc-report .sm\:text-right { text-align: right; }
  .ys-vrc-report .sm\:pt-0\.5 { padding-top: 2px; }
  .ys-vrc-report .sm\:grid-cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .ys-vrc-report .sm\:grid-cols-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .ys-vrc-report .sm\:grid-cols-5 { grid-template-columns: repeat(5, minmax(0, 1fr)); }
  .ys-vrc-report .sm\:grid-cols-9 { grid-template-columns: repeat(9, minmax(0, 1fr)); }
  .ys-vrc-report .sm\:text-xl { font-size: 20px; line-height: 28px; }
  .ys-vrc-report .sm\:text-2xl { font-size: 24px; line-height: 32px; }
}
@media (min-width: 1024px) {
  .ys-vrc-report .lg\:grid-cols-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}

.ys-vrc-report .gap-1 { gap: 4px; }
.ys-vrc-report .gap-1\.5 { gap: 6px; }
.ys-vrc-report .gap-2 { gap: 8px; }
.ys-vrc-report .gap-2\.5 { gap: 10px; }
.ys-vrc-report .gap-3 { gap: 12px; }
.ys-vrc-report .gap-4 { gap: 16px; }

.ys-vrc-report .mt-0\.5 { margin-top: 2px; }
.ys-vrc-report .mt-1 { margin-top: 4px; }
.ys-vrc-report .mt-1\.5 { margin-top: 6px; }
.ys-vrc-report .mt-2 { margin-top: 8px; }
.ys-vrc-report .mt-2\.5 { margin-top: 10px; }
.ys-vrc-report .mt-3 { margin-top: 12px; }
.ys-vrc-report .mt-4 { margin-top: 16px; }
.ys-vrc-report .mt-5 { margin-top: 20px; }
.ys-vrc-report .mb-2 { margin-bottom: 8px; }
.ys-vrc-report .mb-2\.5 { margin-bottom: 10px; }

.ys-vrc-report .p-1 { padding: 4px; }
.ys-vrc-report .p-3 { padding: 12px; }
.ys-vrc-report .p-3\.5 { padding: 14px; }
.ys-vrc-report .p-4 { padding: 16px; }
.ys-vrc-report .p-8 { padding: 32px; }
.ys-vrc-report .px-1 { padding-left: 4px; padding-right: 4px; }
.ys-vrc-report .px-2 { padding-left: 8px; padding-right: 8px; }
.ys-vrc-report .px-3 { padding-left: 12px; padding-right: 12px; }
.ys-vrc-report .px-3\.5 { padding-left: 14px; padding-right: 14px; }
.ys-vrc-report .py-0\.5 { padding-top: 2px; padding-bottom: 2px; }
.ys-vrc-report .py-1 { padding-top: 4px; padding-bottom: 4px; }
.ys-vrc-report .py-1\.5 { padding-top: 6px; padding-bottom: 6px; }
.ys-vrc-report .py-2 { padding-top: 8px; padding-bottom: 8px; }
.ys-vrc-report .py-2\.5 { padding-top: 10px; padding-bottom: 10px; }
.ys-vrc-report .pb-5 { padding-bottom: 20px; }

.ys-vrc-report .w-full { width: 100%; }
.ys-vrc-report .w-5 { width: 20px; }
.ys-vrc-report .h-1\.5 { height: 6px; }
.ys-vrc-report .h-2\.5 { height: 10px; }
.ys-vrc-report .h-full { height: 100%; }

.ys-vrc-report .rounded { border-radius: 4px; }
.ys-vrc-report .rounded-md { border-radius: 6px; }
.ys-vrc-report .rounded-lg { border-radius: 8px; }
.ys-vrc-report .rounded-xl { border-radius: 12px; }
.ys-vrc-report .rounded-full { border-radius: 9999px; }

.ys-vrc-report .border { border-width: 1px; border-style: solid; }
.ys-vrc-report .border-b { border-bottom-width: 1px; border-bottom-style: solid; }
.ys-vrc-report .border-r { border-right-width: 1px; border-right-style: solid; }
.ys-vrc-report .border-t { border-top-width: 1px; border-top-style: solid; }
.ys-vrc-report .border-t-2 { border-top-width: 2px; border-top-style: solid; }
.ys-vrc-report .border-slate-300 { border-color: #cbd5e1; }
.ys-vrc-report .border-slate-400 { border-color: #94a3b8; }
.ys-vrc-report .border-slate-700 { border-color: #334155; }
.ys-vrc-report .border-slate-800 { border-color: #1e293b; }
.ys-vrc-report .border-slate-800\/90 { border-color: rgba(30, 41, 59, 0.9); }
.ys-vrc-report .border-blue-500\/40 { border-color: rgba(59, 130, 246, 0.4); }
.ys-vrc-report .border-emerald-300 { border-color: #6ee7b7; }
.ys-vrc-report .border-rose-300 { border-color: #fda4af; }

.ys-vrc-report .bg-\[\#131c31\] { background-color: #131c31; }
.ys-vrc-report .bg-slate-50 { background-color: #f8fafc; }
.ys-vrc-report .bg-slate-100 { background-color: #f1f5f9; }
.ys-vrc-report .bg-slate-100\/75 { background-color: rgba(241, 245, 249, 0.75); }
.ys-vrc-report .bg-slate-200 { background-color: #e2e8f0; }
.ys-vrc-report .bg-slate-300 { background-color: #cbd5e1; }
.ys-vrc-report .bg-slate-800 { background-color: #1e293b; }
.ys-vrc-report .bg-slate-900\/35 { background-color: rgba(15, 23, 42, 0.35); }
.ys-vrc-report .bg-slate-900\/60 { background-color: rgba(15, 23, 42, 0.6); }
.ys-vrc-report .bg-slate-900\/70 { background-color: rgba(15, 23, 42, 0.7); }
.ys-vrc-report .bg-slate-900\/90 { background-color: rgba(15, 23, 42, 0.9); }
.ys-vrc-report .bg-blue-600 { background-color: #2563eb; }
.ys-vrc-report .bg-blue-600\/20 { background-color: rgba(37, 99, 235, 0.2); }
.ys-vrc-report .bg-blue-100\/90 { background-color: rgba(219, 234, 254, 0.9); }
.ys-vrc-report .bg-blue-950\/40 { background-color: rgba(23, 37, 84, 0.4); }
.ys-vrc-report .bg-emerald-500\/20 { background-color: rgba(16, 185, 129, 0.2); }
.ys-vrc-report .bg-emerald-100 { background-color: #d1fae5; }
.ys-vrc-report .bg-rose-500\/20 { background-color: rgba(244, 63, 94, 0.2); }
.ys-vrc-report .bg-rose-100 { background-color: #ffe4e6; }

.ys-vrc-report .text-\[9px\] { font-size: 9px; line-height: 13px; }
.ys-vrc-report .text-\[10px\] { font-size: 10px; line-height: 14px; }
.ys-vrc-report .text-\[11px\] { font-size: 11px; line-height: 15px; }
.ys-vrc-report .text-xs { font-size: 12px; line-height: 16px; }
.ys-vrc-report .text-sm { font-size: 14px; line-height: 20px; }
.ys-vrc-report .text-lg { font-size: 18px; line-height: 28px; }
.ys-vrc-report .text-xl { font-size: 20px; line-height: 28px; }
.ys-vrc-report .text-2xl { font-size: 24px; line-height: 32px; }

.ys-vrc-report .font-semibold { font-weight: 600; }
.ys-vrc-report .font-bold { font-weight: 700; }
.ys-vrc-report .font-extrabold { font-weight: 800; }
.ys-vrc-report .uppercase { text-transform: uppercase; }
.ys-vrc-report .tracking-wider { letter-spacing: 0.05em; }
.ys-vrc-report .tracking-tight { letter-spacing: -0.025em; }
.ys-vrc-report .text-left { text-align: left; }
.ys-vrc-report .text-center { text-align: center; }
.ys-vrc-report .text-right { text-align: right; }
.ys-vrc-report .truncate { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ys-vrc-report .whitespace-nowrap { white-space: nowrap; }

.ys-vrc-report .text-white { color: #ffffff; }
.ys-vrc-report .text-slate-200 { color: #e2e8f0; }
.ys-vrc-report .text-slate-300 { color: #cbd5e1; }
.ys-vrc-report .text-slate-400 { color: #94a3b8; }
.ys-vrc-report .text-slate-500 { color: #64748b; }
.ys-vrc-report .text-slate-600 { color: #475569; }
.ys-vrc-report .text-slate-700 { color: #334155; }
.ys-vrc-report .text-slate-800 { color: #1e293b; }
.ys-vrc-report .text-slate-900 { color: #0f172a; }
.ys-vrc-report .text-emerald-400 { color: #34d399; }
.ys-vrc-report .text-emerald-700 { color: #047857; }
.ys-vrc-report .text-emerald-800 { color: #065f46; }
.ys-vrc-report .text-blue-100 { color: #dbeafe; }
.ys-vrc-report .text-blue-300 { color: #93c5fd; }
.ys-vrc-report .text-blue-400 { color: #60a5fa; }
.ys-vrc-report .text-blue-700 { color: #1d4ed8; }
.ys-vrc-report .text-amber-400 { color: #fbbf24; }
.ys-vrc-report .text-amber-700 { color: #b45309; }
.ys-vrc-report .text-rose-400 { color: #fb7185; }
.ys-vrc-report .text-rose-500 { color: #f43f5e; }
.ys-vrc-report .text-rose-700 { color: #be123c; }
.ys-vrc-report .text-rose-800 { color: #9f1239; }

.ys-vrc-report .overflow-hidden { overflow: hidden; }
.ys-vrc-report .overflow-x-auto { overflow-x: auto; }
.ys-vrc-report .border-collapse { border-collapse: collapse; }
.ys-vrc-report .shadow { box-shadow: 0 1px 3px rgba(0, 0, 0, 0.35); }
.ys-vrc-report .transition { transition: all 0.15s ease; }
.ys-vrc-report .divide-y > :not([hidden]) ~ :not([hidden]) {
  border-top-width: 1px;
  border-top-style: solid;
}
.ys-vrc-report .divide-slate-300 > :not([hidden]) ~ :not([hidden]) {
  border-top-color: #cbd5e1;
}
.ys-vrc-report .divide-slate-800\/80 > :not([hidden]) ~ :not([hidden]) {
  border-top-color: rgba(30, 41, 59, 0.8);
}

/* Equal-width column layouts for Box Score & Shooting Breakdown */
.ys-vrc-report [data-vrc-shooting-table] {
  width: 100%;
  table-layout: fixed;
}
.png-card.report-boxscore {
  max-width: 1130px;
}
.png-card.report-boxscore.is-per-game {
  max-width: 1300px;
}
.ys-vrc-report [data-vrc-box-score] table {
  width: 100%;
  min-width: 1068px;
  table-layout: fixed;
}
.ys-vrc-report [data-vrc-box-score] th:nth-child(1),
.ys-vrc-report [data-vrc-box-score] td:nth-child(1) {
  width: 32px;
}
.ys-vrc-report [data-vrc-box-score] th:nth-child(2),
.ys-vrc-report [data-vrc-box-score] td:nth-child(2) {
  width: 220px;
}
.ys-vrc-report [data-vrc-box-score] th:nth-child(n+3),
.ys-vrc-report [data-vrc-box-score] td:nth-child(n+3) {
  width: calc((100% - 252px) / 17);
  padding-left: 3px;
  padding-right: 3px;
  font-size: 9.5px;
  letter-spacing: -0.02em;
}
.ys-vrc-report [data-vrc-box-score="Per Game"] table {
  min-width: 1240px;
}
.ys-vrc-report [data-vrc-box-score="Per Game"] th:nth-child(2),
.ys-vrc-report [data-vrc-box-score="Per Game"] td:nth-child(2) {
  width: 222px;
}
.ys-vrc-report [data-vrc-box-score="Per Game"] th:nth-child(n+3),
.ys-vrc-report [data-vrc-box-score="Per Game"] td:nth-child(n+3) {
  width: calc((100% - 254px) / 17);
  padding-left: 2px;
  padding-right: 2px;
  font-size: 9.5px;
  letter-spacing: -0.02em;
}

/* Equal-width column layout for Player Analytics (18 columns) */
.png-card.report-playeranalytics {
  max-width: 1180px;
}
.ys-vrc-report [data-vrc-player-analytics] table {
  width: 100%;
  min-width: 1110px;
  table-layout: fixed;
}
.ys-vrc-report [data-vrc-player-analytics] th:nth-child(1),
.ys-vrc-report [data-vrc-player-analytics] td:nth-child(1) {
  width: 36px;
}
.ys-vrc-report [data-vrc-player-analytics] th:nth-child(2),
.ys-vrc-report [data-vrc-player-analytics] td:nth-child(2) {
  width: 210px;
}
.ys-vrc-report [data-vrc-player-analytics] th:nth-child(n+3),
.ys-vrc-report [data-vrc-player-analytics] td:nth-child(n+3) {
  width: calc((100% - 246px) / 16);
  padding-left: 4px;
  padding-right: 4px;
  font-size: 10px;
  white-space: nowrap;
}

/* Legend & Shot Indicator Helpers */
.ys-dot-made {
  width: 10px;
  height: 10px;
  border-radius: 9999px;
  background: #10b981;
  display: inline-block;
}
.ys-legend-swatch-team {
  width: 12px;
  height: 4px;
  border-radius: 2px;
  background: #3b82f6;
  display: inline-block;
}
.ys-legend-swatch-opp {
  width: 12px;
  height: 0;
  border-top: 2px dashed #fb7185;
  display: inline-block;
}
.ys-legend-swatch-opp.is-pdf {
  border-top-color: #e11d48;
}
.ys-legend-swatch-fg {
  width: 10px;
  height: 10px;
  border-radius: 2px;
  background: #1e3a8a;
  border: 1px solid #3b82f6;
  display: inline-block;
}
.ys-legend-swatch-fg.is-pdf {
  background: #dbeafe;
  border-color: #60a5fa;
}
.ys-legend-swatch-ft {
  width: 12px;
  height: 4px;
  border-radius: 2px;
  background: #f59e0b;
  display: inline-block;
}

@page {
  size: A4 portrait;
  margin: 10mm;
}
@media print {
  body {
    background: #ffffff !important;
    color: #0f172a !important;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  .no-print {
    display: none !important;
  }
  .pdf-sheet, .png-card {
    box-shadow: none !important;
    border-radius: 0 !important;
    max-width: 100% !important;
    border: none !important;
  }
}
`;

const pdfA4Css = String.raw`
.pdf-sheet {
  width: 210mm;
  max-width: 100%;
  min-height: 0;
  aspect-ratio: 210 / 297;
  margin: 0 auto;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  overflow: visible;
  border-radius: 12px;
}
.pdf-sheet > div.p-6 {
  padding: 6mm !important;
  flex: 1;
}
.pdf-sheet .ys-report-header {
  padding: 5mm 6mm;
}
.pdf-sheet .ys-report-footer {
  margin-top: 5mm;
  padding-top: 3mm;
  font-size: 8pt;
}
.pdf-sheet h1 {
  font-size: 20px;
  line-height: 1.2;
}
.pdf-sheet [data-vrc-kpis] {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
.pdf-sheet [data-vrc-last5] {
  grid-template-columns: repeat(5, minmax(0, 1fr));
}
.pdf-sheet [data-vrc-performers] {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.pdf-sheet [data-vrc-four-factors],
.pdf-sheet [data-vrc-efficiency],
.pdf-sheet [data-vrc-trend-highlights] {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
.pdf-sheet [data-vrc-match-index] {
  grid-template-columns: repeat(9, minmax(0, 1fr));
}
.pdf-sheet [data-vrc-shooting-table] tbody td {
  color: #334155 !important;
  background: #ffffff !important;
}
.pdf-sheet [data-vrc-box-score] table {
  width: 100%;
  min-width: 0;
  table-layout: fixed;
  border-collapse: collapse;
  font-size: 7.8px;
  line-height: 1.2;
}
.pdf-sheet [data-vrc-box-score] th,
.pdf-sheet [data-vrc-box-score] td {
  padding: 2px 1px !important;
  overflow-wrap: anywhere;
  white-space: normal;
}
.pdf-sheet [data-vrc-box-score] th:nth-child(1),
.pdf-sheet [data-vrc-box-score] td:nth-child(1) {
  width: 3.5%;
}
.pdf-sheet [data-vrc-box-score] th:nth-child(2),
.pdf-sheet [data-vrc-box-score] td:nth-child(2) {
  width: 20%;
  text-align: left;
}
.pdf-sheet [data-vrc-box-score] th:nth-child(n+3),
.pdf-sheet [data-vrc-box-score] td:nth-child(n+3) {
  width: 4.25%;
}
.pdf-sheet [data-vrc-box-score] td {
  color: #334155 !important;
  background: #ffffff !important;
}
.pdf-sheet [data-vrc-box-score] tbody tr:nth-child(even) td {
  background: #f1f5f9 !important;
}
.pdf-sheet [data-vrc-box-score] td:nth-child(2) {
  font-size: 7.5px;
  font-weight: 600;
}
.pdf-sheet [data-vrc-box-score] th {
  font-size: 7px;
  line-height: 1.1;
}
.pdf-sheet [data-vrc-box-score] td:nth-child(6),
.pdf-sheet [data-vrc-box-score] td:nth-child(8),
.pdf-sheet [data-vrc-box-score] td:nth-child(10) {
  font-size: 7px;
  letter-spacing: -0.2px;
}
.pdf-sheet [data-vrc-box-score="Per Game"] td:nth-child(6),
.pdf-sheet [data-vrc-box-score="Per Game"] td:nth-child(8),
.pdf-sheet [data-vrc-box-score="Per Game"] td:nth-child(10) {
  font-size: 6.3px;
  letter-spacing: -0.3px;
}
.pdf-sheet [data-vrc-box-score] [colspan="2"] {
  white-space: nowrap;
  font-size: 6.5px;
}
.pdf-sheet [data-vrc-box-score] tfoot td {
  background: #e2e8f0 !important;
  color: #0f172a !important;
}
.pdf-sheet [data-vrc-box-score] tfoot tr:last-child td {
  background: #dbeafe !important;
}
.pdf-sheet [data-vrc-box-score] tr,
.pdf-sheet [data-vrc-player-analytics] tr,
.pdf-sheet .mt-5,
.pdf-sheet .mt-4.rounded-xl {
  break-inside: avoid;
  page-break-inside: avoid;
}
.pdf-sheet [data-vrc-player-analytics] table {
  width: 100%;
  min-width: 0;
  table-layout: fixed;
  border-collapse: collapse;
  font-size: 7.4px;
  line-height: 1.15;
}
.pdf-sheet [data-vrc-player-analytics] th,
.pdf-sheet [data-vrc-player-analytics] td {
  padding: 3px 1.5px !important;
  overflow-wrap: anywhere;
  white-space: normal;
}
.pdf-sheet [data-vrc-player-analytics] th:nth-child(1),
.pdf-sheet [data-vrc-player-analytics] td:nth-child(1) {
  width: 3.2%;
}
.pdf-sheet [data-vrc-player-analytics] th:nth-child(2),
.pdf-sheet [data-vrc-player-analytics] td:nth-child(2) {
  width: 18.8%;
  text-align: left;
  font-size: 7.4px;
  font-weight: 600;
}
.pdf-sheet [data-vrc-player-analytics] th:nth-child(n+3),
.pdf-sheet [data-vrc-player-analytics] td:nth-child(n+3) {
  width: 4.875%;
}
.pdf-sheet [data-vrc-player-analytics] th {
  font-size: 6.8px;
  line-height: 1.1;
}
.pdf-sheet [data-vrc-player-analytics] td {
  color: #334155 !important;
  background: #ffffff !important;
}
.pdf-sheet [data-vrc-player-analytics] tbody tr:nth-child(even) td {
  background: #f1f5f9 !important;
}
.pdf-sheet [data-vrc-player-analytics] [colspan="2"] {
  white-space: nowrap;
  font-size: 6.5px;
}
.pdf-sheet [data-vrc-player-analytics] tfoot td {
  background: #e2e8f0 !important;
  color: #0f172a !important;
}
@media print {
  .pdf-sheet {
    width: 190mm !important;
    max-width: none !important;
    min-height: 277mm !important;
    aspect-ratio: auto;
    flex: none;
    border: 0 !important;
    border-radius: 0 !important;
    box-shadow: none !important;
    overflow: visible !important;
  }
  .pdf-sheet > div.p-6 {
    padding: 6mm !important;
  }
  .pdf-sheet [data-vrc-box-score] thead {
    display: table-header-group;
  }
  .pdf-sheet [data-vrc-box-score] tr {
    break-inside: avoid;
    page-break-inside: avoid;
  }
}
`;

function brandLogo(height = 22) {
  return `<svg viewBox="0 0 180 124" style="height:${height}px;width:auto;display:inline-block;vertical-align:middle" xmlns="http://www.w3.org/2000/svg" aria-label="YS Logo"><defs><linearGradient id="ysRedGrad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#ef4444"/><stop offset="55%" stop-color="#b91c1c"/><stop offset="100%" stop-color="#7f1d1d"/></linearGradient><linearGradient id="ysRedShadow" x1="0%" y1="100%" x2="100%" y2="0%"><stop offset="0%" stop-color="#7f1d1d"/><stop offset="100%" stop-color="#dc2626"/></linearGradient><linearGradient id="ysGoldGrad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#fef08a"/><stop offset="45%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#b45309"/></linearGradient></defs><path d="M 76 18 C 110 8, 152 24, 166 56 C 148 34, 114 20, 76 18 Z" fill="url(#ysRedGrad)"/><path d="M 88 46 C 114 28, 146 30, 166 46 C 146 38, 116 38, 88 46 Z" fill="url(#ysRedGrad)"/><path d="M 126 14 C 138 28, 142 46, 132 60 C 136 46, 132 30, 126 14 Z" fill="url(#ysRedShadow)"/><path d="M 146 20 C 156 34, 158 50, 150 62 C 152 48, 150 34, 146 20 Z" fill="url(#ysRedShadow)"/><path d="M 68 22 C 114 -4, 174 18, 174 66 C 174 82, 166 94, 154 102 C 162 90, 166 78, 166 64 C 166 24, 116 6, 68 22 Z" fill="url(#ysGoldGrad)"/><polygon points="22,46 62,46 78,66 62,78" fill="url(#ysRedGrad)"/><polygon points="128,46 106,46 62,78 34,116 74,86" fill="url(#ysRedShadow)"/><polygon points="62,46 78,66 72,71 56,50" fill="#fca5a5" fill-opacity=".35"/><path d="M 168 62 L 108 62 C 94 62 84 68 74 80 L 122 80 C 134 80 136 90 122 94 L 64 94 C 48 94 36 104 26 118 C 44 108 64 104 88 104 L 128 104 C 154 104 166 86 150 74 L 104 74 L 114 68 L 160 68 Z" fill="url(#ysGoldGrad)"/></svg>`;
}

function renderHeader(isPdf, section, data) {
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
              <span>${esc(data.gender)}</span>
            </div>
          </div>
          <div class="sm:text-right text-xs">
            <div class="font-mono-num text-slate-300">Generated: <span class="font-semibold text-white">${generated}</span></div>
            <div class="text-[11px] text-blue-300 mt-0.5">Official Team Evaluation Sheet (A4)</div>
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
          <span>${esc(data.gender)}</span>
        </div>
      </div>
    </header>
  `;
}

function renderFooter(isPdf, data) {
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

/**
 * Injects the scoped Visual Report Cards stylesheet and Google Fonts once into <head>.
 */
export function ensureReportStyles() {
  if (!document.getElementById('ys-vrc-css')) {
    const style = document.createElement('style');
    style.id = 'ys-vrc-css';
    style.textContent = css + reportCss + pdfA4Css;
    document.head.append(style);
  }
  if (!document.getElementById('ys-vrc-font')) {
    const font = document.createElement('link');
    font.id = 'ys-vrc-font';
    font.rel = 'stylesheet';
    font.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;700&display=swap';
    document.head.append(font);
  }
}

export function renderReportStage(stage, section, data, format = 'png') {
  ensureReportStyles();
  const title = section.toUpperCase();
  const type = section === 'Team Trends' ? 'trends' : data.type;
  const isPdf = format === 'pdf';
  const isPerGame = type === 'boxscore' && data.mode === 'Per Game';
  const cardClass = isPdf ? 'pdf-sheet' : `png-card${isPerGame ? ' is-per-game' : ''}`;
  stage.innerHTML = `<article class="ys-vrc-report report-${type} ${cardClass} ${isPdf ? '' : 'p-6 sm:p-7'}">${renderHeader(isPdf, title, data)}<div class="${isPdf ? 'p-6' : ''}">${renderBody(type, { ...data, courtMode: data.courtMode || 'dots' }, isPdf)}${renderFooter(isPdf, data)}</div></article>`;
  stage.dataset.reportTitle = String(data.team + '_' + title + '_' + data.year).replace(/[^\w-]+/g, '_');
}

export async function exportReportStage(stage, format) {
  const source = stage?.firstElementChild;
  if (!source) return;
  const exportWidth = Math.max(source.offsetWidth, source.scrollWidth);
  const clone = source.cloneNode(true);
  const originals = [source, ...source.querySelectorAll('*')];
  const copies = [clone, ...clone.querySelectorAll('*')];
  originals.forEach((node, i) => {
    const styles = getComputedStyle(node);
    const copy = copies[i];
    for (const property of styles) {
      copy.style.setProperty(property, styles.getPropertyValue(property));
    }
  });
  if (format === 'pdf') {
    clone.style.setProperty('height', 'auto', 'important');
    clone.style.setProperty('aspect-ratio', 'auto', 'important');
  }
  const name = stage.dataset.reportTitle || 'Team_Report';
  if (format === 'pdf') {
    const popup = window.open('', '_blank');
    if (!popup) return;
    popup.document.write('<!doctype html><html><head><title>' + esc(name) + '</title><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;700&display=swap"><style>' + css + reportCss + pdfA4Css + 'body{margin:0;background:#fff}@page{size:A4 portrait;margin:10mm}@media print{body{margin:0}}</style></head><body>' + clone.outerHTML + '<script>window.onload=()=>window.print()<\/script></body></html>');
    popup.document.close();
    return;
  }
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-12000px;top:0;width:' + exportWidth + 'px;z-index:-1';
  host.append(clone);
  document.body.append(host);
  try {
    await document.fonts.ready;
    const url = await toPng(clone, { pixelRatio: 1, cacheBust: true });
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = clone.offsetWidth * 2;
    canvas.height = clone.offsetHeight * 2;
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    const link = document.createElement('a');
    link.download = name + '.png';
    link.href = canvas.toDataURL('image/png');
    link.click();
  } finally {
    host.remove();
  }
}