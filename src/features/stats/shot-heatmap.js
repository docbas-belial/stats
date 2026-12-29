// ============================================================
// FIBA HALF-COURT HEXBIN SHOT HEATMAP GENERATOR
// ============================================================

const SQRT3 = Math.sqrt(3);

function _clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
}

function _lerpColor(c1, c2, t) {
    const k = _clamp(t, 0, 1);
    const r = Math.round(c1[0] + (c2[0] - c1[0]) * k);
    const g = Math.round(c1[1] + (c2[1] - c1[1]) * k);
    const b = Math.round(c1[2] + (c2[2] - c1[2]) * k);
    return `rgb(${r},${g},${b})`;
}

// FIBA Cold-to-Hot scale: Blue (below avg) -> Yellow (avg) -> Red (above avg)
function _fibaHeatColor(diffPct) {
    const stops = [
        { d: -12, rgb: [37, 99, 235] },   // Deep Cold Blue
        { d: -6, rgb: [56, 189, 248] },  // Cool Sky Blue
        { d: 0, rgb: [250, 204, 21] },  // Neutral FIBA Yellow
        { d: 6, rgb: [249, 115, 22] },  // Warm Orange
        { d: 12, rgb: [239, 68, 68] },   // Hot FIBA Red
    ];
    const d = _clamp(diffPct, -12, 12);
    for (let i = 0; i < stops.length - 1; i++) {
        const a = stops[i];
        const b = stops[i + 1];
        if (d >= a.d && d <= b.d) {
            const t = (d - a.d) / (b.d - a.d);
            return _lerpColor(a.rgb, b.rgb, t);
        }
    }
    return 'rgb(250,204,21)';
}

// Convert a shot record into FIBA half-court coordinates (1500 x 1400, 100 units = 1m, basket at bottom)
export function extractShotHalfCourtPoint(s) {
    let nx = s.nx != null ? Number(s.nx) : (s.norm_x != null ? Number(s.norm_x) : null);
    let ny = s.ny != null ? Number(s.ny) : (s.norm_y != null ? Number(s.norm_y) : null);

    if (nx == null || ny == null || !Number.isFinite(nx) || !Number.isFinite(ny)) {
        const left = Number(s.left);
        const top = Number(s.top);
        if (!Number.isFinite(left) || !Number.isFinite(top)) return null;
        if (left <= 50) {
            nx = left;
            ny = 100 - top;
        } else {
            nx = 100 - left;
            ny = top;
        }
    }

    // nx in [0..50] maps to baseline (1400) -> half-court (0)
    // ny in [0..100] maps to right sideline (1500) -> left sideline (0)
    const x = _clamp(((100 - ny) / 100) * 1500, 30, 1470);
    const y = _clamp(1400 - (nx / 50) * 1400, 30, 1370);

    const desc = String(s.shotDesc || s.shot_type || '').toUpperCase();
    const isFt = /\bFT\b|FREE\s*THROW/.test(desc);
    const dx = x - 750;
    const dy = y - 1242.5;
    const distFromRim = Math.hypot(dx, dy);
    const is3pt = !isFt && (desc.includes('3') || distFromRim > 675 || x < 90 || x > 1410);

    return {
        x,
        y,
        made: Boolean(s.made),
        is3pt,
        isFt,
    };
}

// Pointy-top axial hex binning
function _pixelToHex(x, y, radius) {
    const q = ((SQRT3 / 3) * x - (1 / 3) * y) / radius;
    const r = ((2 / 3) * y) / radius;
    const s = -q - r;

    let rq = Math.round(q);
    let rr = Math.round(r);
    const rs = Math.round(s);

    const qDiff = Math.abs(rq - q);
    const rDiff = Math.abs(rr - r);
    const sDiff = Math.abs(rs - s);

    if (qDiff > rDiff && qDiff > sDiff) rq = -rr - rs;
    else if (rDiff > sDiff) rr = -rq - rs;

    return { q: rq, r: rr };
}

function _hexToPixel(q, r, radius) {
    return {
        x: radius * SQRT3 * (q + r / 2),
        y: radius * 1.5 * r,
    };
}

