export function Sidebar() {
  return (
    <>
      <div
        id="sidebar-backdrop"
        className="hidden fixed inset-0 z-30 bg-slate-950/80 lg:hidden"
        onClick={() => window.toggleSidebar?.(false)}
      />
      <nav
        id="sidebar"
        aria-label="Main navigation"
        className="fixed inset-y-0 left-0 z-40 flex w-[260px] -translate-x-full flex-col overflow-hidden border-r border-border-subtle bg-surface shadow-xl transition-transform duration-200 ease-out lg:static lg:z-10 lg:w-[232px] lg:shrink-0 lg:translate-x-0 lg:shadow-none"
      >
        <div className="flex h-14 shrink-0 items-center border-b border-border-subtle px-4">
          <div className="flex items-center gap-2.5 text-sm font-extrabold tracking-wider text-slate-100">
            <img src="/icons/icon-48.webp" alt="" width={24} height={24} className="rounded-md" />
            <span>YOUR STATS</span>
          </div>
        </div>

        <div className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-2 pt-2.5 pb-4" id="nav-menu" />

        <div className="flex shrink-0 flex-col gap-1 border-t border-border-subtle px-3 py-2">
          <div
            id="auth-user-row"
            className="hidden items-center justify-between gap-2 rounded-md border border-border-subtle/70 bg-elevated/60 px-1.5 py-1"
          >
            <div className="flex min-w-0 items-center gap-1.5">
              <span
                id="auth-user-role"
                className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
              />
              <span
                id="auth-user-email"
                className="truncate text-[11px] font-medium text-zinc-300"
                title=""
              />
            </div>
            <button
              id="btn-sign-out"
              type="button"
              onClick={() => { void window.signOutApp?.(); }}
              title="Sign out"
              className="shrink-0 cursor-pointer text-[11px] font-medium text-zinc-400 transition-colors hover:text-rose-400"
            >
              Sign out
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 px-1 py-0.5 text-[11px] text-zinc-400">
            <button
              type="button"
              className="inline-flex min-w-0 appearance-none cursor-pointer items-center gap-1.5 rounded border-0 bg-transparent px-1 py-0.5 text-left text-[11px] text-zinc-400 transition-colors duration-150 hover:bg-elevated hover:text-zinc-100"
              onClick={() => { void window.forceSyncNow?.(); }}
              title="Click to sync with Supabase server"
            >
              <span className="status-dot" id="dot-db" />
              <span id="status-db" className="truncate">Database</span>
            </button>
            <div className="inline-flex shrink-0 items-center gap-1.5 px-1 py-0.5 text-[11px] text-zinc-400">
              <span className="status-dot" id="dot-offline" />
              <span id="status-offline">Offline</span>
            </div>
            <span className="hidden" aria-hidden="true">
              <span className="status-dot" id="dot-backup" />
              <span id="status-backup">No backup yet</span>
            </span>
          </div>
        </div>
      </nav>
    </>
  );
}
