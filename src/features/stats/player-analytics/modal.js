import {
  computePlayerDerived,
  fmtMinutesAvg,
  fmtMinutesTotal,
} from '../../../shared/utils/match-utils.js';
import { bindModalEscape, uiButton } from '../../../shared/ui/ui.js';
import { iconX } from '../../../shared/ui/icons.js';

const safeHtml = value => (typeof escapeHtml === 'function'
  ? escapeHtml(value)
  : String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])));

export function showPlayerAnalyticsFibaModal(idx) {
  const ctx = window._paCtx;
  if (!ctx || !ctx.rows[idx]) return;
  const { p, s } = ctx.rows[idx];
  const gp = s.gp || 0;

  const pct = (m, a) => (a > 0 ? `${((m / a) * 100).toFixed(1)}%` : '—');
  const avg = v => (gp > 0 ? (v / gp).toFixed(1) : '0.0');
  const derived = computePlayerDerived(s);
  const eff = derived.eff;
  const efg = derived.efgPctVal != null ? `${derived.efgPctVal.toFixed(1)}%` : '—';
  const ts = derived.tsPctVal != null ? `${derived.tsPctVal.toFixed(1)}%` : '—';
  const ppp = derived.pppVal != null ? derived.pppVal.toFixed(2) : '—';
  const minTotal = fmtMinutesTotal(s.minsSum, s.minsGp > 0);
  const minAvg = fmtMinutesAvg(s.minsSum, s.minsGp);

  const bodyHtml = `
    <div class="text-xs text-slate-400 mb-3">
      ${ctx.team ? `<strong class="text-slate-200">${safeHtml(ctx.team)}</strong> · ` : ''}${gp} ${gp === 1 ? 'game' : 'games'}${ctx.scopeLabel ? ` · ${safeHtml(ctx.scopeLabel)}` : ''}
    </div>

    <div class="grid grid-cols-3 sm:grid-cols-6 gap-px bg-subtle rounded-[10px] overflow-hidden mb-3.5 border border-subtle">
      ${[
      ['MIN', minAvg],
      ['PTS', avg(s.pts)],
      ['REB', avg(s.trb)],
      ['AST', avg(s.ast)],
      ['STL', avg(s.stl)],
      ['EFF', gp > 0 ? (eff / gp).toFixed(1) : '—'],
    ].map(([k, v]) => `
        <div class="bg-elevated px-1.5 py-2.5 text-center">
          <div class="text-base font-extrabold text-brand-light font-mono tabular-nums">${v}</div>
          <div class="text-[10px] text-slate-400 uppercase tracking-wider mt-0.5">${k}</div>
        </div>`).join('')}
    </div>

    <div class="overflow-x-auto rounded-[10px] border border-border-subtle bg-surface mb-3">
      <table class="bs-tbl">
        <thead>
          <tr>
            <th>Split</th>
            <th>MIN</th>
            <th>PTS</th>
            <th>FGM/A</th><th>FG%</th>
            <th>2PM/A</th><th>2P%</th>
            <th>3PM/A</th><th>3P%</th>
            <th>FTM/A</th><th>FT%</th>
            <th>OREB</th><th>DREB</th><th>REB</th>
            <th>AST</th><th>TOV</th><th>STL</th><th>BLK</th><th>PF</th>
            <th>EFF</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="font-bold whitespace-nowrap">Total (${gp} GP)</td>
            <td class="td-num tabular-nums">${minTotal}</td>
            <td class="td-num tabular-nums font-bold text-white">${s.pts}</td>
            <td class="td-num tabular-nums">${s.fgm}/${s.fga}</td><td class="td-num tabular-nums">${pct(s.fgm, s.fga)}</td>
            <td class="td-num tabular-nums">${s.pm2}/${s.pa2}</td><td class="td-num tabular-nums">${pct(s.pm2, s.pa2)}</td>
            <td class="td-num tabular-nums">${s.pm3}/${s.pa3}</td><td class="td-num tabular-nums">${pct(s.pm3, s.pa3)}</td>
            <td class="td-num tabular-nums">${s.ftm}/${s.fta}</td><td class="td-num tabular-nums">${pct(s.ftm, s.fta)}</td>
            <td class="td-num tabular-nums">${s.orb}</td><td class="td-num tabular-nums">${s.drb}</td><td class="td-num tabular-nums font-semibold">${s.trb}</td>
            <td class="td-num tabular-nums">${s.ast}</td>
            <td class="td-num tabular-nums text-rose-400">${s.tov}</td>
            <td class="td-num tabular-nums">${s.stl}</td><td class="td-num tabular-nums">${s.blk}</td>
            <td class="td-num tabular-nums text-amber-court">${s.pf}</td>
            <td class="td-num tabular-nums font-bold ${eff >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${eff}</td>
          </tr>
          <tr>
            <td class="font-semibold whitespace-nowrap text-slate-400">Per Game</td>
            <td class="td-num tabular-nums">${minAvg}</td>
            <td class="td-num tabular-nums font-bold">${avg(s.pts)}</td>
            <td class="td-num tabular-nums">${avg(s.fgm)}/${avg(s.fga)}</td><td class="td-num tabular-nums">${pct(s.fgm, s.fga)}</td>
            <td class="td-num tabular-nums">${avg(s.pm2)}/${avg(s.pa2)}</td><td class="td-num tabular-nums">${pct(s.pm2, s.pa2)}</td>
            <td class="td-num tabular-nums">${avg(s.pm3)}/${avg(s.pa3)}</td><td class="td-num tabular-nums">${pct(s.pm3, s.pa3)}</td>
            <td class="td-num tabular-nums">${avg(s.ftm)}/${avg(s.fta)}</td><td class="td-num tabular-nums">${pct(s.ftm, s.fta)}</td>
            <td class="td-num tabular-nums">${avg(s.orb)}</td><td class="td-num tabular-nums">${avg(s.drb)}</td><td class="td-num tabular-nums">${avg(s.trb)}</td>
            <td class="td-num tabular-nums">${avg(s.ast)}</td>
            <td class="td-num tabular-nums">${avg(s.tov)}</td>
            <td class="td-num tabular-nums">${avg(s.stl)}</td><td class="td-num tabular-nums">${avg(s.blk)}</td>
            <td class="td-num tabular-nums">${avg(s.pf)}</td>
            <td class="td-num tabular-nums font-bold">${gp > 0 ? (eff / gp).toFixed(1) : '—'}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="flex gap-4 flex-wrap text-xs text-slate-400 tabular-nums">
      <span><strong class="text-slate-200">eFG%:</strong> ${efg}</span>
      <span><strong class="text-slate-200">TS%:</strong> ${ts}</span>
      <span><strong class="text-slate-200">PPP:</strong> ${ppp}</span>
    </div>`;

  const root = document.getElementById('modal-root');
  root.innerHTML = `
  <div class="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/85 p-4" onclick="if(event.target===this)closeModal()">
    <div class="relative w-[95vw] max-w-[960px] max-h-[88vh] overflow-y-auto rounded-[14px] border border-slate-700 bg-surface p-6 text-slate-100 shadow-2xl" role="dialog" aria-modal="true">
      <div class="mb-5 flex items-center justify-between gap-3">
        <div>
          <div class="text-base font-bold text-slate-100">${p.number != null && p.number !== '' ? `#${safeHtml(p.number)} ` : ''}${safeHtml(p.name)}: FIBA Box Score</div>
        </div>
        <button type="button" class="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-slate-400 transition-colors hover:bg-elevated hover:text-slate-100" onclick="closeModal()" aria-label="Close modal">${iconX(16)}</button>
      </div>
      <div>${bodyHtml}</div>
      <div class="mt-5 flex justify-between gap-2 border-t border-border-subtle pt-4">
        ${uiButton({ label: 'Full Player Report', variant: 'primary', onclick: `openPlayerReportFromAnalytics(${idx})` })}
        ${uiButton({ label: 'Close', variant: 'secondary', onclick: 'closeModal()' })}
      </div>
    </div>
  </div>`;
  bindModalEscape();
}
