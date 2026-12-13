// ============================================================
// SETTINGS
// ============================================================
import { state } from '../../config/state.js';

export async function renderSettings() {
  const content = document.getElementById('content');
  const activeTab = state.settingsTab === 'backup' ? 'backup' : 'general';
  content.innerHTML = `
    <div class="tab-bar" role="tablist" aria-label="Settings sections">
      <button type="button" class="tab ${activeTab === 'general' ? 'active' : ''}" role="tab" aria-selected="${activeTab === 'general'}" onclick="switchSettingsTab('general')">General</button>
      <button type="button" class="tab ${activeTab === 'backup' ? 'active' : ''}" role="tab" aria-selected="${activeTab === 'backup'}" onclick="switchSettingsTab('backup')">Backup &amp; Restore</button>
    </div>
    <div id="settings-panel"></div>`;

  if (activeTab === 'backup') {
    const { renderBackup } = await import('./backup.js');
    await renderBackup(document.getElementById('settings-panel'));
    return;
  }

  const teamName = await getSetting('team_name', 'My Team');

  document.getElementById('settings-panel').innerHTML = `
  <div class="grid-2">
    <div class="card">
      <div class="card-header"><span class="card-title">Team Settings</span></div>
      <div class="form-group">
        <label class="form-label">Team Name</label>
        <input class="form-input" id="setting-team-name" value="${escapeHtml(teamName)}" placeholder="Your team name">
      </div>
      <button class="btn btn-primary" onclick="saveSettings()">Save Settings</button>
    </div>
    <div class="card">
      <div class="card-header"><span class="card-title">System Information</span></div>
      <div style="font-size:13px;display:flex;flex-direction:column;gap:8px">
        <div style="display:flex;justify-content:space-between"><span class="text-muted">App Version</span><span style="font-weight:600">1.0.0</span></div>
        <div style="display:flex;justify-content:space-between"><span class="text-muted">Schema Version</span><span style="font-weight:600">${SCHEMA_VERSION}</span></div>
        <div style="display:flex;justify-content:space-between"><span class="text-muted">Storage Engine</span><span style="font-weight:600">IndexedDB + Supabase</span></div>
        <div style="display:flex;justify-content:space-between"><span class="text-muted">Browser</span><span style="font-weight:600">${escapeHtml(navigator.userAgent.split(' ').slice(-1)[0])}</span></div>
      </div>
    </div>
  </div>
  
  <div class="card" style="margin-top:16px">
    <div class="card-header"><span class="card-title">Danger Zone</span></div>
    <div style="display:flex;flex-direction:column;gap:8px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
        <div>
          <div style="font-weight:600;color:var(--text-primary)">Reset All Data</div>
          <div style="font-size:12px;color:var(--text-muted)">Permanently delete all matches, players, and stats. Cannot be undone.</div>
        </div>
        <button class="btn btn-danger" onclick="resetAllData()">Reset Database</button>
      </div>
    </div>
  </div>
  
  <div class="card" style="margin-top:16px">
    <div class="card-header"><span class="card-title">About Storage</span></div>
    <div style="font-size:12px;color:var(--text-secondary);line-height:1.8">
      <p><strong>Active Storage:</strong> In-memory cache + IndexedDB (with automatic localStorage fallback) and background Supabase sync.</p>
      <p><strong>Data Safety:</strong> Changes are saved locally immediately and queued for cloud sync when online. Create periodic JSON backups via <strong>Backup &amp; Restore</strong> for extra safety.</p>
    </div>
  </div>`;
}

export async function switchSettingsTab(tab) {
  state.settingsTab = tab === 'backup' ? 'backup' : 'general';
  await renderSettings();
}

export async function saveSettings() {
  const name = document.getElementById('setting-team-name')?.value?.trim();
  if (name) await setSetting('team_name', name);
  toast('Settings saved', 'success');
}

export async function resetAllData() {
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
