-- Isolated scrimmage tables separate from official matches and player_match_stats.
-- Keeps official stats, leaderboards, H2H, and player reports untouched.
-- Follows admin-only write RLS policy matching 006_secure_all_tables_admin_only_write.sql.

CREATE TABLE IF NOT EXISTS public.scrimmage_sessions (
  id text PRIMARY KEY,
  session_type text NOT NULL DEFAULT 'scrimmage'
    CHECK (session_type IN ('scrimmage', 'internal')),
  home_team text NOT NULL,
  away_team text NOT NULL,
  category text NOT NULL DEFAULT 'Club'
    CHECK (category IN ('Elementary', 'Junior High School', 'Senior High School', 'Universitas', 'Club')),
  gender text NOT NULL DEFAULT 'Putra'
    CHECK (gender IN ('Putra', 'Putri', 'MIX')),
  years integer
    CHECK (years IS NULL OR (years >= 1990 AND years <= 2100)),
  quarters integer NOT NULL DEFAULT 4
    CHECK (quarters >= 1 AND quarters <= 12),
  quarter_minutes integer NOT NULL DEFAULT 10
    CHECK (quarter_minutes >= 1 AND quarter_minutes <= 60),
  date timestamptz NOT NULL DEFAULT now(),
  venue text,
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'completed')),
  home_score integer
    CHECK (home_score IS NULL OR home_score >= 0),
  away_score integer
    CHECK (away_score IS NULL OR away_score >= 0),
  notes text,
  source text NOT NULL DEFAULT 'manual'
    CHECK (source IN ('manual', 'scan')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT scrimmage_sessions_mix_level_check
    CHECK (gender <> 'MIX' OR category IN ('Club', 'Elementary'))
);

CREATE TABLE IF NOT EXISTS public.scrimmage_player_stats (
  id text PRIMARY KEY,
  session_id text NOT NULL
    REFERENCES public.scrimmage_sessions(id) ON DELETE CASCADE,
  player_id text
    REFERENCES public.players(id) ON DELETE SET NULL,
  team_side text NOT NULL DEFAULT 'home'
    CHECK (team_side IN ('home', 'away')),
  player_name text NOT NULL,
  jersey_number text,
  pts integer NOT NULL DEFAULT 0 CHECK (pts >= 0),
  pm2 integer NOT NULL DEFAULT 0 CHECK (pm2 >= 0),
  pa2 integer NOT NULL DEFAULT 0 CHECK (pa2 >= 0),
  pm3 integer NOT NULL DEFAULT 0 CHECK (pm3 >= 0),
  pa3 integer NOT NULL DEFAULT 0 CHECK (pa3 >= 0),
  ftm integer NOT NULL DEFAULT 0 CHECK (ftm >= 0),
  fta integer NOT NULL DEFAULT 0 CHECK (fta >= 0),
  orb integer NOT NULL DEFAULT 0 CHECK (orb >= 0),
  drb integer NOT NULL DEFAULT 0 CHECK (drb >= 0),
  trb integer NOT NULL DEFAULT 0 CHECK (trb >= 0),
  ast integer NOT NULL DEFAULT 0 CHECK (ast >= 0),
  stl integer NOT NULL DEFAULT 0 CHECK (stl >= 0),
  blk integer NOT NULL DEFAULT 0 CHECK (blk >= 0),
  tov integer NOT NULL DEFAULT 0 CHECK (tov >= 0),
  pf integer NOT NULL DEFAULT 0 CHECK (pf >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.scrimmage_shots (
  id text PRIMARY KEY,
  session_id text NOT NULL
    REFERENCES public.scrimmage_sessions(id) ON DELETE CASCADE,
  player_id text
    REFERENCES public.players(id) ON DELETE SET NULL,
  player_name text,
  team_side text NOT NULL DEFAULT 'home'
    CHECK (team_side IN ('home', 'away')),
  period integer NOT NULL DEFAULT 1 CHECK (period >= 1),
  made boolean NOT NULL,
  pos_left double precision NOT NULL CHECK (pos_left >= 0 AND pos_left <= 100),
  pos_top double precision NOT NULL CHECK (pos_top >= 0 AND pos_top <= 100),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_scrimmage_sessions_date
  ON public.scrimmage_sessions (date DESC);
CREATE INDEX IF NOT EXISTS idx_scrimmage_sessions_scope
  ON public.scrimmage_sessions (category, gender, years, session_type);
CREATE INDEX IF NOT EXISTS idx_scrimmage_player_stats_session
  ON public.scrimmage_player_stats (session_id, team_side);
CREATE INDEX IF NOT EXISTS idx_scrimmage_player_stats_player
  ON public.scrimmage_player_stats (player_id)
  WHERE player_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_scrimmage_shots_session
  ON public.scrimmage_shots (session_id, team_side, period);
CREATE INDEX IF NOT EXISTS idx_scrimmage_shots_player
  ON public.scrimmage_shots (player_id)
  WHERE player_id IS NOT NULL;

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'scrimmage_sessions',
    'scrimmage_player_stats',
    'scrimmage_shots'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_read_all', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_insert_admin', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_update_admin', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_delete_admin', tbl);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO anon, authenticated USING (true);', tbl || '_read_all', tbl);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (public.is_admin());', tbl || '_insert_admin', tbl);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());', tbl || '_update_admin', tbl);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (public.is_admin());', tbl || '_delete_admin', tbl);
  END LOOP;
END $$;
