-- Add scoring breakdown columns (from FIBA LiveStats data.json) to team_match_stats.
-- Keep columns nullable so NULL distinguishes unsynced rows from a true 0 score.

ALTER TABLE public.team_match_stats
  ADD COLUMN IF NOT EXISTS pts_paint integer,
  ADD COLUMN IF NOT EXISTS pts_from_tov integer,
  ADD COLUMN IF NOT EXISTS pts_fastbreak integer,
  ADD COLUMN IF NOT EXISTS pts_second_chance integer,
  ADD COLUMN IF NOT EXISTS pts_bench integer;
