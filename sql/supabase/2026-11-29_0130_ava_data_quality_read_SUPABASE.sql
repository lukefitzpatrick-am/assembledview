-- 0130_ava_data_quality_read: guarded run file for Luke.
-- Luke runs this by hand in the Supabase SQL Editor.
-- Same DDL as db/migrations/0130_ava_data_quality_read.sql (the repo copy, AUTHOR ONLY).
--
-- What it does
--   Lets AVA read the Data quality queue (AVA roadmap phase 1, R1 approved by
--   Luke on 29 Nov 2026). Grants the ava_readonly role SELECT on
--   public.data_quality_items and adds one ava_read policy (FOR SELECT TO
--   ava_readonly USING (true)), the same pattern as 0003, 0110 and 0125. No
--   INSERT, UPDATE or DELETE. Touches no rows and no other role. Writes the
--   marker 0130_ava_data_quality_read. Ava's get_my_data_quality_items reads
--   it only with the switches ava_helpers and data_quality_queue on.
--   team_members is NOT granted (Codex table, deny by default for AVA).
--
-- Needs 0123 (data_quality_items) first, and the ava_readonly role (0003).
--
-- Run order
--   1. Run the BEFORE block. Check every expected value.
--   2. Run the DO block. It refuses (nothing done) if the marker exists, 0123
--      is missing or the role is missing, and rolls back if any AFTER check
--      inside fails.
--   3. Run the AFTER block. Check every expected value.

-- ===================== BEFORE (read only) =====================
SELECT key FROM public.migration_markers
 WHERE key IN ('0123_data_quality_items', '0130_ava_data_quality_read')
 ORDER BY key;                                       -- expect 0123_data_quality_items only (1 row)
SELECT count(*) AS ava_role FROM pg_roles WHERE rolname = 'ava_readonly';   -- expect 1
SELECT table_name, privilege_type FROM information_schema.role_table_grants
 WHERE grantee = 'ava_readonly' AND table_name = 'data_quality_items';        -- expect 0 rows
SELECT policyname FROM pg_policies
 WHERE schemaname = 'public' AND tablename = 'data_quality_items';            -- expect 0 rows
SELECT relrowsecurity FROM pg_class WHERE oid = 'public.data_quality_items'::regclass;  -- expect true

-- ===================== CHANGE (one DO block) =====================
DO $$
DECLARE
  n_select   integer;
  n_write    integer;
  n_policy   integer;
  n_marker   integer;
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0130_ava_data_quality_read') THEN
    RAISE EXCEPTION 'marker 0130_ava_data_quality_read already exists - nothing done';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0123_data_quality_items')
     OR to_regclass('public.data_quality_items') IS NULL THEN
    RAISE EXCEPTION '0130 needs 0123 (data_quality_items) first - nothing done';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ava_readonly') THEN
    RAISE EXCEPTION '0130 needs the ava_readonly role (0003) - nothing done';
  END IF;

  GRANT SELECT ON TABLE public.data_quality_items TO ava_readonly;

  DROP POLICY IF EXISTS ava_read ON public.data_quality_items;
  CREATE POLICY ava_read ON public.data_quality_items FOR SELECT TO ava_readonly USING (true);

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0130_ava_data_quality_read', 'ava_readonly SELECT and ava_read policy on data_quality_items (AVA phase 1). Read only.');

  -- AFTER checks inside the block: any failure rolls the whole block back.
  SELECT count(*) INTO n_select FROM information_schema.role_table_grants
   WHERE grantee = 'ava_readonly' AND privilege_type = 'SELECT' AND table_name = 'data_quality_items';
  IF n_select <> 1 THEN
    RAISE EXCEPTION 'expected SELECT for ava_readonly on data_quality_items, found %', n_select;
  END IF;
  SELECT count(*) INTO n_write FROM information_schema.role_table_grants
   WHERE grantee = 'ava_readonly' AND privilege_type <> 'SELECT' AND table_name = 'data_quality_items';
  IF n_write <> 0 THEN
    RAISE EXCEPTION 'ava_readonly must have no write grants on data_quality_items, found %', n_write;
  END IF;
  SELECT count(*) INTO n_policy FROM pg_policies
   WHERE schemaname = 'public' AND policyname = 'ava_read' AND cmd = 'SELECT' AND tablename = 'data_quality_items';
  IF n_policy <> 1 THEN
    RAISE EXCEPTION 'expected 1 ava_read SELECT policy on data_quality_items, found %', n_policy;
  END IF;
  SELECT count(*) INTO n_marker FROM public.migration_markers WHERE key = '0130_ava_data_quality_read';
  IF n_marker <> 1 THEN
    RAISE EXCEPTION 'expected 1 marker row, found %', n_marker;
  END IF;

  RAISE NOTICE '0130_ava_data_quality_read applied: ava_readonly SELECT and ava_read on data_quality_items, marker written.';
END
$$;

-- ===================== AFTER (read only) =====================
SELECT table_name, privilege_type FROM information_schema.role_table_grants
 WHERE grantee = 'ava_readonly' AND table_name = 'data_quality_items';        -- expect 1 row: SELECT
SELECT policyname, cmd, roles FROM pg_policies
 WHERE schemaname = 'public' AND tablename = 'data_quality_items';            -- expect 1 row: ava_read, SELECT, {ava_readonly}
SELECT key FROM public.migration_markers WHERE key = '0130_ava_data_quality_read';   -- expect 1 row
