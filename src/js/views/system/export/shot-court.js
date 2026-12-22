import { buildHexHeatmapMarkup, buildZoneBreakdownHtml } from '../../../services/shot-heatmap.js';

/**
 * Extracts the GameStats / external match ID consistently with shot-chart.js.
 */
export function extractGsMatchId(match, gs = {}, gsIdByMatchId = {}) {
  const candidates = [
    gs?.gsMatchId,
    gs?.matchId,
    gs?.gs_match_id,
    match?.gs_match_id,
    match?.external_id,
    gsIdByMatchId?.[match?.id],
  ];
  for (const c of candidates) {
    if (c != null && String(c).trim() !== '') return String(c).trim();
  }
  const idStr = String(match?.id || '');
  const mPrefix = idStr.match(/^(?:gs[_-])?(\d+)$/i);
  if (mPrefix) return mPrefix[1];
  const mTail = idStr.match(/[_-](\d{5,})$/);
  if (mTail) return mTail[1];
  return '';
}

/**
 * Converts shot coordinates (0-100% scale from match_shots, 0-1 normalized, or raw 2800x1500)
 * into 0-100 percentage coordinates matching shot-chart.js.
 */
export function normalizeShotPercent(shot) {
  const rawX = Number(shot?.norm_x) || 0;
  const rawY = Number(shot?.norm_y) || 0;

  if (rawX <= 1 && rawY <= 1 && (rawX !== 0 || rawY !== 0)) {
    return { nx: rawX * 100, ny: rawY * 100 };
  }
  if (rawX <= 100 && rawY <= 100) {
    return { nx: rawX, ny: rawY };
  }
  return {
    nx: (rawX / 2800) * 100,
    ny: (rawY / 1500) * 100,
  };
}

/**
 * Maps a shot onto the 2800x1500 full-court SVG coordinate space.
 * When flipSecondHalf is true (Full Court Dots view for a single team), Q3+ shots
 * are mirrored to match shot-chart.js orientation.
 */
export function toFullCourtCoords(shot, flipSecondHalf = false) {
  const { nx, ny } = normalizeShotPercent(shot);
  const period = Number(shot?.quarter) || 1;
  const isSecondHalf = flipSecondHalf && period >= 3;
  const leftPct = isSecondHalf ? (100 - nx) : nx;
  const topPct = isSecondHalf ? ny : (100 - ny);

  return {
    x: Math.max(0, Math.min(2800, (leftPct / 100) * 2800)),
    y: Math.max(0, Math.min(1500, (topPct / 100) * 1500)),
  };
}

