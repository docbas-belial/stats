// ============================================================
// SHOOTING CHART (Multi-Match / Competition / Team / Player)
// ============================================================
async function renderShotChartPage() {
  const content = document.getElementById('content');
  content.innerHTML = '<div class="loading"><div class="spinner"></div> Loading…</div>';

  const matches = await txGetAll('matches');
  const completed = matches.filter(m => m.status === 'completed' || m.status === 'archived' || m.status === 'live');
  completed.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

  const gsEntries = await Promise.all(completed.map(m => getSetting(`gs_match_${m.id}`, null)));

  const allShots = [];
  const compSet = new Set();
  const teamSet = new Set();

  completed.forEach((m, idx) => {
    const gs = gsEntries[idx];
    if (!gs?.shotChart?.length) return;
    const compName = m.competition || '(Tanpa kompetisi)';
    const homeName = m.home_team || gs.homeTeamName || 'Home';
    const awayName = m.opponent || gs.awayTeamName || 'Away';
    compSet.add(compName);
    if (homeName) teamSet.add(homeName);
    if (awayName) teamSet.add(awayName);

    const dateStr = m.date ? m.date.split('T')[0] : '';
    for (const s of gs.shotChart) {
      const teamName = s.side === 'away' ? awayName : homeName;
      const oppName  = s.side === 'away' ? homeName : awayName;
      allShots.push({
        ...s,
        matchId: m.id,
        date: dateStr,
        competition: compName,
        gender: gs.gender || '',
        teamName,
        oppName,
      });
    }
  });

  if (!allShots.length) {
    content.innerHTML = `
    <div class="card">
      <div class="empty-state" style="padding:48px 20px">
        <div class="empty-state-icon">🎯</div>
        <div class="empty-state-title">Belum ada data Shooting Chart</div>
        <div style="font-size:13px;color:var(--text-muted);margin-top:6px">
          Sync pertandingan dari menu <strong>Sync Kompetisi</strong> terlebih dahulu untuk melihat shooting chart.
        </div>
      </div>
    </div>`;
    return;
  }

  window._globalShotChartData = allShots;
  const comps = [...compSet].sort((a, b) => a.localeCompare(b));
  const teams = [...teamSet].sort((a, b) => a.localeCompare(b));

  content.innerHTML = `
  <div class="card">
    <div class="card-header" style="flex-wrap:wrap;gap:10px">
      <span class="card-title">🎯 Shooting Chart</span>
      <div id="gsc-summary-badges" style="display:flex;gap:8px;flex-wrap:wrap;font-size:12px"></div>
    </div>

    <!-- Filter 1: Kompetisi, Tim & Putra/Putri -->
    <div style="display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap;align-items:center">
      <select class="form-select" id="gsc-comp" onchange="onGlobalShotChartScopeChange()" style="width:auto;min-width:210px;font-size:13px">
        <option value="">Semua Kompetisi</option>
        ${comps.map(c => `<option value="${c.replace(/"/g, '&quot;')}">${c}</option>`).join('')}
      </select>
      <select class="form-select" id="gsc-team" onchange="onGlobalShotChartScopeChange()" style="width:auto;min-width:210px;font-size:13px">
        <option value="">Semua Tim / Sekolah / Univ / Club</option>
        ${teams.map(t => `<option value="${t.replace(/"/g, '&quot;')}">${t}</option>`).join('')}
      </select>
      <select class="form-select" id="gsc-gender" onchange="onGlobalShotChartScopeChange()" style="width:auto;min-width:130px;font-size:13px">
        <option value="">Putra & Putri</option>
        <option value="Putra">Putra</option>
        <option value="Putri">Putri</option>
      </select>
    </div>

    <!-- Filter 2: Pemain, Q1-Q4, Made & Missed -->
    <div style="display:flex;gap:8px;margin-bottom:16px;flex-wrap:wrap;align-items:center">
      <select class="form-select" id="gsc-player" onchange="filterGlobalShotChart()" style="width:auto;min-width:200px;font-size:12px">
        <option value="">Semua Pemain</option>
      </select>
      <select class="form-select" id="gsc-period" onchange="filterGlobalShotChart()" style="width:auto;min-width:130px;font-size:12px">
        <option value="">Semua Kuarter</option>
        <option value="1">Q1</option>
        <option value="2">Q2</option>
        <option value="3">Q3</option>
        <option value="4">Q4</option>
        <option value="ot">OT</option>
      </select>
      <select class="form-select" id="gsc-result" onchange="filterGlobalShotChart()" style="width:auto;min-width:135px;font-size:12px">
        <option value="">Made & Missed</option>
        <option value="made">Made Only</option>
        <option value="missed">Missed Only</option>
      </select>
      <button class="btn btn-secondary btn-sm" onclick="resetGlobalShotChartFilters()" style="font-size:12px">✕ Reset</button>
    </div>

    <div class="sc-court-wrap">
      <svg class="sc-court-svg" viewBox="0 0 1000 536" preserveAspectRatio="none">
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
      <div id="gsc-dots-layer"></div>
    </div>

    <div id="gsc-hover-info" style="margin-top:10px;font-size:12px;color:var(--text-secondary);text-align:center;min-height:18px">
      Arahkan kursor atau klik titik tembakan untuk melihat detail.
    </div>
    <div style="display:flex;gap:16px;justify-content:center;margin-top:8px;font-size:11px;color:var(--text-muted);flex-wrap:wrap">
      <span>🟢 Made</span>
      <span>🔴 Missed</span>
    </div>
  </div>`;

  onGlobalShotChartScopeChange();
}

function onGlobalShotChartScopeChange() {
  const allShots = window._globalShotChartData || [];
  const compF   = document.getElementById('gsc-comp')?.value || '';
  const teamF   = document.getElementById('gsc-team')?.value || '';
  const genderF = document.getElementById('gsc-gender')?.value || '';
  const playerSel = document.getElementById('gsc-player');

  let scoped = allShots;
  if (compF)   scoped = scoped.filter(s => s.competition === compF);
  if (teamF)   scoped = scoped.filter(s => s.teamName === teamF);
  if (genderF) scoped = scoped.filter(s => s.gender === genderF);

  if (playerSel) {
    const prev = playerSel.value;
    const players = [...new Set(scoped.map(s => s.playerName).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    playerSel.innerHTML = `<option value="">Semua Pemain (${players.length})</option>` +
      players.map(p => `<option value="${p.replace(/"/g, '&quot;')}" ${prev === p ? 'selected' : ''}>${p}</option>`).join('');
  }

  filterGlobalShotChart();
}

