-- Run in the Supabase SQL editor (production), once. Safe to run again: it does nothing the second time.
-- 0151 campaign_step_marks: the ticks on the campaign path strip (phase C).
-- Adds one empty table. Changes no existing row. Paste all of it, press Run, check every ok is true.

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

-- ===================== CHECKS (one grid, every ok should be true) =====================
SELECT 'marker 0151 present' AS check_name,
       (SELECT count(*) FROM public.migration_markers WHERE key = '0151_campaign_step_marks')::text AS found, '1' AS expected,
       (SELECT count(*) FROM public.migration_markers WHERE key = '0151_campaign_step_marks') = 1 AS ok
UNION ALL
SELECT 'campaign_step_marks: 8 columns',
       (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'campaign_step_marks')::text, '8',
       (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'campaign_step_marks') = 8
UNION ALL
SELECT 'campaign_step_marks: row level security on',
       (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.campaign_step_marks'::regclass)::text, 'true',
       (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.campaign_step_marks'::regclass)
UNION ALL
SELECT 'campaign_step_marks: no ava_readonly grant',
       (SELECT count(*) FROM information_schema.role_table_grants WHERE grantee = 'ava_readonly' AND table_name = 'campaign_step_marks')::text, '0',
       (SELECT count(*) FROM information_schema.role_table_grants WHERE grantee = 'ava_readonly' AND table_name = 'campaign_step_marks') = 0
UNION ALL
SELECT 'campaign_step_marks: one active tick per step (unique index)',
       (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'campaign_step_marks_active_uq')::text, '1',
       (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'campaign_step_marks_active_uq') = 1;
