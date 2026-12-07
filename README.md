# Basketball Stats Manager (BSM)

Offline-first Progressive Web App (PWA) built with Vite + Vanilla ES Modules, IndexedDB local cache, and Supabase background sync.

## Folder Structure

```text
stats/
├── index.html                    # App shell & module entry
├── package.json                  # Scripts & dependencies (Vite, PWA, Vitest, Supabase)
├── vite.config.js                # Vite + PWA Service Worker configuration
├── vercel.json                   # Vercel Vite build/output configuration
├── public/
│   └── icons/icon.svg            # App & PWA icon
├── tests/
│   └── stats.test.js             # Unit tests for statistics engine
└── src/
    ├── main.js                   # App bootstrap, CSS imports, PWA SW registration
    ├── css/
    │   ├── base.css              # CSS variables, typography, reset
    │   ├── layout.css            # Sidebar, topbar, responsive mobile drawer
    │   ├── components.css        # Cards, modals, tables, badges, buttons
    │   └── live-tracker.css      # Live game tracker UI
    └── js/
        ├── config/
        │   ├── constants.js      # App constants, Supabase config, filter options
        │   └── state.js          # Global UI/filter state
        ├── core/
        │   ├── db.js             # IndexedDB/localStorage cache + Supabase outbox sync
        │   ├── stats.js          # Box score & advanced basketball metrics
        │   ├── ui.js             # Modals, toasts, lazy route loader, shared UI helpers
        │   └── app.js            # App bootstrap & online/offline listeners
        ├── services/
        │   └── merge.js          # Team & player deduplication + persistent aliases
        └── views/                # Lazy-loaded feature modules
            ├── overview/         # dashboard.js
            ├── roster/           # players.js, teams.js, seasons.js
            ├── games/            # matches.js, live.js, manual-stats.js, boxscore.js
            ├── analytics/        # shot-chart.js, team-analytics.js, player-analytics.js
            ├── reports/          # history.js, export.js
            └── system/           # backup.js, sync.js, settings.js
```

## Development

```bash
npm install
npm run dev      # Start Vite dev server
npm test         # Run unit tests (Vitest)
npm run build    # Build production bundle into dist/
npm run preview  # Preview production build locally
```
