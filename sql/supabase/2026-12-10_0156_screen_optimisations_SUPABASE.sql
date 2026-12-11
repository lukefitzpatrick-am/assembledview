-- 0156 screen_optimisation_days (wall screen D4), marker key 0136_screen_optimisations
-- (authored as 0136; applied 11 Dec 2026). Supabase SQL Editor.
-- Needs 0155 (marker 0135_wall_screen) applied first. 1. Run BEFORE and check each value. 2. Run the DO block. 3. Run AFTER.

-- ===================== 1. BEFORE (read only) =====================
SELECT count(*) AS marker_0135 FROM public.migration_markers WHERE key = '0135_wall_screen'; -- expect 1
SELECT count(*) AS marker_rows FROM public.migration_markers WHERE key = '0136_screen_optimisations'; -- expect 0
SELECT to_regclass('public.screen_optimisation_days') AS optimisation_days; -- expect null

-- ===================== 2. CHANGE (one DO block) =====================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0136_screen_optimisations') THEN
    RAISE EXCEPTION 'marker 0136_screen_optimisations already exists - nothing done';
  END IF;

  CREATE TABLE public.screen_optimisation_days (
    day            date NOT NULL,
    platform       text NOT NULL,
    account_id     text NOT NULL,
    account_name   text NOT NULL,
    human_changes  integer NOT NULL,
    source         text NOT NULL,
    imported_at    timestamptz NOT NULL DEFAULT now(),
    imported_by    text NOT NULL,
    CONSTRAINT screen_optimisation_days_pkey PRIMARY KEY (day, platform, account_id),
    CONSTRAINT screen_optimisation_days_platform_check CHECK (platform IN ('google_ads', 'meta')),
    CONSTRAINT screen_optimisation_days_account_id_check CHECK (account_id ~ '^[0-9-]{1,40}$'),
    CONSTRAINT screen_optimisation_days_account_name_check CHECK (char_length(btrim(account_name)) BETWEEN 1 AND 120),
    CONSTRAINT screen_optimisation_days_changes_check CHECK (human_changes >= 0),
    CONSTRAINT screen_optimisation_days_source_check CHECK (source IN ('connector_import', 'ava'))
  );

  COMMENT ON TABLE public.screen_optimisation_days IS 'Wall screen: changes made by people per day, platform and ad account (D4, 0136).';

  ALTER TABLE public.screen_optimisation_days ENABLE ROW LEVEL SECURITY;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0136_screen_optimisations', 'Wall screen optimisations: screen_optimisation_days. Empty, RLS on, no ava grant.');
  RAISE NOTICE '0136 applied: screen_optimisation_days created, RLS on, marker written.';
END
$$;

-- ===================== 3. AFTER (read only) =====================
SELECT key, applied_at FROM public.migration_markers WHERE key = '0136_screen_optimisations'; -- expect 1 row
SELECT relname, relrowsecurity FROM pg_class WHERE relname = 'screen_optimisation_days'; -- expect true
SELECT count(*) FROM public.screen_optimisation_days; -- expect 0

-- ===================== Rollback (only if you must undo) =====================
-- BEGIN;
-- DROP TABLE public.screen_optimisation_days;
-- DELETE FROM public.migration_markers WHERE key = '0136_screen_optimisations';
-- COMMIT;
