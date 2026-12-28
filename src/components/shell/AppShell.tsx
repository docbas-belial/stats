import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { BottomNav } from './BottomNav';
import { LegacyRouteHost } from './LegacyRouteHost';

export function AppShell() {
  return (
    <div id="app" className="h-dvh overflow-hidden" style={{ display: 'none' }}>
      <Sidebar />
      <main id="main" className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg-base)]">
        <Topbar />
        <LegacyRouteHost />
        <BottomNav />
      </main>
    </div>
  );
}
