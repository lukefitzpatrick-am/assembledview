-- 0192 adds a place on each plan version to keep its extra fees (the fees that go inside the fee total).
-- Paste all of this into the Supabase SQL editor and press Run. Run it BEFORE you apply the extra fees pack.
-- It is safe while the current code is live: it only adds an empty column. Existing plans get "no extra fees".
-- Safe to run twice: the second run changes nothing.
-- The last grid shows 1 row: column jsonb, marker true, not_empty 0.
-- Undo (only before the pack is applied): ALTER TABLE public.media_plan_versions DROP COLUMN extra_fees; DELETE FROM public.migration_markers WHERE key = '0192_plan_extra_fees';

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

SELECT
  (SELECT data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'media_plan_versions' AND column_name = 'extra_fees') AS column,
  EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0192_plan_extra_fees') AS marker,
  (SELECT count(*) FROM public.media_plan_versions WHERE extra_fees <> '[]'::jsonb) AS not_empty;
