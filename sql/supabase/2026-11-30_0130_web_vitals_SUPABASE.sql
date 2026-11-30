-- 0130_web_vitals: guarded run file for Luke.
-- Luke runs this by hand in the Supabase SQL Editor.
-- Same DDL as db/migrations/0130_web_vitals.sql (the repo copy, AUTHOR ONLY).
--
-- What it does
--   Adds an empty table, public.web_vitals, so Core Web Vitals readings are
--   kept 35 days instead of the one day Vercel keeps logs (D6 A, Luke 30 Nov
--   2026). One row per reading: metric, value, rating and the route pattern
--   (never a concrete path, so no plan or client id). RLS on, no policies, no
--   ava_readonly grant: only the app's server connection reads and writes it.
--   Touches no other table. Writes the marker 0130_web_vitals.
--
-- Run order
--   1. Run the BEFORE block. Check every expected value.
--   2. Run the DO block. It does nothing if the marker exists, and rolls back
--      if any check inside fails.
--   3. Run the AFTER block. Check every expected value.

-- ===================== BEFORE (read only) =====================
SELECT key FROM public.migration_markers WHERE key = '0130_web_vitals';   -- expect 0 rows
SELECT to_regclass('public.web_vitals') AS web_vitals;                    -- expect null

-- ===================== CHANGE (one DO block) =====================
DO $$
DECLARE
  n_cols integer;
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0130_web_vitals') THEN
    RAISE NOTICE '0130 already applied - no-op';
    RETURN;
  END IF;

  CREATE TABLE public.web_vitals (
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

  CREATE INDEX web_vitals_recorded_at_idx ON public.web_vitals (recorded_at);

  COMMENT ON TABLE public.web_vitals IS
    'D6 A: Core Web Vitals readings by route pattern, kept 35 days for the daily ops-health summary. No user, client or plan ids.';

  ALTER TABLE public.web_vitals ENABLE ROW LEVEL SECURITY;

  SELECT count(*) INTO n_cols FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'web_vitals';
  IF n_cols <> 6 THEN
    RAISE EXCEPTION 'expected 6 columns on web_vitals, found %', n_cols;
  END IF;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0130_web_vitals', 'web_vitals (Core Web Vitals by route, D6 A). Empty, RLS on, no ava grant.');
END
$$;

-- ===================== AFTER (read only) =====================
SELECT key FROM public.migration_markers WHERE key = '0130_web_vitals';   -- expect 1 row
SELECT count(*) AS rows FROM public.web_vitals;                           -- expect 0
SELECT relrowsecurity FROM pg_class WHERE oid = 'public.web_vitals'::regclass;   -- expect true
SELECT count(*) AS policies FROM pg_policies WHERE tablename = 'web_vitals';     -- expect 0
SELECT count(*) AS ava_grants FROM information_schema.role_table_grants
 WHERE grantee = 'ava_readonly' AND table_name = 'web_vitals';                  -- expect 0
