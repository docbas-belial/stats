import { useEffect, useRef, useState, type FormEvent } from 'react';
import { canWriteData } from '@/js/app/auth.js';
import { SCHEMA_VERSION } from '@/js/shared/config/constants.js';
import { state } from '@/js/shared/config/state.js';
import { getSetting, setSetting, STORES, txClear } from '@/js/shared/db/index.js';
import { renderBackup } from '@/js/features/sync-export/backup.js';
import { useModal, useToast } from '@/components/shell';

type SettingsTab = 'general' | 'backup';

function LegacyBackupBridge() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const render = () => { void renderBackup(el); };
    render();
    window.addEventListener('ys:backup-refresh', render);
    return () => window.removeEventListener('ys:backup-refresh', render);
  }, []);
  return <div ref={ref} />;
}

function ResetDatabaseModal({
  onConfirmReset,
  onCancel,
}: {
  onConfirmReset: () => void;
  onCancel: () => void;
}) {
  const [confirmText, setConfirmText] = useState('');
  const ready = confirmText.trim() === 'DELETE';

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    onConfirmReset();
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <p className="text-[13px] leading-relaxed text-slate-200">
        This permanently deletes every match, player, event, and stat. A pre-reset JSON backup will be created first.
      </p>
      <div className="space-y-1.5">
        <label htmlFor="reset-confirm-input" className="block text-xs font-semibold text-slate-300">
          Type <span className="font-mono text-rose-400">DELETE</span> to confirm
        </label>
        <input
          id="reset-confirm-input"
          value={confirmText}
          onChange={e => setConfirmText(e.target.value)}
          placeholder="DELETE"
          className="h-10 w-full rounded-lg border border-border-subtle bg-elevated px-3 font-mono text-sm text-slate-100 outline-none focus:border-rose-500"
        />
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle pt-4">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex min-h-[40px] flex-1 cursor-pointer items-center justify-center rounded-lg border border-border-subtle bg-elevated px-3.5 py-2 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-800 sm:min-h-0 sm:flex-none"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={!ready}
          className="inline-flex min-h-[40px] flex-1 cursor-pointer items-center justify-center rounded-lg border border-transparent bg-rose-600 px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-0 sm:flex-none"
        >
          Reset Database
        </button>
      </div>
    </form>
  );
}

