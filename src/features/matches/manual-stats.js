// ============================================================
// MANUAL STATS INPUT  (Home + Opponent tabs, with MIN column)
// ============================================================

import { UI_FIELD_CLS, bindModalEscape, uiButton } from '../../shared/ui/ui.js';

import {
  iconAlert,
  iconEdit,
  iconHome,
  iconSave,
  iconX,
  iconZap,
} from '../../shared/ui/icons.js';

// Input columns follow FIBA order:
// # | Player | MIN | PTS | 2PT M | 2PT A | 3PT M | 3PT A | FT A | FT M | ORB | DRB | REB | AST | TO | STL | BLK | PF
// PTS and REB are computed automatically (not entered).
const MS_COLS = [
  { key:'min', label:'MIN',   type:'min',  color:'text-slate-400' },
  { key:'pts', label:'PTS',   type:'calc', color:'text-slate-300' },
  { key:'pm2', label:'2PT M', type:'in',   color:'text-emerald-400', max:99 },
  { key:'pa2', label:'2PT A', type:'in',   color:'text-slate-400',   max:99 },
  { key:'pm3', label:'3PT M', type:'in',   color:'text-emerald-400', max:99 },
  { key:'pa3', label:'3PT A', type:'in',   color:'text-slate-400',   max:99 },
  { key:'fta', label:'FT A',  type:'in',   color:'text-slate-400',   max:99 },
  { key:'ftm', label:'FT M',  type:'in',   color:'text-emerald-400', max:99 },
  { key:'orb', label:'ORB',   type:'in',   color:'text-brand-light', max:50 },
  { key:'drb', label:'DRB',   type:'in',   color:'text-brand-light', max:50 },
  { key:'reb', label:'REB',   type:'calc', color:'text-brand-light' },
  { key:'ast', label:'AST',   type:'in',   color:'text-slate-200',   max:50 },
  { key:'tov', label:'TO',    type:'in',   color:'text-rose-400',    max:50 },
  { key:'stl', label:'STL',   type:'in',   color:'text-slate-200',   max:50 },
  { key:'blk', label:'BLK',   type:'in',   color:'text-slate-200',   max:50 },
  { key:'pf',  label:'PF',    type:'in',   color:'text-amber-court', max:10 },
];

// MIN: accept "23", "23.5" or "23:30" -> minutes (decimal). Empty -> null
function parseMinutes(v) {
  v = String(v ?? '').trim();
  if (!v) return null;
  if (v.includes(':')) {
    const [m, s] = v.split(':');
    return (parseInt(m) || 0) + Math.min(59, parseInt(s) || 0) / 60;
  }
  const n = parseFloat(v.replace(',', '.'));
  return isNaN(n) ? null : n;
}
function fmtMinutes(m) {
  if (m == null || m === '' || isNaN(Number(m))) return '';
  const t = Math.round(Number(m) * 60);
  return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
}
function normalizeMinInput(el) {
  let m = parseMinutes(el.value);
  if (m != null && m > 48) m = 48;
  el.value = m == null ? '' : fmtMinutes(m);
}

const MS_INPUT_STYLE = 'text-center bg-elevated border border-subtle rounded px-0.5 py-[3px] text-slate-100 text-xs tabular-nums focus:outline-none focus:border-brand';
const MS_OPP_STYLE   = 'text-center bg-rose-500/10 border border-rose-500/30 rounded px-0.5 py-[3px] text-slate-100 text-xs tabular-nums focus:outline-none focus:border-rose-400';

function msTableHead() {
  const th = 'px-0.5 py-1.5 text-center text-[10px] font-semibold whitespace-nowrap';
  return `<thead class="sticky top-0 z-[5]">
    <tr class="bg-elevated">
      <th class="${th} text-slate-400 min-w-[44px]">#</th>
      <th class="${th} text-slate-400 text-left pl-2">Player</th>
      ${MS_COLS.map(c => `<th class="${th} ${c.color}">${c.label}</th>`).join('')}
    </tr>
  </thead>`;
}