function _hexPolygonPoints(cx, cy, r) {
    const pts = [];
    for (let i = 0; i < 6; i++) {
        const angle = (Math.PI / 180) * (60 * i - 30);
        pts.push(`${(cx + r * Math.cos(angle)).toFixed(1)},${(cy + r * Math.sin(angle)).toFixed(1)}`);
    }
    return pts.join(' ');
}

function _computeBaselines(points) {
    let m2 = 0, a2 = 0, m3 = 0, a3 = 0;
    for (const p of points) {
        if (p.is3pt) {
            a3++;
            if (p.made) m3++;
        } else {
            a2++;
            if (p.made) m2++;
        }
    }
    const totalAtt = a2 + a3;
    const overall = totalAtt ? ((m2 + m3) / totalAtt) * 100 : 40;
    return {
        fg2: a2 >= 5 ? (m2 / a2) * 100 : overall,
        fg3: a3 >= 5 ? (m3 / a3) * 100 : Math.min(overall, 32),
    };
}

const SHOT_ZONES = [
    { id: 'restricted_paint', label: 'Paint / Rim', ax: 750, ay: 1345 },
    { id: 'left_midrange', label: 'Left Mid-Range', ax: 285, ay: 1140 },
    { id: 'right_midrange', label: 'Right Mid-Range', ax: 1215, ay: 1140 },
    { id: 'left_elbow', label: 'Left High Post / Elbow', ax: 455, ay: 785 },
    { id: 'right_elbow', label: 'Right High Post / Elbow', ax: 1045, ay: 785 },
    { id: 'left_corner_3', label: 'Left Corner 3', ax: 68, ay: 1265 },
    { id: 'right_corner_3', label: 'Right Corner 3', ax: 1432, ay: 1265 },
    { id: 'right_wing_3', label: 'Right Wing 3', ax: 1355, ay: 760 },
    { id: 'top_key_3', label: 'Top of Key 3', ax: 750, ay: 455 },
    { id: 'left_wing_3', label: 'Left Wing 3', ax: 145, ay: 760 },
];

function _classifyShotZone(p) {
    if (!p.is3pt) {
        if (Math.hypot(p.x - 750, p.y - 1242.5) <= 235) return 'restricted_paint';
        if (p.x < 750) return p.y >= 1035 ? 'left_midrange' : 'left_elbow';
        return p.y >= 1035 ? 'right_midrange' : 'right_elbow';
    }
    if (p.y >= 1101) {
        return p.x < 750 ? 'left_corner_3' : 'right_corner_3';
    }
    const angleDeg = Math.atan2(1242.5 - p.y, p.x - 750) * (180 / Math.PI);
    if (angleDeg < 64) return 'right_wing_3';
    if (angleDeg <= 116) return 'top_key_3';
    return 'left_wing_3';
}

/**
 * Classify normalized half-court shots into 10 FIBA zones and aggregate FG%.
 * @param {Array} pts - Normalized points from extractShotHalfCourtPoint
 */
export function computeShotZones(pts = []) {
    const map = new Map();
    const zones = SHOT_ZONES.map(z => {
        const entry = { ...z, att: 0, made: 0, pct: null, sumX: 0, sumY: 0, cx: z.ax, cy: z.ay };
        map.set(z.id, entry);
        return entry;
    });

    for (const p of pts) {
        if (!p || p.isFt) continue;
        const desc = String(p.shotDesc || p.shot_type || '').toUpperCase();
        if (/\bFT\b|FREE\s*THROW/.test(desc)) continue;
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;

        const zoneId = _classifyShotZone(p);
        const z = map.get(zoneId);
        if (!z) continue;
        z.att++;
        if (p.made) z.made++;
        z.sumX += p.x;
        z.sumY += p.y;
    }

    for (const z of zones) {
        if (z.att > 0) {
            z.pct = Math.round((z.made / z.att) * 100);
            z.cx = _clamp(Math.round(z.sumX / z.att), 90, 1410);
            z.cy = _clamp(Math.round(z.sumY / z.att), 110, 1340);
        } else {
            z.pct = null;
        }
    }
    return zones;
}

