-- Migration 0133: Codex phase 4, one search indexes, AVA usage and Monday briefs
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- The guarded run file for Luke is sql/supabase/2026-11-30_0133_codex_phase4_SUPABASE.sql
-- (same DDL, with BEFORE and AFTER checks). Run that one.
-- Idempotent: migration_markers guard. Needs 0129_codex_notes first.
--
-- Why: Codex roadmap phase 4 (discovery
-- docs/superpowers/DISCOVERY-codex-phase4-5-2026-11-30.md, approved 30 Nov
-- with every recommended answer: P4-D2 Ask AVA for a draft, P4-D4 Monday
-- client brief to thread followers, P4-D5 one search, P4-D6 A$150 a month
-- cap on AVA drafts and briefs).
--
-- What it adds:
--   Three GIN full-text indexes for Codex search, matching the expressions in
--   lib/codex/scopeSearch.ts exactly (note versions title and body, decision
--   question, choice and reason, thread message body).
--   codex_ava_usage  one row per AVA call made by Codex (a draft or a brief):
--                    tokens and cost in micro US dollars, for the monthly cap.
--   codex_briefs     one Monday brief per client per week (unique), the text
--                    built from app data plus the AVA summary when under cap.
--   codex_notifications.target_kind may also be 'brief' (target_ref = brief id).
--
-- RLS on, no policies (server connection only), no ava_readonly grant on any
-- new table. Used only behind the switches codex_search_all, codex_ava_drafts
-- and codex_routines, which need this marker (requiresMarker).
-- Mirror: db/schema/codex.ts.

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0133_codex_phase4') THEN
    RAISE NOTICE '0133 already applied - no-op';
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0129_codex_notes') THEN
    RAISE EXCEPTION '0129_codex_notes must run before 0133';
  END IF;

  CREATE INDEX IF NOT EXISTS idx_codex_note_versions_fts
    ON public.codex_note_versions USING gin (to_tsvector('english'::regconfig, title || ' ' || body));
  CREATE INDEX IF NOT EXISTS idx_codex_decisions_fts
    ON public.codex_decisions USING gin (to_tsvector('english'::regconfig, question || ' ' || choice || ' ' || coalesce(rationale, '')));
  CREATE INDEX IF NOT EXISTS idx_codex_thread_messages_fts
    ON public.codex_thread_messages USING gin (to_tsvector('english'::regconfig, body));

  CREATE TABLE IF NOT EXISTS public.codex_ava_usage (
    id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind                text NOT NULL,
    actor_email         text,
    ref                 text NOT NULL,
    model               text NOT NULL,
    input_tokens        integer NOT NULL DEFAULT 0,
    output_tokens       integer NOT NULL DEFAULT 0,
    cache_write_tokens  integer NOT NULL DEFAULT 0,
    cache_read_tokens   integer NOT NULL DEFAULT 0,
    cost_micro_usd      bigint NOT NULL,
    created_at          timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT codex_ava_usage_kind_check CHECK (kind IN ('draft', 'brief')),
    CONSTRAINT codex_ava_usage_ref_check CHECK (length(ref) BETWEEN 1 AND 100),
    CONSTRAINT codex_ava_usage_cost_check CHECK (cost_micro_usd >= 0)
  );
  CREATE INDEX IF NOT EXISTS idx_codex_ava_usage_created ON public.codex_ava_usage (created_at);

  CREATE TABLE IF NOT EXISTS public.codex_briefs (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    scope_kind  text NOT NULL,
    scope_ref   text NOT NULL,
    week_of     date NOT NULL,
    body        text NOT NULL,
    summary     text,
    created_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT codex_briefs_scope_check CHECK (scope_kind = 'client' AND scope_ref ~ '^[1-9][0-9]{0,18}$'),
    CONSTRAINT codex_briefs_body_check CHECK (length(body) BETWEEN 1 AND 20000),
    CONSTRAINT codex_briefs_summary_check CHECK (summary IS NULL OR length(summary) <= 2000),
    CONSTRAINT codex_briefs_week_unique UNIQUE (scope_kind, scope_ref, week_of)
  );

  ALTER TABLE public.codex_notifications DROP CONSTRAINT codex_notifications_target_check;
  ALTER TABLE public.codex_notifications ADD CONSTRAINT codex_notifications_target_check CHECK (
    (target_kind IS NULL AND target_ref IS NULL)
    OR (target_kind IN ('note', 'thread', 'brief') AND target_ref IS NOT NULL AND length(target_ref) BETWEEN 1 AND 100));

  COMMENT ON TABLE public.codex_ava_usage IS 'Codex phase 4: one row per AVA draft or brief call, tokens and cost, for the monthly cap.';
  COMMENT ON TABLE public.codex_briefs IS 'Codex phase 4: the Monday client brief, one per client per week.';

  ALTER TABLE public.codex_ava_usage ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.codex_briefs ENABLE ROW LEVEL SECURITY;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0133_codex_phase4', 'Codex phase 4: search GIN indexes on note versions, decisions, thread messages; codex_ava_usage; codex_briefs; brief notification target. Empty, RLS on, no policies, no ava grant.');
END
$$;
