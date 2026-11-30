-- 0129_codex_notes: guarded run file for Luke.
-- Supabase project slpdibnxtpdlttbbczvg. Luke runs this by hand in the SQL Editor.
-- Same DDL as db/migrations/0129_codex_notes.sql (the repo copy, AUTHOR ONLY).
--
-- What it does
--   Creates six empty tables for Codex phase 3 (codex_notes,
--   codex_note_versions, codex_note_comments, codex_decisions,
--   codex_thread_messages, codex_thread_followers), each with RLS on, no
--   policies and no ava_readonly grant; the function codex_refuse_change and
--   two triggers that stop note versions and decisions being changed or
--   deleted; adds two nullable columns (target_kind, target_ref) and a CHECK to
--   codex_notifications (existing rows keep NULL and pass); writes the marker
--   0129_codex_notes. Changes no existing row. Until this runs the codex_notes
--   switch reads off and can't be turned on.
--
-- Order
--   1. Run the BEFORE block. Check every expected value.
--   2. Run the DO block. It refuses (nothing done) if the marker or a table
--      already exists, and rolls back if any AFTER check inside fails.
--   3. Run the AFTER block. Check every expected value.

-- ===================== 1. BEFORE (read only) =====================
SELECT to_regclass('public.codex_notes') AS codex_notes,
       to_regclass('public.codex_decisions') AS codex_decisions,
       to_regclass('public.codex_thread_messages') AS codex_thread_messages; -- expect NULL, NULL, NULL
SELECT count(*) AS marker_rows FROM public.migration_markers
 WHERE key = '0129_codex_notes';                                           -- expect 0
SELECT count(*) AS target_columns FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'codex_notifications'
   AND column_name IN ('target_kind', 'target_ref');                         -- expect 0

