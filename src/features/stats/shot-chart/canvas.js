import { buildHexHeatmapMarkup, buildZoneBreakdownHtml } from '../shot-heatmap.js';

let _shotChartViewMode = 'dots'; // 'dots' | 'heatmap'
let _shotChartShowZonePct = true;
const MAX_SCATTER_DOTS = 500;

const _modeBtnCls = active =>
  `inline-flex items-center justify-center font-medium transition-colors cursor-pointer px-2.5 py-1 text-xs gap-1.5 rounded-md ${active ? 'bg-brand hover:bg-blue-500 text-white border border-transparent' : 'bg-elevated hover:bg-slate-800 text-slate-100 border border-border-subtle'}`;

function getShotChartViewMode() {
  return _shotChartViewMode;
}

function getShotChartShowZonePct() {
  return _shotChartShowZonePct;
}

function _bindShotChartInteractions() {
  const dotsLayer = document.getElementById('gsc-dots-layer');
  const hoverInfo = document.getElementById('gsc-hover-info');
  if (dotsLayer && !dotsLayer._boundTip) {
    dotsLayer._boundTip = true;
    const handleDot = e => {
      const dot = e.target?.closest?.('.sc-dot');
      if (dot && hoverInfo) hoverInfo.textContent = dot.getAttribute('data-tip') || '';
    };
    dotsLayer.addEventListener('click', handleDot);
    dotsLayer.addEventListener('mouseover', handleDot);
  }

  const heatWrap = document.getElementById('gsc-heatmap-container');
  if (heatWrap && !heatWrap._boundTip) {
    heatWrap._boundTip = true;
    const handleHex = e => {
      const poly = e.target?.closest?.('polygon[data-tip]');
      if (!poly) return;
      const infoId = poly.getAttribute('data-info-id') || 'gsc-heatmap-info';
      const el = document.getElementById(infoId);
      if (el) el.textContent = poly.getAttribute('data-tip') || '';
    };
    heatWrap.addEventListener('click', handleHex);
    heatWrap.addEventListener('mouseover', handleHex);
  }
}

function setGlobalShotChartViewMode(mode) {
  _shotChartViewMode = mode === 'heatmap' ? 'heatmap' : 'dots';
  const btnDots = document.getElementById('gsc-mode-dots');
  const btnHeat = document.getElementById('gsc-mode-heatmap');
  if (btnDots) btnDots.className = _modeBtnCls(_shotChartViewMode === 'dots');
  if (btnHeat) btnHeat.className = _modeBtnCls(_shotChartViewMode === 'heatmap');

  const dotsWrap = document.getElementById('gsc-dots-container');
  const heatWrap = document.getElementById('gsc-heatmap-container');
  const zonePctWrap = document.getElementById('gsc-zone-pct-wrap');
  if (dotsWrap) dotsWrap.style.display = _shotChartViewMode === 'dots' ? '' : 'none';
  if (heatWrap) heatWrap.style.display = _shotChartViewMode === 'heatmap' ? '' : 'none';
  if (zonePctWrap) zonePctWrap.style.display = _shotChartViewMode === 'heatmap' ? 'inline-flex' : 'none';

  filterGlobalShotChart();
}

function toggleGlobalShotChartZonePct(checked) {
  _shotChartShowZonePct = Boolean(checked);
  filterGlobalShotChart();
}

