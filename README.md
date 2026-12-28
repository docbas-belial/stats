# Your Stats — Basketball Stats Manager

Offline-first Progressive Web App (PWA) built with **Vite 6**, **React 19**, **TypeScript**, **Tailwind CSS v4**, IndexedDB local cache, and Supabase PostgreSQL background sync.

## Features

- **Overview:** Team, Players, Player Report, Tactical Board
- **Competition:** Live Competition, Matches (List, H2H, Leaderboard), Scrimmage, Video Analysis (FFmpeg & ONNX AI tracking)
- **Stats:** Box Score (List & Detail), Team Analytics, Player Analytics, Shooting Chart
- **System:** Report & Export (PNG / PDF / CSV / JSON), Sync Competitions (FIBA LiveStats & Fotogrit), Settings & Backup

## Folder Structure

```text
stats/
├── api/                          # Vercel serverless endpoints (fibalivestats, fotogrit, player-report)
├── public/                       # Static assets & PWA icons
├── supabase/                     # PostgreSQL migrations & schema
├── tests/                        # Vitest unit tests (24 files)
├── .github/workflows/ci.yml      # CI workflow
├── index.html                    # Minimal HTML mount (#root)
├── vite.config.js                # Vite, React, Tailwind v4, PWA & local API proxies
├── tsconfig.json                 # TypeScript strict config (@/* -> src/*)
├── jsconfig.json                 # JS config & @/* path alias
├── eslint.config.js              # ESLint flat config
└── src/
    ├── app/                      # React entry (main.tsx) & root component (App.tsx)
    ├── components/
    │   ├── shell/                # AppShell, Sidebar, Topbar, BottomNav, Modal/Toast providers
    │   └── ui/                   # Reusable React UI (FilterBar, Icons, FibaFullCourtSvg)
    ├── features/                 # Lazy-loaded React route pages
    │   ├── board/                # Tactical board route
    │   ├── competitions/         # Live Competition Center
    │   ├── matches/              # Matches, H2H, Leaderboard & Match modal
    │   ├── players/              # Players Directory, table, form modal & Player Report
    │   ├── scrimmage/            # Scrimmage tracking & modals
    │   ├── settings/             # System Settings & Reset modal
    │   ├── stats/                # Box Score (list & detail), Team/Player Analytics, Shot Chart
    │   ├── sync-export/          # Report & Export and Sync Competitions routes
    │   ├── teams/                # Team Profile & leaders
    │   └── video-analysis/       # Video Analysis studio route
    ├── shared/
    │   └── hooks/                # Reusable React hooks (useFilterScope)
    ├── types/                    # Shared TypeScript domain & global types
    ├── css/
    │   └── tailwind.css          # Tailwind v4 entry & @theme design tokens
    └── js/                       # Core engines, IndexedDB/Supabase sync & legacy modules
        ├── app/                  # Auth, login, bootstrap & hash router
        ├── shared/               # Constants, state, DB/sync, UI helpers & stats engine
        └── features/             # Domain engines & export/canvas modules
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
npm run typecheck      # Run TypeScript check (tsc --noEmit)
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