// Player row (used for initial table and "+ Add Player" action).
// s = player stats; hasData = false -> leave all fields blank.
function msPlayerRowHtml(p, s, hasData, inRoster) {
  const val = k => (hasData && s && s[k] != null) ? s[k] : '';
  const cells = MS_COLS.map(c => {
    if (c.type === 'calc') {
      const color = c.key === 'pts' ? 'text-brand-light' : 'text-slate-100';
      return `<td class="px-0.5 py-0.5 text-center"><div class="font-bold text-[13px] tabular-nums ${color} min-w-[30px]" id="ms-${c.key}-${p.id}"></div></td>`;
    }
    if (c.type === 'min') {
      return `<td class="px-0.5 py-0.5"><input type="text" inputmode="numeric" placeholder="mm:ss" value="${hasData ? fmtMinutes(s?.min) : ''}"
        class="ms-input w-[54px] ${MS_INPUT_STYLE}" data-pid="${p.id}" data-field="min" id="ms-${p.id}-min"
        oninput="onManualInputChange('${p.id}')" onblur="normalizeMinInput(this)"></td>`;
    }
    return `<td class="px-0.5 py-0.5"><input type="number" inputmode="numeric" min="0" max="${c.max}" value="${val(c.key)}"
      class="ms-input w-[38px] ${MS_INPUT_STYLE}" data-pid="${p.id}" data-field="${c.key}" id="ms-${p.id}-${c.key}"
      oninput="onManualInputChange('${p.id}')"></td>`;
  }).join('');
  return `<tr data-pid="${p.id}" class="border-b border-subtle/50">
    <td class="px-1 py-1 text-center whitespace-nowrap">
      <label class="flex items-center justify-center gap-1.5 cursor-pointer" title="Check = played in match">
        <input type="checkbox" class="ms-play-check" data-pid="${p.id}" ${inRoster ? 'checked' : ''} onchange="toggleManualRow('${p.id}', this.checked)">
        <span class="font-bold text-amber-court text-[13px] tabular-nums">${p.number ?? '?'}</span>
      </label>
    </td>
    <td class="px-2 py-1 whitespace-nowrap">
      <div class="text-xs font-semibold text-slate-100">${p.name}</div>
      <div class="text-[10px] text-slate-400">${p.position || ''}</div>
    </td>
    ${cells}
  </tr>`;
}