function filterGlobalShotChart() {
  const allShots = window._globalShotChartData || [];
  const layer = document.getElementById('gsc-dots-layer');
  const heatWrap = document.getElementById('gsc-heatmap-container');
  const badges = document.getElementById('gsc-summary-badges');
  const hoverInfo = document.getElementById('gsc-hover-info');
  if (!layer) return;

  const compF = document.getElementById('gsc-comp')?.value || '';
  const levelF = document.getElementById('gsc-level')?.value || '';
  const ageF = document.getElementById('gsc-age')?.value || '';
  const yearF = document.getElementById('gsc-year')?.value || '';
  const teamF = document.getElementById('gsc-team')?.value || '';
  const genderF = document.getElementById('gsc-gender')?.value || '';
  const matchF = document.getElementById('gsc-match')?.value || '';
  const playerF = document.getElementById('gsc-player')?.value || '';
  const perF = document.getElementById('gsc-period')?.value || '';
  const resF = document.getElementById('gsc-result')?.value || '';

  if (!compF && !teamF && !matchF && !playerF) {
    const hasSecondary = Boolean(yearF || levelF || ageF || genderF);
    const msg = hasSecondary
      ? 'Select a Competition, Team, Match, or Player above to display shots on the court.'
      : 'Select a competition or team above to display shots on the court.';
    const heatMsg = hasSecondary
      ? 'Select a Competition, Team, Match, or Player above to display the shooting heatmap.'
      : 'Select a competition or team above to display the shooting heatmap.';
    layer.innerHTML = '';
    if (badges) badges.innerHTML = '';
    if (hoverInfo) hoverInfo.textContent = msg;
    if (heatWrap) {
      heatWrap.innerHTML = `<div class="px-5 py-9 text-center text-slate-400 text-[13px]">${heatMsg}</div>`;
    }
    return;
  }

  const competitionScope = allShots.filter(s => {
    if (compF && s.competition !== compF) return false;
    if (levelF && s.level !== levelF) return false;
    if (levelF === 'Club' && ageF && s.ageGroup !== ageF) return false;
    if (yearF && s.year !== yearF) return false;
    if (genderF && s.gender !== genderF) return false;
    return true;
  });

  const filtered = competitionScope.filter(s => {
    if (teamF && s.teamName !== teamF) return false;
    if (matchF && String(s.matchId || '') !== matchF) return false;
    if (playerF && s.playerName !== playerF) return false;
    if (perF === 'ot' && s.period <= 4) return false;
    if (perF && perF !== 'ot' && String(s.period) !== perF) return false;
    if (resF === 'made' && !s.made) return false;
    if (resF === 'missed' && s.made) return false;
    return true;
  });

  let madeCount = 0;
  for (const s of filtered) {
    if (s.made) madeCount++;
  }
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

  if (_shotChartViewMode === 'dots') {
    const cappedShots = filtered.length > MAX_SCATTER_DOTS
      ? filtered.slice(filtered.length - MAX_SCATTER_DOTS)
      : filtered;

    if (hoverInfo) {
      hoverInfo.textContent = filtered.length > MAX_SCATTER_DOTS
        ? `Showing latest ${MAX_SCATTER_DOTS} of ${filtered.length} shots for smooth performance. Narrow filters or switch to Heatmap for all shots.`
        : 'Hover or click a shot dot to view details.';
    }

    const frag = document.createDocumentFragment();
    for (const s of cappedShots) {
      let left = s.left;
      let top = s.top;
      if (s.nx != null && s.ny != null) {
        const isSecondHalf = s.period >= 3;
        const flipCourt = teamF ? isSecondHalf : (s.isAway ? !isSecondHalf : isSecondHalf);
        left = flipCourt ? (100 - s.nx) : s.nx;
        top = flipCourt ? s.ny : (100 - s.ny);
      }
      const qLabel = s.period <= 4 ? `Q${s.period}` : `OT${s.period - 4}`;
      const label = `[${s.date} · ${s.homeName || 'Home'} vs ${s.awayName || 'Away'}] ${qLabel} · #${s.playerNo || '?'} ${s.playerName || ''} (${s.teamName}) — ${s.shotDesc} (${s.made ? 'MADE' : 'MISSED'})`;
      const span = document.createElement('span');
      span.className = `sc-dot ${s.made ? 'made' : 'missed'}`;
      span.style.top = `${top}%`;
      span.style.left = `${left}%`;
      if (s.made) span.style.zIndex = '2';
      span.setAttribute('data-tip', label);
      frag.appendChild(span);
    }
    layer.replaceChildren(frag);
  } else if (heatWrap) {
    if (hoverInfo) hoverInfo.textContent = 'Hover or tap a hexagon zone to inspect FG% vs Event Average.';
    const baseShots = competitionScope.length ? competitionScope : allShots;
    heatWrap.innerHTML = `
      <div class="grid grid-cols-1 lg:grid-cols-[minmax(0,480px)_1fr] gap-5 items-start">
        <div>
          ${buildHexHeatmapMarkup({
            shots: filtered,
            baselineShots: baseShots,
            infoElementId: 'gsc-heatmap-info',
            maxWidth: '480px',
            showZonePct: _shotChartShowZonePct,
          })}
        </div>
        ${buildZoneBreakdownHtml(filtered, baseShots)}
      </div>`;
  }
}

export {
  _modeBtnCls,
  getShotChartViewMode,
  getShotChartShowZonePct,
  _bindShotChartInteractions,
  setGlobalShotChartViewMode,
  toggleGlobalShotChartZonePct,
  filterGlobalShotChart,
};
