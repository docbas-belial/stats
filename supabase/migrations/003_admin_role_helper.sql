-- Helper function for checking admin role from Supabase JWT app_metadata.
-- Users cannot modify app_metadata from the client; only Dashboard / SQL Editor / service_role can set it.

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false);
$$;

-- To promote your own account to admin, replace the email below and run in Supabase SQL Editor:
-- UPDATE auth.users
-- SET raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) || '{"role": "admin"}'::jsonb
-- WHERE email = 'your-admin-email@example.com';
