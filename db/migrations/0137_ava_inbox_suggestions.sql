-- Production run file sql/supabase/2026-12-08_0137_..._SUPABASE.sql also turns on the switches codex_links,
-- codex_m365 and ava_taint_record (Luke Q162/Q163); that data step is not part of this schema migration.
-- Migration 0137: ava_inbox_suggestions and ava_inbox_scans (Q88, Q103-108)
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- The guarded run file for Luke is sql/supabase/2026-12-08_0137_ava_inbox_suggestions_SUPABASE.sql
-- (same DDL, with BEFORE and AFTER checks). Run that one.
-- Idempotent: migration_markers guard.
--
-- Why: Ava suggests tasks from a person's own mail, Teams chats and calendar.
-- Only the suggestion is stored (title, one-line note, link back, source id,
-- client); never the message text. Owner only. RLS on, no policies (server
-- connection only), no ava_readonly grant. Code writes it only behind switch
-- ava_inbox_scan, which needs this marker. Also widens 0131's action check
-- for client_brain_save (Q82) when ava_action_log already exists.
-- Mirror: db/schema/avaInboxSuggestions.ts, db/schema/avaActionLog.ts; Drizzle 0041.

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0137_ava_inbox_suggestions') THEN
    RAISE NOTICE '0137 already applied - no-op';
    RETURN;
  END IF;

  CREATE TABLE public.ava_inbox_suggestions (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    owner_email     text NOT NULL,
    source_kind     text NOT NULL,
    source_ref      text NOT NULL,
    source_link     text,
    received_at     timestamptz,
    kind            text NOT NULL,
    title           text NOT NULL,
    note            text,
    due_date        date,
    client_id       bigint REFERENCES public.clients(id) ON DELETE SET NULL,
    status          text NOT NULL DEFAULT 'proposed',
    created_task_id bigint REFERENCES public.tasks(id) ON DELETE SET NULL,
    created_at      timestamptz NOT NULL DEFAULT now(),
    decided_at      timestamptz,
    CONSTRAINT ava_inbox_suggestions_source_unique UNIQUE (owner_email, source_kind, source_ref),
    CONSTRAINT ava_inbox_suggestions_source_kind_check CHECK (source_kind IN ('mail', 'teams', 'calendar')),
    CONSTRAINT ava_inbox_suggestions_kind_check CHECK (kind IN ('action', 'reply', 'meeting')),
    CONSTRAINT ava_inbox_suggestions_status_check CHECK (status IN ('proposed', 'accepted', 'dismissed')),
    CONSTRAINT ava_inbox_suggestions_title_check CHECK (length(title) BETWEEN 1 AND 200),
    CONSTRAINT ava_inbox_suggestions_note_check CHECK (note IS NULL OR length(note) <= 300),
    CONSTRAINT ava_inbox_suggestions_ref_check CHECK (length(source_ref) <= 512),
    CONSTRAINT ava_inbox_suggestions_link_check CHECK (source_link IS NULL OR (length(source_link) <= 2000 AND source_link LIKE 'https://%')),
    CONSTRAINT ava_inbox_suggestions_owner_check CHECK (owner_email = lower(owner_email))
  );
  CREATE INDEX idx_ava_inbox_suggestions_owner ON public.ava_inbox_suggestions (owner_email, status, created_at);
  COMMENT ON TABLE public.ava_inbox_suggestions IS
    'Ava task suggestions from a person''s own mail, Teams chats and calendar (Q88). Owner only. A title, a one-line note and a link back; never the message text. Unaccepted rows are deleted after 14 days.';
  ALTER TABLE public.ava_inbox_suggestions ENABLE ROW LEVEL SECURITY;

  CREATE TABLE public.ava_inbox_scans (
    owner_email text PRIMARY KEY,
    scanned_at  timestamptz NOT NULL DEFAULT now(),
    first_scanned_at timestamptz NOT NULL DEFAULT now(),
    last_error  text,
    CONSTRAINT ava_inbox_scans_owner_check CHECK (owner_email = lower(owner_email)),
    CONSTRAINT ava_inbox_scans_error_check CHECK (last_error IS NULL OR length(last_error) <= 200)
  );
  COMMENT ON TABLE public.ava_inbox_scans IS 'When each person''s Ava task list was last refreshed from mail, Teams and calendar (once a day plus Refresh).';
  ALTER TABLE public.ava_inbox_scans ENABLE ROW LEVEL SECURITY;

  -- Q82: brain saves are logged too. Widen 0131's check when 0131 is already in.
  IF to_regclass('public.ava_action_log') IS NOT NULL THEN
    ALTER TABLE public.ava_action_log DROP CONSTRAINT IF EXISTS ava_action_log_action_check;
    ALTER TABLE public.ava_action_log ADD CONSTRAINT ava_action_log_action_check
      CHECK (action IN ('codex_task_create', 'm365_mail_draft', 'plan_draft', 'billing_revision', 'client_brain_save'));
  END IF;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0137_ava_inbox_suggestions', 'ava_inbox_suggestions + ava_inbox_scans (Ava mail/Teams/calendar suggestions, owner only). RLS on, no policies, no ava grant. Widens ava_action_log action check for client_brain_save.');
END
$$;
