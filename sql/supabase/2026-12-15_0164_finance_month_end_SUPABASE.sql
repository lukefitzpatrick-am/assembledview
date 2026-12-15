-- Run in the Supabase SQL editor (production), once. Safe to run again: it does nothing the second time.
-- 0164 + switch: adds the empty sign-off table for the Month-end page and turns on finance_month_end.
-- Changes no existing row. Paste all of it, press Run, check every ok is true in the one grid.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0164_finance_reconciliation_signoffs') THEN
    RAISE NOTICE '0164 already applied - no-op';
    RETURN;
  END IF;
  IF to_regclass('public.finance_reconciliation_signoffs') IS NOT NULL THEN
    RAISE EXCEPTION 'finance_reconciliation_signoffs already exists without the 0164 marker; stop and ask before going on';
  END IF;

  CREATE TABLE public.finance_reconciliation_signoffs (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id        bigint NOT NULL,
    from_month       date NOT NULL,
    through_month    date NOT NULL,
    role             text NOT NULL,
    signed_by_email  text NOT NULL,
    signed_by_name   text,
    signed_at        timestamptz NOT NULL DEFAULT now(),
    booked_cents     bigint NOT NULL,
    billed_cents     bigint NOT NULL,
    CONSTRAINT finance_reconciliation_signoffs_client_id_clients_id_fk FOREIGN KEY (client_id) REFERENCES public.clients (id) ON DELETE RESTRICT,
    CONSTRAINT finance_reconciliation_signoffs_role_check CHECK (role IN ('owner', 'finance_lead')),
    CONSTRAINT finance_reconciliation_signoffs_months_check CHECK (EXTRACT(DAY FROM from_month) = 1 AND EXTRACT(DAY FROM through_month) = 1 AND from_month <= through_month),
    CONSTRAINT finance_reconciliation_signoffs_email_check CHECK (signed_by_email = lower(btrim(signed_by_email)) AND char_length(signed_by_email) BETWEEN 3 AND 320)
  );
  -- Each role signs a client's month once (also stops a double click writing two lines).
  CREATE UNIQUE INDEX finance_reconciliation_signoffs_once_uq ON public.finance_reconciliation_signoffs (through_month, client_id, role);
  ALTER TABLE public.finance_reconciliation_signoffs ENABLE ROW LEVEL SECURITY;
  COMMENT ON TABLE public.finance_reconciliation_signoffs IS
    'Month-end reconciliation sign-offs (FIN2, Q451): finance owner then finance lead per client and month. Insert-only, kept forever.';

  CREATE FUNCTION public.finance_reconciliation_signoffs_insert_only() RETURNS trigger
    LANGUAGE plpgsql SET search_path = public AS $f$
  BEGIN
    RAISE EXCEPTION 'finance_reconciliation_signoffs is insert-only: sign-offs are never edited or deleted';
  END
  $f$;
  CREATE TRIGGER finance_reconciliation_signoffs_no_change
    BEFORE UPDATE OR DELETE ON public.finance_reconciliation_signoffs
    FOR EACH ROW EXECUTE FUNCTION public.finance_reconciliation_signoffs_insert_only();

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0164_finance_reconciliation_signoffs', 'finance_reconciliation_signoffs (FIN2 month-end sign-offs, insert-only).');
END
$$;

-- Turn on the page (switch finance_month_end), with the same audit trail as Admin > Features.
WITH before AS (
  SELECT 'finance_month_end'::text AS key, (SELECT enabled FROM public.feature_switches WHERE key = 'finance_month_end') AS was
),
logged AS (
  INSERT INTO public.feature_switch_events (key, from_enabled, to_enabled, changed_by_name, note)
  SELECT key, was, true, 'Luke (SQL editor)', 'Month-end and reconciliation page (FIN2), 15 Dec 2026'
  FROM before WHERE was IS DISTINCT FROM true
  RETURNING key
)
INSERT INTO public.feature_switches (key, enabled, updated_at, updated_by_name, note)
SELECT key, true, now(), 'Luke (SQL editor)', 'Month-end and reconciliation page (FIN2), 15 Dec 2026'
FROM before WHERE was IS DISTINCT FROM true
ON CONFLICT (key) DO UPDATE
  SET enabled = true, updated_at = now(), updated_by_name = EXCLUDED.updated_by_name, note = EXCLUDED.note;

SELECT 'marker 0164 recorded' AS check_name,
       EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0164_finance_reconciliation_signoffs') AS ok
UNION ALL
SELECT 'sign-off table exists and is empty',
       to_regclass('public.finance_reconciliation_signoffs') IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.finance_reconciliation_signoffs)
UNION ALL
SELECT 'row level security on',
       (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.finance_reconciliation_signoffs'::regclass)
UNION ALL
SELECT 'edits and deletes refused (trigger)',
       EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'finance_reconciliation_signoffs_no_change')
UNION ALL
SELECT 'switch finance_month_end on',
       coalesce((SELECT enabled FROM public.feature_switches WHERE key = 'finance_month_end'), false)
UNION ALL
SELECT 'true-up report on (the page needs it)',
       coalesce((SELECT enabled FROM public.feature_switches WHERE key = 'true_up'), false);

-- UNDO the switch only (the empty table can stay): copy the line below without the leading "-- " and run it.
-- UPDATE public.feature_switches SET enabled = false, updated_at = now(), updated_by_name = 'Luke (SQL editor)', note = 'Undo month-end page' WHERE key = 'finance_month_end';
