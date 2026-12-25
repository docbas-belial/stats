import { iconReset, iconTarget } from '../../../shared/ui/icons.js';
import { UI_FIELD_CLS, uiBadge, uiButton } from '../../../shared/ui/ui.js';
import { _escHtml } from './helpers.js';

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
      <div id="sc-summary-badges" class="flex flex-wrap gap-2 text-xs"></div>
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

    <div class="relative w-full aspect-[1000/536] rounded-xl overflow-hidden border border-border-subtle bg-elevated" id="sc-court-container">
      <!-- Horizontal Full Basketball Court SVG (28m x 15m) -->
      <svg class="block w-full h-full" viewBox="0 0 1000 536" preserveAspectRatio="none">
        <rect x="0" y="0" width="1000" height="536" fill="#131c2e" />
        <rect x="10" y="10" width="980" height="516" fill="none" stroke="#334155" stroke-width="2" />
        <line x1="500" y1="10" x2="500" y2="526" stroke="#334155" stroke-width="2" />
        <circle cx="500" cy="268" r="64" fill="none" stroke="#334155" stroke-width="2" />
        <rect x="10" y="181" width="190" height="174" fill="rgba(59,130,246,0.06)" stroke="#334155" stroke-width="2" />
        <circle cx="200" cy="268" r="64" fill="none" stroke="#334155" stroke-width="2" />
        <path d="M 10 38 L 95 38 A 238 238 0 0 1 95 498 L 10 498" fill="none" stroke="#475569" stroke-width="2" />
        <circle cx="62" cy="268" r="8" fill="none" stroke="#f59e0b" stroke-width="2.5" />
        <line x1="48" y1="238" x2="48" y2="298" stroke="#94a3b8" stroke-width="3" />
        <rect x="800" y="181" width="190" height="174" fill="rgba(239,68,68,0.06)" stroke="#334155" stroke-width="2" />
        <circle cx="800" cy="268" r="64" fill="none" stroke="#334155" stroke-width="2" />
        <path d="M 990 38 L 905 38 A 238 238 0 0 0 905 498 L 990 498" fill="none" stroke="#475569" stroke-width="2" />
        <circle cx="938" cy="268" r="8" fill="none" stroke="#f59e0b" stroke-width="2.5" />
        <line x1="952" y1="238" x2="952" y2="298" stroke="#94a3b8" stroke-width="3" />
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
  </div>`;
}

function _filterMatchShotChart() {
  const gsData = window._currentGsData;
  const layer = document.getElementById('sc-dots-layer');
  const badges = document.getElementById('sc-summary-badges');
  if (!gsData?.shotChart || !layer) return;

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
      ${uiBadge(`Total: ${filtered.length}`, { tone: 'brand' })}
      ${uiBadge(`Made: ${madeCount}`, { tone: 'success' })}
      ${uiBadge(`Missed: ${filtered.length - madeCount}`, { tone: 'danger' })}
      ${uiBadge(`FG%: ${fgPct}`, { tone: 'neutral' })}`;
  }

  layer.innerHTML = filtered.map(s => {
    const label = `Q${s.period} · #${s.playerNo || '?'} ${s.playerName || ''} — ${s.shotDesc} (${s.made ? 'MADE' : 'MISSED'})`;
    const dotTone = s.side === 'home'
      ? (s.made ? 'bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.7)]' : 'bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.65)]')
      : (s.made ? 'bg-blue-500 shadow-[0_0_6px_rgba(59,130,246,0.7)]' : 'bg-amber-court shadow-[0_0_6px_rgba(245,158,11,0.65)]');
    return `<span class="absolute w-[11px] h-[11px] rounded-full -translate-x-1/2 -translate-y-1/2 pointer-events-auto cursor-pointer border-[1.5px] border-surface/90 transition-transform duration-100 hover:scale-150 hover:z-[5] ${dotTone}"
      style="top:${s.top}%;left:${s.left}%"
      title="${_escHtml(label)}"
      onmouseenter="document.getElementById('sc-hover-info').textContent=this.title"
      onclick="document.getElementById('sc-hover-info').textContent=this.title"></span>`;
  }).join('');
}

export {
  _renderMatchShotChart,
  _filterMatchShotChart,
};
