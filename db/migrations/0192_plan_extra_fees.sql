-- 0192_plan_extra_fees (extra fees inside the fee total; Luke 23 Dec 2026, Q1006 to Q1011)
-- AUTHOR ONLY. Luke runs sql/supabase/2026-12-23_0192_plan_extra_fees_SUPABASE.sql.
-- Run BEFORE the code: the code reads this column on every plan version.
-- Safe for the code already live: a new column with a default; nothing existing changes.
--   media_plan_versions.extra_fees  jsonb array, default []. Each item:
--     { id, label, amountCents (integer cents ex GST, > 0), month ("YYYY-MM") | null = spread }
--   Written only by lib/data/savePlan.ts (validated by lib/mediaplan/extraFees.ts) and copied
--   verbatim by billing revisions. A published version's value never changes.
-- Marker 0192_plan_extra_fees. Mirror: db/schema/planCore.ts, snapshot db/drizzle/0094.

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $mig$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0192_plan_extra_fees') THEN
    RAISE NOTICE '0192 already applied. Nothing changed.';
    RETURN;
  END IF;

  ALTER TABLE public.media_plan_versions
    ADD COLUMN extra_fees jsonb NOT NULL DEFAULT '[]'::jsonb,
    ADD CONSTRAINT media_plan_versions_extra_fees_check CHECK (jsonb_typeof(extra_fees) = 'array');
  COMMENT ON COLUMN public.media_plan_versions.extra_fees IS
    'Extra fees inside the fee total (Q1006): [{id, label, amountCents, month YYYY-MM or null = spread}]. Ex GST cents.';

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0192_plan_extra_fees', 'media_plan_versions.extra_fees jsonb array, default []');
END
$mig$;