async function showManualStatsModal(matchId) {
  const match = await txGet('matches', matchId);
  if (!match) { toast('Match not found', 'error'); return; }

  const players = await txGetAll('players');
  const activePlayers = players.filter(p => p.status === 'active');
  activePlayers.sort((a,b) => (a.number||999) - (b.number||999));

  // Load roster
  const roster = await txGetAll('match_rosters', 'match_id', matchId);
  const rosterIds = roster.length ? roster.map(r => r.player_id) : activePlayers.map(p => p.id);

  // Load existing events for pre-fill — game_events no longer stored;
  // pre-fill only uses match_rosters + player_match_stats data
  const existingEvents = []; const valid = [];

  // Pre-fill helpers — pull MIN from stored player_match_stats if present
  const pmStats = await txGetAll('player_match_stats', 'match_id', matchId);
  const pmMap = Object.fromEntries(pmStats.map(s => [s.player_id, s]));

  function prefill(pid, _team='home') {
    // Without game_events, use match score reference only; min from PM stats
    s.min = pmMap[pid]?.minutes ?? null;
    return s;
  }
  // Player has data if a stats record exists; event data is no longer stored
  function playerHasData(pid) {
    return !!pmMap[pid];
  }

  function homePlayerRow(p) {
    return msPlayerRowHtml(p, prefill(p.id, 'home'), playerHasData(p.id), rosterIds.includes(p.id));
  }

  // ---- Opponent aggregate row (single row, no player breakdown) ----
  function oppRow() {
    // No event data available for opponent aggregation
    const c = {pm2:0,pa2:0,pm3:0,pa3:0,ftm:0,fta:0,orb:0,drb:0,ast:0,stl:0,blk:0,tov:0,pf:0};
    for (const e of oppEvts) {
      if (e.type==='2PM'){c.pm2++;c.pa2++;} else if (e.type==='2PA'){c.pa2++;}
      else if (e.type==='3PM'){c.pm3++;c.pa3++;} else if (e.type==='3PA'){c.pa3++;}
      else if (e.type==='FTM'){c.ftm++;c.fta++;} else if (e.type==='FTA'){c.fta++;}
      else if (e.type==='ORB')c.orb++; else if (e.type==='DRB')c.drb++;
      else if (e.type==='AST')c.ast++; else if (e.type==='STL')c.stl++;
      else if (e.type==='BLK')c.blk++; else if (e.type==='TOV')c.tov++;
      else if (e.type==='PF')c.pf++;
    }
    const stored = match.opp_stats || null;
    const hasData = !!stored || oppEvts.length > 0;
    const val = k => !hasData ? '' : (stored && stored[k] !== undefined ? stored[k] : c[k]);
    const cells = MS_COLS.map(col => {
      if (col.type === 'min') return `<td class="px-0.5 py-0.5 text-center text-slate-400">—</td>`;
      if (col.type === 'calc') {
        const color = col.key === 'pts' ? 'text-rose-400' : 'text-slate-100';
        return `<td class="px-0.5 py-0.5 text-center"><div class="font-bold text-[13px] tabular-nums ${color} min-w-[30px]" id="opp-${col.key}-display"></div></td>`;
      }
      return `<td class="px-0.5 py-0.5"><input type="number" inputmode="numeric" min="0" max="${col.max}" value="${val(col.key)}"
        class="opp-input w-[38px] ${MS_OPP_STYLE}" data-field="${col.key}" id="opp-${col.key}" oninput="onOppInputChange()"></td>`;
    }).join('');
    return `<tr>
      <td colspan="2" class="px-2 py-1.5 font-bold text-rose-400">${match.opponent} (Opponent)</td>
      ${cells}
    </tr>`;
  }

  const hasExistingManual = existingEvents.some(e => e.source === 'manual');
  const warningHtml = valid.length > 0 && !hasExistingManual
    ? `<div class="px-3 py-2 bg-amber-court/10 border border-amber-court/30 rounded-md text-xs text-amber-300 mb-2.5 flex items-center gap-2">
        ${iconAlert(14)}
        <span>This match already has <strong>${valid.length} live events</strong>. Saving manual stats will replace them.</span>
       </div>` : '';

  const tableHead = msTableHead();

  const scoreBar = `
    <div class="flex items-center gap-2.5 mb-2.5 p-2.5 bg-elevated border border-subtle rounded-lg flex-wrap">
      <span class="font-semibold text-[13px] text-slate-400">Final Score:</span>
      <span class="text-brand-light font-bold">Home</span>
      <input type="number" id="ms-home-score" min="0" max="999" value="${match.home_score ?? ''}"
        oninput="validateManualStats()"
        class="w-[55px] text-center bg-surface border border-subtle rounded-md p-1.5 text-slate-100 text-[15px] font-bold tabular-nums focus:outline-none focus:border-brand">
      <span class="text-slate-400">—</span>
      <input type="number" id="ms-away-score" min="0" max="999" value="${match.away_score ?? ''}"
        oninput="validateManualStats()"
        class="w-[55px] text-center bg-surface border border-rose-500/40 rounded-md p-1.5 text-slate-100 text-[15px] font-bold tabular-nums focus:outline-none focus:border-rose-400">
      <span class="text-rose-400 font-bold">${match.opponent}</span>
    </div>`;

  // Tabs
  const tabContent = `
    <div class="flex gap-1 border-b border-border-subtle mb-0 overflow-x-auto" role="tablist">
      <button type="button" class="inline-flex items-center gap-1.5 cursor-pointer border-b-2 px-4 py-2.5 text-[13px] whitespace-nowrap transition-colors border-brand font-semibold text-brand-light" id="tab-home" role="tab" aria-selected="true" onclick="switchStatsTab('home')">${iconHome(14)} Home Team</button>
      <button type="button" class="inline-flex items-center gap-1.5 cursor-pointer border-b-2 px-4 py-2.5 text-[13px] whitespace-nowrap transition-colors border-transparent font-medium text-slate-400 hover:text-slate-100" id="tab-opp" role="tab" aria-selected="false" onclick="switchStatsTab('opp')">${iconZap(14)} ${match.opponent} (Opponent)</button>
    </div>

    <!-- HOME PLAYERS TAB -->
    <div id="ms-tab-home" class="overflow-x-auto max-h-[52vh] overflow-y-auto mt-0">
      <table class="w-full border-collapse text-xs">
        ${tableHead}
        <tbody id="ms-player-tbody">
          ${activePlayers.map(p => homePlayerRow(p)).join('')}
        </tbody>
      </table>
    </div>

    <!-- OPPONENT STATS TAB -->
    <div id="ms-tab-opp" class="hidden overflow-x-auto max-h-[52vh] overflow-y-auto">
      <div class="pt-2 pb-1.5 text-xs text-slate-400">
        Enter <strong class="text-rose-400">${match.opponent}</strong> opponent team stats (aggregate, not per player).
      </div>
      <table class="w-full border-collapse text-xs">
        ${tableHead}
        <tbody>${oppRow()}</tbody>
      </table>
    </div>

    <div class="mt-2.5 px-3 py-2 bg-elevated border border-subtle rounded-lg flex items-center justify-between">
      <div class="text-xs text-slate-400">Total home player points:</div>
      <div id="ms-total-pts" class="text-lg font-bold text-brand-light tabular-nums">0</div>
    </div>
    <div id="ms-validation-msg" class="text-[11px] text-amber-court mt-1.5 min-h-[14px]"></div>`;

  const root = document.getElementById('modal-root');
  root.innerHTML = `
  <div class="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/85 p-4" onclick="if(event.target===this)closeModal()">
    <div class="relative w-[1040px] max-w-[98vw] max-h-[88vh] overflow-y-auto rounded-[14px] border border-slate-700 bg-surface p-6 text-slate-100 shadow-2xl" role="dialog" aria-modal="true">
      <div class="mb-5 flex items-center justify-between gap-3">
        <div class="inline-flex items-center gap-2 text-base font-bold text-slate-100">${iconEdit(16)} Manual Stats Input: vs ${match.opponent}</div>
        <button type="button" class="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-slate-400 transition-colors hover:bg-elevated hover:text-slate-100" onclick="closeModal()" aria-label="Close">${iconX(14)}</button>
      </div>
      <div id="modal-body">
        ${warningHtml}
        <div class="text-xs text-slate-400 mb-2">
          ${match.date ? match.date.split('T')[0] : '—'} · ${match.competition||'—'} · ${match.venue||''}
        </div>
        ${scoreBar}
        ${tabContent}
      </div>
      <div class="mt-5 flex items-center justify-end gap-2 border-t border-border-subtle pt-4">
        ${uiButton({ label: 'Cancel', variant: 'secondary', onclick: 'closeModal()' })}
        ${uiButton({ label: '+ Add Player', variant: 'secondary', onclick: 'addPlayerToManualStats()' })}
        ${uiButton({ label: 'Save Stats', icon: iconSave(14), variant: 'primary', onclick: `saveManualStats('${matchId}')` })}
      </div>
    </div>
  </div>`;

  window._manualStatsCtx = { matchId, activePlayers };
  bindModalEscape();
  for (const p of activePlayers) onManualInputChange(p.id);
  updateManualTotalPts();
  onOppInputChange();
}

