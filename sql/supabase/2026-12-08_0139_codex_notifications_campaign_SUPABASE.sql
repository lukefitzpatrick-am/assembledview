-- 0139_codex_notifications_campaign: guarded run file for Luke.
-- Luke runs this by hand in the Supabase SQL Editor, AFTER 0138.
-- Same DDL as db/migrations/0139_codex_notifications_campaign.sql (the repo copy, AUTHOR ONLY).
--
-- What it does
--   Adds two empty columns to public.codex_notifications so the Tasks bell
--   and the daily email can carry "version 12 of a campaign you follow was
--   published": mba_number (the campaign) and version_number. Existing rows
--   are not changed. A campaign's notices go with it if the plan master is
--   ever deleted. Writes the marker 0139_codex_notifications_campaign.
--
-- Run order
--   1. Run the BEFORE block. Check every expected value.
--   2. Run the DO block. It does nothing if the marker exists, and rolls back
--      if any check inside fails.
--   3. Run the AFTER block. Check every expected value.

-- ===================== BEFORE (read only) =====================
SELECT key FROM public.migration_markers WHERE key = '0139_codex_notifications_campaign';  -- expect 0 rows
SELECT key FROM public.migration_markers WHERE key = '0138_campaign_follows';              -- expect 1 row (run 0138 first)
SELECT count(*) AS cols FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'codex_notifications'
   AND column_name IN ('mba_number', 'version_number');                                    -- expect 0
SELECT count(*) AS notifications FROM public.codex_notifications;                          -- note the number

-- ===================== CHANGE (one DO block) =====================
DO $$
DECLARE
  n_cols integer;
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0139_codex_notifications_campaign') THEN
    RAISE NOTICE '0139 already applied - no-op';
    RETURN;
  END IF;

  ALTER TABLE public.codex_notifications
    ADD COLUMN mba_number text,
    ADD COLUMN version_number integer;

  ALTER TABLE public.codex_notifications
    ADD CONSTRAINT codex_notifications_mba_number_media_plan_masters_mba_number_fk FOREIGN KEY (mba_number)
      REFERENCES public.media_plan_masters (mba_number) ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT codex_notifications_version_number_check CHECK (version_number IS NULL OR version_number >= 1);

  CREATE INDEX codex_notifications_mba_number_idx ON public.codex_notifications (mba_number);

  SELECT count(*) INTO n_cols FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'codex_notifications'
     AND column_name IN ('mba_number', 'version_number');
  IF n_cols <> 2 THEN
    RAISE EXCEPTION 'expected 2 new columns on codex_notifications, found %', n_cols;
  END IF;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0139_codex_notifications_campaign', 'codex_notifications.mba_number + version_number (followed campaign notices). No row changes.');
END
$$;

-- ===================== AFTER (read only) =====================
SELECT key FROM public.migration_markers WHERE key = '0139_codex_notifications_campaign';  -- expect 1 row
SELECT count(*) AS notifications FROM public.codex_notifications;                          -- expect the BEFORE number
SELECT count(*) AS with_campaign FROM public.codex_notifications WHERE mba_number IS NOT NULL;  -- expect 0
SELECT count(*) AS cols FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'codex_notifications'
   AND column_name IN ('mba_number', 'version_number');                                    -- expect 2
