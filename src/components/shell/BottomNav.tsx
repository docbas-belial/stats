export function BottomNav() {
  return (
    <nav
      id="bottom-nav"
      aria-label="Quick navigation"
      className="fixed inset-x-0 bottom-0 z-30 flex items-stretch justify-around border-t border-border-subtle bg-surface px-1 pt-1 pb-[env(safe-area-inset-bottom,0px)] md:hidden"
    />
  );
}
