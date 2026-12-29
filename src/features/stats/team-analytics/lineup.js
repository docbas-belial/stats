import { escapeHtml } from '../../../shared/ui/ui.js';

function renderTop5Column(title, list, scoreKey, accentColor, subFn) {
  const maxVal = Math.max(1, ...list.map(p => Math.abs(p[scoreKey] || 0)));
  return `
    <div class="p-4 sm:px-5.5 sm:py-5 rounded-2xl border border-subtle bg-surface">
      <div class="mb-3.5">
        <span class="text-xs font-extrabold uppercase tracking-wider text-slate-200">${title}</span>
      </div>
      <div class="flex flex-col gap-3">
        ${list.map((p, idx) => {
    const val = p[scoreKey] ?? 0;
    const pct = Math.max(8, Math.min(100, (Math.max(0, val) / maxVal) * 100));
    const clickAttr = p.id ? `class="cursor-pointer" onclick="if(typeof showPlayerStats==='function')showPlayerStats('${escapeHtml(String(p.id))}')"` : '';
    return `
            <div ${clickAttr}>
              <div class="flex justify-between items-baseline gap-2 mb-1">
                <div class="min-w-0 flex items-baseline gap-1.5">
                  <span class="font-mono text-xs font-black" style="color:${accentColor}">${idx + 1}.</span>
                  <span class="text-[13px] font-bold text-slate-50 whitespace-nowrap overflow-hidden text-ellipsis">${escapeHtml(p.name)}</span>
                  ${p.number != null ? `<span class="font-mono text-slate-400 text-[11px]">#${p.number}</span>` : ''}
                </div>
                <span class="font-mono tabular-nums text-sm font-extrabold" style="color:${accentColor}">${val.toFixed(1)}</span>
              </div>
              <div class="bg-slate-800 h-1.5 rounded-full overflow-hidden mb-1">
                <div class="h-full rounded-full" style="width:${pct.toFixed(1)}%;background:${accentColor}"></div>
              </div>
              <div class="font-mono text-slate-400 text-[11px]">${subFn(p)}</div>
            </div>`;
  }).join('')}
      </div>
    </div>`;
}

