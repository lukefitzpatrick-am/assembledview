-- Migration 0139: codex_notifications learns campaigns (followed campaign notices)
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- The guarded run file for Luke is sql/supabase/2026-12-08_0139_codex_notifications_campaign_SUPABASE.sql
-- (same DDL, with BEFORE and AFTER checks). Run that one, after 0138.
-- Idempotent: migration_markers guard.
--
-- Why: Luke (8 Dec 2026, Q133 to Q135) wants people who follow a campaign
-- told in the Tasks bell and the daily email when a plan version is saved or
-- published. Those notices have no task, so the row names the campaign.
--
-- What it adds to public.codex_notifications (no row changes, no backfill):
--   mba_number      text NULL, FK media_plan_masters(mba_number) ON DELETE CASCADE ON UPDATE CASCADE
--   version_number  integer NULL, 1 or more (the plan version the notice is about)
-- Index codex_notifications_mba_number_idx on (mba_number).
-- Task notices leave both NULL. A plan notice has task_id NULL and mba_number set.
--
-- Written by lib/codex/campaignNotify.ts (after a plan save) and read by the
-- bell and the digest (lib/codex/notificationsRepo.ts). Until this runs both
-- skip plan notices and read the table as before.
--
-- Mirror: db/schema/codex.ts, snapshot db/drizzle/0043_codex_notifications_campaign
-- (added once Luke applied this on 8 Dec 2026, C-540). Drizzle inserts name every
-- mirrored column, so a database without this fails every task notice.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0139_codex_notifications_campaign') THEN
    RAISE NOTICE '0139 already applied - no-op';
    RETURN;
  END IF;

  ALTER TABLE public.codex_notifications
    ADD COLUMN IF NOT EXISTS mba_number text,
    ADD COLUMN IF NOT EXISTS version_number integer;

  ALTER TABLE public.codex_notifications
    ADD CONSTRAINT codex_notifications_mba_number_media_plan_masters_mba_number_fk FOREIGN KEY (mba_number)
      REFERENCES public.media_plan_masters (mba_number) ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT codex_notifications_version_number_check CHECK (version_number IS NULL OR version_number >= 1);

  CREATE INDEX IF NOT EXISTS codex_notifications_mba_number_idx ON public.codex_notifications (mba_number);

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0139_codex_notifications_campaign', 'codex_notifications.mba_number + version_number (followed campaign notices). No row changes.');
END
$$;
