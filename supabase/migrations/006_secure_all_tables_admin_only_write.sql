-- Lock down all remaining public tables to admin-only writes.
-- Keeps SELECT open for anon/authenticated on public-report/app tables,
-- restricts game_events SELECT to authenticated, and restricts audit_log
-- and backup_history strictly to admins.

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'players',
    'matches',
    'match_rosters',
    'player_match_stats',
    'team_match_stats',
    'period_scores',
    'seasons',
    'competitions',
    'settings'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "public_all" ON public.%I;', tbl);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO anon, authenticated USING (true);', tbl || '_read_all', tbl);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (public.is_admin());', tbl || '_insert_admin', tbl);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());', tbl || '_update_admin', tbl);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (public.is_admin());', tbl || '_delete_admin', tbl);
  END LOOP;
END $$;

DROP POLICY IF EXISTS "public_all" ON public.game_events;
CREATE POLICY "game_events_read_authenticated"
  ON public.game_events FOR SELECT
  TO authenticated
  USING (true);
CREATE POLICY "game_events_insert_admin"
  ON public.game_events FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());
CREATE POLICY "game_events_update_admin"
  ON public.game_events FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());
CREATE POLICY "game_events_delete_admin"
  ON public.game_events FOR DELETE
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "public_all" ON public.audit_log;
CREATE POLICY "audit_log_admin_all"
  ON public.audit_log FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "public_all" ON public.backup_history;
CREATE POLICY "backup_history_admin_all"
  ON public.backup_history FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());
