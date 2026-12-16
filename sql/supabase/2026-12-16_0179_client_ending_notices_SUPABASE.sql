-- 0179 contract end alerts. Supabase SQL Editor: paste this whole file and press Run once.
-- Safe to run twice: the second run does nothing. Safe before the code is live. Changes one check on
-- codex_notifications (it now also allows bell notices about a client); no rows change.
-- The last result is one row of checks: every column should say true.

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

SELECT
  EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0179_client_ending_notices') AS marker_0179,
  (SELECT pg_get_constraintdef(oid) LIKE '%''client''%' FROM pg_constraint
    WHERE conname = 'codex_notifications_target_check' AND conrelid = 'public.codex_notifications'::regclass) AS client_target_allowed,
  (SELECT pg_get_constraintdef(oid) LIKE '%''work_status''%' FROM pg_constraint
    WHERE conname = 'codex_notifications_target_check' AND conrelid = 'public.codex_notifications'::regclass) AS work_status_still_allowed;