function _buildZoneLabelsMarkup(zones, infoElementId) {
    const haloAttrs = 'text-anchor="middle" dominant-baseline="central" paint-order="stroke" stroke="#0b1120" stroke-width="12" stroke-linejoin="round" style="pointer-events:none;font-variant-numeric:tabular-nums"';
    const items = zones
        .filter(z => z.att > 0)
        .map(z => ({ z, lx: z.cx ?? z.ax, ly: z.cy ?? z.ay }));

    // Nudge close labels apart so neighboring zones never overlap
    for (let pass = 0; pass < 3; pass++) {
        for (let i = 0; i < items.length; i++) {
            for (let j = i + 1; j < items.length; j++) {
                const a = items[i];
                const b = items[j];
                const dx = b.lx - a.lx;
                const dy = b.ly - a.ly;
                if (Math.abs(dx) < 115 && Math.abs(dy) < 58) {
                    const pushX = dx === 0 ? 45 : Math.sign(dx) * 42;
                    const pushY = dy === 0 ? 22 : Math.sign(dy) * 20;
                    a.lx = _clamp(Math.round(a.lx - pushX), 90, 1410);
                    b.lx = _clamp(Math.round(b.lx + pushX), 90, 1410);
                    a.ly = _clamp(Math.round(a.ly - pushY), 110, 1340);
                    b.ly = _clamp(Math.round(b.ly + pushY), 110, 1340);
                }
            }
        }
    }

    return items
        .map(({ z, lx, ly }) => {
            const exactPct = (z.made / z.att) * 100;
            const fgText = `${z.made}/${z.att}`;
            const pctText = `${exactPct.toFixed(1)}%`;
            const shortPct = `${Math.round(exactPct)}%`;
            const tip = `${z.label}: ${fgText} FG (${pctText})`;
            const tipEsc = tip.replace(/"/g, '&quot;');

            const hitBox = `<rect x="${(lx - 65).toFixed(1)}" y="${(ly - 34).toFixed(1)}" width="130" height="68" fill="transparent" />`;
            const textMarkup = `<text x="${lx}" y="${ly}" fill="#ffffff" font-size="42" font-weight="900" ${haloAttrs}>${shortPct}</text>`;

            return `<g style="cursor:pointer"
      onmouseenter="var el=document.getElementById('${infoElementId}');if(el)el.textContent=this.getAttribute('data-tip')"
      onclick="var el=document.getElementById('${infoElementId}');if(el)el.textContent=this.getAttribute('data-tip')"
      data-tip="${tipEsc}">
      <title>${tipEsc}</title>
      ${hitBox}
      ${textMarkup}
    </g>`;
        })
        .join('');
}

/**
 * Shared FIBA half-court artwork (15m x 14m, 100 units = 1m, basket at bottom).
 * Both the heatmap and the player card shot map render this exact court so they stay identical.
 * @param {Object} [opts]
 * @param {string} [opts.hexMarkup] - Optional layer painted under the court lines
 * @param {string} [opts.shotDotsMarkup] - Optional layer painted above the court lines
 * @param {string} [opts.zoneLabelsMarkup] - Optional layer painted above court lines & dots
 * @param {string} [opts.svgStyle] - Inline style for the <svg> element
 */
export function buildHalfCourtSvgMarkup({ hexMarkup = '', shotDotsMarkup = '', zoneLabelsMarkup = '', svgStyle = 'width:100%;height:100%;display:block' } = {}) {
    // Extra 60-unit outer padding in viewBox (-60 -40 1620 1500) prevents corner/baseline elements clipping
    return `
        <svg viewBox="-60 -40 1620 1500" style="${svgStyle}">
          <!-- Court Background -->
          <rect x="-60" y="-40" width="1620" height="1500" fill="#131c2e" />
          <rect x="0" y="0" width="1500" height="1400" fill="#162035" />
          <rect x="505" y="820" width="490" height="580" fill="rgba(59,130,246,0.06)" />

          ${hexMarkup}

          <!-- FIBA Half-Court Line Overlay (15m x 14m, basket at bottom) -->
          <g style="pointer-events:none">
            <rect x="0" y="0" width="1500" height="1400" fill="none" stroke="#475569" stroke-width="4.5" />
            <!-- Half-Court Center Arc -->
            <path d="M 570 0 A 180 180 0 0 0 930 0" fill="none" stroke="#475569" stroke-width="4.5" />
            <!-- Restricted Paint (4.9m x 5.8m) -->
            <rect x="505" y="820" width="490" height="580" fill="none" stroke="#475569" stroke-width="4.5" />
            <!-- Free-Throw Circle -->
            <path d="M 570 820 A 180 180 0 0 1 930 820" fill="none" stroke="#475569" stroke-width="4.5" />
            <path d="M 570 820 A 180 180 0 0 0 930 820" fill="none" stroke="#475569" stroke-width="4.5" stroke-dasharray="24 24" />
            <!-- 3-Point Arc (6.75m radius, 0.90m corner sidelines) -->
            <path d="M 90 1400 L 90 1101 A 675 675 0 0 1 1410 1101 L 1410 1400" fill="none" stroke="#64748b" stroke-width="4.5" />
            <!-- No-Charge Semi-Circle (1.25m) -->
            <path d="M 625 1280 L 625 1242.5 A 125 125 0 0 1 875 1242.5 L 875 1280" fill="none" stroke="#475569" stroke-width="4" />
            <!-- Backboard & Rim -->
            <line x1="660" y1="1280" x2="840" y2="1280" stroke="#cbd5e1" stroke-width="8" />
            <circle cx="750" cy="1242.5" r="22.5" fill="none" stroke="#f59e0b" stroke-width="7.5" />
          </g>
          ${shotDotsMarkup}
          ${zoneLabelsMarkup}
        </svg>`;
}

/**
 * Build responsive FIBA Half-Court Hexbin Heatmap HTML + SVG
 * @param {Object} opts
 * @param {Array} opts.shots - Filtered shot objects
 * @param {Array} [opts.baselineShots] - Broader competition/event shots for FG% benchmark
 * @param {string} [opts.infoElementId] - DOM id for interactive hover/click readout
 * @param {string} [opts.maxWidth] - Optional CSS max-width for compact cards
 * @param {boolean} [opts.showZonePct] - Whether to render 10-zone FG% pill badges
 * @param {boolean} [opts.showInfoText] - Whether to render interactive hover/tap hint text
 */
export function buildHexHeatmapMarkup({
    shots = [],
    baselineShots = null,
    infoElementId = 'sc-heatmap-info',
    maxWidth = '480px',
    showZonePct = true,
    showInfoText = true,
} = {}) {
    const pts = shots.map(extractShotHalfCourtPoint).filter(Boolean);
    if (!pts.length) {
        return `<div style="padding:28px 16px;text-align:center;color:var(--text-muted);font-size:13px">No shot coordinates available for heatmap.</div>`;
    }

    const basePts = (baselineShots && baselineShots.length ? baselineShots : shots)
        .map(extractShotHalfCourtPoint)
        .filter(Boolean);
    const baselines = _computeBaselines(basePts);

    // Adaptive grid radius: finer honeycomb with wider volume-to-size contrast
    const n = pts.length;
    const gridRadius = n < 60 ? 48 : (n < 180 ? 40 : (n < 500 ? 34 : 28));

    const bins = new Map();
    for (const p of pts) {
        const { q, r } = _pixelToHex(p.x, p.y, gridRadius);
        const key = `${q},${r}`;
        let bin = bins.get(key);
        if (!bin) {
            const center = _hexToPixel(q, r, gridRadius);
            bin = { q, r, cx: center.x, cy: center.y, att: 0, made: 0, att3: 0 };
            bins.set(key, bin);
        }
        bin.att++;
        if (p.made) bin.made++;
        if (p.is3pt) bin.att3++;
    }

    const binList = [...bins.values()].sort((a, b) => a.att - b.att);
    const counts = binList.map(b => b.att);
    const p90Idx = Math.min(counts.length - 1, Math.floor(counts.length * 0.9));
    const volumeCap = Math.max(2, counts[p90Idx] || 2);

    const hexSvg = binList.map(b => {
        const fgPct = (b.made / b.att) * 100;
        const is3Zone = b.att3 > b.att / 2;
        const refAvg = is3Zone ? baselines.fg3 : baselines.fg2;
        const rawDiff = fgPct - refAvg;

        // Empirical-Bayes sample shrinkage so single-shot (0/1 or 1/1) bins show smooth intermediate tones
        const shrinkage = b.att / (b.att + 2.5);
        const fill = _fibaHeatColor(rawDiff * shrinkage);

        // Honeycomb sizing (0.40..0.95 of grid radius) capped at 90th percentile
        const ratio = _clamp(b.att / volumeCap, 0, 1);
        const drawR = gridRadius * (0.40 + 0.55 * Math.sqrt(ratio));
        const poly = _hexPolygonPoints(b.cx, b.cy, drawR);
        const diffStr = `${rawDiff >= 0 ? '+' : ''}${rawDiff.toFixed(1)}%`;
        const tip = `${b.made}/${b.att} FG (${fgPct.toFixed(1)}%) · ${diffStr} vs Avg (${is3Zone ? '3PT' : '2PT'})`;

        return `<polygon points="${poly}" fill="${fill}" fill-opacity="0.86" stroke="#0f172a" stroke-width="1.5"
      style="cursor:pointer;transition:opacity .15s"
      onmouseenter="var el=document.getElementById('${infoElementId}');if(el)el.textContent=this.getAttribute('data-tip')"
      onclick="var el=document.getElementById('${infoElementId}');if(el)el.textContent=this.getAttribute('data-tip')"
      data-tip="${tip.replace(/"/g, '&quot;')}">
      <title>${tip.replace(/"/g, '&quot;')}</title>
    </polygon>`;
    }).join('');

    const zoneLabelsMarkup = showZonePct
        ? _buildZoneLabelsMarkup(computeShotZones(pts), infoElementId)
        : '';

    // Extra 60-unit outer padding lives in buildHalfCourtSvgMarkup so both courts share the same frame
    return `
    <div style="width:100%;max-width:${maxWidth};margin:0 auto">
      <div style="position:relative;width:100%;aspect-ratio:162/150;border-radius:10px;overflow:hidden;border:1px solid var(--border, #1e293b);background:#131c2e">
        ${buildHalfCourtSvgMarkup({ hexMarkup: `<g>${hexSvg}</g>`, zoneLabelsMarkup })}
      </div>

      ${showInfoText ? `<div id="${infoElementId}" style="margin-top:8px;font-size:12px;color:var(--text-secondary, #cbd5e1);text-align:center;min-height:18px">
        Hover or tap a hexagon zone to inspect FG% vs Event Average.
      </div>` : ''}

      <!-- FIBA Cold-to-Hot & Volume Legend -->
      <div style="display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;margin-top:8px;padding:8px 12px;background:var(--bg-elevated, #0f172a);border:1px solid var(--border, #1e293b);border-radius:8px;font-size:11px;color:var(--text-muted, #94a3b8)">
        <div style="display:flex;align-items:center;gap:8px">
          <span style="font-weight:700;color:var(--text-secondary, #cbd5e1)">FG% vs Avg:</span>
          <span>Cold</span>
          <div style="width:110px;height:10px;border-radius:999px;background:linear-gradient(90deg,#2563eb 0%,#38bdf8 25%,#facc15 50%,#f97316 75%,#ef4444 100%)"></div>
          <span>Hot</span>
        </div>
        <div style="display:flex;align-items:center;gap:6px">
          <span style="font-weight:700;color:var(--text-secondary, #cbd5e1)">Volume:</span>
          <span>Low</span>
          <svg width="46" height="16" viewBox="0 0 46 16" style="display:block">
            <polygon points="7,4 10.5,6 10.5,10 7,12 3.5,10 3.5,6" fill="#94a3b8" />
            <polygon points="21,2.5 25.8,5.2 25.8,10.8 21,13.5 16.2,10.8 16.2,5.2" fill="#94a3b8" />
            <polygon points="37,1 43,4.5 43,11.5 37,15 31,11.5 31,4.5" fill="#94a3b8" />
          </svg>
          <span>High</span>
        </div>
      </div>
    </div>`;
}

/**
 * Render a 10-zone FG% breakdown panel (3PT + 2PT) to pair alongside the half-court heatmap.
 */
export function buildZoneBreakdownHtml(shots = [], baselineShots = null) {
    const pts = shots.map(extractShotHalfCourtPoint).filter(Boolean);
    if (!pts.length) return '';

    const basePts = (baselineShots && baselineShots.length ? baselineShots : shots)
        .map(extractShotHalfCourtPoint)
        .filter(Boolean);
    const baselines = _computeBaselines(basePts);
    const zones = computeShotZones(pts);
    const byId = new Map(zones.map(z => [z.id, z]));

    const threeIds = ['left_corner_3', 'right_corner_3', 'left_wing_3', 'right_wing_3', 'top_key_3'];
    const twoIds = ['restricted_paint', 'left_midrange', 'right_midrange', 'left_elbow', 'right_elbow'];

    const renderRow = (id, is3) => {
        const z = byId.get(id);
        if (!z) return '';
        const ref = is3 ? baselines.fg3 : baselines.fg2;
        const hasAtt = z.att > 0;
        const pctVal = hasAtt ? (z.made / z.att) * 100 : 0;
        const diff = hasAtt ? pctVal - ref : 0;
        const color = !hasAtt
            ? '#475569'
            : _fibaHeatColor(diff * (z.att / (z.att + 2.5)));
        const pctText = hasAtt ? `${z.pct}%` : '—';
        const attText = hasAtt ? `${z.made}/${z.att}` : '0/0';
        const diffText = hasAtt ? `${diff >= 0 ? '+' : ''}${diff.toFixed(0)}%` : '';

        return `
      <div class="flex items-center justify-between gap-2 rounded-lg border border-slate-800/90 bg-slate-900/55 px-3 py-2">
        <div class="flex items-center gap-2 min-w-0">
          <span class="h-2.5 w-2.5 shrink-0 rounded-full" style="background:${color}"></span>
          <span class="truncate text-xs font-medium text-slate-200">${z.label}</span>
        </div>
        <div class="flex items-center gap-2.5 shrink-0 font-mono tabular-nums">
          <span class="text-[11px] text-slate-400">${attText}</span>
          <span class="w-10 text-right text-xs font-bold ${hasAtt ? 'text-white' : 'text-slate-500'}">${pctText}</span>
          ${diffText ? `<span class="w-10 text-right text-[10px] font-semibold ${diff >= 0 ? 'text-emerald-400' : 'text-sky-400'}">${diffText}</span>` : '<span class="w-10"></span>'}
        </div>
      </div>`;
    };

    return `
    <div class="flex flex-col gap-3">
      <div>
        <div class="mb-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400">
          <span>3-Point Zones</span>
          <span>Event Avg ${baselines.fg3.toFixed(1)}%</span>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-1.5">
          ${threeIds.map(id => renderRow(id, true)).join('')}
        </div>
      </div>
      <div>
        <div class="mb-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400">
          <span>2-Point Zones</span>
          <span>Event Avg ${baselines.fg2.toFixed(1)}%</span>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-1.5">
          ${twoIds.map(id => renderRow(id, false)).join('')}
        </div>
      </div>
    </div>`;
}

/**
 * Compact 2-column inline-styled zone strip for fixed-dimension JPG export cards.
 */
export function buildCompactZoneGridHtml(shots = []) {
    const pts = shots.map(extractShotHalfCourtPoint).filter(Boolean);
    if (!pts.length) return '';
    const byId = new Map(computeShotZones(pts).map(z => [z.id, z]));
    const items = [
        ['left_corner_3', 'L.Corner 3'],
        ['right_corner_3', 'R.Corner 3'],
        ['left_wing_3', 'L.Wing 3'],
        ['right_wing_3', 'R.Wing 3'],
        ['top_key_3', 'Top 3PT'],
        ['restricted_paint', 'Paint/Rim'],
    ];
    const cells = items.map(([id, shortLabel]) => {
        const z = byId.get(id);
        const hasAtt = z && z.att > 0;
        const pct = hasAtt ? `${z.pct}%` : '—';
        const att = hasAtt ? `${z.made}/${z.att}` : '0/0';
        return `<div style="display:flex;justify-content:space-between;align-items:center;padding:3px 7px;border-radius:6px;background:#0f172a;border:1px solid #1e293b;font-size:10px;line-height:1.2">
          <span style="color:#94a3b8;font-weight:600">${shortLabel}</span>
          <span style="font-family:'JetBrains Mono',monospace;font-weight:800;color:${hasAtt ? '#f8fafc' : '#475569'}">${pct} <span style="color:#64748b;font-weight:600;font-size:9px">(${att})</span></span>
        </div>`;
    }).join('');
    return `<div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-top:8px">${cells}</div>`;
}

/**
 * Inline-styled 10-zone FG% breakdown (3-Point Zones + 2-Point Zones) for fixed-dimension PNG exports.
 */
export function buildInlineZoneSplitHtml(shots = [], baselineShots = null) {
    const pts = shots.map(extractShotHalfCourtPoint).filter(Boolean);
    if (!pts.length) return '';

    const basePts = (baselineShots && baselineShots.length ? baselineShots : shots)
        .map(extractShotHalfCourtPoint)
        .filter(Boolean);
    const baselines = _computeBaselines(basePts);
    const byId = new Map(computeShotZones(pts).map(z => [z.id, z]));

    const threeIds = ['left_corner_3', 'right_corner_3', 'left_wing_3', 'right_wing_3', 'top_key_3'];
    const twoIds = ['restricted_paint', 'left_midrange', 'right_midrange', 'left_elbow', 'right_elbow'];

    const renderRow = (id, is3) => {
        const z = byId.get(id);
        if (!z) return '';
        const ref = is3 ? baselines.fg3 : baselines.fg2;
        const hasAtt = z.att > 0;
        const pctVal = hasAtt ? (z.made / z.att) * 100 : 0;
        const diff = hasAtt ? pctVal - ref : 0;
        const color = !hasAtt
            ? '#52525b'
            : _fibaHeatColor(diff * (z.att / (z.att + 2.5)));
        const pctText = hasAtt ? `${z.pct}%` : '—';
        const attText = hasAtt ? `${z.made}/${z.att}` : '0/0';
        const diffColor = diff >= 0 ? '#34d399' : '#38bdf8';
        const diffText = hasAtt ? `${diff >= 0 ? '+' : ''}${diff.toFixed(0)}%` : '';

        return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;border-radius:8px;border:1px solid #27272a;background:#18181b;padding:7px 11px">
          <div style="display:flex;align-items:center;gap:8px;min-width:0">
            <span style="width:9px;height:9px;border-radius:50%;background:${color};flex-shrink:0"></span>
            <span style="font-size:11.5px;font-weight:600;color:#e4e4e7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${z.label}</span>
          </div>
          <div style="display:flex;align-items:center;gap:10px;flex-shrink:0;font-family:'JetBrains Mono',monospace;font-variant-numeric:tabular-nums">
            <span style="font-size:11px;color:#a1a1aa">${attText}</span>
            <span style="width:38px;text-align:right;font-size:11.5px;font-weight:800;color:${hasAtt ? '#ffffff' : '#71717a'}">${pctText}</span>
            <span style="width:38px;text-align:right;font-size:10.5px;font-weight:700;color:${diffColor}">${diffText}</span>
          </div>
        </div>`;
    };

    const renderGroup = (title, ids, is3, avgVal) => `
      <div style="min-width:0">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;font-size:10.5px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#a1a1aa">
          <span>${title}</span>
          <span style="font-family:'JetBrains Mono',monospace;font-weight:700;color:#d4d4d8">Avg ${avgVal.toFixed(1)}%</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:6px">
          ${ids.map(id => renderRow(id, is3)).join('')}
        </div>
      </div>`;

    return `<div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;min-width:0">
      ${renderGroup('3-Point Zones', threeIds, true, baselines.fg3)}
      ${renderGroup('2-Point Zones', twoIds, false, baselines.fg2)}
    </div>`;
}