function resetGlobalShotChartFilters() {
  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  setVal('gsc-comp', '');
  setVal('gsc-team', '');
  setVal('gsc-gender', '');
  setVal('gsc-player', '');
  setVal('gsc-period', '');
  setVal('gsc-result', '');
  onGlobalShotChartScopeChange();
}

function filterGlobalShotChart() {
  const allShots = window._globalShotChartData || [];
  const layer = document.getElementById('gsc-dots-layer');
  const badges = document.getElementById('gsc-summary-badges');
  if (!layer) return;

  const compF   = document.getElementById('gsc-comp')?.value || '';
  const teamF   = document.getElementById('gsc-team')?.value || '';
  const genderF = document.getElementById('gsc-gender')?.value || '';
  const playerF = document.getElementById('gsc-player')?.value || '';
  const perF    = document.getElementById('gsc-period')?.value || '';
  const resF    = document.getElementById('gsc-result')?.value || '';

  const filtered = allShots.filter(s => {
    if (compF && s.competition !== compF) return false;
    if (teamF && s.teamName !== teamF) return false;
    if (genderF && s.gender !== genderF) return false;
    if (playerF && s.playerName !== playerF) return false;
    if (perF === 'ot' && s.period <= 4) return false;
    if (perF && perF !== 'ot' && String(s.period) !== perF) return false;
    if (resF === 'made' && !s.made) return false;
    if (resF === 'missed' && s.made) return false;
    return true;
  });

  const madeCount = filtered.filter(s => s.made).length;
  const fgPct = filtered.length ? ((madeCount / filtered.length) * 100).toFixed(1) + '%' : '—';
  if (badges) {
    badges.innerHTML = `
      <span class="badge badge-blue">Total: ${filtered.length}</span>
      <span class="badge badge-green">Made: ${madeCount}</span>
      <span class="badge badge-red">Missed: ${filtered.length - madeCount}</span>
      <span class="badge badge-gray">FG%: ${fgPct}</span>`;
  }

  layer.innerHTML = filtered.map(s => {
    const qLabel = s.period <= 4 ? `Q${s.period}` : `OT${s.period - 4}`;
    const label = `[${s.date} · vs ${s.oppName}] ${qLabel} · #${s.playerNo || '?'} ${s.playerName || ''} (${s.teamName}) — ${s.shotDesc} (${s.made ? 'MADE' : 'MISSED'})`;
    return `<span class="sc-dot ${s.made ? 'made' : 'missed'}"
      style="top:${s.top}%;left:${s.left}%"
      title="${label.replace(/"/g, '&quot;')}"
      onclick="document.getElementById('gsc-hover-info').textContent=this.title"></span>`;
  }).join('');
}
