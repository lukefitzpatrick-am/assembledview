-- 0165 + 0166: Data quality by source, phase 2 (Q458 daily arrival record, Q464 "Not ours, ignore").
-- Paste the whole file into the Supabase SQL editor and press Run.
-- Safe to run before the code is live, and safe to run twice (each block checks its marker first).
-- Creates two empty tables (RLS on) and their markers. Touches no existing table.
-- The last statement returns one grid of checks: every row should say true.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0165_data_source_arrivals') THEN
    RAISE NOTICE '0165 already applied - no-op';
    RETURN;
  END IF;
  IF to_regclass('public.data_source_arrivals') IS NOT NULL THEN
    RAISE EXCEPTION 'data_source_arrivals already exists without the 0165 marker; stop and ask before going on';
  END IF;

  CREATE TABLE public.data_source_arrivals (
    day             date NOT NULL,
    source_key      text NOT NULL,
    state           text NOT NULL,
    synced_at       text,
    first_synced_at text,
    rows_yesterday  integer NOT NULL,
    live_lines      integer NOT NULL,
    checked_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT data_source_arrivals_pkey PRIMARY KEY (day, source_key),
    CONSTRAINT data_source_arrivals_state_check CHECK (state IN ('on_time', 'late', 'partial', 'no_rows', 'missing', 'waiting', 'quiet', 'not_expected'))
  );
  ALTER TABLE public.data_source_arrivals ENABLE ROW LEVEL SECURITY;
  COMMENT ON TABLE public.data_source_arrivals IS
    'Daily arrival record per delivery source (Data quality > Sources, Q458). first_synced_at never moves.';

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0165_data_source_arrivals', 'data_source_arrivals (daily arrival record per delivery source, Q458).');
END
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0166_data_source_ignored_names') THEN
    RAISE NOTICE '0166 already applied - no-op';
    RETURN;
  END IF;
  IF to_regclass('public.data_source_ignored_names') IS NOT NULL THEN
    RAISE EXCEPTION 'data_source_ignored_names already exists without the 0166 marker; stop and ask before going on';
  END IF;

  CREATE TABLE public.data_source_ignored_names (
    id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    channel            text NOT NULL,
    platform_entity_id text NOT NULL,
    name               text,
    reason             text NOT NULL,
    ignored_by         text NOT NULL,
    ignored_at         timestamptz NOT NULL DEFAULT now(),
    restored_by        text,
    restored_at        timestamptz,
    CONSTRAINT data_source_ignored_names_reason_check CHECK (char_length(btrim(reason)) BETWEEN 1 AND 1000)
  );
  CREATE UNIQUE INDEX data_source_ignored_names_live_uq
    ON public.data_source_ignored_names (channel, platform_entity_id) WHERE restored_at IS NULL;
  ALTER TABLE public.data_source_ignored_names ENABLE ROW LEVEL SECURITY;
  COMMENT ON TABLE public.data_source_ignored_names IS
    'Platform names marked "Not ours, ignore" on Data quality > Sources (Q464). Restore keeps the row.';

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0166_data_source_ignored_names', 'data_source_ignored_names (Not ours, ignore on Data quality > Sources, Q464).');
END
$$;

SELECT 'marker 0165 recorded' AS check_name,
       EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0165_data_source_arrivals') AS ok
UNION ALL
SELECT 'marker 0166 recorded',
       EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0166_data_source_ignored_names')
UNION ALL
SELECT 'data_source_arrivals has RLS on',
       coalesce((SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass('public.data_source_arrivals')), false)
UNION ALL
SELECT 'data_source_ignored_names has RLS on',
       coalesce((SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass('public.data_source_ignored_names')), false);

-- UNDO (only before the code is live; both tables start empty):
-- DROP TABLE public.data_source_ignored_names; DROP TABLE public.data_source_arrivals;
-- DELETE FROM public.migration_markers WHERE key IN ('0165_data_source_arrivals', '0166_data_source_ignored_names');
