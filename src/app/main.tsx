import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';

import '../css/tailwind.css';

import * as constants from '@/js/shared/config/constants.js';
import { state } from '@/js/shared/config/state.js';
import * as db from '@/js/shared/db/index.js';
import * as stats from '@/js/shared/utils/stats.js';
import * as ui from '@/js/shared/ui/ui.js';
import * as router from '@/js/app/router.js';
import { App } from './App';

const loadMerge = () => import('@/js/features/sync-export/merge.js');
const lazyMerge = {
  showMergeTeamsModal: () => loadMerge().then(m => m.showMergeTeamsModal()),
  mergeTeams: (sourceTeam: string, targetTeam: string, reopenModal?: boolean, silent?: boolean) =>
    loadMerge().then(m => m.mergeTeams(sourceTeam, targetTeam, reopenModal, silent)),
  showMergePlayersModal: () => loadMerge().then(m => m.showMergePlayersModal()),
  mergePlayers: (sourceId: string, targetId: string, reopenModal?: boolean, silent?: boolean) =>
    loadMerge().then(m => m.mergePlayers(sourceId, targetId, reopenModal, silent)),
  autoMergeObviousDuplicates: () => loadMerge().then(m => m.autoMergeObviousDuplicates()),
};

// Expose shared core APIs on window for legacy inline handlers & unmigrated views
Object.assign(window, constants, { state }, db, stats, ui, router, lazyMerge);

// Register PWA Service Worker for offline support & instant updates
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    void updateSW(true);
  },
  onRegisteredSW(_swUrl, registration) {
    if (!registration) return;
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && navigator.onLine) {
        registration.update().catch(() => {});
      }
    });
  },
});

if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  let refreshing = false;
  let hasController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hasController) {
      hasController = true;
      return;
    }
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });
}

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
