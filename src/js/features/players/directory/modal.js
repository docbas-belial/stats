import { BSM_LEVELS, isMixGenderAllowed } from '../../../../shared/config/constants.js';
import { UI_FIELD_CLS, UI_FORM_GROUP_CLS, UI_FORM_ROW_CLS, UI_LABEL_CLS } from '../../../../shared/ui/ui.js';
import { iconAlert } from '../../../../shared/ui/icons.js';

export function syncPlayerFormMixGenderOption(level) {
  const sel = document.getElementById('p-gender');
  if (!sel) return;
  const allow = isMixGenderAllowed(level);
  const opt = typeof sel.querySelector === 'function' ? sel.querySelector('option[value="MIX"]') : null;
  if (allow) {
    if (!opt && typeof sel.insertAdjacentHTML === 'function') {
      sel.insertAdjacentHTML('beforeend', '<option value="MIX">MIX</option>');
    }
  } else if (opt) {
    const wasMix = sel.value === 'MIX';
    opt.remove();
    if (wasMix) sel.value = 'Putra';
  }
}

export async function showPlayerModal(id = null, onSaved = null) {
  let player = null;
  if (id) player = await txGet('players', id);
  const positions = ['PG', 'SG', 'SF', 'PF', 'C'];
  showModal(`${id ? 'Edit' : 'Add'} Player`, `
    <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Full Name *</label>
      <input class="${UI_FIELD_CLS}" id="p-name" value="${player?.name || ''}" placeholder="Full player name"></div>
    <div class="${UI_FORM_ROW_CLS}">
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Position</label>
        <select class="${UI_FIELD_CLS}" id="p-pos">
          <option value="">Select…</option>
          ${positions.map(pos => `<option value="${pos}" ${player?.position === pos ? 'selected' : ''}>${pos}</option>`).join('')}
        </select></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Height (cm)</label>
        <input class="${UI_FIELD_CLS}" id="p-height" value="${player?.height || ''}" placeholder="e.g. 185"></div>
    </div>
    <div class="${UI_FORM_ROW_CLS}">
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Date of Birth</label>
        <input class="${UI_FIELD_CLS}" id="p-dob" type="date" value="${player?.dob || ''}"></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Dominant Hand</label>
        <select class="${UI_FIELD_CLS}" id="p-hand">
          <option value="">Select…</option>
          <option value="Right" ${player?.dominant_hand === 'Right' ? 'selected' : ''}>Right</option>
          <option value="Left"  ${player?.dominant_hand === 'Left' ? 'selected' : ''}>Left</option>
          <option value="Both"  ${player?.dominant_hand === 'Both' ? 'selected' : ''}>Both</option>
        </select></div>
    </div>
    <div class="${UI_FORM_ROW_CLS}">
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Gender</label>
        <select class="${UI_FIELD_CLS}" id="p-gender">
          <option value="">Select…</option>
          <option value="Putra" ${player?.gender === 'Putra' ? 'selected' : ''}>Putra</option>
          <option value="Putri" ${player?.gender === 'Putri' ? 'selected' : ''}>Putri</option>
          ${isMixGenderAllowed(player?.level) ? `<option value="MIX" ${player?.gender === 'MIX' ? 'selected' : ''}>MIX</option>` : ''}
        </select></div>
      <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Level</label>
        <select class="${UI_FIELD_CLS}" id="p-level" onchange="syncPlayerFormMixGenderOption(this.value)">
          <option value="">Select…</option>
          ${BSM_LEVELS.map(lv => `<option value="${lv}" ${player?.level === lv ? 'selected' : ''}>${lv}</option>`).join('')}
        </select></div>
    </div>
    <div class="${UI_FORM_GROUP_CLS}"><label class="${UI_LABEL_CLS}">Coach Notes</label>
      <textarea class="${UI_FIELD_CLS} min-h-[84px] resize-y" id="p-notes" placeholder="Optional notes…">${player?.notes || ''}</textarea></div>
  `, async () => {
    const name = document.getElementById('p-name').value.trim();
    if (!name) { toast('Player name is required', 'error'); return false; }
    const obj = {
      id: id || uuid(),
      name,
      number: player?.number ?? null,
      position: document.getElementById('p-pos').value || null,
      height: document.getElementById('p-height').value || null,
      dob: document.getElementById('p-dob').value || null,
      dominant_hand: document.getElementById('p-hand').value || null,
      gender: document.getElementById('p-gender').value || null,
      level: document.getElementById('p-level').value || null,
      notes: document.getElementById('p-notes').value.trim() || null,
      status: player?.status || 'active',
      created_at: player?.created_at || now(),
      updated_at: now(),
    };
    await txPut('players', obj);
    await audit('player', obj.id, id ? 'update' : 'create', { name });
    toast(`Player ${id ? 'updated' : 'added'}: ${name}`, 'success');
    closeModal();
    if (typeof onSaved === 'function') await onSaved();
  });
}

// ---- Delete player ----
export async function deletePlayer(id, onDeleted = null) {
  const player = await txGet('players', id);
  if (!player) { toast('Player not found', 'error'); return; }
  const [rosters, pms] = await Promise.all([
    txGetAll('match_rosters', 'player_id', id),
    txGetAll('player_match_stats', 'player_id', id),
  ]);
  const hasHistory = rosters.length || pms.length;
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const body = `
    <p class="text-[13px] leading-relaxed text-slate-200">Delete <strong>${esc(player.name)}</strong>${player.number != null ? ' (#' + esc(player.number) + ')' : ''} permanently?</p>
    ${hasHistory ? `<div class="mt-2.5 p-2.5 bg-elevated border border-border-subtle rounded-lg text-xs leading-relaxed text-slate-300">
      <span class="inline-flex items-center gap-1.5 text-amber-court font-semibold">${iconAlert(14)}<span>This player has history:</span></span><br>
      ${rosters.length} match rosters, ${pms.length} player stat rows.<br>
      All associated records will be removed and team stats in related matches may change.
      If just inactive, it is safer to set the status to <strong>inactive</strong>.</div>` : ''}
    <p class="text-xs text-slate-400 mt-2.5">This action cannot be undone. Make a backup first if unsure.</p>`;
  showModal('Delete Player', body, async () => {
    closeModal();
    try {
      for (const r of rosters) await txDelete('match_rosters', r.id);
      for (const s of pms) await txDelete('player_match_stats', s.id);
      await txDelete('players', id);
      await audit('player', id, 'delete', { name: player.name });
      toast(`Player deleted: ${player.name}`, 'success');
    } catch (err) {
      toast('Failed to delete: ' + err.message, 'error');
      console.error(err);
    }
    if (typeof onDeleted === 'function') await onDeleted();
  }, 'Delete');
}
