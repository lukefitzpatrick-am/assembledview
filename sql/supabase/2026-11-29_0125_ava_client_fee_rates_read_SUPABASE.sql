-- 0125_ava_client_fee_rates_read: guarded run file for Luke.
-- Luke runs this by hand in the Supabase SQL Editor.
-- Same DDL as db/migrations/0125_ava_client_fee_rates_read.sql (the repo copy, AUTHOR ONLY).
--
-- What it does
--   Lets AVA read client fee rate changes (C-384 option B; Luke, 29 Nov 2026,
--   defaults). Grants the ava_readonly role SELECT on public.client_fee_rates
--   and adds one ava_read policy (FOR SELECT TO ava_readonly USING (true)),
--   the same pattern as 0003 and 0110. No INSERT, UPDATE or DELETE. Touches no
--   rows and no other role. Writes the marker 0125_ava_client_fee_rates_read.
--   Ava's get_client_details reads the table only with the switch
--   client_fee_rate_history on and this marker present; until then it quotes
--   the clients fee columns, as before.
--
-- Needs 0120 (client_fee_rates) first, and the ava_readonly role (0003).
--
-- Run order
--   1. Run the BEFORE block. Check every expected value.
--   2. Run the DO block. It refuses (nothing done) if the marker exists, 0120
--      is missing or the role is missing, and rolls back if any AFTER check
--      inside fails.
--   3. Run the AFTER block. Check every expected value.

-- ===================== BEFORE (read only) =====================
SELECT key FROM public.migration_markers
 WHERE key IN ('0120_client_fee_rates', '0125_ava_client_fee_rates_read')
 ORDER BY key;                                       -- expect 0120_client_fee_rates only (1 row)
SELECT count(*) AS ava_role FROM pg_roles WHERE rolname = 'ava_readonly';   -- expect 1
SELECT table_name, privilege_type FROM information_schema.role_table_grants
 WHERE grantee = 'ava_readonly' AND table_name = 'client_fee_rates';        -- expect 0 rows
SELECT policyname FROM pg_policies
 WHERE schemaname = 'public' AND tablename = 'client_fee_rates';            -- expect 0 rows
SELECT relrowsecurity FROM pg_class WHERE oid = 'public.client_fee_rates'::regclass;  -- expect true

-- ===================== CHANGE (one DO block) =====================
DO $$
DECLARE
  n_select   integer;
  n_write    integer;
  n_policy   integer;
  n_marker   integer;
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0125_ava_client_fee_rates_read') THEN
    RAISE EXCEPTION 'marker 0125_ava_client_fee_rates_read already exists - nothing done';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0120_client_fee_rates')
     OR to_regclass('public.client_fee_rates') IS NULL THEN
    RAISE EXCEPTION '0125 needs 0120 (client_fee_rates) first - nothing done';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ava_readonly') THEN
    RAISE EXCEPTION '0125 needs the ava_readonly role (0003) - nothing done';
  END IF;

  GRANT SELECT ON TABLE public.client_fee_rates TO ava_readonly;

  DROP POLICY IF EXISTS ava_read ON public.client_fee_rates;
  CREATE POLICY ava_read ON public.client_fee_rates FOR SELECT TO ava_readonly USING (true);

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0125_ava_client_fee_rates_read', 'ava_readonly SELECT and ava_read policy on client_fee_rates (C-384). Read only.');

  -- AFTER checks inside the block: any failure rolls the whole block back.
  SELECT count(*) INTO n_select FROM information_schema.role_table_grants
   WHERE grantee = 'ava_readonly' AND privilege_type = 'SELECT' AND table_name = 'client_fee_rates';
  IF n_select <> 1 THEN
    RAISE EXCEPTION 'expected SELECT for ava_readonly on client_fee_rates, found %', n_select;
  END IF;
  SELECT count(*) INTO n_write FROM information_schema.role_table_grants
   WHERE grantee = 'ava_readonly' AND privilege_type <> 'SELECT' AND table_name = 'client_fee_rates';
  IF n_write <> 0 THEN
    RAISE EXCEPTION 'ava_readonly must have no write grants on client_fee_rates, found %', n_write;
  END IF;
  SELECT count(*) INTO n_policy FROM pg_policies
   WHERE schemaname = 'public' AND policyname = 'ava_read' AND cmd = 'SELECT' AND tablename = 'client_fee_rates';
  IF n_policy <> 1 THEN
    RAISE EXCEPTION 'expected 1 ava_read SELECT policy on client_fee_rates, found %', n_policy;
  END IF;
  SELECT count(*) INTO n_marker FROM public.migration_markers WHERE key = '0125_ava_client_fee_rates_read';
  IF n_marker <> 1 THEN
    RAISE EXCEPTION 'expected 1 marker row, found %', n_marker;
  END IF;

  RAISE NOTICE '0125_ava_client_fee_rates_read applied: ava_readonly SELECT and ava_read on client_fee_rates, marker written.';
END
$$;

-- ===================== AFTER (read only) =====================
SELECT table_name, privilege_type FROM information_schema.role_table_grants
 WHERE grantee = 'ava_readonly' AND table_name = 'client_fee_rates';        -- expect 1 row: SELECT
SELECT policyname, cmd, roles FROM pg_policies
 WHERE schemaname = 'public' AND tablename = 'client_fee_rates';            -- expect 1 row: ava_read, SELECT, {ava_readonly}
SELECT key FROM public.migration_markers WHERE key = '0125_ava_client_fee_rates_read';   -- expect 1 row
