import { iconReset, iconTarget } from '../../../shared/ui/icons.js';
import { UI_FIELD_CLS, uiBadge, uiButton } from '../../../shared/ui/ui.js';
import { buildHexHeatmapMarkup, buildZoneBreakdownHtml } from '../shot-heatmap.js';
import { _escHtml } from './helpers.js';

let _scViewMode = 'dots'; // 'dots' | 'heatmap'
let _scShowZonePct = true;

const _scModeBtnCls = active =>
  `inline-flex items-center justify-center font-medium transition-colors cursor-pointer px-2.5 py-1 text-xs gap-1.5 rounded-md ${active ? 'bg-brand hover:bg-blue-500 text-white border border-transparent' : 'bg-elevated hover:bg-slate-800 text-slate-100 border border-border-subtle'}`;

function setBoxScoreShotChartViewMode(mode) {
  _scViewMode = mode === 'heatmap' ? 'heatmap' : 'dots';
  const dotsBtn = document.getElementById('sc-mode-dots');
  const heatBtn = document.getElementById('sc-mode-heatmap');
  const dotsWrap = document.getElementById('sc-dots-container');
  const heatWrap = document.getElementById('sc-heatmap-container');
  const pctWrap = document.getElementById('sc-zone-pct-wrap');
  if (dotsBtn) dotsBtn.className = _scModeBtnCls(_scViewMode === 'dots');
  if (heatBtn) heatBtn.className = _scModeBtnCls(_scViewMode === 'heatmap');
  if (dotsWrap) dotsWrap.style.display = _scViewMode === 'dots' ? '' : 'none';
  if (heatWrap) heatWrap.style.display = _scViewMode === 'heatmap' ? '' : 'none';
  if (pctWrap) pctWrap.style.display = _scViewMode === 'heatmap' ? 'inline-flex' : 'none';
  _filterMatchShotChart();
}

function toggleBoxScoreShotChartZonePct(checked) {
  _scShowZonePct = Boolean(checked);
  if (_scViewMode === 'heatmap') _filterMatchShotChart();
}

