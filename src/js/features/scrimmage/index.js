import { state } from '../../shared/config/state.js';
import {
  iconAlert,
  iconCheck,
  iconCourt,
  iconEdit,
  iconPlus,
  iconReset,
  iconSave,
  iconStats,
  iconTarget,
  iconTrash,
  iconTrophy,
} from '../../shared/ui/icons.js';
import {
  UI_FIELD_CLS,
  UI_FORM_GROUP_CLS,
  UI_FORM_ROW_CLS,
  UI_LABEL_CLS,
  closeModal,
  escapeHtml,
  showModal,
  toast,
  uiButton,
} from '../../shared/ui/ui.js';
import { buildHexHeatmapMarkup, buildZoneBreakdownHtml } from '../stats/shot-heatmap.js';
import {
  aggregateScrimmagePlayers,
  buildTeamEvaluation,
  buildTop3Rankings,
  filterScrimmageMatches,
  getCombinedScrimmageShots,
  getScrimmageShots,
  normalizeScrimmageStatRow,
  saveScrimmageShots,
  sumScrimmageStats,
} from './data.js';

// ============================================================
// SCRIMMAGE PAGE (#scrimmage)
// Tabs: Box Score & Shooting Chart | Team Evaluation | Top 3 Performance
// ============================================================

const _scrimRuntime = {
  shotViewMode: 'dots', // 'dots' | 'heatmap'
  shotResult: 'made',   // 'made' | 'missed'
  shotTeam: 'home',     // 'home' | 'away'
  shotQuarter: 1,
  shotPlayer: '',
  showZonePct: true,
};

function _tabBtnCls(active) {
  return `inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap border-b-2 px-4 py-2.5 text-[13px] transition-colors ${active
    ? 'border-brand font-semibold text-brand-light'
    : 'border-transparent font-medium text-slate-400 hover:text-slate-100'}`;
}

function _fmtNum(val, digits = 1) {
  return val == null || !Number.isFinite(val) ? '—' : val.toFixed(digits);
}

async function setScrimmageTab(tab) {
  state.scrimmageTab = ['boxscore', 'evaluation', 'top3'].includes(tab) ? tab : 'boxscore';
  await renderScrimmagePage();
}

async function setScrimmageMatch(matchId) {
  state.scrimmageMatchId = matchId || '';
  await renderScrimmagePage();
}

async function setScrimmageMetric(metric) {
  state.scrimmageMetric = metric === 'average' ? 'average' : 'total';
  await renderScrimmagePage();
}

async function showNewScrimmageModal() {
  const teamName = await getSetting('team_name', 'My Team');
  showModal('New Scrimmage Session', `
    <div class="${UI_FORM_ROW_CLS}">
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Date &amp; Time</label>
        <input class="${UI_FIELD_CLS}" id="scr-date" type="datetime-local" value="${new Date().toISOString().slice(0, 16)}"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Opponent / Unit *</label>
        <input class="${UI_FIELD_CLS}" id="scr-opp" placeholder="e.g. Squad B / Visiting Club"></div>
    </div>
    <div class="${UI_FORM_ROW_CLS}">
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Venue</label>
        <input class="${UI_FIELD_CLS}" id="scr-venue" placeholder="Gym / court name"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Label / Group</label>
        <input class="${UI_FIELD_CLS}" id="scr-comp" value="Scrimmage" placeholder="e.g. Pre-Season Scrimmage"></div>
    </div>
    <div class="${UI_FORM_ROW_CLS}">
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Our Score (${escapeHtml(teamName)})</label>
        <input class="${UI_FIELD_CLS}" id="scr-hscore" type="number" min="0" value="0"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Opponent Score</label>
        <input class="${UI_FIELD_CLS}" id="scr-ascore" type="number" min="0" value="0"></div>
    </div>
    <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Notes / Focus</label>
      <textarea class="${UI_FIELD_CLS} min-h-[76px] resize-y" id="scr-notes" placeholder="e.g. Full-court press, transition offense, spacing"></textarea></div>
  `, async () => {
    const opponent = document.getElementById('scr-opp')?.value.trim();
    if (!opponent) {
      toast('Opponent or unit name is required', 'error');
      return false;
    }
    const obj = {
      id: uuid(),
      date: document.getElementById('scr-date')?.value || now(),
      home_team: teamName,
      opponent,
      competition: document.getElementById('scr-comp')?.value.trim() || 'Scrimmage',
      venue: document.getElementById('scr-venue')?.value.trim() || null,
      category: 'scrimmage',
      quarter_duration: 10,
      status: 'completed',
      home_score: parseInt(document.getElementById('scr-hscore')?.value, 10) || 0,
      away_score: parseInt(document.getElementById('scr-ascore')?.value, 10) || 0,
      notes: document.getElementById('scr-notes')?.value.trim() || '',
      created_at: now(),
      updated_at: now(),
    };
    await txPut('matches', obj);
    state.scrimmageMatchId = obj.id;
    toast('Scrimmage session created', 'success');
    closeModal();
    await renderScrimmagePage();
  });
}

