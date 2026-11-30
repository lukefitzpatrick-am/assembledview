-- Migration 0130: web_vitals (Core Web Vitals kept past one day, usability review D6 A, item 21 A)
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- The guarded run file for Luke is sql/supabase/2026-11-30_0130_web_vitals_SUPABASE.sql
-- (same DDL, with BEFORE and AFTER checks). Run that one.
-- Idempotent: migration_markers guard.
--
-- Why: /api/vitals only logged each reading, and Vercel keeps runtime logs one
-- day, so nothing survived to compare. Luke chose a small table (30 Nov 2026).
--
-- What it adds: public.web_vitals (empty, RLS on, no policies, no ava_readonly grant)
--   id           bigint identity primary key
--   recorded_at  timestamptz not null default now()
--   metric       text not null: CLS | FCP | FID | INP | LCP | TTFB
--   value        double precision not null, 0 or more (ms; CLS is a score)
--   rating       text not null: good | needs-improvement | poor | unknown
--   route        text not null, 1 to 200 characters: the route pattern from
--                the route manifest (`/mediaplans/mba/[mba_number]/edit`),
--                never the concrete path, so no plan or client id is stored
-- Index web_vitals_recorded_at_idx on (recorded_at).
--
-- Written by /api/vitals, read and pruned (older than 35 days) by the daily
-- ops-health run (lib/vitals/store.server.ts). Until this runs, both skip the
-- table and the log line stays as before.
--
-- Mirror: db/schema/webVitals.ts, snapshot db/drizzle/0034_web_vitals.

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0130_web_vitals') THEN
    RAISE NOTICE '0130 already applied - no-op';
    RETURN;
  END IF;

  CREATE TABLE IF NOT EXISTS public.web_vitals (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    recorded_at  timestamptz NOT NULL DEFAULT now(),
    metric       text NOT NULL,
    value        double precision NOT NULL,
    rating       text NOT NULL,
    route        text NOT NULL,
    CONSTRAINT web_vitals_metric_check CHECK (metric IN ('CLS', 'FCP', 'FID', 'INP', 'LCP', 'TTFB')),
    CONSTRAINT web_vitals_value_check CHECK (value >= 0),
    CONSTRAINT web_vitals_rating_check CHECK (rating IN ('good', 'needs-improvement', 'poor', 'unknown')),
    CONSTRAINT web_vitals_route_check CHECK (char_length(route) BETWEEN 1 AND 200)
  );

  CREATE INDEX IF NOT EXISTS web_vitals_recorded_at_idx ON public.web_vitals (recorded_at);

  COMMENT ON TABLE public.web_vitals IS
    'D6 A: Core Web Vitals readings by route pattern, kept 35 days for the daily ops-health summary. No user, client or plan ids.';

  ALTER TABLE public.web_vitals ENABLE ROW LEVEL SECURITY;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0130_web_vitals', 'web_vitals (Core Web Vitals by route, D6 A). Empty, RLS on, no ava grant.');
END
$$;
