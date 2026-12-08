-- Migration 0142: pacing_line_snapshots (store the Pacing lines with the daily 8am build)
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- The guarded run file for Luke is sql/supabase/2026-12-08_0142_pacing_line_snapshots_SUPABASE.sql. Run that one.
-- Idempotent: migration_markers guard. Safe to run before or after the code is live:
-- until the table exists the app builds the lines live, as it does today.
--
-- Why: Today, All live lines and the line deep dive load every line from the
-- channel sources on open. The 8am portfolio build already has those sources,
-- so it stores the lines too and the pages read one row (pacing redesign pack 4).
--
-- What it adds: public.pacing_line_snapshots (empty, RLS on, no policies, no ava_readonly grant)
--   scope_key      text primary key ('all' only today: staff, unscoped)
--   as_of_date     date not null (view day)
--   count_to_date  date not null (day the numbers count to)
--   lines          jsonb not null (array of PacingLine)
--   line_count     integer not null
--   generated_at   timestamptz not null default now()
-- One row per scope, overwritten by each build, so the table never grows.
--
-- Written only by lib/pacing/lines/lineSnapshotStore.ts.
-- Mirror: db/schema/pacingLineSnapshots.ts, snapshot db/drizzle/0046_pacing_line_snapshots.

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0142_pacing_line_snapshots') THEN
    RAISE NOTICE '0142 already applied - no-op';
    RETURN;
  END IF;

  CREATE TABLE IF NOT EXISTS public.pacing_line_snapshots (
    scope_key      text PRIMARY KEY,
    as_of_date     date NOT NULL,
    count_to_date  date NOT NULL,
    lines          jsonb NOT NULL,
    line_count     integer NOT NULL,
    generated_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT pacing_line_snapshots_lines_check CHECK (jsonb_typeof(lines) = 'array'),
    CONSTRAINT pacing_line_snapshots_count_check CHECK (line_count >= 0)
  );

  COMMENT ON TABLE public.pacing_line_snapshots IS
    'Pacing lines from the daily 8am build, one row per scope, overwritten each build. A cache: safe to empty. Staff only.';

  ALTER TABLE public.pacing_line_snapshots ENABLE ROW LEVEL SECURITY;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0142_pacing_line_snapshots', 'pacing_line_snapshots (Pacing lines from the daily build). RLS on, no ava grant.');
END
$$;