async function showScrimmagePlayerStatModal(matchId, playerId = null) {
  if (!matchId) {
    toast('Select a specific scrimmage session first', 'info');
    return;
  }
  const [players, existingStats] = await Promise.all([
    txGetAll('players'),
    txGetAll('player_match_stats', 'match_id', matchId),
  ]);
  players.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  const existing = playerId ? existingStats.find(s => s.player_id === playerId) : null;
  const n = normalizeScrimmageStatRow(existing || {});

  showModal(existing ? 'Edit Player Scrimmage Stats' : 'Add Player Stats', `
    <div class="${UI_FORM_GROUP_CLS}">
      <label class="${UI_LABEL_CLS}">Player *</label>
      <select class="${UI_FIELD_CLS}" id="scr-st-player" ${existing ? 'disabled' : ''}>
        <option value="">Select player…</option>
        ${players.map(p => `<option value="${p.id}" ${p.id === playerId ? 'selected' : ''}>${p.number ? `#${escapeHtml(p.number)} ` : ''}${escapeHtml(p.name)}</option>`).join('')}
      </select>
    </div>
    <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">2PM</label><input class="${UI_FIELD_CLS}" id="scr-pm2" type="number" min="0" value="${n.pm2}"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">2PA</label><input class="${UI_FIELD_CLS}" id="scr-pa2" type="number" min="0" value="${n.pa2}"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">3PM</label><input class="${UI_FIELD_CLS}" id="scr-pm3" type="number" min="0" value="${n.pm3}"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">3PA</label><input class="${UI_FIELD_CLS}" id="scr-pa3" type="number" min="0" value="${n.pa3}"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">FTM</label><input class="${UI_FIELD_CLS}" id="scr-ftm" type="number" min="0" value="${n.ftm}"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">FTA</label><input class="${UI_FIELD_CLS}" id="scr-fta" type="number" min="0" value="${n.fta}"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">ORB</label><input class="${UI_FIELD_CLS}" id="scr-orb" type="number" min="0" value="${n.orb}"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">DRB</label><input class="${UI_FIELD_CLS}" id="scr-drb" type="number" min="0" value="${n.drb}"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">AST</label><input class="${UI_FIELD_CLS}" id="scr-ast" type="number" min="0" value="${n.ast}"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">STL</label><input class="${UI_FIELD_CLS}" id="scr-stl" type="number" min="0" value="${n.stl}"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">BLK</label><input class="${UI_FIELD_CLS}" id="scr-blk" type="number" min="0" value="${n.blk}"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">TOV</label><input class="${UI_FIELD_CLS}" id="scr-tov" type="number" min="0" value="${n.tov}"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">PF</label><input class="${UI_FIELD_CLS}" id="scr-pf" type="number" min="0" value="${n.pf}"></div>
    </div>
  `, async () => {
    const pid = existing ? playerId : document.getElementById('scr-st-player')?.value;
    if (!pid) {
      toast('Select a player first', 'error');
      return false;
    }
    const val = id => Math.max(0, parseInt(document.getElementById(id)?.value, 10) || 0);
    const pm2 = val('scr-pm2');
    const pa2 = Math.max(pm2, val('scr-pa2'));
    const pm3 = val('scr-pm3');
    const pa3 = Math.max(pm3, val('scr-pa3'));
    const ftm = val('scr-ftm');
    const fta = Math.max(ftm, val('scr-fta'));
    const orb = val('scr-orb');
    const drb = val('scr-drb');
    const pts = pm2 * 2 + pm3 * 3 + ftm;

    const matchExisting = existing || existingStats.find(s => s.player_id === pid);
    const row = {
      id: matchExisting?.id || uuid(),
      match_id: matchId,
      player_id: pid,
      minutes: matchExisting?.minutes ?? null,
      pts,
      pm2,
      pa2,
      pm3,
      pa3,
      ftm,
      fta,
      orb,
      drb,
      trb: orb + drb,
      ast: val('scr-ast'),
      stl: val('scr-stl'),
      blk: val('scr-blk'),
      tov: val('scr-tov'),
      pf: val('scr-pf'),
      created_at: matchExisting?.created_at || now(),
      updated_at: now(),
    };
    await txPut('player_match_stats', row);
    toast('Player stats saved', 'success');
    closeModal();
    await renderScrimmagePage();
  });
}

