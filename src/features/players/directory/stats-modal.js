import {
  buildPlayerMatchEntries,
  extractMatchYear,
  renderPlayerStatsBodyHtml,
  downloadElementAsJpg,
} from '../player-report.js';
import { canWriteData } from '../../../app/auth.js';
import { setActiveTeam } from '../../../shared/ui/active-team.js';
import { openPlayerReport } from '../../../app/router.js';
import { UI_FIELD_CLS, bindModalEscape, uiButton } from '../../../shared/ui/ui.js';
import { buildPlayerReportData, computeAtRimFreq, derivePlayerArchetype } from '../report-cards/index.js';
import { buildHalfCourtSvgMarkup, buildHexHeatmapMarkup, computeShotZones, extractShotHalfCourtPoint } from '../../stats/shot-heatmap.js';
import { iconX } from '../../../shared/ui/icons.js';
import { _buildPlayerDirectoryData } from './data.js';

let _cachedModalShots = null;
let _cachedModalShotsAt = 0;
let _statsModalCourtMode = 'dots'; // 'dots' | 'heatmap'

function _generateShareToken() {
  const chars = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 12; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

async function _getPlayerShareConfig(playerId) {
  const existing = await getSetting(`share_player_${playerId}`, null);
  if (existing && existing.token) return existing;
  return { token: _generateShareToken(), playerId, enabled: false };
}

function _buildShareUrls(token) {
  const origin = window.location.origin;
  const shareUrl = `${origin}/?share=${encodeURIComponent(token)}`;
  const apiUrl = `${origin}/api/player-report?token=${encodeURIComponent(token)}`;
  const iframeCode = `<iframe src="${shareUrl}" width="100%" height="760" style="border:none;border-radius:12px;overflow:hidden;" loading="lazy"></iframe>`;
  return { shareUrl, apiUrl, iframeCode };
}

function _renderSharePanelHtml(cfg) {
  const { shareUrl, apiUrl, iframeCode } = _buildShareUrls(cfg.token);
  return `
    <div class="flex items-center justify-between gap-3 ${cfg.enabled ? 'mb-3' : ''}">
      <div>
        <div class="text-[13px] font-bold text-slate-100">Share to Web (Player Only)</div>
        <div class="text-[11px] text-slate-400">Enable so only this player's statistics can be accessed via link, iframe, or API.</div>
      </div>
      <label class="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold ${cfg.enabled ? 'text-emerald-400' : 'text-slate-400'}">
        <input type="checkbox" id="player-share-toggle" ${cfg.enabled ? 'checked' : ''} onchange="togglePlayerShareEnabled('${cfg.playerId}')" class="w-4 h-4 accent-brand cursor-pointer">
        <span>${cfg.enabled ? 'Active' : 'Inactive'}</span>
      </label>
    </div>
    ${cfg.enabled ? `
      <div class="flex flex-col gap-2">
        <div>
          <div class="text-[11px] text-slate-400 mb-1">Direct Link</div>
          <div class="flex gap-1.5">
            <input id="share-url-input" class="${UI_FIELD_CLS} text-xs !px-2.5 !py-1.5 !min-h-0" readonly value="${escapeHtml(shareUrl)}">
            ${uiButton({ label: 'Copy', variant: 'secondary', size: 'sm', onclick: "copyShareField('share-url-input','Direct Link')" })}
          </div>
        </div>
        <div>
          <div class="text-[11px] text-slate-400 mb-1">Embed &lt;iframe&gt; for Website</div>
          <div class="flex gap-1.5">
            <input id="share-iframe-input" class="${UI_FIELD_CLS} text-xs !px-2.5 !py-1.5 !min-h-0" readonly value="${escapeHtml(iframeCode)}">
            ${uiButton({ label: 'Copy', variant: 'secondary', size: 'sm', onclick: "copyShareField('share-iframe-input','Embed Code')" })}
          </div>
        </div>
        <div>
          <div class="text-[11px] text-slate-400 mb-1">JSON API URL (Auto-update)</div>
          <div class="flex gap-1.5">
            <input id="share-api-input" class="${UI_FIELD_CLS} text-xs !px-2.5 !py-1.5 !min-h-0" readonly value="${escapeHtml(apiUrl)}">
            ${uiButton({ label: 'Copy', variant: 'secondary', size: 'sm', onclick: "copyShareField('share-api-input','API URL')" })}
          </div>
        </div>
      </div>
    ` : ''}`;
}

export async function togglePlayerSharePanel() {
  const panel = document.getElementById('player-share-panel');
  if (!panel) return;
  const isHidden = panel.style.display === 'none';
  panel.style.display = isHidden ? 'block' : 'none';
  if (isHidden && window._statsCtx?.player) {
    const cfg = await _getPlayerShareConfig(window._statsCtx.player.id);
    panel.innerHTML = _renderSharePanelHtml(cfg);
  }
}

export async function togglePlayerShareEnabled(playerId) {
  const toggle = document.getElementById('player-share-toggle');
  const enabled = Boolean(toggle?.checked);
  const existing = await _getPlayerShareConfig(playerId);
  const updated = {
    token: existing.token,
    playerId,
    enabled,
    updatedAt: new Date().toISOString(),
  };
  await setSetting(`share_player_${playerId}`, updated);
  await setSetting(`share_token_${updated.token}`, {
    playerId,
    enabled,
    updatedAt: updated.updatedAt,
  });
  if (typeof forceSyncNow === 'function' && navigator.onLine) {
    forceSyncNow().catch(() => { });
  } else if (typeof _scheduleFlush === 'function') {
    _scheduleFlush(0);
  }
  const panel = document.getElementById('player-share-panel');
  if (panel) panel.innerHTML = _renderSharePanelHtml(updated);
  toast(enabled ? 'Share link enabled & synced to cloud!' : 'Share link disabled.', enabled ? 'success' : 'info');
}

export async function copyShareField(inputId, label) {
  const input = document.getElementById(inputId);
  if (!input) return;
  try {
    await navigator.clipboard.writeText(input.value);
    toast(`${label} copied!`, 'success');
  } catch {
    input.select();
    document.execCommand('copy');
    toast(`${label} copied!`, 'success');
  }
}

export async function downloadPlayerStatsJpg() {
  const card = document.getElementById('stats-export-card');
  const btn = document.getElementById('stats-download-jpg-btn');
  const player = window._statsCtx?.player;
  if (!card || !player) return;

  const prevText = btn ? btn.textContent : '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Generating…';
  }
  try {
    const scope = [
      document.getElementById('stats-year-sel')?.value,
      document.getElementById('stats-comp-sel')?.value,
      document.getElementById('stats-team-sel')?.value,
    ].filter(Boolean).join('_');
    await downloadElementAsJpg(card, player.name, scope);
    toast('JPG downloaded!', 'success');
  } catch (err) {
    console.error('[BSM] JPG export failed:', err);
    toast('Failed to generate JPG', 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = prevText;
    }
  }
}