export function fullCourtSvg(shots) {
  // Draw missed shots first and made shots on top so made markers remain clearly visible
  const orderedShots = [...shots].sort((a, b) => Number(Boolean(a.made)) - Number(Boolean(b.made)));
  const dots = orderedShots.map(s => {
    const { x: cx, y: cy } = toFullCourtCoords(s, true);
    return s.made
      ? `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="14" fill="#10b981" fill-opacity=".92" stroke="#064e3b" stroke-width="3"/>`
      : `<g stroke="#f43f5e" stroke-width="4.5" stroke-linecap="round"><path d="M${(cx - 11).toFixed(1)} ${(cy - 11).toFixed(1)}l22 22m0-22-22 22"/></g>`;
  }).join('');

  return `
    <div class="court-frame">
      <svg viewBox="0 0 2800 1500" style="width:100%;height:auto;display:block" xmlns="http://www.w3.org/2000/svg">
        <rect width="2800" height="1500" fill="#0c1426"/>
        <rect x="6" y="6" width="2788" height="1488" rx="12" fill="none" stroke="#33507d" stroke-width="6"/>
        <line x1="1400" y1="6" x2="1400" y2="1494" stroke="#33507d" stroke-width="5"/>
        <circle cx="1400" cy="750" r="180" fill="none" stroke="#33507d" stroke-width="5"/>
        <circle cx="1400" cy="750" r="14" fill="#33507d"/>
        <rect x="6" y="505" width="580" height="490" fill="#111d36" fill-opacity=".65" stroke="#33507d" stroke-width="5"/>
        <path d="M586 570A180 180 0 0 1 586 930" fill="none" stroke="#33507d" stroke-width="5"/>
        <path d="M586 570A180 180 0 0 0 586 930" fill="none" stroke="#33507d" stroke-width="4" stroke-dasharray="18 14"/>
        <path d="M157.5 625A125 125 0 0 1 157.5 875" fill="none" stroke="#33507d" stroke-width="5"/>
        <rect x="2214" y="505" width="580" height="490" fill="#111d36" fill-opacity=".65" stroke="#33507d" stroke-width="5"/>
        <path d="M2214 570A180 180 0 0 0 2214 930" fill="none" stroke="#33507d" stroke-width="5"/>
        <path d="M2214 570A180 180 0 0 1 2214 930" fill="none" stroke="#33507d" stroke-width="4" stroke-dasharray="18 14"/>
        <path d="M2642.5 625A125 125 0 0 0 2642.5 875" fill="none" stroke="#33507d" stroke-width="5"/>
        <path d="M6 90L299 90A675 675 0 0 1 299 1410L6 1410M2794 90L2501 90A675 675 0 0 0 2501 1410L2794 1410" fill="none" stroke="#33507d" stroke-width="6"/>
        <line x1="120" y1="660" x2="120" y2="840" stroke="#f59e0b" stroke-width="11" stroke-linecap="round"/>
        <circle cx="157.5" cy="750" r="22.5" fill="none" stroke="#f59e0b" stroke-width="7"/>
        <line x1="2680" y1="660" x2="2680" y2="840" stroke="#f59e0b" stroke-width="11" stroke-linecap="round"/>
        <circle cx="2642.5" cy="750" r="22.5" fill="none" stroke="#f59e0b" stroke-width="7"/>
        ${dots}
      </svg>
    </div>
  `;
}

export async function buildVrcShotChart(games, team, vrcData, courtMode = 'dots') {
  const cached = await Promise.all(games.map(({ view }) => {
    const gs = vrcData.gsByMatch[view.m.id] || {};
    const id = extractGsMatchId(view.m, gs, vrcData.gsIdByMatchId);
    return id ? txGetAll('match_shots', 'gs_match_id', String(id)) : [];
  }));
  const normTeam = String(team || '').trim().toLowerCase();
  const shots = cached.flat().filter(shot => {
    const shotTeam = String(shot.team_name || '').trim().toLowerCase();
    if (!shotTeam || !normTeam) return true;
    return shotTeam === normTeam || shotTeam.includes(normTeam) || normTeam.includes(shotTeam);
  });
  const group = list => {
    const made = list.filter(s => s.made).length;
    return { label: '', value: list.length ? `${((made / list.length) * 100).toFixed(1)}%` : 'N/A', sub: `${made} / ${list.length} FGM-FGA` };
  };
  const threes = shots.filter(s => /3/i.test(s.shot_type || ''));
  const twos = shots.filter(s => !(/3/i.test(s.shot_type || '')));
  const paint = twos.filter(s => {
    const { x, y } = toFullCourtCoords(s, false);
    const inLeftPaint = x <= 580 && y >= 505 && y <= 995;
    const inRightPaint = x >= 2220 && y >= 505 && y <= 995;
    return inLeftPaint || inRightPaint;
  });
  const accents = [
    ['text-white', 'text-slate-900'],
    ['text-emerald-400', 'text-emerald-700'],
    ['text-blue-400', 'text-blue-700'],
    ['text-amber-400', 'text-amber-700'],
  ];
  const summary = [['Overall FG%', shots], ['2PT FG%', twos], ['3PT FG%', threes], ['Paint FG%', paint]].map(([label, list], i) => ({
    ...group(list),
    label,
    accent: accents[i][0],
    pdfAccent: accents[i][1],
  }));
  const svg = courtMode === 'dots'
    ? fullCourtSvg(shots)
    : `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(290px,1fr));gap:20px;align-items:start;text-align:left">
        <div>${buildHexHeatmapMarkup({
          shots,
          infoElementId: 'vrc-heatmap-info',
          maxWidth: '440px',
          showZonePct: true,
          showInfoText: false,
        })}</div>
        ${buildZoneBreakdownHtml(shots)}
      </div>`;
  return { type: 'shotchart', summary, shotSummary: summary, court: svg, courtMode };
}