async function saveScrimmageEvalNotes(matchId) {
  if (!matchId) return;
  const notes = document.getElementById('scr-eval-notes')?.value || '';
  const m = await txGet('matches', matchId);
  if (!m) return;
  m.notes = notes;
  m.updated_at = now();
  await txPut('matches', m);
  toast('Evaluation notes saved', 'success');
}

async function handleScrimmageCourtClick(evt) {
  const matchId = state.scrimmageMatchId;
  if (!matchId) {
    toast('Select a specific scrimmage session to log shots', 'info');
    return;
  }
  const svg = evt.currentTarget;
  const rect = svg.getBoundingClientRect();
  const left = Math.max(0, Math.min(100, ((evt.clientX - rect.left) / Math.max(rect.width, 1)) * 100));
  const top = Math.max(0, Math.min(100, ((evt.clientY - rect.top) / Math.max(rect.height, 1)) * 100));
  const shots = getScrimmageShots(matchId);
  shots.push({
    id: `ss_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    left: Number(left.toFixed(2)),
    top: Number(top.toFixed(2)),
    made: _scrimRuntime.shotResult === 'made',
    team: _scrimRuntime.shotTeam,
    period: _scrimRuntime.shotQuarter,
    playerName: _scrimRuntime.shotPlayer || '',
  });
  saveScrimmageShots(matchId, shots);
  await renderScrimmagePage();
}

async function undoScrimmageShot() {
  const matchId = state.scrimmageMatchId;
  if (!matchId) return;
  const shots = getScrimmageShots(matchId);
  if (!shots.length) return;
  shots.pop();
  saveScrimmageShots(matchId, shots);
  await renderScrimmagePage();
}

async function clearScrimmageShots() {
  const matchId = state.scrimmageMatchId;
  if (!matchId) return;
  saveScrimmageShots(matchId, []);
  toast('Scrimmage shots cleared', 'info');
  await renderScrimmagePage();
}

async function setScrimShotMode(mode) {
  _scrimRuntime.shotViewMode = mode === 'heatmap' ? 'heatmap' : 'dots';
  await renderScrimmagePage();
}

function _renderShotChartCard(shots, players, activeMatch) {
  const made = shots.filter(s => s.made).length;
  const total = shots.length;
  const fgPct = total > 0 ? `${((made / total) * 100).toFixed(1)}%` : '—';

  const modeBtn = (active) =>
    `inline-flex cursor-pointer items-center rounded-md px-2.5 py-1 text-xs font-semibold transition ${active
      ? 'bg-brand text-white'
      : 'bg-elevated text-slate-300 hover:bg-card hover:text-white'}`;

  const dotsMarkup = shots.map(s => {
    const isHome = s.team !== 'away';
    const color = isHome
      ? (s.made ? '#10b981' : '#ef4444')
      : (s.made ? '#3b82f6' : '#f59e0b');
    const tip = `${isHome ? 'Our Team' : 'Opponent'} · Q${s.period || 1} · ${s.made ? 'Made' : 'Missed'}${s.playerName ? ` · ${s.playerName}` : ''}`;
    return `<span title="${escapeHtml(tip)}" style="position:absolute;left:${s.left}%;top:${s.top}%;transform:translate(-50%,-50%);width:12px;height:12px;border-radius:9999px;background:${color};border:2px solid #0f1115;pointer-events:auto"></span>`;
  }).join('');

  return `
  <section class="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
    <div class="mb-3 flex flex-wrap items-center justify-between gap-2.5">
      <div class="flex items-center gap-2">
        <span class="inline-flex items-center gap-2 text-sm font-extrabold text-white">${iconTarget(16)} Shooting Chart</span>
        <span class="rounded-md border border-border-subtle bg-elevated px-2 py-0.5 text-xs font-mono text-slate-300">${made}/${total} (${fgPct})</span>
      </div>
      <div class="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-elevated p-1">
        <button type="button" class="${modeBtn(_scrimRuntime.shotViewMode === 'dots')}" onclick="setScrimShotMode('dots')">Dots · Full Court</button>
        <button type="button" class="${modeBtn(_scrimRuntime.shotViewMode === 'heatmap')}" onclick="setScrimShotMode('heatmap')">Heatmap · Half Court</button>
      </div>
    </div>

    ${activeMatch ? `
    <div class="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-border-subtle bg-elevated/60 p-2.5">
      <span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase mr-1">Log Shot</span>
      <select class="${UI_FIELD_CLS} !w-auto h-8 text-xs" onchange="window._scrimRuntime.shotTeam=this.value">
        <option value="home" ${_scrimRuntime.shotTeam === 'home' ? 'selected' : ''}>Our Team</option>
        <option value="away" ${_scrimRuntime.shotTeam === 'away' ? 'selected' : ''}>Opponent</option>
      </select>
      <select class="${UI_FIELD_CLS} !w-auto h-8 text-xs" onchange="window._scrimRuntime.shotResult=this.value">
        <option value="made" ${_scrimRuntime.shotResult === 'made' ? 'selected' : ''}>Made</option>
        <option value="missed" ${_scrimRuntime.shotResult === 'missed' ? 'selected' : ''}>Missed</option>
      </select>
      <select class="${UI_FIELD_CLS} !w-auto h-8 text-xs" onchange="window._scrimRuntime.shotQuarter=Number(this.value)||1">
        ${[1, 2, 3, 4].map(q => `<option value="${q}" ${_scrimRuntime.shotQuarter === q ? 'selected' : ''}>Q${q}</option>`).join('')}
      </select>
      <select class="${UI_FIELD_CLS} !w-auto h-8 min-w-[140px] text-xs" onchange="window._scrimRuntime.shotPlayer=this.value">
        <option value="">No Player</option>
        ${players.map(p => `<option value="${escapeHtml(p.name)}" ${_scrimRuntime.shotPlayer === p.name ? 'selected' : ''}>${p.number ? `#${escapeHtml(p.number)} ` : ''}${escapeHtml(p.name)}</option>`).join('')}
      </select>
      <button type="button" class="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-border-subtle bg-card px-2.5 text-xs font-semibold text-slate-200 hover:text-white" onclick="undoScrimmageShot()">${iconReset(12)}<span>Undo</span></button>
      <button type="button" class="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-border-subtle bg-card px-2.5 text-xs font-semibold text-rose-300 hover:text-rose-200" onclick="clearScrimmageShots()">${iconTrash(12)}<span>Clear</span></button>
    </div>` : `<div class="mb-3 text-xs text-slate-400">Select a specific scrimmage session above to click the court and log shots.</div>`}

    ${_scrimRuntime.shotViewMode === 'dots' ? `
      <div class="relative aspect-[28/15] w-full overflow-hidden rounded-xl border border-border-subtle bg-elevated">
        <svg class="block h-full w-full ${activeMatch ? 'cursor-crosshair' : ''}" viewBox="0 0 2800 1500" preserveAspectRatio="xMidYMid meet" onclick="handleScrimmageCourtClick(event)">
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
        <div class="pointer-events-none absolute inset-0">${dotsMarkup}</div>
      </div>
      <div class="mt-2.5 flex flex-wrap items-center justify-center gap-4 text-[11px] text-slate-400">
        <span class="inline-flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-full bg-emerald-500"></span>Our Team Made</span>
        <span class="inline-flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-full bg-red-500"></span>Our Team Missed</span>
        <span class="inline-flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-full bg-blue-500"></span>Opponent Made</span>
        <span class="inline-flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-full bg-amber-court"></span>Opponent Missed</span>
      </div>`
    : (shots.length
      ? `${buildHexHeatmapMarkup(shots, { showZonePct: _scrimRuntime.showZonePct, infoId: 'scr-heatmap-info' })}
         <div id="scr-heatmap-info" class="mt-2 text-center text-xs text-slate-300">Hover or tap a hex zone to inspect shooting splits.</div>
         ${buildZoneBreakdownHtml(shots)}`
      : `<div class="rounded-xl border border-dashed border-border-subtle bg-elevated/40 px-5 py-9 text-center text-xs text-slate-400">Log shots in Dots mode to generate the half-court heatmap.</div>`)}
  </section>`;
}

function _renderBoxScoreAndChartTab(playerRows, teamTotals, shots, players, activeMatch) {
  return `
  <div class="flex flex-col gap-5">
    <section class="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2.5">
        <div class="flex items-center gap-2">
          <span class="inline-flex items-center gap-2 text-sm font-extrabold text-white">${iconStats(16)} Scrimmage Box Score</span>
          <span class="rounded-md border border-border-subtle bg-elevated px-2 py-0.5 text-xs font-mono text-slate-300">${teamTotals.pts} PTS · ${teamTotals.trb} REB · ${teamTotals.ast} AST</span>
        </div>
        ${activeMatch
          ? uiButton({ label: 'Add Player Stats', icon: iconPlus(13), variant: 'primary', size: 'sm', onclick: `showScrimmagePlayerStatModal('${activeMatch.id}')` })
          : `<span class="text-xs text-slate-400">Select a scrimmage above to edit player stats</span>`}
      </div>

      ${playerRows.length === 0
        ? `<div class="rounded-xl border border-dashed border-border-subtle bg-elevated/40 px-5 py-8 text-center text-xs text-slate-400">No player stats recorded for this scrimmage yet.</div>`
        : `<div class="overflow-x-auto rounded-xl border border-border-subtle">
            <table class="w-full border-collapse text-left text-[13px]">
              <thead class="bg-elevated text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                <tr>
                  <th class="px-3 py-2.5">Player</th>
                  <th class="px-2.5 py-2.5 text-right">GP</th>
                  <th class="px-2.5 py-2.5 text-right">PTS</th>
                  <th class="px-2.5 py-2.5 text-right">2PT</th>
                  <th class="px-2.5 py-2.5 text-right">3PT</th>
                  <th class="px-2.5 py-2.5 text-right">FT</th>
                  <th class="px-2.5 py-2.5 text-right">FG%</th>
                  <th class="px-2.5 py-2.5 text-right">REB</th>
                  <th class="px-2.5 py-2.5 text-right">AST</th>
                  <th class="px-2.5 py-2.5 text-right">STL</th>
                  <th class="px-2.5 py-2.5 text-right">BLK</th>
                  <th class="px-2.5 py-2.5 text-right">TO</th>
                  <th class="px-2.5 py-2.5 text-right">PF</th>
                  <th class="px-2.5 py-2.5 text-right">EFF</th>
                  ${activeMatch ? '<th class="px-2.5 py-2.5 text-right">Edit</th>' : ''}
                </tr>
              </thead>
              <tbody class="divide-y divide-border-subtle tabular-nums">
                ${playerRows.map(p => `
                  <tr class="hover:bg-elevated/50">
                    <td class="px-3 py-2.5 font-semibold text-slate-100 whitespace-nowrap">${p.number ? `<span class="mr-1.5 font-mono text-xs text-slate-400">#${escapeHtml(p.number)}</span>` : ''}${escapeHtml(p.name)}</td>
                    <td class="px-2.5 py-2.5 text-right text-slate-400">${p.gp}</td>
                    <td class="px-2.5 py-2.5 text-right font-bold text-emerald-400">${p.pts}</td>
                    <td class="px-2.5 py-2.5 text-right text-slate-300">${p.pm2}/${p.pa2}</td>
                    <td class="px-2.5 py-2.5 text-right text-slate-300">${p.pm3}/${p.pa3}</td>
                    <td class="px-2.5 py-2.5 text-right text-slate-300">${p.ftm}/${p.fta}</td>
                    <td class="px-2.5 py-2.5 text-right text-blue-400">${p.fgPct}</td>
                    <td class="px-2.5 py-2.5 text-right text-slate-200">${p.trb}</td>
                    <td class="px-2.5 py-2.5 text-right text-slate-200">${p.ast}</td>
                    <td class="px-2.5 py-2.5 text-right text-slate-300">${p.stl}</td>
                    <td class="px-2.5 py-2.5 text-right text-slate-300">${p.blk}</td>
                    <td class="px-2.5 py-2.5 text-right text-rose-400">${p.tov}</td>
                    <td class="px-2.5 py-2.5 text-right text-slate-400">${p.pf}</td>
                    <td class="px-2.5 py-2.5 text-right font-semibold text-cyan-400">${p.effTotal}</td>
                    ${activeMatch ? `<td class="px-2.5 py-2.5 text-right"><button type="button" class="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-border-subtle bg-elevated text-slate-300 hover:text-white" title="Edit stats" onclick="showScrimmagePlayerStatModal('${activeMatch.id}', '${p.playerId}')">${iconEdit(12)}</button></td>` : ''}
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>`}
    </section>

    ${_renderShotChartCard(shots, players, activeMatch)}
  </div>`;
}

function _renderEvaluationTab(evalData, teamTotals, shots, activeMatch) {
  const kpi = (label, value, sub, color = 'text-white') => `
    <div class="rounded-xl border border-border-subtle bg-card px-4 py-3.5">
      <div class="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">${label}</div>
      <div class="mt-1.5 font-mono text-2xl font-extrabold tabular-nums ${color}">${value}</div>
      <div class="mt-1 text-xs text-slate-400">${sub}</div>
    </div>`;

  return `
  <div class="flex flex-col gap-5">
    <section class="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
      ${kpi('Record', `${evalData.wins}–${evalData.losses}${evalData.ties ? `–${evalData.ties}` : ''}`, `${evalData.gp} scrimmage${evalData.gp === 1 ? '' : 's'}`, 'text-emerald-400')}
      ${kpi('OFF / DEF RTG', `${_fmtNum(evalData.offRtg)} / ${_fmtNum(evalData.defRtg)}`, `NET: ${evalData.netRtg != null ? `${evalData.netRtg >= 0 ? '+' : ''}${evalData.netRtg.toFixed(1)}` : '—'}`, 'text-brand-light')}
      ${kpi('eFG% / TS%', `${evalData.efgPct != null ? `${evalData.efgPct.toFixed(1)}%` : '—'} / ${evalData.tsPct != null ? `${evalData.tsPct.toFixed(1)}%` : '—'}`, `FG ${evalData.fgPct} · 3PT ${evalData.p3Pct}`, 'text-amber-court')}
      ${kpi('AST/TO · TOV%', `${_fmtNum(evalData.astTo, 2)} · ${evalData.tovPct != null ? `${evalData.tovPct.toFixed(1)}%` : '—'}`, `${teamTotals.ast} AST · ${teamTotals.tov} TOV`, 'text-purple-400')}
    </section>

    <section class="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <div class="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
        <div class="mb-3 text-xs font-extrabold tracking-wider text-slate-200 uppercase">Shooting Splits &amp; Board Work</div>
        <div class="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
          <div class="rounded-lg border border-border-subtle bg-elevated p-3">
            <div class="text-slate-400">2PT</div>
            <div class="mt-1 font-mono text-base font-bold text-slate-100">${evalData.p2Pct}</div>
            <div class="text-slate-400">${teamTotals.pm2}/${teamTotals.pa2}</div>
          </div>
          <div class="rounded-lg border border-border-subtle bg-elevated p-3">
            <div class="text-slate-400">3PT</div>
            <div class="mt-1 font-mono text-base font-bold text-slate-100">${evalData.p3Pct}</div>
            <div class="text-slate-400">${teamTotals.pm3}/${teamTotals.pa3}</div>
          </div>
          <div class="rounded-lg border border-border-subtle bg-elevated p-3">
            <div class="text-slate-400">FT</div>
            <div class="mt-1 font-mono text-base font-bold text-slate-100">${evalData.ftPct}</div>
            <div class="text-slate-400">${teamTotals.ftm}/${teamTotals.fta}</div>
          </div>
          <div class="rounded-lg border border-border-subtle bg-elevated p-3">
            <div class="text-slate-400">Rebounds</div>
            <div class="mt-1 font-mono text-base font-bold text-slate-100">${teamTotals.trb}</div>
            <div class="text-slate-400">${teamTotals.orb} O / ${teamTotals.drb} D</div>
          </div>
          <div class="rounded-lg border border-border-subtle bg-elevated p-3">
            <div class="text-slate-400">Defense</div>
            <div class="mt-1 font-mono text-base font-bold text-slate-100">${teamTotals.stl + teamTotals.blk}</div>
            <div class="text-slate-400">${teamTotals.stl} STL / ${teamTotals.blk} BLK</div>
          </div>
          <div class="rounded-lg border border-border-subtle bg-elevated p-3">
            <div class="text-slate-400">Fouls</div>
            <div class="mt-1 font-mono text-base font-bold text-slate-100">${teamTotals.pf}</div>
            <div class="text-slate-400">Est. Poss: ${_fmtNum(evalData.poss, 1)}</div>
          </div>
        </div>
        ${shots.length ? `<div class="mt-4">${buildZoneBreakdownHtml(shots)}</div>` : ''}
      </div>

      <div class="flex flex-col gap-4 rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
        <div>
          <div class="mb-2.5 text-xs font-extrabold tracking-wider text-slate-200 uppercase">Automated Coaching Takeaways</div>
          ${evalData.insights.length === 0
            ? `<div class="rounded-lg border border-dashed border-border-subtle bg-elevated/40 px-3 py-4 text-xs text-slate-400">Record box score stats to generate automatic team evaluation notes.</div>`
            : `<div class="flex flex-col gap-2">
                ${evalData.insights.map(ins => `
                  <div class="flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${ins.tone === 'positive'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                    : ins.tone === 'warn'
                      ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                      : 'border-border-subtle bg-elevated text-slate-300'}">
                    <span class="mt-0.5 shrink-0">${ins.tone === 'positive' ? iconCheck(13) : iconAlert(13)}</span>
                    <span>${escapeHtml(ins.text)}</span>
                  </div>
                `).join('')}
              </div>`}
        </div>

        ${activeMatch ? `
        <div class="border-t border-border-subtle pt-3">
          <div class="mb-2 flex items-center justify-between">
            <label for="scr-eval-notes" class="text-xs font-extrabold tracking-wider text-slate-200 uppercase">Coach Notes</label>
            <button type="button" class="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md bg-brand px-2.5 text-[11px] font-semibold text-white hover:bg-blue-500" onclick="saveScrimmageEvalNotes('${activeMatch.id}')">${iconSave(12)}<span>Save Notes</span></button>
          </div>
          <textarea id="scr-eval-notes" class="${UI_FIELD_CLS} min-h-[110px] resize-y text-xs" placeholder="Write key takeaways, defensive coverages, rotation notes, and next-practice drills…">${escapeHtml(activeMatch.notes || '')}</textarea>
        </div>` : ''}
      </div>
    </section>
  </div>`;
}

function _renderTop3Tab(playerRows) {
  const mode = state.scrimmageMetric === 'average' ? 'average' : 'total';
  const groups = buildTop3Rankings(playerRows, mode);
  const modeCls = active =>
    `cursor-pointer rounded-md px-3 py-1 text-xs font-semibold transition ${active ? 'bg-brand text-white' : 'text-slate-400 hover:text-white'}`;

  return `
  <section class="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
    <div class="mb-4 flex flex-wrap items-center justify-between gap-2.5">
      <div class="flex items-center gap-2">
        <span class="inline-flex items-center gap-2 text-sm font-extrabold text-white">${iconTrophy(16)} Top 3 Performance</span>
      </div>
      <div class="inline-flex rounded-lg border border-border-subtle bg-elevated p-0.5">
        <button type="button" class="${modeCls(mode === 'total')}" onclick="setScrimmageMetric('total')">Total</button>
        <button type="button" class="${modeCls(mode === 'average')}" onclick="setScrimmageMetric('average')">Per Game</button>
      </div>
    </div>

    ${playerRows.length === 0
      ? `<div class="rounded-xl border border-dashed border-border-subtle bg-elevated/40 px-5 py-10 text-center text-xs text-slate-400">Add player stats in the Box Score tab to rank Top 3 performers.</div>`
      : `<div class="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          ${groups.map(g => `
            <div class="rounded-xl border border-border-subtle bg-card p-4">
              <div class="mb-3 flex items-center justify-between">
                <span class="text-xs font-extrabold tracking-wider uppercase ${g.accent}">${g.label}</span>
                <span class="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">${mode === 'average' ? 'Per Game' : 'Total'}</span>
              </div>
              <div class="flex flex-col gap-2">
                ${g.leaders.length === 0
                  ? `<div class="text-xs text-slate-500">No qualifying data</div>`
                  : g.leaders.map(l => `
                      <div class="flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-elevated px-3 py-2">
                        <div class="flex min-w-0 items-center gap-2">
                          <span class="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold ${l.rank === 1 ? 'bg-amber-500/20 text-amber-court' : 'bg-slate-700/60 text-slate-300'}">${l.rank}</span>
                          <span class="truncate text-xs font-semibold text-slate-100">${escapeHtml(l.name)}</span>
                        </div>
                        <span class="font-mono text-sm font-extrabold tabular-nums ${g.accent}">${l.display}</span>
                      </div>
                    `).join('')}
              </div>
            </div>
          `).join('')}
        </div>`}
  </section>`;
}

export async function renderScrimmagePage() {
  const content = document.getElementById('content');
  if (!content) return;

  const [allMatches, players, pmsList] = await Promise.all([
    txGetAll('matches'),
    txGetAll('players'),
    txGetAll('player_match_stats'),
  ]);

  const scrimMatches = filterScrimmageMatches(allMatches);
  if (state.scrimmageMatchId && !scrimMatches.some(m => m.id === state.scrimmageMatchId)) {
    state.scrimmageMatchId = '';
  }
  const activeMatch = state.scrimmageMatchId
    ? scrimMatches.find(m => m.id === state.scrimmageMatchId) || null
    : null;
  const scopedMatches = activeMatch ? [activeMatch] : scrimMatches;
  const tab = ['boxscore', 'evaluation', 'top3'].includes(state.scrimmageTab) ? state.scrimmageTab : 'boxscore';

  const scopedIds = new Set(scopedMatches.map(m => m.id));
  const scopedStats = pmsList.filter(r => scopedIds.has(r.match_id));
  const teamTotals = sumScrimmageStats(scopedStats);
  const playerRows = aggregateScrimmagePlayers(scopedMatches, pmsList, players);
  const shots = getCombinedScrimmageShots(scrimMatches, state.scrimmageMatchId);
  const evalData = buildTeamEvaluation(scopedMatches, teamTotals);

  const headerHtml = `
  <section class="rounded-xl border border-border-subtle bg-surface p-4 sm:px-5 sm:py-4">
    <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <div class="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">SCRIMMAGE</div>
        <h1 class="mt-0.5 text-lg font-extrabold tracking-tight text-white sm:text-xl">${escapeHtml(activeMatch ? `${activeMatch.home_team || 'Team'} vs ${activeMatch.opponent}` : 'Scrimmage Sessions')}</h1>
        ${activeMatch ? `<div class="mt-1 text-xs text-slate-400">${escapeHtml((activeMatch.date || '').slice(0, 10))} · Score ${activeMatch.home_score ?? 0} – ${activeMatch.away_score ?? 0}${activeMatch.venue ? ` · ${escapeHtml(activeMatch.venue)}` : ''}</div>` : ''}
      </div>
      <div class="flex flex-wrap items-center gap-2">
        ${scrimMatches.length ? `
          <select class="${UI_FIELD_CLS} h-9 !w-auto min-w-[200px] text-xs" onchange="setScrimmageMatch(this.value)">
            <option value="">All Scrimmages (${scrimMatches.length})</option>
            ${scrimMatches.map(m => `<option value="${m.id}" ${state.scrimmageMatchId === m.id ? 'selected' : ''}>${escapeHtml((m.date || '').slice(0, 10))} · vs ${escapeHtml(m.opponent)} (${m.home_score ?? 0}-${m.away_score ?? 0})</option>`).join('')}
          </select>` : ''}
        ${uiButton({ label: 'New Scrimmage', icon: iconPlus(13), variant: 'primary', size: 'sm', onclick: 'showNewScrimmageModal()' })}
      </div>
    </div>

    <div class="mt-3 flex gap-1 overflow-x-auto border-t border-border-subtle pt-1">
      <button type="button" class="${_tabBtnCls(tab === 'boxscore')}" onclick="setScrimmageTab('boxscore')">${iconTarget(13)}<span>Box Score &amp; Shooting Chart</span></button>
      <button type="button" class="${_tabBtnCls(tab === 'evaluation')}" onclick="setScrimmageTab('evaluation')">${iconStats(13)}<span>Team Evaluation</span></button>
      <button type="button" class="${_tabBtnCls(tab === 'top3')}" onclick="setScrimmageTab('top3')">${iconTrophy(13)}<span>Top 3 Performance</span></button>
    </div>
  </section>`;

  if (!scrimMatches.length) {
    content.innerHTML = `<div class="flex flex-col gap-5">
      ${headerHtml}
      <section class="rounded-2xl border border-border-subtle bg-surface px-6 py-12 text-center">
        <div class="mx-auto mb-3 inline-flex h-12 w-12 items-center justify-center rounded-xl border border-border-subtle bg-elevated text-brand-light">${iconCourt(24)}</div>
        <h2 class="m-0 text-base font-extrabold text-white">No Scrimmage Sessions Yet</h2>
        <div class="mx-auto mt-1.5 max-w-[440px] text-xs text-slate-400">Create your first scrimmage session to track Box Score, Shooting Chart, Team Evaluation, and Top 3 Performance.</div>
        <div class="mt-4">${uiButton({ label: 'Create Scrimmage', icon: iconPlus(14), variant: 'primary', onclick: 'showNewScrimmageModal()' })}</div>
      </section>
    </div>`;
    return;
  }

  const bodyHtml = tab === 'evaluation'
    ? _renderEvaluationTab(evalData, teamTotals, shots, activeMatch)
    : tab === 'top3'
      ? _renderTop3Tab(playerRows)
      : _renderBoxScoreAndChartTab(playerRows, teamTotals, shots, players, activeMatch);

  content.innerHTML = `<div class="flex flex-col gap-5">${headerHtml}${bodyHtml}</div>`;
}

if (typeof window !== 'undefined') {
  Object.assign(window, {
    _scrimRuntime,
    renderScrimmagePage,
    setScrimmageTab,
    setScrimmageMatch,
    setScrimmageMetric,
    showNewScrimmageModal,
    showScrimmagePlayerStatModal,
    saveScrimmageEvalNotes,
    handleScrimmageCourtClick,
    undoScrimmageShot,
    clearScrimmageShots,
    setScrimShotMode,
  });
}
