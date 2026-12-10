-- 0151_campaign_step_marks (campaign path phase C, Luke decided Q290-334 on 10 Dec 2026)
-- AUTHOR ONLY. Luke runs sql/supabase/2026-12-10_0151_campaign_step_marks_SUPABASE.sql
-- (same DDL plus one grid of checks). Safe before the code: an empty table nothing reads yet.
-- The ticks a person makes on the seven-step strip: brief_confirmed,
-- response_presented, peer_reviewed (with the plan version reviewed; optional,
-- Q304) and closed (after the end date). Untick stamps archived_at/_by; the row
-- is kept (archive, never delete). One active row per (mba, step, version).
-- Works for every campaign, also those made before Create campaign (no setup row).
-- campaign_setups.brief_confirmed_at/_by (0150) stay unused: the tick lives here.
-- RLS on, no policies, no ava grant. Marker 0151_campaign_step_marks.
-- Mirror: db/schema/campaignStepMarks.ts, snapshot db/drizzle/0059 (journal idx 56, prevId on 0058).

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0151_campaign_step_marks') THEN
    RAISE NOTICE '0151 already applied - no-op';
    RETURN;
  END IF;
  IF to_regclass('public.campaign_step_marks') IS NOT NULL THEN
    RAISE EXCEPTION 'public.campaign_step_marks already exists without the 0151 marker; stop and ask before going on';
  END IF;

  CREATE TABLE public.campaign_step_marks (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    mba_number      text NOT NULL,
    step            text NOT NULL,
    version_number  integer,
    marked_by       text NOT NULL,
    marked_at       timestamptz NOT NULL DEFAULT now(),
    archived_at     timestamptz,
    archived_by     text,
    CONSTRAINT campaign_step_marks_mba_number_media_plan_masters_mba_number_fk FOREIGN KEY (mba_number)
      REFERENCES public.media_plan_masters (mba_number) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT campaign_step_marks_step_check CHECK (step IN ('brief_confirmed', 'response_presented', 'peer_reviewed', 'closed')),
    CONSTRAINT campaign_step_marks_version_check CHECK ((step = 'peer_reviewed') = (version_number IS NOT NULL AND version_number > 0)),
    CONSTRAINT campaign_step_marks_marked_by_check CHECK (marked_by = lower(btrim(marked_by)) AND char_length(marked_by) BETWEEN 3 AND 320)
  );
  CREATE UNIQUE INDEX campaign_step_marks_active_uq ON public.campaign_step_marks (mba_number, step, coalesce(version_number, 0)) WHERE archived_at IS NULL;
  ALTER TABLE public.campaign_step_marks ENABLE ROW LEVEL SECURITY;
  COMMENT ON TABLE public.campaign_step_marks IS
    'Ticks on the campaign path strip (Brief confirmed, Response presented, Peer reviewed, Closed). Untick archives. Staff only.';

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0151_campaign_step_marks', 'campaign_step_marks for the seven-step strip (phase C). RLS on, no ava grant.');
END
$$;
