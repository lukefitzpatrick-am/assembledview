-- 0164_finance_reconciliation_signoffs (FIN2, Luke approved Q451 on 15 Dec 2026)
-- AUTHOR ONLY. Luke runs sql/supabase/2026-12-15_0164_finance_month_end_SUPABASE.sql (this DDL, the
-- finance_month_end switch on, and one grid of checks). Safe before the code: an empty table nothing reads yet.
-- finance_reconciliation_signoffs: one line per client sign-off of the reconciliation from from_month to
--   through_month (Q439 from July 2026, Q440 within $1 or explained). role is owner or finance_lead, a role and
--   never a name (Q437). booked/billed cents are ex GST at signing. Insert-only: the trigger refuses UPDATE and
--   DELETE (kept forever). One line per client, month and role (unique).
-- RLS on, no policies, no ava grant. Marker 0164_finance_reconciliation_signoffs.
-- Mirror: db/schema/financeReconciliationSignoffs.ts, snapshot db/drizzle/0067 (journal idx 64, prevId on 0066).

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
