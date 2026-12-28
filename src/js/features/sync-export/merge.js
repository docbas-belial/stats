import { UI_FIELD_CLS, UI_FORM_GROUP_CLS, UI_LABEL_CLS } from '../../../shared/ui/ui.js';

// ============================================================
// MERGE SERVICE — Team & Player Alias + Deduplication
// ============================================================
function _escAttr(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function _normTokens(str) {
  return String(str || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
}

function _suggestTeamDuplicates(teams) {
  const suggestions = [];
  for (let i = 0; i < teams.length; i++) {
    for (let j = i + 1; j < teams.length; j++) {
      const a = teams[i], b = teams[j];
      const ta = _normTokens(a), tb = _normTokens(b);
      if (!ta.length || !tb.length) continue;
      const [shorter, longer, sName, lName] = ta.length <= tb.length ? [ta, tb, a, b] : [tb, ta, b, a];
      if (shorter.length === longer.length || shorter.length < 2) continue;
      const isPrefix = shorter.every((w, idx) => longer[idx] === w);
      const extraHasDigit = longer.slice(shorter.length).some(w => /^\d+$/.test(w));
      if (isPrefix && !extraHasDigit) {
        suggestions.push({ source: lName, target: sName });
      }
    }
  }
  return suggestions;
}

function _nearWord(a, b) {
  if (a === b) return true;
  if (a.length < 4 || b.length < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, diffs = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++diffs > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  return diffs + (a.length - i) + (b.length - j) <= 1;
}

function _suggestPlayerDuplicates(players, careerByPid) {
  const suggestions = [];
  const seen = new Set();
  const tokenized = players.map(p => _normTokens(p.name));
  const tokenIndex = new Map();
  for (let i = 0; i < players.length; i++) {
    const tokens = tokenized[i];
    if (tokens.length < 2) continue;
    for (const tok of new Set(tokens)) {
      let bucket = tokenIndex.get(tok);
      if (!bucket) {
        bucket = [];
        tokenIndex.set(tok, bucket);
      }
      bucket.push(i);
    }
  }

  for (let i = 0; i < players.length; i++) {
    const a = players[i];
    const ta = tokenized[i];
    if (ta.length < 2) continue;
    const sharedCounts = new Map();
    for (const tok of new Set(ta)) {
      const bucket = tokenIndex.get(tok);
      if (!bucket || bucket.length > 500) continue;
      for (const j of bucket) {
        if (j <= i) continue;
        sharedCounts.set(j, (sharedCounts.get(j) || 0) + 1);
      }
    }
    for (const [j, shared] of sharedCounts.entries()) {
      if (shared < 2) continue;
      const b = players[j];
      const tb = tokenized[j];
      if (tb.length < 2) continue;
      const [shorter, longer] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
      let exactCount = 0;
      const allMatch = shorter.every(w => {
        if (longer.includes(w)) { exactCount++; return true; }
        return longer.some(lw => _nearWord(w, lw));
      });
      if (!allMatch || exactCount < 2) continue;
      const key = `${a.id}_${b.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const gpA = careerByPid[a.id]?.gp || 0;
      const gpB = careerByPid[b.id]?.gp || 0;
      const keepA = ta.length !== tb.length ? ta.length > tb.length : gpA >= gpB;
      suggestions.push({
        source: keepA ? b : a,
        target: keepA ? a : b,
        gpSource: keepA ? gpB : gpA,
        gpTarget: keepA ? gpA : gpB,
      });
    }
  }
  return suggestions;
}

async function showMergeTeamsModal() {
  const data = window._playerDirCache || await _buildPlayerDirectoryData();
  const allTeams = data.allTeams || [];
  if (allTeams.length < 2) {
    toast('At least 2 teams are required to merge', 'info');
    return;
  }
  const suggestions = _suggestTeamDuplicates(allTeams);
  const aliases = (await getSetting('team_aliases', {})) || {};
  const aliasEntries = Object.entries(aliases);

  const suggHtml = suggestions.length ? `
    <div style="margin-bottom:14px">
      <div style="font-size:12px;font-weight:700;color:var(--text-muted);text-transform:uppercase;margin-bottom:6px">Suggested Team Matches (${suggestions.length})</div>
      <div style="display:flex;flex-direction:column;gap:6px;max-height:170px;overflow-y:auto">
        ${suggestions.map(s => `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;background:var(--bg-elevated);border:1px solid var(--border);border-radius:6px;font-size:12px">
            <div><strong>${_escAttr(s.source)}</strong> <span style="color:var(--text-muted)">→</span> <strong style="color:var(--accent-success)">${_escAttr(s.target)}</strong></div>
            <button type="button" class="inline-flex items-center justify-center font-medium transition-colors cursor-pointer bg-brand hover:bg-blue-500 text-white border border-transparent px-2.5 py-1 text-xs gap-1.5 rounded-md" onclick="mergeTeams('${_escAttr(s.source).replace(/'/g, "\\'")}', '${_escAttr(s.target).replace(/'/g, "\\'")}', true)">Merge</button>
          </div>
        `).join('')}
      </div>
    </div>` : '';

  const aliasHtml = aliasEntries.length ? `
    <div style="margin-top:12px;font-size:11px;color:var(--text-muted)">
      Saved aliases (${aliasEntries.length}): ${aliasEntries.slice(0, 6).map(([k, v]) => `${_escAttr(k)} → ${_escAttr(v)}`).join(', ')}${aliasEntries.length > 6 ? '…' : ''}
    </div>` : '';

  const opts = allTeams.map(t => `<option value="${_escAttr(t)}">${_escAttr(t)}</option>`).join('');

  showModal('Merge Teams / Schools', `
    <div style="font-size:12px;color:var(--text-muted);margin-bottom:12px">
      Merge two team names that belong to the same school/club. All matches, stats, and future syncs will automatically use the target team name.
    </div>
    ${suggHtml}
    <div class="${UI_FORM_GROUP_CLS}">
      <label class="${UI_LABEL_CLS}">Source Team (will be merged)</label>
      <select class="${UI_FIELD_CLS}" id="merge-team-src">
        <option value="">— Select source team —</option>
        ${opts}
      </select>
    </div>
    <div class="${UI_FORM_GROUP_CLS}">
      <label class="${UI_LABEL_CLS}">Target Team (primary name)</label>
      <select class="${UI_FIELD_CLS}" id="merge-team-dst">
        <option value="">— Select target team —</option>
        ${opts}
      </select>
    </div>
    ${aliasHtml}
  `, async () => {
    const src = document.getElementById('merge-team-src')?.value || '';
    const dst = document.getElementById('merge-team-dst')?.value || '';
    if (!src || !dst) { toast('Select both source and target teams', 'error'); return false; }
    if (src === dst) { toast('Source and target teams must be different', 'error'); return false; }
    await mergeTeams(src, dst, false);
  });
}

async function mergeTeams(sourceTeam, targetTeam, reopenModal = false, silent = false) {
  if (!sourceTeam || !targetTeam || sourceTeam === targetTeam) return;
  const matches = await txGetAll('matches');
  const ts = now();
  let updatedMatches = 0;

  for (const m of matches) {
    let changed = false;
    if (m.home_team === sourceTeam) { m.home_team = targetTeam; changed = true; }
    if (m.opponent === sourceTeam) { m.opponent = targetTeam; changed = true; }
    if (changed) {
      m.updated_at = ts;
      await txPut('matches', m);
      updatedMatches++;
    }
    const gs = await getSetting(`gs_match_${m.id}`, null);
    if (gs && (gs.homeTeamName === sourceTeam || gs.awayTeamName === sourceTeam)) {
      if (gs.homeTeamName === sourceTeam) gs.homeTeamName = targetTeam;
      if (gs.awayTeamName === sourceTeam) gs.awayTeamName = targetTeam;
      await setSetting(`gs_match_${m.id}`, gs);
    }
  }

  const aliases = (await getSetting('team_aliases', {})) || {};
  for (const [k, v] of Object.entries(aliases)) {
    if (v === sourceTeam) aliases[k] = targetTeam;
  }
  aliases[sourceTeam] = targetTeam;
  await setSetting('team_aliases', aliases);

  if (state.dashTeam === sourceTeam) state.dashTeam = targetTeam;
  if (state.taTeam === sourceTeam) state.taTeam = targetTeam;
  if (state.paTeam === sourceTeam) state.paTeam = targetTeam;

  window._playerDirCache = null;
  if (silent) return;
  toast(`Team "${sourceTeam}" merged into "${targetTeam}" (${updatedMatches} matches updated)`, 'success');
  if (reopenModal) {
    closeModal();
    await renderPlayers();
    await showMergeTeamsModal();
  } else {
    await renderPlayers();
  }
}

async function showMergePlayersModal() {
  const data = window._playerDirCache || await _buildPlayerDirectoryData();
  const players = [...(data.players || [])].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const careerByPid = data.careerByPid || {};
  if (players.length < 2) {
    toast('At least 2 players are required to merge', 'info');
    return;
  }

  const suggestions = _suggestPlayerDuplicates(players, careerByPid);
  const suggHtml = suggestions.length ? `
    <div style="margin-bottom:14px">
      <div style="font-size:12px;font-weight:700;color:var(--text-muted);text-transform:uppercase;margin-bottom:6px">Suggested Duplicate Players (${suggestions.length})</div>
      <div style="display:flex;flex-direction:column;gap:6px;max-height:190px;overflow-y:auto">
        ${suggestions.map(s => {
          const srcTeams = [...(careerByPid[s.source.id]?.teams || [])].join(', ') || 'No team';
          const dstTeams = [...(careerByPid[s.target.id]?.teams || [])].join(', ') || 'No team';
          return `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;background:var(--bg-elevated);border:1px solid var(--border);border-radius:6px;font-size:12px">
            <div style="min-width:0">
              <div><strong>${_escAttr(s.source.name)}</strong> <span class="td-muted">(${s.gpSource} GP · ${_escAttr(srcTeams)})</span></div>
              <div style="color:var(--text-muted)">→ <strong style="color:var(--accent-success)">${_escAttr(s.target.name)}</strong> <span class="td-muted">(${s.gpTarget} GP · ${_escAttr(dstTeams)})</span></div>
            </div>
            <div style="display:flex;gap:4px;flex-shrink:0">
              <button type="button" class="inline-flex items-center justify-center font-medium transition-colors cursor-pointer bg-elevated hover:bg-slate-800 text-slate-100 border border-border-subtle px-2.5 py-1 text-xs gap-1.5 rounded-md" title="Swap merge direction" onclick="mergePlayers('${s.target.id}', '${s.source.id}', true)">⇄</button>
              <button type="button" class="inline-flex items-center justify-center font-medium transition-colors cursor-pointer bg-brand hover:bg-blue-500 text-white border border-transparent px-2.5 py-1 text-xs gap-1.5 rounded-md" onclick="mergePlayers('${s.source.id}', '${s.target.id}', true)">Merge</button>
            </div>
          </div>`;
        }).join('')}
      </div>
    </div>` : '';

  const opts = players.map(p => {
    const gp = careerByPid[p.id]?.gp || 0;
    const teams = [...(careerByPid[p.id]?.teams || [])].join(', ');
    return `<option value="${p.id}">${_escAttr(p.name)} (${gp} GP${teams ? ' · ' + _escAttr(teams) : ''})</option>`;
  }).join('');

  showModal('Merge Duplicate Players', `
    <div style="font-size:12px;color:var(--text-muted);margin-bottom:12px">
      Merge two player records that represent the same person. All match stats and events will be moved to the target player, and future syncs will use the target name.
    </div>
    ${suggHtml}
    <div class="${UI_FORM_GROUP_CLS}">
      <label class="${UI_LABEL_CLS}">Source Player (will be removed)</label>
      <select class="${UI_FIELD_CLS}" id="merge-player-src">
        <option value="">— Select source player —</option>
        ${opts}
      </select>
    </div>
    <div class="${UI_FORM_GROUP_CLS}">
      <label class="${UI_LABEL_CLS}">Target Player (will be kept)</label>
      <select class="${UI_FIELD_CLS}" id="merge-player-dst">
        <option value="">— Select target player —</option>
        ${opts}
      </select>
    </div>
  `, async () => {
    const src = document.getElementById('merge-player-src')?.value || '';
    const dst = document.getElementById('merge-player-dst')?.value || '';
    if (!src || !dst) { toast('Select both source and target players', 'error'); return false; }
    if (src === dst) { toast('Source and target players must be different', 'error'); return false; }
    await mergePlayers(src, dst, false);
  });
}

async function mergePlayers(sourceId, targetId, reopenModal = false, silent = false) {
  if (!sourceId || !targetId || sourceId === targetId) return;
  const [srcPlayer, dstPlayer] = await Promise.all([
    txGet('players', sourceId),
    txGet('players', targetId),
  ]);
  if (!srcPlayer || !dstPlayer) {
    if (!silent) toast('Player not found', 'error');
    return;
  }

  const ts = now();
  const [rosters, pmsList, matches] = await Promise.all([
    txGetAll('match_rosters'),
    txGetAll('player_match_stats'),
    txGetAll('matches'),
  ]);

  // game_events no longer tracked - player merge only applies to rosters & stats
  const existingRosterMatches = new Set(rosters.filter(r => r.player_id === targetId).map(r => r.match_id));
  for (const r of rosters) {
    if (r.player_id === sourceId) {
      if (existingRosterMatches.has(r.match_id)) {
        await txDelete('match_rosters', r.id);
      } else {
        r.player_id = targetId;
        await txPut('match_rosters', r);
        existingRosterMatches.add(r.match_id);
      }
    }
  }

  const existingPmsMatches = new Set(pmsList.filter(s => s.player_id === targetId).map(s => s.match_id));
  for (const s of pmsList) {
    if (s.player_id === sourceId) {
      if (existingPmsMatches.has(s.match_id)) {
        await txDelete('player_match_stats', s.id);
      } else {
        s.player_id = targetId;
        await txPut('player_match_stats', s);
        existingPmsMatches.add(s.match_id);
      }
    }
  }

  const srcKey = String(srcPlayer.name || '').trim().toLowerCase();
  for (const m of matches) {
    const gs = await getSetting(`gs_match_${m.id}`, null);
    if (!gs) continue;
    let changed = false;
    for (const row of [...(gs.homeBox || []), ...(gs.awayBox || [])]) {
      if (String(row.name || '').trim().toLowerCase() === srcKey) {
        row.name = dstPlayer.name;
        changed = true;
      }
    }
    for (const sc of (gs.shotChart || [])) {
      if (String(sc.player || '').trim().toLowerCase() === srcKey) {
        sc.player = dstPlayer.name;
        changed = true;
      }
    }
    if (changed) await setSetting(`gs_match_${m.id}`, gs);
  }

  let dstChanged = false;
  for (const field of ['number', 'position', 'height', 'dob', 'dominant_hand', 'gender', 'level']) {
    if (!dstPlayer[field] && srcPlayer[field]) {
      dstPlayer[field] = srcPlayer[field];
      dstChanged = true;
    }
  }
  if (dstChanged) {
    dstPlayer.updated_at = ts;
    await txPut('players', dstPlayer);
  }

  const aliases = (await getSetting('player_aliases', {})) || {};
  for (const [k, v] of Object.entries(aliases)) {
    if (String(v).trim().toLowerCase() === srcKey) aliases[k] = dstPlayer.name;
  }
  if (srcKey) aliases[srcKey] = dstPlayer.name;
  await setSetting('player_aliases', aliases);

  await txDelete('players', sourceId);
  window._playerDirCache = null;
  if (silent) return;
  toast(`"${srcPlayer.name}" merged into "${dstPlayer.name}"`, 'success');

  if (reopenModal) {
    closeModal();
    await renderPlayers();
    await showMergePlayersModal();
  } else {
    await renderPlayers();
  }
}

const AUTO_MERGE_SIG_KEY = 'bsm_automerge_sig_v1';

async function autoMergeObviousDuplicates() {
  const [matches, players] = await Promise.all([txGetAll('matches'), txGetAll('players')]);
  const sig = `${matches.length}:${players.length}`;
  try {
    if (localStorage.getItem(AUTO_MERGE_SIG_KEY) === sig) return;
  } catch { /* ignore */ }

  const teamSet = new Set();
  for (const m of matches) {
    if (m.home_team) teamSet.add(m.home_team);
    if (m.opponent)  teamSet.add(m.opponent);
  }
  const teamSuggs = _suggestTeamDuplicates([...teamSet].sort((a, b) => a.localeCompare(b)));
  for (const s of teamSuggs) {
    await mergeTeams(s.source, s.target, false, true);
  }

  // Also merge obvious same-team player duplicates
  const { _buildPlayerDirectoryData } = await import('../players/directory/index.js');
  const data = await _buildPlayerDirectoryData();
  const playerSuggs = _suggestPlayerDuplicates(data.players || [], data.careerByPid || {});
  const mergedIds = new Set();
  for (const s of playerSuggs) {
    if (mergedIds.has(s.source.id) || mergedIds.has(s.target.id)) continue;
    const srcTeams = data.careerByPid[s.source.id]?.teams || new Set();
    const dstTeams = data.careerByPid[s.target.id]?.teams || new Set();
    const shareTeam = srcTeams.size === 0 || dstTeams.size === 0 || [...srcTeams].some(t => dstTeams.has(t));
    if (shareTeam) {
      mergedIds.add(s.source.id);
      await mergePlayers(s.source.id, s.target.id, false, true);
    }
  }
  try {
    const afterPlayers = await txGetAll('players');
    localStorage.setItem(AUTO_MERGE_SIG_KEY, `${matches.length}:${afterPlayers.length}`);
  } catch { /* ignore */ }
}

export {
  showMergeTeamsModal,
  mergeTeams,
  showMergePlayersModal,
  mergePlayers,
  autoMergeObviousDuplicates,
};
