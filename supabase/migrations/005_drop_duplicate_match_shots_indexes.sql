-- Drop duplicate indexes on public.match_shots identified by Supabase database linter.
DROP INDEX IF EXISTS public.idx_match_shots_gs_match_id;
DROP INDEX IF EXISTS public.idx_match_shots_competition_id;