function switchStatsTab(tab) {
  document.getElementById('ms-tab-home').classList.toggle('hidden', tab !== 'home');
  document.getElementById('ms-tab-opp').classList.toggle('hidden', tab !== 'opp');
  for (const key of ['home', 'opp']) {
    const btn = document.getElementById(`tab-${key}`);
    const isActive = tab === key;
    btn.setAttribute('aria-selected', String(isActive));
    btn.classList.toggle('border-brand', isActive);
    btn.classList.toggle('font-semibold', isActive);
    btn.classList.toggle('text-brand-light', isActive);
    btn.classList.toggle('border-transparent', !isActive);
    btn.classList.toggle('font-medium', !isActive);
    btn.classList.toggle('text-slate-400', !isActive);
  }
}

function onOppInputChange() {
  const raw = (f) => document.getElementById(`opp-${f}`)?.value ?? '';
  const get = (f) => parseInt(raw(f)) || 0;
  const any = (...fs) => fs.some(f => String(raw(f)).trim() !== '');
  const ptsEl = document.getElementById('opp-pts-display');
  const rebEl = document.getElementById('opp-reb-display');
  if (ptsEl) ptsEl.textContent = any('pm2','pm3','ftm') ? get('pm2')*2 + get('pm3')*3 + get('ftm') : '';
  if (rebEl) rebEl.textContent = any('orb','drb') ? get('orb') + get('drb') : '';
  validateManualStats();
}

