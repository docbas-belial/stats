# Basketball Stats Manager (BSM)

Static web application (no build step required) with localStorage cache and Supabase background sync.

## Folder Structure

```text
stats/
├── index.html                  # App shell & script loader
├── css/
│   ├── base.css                # CSS variables, typography, reset
│   ├── layout.css              # Sidebar, topbar, responsive grid
│   ├── components.css          # Cards, modals, tables, badges, buttons
│   └── live-tracker.css        # Live game tracker UI
└── js/
    ├── config/
    │   ├── constants.js        # App constants, Supabase config, filter options
    │   └── state.js            # Global UI/filter state
    ├── core/
    │   ├── db.js               # LocalStorage cache + Supabase outbox sync
    │   ├── stats.js            # Box score & advanced basketball metrics
    │   ├── ui.js               # Modals, toasts, shared UI helpers
    │   └── app.js              # Router, navigation & app bootstrap
    ├── services/
    │   └── merge.js            # Team & player deduplication + persistent aliases
    └── views/
        ├── overview/           # dashboard.js
        ├── roster/             # players.js, teams.js, seasons.js
        ├── games/              # matches.js, live.js, manual-stats.js, boxscore.js
        ├── analytics/          # shot-chart.js, team-analytics.js, player-analytics.js
        ├── reports/            # history.js, export.js
        └── system/             # backup.js, sync.js, settings.js
```

## Updating Periodically

- **Filter options / constants / Supabase config**: edit `js/config/constants.js`
- **Global filters & navigation state**: edit `js/config/state.js`
- **Team / Player merge rules & aliases**: edit `js/services/merge.js`
- **Individual pages**: edit the corresponding file in `js/views/<section>/`
