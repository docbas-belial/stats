import { useEffect, useState } from 'react';
import { CompetitionsPage } from '@/features/competitions';
import { MatchesPage } from '@/features/matches';
import { PlayersPage } from '@/features/players';
import { ScrimmagePage } from '@/features/scrimmage';
import { TeamsPage } from '@/features/teams';

type ReactRouteId = 'team' | 'players' | 'live-competition' | 'matches' | 'scrimmage' | null;

/**
 * Mount boundary between React-migrated routes and legacy Vanilla JS views.
 * Legacy routes continue rendering into `#content` without touching React's DOM.
 */
export function LegacyRouteHost() {
  const [reactRoute, setReactRoute] = useState<ReactRouteId>(null);

  useEffect(() => {
    const handleRouteChange = (event: Event) => {
      const detail = (event as CustomEvent<{ pageId?: string | null }>).detail;
      const pageId = detail?.pageId;
      if (
        pageId === 'team'
        || pageId === 'players'
        || pageId === 'live-competition'
        || pageId === 'matches'
        || pageId === 'scrimmage'
      ) {
        setReactRoute(pageId);
      } else {
        setReactRoute(null);
      }
    };
    window.addEventListener('ys:route-change', handleRouteChange);
    return () => window.removeEventListener('ys:route-change', handleRouteChange);
  }, []);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-3.5 pt-4 pb-[calc(72px+env(safe-area-inset-bottom,0px))] md:px-6 md:pt-5 md:pb-6">
      {reactRoute === 'team' && <TeamsPage />}
      {reactRoute === 'players' && <PlayersPage />}
      {reactRoute === 'live-competition' && <CompetitionsPage />}
      {reactRoute === 'matches' && <MatchesPage />}
      {reactRoute === 'scrimmage' && <ScrimmagePage />}
      <div id="content" className={reactRoute ? 'hidden' : ''} />
    </div>
  );
}
