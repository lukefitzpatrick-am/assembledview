-- Migration 0130: AVA reads the Data quality queue (ava_readonly SELECT on data_quality_items)
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- The guarded run file for Luke is sql/supabase/2026-11-29_0130_ava_data_quality_read_SUPABASE.sql
-- (same DDL, with BEFORE and AFTER checks). Run that one.
-- Idempotent: migration_markers guard. Needs 0123 and the ava_readonly role (0003).
--
-- Why: AVA roadmap phase 1 (R1, Luke, 29 Nov 2026). With the switches
-- ava_helpers and data_quality_queue on, Ava's get_my_data_quality_items lists
-- a person's open items, read as ava_readonly, never on the app connection.
-- 0003 style allowlist: GRANT SELECT plus an ava_read policy. No write grants.
-- Touches no rows. team_members is not granted (Codex table, deny by default).

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0130_ava_data_quality_read') THEN
    RAISE NOTICE '0130 already applied - no-op';
    RETURN;
  END IF;
  IF to_regclass('public.data_quality_items') IS NULL THEN
    RAISE EXCEPTION '0130 needs 0123 (data_quality_items) first';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ava_readonly') THEN
    RAISE EXCEPTION '0130 needs the ava_readonly role (0003)';
  END IF;

  GRANT SELECT ON TABLE public.data_quality_items TO ava_readonly;

  DROP POLICY IF EXISTS ava_read ON public.data_quality_items;
  CREATE POLICY ava_read ON public.data_quality_items FOR SELECT TO ava_readonly USING (true);

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0130_ava_data_quality_read', 'ava_readonly SELECT and ava_read policy on data_quality_items (AVA phase 1). Read only.');
END
$$;
