# DESIGN.md: Your Stats

> Direction for the Your Stats basketball statistics & analytics PWA. Apply alongside `AGENTS.md` and the `antislop` filter.

## 1. Identity & Design Read

**Broadcast Scoreboard & Coaching Ledger** for coaches, team staff, and analysts working courtside or reviewing film offline. Crisp, high-contrast, dense with stats, fast to scan under arena lighting or on a phone.

- **Dial:** `ENERGY 1 / RHYTHM 2 / MOTION 1`
  - **ENERGY 1 (Calm):** Utilitarian precision over flashy hype.
  - **RHYTHM 2 (Balanced):** Predictable grids for filters and tables, broken deliberately by court visuals, scoreboard headers, and detail views.
  - **MOTION 1 (Minimal):** Functional hover, drawer, and state transitions only. No floating, bouncing, or decorative pulse effects.
- **Identity motif:** Scoreboard precision (tabular numbers, crisp `1px` borders, compact radii, FIBA court geometry at `28:15` / `15:14`).

## 2. Color System

Keep active UI colors tight. Use Tailwind `@theme` tokens from `src/css/tailwind.css`.

- **Surfaces & Borders (Neutral, Zinc base in `@theme`):**
  - App background: `bg-surface` (`#09090b`)
  - Card surface: `bg-card` (`#111114`)
  - Elevated control/hover: `bg-elevated` (`#18181b`)
  - Hairline divider/border: `border-border-subtle` / `border-subtle` (`#27272a`)
  - Text hierarchy: primary `#f4f4f5`, secondary `#d4d4d8`, muted `#a1a1aa`
  - *Migration note:* Existing views mix `slate-*` and `zinc-*`. New and edited code should converge on `@theme` surface/border tokens and `zinc` neutrals rather than introducing extra gray families.
- **Brand / Primary:**
  - `bg-brand` (`#2563eb`) and `text-brand-light` (`#38bdf8`): active tabs, selected team/home side, interactive focus highlights.
- **Accent:**
  - `amber-court` (`#f59e0b`): primary CTAs (`Sign In`), key callouts, away/contrast highlight.
- **Semantic (data meaning only):**
  - Positive / Made / Win / Synced: `emerald` (`#10b981` / `#34d399`)
  - Negative / Missed / Loss / Error: `rose` (`#ef4444` / `#f87171`)
- **Avoid:** Decorative `violet`, `purple`, `fuchsia`, `indigo`, `pink`, `lime`, `teal`, or arbitrary `cyan` accents on table columns. Use font weight and neutral contrast instead of rainbow stat columns.

## 3. Typography

- **Sans:** `'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`, chosen for compact legibility in multi-column box scores and consistent glyph widths across desktop and mobile export cards.
- **Mono:** `'JetBrains Mono', ui-monospace, SFMono-Regular, monospace`, used strictly for numeric/tabular stat columns, jersey numbers, clock times, and scoreboards. Always pair with `tabular-nums`.
- **Minimum size:** `12px–13px` for table cells and body prose; `11px` only for compact table headers and dense metadata. Avoid `10px` outside tiny status pills.
- **Letter spacing:** Keep tracking tight/normal for headings and `tracking-wide` max for uppercase table headers. Avoid `tracking-widest` and decorative uppercase eyebrow labels above H1 headings.

## 4. Elevation, Borders, Radius & Decoration

- **Elevation:** Prefer `1px` borders over heavy drop shadows. Reserve shadows for floating popovers, toasts, and modals.
- **Radius:** Use restrained radii (`rounded-md` 6px, `rounded-lg` 10px, `rounded-xl` 12–14px). Reserve `rounded-full` for shot dots, avatars, and true progress tracks (not every button or badge).
- **Avoid without explicit functional purpose:**
  - Blueprint/graph-paper grid backgrounds and decorative radial glow orbs.
  - Glow shadows on shot chart dots (use solid dots with high-contrast borders so overlapping shots stay readable).
  - `backdrop-blur` overlays on modals (use solid translucent scrims like `bg-slate-950/85` / `bg-surface/90` for better mobile GPU performance and cleaner contrast).
  - Thick colored left-edge stripes on generic cards/banners (reserve left border accents only for transient toast status types).

## 5. Interaction, Accessibility & States

- **Semantics:** Actions must be native `<button type="button">` and navigation must be `<a href>` (or router-managed buttons). Never use clickable `<div>`/`<span>` without full keyboard support.
- **Keyboard & Focus:** Keep `:focus-visible` outlines clear (`2px solid #60a5fa`). Never use `focus:outline-none` without an equally visible replacement (`focus:border-brand` or `focus-visible:ring-1`). Every modal must close on `Escape`.
- **Touch targets:** Aim for at least `40–44px` hit areas on mobile controls and bottom navigation.
- **Data states:** Every data-driven view must explicitly handle **empty**, **loading**, and **error** states.
- **Motion:** Honor `prefers-reduced-motion: reduce`.

## 6. Copy, Icons & Export Safe Zone

- **Copy:** English only for UI text, errors, and comments. Never use em dashes (`—`) in prose, titles, dropdown placeholders, or toasts (use `:`, `,`, `.`, or parentheses; reserve `—` strictly for empty stat values like `fmtStat(null)`). No dev jargon (`SHARED SCOPE`, `BAYESIAN`, `MOCK`) in UI labels.
- **Icons:** Inline SVG helpers from `src/shared/ui/icons.js` only. No raw emojis or decorative Unicode glyphs (`✕`, unnecessary `→`) in UI or exports.
- **Export cards (`html-to-image`):** Keep fixed pixel dimensions (`1080×1350`, `1600×900`, `1120×630`), explicit SVG attributes, solid dark surfaces with crisp structural borders, and zero `backdrop-blur-*` inside export containers.
- **FIBA court geometry:** Full court `2800×1500`, half court `1500×1400` (`100 units = 1m`).