// Auto-update PTS / REB while typing (blank if no input yet)
function onManualInputChange(pid) {
  const raw = (f) => document.getElementById(`ms-${pid}-${f}`)?.value ?? '';
  const get = (f) => parseInt(raw(f)) || 0;
  const any = (...fs) => fs.some(f => String(raw(f)).trim() !== '');
  const ptsEl = document.getElementById(`ms-pts-${pid}`);
  const rebEl = document.getElementById(`ms-reb-${pid}`);
  if (ptsEl) ptsEl.textContent = any('pm2','pm3','ftm') ? get('pm2')*2 + get('pm3')*3 + get('ftm') : '';
  if (rebEl) rebEl.textContent = any('orb','drb') ? get('orb') + get('drb') : '';
  updateManualTotalPts();
  validateManualStats();
}

function updateManualTotalPts() {
  const ctx = window._manualStatsCtx;
  if (!ctx) return;
  let total = 0;
  for (const p of ctx.activePlayers) {
    const check = document.querySelector(`.ms-play-check[data-pid="${p.id}"]`);
    if (!check?.checked) continue;
    const get = (f) => parseInt(document.getElementById(`ms-${p.id}-${f}`)?.value) || 0;
    total += get('pm2') * 2 + get('pm3') * 3 + get('ftm');
  }
  const el = document.getElementById('ms-total-pts');
  if (el) el.textContent = total;
}

function validateManualStats() {
  const ctx = window._manualStatsCtx;
  if (!ctx) return;
  const msgs = [];
  for (const p of ctx.activePlayers) {
    const check = document.querySelector(`.ms-play-check[data-pid="${p.id}"]`);
    if (!check?.checked) continue;
    const get = (f) => parseInt(document.getElementById(`ms-${p.id}-${f}`)?.value) || 0;
    const pm2=get('pm2'), pa2=get('pa2'), pm3=get('pm3'), pa3=get('pa3'), ftm=get('ftm'), fta=get('fta');
    if (pm2 > pa2) msgs.push(`${p.name}: 2PM>2PA`);
    if (pm3 > pa3) msgs.push(`${p.name}: 3PM>3PA`);
    if (ftm > fta) msgs.push(`${p.name}: FTM>FTA`);
  }
  // Opponent validation
  const getO = (f) => parseInt(document.getElementById(`opp-${f}`)?.value) || 0;
  if (getO('pm2') > getO('pa2')) msgs.push(`Opponent: 2PM>2PA`);
  if (getO('pm3') > getO('pa3')) msgs.push(`Opponent: 3PM>3PA`);
  if (getO('ftm') > getO('fta')) msgs.push(`Opponent: FTM>FTA`);

  // Score vs computed total check
  const homeScore = parseInt(document.getElementById('ms-home-score')?.value);
  const totalPts  = parseInt(document.getElementById('ms-total-pts')?.textContent) || 0;
  if (!isNaN(homeScore) && homeScore !== totalPts)
    msgs.push(`Home score (${homeScore}) ≠ total player points (${totalPts})`);

  const awayScore = parseInt(document.getElementById('ms-away-score')?.value);
  const oppPts    = getO('pm2')*2 + getO('pm3')*3 + getO('ftm');
  if (!isNaN(awayScore) && awayScore !== 0 && oppPts !== 0 && awayScore !== oppPts)
    msgs.push(`Opponent score (${awayScore}) ≠ total opponent stats points (${oppPts})`);

  const msgEl = document.getElementById('ms-validation-msg');
  if (msgEl) {
    msgEl.innerHTML = msgs.length
      ? `<span class="inline-flex items-center gap-1">${iconAlert(12)} ${msgs.join(' · ')}</span>`
      : '';
  }
}

function toggleManualRow(pid, checked) {
  // Disable inputs for players not in game
  const inputs = document.querySelectorAll(`input.ms-input[data-pid="${pid}"]`);
  inputs.forEach(inp => {
    inp.disabled = !checked;
    inp.classList.toggle('opacity-30', !checked);
  });
  updateManualTotalPts();
  validateManualStats();
}

