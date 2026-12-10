-- 0154_campaign_month_end_marks (campaign path phase F, Luke decided Q323 on 10 Dec 2026)
-- AUTHOR ONLY. Luke runs sql/supabase/2026-12-10_0153_0154_campaign_live_loop_SUPABASE.sql
-- (0153 and 0154 DDL plus one grid of checks). Safe before the code: an empty table nothing reads yet.
-- campaign_month_end_marks: hand ticks on a campaign's month-end card, one per (mba, month, item):
--   partner_proformas, aa_proforma, delivery_locked. A view only: nothing in billing reads it.
--   Untick archives the row (archive, never delete).
-- RLS on, no policies, no ava grant. Marker 0154_campaign_month_end_marks.
-- Mirror: db/schema/campaignLive.ts, snapshot db/drizzle/0062 (journal idx 59, prevId on 0061).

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
