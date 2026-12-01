-- 0135_revoke_api_role_table_privileges: guarded run file for Luke.
-- Luke runs this by hand in the Supabase SQL Editor.
-- Same DDL as db/migrations/0135_revoke_api_role_table_privileges.sql (the repo copy, AUTHOR ONLY).
--
-- What it does
--   Takes every privilege in the public schema away from the two Supabase
--   API roles, anon and authenticated: tables (including TRUNCATE),
--   sequences and functions, and the defaults for new objects made by
--   postgres. The app never uses these roles (it uses its own server
--   connection and ava_readonly), and no RLS policy names them, so nothing
--   the app does changes. Also pins search_path on
--   billing_above_plan_reasons_append_only(). Touches no rows.
--   Writes the marker 0135_revoke_api_role_table_privileges.
--
-- Not covered: functions keep Postgres's default EXECUTE for PUBLIC (only a
-- SECURITY DEFINER function would matter; 0092 locks the one there is).
-- Not covered: default privileges owned by supabase_admin. Only that role
-- can change them; objects the app creates are owned by postgres.
--
-- Run order
--   1. Run the BEFORE block. Check every expected value.
--   2. Run the DO block. It does nothing if the marker exists, and rolls back
--      if any check inside fails.
--   3. Run the AFTER block. Check every expected value.
--   4. Open the app as admin and as a client and load a dashboard.

-- ===================== BEFORE (read only) =====================
-- Expect: no row.
SELECT key FROM public.migration_markers WHERE key = '0135_revoke_api_role_table_privileges';
-- Expect: 0 (no RLS policy names anon, authenticated or public).
SELECT count(*) AS policies_for_api_roles FROM pg_policies
WHERE schemaname = 'public' AND roles && ARRAY['anon','authenticated','public']::name[];
-- Expect (30 Nov): about 138 tables per privilege for each role.
SELECT grantee, privilege_type, count(*) AS tables
FROM information_schema.role_table_grants
WHERE table_schema = 'public' AND grantee IN ('anon','authenticated')
GROUP BY 1, 2 ORDER BY 1, 2;

-- ===================== DO (writes grants only) =====================
DO $$
DECLARE
  n bigint;
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0135_revoke_api_role_table_privileges') THEN
    RAISE NOTICE '0135 already applied - no-op';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
             AND roles && ARRAY['anon','authenticated','public']::name[]) THEN
    RAISE EXCEPTION '0135 stopped: a policy names anon, authenticated or public. Nothing done.';
  END IF;

  REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
  REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
  REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated;

  ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
  ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
  ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;

  ALTER FUNCTION public.billing_above_plan_reasons_append_only() SET search_path = '';

  SELECT count(*) INTO n FROM information_schema.role_table_grants
  WHERE table_schema = 'public' AND grantee IN ('anon','authenticated');
  IF n <> 0 THEN
    RAISE EXCEPTION '0135 rolled back: % table grants remain', n;
  END IF;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0135_revoke_api_role_table_privileges', 'anon and authenticated hold no table, sequence or function privileges in public (L13). No rows touched.');
END
$$;

-- ===================== AFTER (read only) =====================
-- Expect: one row.
SELECT key FROM public.migration_markers WHERE key = '0135_revoke_api_role_table_privileges';
-- Expect: 0, 0, 0.
SELECT
  (SELECT count(*) FROM information_schema.role_table_grants
     WHERE table_schema = 'public' AND grantee IN ('anon','authenticated')) AS table_grants,
  (SELECT count(*) FROM information_schema.role_usage_grants
     WHERE object_schema = 'public' AND grantee IN ('anon','authenticated')) AS sequence_grants,
  (SELECT count(*) FROM information_schema.role_routine_grants
     WHERE routine_schema = 'public' AND grantee IN ('anon','authenticated')) AS function_grants;
-- Expect: the ava_readonly SELECT grants are still there (same count as before).
SELECT count(*) AS ava_readonly_selects FROM information_schema.role_table_grants
WHERE table_schema = 'public' AND grantee = 'ava_readonly' AND privilege_type = 'SELECT';
-- Expect: {search_path=""}.
SELECT proconfig FROM pg_proc WHERE oid = 'public.billing_above_plan_reasons_append_only()'::regprocedure;