function _renderMatchShotChart(gsData, homeName, awayName) {
  const shots = gsData?.shotChart || [];
  if (!shots.length) {
    return `<div class="rounded-2xl border border-border-subtle bg-surface px-5 py-10 text-center flex flex-col items-center justify-center">
      <div class="mb-2 text-brand-light">${iconTarget(28)}</div>
      <div class="text-base font-bold text-slate-100">No Shooting Chart data</div>
      <div class="mt-1 text-[13px] text-slate-400">No shot data saved in the <strong>Shooting Chart</strong> tab for this match yet.</div>
      ${uiButton({ label: 'Reload Shots', icon: iconReset(13), variant: 'secondary', size: 'sm', className: 'mt-3.5', onclick: 'renderBoxScore()' })}
    </div>`;
  }

  const periods = [...new Set(shots.map(s => s.period))].sort((a, b) => a - b);
  const players = [...new Set(shots.map(s => s.playerName).filter(Boolean))].sort((a, b) => a.localeCompare(b));

  return `
  <div class="p-4 sm:p-5 rounded-2xl border border-border-subtle bg-surface">
    <div class="mb-3 flex flex-wrap items-center justify-between gap-2.5">
      <span class="inline-flex items-center gap-2 text-sm font-extrabold text-white">${iconTarget(16)} Shooting Chart</span>
      <div class="flex flex-wrap items-center gap-2.5">
        <div id="sc-summary-badges" class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-zinc-400"></div>
        <div class="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border-subtle bg-elevated p-1">
          <button type="button" id="sc-mode-dots" class="${_scModeBtnCls(_scViewMode === 'dots')}" onclick="setBoxScoreShotChartViewMode('dots')">Dots · Full Court</button>
          <button type="button" id="sc-mode-heatmap" class="${_scModeBtnCls(_scViewMode === 'heatmap')}" onclick="setBoxScoreShotChartViewMode('heatmap')">Heatmap · Half Court</button>
          <label id="sc-zone-pct-wrap" class="items-center gap-1.5 px-2 text-xs font-semibold text-slate-300 cursor-pointer select-none" style="display:${_scViewMode === 'heatmap' ? 'inline-flex' : 'none'}">
            <input type="checkbox" id="sc-zone-pct" class="accent-brand cursor-pointer" ${_scShowZonePct ? 'checked' : ''} onchange="toggleBoxScoreShotChartZonePct(this.checked)">
            <span>Zone %</span>
          </label>
        </div>
      </div>
    </div>

    <div class="mb-3.5 flex flex-wrap items-center gap-2">
      <select class="${UI_FIELD_CLS} !w-auto min-w-[150px] text-xs" id="sc-filter-team" onchange="_filterMatchShotChart()">
        <option value="all">All Teams</option>
        <option value="home">${_escHtml(homeName)}</option>
        <option value="away">${_escHtml(awayName)}</option>
      </select>
      <select class="${UI_FIELD_CLS} !w-auto min-w-[120px] text-xs" id="sc-filter-period" onchange="_filterMatchShotChart()">
        <option value="all">All Quarters</option>
        ${periods.map(p => `<option value="${p}">${p <= 4 ? 'Q' + p : 'OT' + (p - 4)}</option>`).join('')}
      </select>
      <select class="${UI_FIELD_CLS} !w-auto min-w-[120px] text-xs" id="sc-filter-result" onchange="_filterMatchShotChart()">
        <option value="all">Made &amp; Missed</option>
        <option value="made">Made Only</option>
        <option value="missed">Missed Only</option>
      </select>
      <select class="${UI_FIELD_CLS} !w-auto min-w-[170px] text-xs" id="sc-filter-player" onchange="_filterMatchShotChart()">
        <option value="all">All Players</option>
        ${players.map(pl => `<option value="${_escHtml(pl)}">${_escHtml(pl)}</option>`).join('')}
      </select>
    </div>

    <div id="sc-dots-container" style="${_scViewMode === 'dots' ? '' : 'display:none'}">
      <div class="relative w-full aspect-[28/15] rounded-xl overflow-hidden border border-border-subtle bg-elevated" id="sc-court-container">
        <!-- Horizontal Full Basketball Court SVG (FIBA 28m x 15m -> 2800x1500) -->
        <svg class="block w-full h-full" viewBox="0 0 2800 1500" preserveAspectRatio="xMidYMid meet">
          <rect x="0" y="0" width="2800" height="1500" fill="#0f1115" />
          <rect x="1" y="1" width="2798" height="1498" fill="none" stroke="#334155" stroke-width="5" />
          <line x1="1400" y1="0" x2="1400" y2="1500" stroke="#334155" stroke-width="5" />
          <circle cx="1400" cy="750" r="180" fill="none" stroke="#334155" stroke-width="5" />
          <rect x="0" y="505" width="580" height="490" fill="rgba(59,130,246,0.06)" stroke="#334155" stroke-width="5" />
          <path d="M 580 570 A 180 180 0 0 1 580 930" fill="none" stroke="#334155" stroke-width="5" />
          <path d="M 580 570 A 180 180 0 0 0 580 930" fill="none" stroke="#334155" stroke-width="5" stroke-dasharray="24 24" />
          <path d="M 0 90 L 299 90 A 675 675 0 0 1 299 1410 L 0 1410" fill="none" stroke="#475569" stroke-width="5" />
          <path d="M 120 625 L 157.5 625 A 125 125 0 0 1 157.5 875 L 120 875" fill="none" stroke="#334155" stroke-width="4" />
          <line x1="120" y1="660" x2="120" y2="840" stroke="#94a3b8" stroke-width="8" />
          <circle cx="157.5" cy="750" r="22.5" fill="none" stroke="#f59e0b" stroke-width="7" />
          <rect x="2220" y="505" width="580" height="490" fill="rgba(239,68,68,0.06)" stroke="#334155" stroke-width="5" />
          <path d="M 2220 570 A 180 180 0 0 0 2220 930" fill="none" stroke="#334155" stroke-width="5" />
          <path d="M 2220 570 A 180 180 0 0 1 2220 930" fill="none" stroke="#334155" stroke-width="5" stroke-dasharray="24 24" />
          <path d="M 2800 90 L 2501 90 A 675 675 0 0 0 2501 1410 L 2800 1410" fill="none" stroke="#475569" stroke-width="5" />
          <path d="M 2680 625 L 2642.5 625 A 125 125 0 0 0 2642.5 875 L 2680 875" fill="none" stroke="#334155" stroke-width="4" />
          <line x1="2680" y1="660" x2="2680" y2="840" stroke="#94a3b8" stroke-width="8" />
          <circle cx="2642.5" cy="750" r="22.5" fill="none" stroke="#f59e0b" stroke-width="7" />
        </svg>
        <div id="sc-dots-layer" class="absolute inset-0 pointer-events-none"></div>
      </div>

      <div id="sc-hover-info" class="mt-2.5 text-xs text-slate-300 text-center min-h-[18px]">
        Hover or click a shot marker to view details.
      </div>
      <div class="mt-2 flex flex-wrap items-center justify-center gap-4 text-[11px] text-slate-400">
        <span class="inline-flex items-center gap-1.5"><span class="inline-block w-2.5 h-2.5 rounded-full bg-emerald-500"></span>${_escHtml(homeName)} Made</span>
        <span class="inline-flex items-center gap-1.5"><span class="inline-block w-2.5 h-2.5 rounded-full bg-red-500"></span>${_escHtml(homeName)} Missed</span>
        <span class="inline-flex items-center gap-1.5"><span class="inline-block w-2.5 h-2.5 rounded-full bg-blue-500"></span>${_escHtml(awayName)} Made</span>
        <span class="inline-flex items-center gap-1.5"><span class="inline-block w-2.5 h-2.5 rounded-full bg-amber-court"></span>${_escHtml(awayName)} Missed</span>
      </div>
    </div>

    <div id="sc-heatmap-container" style="${_scViewMode === 'heatmap' ? '' : 'display:none'}"></div>
  </div>`;
}

