export function Topbar() {
  return (
    <header
      id="topbar"
      className="flex h-[60px] shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-surface px-3 lg:hidden"
    >
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          id="sidebar-toggle-btn"
          className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-border-subtle bg-elevated px-2.5 text-[13px] font-semibold text-slate-100 transition-colors duration-150 hover:border-slate-600 hover:bg-card lg:hidden"
          onClick={() => window.toggleSidebar?.()}
          aria-label="Toggle navigation menu"
          aria-expanded="false"
          aria-controls="sidebar"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
          <span className="hidden sm:inline">Menu</span>
        </button>
        <h1 className="truncate text-base font-bold text-slate-100" id="page-title">Team</h1>
      </div>
      <div className="flex shrink-0 items-center gap-2" id="topbar-actions" />
    </header>
  );
}
