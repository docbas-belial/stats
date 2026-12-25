import { computePlayerDerived, matchRecordKeys, normalizeBoxRow, resolvePmsTeam } from '../../shared/utils/match-utils.js';

export function fmtMinutesAvg(totalMins, gp) {
  if (!gp || totalMins == null || totalMins <= 0) return '—';
  const avgMin = totalMins / gp;
  const totalSec = Math.round(avgMin * 60);
  const mm = Math.floor(totalSec / 60);
  const ss = totalSec % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function extractMatchYear(m) {
  for (const raw of [m?.year, m?.season, m?.date, m?.created_at]) {
    const hit = String(raw ?? '').match(/\b(19|20)\d{2}\b/);
    if (hit) return hit[0];
  }
  return '';
}

export function buildPlayerMatchEntries({ player, completed, gsMap, rosters, pmsMap, defaultTeamName = 'My Team' }) {
  const playerId = player.id;
  const pNameLower = String(player.name || '').trim().toLowerCase();
  const pmsRows = Object.values(pmsMap || {});
  const entries = [];
  const entryByGame = new Map();
  const norm = value => String(value || '').trim().toLowerCase().replace(/^\.+\s*/, '').replace(/\s+/g, ' ');
  const quality = row => Number(row?.minutes || 0) * 1000
    + ['pts', 'pm2', 'pa2', 'pm3', 'pa3', 'ftm', 'fta', 'orb', 'drb', 'ast', 'stl', 'blk', 'tov', 'pf']
      .reduce((sum, key) => sum + Math.abs(Number(row?.[key]) || 0), 0);

  for (const m of completed) {
    const gs = gsMap[m.id];
    const keys = matchRecordKeys(m, gs).map(String);
    const gsId = m.gs_match_id || m.external_id || gs?.gsMatchId || gs?.matchId || gs?.id;
    const gameKey = gsId ? `gs:${gsId}` : `match:${String(m.date || '').slice(0, 10)}|${norm(m.home_team)}|${norm(m.opponent)}`;
    const candidates = [];
    if (gs && (gs.homeBox?.length || gs.awayBox?.length)) {
      for (const [box, team] of [[gs.homeBox, m.home_team || gs.homeTeamName], [gs.awayBox, m.opponent || gs.awayTeamName]]) {
        const row = (box || []).find(r => norm(r.name) === norm(player.name));
        if (row) candidates.push({ m, team, row: normalizeBoxRow(row) });
      }
    }
    const pms = pmsRows.filter(row => keys.includes(String(row.match_id ?? '').trim())
      && (String(row.player_id ?? '') === String(playerId)
        || norm(row.player_name || row.name) === norm(player.name)));
    const roster = rosters.find(r => keys.includes(String(r.match_id ?? '').trim())
      && String(r.player_id ?? '') === String(playerId)) || null;
    for (const row of pms) candidates.push({ m, team: resolvePmsTeam(m, row, roster, defaultTeamName), row: normalizeBoxRow(row) });
    if (!candidates.length && roster) candidates.push({ m, team: resolvePmsTeam(m, null, roster, defaultTeamName), row: normalizeBoxRow({}) });
    for (const candidate of candidates) {
      const prev = entryByGame.get(gameKey);
      if (!prev || quality(candidate.row) > quality(prev.row)) entryByGame.set(gameKey, candidate);
    }
  }
  entries.push(...entryByGame.values());
  return entries;
}

export function computePlayerScopeStats(entries, compFilter = '', teamFilter = '', yearFilter = '') {
  let filtered = entries;
  if (compFilter) filtered = filtered.filter(x => x.m.competition === compFilter);
  if (teamFilter) filtered = filtered.filter(x => x.team === teamFilter);
  if (yearFilter) filtered = filtered.filter(x => extractMatchYear(x.m) === yearFilter);

  const gp = filtered.length;
  const s = {
    pts: 0, fgm: 0, fga: 0, pm2: 0, pa2: 0, pm3: 0, pa3: 0, ftm: 0, fta: 0,
    orb: 0, drb: 0, trb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0,
  };
  let minsSum = 0;
  let minsGp = 0;

  for (const { row } of filtered) {
    s.pts += row.pts || 0;
    s.pm2 += row.pm2 || 0; s.pa2 += row.pa2 || 0;
    s.pm3 += row.pm3 || 0; s.pa3 += row.pa3 || 0;
    s.fgm += row.fgm != null ? row.fgm : ((row.pm2 || 0) + (row.pm3 || 0));
    s.fga += row.fga != null ? row.fga : ((row.pa2 || 0) + (row.pa3 || 0));
    s.ftm += row.ftm || 0; s.fta += row.fta || 0;
    s.orb += row.orb || 0; s.drb += row.drb || 0;
    s.trb += row.trb != null ? row.trb : ((row.orb || 0) + (row.drb || 0));
    s.ast += row.ast || 0; s.stl += row.stl || 0;
    s.blk += row.blk || 0; s.tov += row.tov || 0; s.pf += row.pf || 0;
    if (row.minutes != null && !isNaN(Number(row.minutes))) {
      minsSum += Number(row.minutes);
      minsGp += 1;
    }
  }

  const avg = v => gp > 0 ? (v / gp).toFixed(1) : '0.0';
  const pct = (m, a) => a > 0 ? (m / a * 100).toFixed(1) + '%' : '—';
  const derived = computePlayerDerived({ ...s, gp, minsSum, minsGp });
  const eff = derived.eff;
  const effAvg = gp > 0 ? derived.effPg.toFixed(1) : '—';
  const efgPct = derived.efgPctVal != null ? derived.efgPctVal.toFixed(1) + '%' : '—';
  const tsPct = derived.tsPctVal != null ? derived.tsPctVal.toFixed(1) + '%' : '—';
  const compCount = new Set(filtered.map(x => x.m.competition).filter(Boolean)).size;
  const minPerGame = fmtMinutesAvg(minsSum, minsGp);
  const minTotal = minsGp > 0 ? fmtMinutesAvg(minsSum, 1) : '—';
  const stocks = s.stl + s.blk;
  const per40 = v => minsSum > 0 ? (v / minsSum * 40).toFixed(1) : null;
  const drbPer40 = per40(s.drb);
  const stlPer40 = per40(s.stl);
  const blkPer40 = per40(s.blk);

  return {
    gp, s, avg, pct, eff, effAvg, efgPct, tsPct, compCount, minPerGame, minTotal,
    minsSum, stocks, drbPer40, stlPer40, blkPer40,
  };
}

export function renderPlayerStatsBodyHtml(entries, compFilter = '', teamFilter = '', yearFilter = '', opts = {}) {
  const {
    gp, s, avg, pct, eff, effAvg, efgPct, tsPct, compCount, minPerGame, minTotal,
    minsSum, stocks, drbPer40, stlPer40, blkPer40,
  } = computePlayerScopeStats(entries, compFilter, teamFilter, yearFilter);

  const threePar = s.fga > 0 ? (s.pa3 / s.fga).toFixed(2) : '—';
  const ftr = s.fga > 0 ? (s.fta / s.fga).toFixed(2) : '—';
  const atRimVal = opts.atRimFreq != null ? opts.atRimFreq : (s.fga > 0 ? (s.pa2 / s.fga) * 100 : null);
  const atRimStr = atRimVal != null ? `${Math.round(atRimVal)}%` : '—';
  const astPer40 = minsSum > 0 ? (s.ast / minsSum * 40).toFixed(1) : '—';
  const astTo = gp > 0 ? (s.ast / Math.max(1, s.tov)).toFixed(2) : '—';
  const usgStr = opts.usgPctVal != null ? `${Number(opts.usgPctVal).toFixed(1)}%` : '—';

  const summaryCell = (label, value, accent = 'var(--text-primary)') => `
    <td style="text-align:center;padding:8px 6px;font-variant-numeric:tabular-nums">
      <div style="font-size:10px;color:var(--text-muted);text-transform:uppercase;letter-spacing:.04em;line-height:1.2">${label}</div>
      <div style="font-size:13px;font-weight:800;color:${accent};margin-top:2px">${value}</div>
    </td>`;
  const stripLabelStyle = 'text-align:left;padding:8px 12px;font-size:10px;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:.05em';
  const numCellStyle = 'text-align:center;font-variant-numeric:tabular-nums';

  return `
    <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:1px;background:var(--border);border-radius:8px;overflow:hidden;margin-bottom:14px">
      ${[['PTS', avg(s.pts)], ['REB', avg(s.trb)], ['AST', avg(s.ast)], ['STL', avg(s.stl)], ['BLK', avg(s.blk)]].map(([k, v]) => `
        <div style="background:var(--bg-elevated);padding:10px;text-align:center">
          <div style="font-size:20px;font-weight:800;color:var(--accent-primary)">${v}</div>
          <div style="font-size:10px;color:var(--text-muted);text-transform:uppercase;letter-spacing:.05em">${k}</div>
        </div>`).join('')}
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px">
      <div style="background:rgba(245,158,11,.08);border:1px solid rgba(245,158,11,.2);border-radius:8px;padding:12px">
        <div style="font-size:11px;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:8px">Minutes Play</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px 10px">
          <div>
            <div style="font-size:10px;color:var(--text-muted)">Total Games</div>
            <div style="font-size:15px;font-weight:700;color:var(--text-primary);font-variant-numeric:tabular-nums">${gp}</div>
          </div>
          <div>
            <div style="font-size:10px;color:var(--text-muted)">Total Competitions</div>
            <div style="font-size:15px;font-weight:700;color:var(--text-primary);font-variant-numeric:tabular-nums">${compCount}</div>
          </div>
          <div>
            <div style="font-size:10px;color:var(--text-muted)">Total Minutes</div>
            <div style="font-size:15px;font-weight:700;color:var(--accent-secondary);font-variant-numeric:tabular-nums">${minTotal}</div>
          </div>
          <div>
            <div style="font-size:10px;color:var(--text-muted)">Avg / Game</div>
            <div style="font-size:15px;font-weight:800;color:var(--accent-secondary);font-variant-numeric:tabular-nums">${minPerGame}</div>
          </div>
        </div>
      </div>
      <div style="background:rgba(59,130,246,.08);border:1px solid rgba(59,130,246,.2);border-radius:8px;padding:12px">
        <div style="font-size:11px;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:8px">Efficiency (EFF)</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px 10px">
          <div>
            <div style="font-size:10px;color:var(--text-muted)">Total EFF</div>
            <div style="font-size:15px;font-weight:700;color:${eff >= 0 ? 'var(--accent-success)' : 'var(--accent-danger)'};font-variant-numeric:tabular-nums">${gp > 0 ? eff : '—'}</div>
          </div>
          <div>
            <div style="font-size:10px;color:var(--text-muted)">Avg EFF / Game</div>
            <div style="font-size:15px;font-weight:800;color:${eff >= 0 ? 'var(--accent-success)' : 'var(--accent-danger)'};font-variant-numeric:tabular-nums">${effAvg}</div>
          </div>
          <div>
            <div style="font-size:10px;color:var(--text-muted)">eFG%</div>
            <div style="font-size:15px;font-weight:700;color:var(--text-primary);font-variant-numeric:tabular-nums">${efgPct}</div>
          </div>
          <div>
            <div style="font-size:10px;color:var(--text-muted)">TS%</div>
            <div style="font-size:15px;font-weight:700;color:var(--text-primary);font-variant-numeric:tabular-nums">${tsPct}</div>
          </div>
        </div>
      </div>
    </div>

    <div class="overflow-x-auto rounded-[10px] border border-border-subtle bg-surface"><table style="table-layout:fixed;width:100%">
      <colgroup>
        <col style="width:50%">
        <col style="width:16.666%">
        <col style="width:16.666%">
        <col style="width:16.667%">
      </colgroup>
      <thead><tr><th style="text-align:left">Statistics</th><th style="text-align:center">Per Game</th><th style="text-align:center">Total</th><th style="text-align:center">%</th></tr></thead>
      <tbody>
        <tr><td style="color:var(--text-muted);font-size:11px;padding:6px 12px;text-align:left" colspan="4">SHOOTING</td></tr>
        <tr><td>Field Goals</td><td style="${numCellStyle}">${avg(s.fgm)}/${avg(s.fga)}</td><td style="${numCellStyle}">${s.fgm}/${s.fga}</td><td style="${numCellStyle}">${pct(s.fgm, s.fga)}</td></tr>
        <tr><td>2-Point</td><td style="${numCellStyle}">${avg(s.pm2)}/${avg(s.pa2)}</td><td style="${numCellStyle}">${s.pm2}/${s.pa2}</td><td style="${numCellStyle}">${pct(s.pm2, s.pa2)}</td></tr>
        <tr><td>3-Point</td><td style="${numCellStyle}">${avg(s.pm3)}/${avg(s.pa3)}</td><td style="${numCellStyle}">${s.pm3}/${s.pa3}</td><td style="${numCellStyle}">${pct(s.pm3, s.pa3)}</td></tr>
        <tr><td>Free Throw</td><td style="${numCellStyle}">${avg(s.ftm)}/${avg(s.fta)}</td><td style="${numCellStyle}">${s.ftm}/${s.fta}</td><td style="${numCellStyle}">${pct(s.ftm, s.fta)}</td></tr>
        <tr style="background:rgba(59,130,246,.06)">
          <td style="${stripLabelStyle}">SHOT SELECTION</td>
          ${summaryCell('3PAr', threePar)}
          ${summaryCell('FTr', ftr)}
          ${summaryCell('At-Rim', atRimStr, 'var(--accent-primary)')}
        </tr>
        <tr><td style="color:var(--text-muted);font-size:11px;padding:6px 12px;text-align:left" colspan="4">REBOUNDING &amp; DEFENSE</td></tr>
        <tr><td>Off Rebound</td><td style="${numCellStyle}">${avg(s.orb)}</td><td style="${numCellStyle}">${s.orb}</td><td style="${numCellStyle}">—</td></tr>
        <tr><td>Def Rebound</td><td style="${numCellStyle}">${avg(s.drb)}</td><td style="${numCellStyle}">${s.drb}</td><td style="${numCellStyle}">—</td></tr>
        <tr><td>Total Rebound</td><td style="${numCellStyle}">${avg(s.trb)}</td><td style="${numCellStyle}">${s.trb}</td><td style="${numCellStyle}">—</td></tr>
        <tr><td>Steals</td><td style="${numCellStyle}">${avg(s.stl)}</td><td style="${numCellStyle}">${s.stl}</td><td style="${numCellStyle}">—</td></tr>
        <tr><td>Blocks</td><td style="${numCellStyle}">${avg(s.blk)}</td><td style="${numCellStyle}">${s.blk}</td><td style="${numCellStyle}">—</td></tr>
        <tr><td>Stocks</td><td style="${numCellStyle};font-weight:600;color:var(--accent-primary)">${avg(stocks)}</td><td style="${numCellStyle}">${stocks}</td><td style="${numCellStyle}">—</td></tr>
        <tr><td>Personal Fouls</td><td style="${numCellStyle};color:var(--accent-warning)">${avg(s.pf)}</td><td style="${numCellStyle}">${s.pf}</td><td style="${numCellStyle}">—</td></tr>
        ${minsSum > 0 ? `
        <tr style="background:rgba(16,185,129,.06)">
          <td style="${stripLabelStyle}">PER-40 MIN</td>
          ${summaryCell('DRB/40', drbPer40)}
          ${summaryCell('STL/40', stlPer40)}
          ${summaryCell('BLK/40', blkPer40)}
        </tr>` : ''}
        <tr><td style="color:var(--text-muted);font-size:11px;padding:6px 12px;text-align:left" colspan="4">PLAYMAKING</td></tr>
        <tr><td>Assists</td><td style="${numCellStyle}">${avg(s.ast)}</td><td style="${numCellStyle}">${s.ast}</td><td style="${numCellStyle}">—</td></tr>
        <tr><td>Turnovers</td><td style="${numCellStyle};color:var(--accent-danger)">${avg(s.tov)}</td><td style="${numCellStyle}">${s.tov}</td><td style="${numCellStyle}">—</td></tr>
        <tr style="background:rgba(168,85,247,.06)">
          <td style="${stripLabelStyle}">PLAYMAKING &amp; ROLE</td>
          ${summaryCell('AST/40', astPer40)}
          ${summaryCell('AST/TO', astTo)}
          ${summaryCell('USG%', usgStr, 'var(--accent-secondary)')}
        </tr>
      </tbody>
    </table></div>
    ${opts.shotLocationHtml || ''}
    <div style="font-size:11px;color:var(--text-muted);margin-top:8px">GP: ${gp} ${gp === 1 ? 'game' : 'games'} · Avg = total ÷ GP</div>`;
}

export async function downloadElementAsJpg(element, playerName, scopeLabel = '') {
  if (!element) throw new Error('Report element not found');
  const { toJpeg } = await import('html-to-image');

  const safeName = String(playerName || 'player')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  const safeScope = String(scopeLabel || '')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  const filename = safeScope ? `${safeName}_${safeScope}_stats.jpg` : `${safeName}_stats.jpg`;

  // Temporarily hide elements marked data-export-ignore="true"
  const ignored = [...element.querySelectorAll('[data-export-ignore="true"]')];
  const prevDisplays = ignored.map(el => el.style.display);
  ignored.forEach(el => { el.style.display = 'none'; });

  try {
    const dataUrl = await toJpeg(element, {
      quality: 0.95,
      pixelRatio: 2,
      backgroundColor: '#0f172a',
      cacheBust: true,
    });
    const link = document.createElement('a');
    link.download = filename;
    link.href = dataUrl;
    document.body.appendChild(link);
    link.click();
    link.remove();
    return filename;
  } finally {
    ignored.forEach((el, i) => { el.style.display = prevDisplays[i]; });
  }
}
