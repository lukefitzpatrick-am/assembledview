-- Migration 0140: pacing_line_actions (Mark as actioned on Pacing Today, Q158)
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- The guarded run file for Luke is sql/supabase/2026-12-08_0140_0141_pacing_SUPABASE.sql
-- (0140 and 0141 together, same DDL, with BEFORE and AFTER checks). Run that one.
-- Idempotent: migration_markers guard. Safe to run before the code is live:
-- it only adds an empty table that nothing reads until the code ships.
--
-- Why: Luke (8 Dec 2026, Q158) approved marking a Pacing issue as actioned, so
-- it leaves Today for 3 working days with the person's name on it.
--
-- What it adds: public.pacing_line_actions (empty, RLS on, no policies, no ava_readonly grant)
--   id                bigint identity primary key
--   mba_number        text not null, FK media_plan_masters(mba_number) ON DELETE CASCADE ON UPDATE CASCADE
--   line_item_id      text not null, lower case, 1 to 200
--   issue_kind        text not null: behind | over_pacing | ahead | kpi_off | no_delivery
--   actioned_by       text not null, login email lower case
--   actioned_by_name  text, up to 200
--   note              text, up to 500
--   actioned_on       date not null (Melbourne day)
--   hidden_until      date not null, on or after actioned_on
--   created_at        timestamptz not null default now()
--   undone_at, undone_by  set by Undo; the row is kept (archive, never delete)
-- Index pacing_line_actions_hidden_until_idx on (hidden_until).
--
-- Read and written only by lib/pacing/lines/lineActions.server.ts, staff routes only.
-- Mirror: db/schema/pacingLineActions.ts, snapshot db/drizzle/0044_pacing_line_actions.

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0140_pacing_line_actions') THEN
    RAISE NOTICE '0140 already applied - no-op';
    RETURN;
  END IF;

  CREATE TABLE IF NOT EXISTS public.pacing_line_actions (
    id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    mba_number        text NOT NULL,
    line_item_id      text NOT NULL,
    issue_kind        text NOT NULL,
    actioned_by       text NOT NULL,
    actioned_by_name  text,
    note              text,
    actioned_on       date NOT NULL,
    hidden_until      date NOT NULL,
    created_at        timestamptz NOT NULL DEFAULT now(),
    undone_at         timestamptz,
    undone_by         text,
    CONSTRAINT pacing_line_actions_mba_number_media_plan_masters_mba_number_fk FOREIGN KEY (mba_number)
      REFERENCES public.media_plan_masters (mba_number) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT pacing_line_actions_line_item_id_check CHECK (line_item_id = lower(btrim(line_item_id)) AND char_length(line_item_id) BETWEEN 1 AND 200),
    CONSTRAINT pacing_line_actions_issue_kind_check CHECK (issue_kind IN ('behind', 'over_pacing', 'ahead', 'kpi_off', 'no_delivery')),
    CONSTRAINT pacing_line_actions_actioned_by_check CHECK (actioned_by = lower(btrim(actioned_by)) AND char_length(actioned_by) BETWEEN 3 AND 320),
    CONSTRAINT pacing_line_actions_name_check CHECK (actioned_by_name IS NULL OR char_length(actioned_by_name) <= 200),
    CONSTRAINT pacing_line_actions_note_check CHECK (note IS NULL OR char_length(note) <= 500),
    CONSTRAINT pacing_line_actions_dates_check CHECK (hidden_until >= actioned_on)
  );

  CREATE INDEX IF NOT EXISTS pacing_line_actions_hidden_until_idx ON public.pacing_line_actions (hidden_until);

  COMMENT ON TABLE public.pacing_line_actions IS
    'Pacing Today issues marked as actioned (Luke 8 Dec 2026, Q158): hidden for 3 working days with the name shown. Undo stamps undone_at; rows are kept. Staff only.';

  ALTER TABLE public.pacing_line_actions ENABLE ROW LEVEL SECURITY;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0140_pacing_line_actions', 'pacing_line_actions (Mark as actioned on Pacing Today). Empty, RLS on, no ava grant.');
END
$$;