function renderCourtDiagram(starting5, balance) {
  // Standard 2-3 basketball formation (2 guards on the 3-point arc, 3 frontcourt right in front of the rim)
  const coords = {
    PG: [475, 470],
    SG: [1025, 470],
    SF: [270, 915],
    C: [750, 915],
    PF: [1230, 915],
  };
  const getFirstName = fullName => {
    const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '—';
    const first = parts[0].replace(/\./g, '').length === 1 && parts[1] ? parts[1] : parts[0];
    return first.slice(0, 11);
  };
  const offTotal = Math.max(1, balance.offAvg + balance.defAvg);
  const offPct = (balance.offAvg / offTotal) * 100;
  return `
    <div class="p-4 sm:px-5.5 sm:py-5 rounded-2xl border border-subtle bg-surface flex flex-col justify-between gap-3.5">
      <div>
        <span class="text-xs font-extrabold uppercase tracking-wider text-slate-200">Starting 5 · Balance</span>
      </div>
      <svg viewBox="0 0 1500 1260" class="w-full max-w-[460px] mx-auto block bg-[#0c1426] border border-subtle rounded-xl" xmlns="http://www.w3.org/2000/svg">
        <!-- Court Base & Outer Boundary -->
        <rect x="0" y="0" width="1500" height="1260" fill="#0c1426"/>
        <rect x="4" y="4" width="1492" height="1252" rx="12" fill="none" stroke="#33507d" stroke-width="6"/>

        <!-- Half-Court Center Circle (Top) -->
        <path d="M 570 4 A 180 180 0 0 0 930 4" fill="#111d36" fill-opacity="0.45" stroke="#33507d" stroke-width="5"/>

        <!-- Painted Key / Lane (4.90m x 5.80m) -->
        <rect x="505" y="676" width="490" height="580" fill="#111d36" fill-opacity="0.72" stroke="#33507d" stroke-width="5"/>

        <!-- FIBA Lane Rebound Tick Marks -->
        <line x1="487" y1="1081" x2="505" y2="1081" stroke="#33507d" stroke-width="5"/>
        <line x1="995" y1="1081" x2="1013" y2="1081" stroke="#33507d" stroke-width="5"/>
        <rect x="487" y="996" width="18" height="40" fill="#33507d"/>
        <rect x="995" y="996" width="18" height="40" fill="#33507d"/>
        <line x1="487" y1="911" x2="505" y2="911" stroke="#33507d" stroke-width="5"/>
        <line x1="995" y1="911" x2="1013" y2="911" stroke="#33507d" stroke-width="5"/>
        <line x1="487" y1="826" x2="505" y2="826" stroke="#33507d" stroke-width="5"/>
        <line x1="995" y1="826" x2="1013" y2="826" stroke="#33507d" stroke-width="5"/>

        <!-- Free-Throw Circle (Solid Top, Dashed Bottom) -->
        <path d="M 570 676 A 180 180 0 0 1 930 676" fill="none" stroke="#33507d" stroke-width="5"/>
        <path d="M 570 676 A 180 180 0 0 0 930 676" fill="none" stroke="#33507d" stroke-width="4" stroke-dasharray="18 14"/>

        <!-- FIBA 3-Point Line (6.75m Arc + 0.90m Sideline Corners) -->
        <path d="M 90 1256 L 90 957 A 675 675 0 0 1 1410 957 L 1410 1256" fill="none" stroke="#33507d" stroke-width="6"/>

        <!-- No-Charge Semi-Circle (1.25m Radius) -->
        <path d="M 625 1098.5 A 125 125 0 0 1 875 1098.5" fill="none" stroke="#33507d" stroke-width="5"/>
        <line x1="625" y1="1098.5" x2="625" y2="1136" stroke="#33507d" stroke-width="4"/>
        <line x1="875" y1="1098.5" x2="875" y2="1136" stroke="#33507d" stroke-width="4"/>

        <!-- Backboard & Rim (FIBA Amber Accent) -->
        <line x1="660" y1="1136" x2="840" y2="1136" stroke="#f59e0b" stroke-width="11" stroke-linecap="round"/>
        <line x1="750" y1="1136" x2="750" y2="1121" stroke="#f59e0b" stroke-width="6"/>
        <circle cx="750" cy="1098.5" r="22.5" fill="none" stroke="#f59e0b" stroke-width="7"/>

        <!-- Starting 5 Player Markers (2-3 Alignment) -->
        ${starting5.map(({ slot, player }) => {
    const [cx, cy] = coords[slot] || [750, 620];
    const numText = player?.number != null ? String(player.number) : slot;
    const firstName = player ? getFirstName(player.name) : '—';
    return `
            <g>
              <circle cx="${cx}" cy="${cy}" r="60" fill="#2563eb" stroke="#f8fafc" stroke-width="6"/>
              <text x="${cx}" y="${cy}" dy="0.35em" text-anchor="middle" fill="#ffffff" font-family="JetBrains Mono, monospace" font-size="46" font-weight="800">${escapeHtml(numText)}</text>
              <rect x="${cx - 152}" y="${cy + 72}" width="304" height="82" rx="16" fill="#09101f" fill-opacity="0.9" stroke="#1e293b" stroke-width="3"/>
              <text x="${cx}" y="${cy + 110}" text-anchor="middle" fill="#f8fafc" font-family="Inter, sans-serif" font-size="35" font-weight="700">${escapeHtml(firstName)}</text>
              <text x="${cx}" y="${cy + 142}" text-anchor="middle" fill="#93c5fd" font-family="JetBrains Mono, monospace" font-size="26" font-weight="700" letter-spacing="2">${slot}</text>
            </g>`;
  }).join('')}
      </svg>
      <div class="flex flex-col gap-2 text-xs">
        <div class="flex justify-between items-center">
          <span class="text-slate-400 font-bold text-[11px] tracking-wider">OFFENSE AVG</span>
          <strong class="font-mono tabular-nums text-brand-light">${balance.offAvg}</strong>
        </div>
        <div class="bg-slate-800 h-2 rounded-full overflow-hidden flex">
          <div class="bg-brand" style="width:${offPct.toFixed(1)}%"></div>
          <div class="bg-emerald-500" style="width:${(100 - offPct).toFixed(1)}%"></div>
        </div>
        <div class="flex justify-between items-center">
          <span class="text-slate-400 font-bold text-[11px] tracking-wider">DEFENSE AVG</span>
          <strong class="font-mono tabular-nums text-emerald-400">${balance.defAvg}</strong>
        </div>
      </div>
    </div>`;
}

