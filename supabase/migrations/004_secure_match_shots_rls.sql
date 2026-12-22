-- Restrict match_shots writes to admins while preserving public read access.
DROP POLICY IF EXISTS "match_shots allow all anon" ON public.match_shots;
DROP POLICY IF EXISTS "match_shots allow all authenticated" ON public.match_shots;

CREATE POLICY "match_shots read all"
  ON public.match_shots FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "match_shots insert admin"
  ON public.match_shots FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

CREATE POLICY "match_shots update admin"
  ON public.match_shots FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "match_shots delete admin"
  ON public.match_shots FOR DELETE
  TO authenticated
  USING (public.is_admin());