function _filterMatchShotChart() {
  const gsData = window._currentGsData;
  const layer = document.getElementById('sc-dots-layer');
  const heatWrap = document.getElementById('sc-heatmap-container');
  const badges = document.getElementById('sc-summary-badges');
  if (!gsData?.shotChart || (!layer && !heatWrap)) return;

  const teamF = document.getElementById('sc-filter-team')?.value || 'all';
  const perF = document.getElementById('sc-filter-period')?.value || 'all';
  const resF = document.getElementById('sc-filter-result')?.value || 'all';
  const playerF = document.getElementById('sc-filter-player')?.value || 'all';

  const filtered = gsData.shotChart.filter(s => {
    if (teamF !== 'all' && s.side !== teamF) return false;
    if (perF !== 'all' && String(s.period) !== perF) return false;
    if (resF === 'made' && !s.made) return false;
    if (resF === 'missed' && s.made) return false;
    if (playerF !== 'all' && s.playerName !== playerF) return false;
    return true;
  });

  const madeCount = filtered.filter(s => s.made).length;
  const fgPct = filtered.length ? ((madeCount / filtered.length) * 100).toFixed(1) + '%' : '—';
  if (badges) {
    badges.innerHTML = `
      <span>Shots <strong class="font-mono font-semibold text-zinc-100">${filtered.length}</strong></span>
      <span class="text-zinc-600">·</span>
      <span>Made <strong class="font-mono font-semibold text-emerald-400">${madeCount}</strong></span>
      <span class="text-zinc-600">·</span>
      <span>Missed <strong class="font-mono font-semibold text-rose-400">${filtered.length - madeCount}</strong></span>
      <span class="text-zinc-600">·</span>
      <span>FG% <strong class="font-mono font-semibold text-brand-light">${fgPct}</strong></span>`;
  }

  if (_scViewMode === 'dots' && layer) {
    layer.innerHTML = filtered.map(s => {
      let left = s.left;
      let top = s.top;
      if (s.nx != null && s.ny != null) {
        const isSecondHalf = s.period >= 3;
        const flipCourt = teamF !== 'all' ? isSecondHalf : (s.side === 'away' ? !isSecondHalf : isSecondHalf);
        left = flipCourt ? (100 - s.nx) : s.nx;
        top = flipCourt ? s.ny : (100 - s.ny);
      }
      const label = `Q${s.period} · #${s.playerNo || '?'} ${s.playerName || ''} — ${s.shotDesc} (${s.made ? 'MADE' : 'MISSED'})`;
      const dotTone = s.side === 'home'
        ? (s.made ? 'bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.7)]' : 'bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.65)]')
        : (s.made ? 'bg-blue-500 shadow-[0_0_6px_rgba(59,130,246,0.7)]' : 'bg-amber-court shadow-[0_0_6px_rgba(245,158,11,0.65)]');
      return `<span class="absolute w-[11px] h-[11px] rounded-full -translate-x-1/2 -translate-y-1/2 pointer-events-auto cursor-pointer border-[1.5px] border-surface/90 transition-transform duration-100 hover:scale-150 hover:z-[5] ${dotTone}"
        style="top:${top}%;left:${left}%"
        title="${_escHtml(label)}"
        onmouseenter="document.getElementById('sc-hover-info').textContent=this.title"
        onclick="document.getElementById('sc-hover-info').textContent=this.title"></span>`;
    }).join('');
  } else if (_scViewMode === 'heatmap' && heatWrap) {
    const toHalfShot = s => ({
      ...s,
      nx: s.nx ?? (s.left > 50 ? 100 - s.left : s.left),
      ny: s.ny ?? (s.left > 50 ? s.top : 100 - s.top),
    });
    const halfFiltered = filtered.map(toHalfShot);
    const halfBaseline = gsData.shotChart.map(toHalfShot);
    heatWrap.innerHTML = `
      <div class="grid grid-cols-1 lg:grid-cols-[minmax(0,480px)_1fr] gap-5 items-start">
        <div>
          ${buildHexHeatmapMarkup({
            shots: halfFiltered,
            baselineShots: halfBaseline,
            infoElementId: 'sc-heatmap-info',
            maxWidth: '480px',
            showZonePct: _scShowZonePct,
          })}
        </div>
        ${buildZoneBreakdownHtml(halfFiltered, halfBaseline)}
      </div>`;
  }
}

export {
  _renderMatchShotChart,
  _filterMatchShotChart,
  setBoxScoreShotChartViewMode,
  toggleBoxScoreShotChartZonePct,
};
