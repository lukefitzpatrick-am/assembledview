-- Migration 0135: the Supabase API roles (anon, authenticated) hold no privileges in public (L13)
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- The guarded run file for Luke is sql/supabase/2026-11-30_0135_revoke_api_role_table_privileges_SUPABASE.sql
-- (same DDL, with BEFORE and AFTER checks). Run that one.
-- Idempotent: migration_markers guard. Touches no rows. No Drizzle schema change.
--
-- Why: the app reads and writes Postgres only on its own server connection
-- (Drizzle) and AVA's ava_readonly role. Nothing uses the Supabase Data API
-- roles. They still held every table privilege, including TRUNCATE, which
-- RLS does not cover, plus sequence and function rights, and new objects
-- inherited the same by default. RLS with no policy already refuses their
-- reads and writes; this removes the grants too.
-- Also pins the search_path of the one public function without it.
-- ava_readonly, service_role and postgres are unchanged.
-- Functions keep Postgres's default EXECUTE for PUBLIC; only SECURITY DEFINER
-- functions would matter, and 0092 already locks the one there is.

DO $$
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

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0135_revoke_api_role_table_privileges', 'anon and authenticated hold no table, sequence or function privileges in public (L13). No rows touched.');
END
$$;
