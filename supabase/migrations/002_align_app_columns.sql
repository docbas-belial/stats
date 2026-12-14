-- Add columns expected by the current app without changing existing rows.
-- Keep new fields nullable so existing records remain valid.

ALTER TABLE public.match_rosters
  ADD COLUMN IF NOT EXISTS number text,
  ADD COLUMN IF NOT EXISTS jersey_number text,
  ADD COLUMN IF NOT EXISTS updated_at text;

ALTER TABLE public.matches
  ADD COLUMN IF NOT EXISTS current_period integer;

ALTER TABLE public.period_scores
  ADD COLUMN IF NOT EXISTS updated_at text;

ALTER TABLE public.player_match_stats
  ADD COLUMN IF NOT EXISTS trb integer,
  ADD COLUMN IF NOT EXISTS updated_at text;

ALTER TABLE public.team_match_stats
  ADD COLUMN IF NOT EXISTS team_id text,
  ADD COLUMN IF NOT EXISTS team_name text,
  ADD COLUMN IF NOT EXISTS pts integer,
  ADD COLUMN IF NOT EXISTS fgm integer,
  ADD COLUMN IF NOT EXISTS fga integer,
  ADD COLUMN IF NOT EXISTS pm2 integer,
  ADD COLUMN IF NOT EXISTS pa2 integer,
  ADD COLUMN IF NOT EXISTS pm3 integer,
  ADD COLUMN IF NOT EXISTS pa3 integer,
  ADD COLUMN IF NOT EXISTS ftm integer,
  ADD COLUMN IF NOT EXISTS fta integer,
  ADD COLUMN IF NOT EXISTS orb integer,
  ADD COLUMN IF NOT EXISTS drb integer,
  ADD COLUMN IF NOT EXISTS trb integer,
  ADD COLUMN IF NOT EXISTS ast integer,
  ADD COLUMN IF NOT EXISTS stl integer,
  ADD COLUMN IF NOT EXISTS blk integer,
  ADD COLUMN IF NOT EXISTS tov integer,
  ADD COLUMN IF NOT EXISTS pf integer,
  ADD COLUMN IF NOT EXISTS updated_at text;
