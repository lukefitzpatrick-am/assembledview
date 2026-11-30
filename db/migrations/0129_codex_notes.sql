-- Migration 0129: Codex phase 3, notes, decisions and client or MBA threads
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- The guarded run file for Luke is sql/supabase/2026-11-30_0129_codex_notes_SUPABASE.sql
-- (same DDL, with BEFORE and AFTER checks). Run that one.
-- Idempotent: migration_markers guard.
--
-- Why: Codex roadmap phase 3 (discovery
-- docs/superpowers/DISCOVERY-codex-phase3-notes-decisions-2026-11-30.md,
-- approved 30 Nov with every recommended answer: P3-D1 short notes, briefs
-- and decisions in Codex; P3-D2 one thread per client and MBA in Codex;
-- P3-D3 a saved decision is never edited, a later one supersedes it; P3-D4
-- one editor at a time, every save a version).
--
-- Every new row belongs to one client or one MBA: scope_kind 'client' with
-- scope_ref the client id as text, or scope_kind 'mba' with scope_ref the
-- MBA number in lower case.
--
-- What it adds (all empty):
--   codex_notes            one row per note: title, owner, current version,
--                          the one-editor lock (lock_email, lock_until),
--                          soft delete.
--   codex_note_versions    every save, never updated or deleted (trigger).
--   codex_note_comments    comments on a note, shaped like task_comments.
--   codex_decisions        question, options, choice, who decided, why,
--                          when, optional plan version; never updated or
--                          deleted (trigger). supersedes_id points at the
--                          decision it replaces (at most one successor).
--   codex_thread_messages  the one thread per client or MBA; edited or
--                          deleted (soft) only by the author, logged in
--                          codex_activity by the app.
--   codex_thread_followers who follows a client or MBA thread.
-- And on codex_notifications: target_kind and target_ref (nullable), so a
-- mention in a note, a comment on a note or a thread message can notify
-- without a task. Existing rows keep both NULL.
--
-- RLS on, no policies (server connection only), no ava_readonly grant on any
-- new table. Read only behind the switch codex_notes, which needs this
-- marker (requiresMarker). Mirror: db/schema/codex.ts.

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0129_codex_notes') THEN
    RAISE NOTICE '0129 already applied - no-op';
    RETURN;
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
END
$$;