export function renderTeamLineupSection(data, teamName) {
  if (!data) {
    return `<section class="px-6 py-11 rounded-2xl border border-subtle bg-surface text-center"><div class="text-sm font-bold text-white">No player lineup data available for ${escapeHtml(teamName)}</div></section>`;
  }
  return `
    <div class="text-xs font-mono text-slate-400">
      Normalized <strong class="text-slate-200">${escapeHtml(data.basisLabel)}</strong> • ${data.playerCount} qualified players
    </div>
    <div class="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-3.5">
      ${renderTop5Column('Top 5 Offense', data.topOffense, 'offScore', '#60a5fa', p => `${p.pts20} PTS · ${p.ast20} AST · ${p.fgPctVal != null ? `${p.fgPctVal.toFixed(0)}% FG` : '—'}`)}
      ${renderTop5Column('Top 5 Defense', data.topDefense, 'defScore', '#34d399', p => `${p.stl20} STL · ${p.blk20} BLK · ${p.reb20} REB`)}
      ${renderTop5Column('Top 5 Overall', data.topOverall, 'ovrScore', '#fbbf24', p => `EFF ${p.eff} total · ${p.gp} GP`)}
    </div>

    <div class="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-4">
      <div class="flex flex-col gap-3.5">
        <section class="p-4 sm:px-5.5 sm:py-5 rounded-2xl border border-subtle bg-surface">
          <div class="mb-3.5"><span class="text-xs font-extrabold uppercase tracking-wider text-slate-200">Main Defense Lineup</span></div>
          <div class="flex flex-col gap-2">
            ${data.mainDefense.map(p => p.id ? `
              <button type="button" class="w-full text-left px-3 py-2 rounded-xl bg-elevated border border-subtle flex items-center justify-between text-xs cursor-pointer hover:border-brand/50 transition" onclick="if(typeof showPlayerStats==='function')showPlayerStats('${escapeHtml(String(p.id))}')">
                <span class="text-white font-semibold"><strong class="font-mono text-slate-400">${p.number != null ? `#${p.number} ` : ''}</strong>${escapeHtml(p.name)}</span>
                <span class="font-mono tabular-nums text-[11px] text-emerald-400 font-bold">${escapeHtml(p.position || '—')} · ${p.defScore}</span>
              </button>` : `
              <div class="px-3 py-2 rounded-xl bg-elevated border border-subtle flex items-center justify-between text-xs">
                <span class="text-white font-semibold"><strong class="font-mono text-slate-400">${p.number != null ? `#${p.number} ` : ''}</strong>${escapeHtml(p.name)}</span>
                <span class="font-mono tabular-nums text-[11px] text-emerald-400 font-bold">${escapeHtml(p.position || '—')} · ${p.defScore}</span>
              </div>`).join('')}
          </div>
        </section>
        <section class="p-4 sm:px-5.5 sm:py-5 rounded-2xl border border-subtle bg-surface">
          <div class="mb-3.5"><span class="text-xs font-extrabold uppercase tracking-wider text-slate-200">Main Offense Lineup</span></div>
          <div class="flex flex-col gap-2">
            ${data.mainOffense.map(p => p.id ? `
              <button type="button" class="w-full text-left px-3 py-2 rounded-xl bg-elevated border border-subtle flex items-center justify-between text-xs cursor-pointer hover:border-brand/50 transition" onclick="if(typeof showPlayerStats==='function')showPlayerStats('${escapeHtml(String(p.id))}')">
                <span class="text-white font-semibold"><strong class="font-mono text-slate-400">${p.number != null ? `#${p.number} ` : ''}</strong>${escapeHtml(p.name)}</span>
                <span class="font-mono tabular-nums text-[11px] text-brand-light font-bold">${escapeHtml(p.position || '—')} · ${p.offScore}</span>
              </button>` : `
              <div class="px-3 py-2 rounded-xl bg-elevated border border-subtle flex items-center justify-between text-xs">
                <span class="text-white font-semibold"><strong class="font-mono text-slate-400">${p.number != null ? `#${p.number} ` : ''}</strong>${escapeHtml(p.name)}</span>
                <span class="font-mono tabular-nums text-[11px] text-brand-light font-bold">${escapeHtml(p.position || '—')} · ${p.offScore}</span>
              </div>`).join('')}
          </div>
        </section>
      </div>
      ${renderCourtDiagram(data.starting5, data.balance)}
    </div>`;
}
