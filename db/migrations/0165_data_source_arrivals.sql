-- 0165_data_source_arrivals (Data quality by source, Q458, Luke 15 Dec 2026)
-- AUTHOR ONLY. Luke runs sql/supabase/2026-12-15_0165_0166_data_sources_SUPABASE.sql.
-- Safe before the code: an empty table nothing reads until the code is live, and the code
-- treats a missing table as "no record yet".
-- data_source_arrivals: one row per Melbourne day and source (Sources tab sources). Written every
--   30 minutes in the morning by /api/cron/data-source-arrivals. first_synced_at never moves once set.
--   Stamps are Melbourne 'YYYY-MM-DD HH:MM' text, as the Snowflake read returns them.
-- RLS on, no policies, no ava grant. Marker 0165_data_source_arrivals.
-- Mirror: db/schema/dataSourceArrivals.ts, snapshot db/drizzle/0068 (journal idx 65, prevId on 0067).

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