// Allow adding inactive/extra players not in the default list
async function addPlayerToManualStats() {
  const ctx = window._manualStatsCtx;
  if (!ctx) return;
  const allPlayers = await txGetAll('players');
  const listedIds = ctx.activePlayers.map(p => p.id);
  const unlisted = allPlayers.filter(p => !listedIds.includes(p.id));
  if (!unlisted.length) { toast('All players are already listed', 'info'); return; }
  const opts = unlisted.map(p => `<option value="${p.id}">#${p.number ?? '?'} ${p.name} (${p.status})</option>`).join('');
  const html = `<select id="add-player-sel" class="${UI_FIELD_CLS}">${opts}</select>`;
  const root2 = document.createElement('div');
  root2.id = 'mini-modal-overlay';
  root2.className = 'fixed inset-0 bg-black/60 flex items-center justify-center z-[2000]';
  root2.innerHTML = `<div class="relative w-full max-w-[360px] max-h-[88vh] overflow-y-auto rounded-[14px] border border-slate-700 bg-surface p-6 text-slate-100 shadow-2xl" role="dialog" aria-modal="true">
    <div class="mb-5 flex items-center justify-between gap-3"><div class="text-base font-bold text-slate-100">Add Player</div></div>
    <div class="py-2">${html}</div>
    <div class="mt-5 flex items-center justify-end gap-2 border-t border-border-subtle pt-4">
      ${uiButton({ label: 'Cancel', variant: 'secondary', onclick: "document.getElementById('mini-modal-overlay').remove()" })}
      ${uiButton({ label: 'Add', variant: 'primary', onclick: 'confirmAddExtraPlayer()' })}
    </div>
  </div>`;
  document.body.appendChild(root2);
  window._addPlayerCallback = async () => {
    const pid = document.getElementById('add-player-sel').value;
    const player = allPlayers.find(p => p.id === pid);
    if (!player) return;
    ctx.activePlayers.push(player);
    // Inject row into table
    const tbody = document.getElementById('ms-player-tbody');
    if (tbody) {
      tbody.insertAdjacentHTML('beforeend', msPlayerRowHtml(player, {}, false, true));
      onManualInputChange(pid);
    }
    document.getElementById('mini-modal-overlay').remove();
    toast(`${player.name} added`, 'success');
  };
}

function confirmAddExtraPlayer() {
  if (window._addPlayerCallback) window._addPlayerCallback();
}

