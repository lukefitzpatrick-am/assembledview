-- Run in the Supabase SQL editor (production), once. Safe to run again: it does nothing the second time.
-- 0153 campaign_optimisations + 0154 campaign_month_end_marks: the live loop (campaign path phase F).
-- Adds two empty tables. Changes no existing row. Paste all of it, press Run, check every ok is true.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0153_campaign_optimisations') THEN
    RAISE NOTICE '0153 already applied - no-op';
    RETURN;
  END IF;
  IF to_regclass('public.campaign_optimisations') IS NOT NULL THEN
    RAISE EXCEPTION 'campaign_optimisations already exists without the 0153 marker; stop and ask before going on';
  END IF;

  CREATE TABLE public.campaign_optimisations (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    mba_number      text NOT NULL,
    logged_on       date NOT NULL,
    line_item_id    text,
    line_label      text,
    change          text NOT NULL,
    why             text NOT NULL,
    logged_by       text NOT NULL,
    logged_at       timestamptz NOT NULL DEFAULT now(),
    archived_at     timestamptz,
    archived_by     text,
    CONSTRAINT campaign_optimisations_mba_number_media_plan_masters_mba_number_fk FOREIGN KEY (mba_number)
      REFERENCES public.media_plan_masters (mba_number) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT campaign_optimisations_change_check CHECK (char_length(btrim(change)) BETWEEN 1 AND 500),
    CONSTRAINT campaign_optimisations_why_check CHECK (char_length(btrim(why)) BETWEEN 1 AND 500),
    CONSTRAINT campaign_optimisations_line_label_check CHECK (line_label IS NULL OR char_length(line_label) <= 200),
    CONSTRAINT campaign_optimisations_logged_by_check CHECK (logged_by = lower(btrim(logged_by)) AND char_length(logged_by) BETWEEN 3 AND 320)
  );
  CREATE INDEX campaign_optimisations_mba_idx ON public.campaign_optimisations (mba_number, logged_on) WHERE archived_at IS NULL;
  ALTER TABLE public.campaign_optimisations ENABLE ROW LEVEL SECURITY;
  COMMENT ON TABLE public.campaign_optimisations IS
    'Optimisation log per campaign (Q321): date, optional plan line, change, why, who. Remove archives. Feeds the PCA. Staff only.';

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0153_campaign_optimisations', 'campaign_optimisations for the live loop (phase F). RLS on, no ava grant.');
END
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0154_campaign_month_end_marks') THEN
    RAISE NOTICE '0154 already applied - no-op';
    RETURN;
  END IF;
  IF to_regclass('public.campaign_month_end_marks') IS NOT NULL THEN
    RAISE EXCEPTION 'campaign_month_end_marks already exists without the 0154 marker; stop and ask before going on';
  END IF;

  CREATE TABLE public.campaign_month_end_marks (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    mba_number      text NOT NULL,
    month           text NOT NULL,
    item            text NOT NULL,
    marked_by       text NOT NULL,
    marked_at       timestamptz NOT NULL DEFAULT now(),
    archived_at     timestamptz,
    archived_by     text,
    CONSTRAINT campaign_month_end_marks_mba_number_media_plan_masters_mba_number_fk FOREIGN KEY (mba_number)
      REFERENCES public.media_plan_masters (mba_number) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT campaign_month_end_marks_month_check CHECK (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    CONSTRAINT campaign_month_end_marks_item_check CHECK (item IN ('partner_proformas', 'aa_proforma', 'delivery_locked')),
    CONSTRAINT campaign_month_end_marks_marked_by_check CHECK (marked_by = lower(btrim(marked_by)) AND char_length(marked_by) BETWEEN 3 AND 320)
  );
  CREATE UNIQUE INDEX campaign_month_end_marks_active_uq ON public.campaign_month_end_marks (mba_number, month, item) WHERE archived_at IS NULL;
  ALTER TABLE public.campaign_month_end_marks ENABLE ROW LEVEL SECURITY;
  COMMENT ON TABLE public.campaign_month_end_marks IS
    'Hand ticks on the month-end card (Q323): partner proformas in, AA proforma in, delivery locked. A view only; billing never reads it. Untick archives. Staff only.';

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0154_campaign_month_end_marks', 'campaign_month_end_marks for the month-end card (phase F). RLS on, no ava grant.');
END
$$;

-- ===================== CHECKS (one grid, every ok should be true) =====================
SELECT 'markers 0153 and 0154 present' AS check_name,
       (SELECT count(*) FROM public.migration_markers WHERE key IN ('0153_campaign_optimisations', '0154_campaign_month_end_marks'))::text AS found, '2' AS expected,
       (SELECT count(*) FROM public.migration_markers WHERE key IN ('0153_campaign_optimisations', '0154_campaign_month_end_marks')) = 2 AS ok
UNION ALL
SELECT 'campaign_optimisations: 11 columns',
       (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'campaign_optimisations')::text, '11',
       (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'campaign_optimisations') = 11
UNION ALL
SELECT 'campaign_month_end_marks: 8 columns',
       (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'campaign_month_end_marks')::text, '8',
       (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'campaign_month_end_marks') = 8
UNION ALL
SELECT 'both tables: row level security on',
       ((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.campaign_optimisations'::regclass) AND (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.campaign_month_end_marks'::regclass))::text, 'true',
       (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.campaign_optimisations'::regclass) AND (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.campaign_month_end_marks'::regclass)
UNION ALL
SELECT 'both tables: no ava_readonly grant',
       (SELECT count(*) FROM information_schema.role_table_grants WHERE grantee = 'ava_readonly' AND table_name IN ('campaign_optimisations', 'campaign_month_end_marks'))::text, '0',
       (SELECT count(*) FROM information_schema.role_table_grants WHERE grantee = 'ava_readonly' AND table_name IN ('campaign_optimisations', 'campaign_month_end_marks')) = 0
UNION ALL
SELECT 'campaign_month_end_marks: one active tick per item (unique index)',
       (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'campaign_month_end_marks_active_uq')::text, '1',
       (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'campaign_month_end_marks_active_uq') = 1;