-- ===================== 2. CHANGE (one DO block) =====================
DO $$
DECLARE
  n_tables integer;
  n_rls    integer;
  n_grant  integer;
  n_trig   integer;
  n_cols   integer;
  n_marker integer;
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0129_codex_notes') THEN
    RAISE EXCEPTION 'marker 0129_codex_notes already exists - nothing done';
  END IF;
  IF to_regclass('public.codex_notes') IS NOT NULL OR to_regclass('public.codex_decisions') IS NOT NULL
     OR to_regclass('public.codex_thread_messages') IS NOT NULL THEN
    RAISE EXCEPTION 'a phase 3 table already exists - nothing done';
  END IF;

  CREATE OR REPLACE FUNCTION public.codex_refuse_change() RETURNS trigger
    LANGUAGE plpgsql AS $fn$
  BEGIN
    RAISE EXCEPTION '% rows are never changed or deleted', TG_TABLE_NAME;
  END
  $fn$;

  CREATE TABLE IF NOT EXISTS public.codex_notes (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    scope_kind       text NOT NULL,
    scope_ref        text NOT NULL,
    title            text NOT NULL,
    owner_email      text NOT NULL,
    current_version  integer NOT NULL DEFAULT 1,
    lock_email       text,
    lock_until       timestamptz,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    deleted_at       timestamptz,
    CONSTRAINT codex_notes_scope_check CHECK (
      (scope_kind = 'client' AND scope_ref ~ '^[1-9][0-9]{0,18}$')
      OR (scope_kind = 'mba' AND scope_ref = lower(scope_ref) AND length(scope_ref) BETWEEN 1 AND 64)),
    CONSTRAINT codex_notes_title_check CHECK (length(btrim(title)) BETWEEN 1 AND 200),
    CONSTRAINT codex_notes_version_check CHECK (current_version >= 1),
    CONSTRAINT codex_notes_lock_check CHECK ((lock_email IS NULL) = (lock_until IS NULL))
  );
  CREATE INDEX IF NOT EXISTS idx_codex_notes_scope ON public.codex_notes (scope_kind, scope_ref, updated_at DESC);

  CREATE TABLE IF NOT EXISTS public.codex_note_versions (
    note_id         bigint NOT NULL REFERENCES public.codex_notes (id),
    version         integer NOT NULL,
    title           text NOT NULL,
    body            text NOT NULL,
    saved_by_email  text NOT NULL,
    saved_at        timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT codex_note_versions_pkey PRIMARY KEY (note_id, version),
    CONSTRAINT codex_note_versions_version_check CHECK (version >= 1),
    CONSTRAINT codex_note_versions_title_check CHECK (length(btrim(title)) BETWEEN 1 AND 200),
    CONSTRAINT codex_note_versions_body_check CHECK (length(body) <= 100000)
  );
  CREATE TRIGGER codex_note_versions_no_change BEFORE UPDATE OR DELETE ON public.codex_note_versions
    FOR EACH ROW EXECUTE FUNCTION public.codex_refuse_change();

  CREATE TABLE IF NOT EXISTS public.codex_note_comments (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    note_id       bigint NOT NULL REFERENCES public.codex_notes (id),
    body          text NOT NULL,
    author_email  text NOT NULL,
    author_name   text,
    mentions      jsonb NOT NULL DEFAULT '[]'::jsonb,
    created_at    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT codex_note_comments_body_check CHECK (length(btrim(body)) BETWEEN 1 AND 10000),
    CONSTRAINT codex_note_comments_mentions_check CHECK (jsonb_typeof(mentions) = 'array')
  );
  CREATE INDEX IF NOT EXISTS idx_codex_note_comments_note ON public.codex_note_comments (note_id, created_at);

  CREATE TABLE IF NOT EXISTS public.codex_decisions (
    id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    scope_kind        text NOT NULL,
    scope_ref         text NOT NULL,
    question          text NOT NULL,
    options           jsonb NOT NULL DEFAULT '[]'::jsonb,
    choice            text NOT NULL,
    rationale         text,
    decided_by_email  text NOT NULL,
    decided_on        date NOT NULL,
    plan_version_id   bigint REFERENCES public.media_plan_versions (id),
    supersedes_id     bigint REFERENCES public.codex_decisions (id),
    created_by_email  text NOT NULL,
    created_at        timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT codex_decisions_scope_check CHECK (
      (scope_kind = 'client' AND scope_ref ~ '^[1-9][0-9]{0,18}$')
      OR (scope_kind = 'mba' AND scope_ref = lower(scope_ref) AND length(scope_ref) BETWEEN 1 AND 64)),
    CONSTRAINT codex_decisions_question_check CHECK (length(btrim(question)) BETWEEN 1 AND 500),
    CONSTRAINT codex_decisions_choice_check CHECK (length(btrim(choice)) BETWEEN 1 AND 500),
    CONSTRAINT codex_decisions_rationale_check CHECK (rationale IS NULL OR length(rationale) <= 4000),
    CONSTRAINT codex_decisions_options_check CHECK (jsonb_typeof(options) = 'array' AND jsonb_array_length(options) <= 10),
    CONSTRAINT codex_decisions_not_self CHECK (supersedes_id IS NULL OR supersedes_id <> id),
    CONSTRAINT codex_decisions_supersedes_unique UNIQUE (supersedes_id)
  );
  CREATE INDEX IF NOT EXISTS idx_codex_decisions_scope ON public.codex_decisions (scope_kind, scope_ref, decided_on DESC);
  CREATE TRIGGER codex_decisions_no_change BEFORE UPDATE OR DELETE ON public.codex_decisions
    FOR EACH ROW EXECUTE FUNCTION public.codex_refuse_change();

  CREATE TABLE IF NOT EXISTS public.codex_thread_messages (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    scope_kind    text NOT NULL,
    scope_ref     text NOT NULL,
    body          text NOT NULL,
    mentions      jsonb NOT NULL DEFAULT '[]'::jsonb,
    author_email  text NOT NULL,
    author_name   text,
    created_at    timestamptz NOT NULL DEFAULT now(),
    edited_at     timestamptz,
    deleted_at    timestamptz,
    CONSTRAINT codex_thread_messages_scope_check CHECK (
      (scope_kind = 'client' AND scope_ref ~ '^[1-9][0-9]{0,18}$')
      OR (scope_kind = 'mba' AND scope_ref = lower(scope_ref) AND length(scope_ref) BETWEEN 1 AND 64)),
    CONSTRAINT codex_thread_messages_body_check CHECK (length(btrim(body)) BETWEEN 1 AND 10000),
    CONSTRAINT codex_thread_messages_mentions_check CHECK (jsonb_typeof(mentions) = 'array')
  );
  CREATE INDEX IF NOT EXISTS idx_codex_thread_messages_scope ON public.codex_thread_messages (scope_kind, scope_ref, created_at DESC);

  CREATE TABLE IF NOT EXISTS public.codex_thread_followers (
    scope_kind  text NOT NULL,
    scope_ref   text NOT NULL,
    email       text NOT NULL,
    reason      text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT codex_thread_followers_pkey PRIMARY KEY (scope_kind, scope_ref, email),
    CONSTRAINT codex_thread_followers_scope_check CHECK (scope_kind IN ('client', 'mba')),
    CONSTRAINT codex_thread_followers_email_check CHECK (email = lower(email) AND length(email) BETWEEN 3 AND 320),
    CONSTRAINT codex_thread_followers_reason_check CHECK (reason IN ('manual', 'posted', 'mentioned', 'unfollowed'))
  );

  ALTER TABLE public.codex_notifications ADD COLUMN IF NOT EXISTS target_kind text;
  ALTER TABLE public.codex_notifications ADD COLUMN IF NOT EXISTS target_ref text;
  ALTER TABLE public.codex_notifications ADD CONSTRAINT codex_notifications_target_check CHECK (
    (target_kind IS NULL AND target_ref IS NULL)
    OR (target_kind IN ('note', 'thread') AND target_ref IS NOT NULL AND length(target_ref) BETWEEN 1 AND 100));

  COMMENT ON TABLE public.codex_notes IS 'Codex phase 3: notes and briefs on one client or MBA. Body in codex_note_versions. One editor at a time (lock_email, lock_until).';
  COMMENT ON TABLE public.codex_note_versions IS 'Codex phase 3: every save of a note. Never updated or deleted.';
  COMMENT ON TABLE public.codex_decisions IS 'Codex phase 3: decisions on one client or MBA. Never updated or deleted; a later decision supersedes one (supersedes_id).';
  COMMENT ON TABLE public.codex_thread_messages IS 'Codex phase 3: the one discussion thread per client or MBA. Edited or soft-deleted only by the author.';

  ALTER TABLE public.codex_notes ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.codex_note_versions ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.codex_note_comments ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.codex_decisions ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.codex_thread_messages ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.codex_thread_followers ENABLE ROW LEVEL SECURITY;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0129_codex_notes', 'Codex phase 3 notes, versions, note comments, decisions, threads, thread followers; codex_notifications target columns. Empty, RLS on, no policies, no ava grant.');

  -- AFTER checks inside the block: any failure rolls the whole block back.
  SELECT count(*) INTO n_tables FROM information_schema.tables
   WHERE table_schema = 'public' AND table_name IN ('codex_notes','codex_note_versions','codex_note_comments','codex_decisions','codex_thread_messages','codex_thread_followers');
  IF n_tables <> 6 THEN RAISE EXCEPTION 'expected 6 tables, found %', n_tables; END IF;
  SELECT count(*) INTO n_rls FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
   WHERE s.nspname = 'public' AND c.relname IN ('codex_notes','codex_note_versions','codex_note_comments','codex_decisions','codex_thread_messages','codex_thread_followers') AND c.relrowsecurity;
  IF n_rls <> 6 THEN RAISE EXCEPTION 'RLS is not on for all 6 tables (%)', n_rls; END IF;
  SELECT count(*) INTO n_grant FROM information_schema.role_table_grants
   WHERE table_schema = 'public' AND table_name IN ('codex_notes','codex_note_versions','codex_note_comments','codex_decisions','codex_thread_messages','codex_thread_followers') AND grantee = 'ava_readonly';
  IF n_grant <> 0 THEN RAISE EXCEPTION 'ava_readonly has a grant on a phase 3 table'; END IF;
  SELECT count(*) INTO n_trig FROM pg_trigger
   WHERE tgname IN ('codex_note_versions_no_change', 'codex_decisions_no_change') AND NOT tgisinternal;
  IF n_trig <> 2 THEN RAISE EXCEPTION 'expected 2 no-change triggers, found %', n_trig; END IF;
  SELECT count(*) INTO n_cols FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'codex_notifications' AND column_name IN ('target_kind', 'target_ref');
  IF n_cols <> 2 THEN RAISE EXCEPTION 'codex_notifications target columns missing'; END IF;
  SELECT count(*) INTO n_marker FROM public.migration_markers WHERE key = '0129_codex_notes';
  IF n_marker <> 1 THEN RAISE EXCEPTION 'marker missing'; END IF;
END
$$;


-- ===================== 3. AFTER (read only) =====================
SELECT (SELECT count(*) FROM public.codex_notes) AS notes,
       (SELECT count(*) FROM public.codex_decisions) AS decisions,
       (SELECT count(*) FROM public.codex_thread_messages) AS messages;     -- expect 0, 0, 0
SELECT c.relname, c.relrowsecurity FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
 WHERE s.nspname = 'public' AND c.relname IN ('codex_notes','codex_note_versions','codex_note_comments','codex_decisions','codex_thread_messages','codex_thread_followers') ORDER BY 1;          -- expect 6 rows, all true
SELECT count(*) AS policies FROM pg_policies
 WHERE schemaname = 'public' AND tablename IN ('codex_notes','codex_note_versions','codex_note_comments','codex_decisions','codex_thread_messages','codex_thread_followers');                   -- expect 0
SELECT count(*) AS notifications_with_target FROM public.codex_notifications
 WHERE target_kind IS NOT NULL;                                             -- expect 0
SELECT key FROM public.migration_markers WHERE key = '0129_codex_notes';     -- expect 1 row
