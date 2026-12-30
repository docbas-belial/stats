import { esc, num, reportCard, sectionHeading, trendSvg } from './charts.js';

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
      <td class="px-3.5 py-2.5 text-center font-mono-num ${isPdf ? 'text-slate-700' : 'text-slate-300'} ${colBdr}">${esc(r.madeAtt)}</td>
      <td class="px-3.5 py-2.5 text-center font-mono-num font-bold ${isPdf ? 'text-blue-700' : 'text-blue-400'} ${colBdr}">${esc(r.pct)}</td>
      <td class="px-3.5 py-2.5 text-center font-mono-num font-bold ${isPdf ? 'text-slate-900' : 'text-white'} ${colBdr}">${esc(r.totalPts)}</td>
      <td class="px-3.5 py-2.5 text-center font-mono-num font-semibold ${isPdf ? 'text-emerald-700' : 'text-emerald-400'} ${colBdr}">${esc(r.perGame)}</td>
      <td class="px-3.5 py-2.5 text-center font-mono-num ${isPdf ? 'text-slate-600' : 'text-slate-400'}">${esc(r.share)}</td>
    </tr>
  `).join('');

  const sb = d.scoringBreakdown;
  const sbCards = (sb?.trackedGp > 0 ? sb.cards : []).map(c => reportCard(
    isPdf,
    `<div class="flex items-start justify-between gap-1.5">
       <span class="text-[10px] leading-tight font-extrabold ${isPdf ? 'text-blue-700' : 'text-blue-400'}">${esc(c.label)}</span>
       <span class="shrink-0 whitespace-nowrap text-[9px] font-mono-num ${isPdf ? 'text-slate-600' : 'text-slate-400'}">Opp ${esc(c.oppAvg)}</span>
     </div>
     <div class="mt-auto pt-2">
       <div class="flex items-baseline gap-1 font-mono-num">
         <span class="text-xl font-extrabold ${isPdf ? 'text-slate-900' : 'text-white'}">${esc(c.teamAvg)}</span>
         ${c.hasData ? `<span class="text-[9px] font-semibold ${isPdf ? 'text-slate-600' : 'text-slate-400'}">PPG</span>` : ''}
       </div>
       <div class="w-full h-1.5 rounded-full ${isPdf ? 'bg-slate-300' : 'bg-slate-800'} mt-2 overflow-hidden">
         <div class="h-full rounded-full ${c.better ? 'bg-blue-600' : (isPdf ? 'bg-amber-600' : 'bg-amber-500')}" style="width:${Math.max(0, Math.min(100, num(c.barPct)))}%"></div>
       </div>
       <div class="text-[9px] font-mono-num ${isPdf ? 'text-slate-600' : 'text-slate-400'} mt-1.5">${c.hasData ? `${esc(c.teamTotal)} tot${c.share ? ` · ${esc(c.share)}` : ''}` : 'Not synced'}</div>
     </div>`,
    'p-3 flex flex-col'
  ));
  const sbMeta = sb?.trackedGp > 0
    ? (sb.trackedGp < sb.totalGp ? `${sb.trackedGp}/${sb.totalGp} Games · Per Game` : 'vs Opponents · Per Game')
    : '';
  const sbSection = sbCards.length ? `
    <div class="mt-5">
      ${sectionHeading('Scoring Breakdown', isPdf, sbMeta)}
      <div data-vrc-scoring-breakdown class="grid grid-cols-1 sm:grid-cols-5 gap-2.5">${sbCards.join('')}</div>
    </div>` : '';

  return `
    <div class="mt-5">
      ${sectionHeading('Four Factors', isPdf)}
      <div data-vrc-four-factors class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">${factors.join('')}</div>
    </div>
    <div class="mt-5">
      ${sectionHeading('Efficiency', isPdf)}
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
    ${sbSection}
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

  const headings = ['#', 'Player', 'GP', 'MIN', 'PTS', 'FG', 'FG%', '2P', '2P%', '3P', '3P%', 'FT', 'FT%', 'ORB', 'DRB', 'REB', 'AST', 'STL', 'BLK', 'TOV', 'PF', 'EFF'];
  const cellPad = 'px-1 py-2';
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
      <td class="${cellPad} text-center font-mono-num whitespace-nowrap ${colBdr}">${esc(fmt(p.p2m, p.gp))}/${esc(fmt(p.p2a, p.gp))}</td>
      <td class="${cellPad} text-center font-mono-num ${colBdr}">${calcPct(p.p2m, p.p2a)}</td>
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
      <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(fmt(p.pf, p.gp))}</td>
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

  return `
    ${toggle}
    <div data-vrc-box-score="${esc(d.mode || 'Total')}" class="mt-4 rounded-xl overflow-hidden border ${isPdf ? 'border-slate-400' : 'border-slate-800 bg-[#131c31]'}">
      <div class="overflow-x-auto">
        <table class="w-full text-[10px] border-collapse">
          <thead>
            <tr class="${isPdf ? 'bg-slate-200 text-slate-800 border-b border-slate-400' : 'bg-slate-900/70 text-slate-400 border-b border-slate-800'}">
              ${headings.map((h, i, arr) => `<th class="${h === 'Player' ? namePad : cellPad} ${h === 'Player' ? 'text-left' : 'text-center'} whitespace-nowrap ${i < arr.length - 1 ? colBdr : ''} ${h === 'EFF' ? (isPdf ? 'text-blue-700' : 'text-blue-400') : ''}">${h}</th>`).join('')}
            </tr>
          </thead>
          <tbody class="divide-y ${isPdf ? 'divide-slate-300' : 'divide-slate-800/80'}">${players.map(row).join('')}</tbody>
          <tfoot class="border-t-2 ${isPdf ? 'border-slate-400' : 'border-slate-700'}">
            ${!isAvg ? `<tr class="${isPdf ? 'bg-slate-200 text-slate-900' : 'bg-slate-900/90 text-white'} font-extrabold">
              <td colspan="2" class="${namePad} text-left whitespace-nowrap ${colBdr}">TEAM TOTAL</td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}"></td>
              <td class="${cellPad} text-center font-mono-num whitespace-nowrap ${colBdr}"></td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.pts)}</td>
              <td class="${cellPad} text-center font-mono-num whitespace-nowrap ${colBdr}">${esc(tot.fg)}</td>
              <td class="${cellPad} text-center font-mono-num ${isPdf ? 'text-blue-700' : 'text-blue-400'} ${colBdr}">${esc(tot.fgPct || '')}</td>
              <td class="${cellPad} text-center font-mono-num whitespace-nowrap ${colBdr}">${esc(tot.two)}</td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.twoPct || '')}</td>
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
              <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.pf)}</td>
              <td class="${cellPad} text-center font-mono-num ${isPdf ? 'text-emerald-700' : 'text-emerald-400'}">${esc(tot.eff)}</td>
            </tr>` : `<tr class="${isPdf ? 'bg-blue-100/90 text-slate-900' : 'bg-blue-950/40 text-blue-100'} font-bold">
              <td colspan="2" class="${namePad} text-left whitespace-nowrap ${colBdr}">TEAM AVERAGE</td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}"></td>
              <td class="${cellPad} text-center font-mono-num whitespace-nowrap ${colBdr}"></td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(avg.pts)}</td>
              <td class="${cellPad} text-center font-mono-num whitespace-nowrap ${colBdr}">${esc(avg.fg)}</td>
              <td class="${cellPad} text-center font-mono-num ${isPdf ? 'text-blue-700' : 'text-blue-400'} ${colBdr}">${esc(avg.fgPct || tot.fgPct || '')}</td>
              <td class="${cellPad} text-center font-mono-num whitespace-nowrap ${colBdr}">${esc(avg.two)}</td>
              <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(avg.twoPct || tot.twoPct || '')}</td>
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
              <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(avg.pf)}</td>
              <td class="${cellPad} text-center font-mono-num ${isPdf ? 'text-emerald-700' : 'text-emerald-400'}">${esc(avg.eff)}</td>
            </tr>`}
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
             <span class="flex items-center gap-1.5"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#f43f5e" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg> Missed</span>`
      : `<span>10-Zone FIBA Hexbin Chart • FG%</span>`}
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
  const headings = ['#', 'Player', 'GP', 'MIN/G', 'PPG', 'FG%', '2PT%', '3PT%', 'FT%', 'RPG', 'APG', 'SPG', 'BPG', 'TOV/G', 'eFG%', 'TS%', 'PPP', 'EFF'];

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
      <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(r.tov)}</td>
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
                  <td colspan="2" class="${namePad} text-left whitespace-nowrap ${colBdr}">TOTAL</td>
                  <td class="${cellPad} text-center font-mono-num ${colBdr}"></td>
                  <td class="${cellPad} text-center font-mono-num ${colBdr}"></td>
                  <td class="${cellPad} text-center font-mono-num ${isPdf ? 'text-blue-700' : 'text-blue-400'} ${colBdr}">${esc(tot.ppg)}</td>
                  <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.fgPct)}</td>
                  <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.p2Pct)}</td>
                  <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.p3Pct)}</td>
                  <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.ftPct)}</td>
                  <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.rpg)}</td>
                  <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.apg)}</td>
                  <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.spg)}</td>
                  <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.bpg)}</td>
                  <td class="${cellPad} text-center font-mono-num ${colBdr}">${esc(tot.tov)}</td>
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

export function renderBody(type, d, isPdf = false) {
  if (type === 'overview') return renderOverview(d, isPdf);
  if (type === 'analytics') return renderAnalytics(d, isPdf);
  if (type === 'playeranalytics') return renderPlayerAnalyticsReport(d, isPdf);
  if (type === 'boxscore') return renderBoxScore(d, isPdf);
  if (type === 'shotchart') return renderShotChart(d, isPdf);
  if (type === 'trends') return renderTrends(d, isPdf);
  return d.html || '';
}
