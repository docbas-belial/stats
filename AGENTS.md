# AGENTS.md — Your Stats (`stats`)

## Token & Execution Rules (Strict)
- **Minimal context:** Never read `dist/`, `node_modules/`, `.agents/`, `.hermes/`, or `skills/` unless explicitly asked. Use targeted search (`rg`) or line-range reads instead of dumping full files.
- **No bloat:** Do not restate the user's prompt, write pre-edit essays, or run multi-pass self-audits. Apply surgical edits directly.
- **Terse replies:** Report only files changed, root cause (1–2 lines), and verification pass/fail. Never paste full passing test/build logs.
- **Scope lock:** Touch only files required for the request. No unsolicited refactoring or formatting churn.

## Tech Stack & Structure
- **Stack:** Vite + Vanilla JS (ES Modules), IndexedDB (`src/js/core/db.js`) + Supabase PostgreSQL (`supabase/`), Vercel (`api/`).
- **Layout:**
  - `src/js/config/` — `state.js`, `constants.js`
  - `src/js/core/` — `db.js`, `ui.js`, `match-utils.js`
  - `src/js/services/` — `competition-sync.js`, `shot-heatmap.js`, `player-report*.js`
  - `src/js/views/` — `overview/`, `roster/`, `games/`, `analytics/`, `reports/`, `public/`, `system/`
  - `tests/` — Vitest unit tests

## Domain & Data Guardrails
- **Language:** All UI text, error/toast messages, and code comments must be in **English**.
- **Categories:** `BSM_LEVELS` = `Elementary`, `Junior High School`, `Senior High School`, `Universitas`, `Club` (`U8`–`U18`). `MIX` gender is allowed only when level is `Club` or `Elementary`.
- **Supabase Egress Protection:** Keep `game_events` excluded from Supabase pulls (`SKIP_PULL_STORES`), exclude `gs_match_*` and `share_token_*` from settings sync, and keep `match_shots` lazy-loaded/cached.
- **FIBA Court Geometry:** Full court = `2800x1500`, half court = `1500x1400` (`100 units = 1m`).

## Verification
- After code changes, run: `npm run lint; if ($?) { npm test }; if ($?) { npm run build }`
- Do not run verification commands for docs-only or read-only questions.
- Stop after 2 failed fix attempts on lint/test and report the exact error.
