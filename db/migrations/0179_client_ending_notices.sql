-- 0179_client_ending_notices (contract end alerts, Luke 16 Dec 2026, Q746 to Q749)
-- AUTHOR ONLY. Luke runs sql/supabase/2026-12-16_0179_client_ending_notices_SUPABASE.sql. Needs 0172.
-- codex_notifications.target_kind gains 'client' (target_ref = client:<id>:<contract|retainer>:<end>[:<notice by>]):
-- the daily bell notice to admins when a client's term is in its 90-day alert window. No row changes.
-- Safe before the code. Marker 0179_client_ending_notices.
-- Mirror: db/schema/codex.ts codex_notifications_target_check, snapshot db/drizzle/0083.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0179_client_ending_notices') THEN
    RAISE NOTICE '0179 already applied - no-op';
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0172_work_status_notices') THEN
    RAISE EXCEPTION 'Run 0172 (work status notices) first';
  END IF;

  ALTER TABLE public.codex_notifications DROP CONSTRAINT codex_notifications_target_check;
  ALTER TABLE public.codex_notifications ADD CONSTRAINT codex_notifications_target_check CHECK (
    (target_kind IS NULL AND target_ref IS NULL)
    OR (target_kind IN ('note', 'thread', 'brief', 'work_status', 'client') AND target_ref IS NOT NULL AND length(target_ref) BETWEEN 1 AND 100));

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0179_client_ending_notices', 'codex_notifications target_kind client: the contract ending-soon bell notice to admins (Q746-749).');
END
$$;
