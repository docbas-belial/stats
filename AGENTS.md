# AGENTS.md — Your Stats (`stats`)

## Token & Execution Rules (Strict)
- **Minimal context:** Never read `dist/`, `node_modules/`, `.agents/`, `.hermes/`, or `skills/` unless explicitly asked. Use targeted search (`rg`) or line-range reads instead of dumping full files.
- **No bloat:** Do not restate the user's prompt, write pre-edit essays, or run multi-pass self-audits. Apply surgical edits directly.
- **Terse replies:** Report only files changed, root cause (1–2 lines), and verification pass/fail. Never paste full passing test/build logs.
- **Scope lock:** Touch only files required for the request. No unsolicited refactoring or formatting churn.

## Tech Stack & Structure
- **Stack:** Vite + Vanilla JS (ES Modules), IndexedDB (`src/js/shared/db/`) + Supabase PostgreSQL (`supabase/`), Vercel (`api/`).
- **Layout:**
  - `src/js/app/` — `main.js`, `router.js`, `auth.js`, `login.js`
  - `src/js/shared/` — `config/` (`state`, `constants`), `db/` (`index`, `schema`, `cache`, `sync`, `crud`), `ui/` (`ui`, `icons`, `filter-options`, `active-team`), `utils/` (`match-utils`, `stats`)
  - `src/js/features/` — `video-analysis/`, `players/` (`directory/`, `report/`, `teams`, `share-player`), `matches/` (`competitions`, `live`, `manual-stats`, `h2h`, `leaderboard`), `stats/` (`boxscore/`, `shot-chart/`, `shot-heatmap`, `team-analytics`, `player-analytics`), `sync-export/` (`sync/`, `export/`, `tab-export/`, `competition-sync`, `merge`, `backup`, `settings`)
  - `tests/` — Vitest unit tests

## Domain & Data Guardrails
- **Language:** All UI text, error/toast messages, and code comments must be in **English**.
- **Categories:** `BSM_LEVELS` = `Elementary`, `Junior High School`, `Senior High School`, `Universitas`, `Club` (`U8`–`U18`). `MIX` gender is allowed only when level is `Club` or `Elementary`.
- **Supabase Egress Protection:** Keep `game_events` excluded from Supabase pulls (`SKIP_PULL_STORES`), exclude `gs_match_*`, `share_token_*`, and `share_player_*` from settings sync, and keep `match_shots` lazy-loaded/cached.
- **FIBA Court Geometry:** Full court = `2800x1500`, half court = `1500x1400` (`100 units = 1m`).

## Verification
- After code changes, run: `npm run lint; if ($?) { npm test }; if ($?) { npm run build }`
- Do not run verification commands for docs-only or read-only questions.
- Stop after 2 failed fix attempts on lint/test and report the exact error.

## UI & Tailwind v4 Guardrails
- **Tailwind v4 & Tokens:** Prefer Tailwind CSS v4 utilities and `@theme` tokens (`bg-surface`, `bg-card`, `bg-elevated`, `border-subtle`, `text-brand-light`, `text-amber-court`) in `src/css/tailwind.css`; never inject `<style>` tags inside JS view files.
- **Icons & Clean Copy:** Never use raw emojis in buttons, table actions, headers, or empty states; use SVG helpers from `src/js/shared/ui/icons.js`. Never expose dev jargon (`SHARED SCOPE`, `BAYESIAN`, `MOCK`) in UI labels.
- **Export Safe Zone (`html-to-image`):** In `src/js/features/players/player-report-cards.js` (and `report-cards/`), `player-report.js`, and `shot-heatmap.js`, keep fixed pixel dimensions (`1120x630`, `1080x1350`), explicit SVG attributes, and avoid `backdrop-blur-*` inside export containers.
