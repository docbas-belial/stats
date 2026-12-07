import './css/base.css';
import './css/layout.css';
import './css/components.css';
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

// Register PWA Service Worker for offline support & instant repeat loads
registerSW({
  immediate: true,
  onNeedRefresh() {
    ui.toast('Update available — reload the page when ready to apply.', 'info');
  },
});

// Boot application
import './js/core/app.js';
