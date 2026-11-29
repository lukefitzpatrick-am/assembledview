-- Migration 0125: AVA reads client fee rate changes (ava_readonly SELECT on client_fee_rates)
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- The guarded run file for Luke is sql/supabase/2026-11-29_0125_ava_client_fee_rates_read_SUPABASE.sql
-- (same DDL, with BEFORE and AFTER checks). Run that one.
-- Idempotent: migration_markers guard. Needs 0120 and the ava_readonly role (0003).
--
-- Why: C-384 option B (Luke, 29 Nov 2026, defaults). With the switch
-- client_fee_rate_history on, Ava's get_client_details quotes the client fee
-- rate in force today in Melbourne (clientFeeRateOn), read as ava_readonly,
-- never on the app connection. 0003 style allowlist: GRANT SELECT plus an
-- ava_read policy. No write grants. Touches no rows.
-- Ava reads the table only once the marker 0125_ava_client_fee_rates_read exists.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0125_ava_client_fee_rates_read') THEN
    RAISE NOTICE '0125 already applied - no-op';
    RETURN;
  END IF;
  IF to_regclass('public.client_fee_rates') IS NULL THEN
    RAISE EXCEPTION '0125 needs 0120 (client_fee_rates) first';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ava_readonly') THEN
    RAISE EXCEPTION '0125 needs the ava_readonly role (0003)';
  END IF;

  GRANT SELECT ON TABLE public.client_fee_rates TO ava_readonly;

  DROP POLICY IF EXISTS ava_read ON public.client_fee_rates;
  CREATE POLICY ava_read ON public.client_fee_rates FOR SELECT TO ava_readonly USING (true);

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0125_ava_client_fee_rates_read', 'ava_readonly SELECT and ava_read policy on client_fee_rates (C-384). Read only.');
END
$$;
