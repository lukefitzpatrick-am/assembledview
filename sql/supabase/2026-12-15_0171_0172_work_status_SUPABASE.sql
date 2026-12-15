-- 0171 + 0172 Fixes and features page. Supabase SQL Editor: paste this whole file and press Run once.
-- Safe to run twice: the second run does nothing. Safe before the code is live.
-- The last result is one row of checks: every column should say true.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0171_work_status') THEN
    RAISE NOTICE '0171 already applied - no-op';
    RETURN;
  END IF;
  IF to_regclass('public.work_status_items') IS NOT NULL OR to_regclass('public.work_status_runs') IS NOT NULL THEN
    RAISE EXCEPTION 'work_status tables already exist without the 0171 marker; stop and ask before going on';
  END IF;

  CREATE TABLE public.work_status_items (
    key                 text PRIMARY KEY,
    kind                text NOT NULL,
    title               text NOT NULL,
    summary             text,
    area                text,
    step                smallint NOT NULL,
    waiting_on          text,
    on_hold             boolean NOT NULL DEFAULT false,
    raised_by           text,
    raised_by_emails    text[] NOT NULL DEFAULT '{}',
    raised_on           date,
    next_step           text,
    clients             text,
    reference           text,
    history             jsonb NOT NULL DEFAULT '[]'::jsonb,
    changed_at          timestamptz NOT NULL DEFAULT now(),
    live_on             date,
    hidden              boolean NOT NULL DEFAULT false,
    title_override      text,
    next_step_override  text,
    edited_by           text,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT work_status_items_key_check CHECK (key ~ '^[a-z][a-z0-9_-]{0,19}:[A-Za-z0-9._-]{1,79}$'),
    CONSTRAINT work_status_items_kind_check CHECK (kind IN ('fix', 'feature', 'improvement')),
    CONSTRAINT work_status_items_title_check CHECK (char_length(btrim(title)) BETWEEN 1 AND 140),
    CONSTRAINT work_status_items_step_check CHECK (step BETWEEN 0 AND 5),
    CONSTRAINT work_status_items_history_check CHECK (jsonb_typeof(history) = 'array'),
    CONSTRAINT work_status_items_override_check CHECK (
      (title_override IS NULL OR char_length(btrim(title_override)) BETWEEN 1 AND 140)
      AND (next_step_override IS NULL OR char_length(next_step_override) <= 300))
  );
  CREATE INDEX work_status_items_changed_idx ON public.work_status_items (changed_at DESC NULLS LAST);
  ALTER TABLE public.work_status_items ENABLE ROW LEVEL SECURITY;
  COMMENT ON TABLE public.work_status_items IS
    'Fixes and features page (Q595-609): one row per fix or feature, step 0 Heard to 5 Live, written twice a day by the Claude run through /api/cron/work-status. Admins hide or reword; that resets when the step changes. Staff only.';

  CREATE TABLE public.work_status_runs (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ran_at      timestamptz NOT NULL DEFAULT now(),
    item_count  integer NOT NULL,
    went_live   integer NOT NULL DEFAULT 0
  );
  ALTER TABLE public.work_status_runs ENABLE ROW LEVEL SECURITY;
  COMMENT ON TABLE public.work_status_runs IS 'One row per twice-daily Fixes and features update: when, how many items, how many went live.';

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0171_work_status', 'work_status_items + work_status_runs for the Fixes and features page. RLS on, no ava grant.');
END
$$;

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

-- ===================== Checks (read only, one row) =====================
SELECT
  EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0171_work_status') AS marker_0171_written,
  EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0172_work_status_notices') AS marker_0172_written,
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.work_status_items'::regclass) AS items_rls_on,
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.work_status_runs'::regclass) AS runs_rls_on,
  pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conname = 'codex_notifications_target_check')) LIKE '%work_status%' AS bell_accepts_work_status,
  NOT EXISTS (
    SELECT 1 FROM information_schema.role_table_grants
    WHERE grantee = 'ava_readonly' AND table_name IN ('work_status_items', 'work_status_runs')
  ) AS no_ava_grant;

-- ===================== Rollback (only if you must undo, before anyone uses it) =====================
-- BEGIN;
-- DELETE FROM public.codex_notifications WHERE target_kind = 'work_status';
-- ALTER TABLE public.codex_notifications DROP CONSTRAINT codex_notifications_target_check;
-- ALTER TABLE public.codex_notifications ADD CONSTRAINT codex_notifications_target_check CHECK (
--   (target_kind IS NULL AND target_ref IS NULL)
--   OR (target_kind IN ('note', 'thread', 'brief') AND target_ref IS NOT NULL AND length(target_ref) BETWEEN 1 AND 100));
-- DROP TABLE public.work_status_runs;
-- DROP TABLE public.work_status_items;
-- DELETE FROM public.migration_markers WHERE key IN ('0171_work_status', '0172_work_status_notices');
-- COMMIT;
