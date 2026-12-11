-- ============================================================
-- Supabase migration: match_shots (FIBA LiveStats shot chart)
-- ====================
-- Run this once against the Supabase project before shot data can be
-- synced to the cloud. The client app (src/js/core/db.js) treats
-- `match_shots` as a regular store: reads/writes hit the local IndexedDB
-- cache instantly and changes are flushed to Supabase via the outbox.
-- Until this migration is applied, shot fetch/save failures are skipped
-- gracefully so competition sync never breaks.

create table if not exists public.match_shots (
  id text primary key,                 -- ${gsMatchId}|${shotIndex}
  gs_match_id text not null,
  competition_id text not null,
  team_name text not null,
  team_code text,
  player_number integer,
  player_name text,
  quarter integer,
  made boolean not null,
  shot_type text check (shot_type in ('2PT','3PT')),
  norm_x double precision not null,    -- normalized 0..50 (left half-court)
  norm_y double precision not null,    -- normalized 0..100
  synced_at timestamptz default now()
);

create index if not exists match_shots_gs_match_id_idx on public.match_shots (gs_match_id);
create index if not exists match_shots_competition_id_idx on public.match_shots (competition_id);

alter table public.match_shots enable row level security;

create policy "match_shots allow all anon"
  on public.match_shots for all
  to anon
  using (true) with check (true);

create policy "match_shots allow all authenticated"
  on public.match_shots for all
  to authenticated
  using (true) with check (true);

comment on table public.match_shots is 'FIBA LiveStats normalized shot chart data (half-court 0..50 x 0..100). Idempotent per gs_match_id.';