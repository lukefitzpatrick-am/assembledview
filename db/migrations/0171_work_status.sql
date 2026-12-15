-- 0171_work_status (Fixes and features page, Luke Q595-609, 15 Dec 2026)
-- AUTHOR ONLY. Luke runs sql/supabase/2026-12-15_0171_0172_work_status_SUPABASE.sql (this DDL, 0172 and one grid of checks).
-- Safe before the code: two empty tables nothing reads yet.
-- work_status_items: one fix or feature. key = source:id ("patch:<tracker id>" or "feature:<slug>").
--   step 0 Heard, 1 Looking into it, 2 Agreed, 3 Being built, 4 In the next update, 5 Live.
--   Written by the twice-daily Claude run through /api/cron/work-status (its own key).
--   hidden, title_override, next_step_override: an admin's hide or reword; cleared when step changes.
--   live_on: the Melbourne day it went live; What's new and the bell notice come from it.
-- work_status_runs: one row per run, for "Updated 9:15am today".
-- RLS on, no policies, no ava grant. Marker 0171_work_status.
-- Mirror: db/schema/workStatus.ts, snapshot db/drizzle/0074 (prevId on 0070; 0071-0073 are the client set-up
-- packs: restack prevId and hand-merge the journal if they merge first).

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
