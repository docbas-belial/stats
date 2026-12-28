export function DbInitScreen() {
  return (
    <div id="db-init" className="db-init-screen">
      <img
        src="/images/your-stats-logo.webp"
        alt="Your Stats"
        width={240}
        height={160}
        fetchPriority="high"
        decoding="async"
        className="mb-1 h-auto max-w-[210px]"
      />
      <div className="text-[15px] font-semibold text-zinc-300">Basketball Stats Manager</div>
      <div id="init-status" className="text-[13px] text-zinc-400">Initializing database…</div>
      <div className="w-[260px] max-w-full">
        <div className="progress-bar h-1">
          <div className="progress-fill w-0" id="init-progress" />
        </div>
      </div>
      <div id="init-error" className="hidden max-w-[400px] text-xs text-red-400" />
    </div>
  );
}
