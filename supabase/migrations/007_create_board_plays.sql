-- Per-account strategy board plays with strict RLS isolation.
-- Regular users are capped at 100 active plays and 500 KB per play payload.
-- Admin accounts (public.is_admin() = true) are exempt from user quotas.

CREATE TABLE IF NOT EXISTS public.board_plays (
  id text NOT NULL,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  court_mode text NOT NULL DEFAULT 'half' CHECK (court_mode IN ('half', 'full')),
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_board_plays_user_updated
  ON public.board_plays (user_id, updated_at DESC);

ALTER TABLE public.board_plays ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "board_plays_select_own" ON public.board_plays;
CREATE POLICY "board_plays_select_own"
  ON public.board_plays FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "board_plays_insert_own" ON public.board_plays;
CREATE POLICY "board_plays_insert_own"
  ON public.board_plays FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "board_plays_update_own" ON public.board_plays;
CREATE POLICY "board_plays_update_own"
  ON public.board_plays FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "board_plays_delete_own" ON public.board_plays;
CREATE POLICY "board_plays_delete_own"
  ON public.board_plays FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.enforce_board_play_limits()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  active_count integer;
  payload_bytes integer;
  max_plays constant integer := 100;
  max_bytes constant integer := 512000;
BEGIN
  -- Admin accounts bypass per-user quotas.
  IF public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.deleted_at IS NULL THEN
    payload_bytes := octet_length(COALESCE(NEW.data, '{}'::jsonb)::text);
    IF payload_bytes > max_bytes THEN
      RAISE EXCEPTION 'Play exceeds the 500 KB limit for standard accounts.'
        USING ERRCODE = 'check_violation';
    END IF;

    IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND OLD.deleted_at IS NOT NULL) THEN
      SELECT count(*)
      INTO active_count
      FROM public.board_plays
      WHERE user_id = NEW.user_id
        AND deleted_at IS NULL
        AND id <> NEW.id;

      IF active_count >= max_plays THEN
        RAISE EXCEPTION 'Standard accounts are limited to 100 saved plays. Delete an old play to save a new one.'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_board_plays_limits ON public.board_plays;
CREATE TRIGGER trg_board_plays_limits
  BEFORE INSERT OR UPDATE ON public.board_plays
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_board_play_limits();
