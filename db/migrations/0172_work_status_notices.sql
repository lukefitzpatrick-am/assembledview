-- 0172_work_status_notices (Fixes and features page, Luke Q607, 15 Dec 2026)
-- AUTHOR ONLY. In the same run file as 0171. Needs 0133.
-- codex_notifications.target_kind gains 'work_status' (target_ref = the work_status_items key): the bell
-- notice "... is now live" to whoever raised it. No row changes. Marker 0172_work_status_notices.
-- Mirror: db/schema/codex.ts codex_notifications_target_check, snapshot db/drizzle/0075.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0172_work_status_notices') THEN
    RAISE NOTICE '0172 already applied - no-op';
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0133_codex_phase4') THEN
    RAISE EXCEPTION 'Run 0133 (Codex phase 4) first';
  END IF;

  ALTER TABLE public.codex_notifications DROP CONSTRAINT codex_notifications_target_check;
  ALTER TABLE public.codex_notifications ADD CONSTRAINT codex_notifications_target_check CHECK (
    (target_kind IS NULL AND target_ref IS NULL)
    OR (target_kind IN ('note', 'thread', 'brief', 'work_status') AND target_ref IS NOT NULL AND length(target_ref) BETWEEN 1 AND 100));

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0172_work_status_notices', 'codex_notifications target_kind work_status: the bell notice when a fix or feature goes live (Q607).');
END
$$;
