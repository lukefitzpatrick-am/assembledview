-- 0142 pacing: guarded run file for Luke.
-- SAFE TO RUN NOW, before or after the pacing pack 4 code is live. It only
-- adds one empty table. Until it exists the app builds the lines live, as today.
-- Luke runs this by hand in the Supabase SQL Editor.
-- Same DDL as db/migrations/0142_pacing_line_snapshots.sql (the repo copy, AUTHOR ONLY).
--
-- What it does
--   Adds public.pacing_line_snapshots: the Pacing lines from the 8am build,
--   so Today, All live lines and the line page open fast. One row, overwritten
--   each morning, so it never grows. RLS on, no policies, no ava_readonly grant.
--   Touches no other table. Writes the marker 0142_pacing_line_snapshots.
--
-- Run order
--   1. Run the BEFORE block. Check every expected value.
--   2. Run the DO block. Skipped if the marker exists, so a second run does nothing.
--   3. Run the AFTER block. Check every expected value.

-- ===================== BEFORE (read only) =====================
SELECT key FROM public.migration_markers WHERE key = '0142_pacing_line_snapshots';   -- expect 0 rows (1 is fine: the change is skipped)
SELECT to_regclass('public.pacing_line_snapshots') AS pacing_line_snapshots;         -- expect null

-- ===================== CHANGE (one DO block) =====================
DO $$
DECLARE
  n_cols integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0142_pacing_line_snapshots') THEN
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

  SELECT count(*) INTO n_cols FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'pacing_line_snapshots';
  IF n_cols <> 6 THEN
    RAISE EXCEPTION 'pacing_line_snapshots has % columns, expected 6 (an older table with this name?)', n_cols;
  END IF;

  COMMENT ON TABLE public.pacing_line_snapshots IS
    'Pacing lines from the daily 8am build, one row per scope, overwritten each build. A cache: safe to empty. Staff only.';

  ALTER TABLE public.pacing_line_snapshots ENABLE ROW LEVEL SECURITY;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0142_pacing_line_snapshots', 'pacing_line_snapshots (Pacing lines from the daily build). RLS on, no ava grant.');
  END IF;
END
$$;

-- ===================== AFTER (read only) =====================
SELECT key FROM public.migration_markers WHERE key = '0142_pacing_line_snapshots';   -- expect 1 row
SELECT count(*) AS cols FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'pacing_line_snapshots';            -- expect 6
SELECT relrowsecurity FROM pg_class WHERE oid = 'public.pacing_line_snapshots'::regclass;   -- expect true

-- After the first 8am build with the code live (optional check):
-- SELECT scope_key, as_of_date, count_to_date, line_count, generated_at FROM public.pacing_line_snapshots;