async function _loadModalMatchShotsCached() {
  const tNow = Date.now();
  if (_cachedModalShots && tNow - _cachedModalShotsAt < 60_000) return _cachedModalShots;
  if (typeof window !== 'undefined' && typeof window.ensureMatchShotsLoaded === 'function') {
    await window.ensureMatchShotsLoaded();
  }
  const rows = await txGetAll('match_shots').catch(() => []);
  _cachedModalShots = rows;
  _cachedModalShotsAt = tNow;
  return rows;
}

function _computeModalScoutingContext({
  player, playerMatchEntries, completed, gsMap, players, rosters, pmsMap, matchShots,
  compFilter = '', teamFilter = '', yearFilter = '',
}) {
  let scopedMatches = completed || [];
  if (yearFilter) scopedMatches = scopedMatches.filter(m => extractMatchYear(m) === yearFilter);
  if (compFilter) scopedMatches = scopedMatches.filter(m => m.competition === compFilter);

  let filteredEntries = playerMatchEntries;
  if (compFilter) filteredEntries = filteredEntries.filter(x => x.m.competition === compFilter);
  if (teamFilter) filteredEntries = filteredEntries.filter(x => x.team === teamFilter);
  if (yearFilter) filteredEntries = filteredEntries.filter(x => extractMatchYear(x.m) === yearFilter);

  let targetTeam = teamFilter;
  if (!targetTeam && filteredEntries.length) {
    const counts = new Map();
    for (const e of filteredEntries) {
      if (e.team) counts.set(e.team, (counts.get(e.team) || 0) + 1);
    }
    targetTeam = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  }

  const normName = str => String(str || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const scopedMatchIds = new Set(scopedMatches.map(m => String(m.id || '')).filter(Boolean));
  const scopedGsIds = new Set(
    scopedMatches.map(m => {
      const gs = gsMap[m.id];
      const raw = m?.gs_match_id ?? m?.external_id ?? gs?.gsMatchId ?? gs?.matchId ?? '';
      if (raw !== '' && raw != null) return String(raw).trim();
      const hit = String(m?.id || '').match(/(\d{5,})$/);
      return hit ? hit[1] : '';
    }).filter(Boolean),
  );
  const eventShots = (matchShots || []).filter(s =>
    scopedGsIds.has(String(s.gs_match_id || '')) || scopedMatchIds.has(String(s.match_id || s.matchId || '')),
  );
  const tTeamNorm = normName(targetTeam);
  const tPlayerNorm = normName(player.name);
  const tNo = player.number != null ? String(player.number).trim() : '';
  const playerShots = eventShots.filter(s => {
    const st = normName(s.team_name);
    if (st && tTeamNorm && st !== tTeamNorm && !st.includes(tTeamNorm) && !tTeamNorm.includes(st)) return false;
    if (tNo && s.player_number != null && String(s.player_number).trim() === tNo) return true;
    return normName(s.player_name) === tPlayerNorm;
  });

  const report = targetTeam ? buildPlayerReportData({
    scopedMatches,
    teamName: targetTeam,
    playerName: player.name,
    gsMap,
    players,
    rosters,
    pmsMap,
  }) : null;

  let ovr = null;
  let archetype = '';
  let usgPctVal = null;
  let atRimFreq = null;

  if (report?.stats) {
    if (report.stats.hybrid) {
      report.stats.hybrid.atRimFreq = computeAtRimFreq(playerShots, report.stats.pa2, report.stats.fga);
      atRimFreq = report.stats.hybrid.atRimFreq;
      usgPctVal = report.stats.hybrid.usgPctVal ?? null;
    }
    archetype = derivePlayerArchetype(report.stats);
    ovr = report.stats.ratings?.ovr ?? null;
  } else {
    atRimFreq = computeAtRimFreq(playerShots, 0, 0);
  }

  return { ovr, archetype, usgPctVal, atRimFreq, playerShots, eventShots, targetTeam };
}

function _buildModalShotLocationHtml({ playerShots = [], eventShots = [], courtMode = 'dots' } = {}) {
  const pts = playerShots.map(extractShotHalfCourtPoint).filter(p => p && !p.isFt);
  const made = pts.filter(p => p.made).length;
  const total = pts.length;
  const isHeatmap = courtMode === 'heatmap';

  const zones = computeShotZones(pts);
  const byId = Object.fromEntries(zones.map(z => [z.id, z]));
  const sumBucket = (ids) => {
    let att = 0; let m = 0;
    for (const id of ids) {
      const z = byId[id];
      if (!z) continue;
      att += z.att;
      m += z.made;
    }
    const share = total > 0 ? (att / total) * 100 : 0;
    const fg = att > 0 ? (m / att) * 100 : null;
    return { att, made: m, share, fg };
  };
  const buckets = [
    { label: 'Restricted Paint', color: '#3b82f6', ...sumBucket(['restricted_paint']) },
    { label: 'Mid-Range', color: '#f59e0b', ...sumBucket(['left_midrange', 'right_midrange', 'left_elbow', 'right_elbow']) },
    { label: '3-Point Arc', color: '#10b981', ...sumBucket(['left_corner_3', 'right_corner_3', 'right_wing_3', 'top_key_3', 'left_wing_3']) },
  ];

  let courtMarkup = '';
  if (!total) {
    courtMarkup = '<div class="py-6 px-3 text-center text-slate-400 text-xs">No shot coordinates available for the selected filters.</div>';
  } else if (isHeatmap) {
    courtMarkup = buildHexHeatmapMarkup({
      shots: playerShots,
      baselineShots: eventShots,
      infoElementId: 'stats-modal-heatmap-info',
      maxWidth: '100%',
      showZonePct: true,
      showInfoText: false,
    });
  } else {
    const dots = pts.map(p => {
      const fill = p.made ? '#10b981' : '#f43f5e';
      return `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="26" fill="${fill}" fill-opacity="0.92" stroke="#0b1120" stroke-width="6"/>`;
    }).join('');
    courtMarkup = `
      <div class="w-full max-w-[300px] mx-auto rounded-[10px] overflow-hidden border border-border-subtle bg-card">
        ${buildHalfCourtSvgMarkup({ shotDotsMarkup: dots, svgStyle: 'width:100%;height:auto;display:block' })}
      </div>
      <div class="flex justify-center gap-3.5 mt-1.5 text-[11px] font-bold text-slate-400 tabular-nums">
        <span class="inline-flex items-center gap-1.5"><span class="inline-block w-2 h-2 rounded-full bg-emerald-500"></span>MADE (${made})</span>
        <span class="inline-flex items-center gap-1.5"><span class="inline-block w-2 h-2 rounded-full bg-rose-500"></span>MISSED (${total - made})</span>
      </div>`;
  }

  return `
    <div class="mt-3.5 p-3 rounded-[10px] bg-elevated border border-border-subtle">
      <div class="flex items-center justify-between gap-2 mb-2.5 flex-wrap">
        <span class="text-[11px] font-extrabold tracking-[0.06em] uppercase text-slate-400">SHOT LOCATION</span>
        <div class="inline-flex gap-1 p-[3px] rounded-lg bg-surface border border-border-subtle" data-export-ignore="true">
          ${uiButton({ label: 'Dots', variant: !isHeatmap ? 'primary' : 'secondary', size: 'sm', className: 'px-2.5 py-[3px] text-[11px]', onclick: "setStatsModalCourtMode('dots')" })}
          ${uiButton({ label: 'Heatmap + %', variant: isHeatmap ? 'primary' : 'secondary', size: 'sm', className: 'px-2.5 py-[3px] text-[11px]', onclick: "setStatsModalCourtMode('heatmap')" })}
        </div>
      </div>
      <div class="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-3 items-center">
        <div>${courtMarkup}</div>
        <div class="flex flex-col gap-2.5">
          ${buckets.map(b => `
            <div>
              <div class="flex justify-between items-baseline text-[11px] mb-1">
                <span class="font-bold text-slate-100">${b.label}</span>
                <span class="tabular-nums text-slate-400">
                  <strong class="text-slate-100">${Math.round(b.share)}%</strong>${b.att > 0 ? ` · ${b.made}/${b.att} (${Math.round(b.fg)}%)` : ''}
                </span>
              </div>
              <div class="h-1.5 rounded-full bg-surface overflow-hidden">
                <div class="h-full rounded-full" style="width:${Math.max(0, Math.min(100, b.share)).toFixed(1)}%;background:${b.color}"></div>
              </div>
            </div>`).join('')}
        </div>
      </div>
    </div>`;
}

export async function showPlayerStats(id) {
  const [data, matchShots] = await Promise.all([
    Promise.resolve(window._playerDirCache || _buildPlayerDirectoryData()),
    _loadModalMatchShotsCached(),
  ]);
  const player = data.players.find(p => p.id === id) || await txGet('players', id);
  if (!player) return;

  const { completed, gsMap, rosters, pmsMap, players } = data;
  const playerMatchEntries = buildPlayerMatchEntries({
    player, completed, gsMap, rosters, pmsMap,
  });

  const pComps = [...new Set(playerMatchEntries.map(x => x.m.competition).filter(Boolean))].sort();
  const pTeams = [...new Set(playerMatchEntries.map(x => x.team).filter(Boolean))].sort();
  const pYears = [...new Set(playerMatchEntries.map(x => extractMatchYear(x.m)).filter(Boolean))].sort((a, b) => b.localeCompare(a));

  function buildScouting(compFilter, teamFilter, yearFilter) {
    return _computeModalScoutingContext({
      player, playerMatchEntries, completed, gsMap, players, rosters, pmsMap, matchShots,
      compFilter, teamFilter, yearFilter,
    });
  }

  function renderHeaderBadgesHtml(scouting) {
    const parts = [];
    if (scouting.ovr != null) {
      parts.push(`<span class="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 font-mono text-[11px] font-extrabold tabular-nums">OVR ${scouting.ovr}</span>`);
    }
    if (scouting.archetype) {
      parts.push(`<span class="inline-flex items-center px-2 py-0.5 rounded-md bg-brand/15 border border-brand/40 text-brand-light text-[10px] font-extrabold tracking-[0.06em] uppercase">${escapeHtml(scouting.archetype)}</span>`);
    }
    return parts.join('');
  }

  function renderStatsForScope(compFilter, teamFilter, yearFilter = '') {
    const scouting = buildScouting(compFilter, teamFilter, yearFilter);
    const shotLocationHtml = _buildModalShotLocationHtml({
      playerShots: scouting.playerShots,
      eventShots: scouting.eventShots,
      courtMode: _statsModalCourtMode,
    });
    return {
      bodyHtml: renderPlayerStatsBodyHtml(playerMatchEntries, compFilter, teamFilter, yearFilter, {
        atRimFreq: scouting.atRimFreq,
        usgPctVal: scouting.usgPctVal,
        shotLocationHtml,
      }),
      badgesHtml: renderHeaderBadgesHtml(scouting),
      scouting,
    };
  }

  const initView = renderStatsForScope('', '', '');

  const root = document.getElementById('modal-root');
  root.innerHTML = `
  <div class="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/85 p-4" onclick="if(event.target===this)closeModal()">
    <div class="relative w-full max-w-[640px] max-h-[88vh] overflow-y-auto rounded-[14px] border border-slate-700 bg-surface p-6 text-slate-100 shadow-2xl" role="dialog" aria-modal="true">
      <div id="stats-export-card" class="bg-surface rounded-[10px] p-1">
        <div class="mb-5 flex items-center justify-between gap-3">
          <div>
            <div class="flex items-center gap-2 flex-wrap">
              <div class="text-base font-bold text-slate-100">${escapeHtml(player.name)}: Stats</div>
              <span id="stats-header-scouting-badges" class="inline-flex items-center gap-1.5 flex-wrap">${initView.badgesHtml}</span>
            </div>
            <div class="text-[11px] text-slate-400">${escapeHtml([player.position || '', pTeams.length ? pTeams.join(', ') : ''].filter(Boolean).join(' · '))}</div>
          </div>
          <button type="button" class="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-slate-400 transition-colors hover:bg-elevated hover:text-slate-100" data-export-ignore="true" onclick="closeModal()" aria-label="Close modal">${iconX(16)}</button>
        </div>
        <div class="flex items-center gap-2 mb-3.5 flex-wrap">
          <select class="${UI_FIELD_CLS} !w-auto min-w-[105px]" id="stats-year-sel" onchange="refreshPlayerStatsView()">
            <option value="">All Years</option>
            ${pYears.map(y => `<option value="${escapeHtml(y)}">${escapeHtml(y)}</option>`).join('')}
          </select>
          <select class="${UI_FIELD_CLS} !w-auto min-w-[170px]" id="stats-comp-sel" onchange="refreshPlayerStatsView()">
            <option value="">All Competitions</option>
            ${pComps.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}
          </select>
          <select class="${UI_FIELD_CLS} !w-auto min-w-[160px]" id="stats-team-sel" onchange="refreshPlayerStatsView()">
            <option value="">All Teams</option>
            ${pTeams.map(t => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join('')}
          </select>
        </div>
        <div id="stats-modal-body">${initView.bodyHtml}</div>
      </div>

      <div id="player-share-panel" class="mt-3 p-3 rounded-[10px] bg-elevated border border-border-subtle" style="display:none"></div>

      <div class="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-4">
        <div class="flex gap-1.5 flex-wrap">
          ${canWriteData() ? uiButton({ label: 'Edit', variant: 'secondary', size: 'sm', onclick: `closeModal();showPlayerModal('${player.id}')` }) : ''}
          ${canWriteData() ? uiButton({ label: 'Delete', variant: 'danger', size: 'sm', onclick: `closeModal();deletePlayer('${player.id}')` }) : ''}
        </div>
        <div class="flex gap-1.5 flex-wrap">
          ${uiButton({ label: 'Scouting Card', variant: 'secondary', size: 'sm', attrs: 'id="stats-scouting-card-btn"', onclick: 'openScoutingCardFromModal()' })}
          ${uiButton({ label: 'Download JPG', variant: 'secondary', size: 'sm', attrs: 'id="stats-download-jpg-btn"', onclick: 'downloadPlayerStatsJpg()' })}
          ${canWriteData() ? uiButton({ label: 'Share to Web', variant: 'primary', size: 'sm', onclick: 'togglePlayerSharePanel()' }) : ''}
          ${uiButton({ label: 'Close', variant: 'secondary', size: 'sm', onclick: 'closeModal()' })}
        </div>
      </div>
    </div>
  </div>`;

  window._statsCtx = { renderStatsForScope, player, targetTeam: initView.scouting.targetTeam };
  bindModalEscape();
}

export function refreshPlayerStatsView() {
  const compSel = document.getElementById('stats-comp-sel')?.value || '';
  const teamSel = document.getElementById('stats-team-sel')?.value || '';
  const yearSel = document.getElementById('stats-year-sel')?.value || '';
  const ctx = window._statsCtx;
  if (!ctx) return;
  const view = ctx.renderStatsForScope(compSel, teamSel, yearSel);
  ctx.targetTeam = view.scouting.targetTeam;
  const bodyEl = document.getElementById('stats-modal-body');
  if (bodyEl) bodyEl.innerHTML = view.bodyHtml;
  const badgesEl = document.getElementById('stats-header-scouting-badges');
  if (badgesEl) badgesEl.innerHTML = view.badgesHtml;
}

export function setStatsModalCourtMode(mode) {
  _statsModalCourtMode = mode === 'heatmap' ? 'heatmap' : 'dots';
  refreshPlayerStatsView();
}

export async function openScoutingCardFromModal() {
  const ctx = window._statsCtx;
  if (!ctx?.player) return;
  const year = document.getElementById('stats-year-sel')?.value || '';
  const competition = document.getElementById('stats-comp-sel')?.value || '';
  const teamSel = document.getElementById('stats-team-sel')?.value || '';
  const team = teamSel || ctx.targetTeam || '';
  closeModal();
  if (team) setActiveTeam(team);
  await openPlayerReport({
    year,
    competition,
    team,
    playerName: ctx.player.name,
    tab: 'rating',
  });
  if (typeof window.openPlayerCardPreviewModal === 'function') {
    window.openPlayerCardPreviewModal();
  }
}
