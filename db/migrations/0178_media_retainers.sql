-- Migration 0178: media retainers record keeping (R1)
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- The run file for Luke is sql/supabase/2026-12-16_0178_media_retainers_SUPABASE.sql (one paste, one grid).
-- Idempotent: migration_markers guard.
--
-- Why: a media retainer was one number on the client (clients.monthlyretainer) with no start month and no
-- history (plan F2, F3, F6). Luke approved a record of its own (Q240-262, 9 Dec 2026; Q736-741, 16 Dec).
--
-- Adds client_retainers and client_retainer_amounts (RLS on, no policies, no ava_readonly grant), then copies
-- one retainer per client from the client record. Changes no existing row or column.
-- Code reads the tables only once marker 0178_media_retainers exists (lib/finance/retainers/*).
-- Mirror: db/schema/retainers.ts, snapshot db/drizzle/0084_media_retainers.

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0178_media_retainers') THEN
    RAISE NOTICE '0178 already applied - no-op';
    RETURN;
  END IF;
  IF to_regclass('public.client_retainers') IS NOT NULL OR to_regclass('public.client_retainer_amounts') IS NOT NULL THEN
    RAISE EXCEPTION 'client_retainers already exists without the 0178 marker; stop and ask before going on';
  END IF;

  CREATE TABLE public.client_retainers (
    id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id            bigint NOT NULL REFERENCES public.clients (id),
    label                text NOT NULL DEFAULT 'Media retainer',
    start_month          date NOT NULL,
    end_month            date,
    billing_frequency    text NOT NULL DEFAULT 'monthly',
    notice_days          integer,
    rolls_over           boolean NOT NULL DEFAULT true,
    review_every_months  integer,
    next_review_on       date,
    note                 text,
    created_by           text NOT NULL,
    created_at           timestamptz NOT NULL DEFAULT now(),
    archived_by          text,
    archived_at          timestamptz,
    CONSTRAINT client_retainers_start_check CHECK (extract(day FROM start_month) = 1),
    CONSTRAINT client_retainers_end_check CHECK (end_month IS NULL OR (extract(day FROM end_month) = 1 AND end_month >= start_month)),
    CONSTRAINT client_retainers_frequency_check CHECK (billing_frequency IN ('monthly', 'quarterly', 'annual')),
    CONSTRAINT client_retainers_notice_check CHECK (notice_days IS NULL OR notice_days >= 0),
    CONSTRAINT client_retainers_review_check CHECK (review_every_months IS NULL OR review_every_months > 0)
  );
  CREATE INDEX client_retainers_client_idx ON public.client_retainers (client_id);
  ALTER TABLE public.client_retainers ENABLE ROW LEVEL SECURITY;
  COMMENT ON TABLE public.client_retainers IS
    'Media retainers (R1, Q240-262, Q736-741). Start and end are whole months (the end month bills). Quarterly and annual bill in the start month and every 3 or 12 months after. Archived, never deleted. Staff only; clients never edit billing.';

  CREATE TABLE public.client_retainer_amounts (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    retainer_id    bigint NOT NULL REFERENCES public.client_retainers (id),
    from_month     date NOT NULL,
    amount_cents   bigint NOT NULL,
    at_risk_cents  bigint NOT NULL DEFAULT 0,
    reason         text NOT NULL,
    file_pathname  text,
    created_by     text NOT NULL,
    created_at     timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT client_retainer_amounts_month_check CHECK (extract(day FROM from_month) = 1),
    CONSTRAINT client_retainer_amounts_amount_check CHECK (amount_cents >= 0),
    CONSTRAINT client_retainer_amounts_risk_check CHECK (at_risk_cents >= 0 AND at_risk_cents <= amount_cents)
  );
  CREATE INDEX client_retainer_amounts_retainer_idx ON public.client_retainer_amounts (retainer_id, from_month);
  ALTER TABLE public.client_retainer_amounts ENABLE ROW LEVEL SECURITY;
  COMMENT ON TABLE public.client_retainer_amounts IS
    'Dated amounts of a media retainer, ex GST, in cents, per billing period (a month, a quarter or a year, by the retainer''s billing_frequency) (R1, Q245, Q736). Added, never edited: for a month the row with the latest from_month on or before it wins, then the latest created. at_risk_cents is held back for the performance payment (Q250).';

  -- One-off copy (Q243, Q736, Q740, Q741, Q750, Q751): one retainer per client whose figure is at least one cent.
  -- Penfolds (client 25): quarterly from Jan 2026 (Jan, Apr, Jul, Oct), $36,250 a quarter, as invoiced in Xero
  -- under Treasury Wine Estates. Sinch (client 50): monthly from Aug 2026 (first Xero invoice, Sinch Sweden AB),
  -- last month Nov 2026 unless the client record already names one. Any other client: monthly, from its first
  -- stored retainer invoice, else this month. Amounts and end months come from the client record, which is not changed.
  WITH src AS (
    SELECT c.id AS client_id,
           CASE WHEN c.id = 25 AND round(c.monthlyretainer::numeric) = 12083 THEN 3625000::bigint
                ELSE round(c.monthlyretainer::numeric * 100)::bigint END AS amount_cents,
           CASE WHEN c.id = 25 AND round(c.monthlyretainer::numeric) = 12083 THEN 'quarterly' ELSE 'monthly' END AS frequency,
           date_trunc('month', COALESCE(c.retainer_end_month, CASE c.id WHEN 50 THEN date '2026-11-01' END))::date AS end_month,
           COALESCE(
             CASE c.id WHEN 25 THEN date '2026-01-01' WHEN 50 THEN date '2026-08-01' END,
             (SELECT min(to_date(r.billing_month, 'YYYY-MM')) FROM public.finance_billing_records r
               WHERE r.billing_type = 'retainer' AND r.clients_id = c.id AND r.billing_month ~ '^\d{4}-\d{2}$'),
             date_trunc('month', now() AT TIME ZONE 'Australia/Melbourne')::date
           ) AS start_month
      FROM public.clients c
     WHERE round(COALESCE(c.monthlyretainer, 0)::numeric * 100) >= 1
  ), made AS (
    INSERT INTO public.client_retainers (client_id, start_month, end_month, billing_frequency, created_by, note)
    -- An end month before the start keeps the end (the retainer has stopped) and starts in that month.
    SELECT client_id, LEAST(start_month, COALESCE(end_month, start_month)), end_month, frequency,
           'migration 0178', 'Copied from the client record by 0178.'
      FROM src
    RETURNING id, client_id, start_month
  )
  INSERT INTO public.client_retainer_amounts (retainer_id, from_month, amount_cents, reason, created_by)
  SELECT m.id, m.start_month, s.amount_cents, 'Copied from the client record by 0178.', 'migration 0178'
    FROM made m JOIN src s ON s.client_id = m.client_id;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0178_media_retainers', 'client_retainers + client_retainer_amounts, one retainer copied per client with a figure. RLS on, no ava grant.');
END
$$;
