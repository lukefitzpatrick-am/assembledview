-- 0131_ava_action_log: guarded run file for Luke.
-- Supabase project slpdibnxtpdlttbbczvg. Luke runs this by hand in the SQL Editor.
-- Same DDL as db/migrations/0131_ava_action_log.sql (the repo copy, AUTHOR ONLY).
--
-- What it does
--   Creates public.ava_action_log (empty, RLS on, no policies, no ava_readonly
--   grant) and writes the marker 0131_ava_action_log. Touches no existing rows.
--   Until this runs, AVA's confirm switches read off and can't be turned on.
--
-- Order
--   1. Run the BEFORE block. Check every expected value.
--   2. Run the DO block. It refuses (nothing done) if the marker or the
--      table already exists, and rolls back if any AFTER check inside fails.
--   3. Run the AFTER block. Check every expected value.

-- ===================== 1. BEFORE (read only) =====================
SELECT to_regclass('public.ava_action_log') AS ava_action_log;                -- expect NULL
SELECT count(*) AS marker_rows FROM public.migration_markers
 WHERE key = '0131_ava_action_log';                                           -- expect 0

-- ===================== 2. CHANGE (one DO block) =====================
DO $$
DECLARE
  n_cols   integer;
  n_rls    integer;
  n_grant  integer;
  n_marker integer;
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0131_ava_action_log') THEN
    RAISE EXCEPTION 'marker 0131_ava_action_log already exists - nothing done';
  END IF;
  IF to_regclass('public.ava_action_log') IS NOT NULL THEN
    RAISE EXCEPTION 'ava_action_log already exists - nothing done';
  END IF;

  CREATE TABLE public.ava_action_log (
    id                        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    action                    text NOT NULL,
    proposal_hash             text NOT NULL,
    ask                       text,
    proposal                  jsonb NOT NULL,
    proposed_by_email         text NOT NULL,
    confirmed_by_email        text,
    second_confirmed_by_email text,
    status                    text NOT NULL DEFAULT 'proposed',
    result_ref                text,
    error                     text,
    created_at                timestamptz NOT NULL DEFAULT now(),
    updated_at                timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ava_action_log_action_check CHECK (action IN ('codex_task_create', 'm365_mail_draft', 'plan_draft', 'billing_revision', 'client_brain_save')),
    CONSTRAINT ava_action_log_status_check CHECK (status IN ('proposed', 'awaiting_second', 'applying', 'applied', 'failed', 'refused')),
    CONSTRAINT ava_action_log_ask_check CHECK (ask IS NULL OR length(ask) <= 4000),
    CONSTRAINT ava_action_log_second_check CHECK (second_confirmed_by_email IS NULL OR second_confirmed_by_email <> confirmed_by_email),
    CONSTRAINT ava_action_log_hash_unique UNIQUE (proposal_hash)
  );
  CREATE INDEX idx_ava_action_log_status ON public.ava_action_log (status, created_at);
  COMMENT ON TABLE public.ava_action_log IS
    'AVA action log (R4): one row per AVA proposal a person confirmed (or that waits for a second finance admin). The ask, the proposal and its hash, who proposed and confirmed, and the result. The main audit stays plan versions, billing_revisions and finance_edits.';
  ALTER TABLE public.ava_action_log ENABLE ROW LEVEL SECURITY;
  INSERT INTO public.migration_markers (key, note)
  VALUES ('0131_ava_action_log', 'ava_action_log (AVA R4 audit link). Empty, RLS on, no policies, no ava grant.');

  -- AFTER checks inside the block: any failure rolls the whole block back.
  SELECT count(*) INTO n_cols FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'ava_action_log';
  IF n_cols <> 13 THEN RAISE EXCEPTION 'expected 13 columns, found %', n_cols; END IF;
  SELECT count(*) INTO n_rls FROM pg_class
   WHERE oid = 'public.ava_action_log'::regclass AND relrowsecurity;
  IF n_rls <> 1 THEN RAISE EXCEPTION 'RLS is not on'; END IF;
  SELECT count(*) INTO n_grant FROM information_schema.role_table_grants
   WHERE table_schema = 'public' AND table_name = 'ava_action_log' AND grantee = 'ava_readonly';
  IF n_grant <> 0 THEN RAISE EXCEPTION 'ava_readonly has a grant on ava_action_log'; END IF;
  SELECT count(*) INTO n_marker FROM public.migration_markers WHERE key = '0131_ava_action_log';
  IF n_marker <> 1 THEN RAISE EXCEPTION 'marker missing'; END IF;
END
$$;

-- ===================== 3. AFTER (read only) =====================
SELECT count(*) AS action_rows FROM public.ava_action_log;                    -- expect 0
SELECT conname FROM pg_constraint
 WHERE conrelid = 'public.ava_action_log'::regclass ORDER BY conname;         -- expect 6 rows:
  -- ava_action_log_action_check, ava_action_log_ask_check, ava_action_log_hash_unique,
  -- ava_action_log_pkey, ava_action_log_second_check, ava_action_log_status_check
SELECT indexname FROM pg_indexes
 WHERE schemaname = 'public' AND tablename = 'ava_action_log' ORDER BY indexname; -- expect 3 rows:
  -- ava_action_log_hash_unique, ava_action_log_pkey, idx_ava_action_log_status
SELECT key FROM public.migration_markers WHERE key = '0131_ava_action_log';   -- expect 1 row
