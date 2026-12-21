-- Migration 0189: app_error_events (errors staff hit, Q864)
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- Luke's run file is sql/supabase/2026-12-21_0189_app_error_events_SUPABASE.sql (same DDL, with a check grid).
-- Idempotent: migration_markers guard. Safe before the code: the code writes nothing until this marker exists.
--
-- Why: the Admin > Errors page lists what staff hit in the last 7 days, by reference.
-- One row per failed request: the plain message shown, reference, who, route, page, error type.
-- Never a typed value, SQL or stack. Rows older than 30 days are deleted by the code.
-- RLS on, no policies (server connection only), no ava_readonly grant.
-- Mirror: db/schema/appErrorEvents.ts; Drizzle 0091.

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $mig$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0189_app_error_events') THEN
    RAISE NOTICE '0189 already applied. Nothing changed.';
    RETURN;
  END IF;
  CREATE TABLE public.app_error_events (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ref          text NOT NULL,
    occurred_at  timestamptz NOT NULL DEFAULT now(),
    user_email   text,
    method       text NOT NULL,
    route        text NOT NULL,
    page         text,
    action       text NOT NULL,
    status       integer NOT NULL,
    code         text NOT NULL,
    field        text,
    message      text NOT NULL,
    cause        text,
    CONSTRAINT app_error_events_ref_check CHECK (ref ~ '^[A-Z2-9]{6}$'),
    CONSTRAINT app_error_events_text_check CHECK (length(message) <= 1000 AND length(action) <= 200 AND length(route) <= 300),
    CONSTRAINT app_error_events_cause_check CHECK (cause IS NULL OR length(cause) <= 2000)
  );
  CREATE INDEX idx_app_error_events_occurred ON public.app_error_events USING btree (occurred_at);
  CREATE INDEX idx_app_error_events_ref ON public.app_error_events USING btree (ref);
  COMMENT ON TABLE public.app_error_events IS
    'Errors staff hit (Q864): plain message, reference, who, route, error type. No typed values. Admin > Errors. Deleted after 30 days.';
  ALTER TABLE public.app_error_events ENABLE ROW LEVEL SECURITY;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0189_app_error_events', 'app_error_events (Admin > Errors, 30 days). RLS on, no policies, no ava grant.');
END
$mig$;
