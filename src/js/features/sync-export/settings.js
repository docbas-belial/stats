// ============================================================
// SETTINGS
// ============================================================
import { state } from '../../shared/config/state.js';
import { canWriteData } from '../../app/auth.js';

export async function renderSettings() {
  const content = document.getElementById('content');
  const activeTab = state.settingsTab === 'backup' ? 'backup' : 'general';
  content.innerHTML = `
  <div class="flex flex-col gap-5">
    <section class="rounded-xl border border-border-subtle bg-surface p-4 sm:px-5 sm:py-4">
      <div class="flex flex-wrap items-center gap-2">
        <span class="rounded-md border border-blue-500/40 bg-brand/20 px-2 py-0.5 text-[10px] font-extrabold tracking-wider text-brand-light uppercase">YOUR STATS</span>
        <span class="text-xs font-extrabold tracking-wider text-slate-300 uppercase">SETTINGS</span>
      </div>
      <h1 class="mt-1 text-lg font-extrabold tracking-tight text-white sm:text-xl">System Settings</h1>
      <div class="mt-0.5 text-xs text-slate-400">Manage your team profile, data backup and application storage</div>
    </section>
    <div class="flex gap-1 overflow-x-auto border-b border-border-subtle" role="tablist" aria-label="Settings sections">
      <button type="button" class="cursor-pointer border-b-2 px-4 py-2.5 text-[13px] whitespace-nowrap transition-colors ${activeTab === 'general' ? 'border-brand font-semibold text-brand-light' : 'border-transparent font-medium text-slate-400 hover:text-slate-100'}" role="tab" aria-selected="${activeTab === 'general'}" onclick="switchSettingsTab('general')">General</button>
      <button type="button" class="cursor-pointer border-b-2 px-4 py-2.5 text-[13px] whitespace-nowrap transition-colors ${activeTab === 'backup' ? 'border-brand font-semibold text-brand-light' : 'border-transparent font-medium text-slate-400 hover:text-slate-100'}" role="tab" aria-selected="${activeTab === 'backup'}" onclick="switchSettingsTab('backup')">Backup &amp; Restore</button>
    </div>
    <div id="settings-panel"></div>
  </div>`;

  if (activeTab === 'backup') {
    const { renderBackup } = await import('./backup.js');
    await renderBackup(document.getElementById('settings-panel'));
    return;
  }

  const teamName = await getSetting('team_name', 'My Team');
  const writable = canWriteData();

  document.getElementById('settings-panel').innerHTML = `
  <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
    <div class="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
      <div class="mb-4 flex items-center justify-between gap-2">
        <span class="text-sm font-bold text-slate-100">Team Settings</span>
        ${!writable ? '<span class="rounded px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide bg-slate-700/80 text-slate-300">Read-only</span>' : ''}
      </div>
      <div class="mb-4 flex flex-col gap-1.5">
        <label for="setting-team-name" class="text-xs font-semibold text-slate-300">Team Name</label>
        <input class="h-9 w-full rounded-lg border border-border-subtle bg-elevated px-3 text-[13px] text-slate-100 placeholder-slate-500 outline-none transition focus:border-brand disabled:opacity-60" id="setting-team-name" value="${escapeHtml(teamName)}" placeholder="Your team name" ${!writable ? 'disabled' : ''}>
      </div>
      ${writable
        ? '<button type="button" class="inline-flex min-h-[38px] cursor-pointer items-center justify-center rounded-lg bg-brand px-4 py-2 text-[13px] font-semibold text-white transition hover:bg-blue-500" onclick="saveSettings()">Save Settings</button>'
        : '<div class="text-xs text-slate-400">Only administrators can edit team settings.</div>'}
    </div>
    <div class="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
      <div class="mb-4 flex items-center justify-between gap-2">
        <span class="text-sm font-bold text-slate-100">System Information</span>
      </div>
      <div class="flex flex-col gap-2 text-[13px]">
        <div class="flex items-center justify-between gap-3"><span class="text-slate-400">App Version</span><span class="font-semibold text-slate-100">1.0.0</span></div>
        <div class="flex items-center justify-between gap-3"><span class="text-slate-400">Schema Version</span><span class="font-semibold text-slate-100 tabular-nums">${SCHEMA_VERSION}</span></div>
        <div class="flex items-center justify-between gap-3"><span class="text-slate-400">Storage Engine</span><span class="font-semibold text-slate-100">IndexedDB + Supabase</span></div>
        <div class="flex items-center justify-between gap-3"><span class="text-slate-400">Browser</span><span class="font-semibold text-slate-100">${escapeHtml(navigator.userAgent.split(' ').slice(-1)[0])}</span></div>
      </div>
    </div>
  </div>

  ${writable ? `
  <div class="mt-4 rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
    <div class="mb-3 flex items-center justify-between gap-2">
      <span class="text-sm font-bold text-slate-100">Danger Zone</span>
    </div>
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <div class="font-semibold text-slate-100">Reset All Data</div>
        <div class="text-xs text-slate-400">Permanently delete all matches, players, and stats. Cannot be undone.</div>
      </div>
      <button type="button" class="inline-flex min-h-[38px] cursor-pointer items-center justify-center rounded-lg border border-rose-500/40 bg-rose-600/20 px-4 py-2 text-[13px] font-semibold text-rose-300 transition hover:bg-rose-600/30" onclick="resetAllData()">Reset Database</button>
    </div>
  </div>
  ` : ''}

  <div class="mt-4 rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
    <div class="mb-3 flex items-center justify-between gap-2">
      <span class="text-sm font-bold text-slate-100">About Storage</span>
    </div>
    <div class="space-y-1.5 text-xs leading-relaxed text-slate-300">
      <p><strong class="text-slate-100">Active Storage:</strong> In-memory cache + IndexedDB (with automatic localStorage fallback) and background Supabase sync.</p>
      <p><strong class="text-slate-100">Data Safety:</strong> Changes are saved locally immediately and queued for cloud sync when online. Create periodic JSON backups via <strong class="text-slate-100">Backup &amp; Restore</strong> for extra safety.</p>
    </div>
  </div>`;
}

export async function switchSettingsTab(tab) {
  state.settingsTab = tab === 'backup' ? 'backup' : 'general';
  await renderSettings();
}

export async function saveSettings() {
  if (!canWriteData()) { toast('Read-only account.', 'error'); return; }
  const name = document.getElementById('setting-team-name')?.value?.trim();
  if (name) await setSetting('team_name', name);
  toast('Settings saved', 'success');
}

export async function resetAllData() {
  if (!canWriteData()) { toast('Read-only account.', 'error'); return; }
  if (!confirm('RESET ALL DATA? This deletes every match, player, event, and stat. This cannot be undone.\n\nType DELETE to confirm.')) return;
  const input = prompt('Type DELETE to confirm:');
  if (input !== 'DELETE') { toast('Reset cancelled', 'info'); return; }
  const { createBackup } = await import('./backup.js');
  await createBackup('pre_reset');
  for (const store of Object.keys(STORES)) await txClear(store);
  toast('All data reset. A pre-reset backup was created.', 'success');
  await navigate('team');
}

Object.assign(window, {
  renderSettings,
  switchSettingsTab,
  saveSettings,
  resetAllData,
});
