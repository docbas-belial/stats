import { lazy, Suspense, useEffect, useState } from 'react';

const TeamsPage = lazy(() => import('@/features/teams').then(m => ({ default: m.TeamsPage })));
const PlayersPage = lazy(() => import('@/features/players').then(m => ({ default: m.PlayersPage })));
const PlayerReportPage = lazy(() => import('@/features/players').then(m => ({ default: m.PlayerReportPage })));
const BoardPage = lazy(() => import('@/features/board').then(m => ({ default: m.BoardPage })));
const VideoAnalysisPage = lazy(() => import('@/features/video-analysis').then(m => ({ default: m.VideoAnalysisPage })));
const CompetitionsPage = lazy(() => import('@/features/competitions').then(m => ({ default: m.CompetitionsPage })));
const MatchesPage = lazy(() => import('@/features/matches').then(m => ({ default: m.MatchesPage })));
const ScrimmagePage = lazy(() => import('@/features/scrimmage').then(m => ({ default: m.ScrimmagePage })));
const TeamAnalyticsPage = lazy(() => import('@/features/stats').then(m => ({ default: m.TeamAnalyticsPage })));
const PlayerAnalyticsPage = lazy(() => import('@/features/stats').then(m => ({ default: m.PlayerAnalyticsPage })));
const BoxScoreListPage = lazy(() => import('@/features/stats').then(m => ({ default: m.BoxScoreListPage })));
const BoxScoreDetailPage = lazy(() => import('@/features/stats').then(m => ({ default: m.BoxScoreDetailPage })));
const ShotChartPage = lazy(() => import('@/features/stats').then(m => ({ default: m.ShotChartPage })));
const ExportPage = lazy(() => import('@/features/sync-export').then(m => ({ default: m.ExportPage })));
const SyncPage = lazy(() => import('@/features/sync-export').then(m => ({ default: m.SyncPage })));
const SettingsPage = lazy(() => import('@/features/settings').then(m => ({ default: m.SettingsPage })));

const REACT_ROUTE_SET = new Set([
  'team',
  'players',
  'player-report',
  'board',
  'live-competition',
  'matches',
  'scrimmage',
  'video-analysis',
  'team-analytics',
  'player-analytics',
  'boxscore-list',
  'boxscore-detail',
  'shotchart',
  'export',
  'sync',
  'settings',
]);

type ReactRouteId =
  | 'team'
  | 'players'
  | 'player-report'
  | 'board'
  | 'live-competition'
  | 'matches'
  | 'scrimmage'
  | 'video-analysis'
  | 'team-analytics'
  | 'player-analytics'
  | 'boxscore-list'
  | 'boxscore-detail'
  | 'shotchart'
  | 'export'
  | 'sync'
  | 'settings'
  | null;

function RouteFallback() {
  return (
    <div className="loading">
      <div className="spinner" />
      <span>Loading…</span>
    </div>
  );
}

/**
 * Mount boundary between lazy-loaded React routes and legacy Vanilla JS views.
 * Legacy routes continue rendering into `#content` without touching React's DOM.
 */
export function LegacyRouteHost() {
  const [reactRoute, setReactRoute] = useState<ReactRouteId>(null);

  useEffect(() => {
    const handleRouteChange = (event: Event) => {
      const detail = (event as CustomEvent<{ pageId?: string | null }>).detail;
      const pageId = detail?.pageId;
      if (pageId && REACT_ROUTE_SET.has(pageId)) {
        setReactRoute(pageId as ReactRouteId);
      } else {
        setReactRoute(null);
      }
    };
    window.addEventListener('ys:route-change', handleRouteChange);
    return () => window.removeEventListener('ys:route-change', handleRouteChange);
  }, []);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-3.5 pt-4 pb-[calc(72px+env(safe-area-inset-bottom,0px))] md:px-6 md:pt-5 md:pb-6">
      <Suspense fallback={<RouteFallback />}>
        {reactRoute === 'team' && <TeamsPage />}
        {reactRoute === 'players' && <PlayersPage />}
        {reactRoute === 'player-report' && <PlayerReportPage />}
        {reactRoute === 'board' && <BoardPage />}
        {reactRoute === 'live-competition' && <CompetitionsPage />}
        {reactRoute === 'matches' && <MatchesPage />}
        {reactRoute === 'scrimmage' && <ScrimmagePage />}
        {reactRoute === 'video-analysis' && <VideoAnalysisPage />}
        {reactRoute === 'team-analytics' && <TeamAnalyticsPage />}
        {reactRoute === 'player-analytics' && <PlayerAnalyticsPage />}
        {reactRoute === 'boxscore-list' && <BoxScoreListPage />}
        {reactRoute === 'boxscore-detail' && <BoxScoreDetailPage />}
        {reactRoute === 'shotchart' && <ShotChartPage />}
        {reactRoute === 'export' && <ExportPage />}
        {reactRoute === 'sync' && <SyncPage />}
        {reactRoute === 'settings' && <SettingsPage />}
      </Suspense>
      <div id="content" className={reactRoute ? 'hidden' : ''} />
    </div>
  );
}
