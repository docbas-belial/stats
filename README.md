# Your Stats — Basketball Stats Manager

Offline-first Progressive Web App (PWA) built with Vite, Tailwind CSS v4, IndexedDB local cache, and Supabase PostgreSQL background sync.

## Features

- **Overview:** Team, Players, Player Report, Tactical Board
- **Competition:** Live Competition, Matches, Scrimmage, Video Analysis (with FFmpeg & ONNX AI tracking)
- **Stats:** Box Score, Team Analytics, Player Analytics, Shooting Chart
- **System:** Report & Export, Sync Competitions (FIBA LiveStats & Fotogrit), Settings & Backup

## Folder Structure

```text
stats/
├── api/                          # Vercel serverless endpoints (fibalivestats, fotogrit, player-report)
├── public/                       # Static assets & PWA icons
├── supabase/                     # PostgreSQL migrations & schema
├── tests/                        # Vitest unit tests (24 files)
├── .github/workflows/ci.yml      # CI workflow
├── index.html                    # App shell & entry HTML
├── vite.config.js                # Vite, Tailwind v4, PWA & local API proxies
├── vercel.json                   # Vercel build/output configuration
├── eslint.config.js              # ESLint flat config
├── jsconfig.json                 # JS type-checking & @/* path alias config
└── src/
    ├── main.js                   # App bootstrap, CSS import, PWA registration
    ├── css/
    │   └── tailwind.css          # Tailwind v4 entry & @theme design tokens
    └── js/
        ├── app/                  # Auth, login, bootstrap & hash router
        ├── shared/
        │   ├── config/           # Constants & global UI filter state
        │   ├── db/               # IndexedDB cache, CRUD, schema & Supabase outbox sync
        │   ├── ui/               # Shared UI helpers, icons, active team & filter options
        │   └── utils/            # Match/player aggregation & basketball stats engine
        └── features/
            ├── board/            # Tactical board & SVG/image export
            ├── matches/          # Matches, competitions, H2H, leaderboard, manual stats
            ├── players/          # Player directory, teams, reports, report cards, share links
            ├── scrimmage/        # Scrimmage tracking & stats
            ├── stats/            # Box score, analytics, shot chart & heatmap
            ├── sync-export/      # Competition sync, backup, merge, settings & report export
            └── video-analysis/   # Video player, timeline, telestrator, AI tracking & export
```

## Setup & Development

```bash
npm install
cp .env.example .env   # Optional: set VITE_SUPABASE_URL & VITE_SUPABASE_KEY
npm run dev            # Start Vite dev server (includes local /api proxies)
```

## Scripts

```bash
npm run lint           # Run ESLint on src/ and tests/
npm test               # Run unit tests (Vitest)
npm run build          # Build production bundle into dist/
npm run preview        # Preview production build locally
```

## Environment Variables

See `.env.example`:

- `VITE_SUPABASE_URL` — Supabase project URL (optional override)
- `VITE_SUPABASE_KEY` — Supabase publishable/anon key (optional override)

## Data & Sync Notes

- Local-first storage uses IndexedDB with background outbox sync to Supabase.
- `game_events` is excluded from Supabase pulls to protect egress usage.
- `match_shots` is lazy-loaded and cached on demand.
