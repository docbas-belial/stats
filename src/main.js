import './css/base.css';
import './css/tailwind.css';
import './css/layout.css';
import './css/buttons.css';
import './css/cards.css';
import './css/tables.css';
import './css/forms.css';
import './css/feedback.css';
import './css/utilities.css';
import './css/visualizations.css';
import './css/responsive.css';
import './css/live-tracker.css';

import { registerSW } from 'virtual:pwa-register';

import * as constants from './js/config/constants.js';
import { state } from './js/config/state.js';
import * as db from './js/core/db.js';
import * as stats from './js/core/stats.js';
import * as ui from './js/core/ui.js';
import * as merge from './js/services/merge.js';

// Expose shared core APIs on window for inline handlers & lazy-loaded views
Object.assign(window, constants, { state }, db, stats, ui, merge);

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
import './js/core/app.js';
