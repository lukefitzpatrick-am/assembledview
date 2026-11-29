-- Migration 0124: delivery_relabel_log records a saved client alias (S5b Q2 A, C-431)
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- The guarded run file for Luke is sql/supabase/2026-11-29_0124_relabel_log_alias_save_SUPABASE.sql
-- (same DDL, with BEFORE and AFTER checks). Run that one.
-- Idempotent: migration_markers guard.
--
-- Why: a client alias saved on relabel apply had no audit row: the 0085 check
-- allowed only preview, apply, warn_ack, block and revert. The apply now
-- writes action 'alias_save' (payload: clientId, clientName, alias) once the
-- marker exists; before that it writes nothing extra, as today.
-- What it changes: delivery_relabel_log_action_chk gains 'alias_save'. No rows move.

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0124_relabel_log_alias_save') THEN
    RAISE NOTICE '0124 already applied';
    RETURN;
  END IF;
  ALTER TABLE public.delivery_relabel_log DROP CONSTRAINT IF EXISTS delivery_relabel_log_action_chk;
  ALTER TABLE public.delivery_relabel_log ADD CONSTRAINT delivery_relabel_log_action_chk
    CHECK (action IN ('preview', 'apply', 'warn_ack', 'block', 'revert', 'alias_save'));
  INSERT INTO public.migration_markers (key, note)
  VALUES ('0124_relabel_log_alias_save', 'delivery_relabel_log action alias_save (S5b Q2, C-431).');
END
$$;
