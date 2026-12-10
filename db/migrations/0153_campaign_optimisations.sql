-- 0153_campaign_optimisations (campaign path phase F, Luke decided Q321 on 10 Dec 2026)
-- AUTHOR ONLY. Luke runs sql/supabase/2026-12-10_0153_0154_campaign_live_loop_SUPABASE.sql
-- (0153 and 0154 DDL plus one grid of checks). Safe before the code: an empty table nothing reads yet.
-- campaign_optimisations: the optimisation log on the campaign (replaces the CAM-18 workbook for
--   new campaigns): date, line (optional, from the published plan), change, why, who. Remove
--   archives the row (archive, never delete). It feeds the PCA.
-- RLS on, no policies, no ava grant. Marker 0153_campaign_optimisations.
-- Mirror: db/schema/campaignLive.ts, snapshot db/drizzle/0061 (journal idx 58, prevId on 0060).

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
