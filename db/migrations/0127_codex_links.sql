-- Migration 0127: codex_links (Codex phase 1, links between work items and app entities)
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- The guarded run file for Luke is sql/supabase/2026-11-29_0127_codex_links_SUPABASE.sql
-- (same DDL, with BEFORE and AFTER checks). Run that one.
-- Idempotent: migration_markers guard.
--
-- Why: Codex roadmap phase 1. A work item (a task today; notes, decisions
-- and threads later) links to the things it is about: a client, an MBA, a
-- plan line, a billing record, a meeting, another item, a web link, and in
-- phase 2 a Microsoft 365 email, Teams message or file. Each link is read
-- from both ends: the task lists its links, and an MBA or client page lists
-- every item linked to it.
--
-- What it adds: public.codex_links. Generic from the start:
--   from_kind / from_id: the item (from_kind 'task' only until notes exist).
--   to_kind / to_ref: the target. to_ref is text so one column holds a
--     client id, an MBA number (as media_plan_masters spells it), a line_item_id, a
--     billing record id, a URL or a Graph id. No FK: the server function
--     checks the target exists at write time (lib/codex/linksRepo.ts),
--     like tasks.client_id (DI-12).
--   label: optional display text (a URL's title, an email's subject).
--   owner_email: set only for m365_* kinds; the person whose Microsoft
--     account the target belongs to. Their preview is shown to them only.
--   created_by_email: from the session, never from the request body.
-- Unique (from_kind, from_id, to_kind, to_ref): one link per pair.
-- Indexes both ways: the item's links, and everything linked to a target.
-- CHECKs on both kind lists. RLS on, no policies (server connection only,
-- so client-role logins and anon never read it), no ava_readonly grant.
--
-- Mirror: db/schema/codex.ts (codexLinks). The code reads the table only
-- behind the switch codex_links, which needs this marker (requiresMarker),
-- so the mirror can deploy in any order.

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0127_codex_links') THEN
    RAISE NOTICE '0127 already applied - no-op';
    RETURN;
  END IF;

  CREATE TABLE IF NOT EXISTS public.codex_links (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    from_kind        text NOT NULL,
    from_id          bigint NOT NULL,
    to_kind          text NOT NULL,
    to_ref           text NOT NULL,
    label            text,
    owner_email      text,
    created_by_email text NOT NULL,
    created_at       timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT codex_links_from_kind_check CHECK (from_kind IN ('task', 'note', 'decision', 'thread')),
    CONSTRAINT codex_links_to_kind_check CHECK (to_kind IN (
      'client', 'mba', 'line', 'billing', 'meeting', 'task', 'url',
      'm365_mail', 'm365_message', 'm365_file'
    )),
    CONSTRAINT codex_links_to_ref_check CHECK (length(to_ref) BETWEEN 1 AND 2000),
    CONSTRAINT codex_links_label_check CHECK (label IS NULL OR length(label) <= 300),
    CONSTRAINT codex_links_owner_check CHECK ((to_kind LIKE 'm365\_%') = (owner_email IS NOT NULL)),
    CONSTRAINT codex_links_pair_unique UNIQUE (from_kind, from_id, to_kind, to_ref)
  );

  CREATE INDEX IF NOT EXISTS idx_codex_links_target ON public.codex_links (to_kind, to_ref);

  COMMENT ON TABLE public.codex_links IS
    'Codex links (roadmap phase 1): a work item (from_kind/from_id) linked to a client, MBA, plan line, billing record, meeting, item, URL or Microsoft 365 object (to_kind/to_ref). No FK: the server checks the target at write time. m365_* rows carry owner_email.';

  ALTER TABLE public.codex_links ENABLE ROW LEVEL SECURITY;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0127_codex_links', 'codex_links (Codex phase 1 links). Empty, RLS on, no policies, no ava grant.');
END
$$;
