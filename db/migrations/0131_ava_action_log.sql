-- Migration 0131: ava_action_log (AVA roadmap R4, the audit link for AVA actions)
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- The guarded run file for Luke is sql/supabase/2026-11-30_0131_ava_action_log_SUPABASE.sql
-- (same DDL, with BEFORE and AFTER checks). Run that one.
-- Idempotent: migration_markers guard.
--
-- Why: AVA proposes, a person confirms in the app's own UI, the app's
-- existing function writes. One row per confirmed proposal records the ask,
-- the proposal (and a hash of it, unique, so one proposal applies once), who
-- proposed and confirmed it, any second finance admin (R5), and the result.
-- Plan versions, billing_revisions and finance_edits stay the main audit.
--
-- RLS on, no policies (server connection only), no ava_readonly grant: AVA
-- never reads its own log. Code writes it only behind switches that need
-- this marker (requiresMarker), so the mirror deploys in any order.
-- Mirror: db/schema/avaActionLog.ts (avaActionLog).

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0131_ava_action_log') THEN
    RAISE NOTICE '0131 already applied - no-op';
    RETURN;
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
END
$$;