async function saveManualStats(matchId) {
  const ctx = window._manualStatsCtx;
  if (!ctx) return;

  // Collect played players
  const playedIds = [];
  for (const p of ctx.activePlayers) {
    const check = document.querySelector(`.ms-play-check[data-pid="${p.id}"]`);
    if (check?.checked) playedIds.push(p.id);
  }
  if (!playedIds.length) { toast('Select at least 1 player who played', 'error'); return; }

  // Hard validation
  const errors = [];
  for (const pid of playedIds) {
    const get = (f) => parseInt(document.getElementById(`ms-${pid}-${f}`)?.value) || 0;
    const p = ctx.activePlayers.find(pl => pl.id === pid);
    if (get('pm2') > get('pa2')) errors.push(`${p?.name}: 2PM>2PA`);
    if (get('pm3') > get('pa3')) errors.push(`${p?.name}: 3PM>3PA`);
    if (get('ftm') > get('fta')) errors.push(`${p?.name}: FTM>FTA`);
  }
  const getO = (f) => parseInt(document.getElementById(`opp-${f}`)?.value) || 0;
  if (getO('pm2') > getO('pa2')) errors.push('Opponent: 2PM>2PA');
  if (getO('pm3') > getO('pa3')) errors.push('Opponent: 3PM>3PA');
  if (getO('ftm') > getO('fta')) errors.push('Opponent: FTM>FTA');
  if (errors.length) { toast('Fix validation errors: ' + errors.slice(0,3).join(' | '), 'error'); return; }

  const homeScore = parseInt(document.getElementById('ms-home-score')?.value);
  const awayScore = parseInt(document.getElementById('ms-away-score')?.value);

  if (!confirm(`Save manual stats for ${playedIds.length} players?\n\nExisting events will be replaced with manual data.\n\nContinue?`)) return;

  const createdAt = now();

  // 1. Per-player home stats from the manual input form. These go straight
  //    into player_match_stats; game_events is no longer written.
  const statsPerPlayer = {};

  for (const pid of playedIds) {
    const get = (f) => parseInt(document.getElementById(`ms-${pid}-${f}`)?.value) || 0;
    const pm2=get('pm2'),pa2=get('pa2'),pm3=get('pm3'),pa3=get('pa3'),ftm=get('ftm'),fta=get('fta');
    const minutes = parseMinutes(document.getElementById(`ms-${pid}-min`)?.value);  // null when empty
    statsPerPlayer[pid] = { pm2,pa2,pm3,pa3,ftm,fta,
      orb:get('orb'),drb:get('drb'),ast:get('ast'),stl:get('stl'),blk:get('blk'),tov:get('tov'),pf:get('pf'),
      minutes, pts: pm2*2+pm3*3+ftm };
  }

  // 2. Opponent totals are stored as a single aggregate on the match.
  const oppPm2=getO('pm2'),oppPa2=getO('pa2'),oppPm3=getO('pm3'),oppPa3=getO('pa3');
  const oppFtm=getO('ftm'),oppFta=getO('fta');
  const oppStats = {
    pts: oppPm2*2 + oppPm3*3 + oppFtm,
    pm2: oppPm2, pa2: oppPa2, pm3: oppPm3, pa3: oppPa3,
    fgm: oppPm2 + oppPm3, fga: oppPa2 + oppPa3,
    ftm: oppFtm, fta: oppFta,
    orb: getO('orb'), drb: getO('drb'), trb: getO('orb') + getO('drb'),
    ast: getO('ast'), stl: getO('stl'), blk: getO('blk'), tov: getO('tov'), pf: getO('pf'),
  };

  // 3. Save player_match_stats (including MIN)
  const existingPMS = await txGetAll('player_match_stats', 'match_id', matchId);
  await txMultiDelete('player_match_stats', existingPMS.map(s => s.id));
  const newPMS = Object.entries(statsPerPlayer).map(([pid, s]) => ({
    id: uuid(), match_id: matchId, player_id: pid, minutes: s.minutes,
    pts: s.pts, pm2: s.pm2, pa2: s.pa2, pm3: s.pm3, pa3: s.pa3, ftm: s.ftm, fta: s.fta,
    orb: s.orb, drb: s.drb, ast: s.ast, stl: s.stl, blk: s.blk, tov: s.tov, pf: s.pf,
    created_at: createdAt,
  }));
  await txMultiPut('player_match_stats', newPMS);

  // 4. Update roster
  const existingRoster = await txGetAll('match_rosters', 'match_id', matchId);
  await txMultiDelete('match_rosters', existingRoster.map(r => r.id));
  const newRoster = playedIds.map(pid => ({
    id: uuid(), match_id: matchId, player_id: pid, created_at: createdAt,
  }));
  await txMultiPut('match_rosters', newRoster);

  // 5. Update match: status, scores, opp_stats
  const matchRec = await txGet('matches', matchId);
  const calcHome = Object.values(statsPerPlayer).reduce((a, s) => a + s.pts, 0);
  matchRec.status     = 'completed';
  matchRec.home_score = isNaN(homeScore) ? calcHome : homeScore;
  matchRec.away_score = isNaN(awayScore) ? oppStats.pts : awayScore;
  matchRec.opp_stats  = oppStats;
  matchRec.updated_at = createdAt;
  await txPut('matches', matchRec);

  await audit('match', matchId, 'manual_stats_input', {
    players: playedIds.length,
    home_score: matchRec.home_score, away_score: matchRec.away_score,
  });

  toast(`Saved stats for ${playedIds.length} players + opponent totals.`, 'success');
  closeModal();

  await openBoxScore(matchId);
}


Object.assign(window, {
  MS_COLS,
  parseMinutes,
  fmtMinutes,
  normalizeMinInput,
  MS_INPUT_STYLE,
  MS_OPP_STYLE,
  msTableHead,
  msPlayerRowHtml,
  showManualStatsModal,
  switchStatsTab,
  onOppInputChange,
  onManualInputChange,
  updateManualTotalPts,
  validateManualStats,
  toggleManualRow,
  addPlayerToManualStats,
  confirmAddExtraPlayer,
  saveManualStats,
});
export { showManualStatsModal };
