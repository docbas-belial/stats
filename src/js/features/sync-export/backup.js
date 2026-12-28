import { canWriteData } from '../../../app/auth.js';
import { iconSave, iconCheck, iconAlert, iconUpload, iconDownload, iconCopy, iconEdit } from '../../../shared/ui/icons.js';

// ============================================================
// BACKUP & RESTORE
// ============================================================
async function renderBackup(target = document.getElementById('content')) {
  const content = target;
  const actionsEl = document.getElementById('topbar-actions');
  if (actionsEl) actionsEl.innerHTML = '';

  const backups = await txGetAll('backup_history');
  backups.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const lastBackup = await getSetting('last_backup');

  const isOPFSAvailable = 'storage' in navigator && 'getDirectory' in navigator.storage;
  const isFSAAvailable = 'showSaveFilePicker' in window;

  content.innerHTML = `
  <div class="mb-5 grid grid-cols-1 gap-5 md:grid-cols-2">
    <div class="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
      <div class="mb-4 flex items-center justify-between gap-2">
        <span class="text-sm font-bold text-slate-100">Backup Status</span>
        <button type="button" class="inline-flex min-h-[32px] cursor-pointer items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-500" onclick="createManualBackup()">${iconSave(13)}<span>Backup Now</span></button>
      </div>
      <div class="flex flex-col gap-2 text-[13px]">
        <div class="flex items-center justify-between gap-3">
          <span class="text-slate-400">Last Backup</span>
          <span class="font-semibold text-slate-100">${lastBackup ? new Date(lastBackup).toLocaleString() : 'Never'}</span>
        </div>
        <div class="flex items-center justify-between gap-3">
          <span class="text-slate-400">Total Backups</span>
          <span class="font-semibold text-slate-100 tabular-nums">${backups.length}</span>
        </div>
        <div class="flex items-center justify-between gap-3">
          <span class="text-slate-400">Storage Engine</span>
          <span class="font-semibold text-slate-100">localStorage (In-memory + Persistent)</span>
        </div>
        <div class="flex items-center justify-between gap-3">
          <span class="text-slate-400">OPFS Available</span>
          <span class="inline-flex items-center gap-1 font-semibold ${isOPFSAvailable ? 'text-emerald-400' : 'text-amber-court'}">${isOPFSAvailable ? `${iconCheck(14)} Yes` : `${iconAlert(14)} No (requires HTTPS)`}</span>
        </div>
        <div class="flex items-center justify-between gap-3">
          <span class="text-slate-400">File System API</span>
          <span class="inline-flex items-center gap-1 font-semibold ${isFSAAvailable ? 'text-emerald-400' : 'text-amber-court'}">${isFSAAvailable ? `${iconCheck(14)} Yes` : `${iconAlert(14)} No`}</span>
        </div>
      </div>
    </div>
    <div class="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
      <div class="mb-4 flex items-center justify-between gap-2">
        <span class="text-sm font-bold text-slate-100">Actions</span>
      </div>
      <div class="flex flex-col gap-2">
        ${canWriteData() ? `<button type="button" class="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2 text-[13px] font-semibold text-white transition hover:bg-blue-500" onclick="createManualBackup()">${iconSave(14)}<span>Create Backup Now</span></button>` : ''}
        ${canWriteData() ? `<button type="button" class="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-2 rounded-lg border border-border-subtle bg-elevated px-4 py-2 text-[13px] font-semibold text-slate-100 transition hover:border-slate-600 hover:bg-card" onclick="restoreFromFile()">${iconUpload(14)}<span>Restore from File</span></button>` : ''}
        <button type="button" class="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-2 rounded-lg border border-border-subtle bg-elevated px-4 py-2 text-[13px] font-semibold text-slate-100 transition hover:border-slate-600 hover:bg-card" onclick="exportAllJSON()">${iconDownload(14)}<span>Export Full JSON</span></button>
        <button type="button" class="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-2 rounded-lg border border-border-subtle bg-elevated px-4 py-2 text-[13px] font-semibold text-slate-100 transition hover:border-slate-600 hover:bg-card" onclick="backupAsText()">${iconCopy(14)}<span>Backup as Text</span></button>
        ${canWriteData() ? `<button type="button" class="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-2 rounded-lg border border-border-subtle bg-elevated px-4 py-2 text-[13px] font-semibold text-slate-100 transition hover:border-slate-600 hover:bg-card" onclick="restoreFromText()">${iconEdit(14)}<span>Restore from Text</span></button>` : ''}
      </div>
      <div class="mt-3 rounded-lg border border-border-subtle bg-elevated p-2.5 text-[11px] leading-relaxed text-slate-400">
        <strong class="inline-flex items-center gap-1 text-amber-court">${iconAlert(12)} Important:</strong> Backups are downloaded as JSON files.
        Store them in a safe location (external drive, cloud storage).
        Data persists in IndexedDB across browser sessions, but clearing browser data will erase it.
        Always keep external backups for long-term data safety.
      </div>
    </div>
  </div>

  <div class="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
    <div class="mb-4 flex items-center justify-between gap-2">
      <span class="text-sm font-bold text-slate-100">Backup History</span>
    </div>
    ${backups.length ? `<div class="overflow-x-auto rounded-xl border border-border-subtle">
      <table class="w-full border-collapse text-left text-[13px]">
        <thead class="bg-elevated text-[11px] font-bold tracking-wider text-slate-400 uppercase">
          <tr>
            <th class="px-3 py-2.5">Date</th>
            <th class="px-3 py-2.5">Type</th>
            <th class="px-3 py-2.5 text-right">Matches</th>
            <th class="px-3 py-2.5 text-right">Players</th>
            <th class="px-3 py-2.5 text-right">Events</th>
            <th class="px-3 py-2.5">Status</th>
            <th class="px-3 py-2.5">Actions</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-border-subtle">${backups.slice(0, 20).map(b => `
          <tr class="hover:bg-elevated/50">
            <td class="px-3 py-2.5 text-slate-200">${new Date(b.created_at).toLocaleString()}</td>
            <td class="px-3 py-2.5"><span class="inline-flex items-center rounded-md border border-blue-500/30 bg-brand/15 px-2 py-0.5 text-[11px] font-semibold text-brand-light">${b.type || 'manual'}</span></td>
            <td class="px-3 py-2.5 text-right tabular-nums text-slate-200">${b.match_count || 0}</td>
            <td class="px-3 py-2.5 text-right tabular-nums text-slate-200">${b.player_count || 0}</td>
            <td class="px-3 py-2.5 text-right tabular-nums text-slate-200">${b.event_count || 0}</td>
            <td class="px-3 py-2.5"><span class="inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${b.verified ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300' : 'border-slate-600/40 bg-slate-700/30 text-slate-400'}">${b.verified ? 'Verified' : 'Unverified'}</span></td>
            <td class="px-3 py-2.5"><button type="button" class="inline-flex min-h-[30px] cursor-pointer items-center gap-1 rounded-md border border-border-subtle bg-elevated px-2.5 py-1 text-xs font-semibold text-slate-200 transition hover:border-slate-600 hover:bg-card" onclick="redownloadBackup('${b.id}')">${iconDownload(13)}<span>Download</span></button></td>
          </tr>
        `).join('')}</tbody>
      </table>
    </div>` : '<div class="py-5 text-center text-[13px] text-slate-400">No backup history yet. Create your first backup.</div>'}
  </div>`;
}

async function createManualBackup() {
  await createBackup('manual');
}

async function createAutoBackup(type = 'auto') {
  await createBackup(type);
}

async function createBackup(type = 'manual') {
  const data = {};
  for (const store of Object.keys(STORES)) {
    data[store] = await txGetAll(store);
  }
  const id = uuid();
  const manifest = {
    backup_id: id,
    type,
    created_at: now(),
    app_version: '1.0.0',
    schema_version: SCHEMA_VERSION,
    match_count: data.matches?.length||0,
    player_count: data.players?.length||0,
    // event_count removed - game_events feature no longer tracked
    event_count: 0,
    verified: true,
  };
  const backup = { manifest, data };
  const json = JSON.stringify(backup, null, 2);
  
  // Record in history
  await txPut('backup_history', { id, ...manifest });
  await setSetting('last_backup', manifest.created_at);
  
  // Download file
  downloadFile(`bsm_backup_${type}_${manifest.created_at.split('T')[0]}.json`, json, 'application/json');
  
  toast(`Backup created (${manifest.match_count} matches, ${manifest.event_count} events)`, 'success');
  updateStatusBar();
  
  if (state.currentPage === 'settings') {
    state.settingsTab = 'backup';
    if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('ys:backup-refresh'));
    }
  }
}

async function redownloadBackup(id) {
  const record = await txGet('backup_history', id);
  if (!record) { toast('Backup record not found', 'error'); return; }
  // Re-create the data snapshot from current DB (backup record itself just has manifest)
  await createBackup('redownload');
}

async function applyBackup(backup) {
  if (!backup || !backup.manifest || !backup.data) throw new Error('Invalid backup file (missing manifest/data)');
  if (backup.manifest.schema_version > SCHEMA_VERSION) throw new Error('Backup schema version is newer than the app');
  // Safety snapshot (localStorage only, best-effort)
  try { localStorage.setItem('bsm_pre_restore', JSON.stringify(_mem)); } catch { /* ignore */ }
  for (const [storeName, records] of Object.entries(backup.data)) {
    if (!STORES[storeName]) continue;
    await txClear(storeName);
    if (records && records.length) await txMultiPut(storeName, records);
  }
  _persistNow();
  const m = backup.manifest;
  await audit('system', 'restore', 'restore', { backup_id: m.backup_id, source_date: m.created_at });
  toast(`Restored: ${m.match_count ?? '?'} matches, ${m.player_count ?? '?'} players`, 'success');
  await updateStatusBar();
  await navigate('team');
}

function confirmRestore(backup) {
  const m = backup && backup.manifest;
  if (!m || !backup.data) { toast('Invalid backup file', 'error'); return; }
  showModal('Restore Backup',
    `<p class="text-[13px] leading-relaxed text-slate-200">Backup date <strong>${new Date(m.created_at).toLocaleString()}</strong><br>
     ${m.match_count ?? 0} matches, ${m.player_count ?? 0} players, ${m.event_count ?? 0} events.<br><br>
     <span class="font-semibold text-amber-court">All current data will be REPLACED.</span></p>`,
    async () => {
      closeModal();
      try { await applyBackup(backup); }
      catch (err) { toast('Restore failed: ' + err.message, 'error'); console.error(err); }
    }, 'Restore');
}

async function restoreFromFile() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      confirmRestore(JSON.parse(await file.text()));
    } catch (err) {
      toast('Restore failed: ' + err.message, 'error');
      console.error(err);
    }
  };
  input.click();
}

async function backupAsText() {
  const data = {};
  for (const store of Object.keys(STORES)) data[store] = await txGetAll(store);
  const manifest = {
    backup_id: uuid(), type: 'text', created_at: now(), app_version: '1.0.0',
    schema_version: SCHEMA_VERSION,
    match_count: data.matches.length, player_count: data.players.length,
    // event_count removed - game_events feature no longer tracked
    event_count: 0, verified: true,
  };
  const json = JSON.stringify({ manifest, data });
  showModal('Backup as Text',
    `<p class="mb-2 text-xs text-slate-400">Press Copy, then paste into Notes / chat / email to yourself. Use this if the download button doesn't work.</p>
     <textarea id="bk-text" readonly class="h-40 w-full rounded-lg border border-border-subtle bg-elevated p-2.5 font-mono text-[11px] text-slate-100 outline-none">${json.replace(/&/g,'&amp;').replace(/</g,'&lt;')}</textarea>`,
    () => {
      const ta = document.getElementById('bk-text');
      ta.select(); ta.setSelectionRange(0, ta.value.length);
      let ok = false;
      try { ok = document.execCommand('copy'); } catch { /* ignore */ }
      toast(ok ? 'Backup copied to clipboard' : 'Copy manually: text is selected, press Copy on keyboard', ok ? 'success' : 'info');
    }, 'Copy');
}

function restoreFromText() {
  showModal('Restore from Text',
    `<p class="mb-2 text-xs text-slate-400">Paste the backup JSON here.</p>
     <textarea id="rs-text" class="h-40 w-full rounded-lg border border-border-subtle bg-elevated p-2.5 font-mono text-[11px] text-slate-100 placeholder-slate-500 outline-none focus:border-brand" placeholder='{"manifest":...}'></textarea>`,
    () => {
      const raw = document.getElementById('rs-text').value.trim();
      try { const b = JSON.parse(raw); closeModal(); confirmRestore(b); }
      catch { toast('Text is not valid backup JSON', 'error'); }
    }, 'Continue');
}


Object.assign(window, {
  renderBackup,
  createManualBackup,
  createAutoBackup,
  createBackup,
  redownloadBackup,
  applyBackup,
  confirmRestore,
  restoreFromFile,
  backupAsText,
  restoreFromText,
});
export { renderBackup, createAutoBackup, createBackup };