export function SettingsPage() {
  const { openModal, closeModal } = useModal();
  const { pushToast } = useToast();

  const [tab, setTab] = useState<SettingsTab>(() => (state.settingsTab === 'backup' ? 'backup' : 'general'));
  const [teamName, setTeamName] = useState('');
  const [saving, setSaving] = useState(false);

  const writable = canWriteData();

  useEffect(() => {
    state.settingsTab = tab;
  }, [tab]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const saved = await getSetting('team_name');
      if (!cancelled) setTeamName(String(saved || 'My Team'));
    })();
    return () => { cancelled = true; };
  }, []);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!writable) {
      pushToast('Read-only account.', 'error');
      return;
    }
    const trimmed = teamName.trim();
    if (!trimmed) {
      pushToast('Team name cannot be empty.', 'error');
      return;
    }
    setSaving(true);
    try {
      await setSetting('team_name', trimmed);
      pushToast('Settings saved', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to save settings', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleOpenReset = () => {
    if (!writable) {
      pushToast('Read-only account.', 'error');
      return;
    }
    openModal({
      title: 'Reset All Data',
      hideFooter: true,
      content: (
        <ResetDatabaseModal
          onCancel={closeModal}
          onConfirmReset={async () => {
            closeModal();
            try {
              const { createBackup } = await import('@/js/features/sync-export/backup.js');
              await createBackup('pre_reset');
              for (const store of Object.keys(STORES)) await txClear(store);
              pushToast('All data reset. A pre-reset backup was created.', 'success');
              void window.navigate?.('team');
            } catch (err) {
              pushToast(err instanceof Error ? err.message : 'Failed to reset database', 'error');
            }
          }}
        />
      ),
    });
  };

  const browserLabel = typeof navigator !== 'undefined'
    ? (navigator.userAgent.split(' ').slice(-1)[0] || 'Unknown')
    : 'Unknown';

  return (
    <div className="mx-auto flex max-w-[1320px] flex-col gap-5">
      <section className="rounded-xl border border-border-subtle bg-surface p-4 sm:px-5 sm:py-4">
        <div className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">SETTINGS</div>
        <h1 className="mt-0.5 text-lg font-extrabold tracking-tight text-white sm:text-xl">System Settings</h1>
      </section>

      <div className="flex gap-1 overflow-x-auto border-b border-border-subtle" role="tablist" aria-label="Settings sections">
        {([
          ['general', 'General'],
          ['backup', 'Backup & Restore'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`cursor-pointer border-b-2 px-4 py-2.5 text-[13px] whitespace-nowrap transition-colors ${
              tab === id
                ? 'border-brand font-semibold text-brand-light'
                : 'border-transparent font-medium text-slate-400 hover:text-slate-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'backup' ? (
        <LegacyBackupBridge />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <form onSubmit={e => { void handleSave(e); }} className="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
              <div className="mb-4 flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-slate-100">Team Settings</span>
                {!writable && (
                  <span className="rounded bg-slate-700/80 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-slate-300 uppercase">
                    Read-only
                  </span>
                )}
              </div>
              <div className="mb-4 flex flex-col gap-1.5">
                <label htmlFor="setting-team-name" className="text-xs font-semibold text-slate-300">Team Name</label>
                <input
                  id="setting-team-name"
                  value={teamName}
                  onChange={e => setTeamName(e.target.value)}
                  placeholder="Your team name"
                  disabled={!writable}
                  className="h-9 w-full rounded-lg border border-border-subtle bg-elevated px-3 text-[13px] text-slate-100 placeholder-slate-500 transition outline-none focus:border-brand disabled:opacity-60"
                />
              </div>
              {writable ? (
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex min-h-[38px] cursor-pointer items-center justify-center rounded-lg bg-brand px-4 py-2 text-[13px] font-semibold text-white transition hover:bg-blue-500 disabled:opacity-50"
                >
                  {saving ? 'Saving…' : 'Save Settings'}
                </button>
              ) : (
                <div className="text-xs text-slate-400">Only administrators can edit team settings.</div>
              )}
            </form>

            <div className="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
              <div className="mb-4 flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-slate-100">System Information</span>
              </div>
              <div className="flex flex-col gap-2 text-[13px]">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-400">App Version</span>
                  <span className="font-semibold text-slate-100">1.0.0</span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-400">Schema Version</span>
                  <span className="font-semibold text-slate-100 tabular-nums">{SCHEMA_VERSION}</span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-400">Storage Engine</span>
                  <span className="font-semibold text-slate-100">IndexedDB + Supabase</span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-400">Browser</span>
                  <span className="truncate font-semibold text-slate-100">{browserLabel}</span>
                </div>
              </div>
            </div>
          </div>

          {writable && (
            <div className="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-slate-100">Danger Zone</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-slate-100">Reset All Data</div>
                  <div className="text-xs text-slate-400">
                    Permanently delete all matches, players, and stats. Cannot be undone.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleOpenReset}
                  className="inline-flex min-h-[38px] cursor-pointer items-center justify-center rounded-lg border border-rose-500/40 bg-rose-600/20 px-4 py-2 text-[13px] font-semibold text-rose-300 transition hover:bg-rose-600/30"
                >
                  Reset Database
                </button>
              </div>
            </div>
          )}

          <div className="rounded-2xl border border-border-subtle bg-surface p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-slate-100">About Storage</span>
            </div>
            <div className="space-y-1.5 text-xs leading-relaxed text-slate-300">
              <p>
                <strong className="text-slate-100">Active Storage:</strong> In-memory cache + IndexedDB (with automatic localStorage fallback) and background Supabase sync.
              </p>
              <p>
                <strong className="text-slate-100">Data Safety:</strong> Changes are saved locally immediately and queued for cloud sync when online. Create periodic JSON backups via <strong className="text-slate-100">Backup &amp; Restore</strong> for extra safety.
              </p>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
