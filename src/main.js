import './css/tailwind.css';

import { registerSW } from 'virtual:pwa-register';

import * as constants from './js/shared/config/constants.js';
import { state } from './js/shared/config/state.js';
import * as db from './js/shared/db/index.js';
import * as stats from './js/shared/utils/stats.js';
import * as ui from './js/shared/ui/ui.js';
import * as router from './js/app/router.js';

const loadMerge = () => import('./js/features/sync-export/merge.js');
const lazyMerge = {
  showMergeTeamsModal: (...args) => loadMerge().then(m => m.showMergeTeamsModal(...args)),
  mergeTeams: (...args) => loadMerge().then(m => m.mergeTeams(...args)),
  showMergePlayersModal: (...args) => loadMerge().then(m => m.showMergePlayersModal(...args)),
  mergePlayers: (...args) => loadMerge().then(m => m.mergePlayers(...args)),
  autoMergeObviousDuplicates: (...args) => loadMerge().then(m => m.autoMergeObviousDuplicates(...args)),
};

// Expose shared core APIs on window for inline handlers & lazy-loaded views
Object.assign(window, constants, { state }, db, stats, ui, router, lazyMerge);

// Register PWA Service Worker for offline support & instant updates
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    updateSW(true);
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

// Boot application
import './js/app/main.js';
