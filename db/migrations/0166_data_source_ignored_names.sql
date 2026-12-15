-- 0166_data_source_ignored_names (Data quality by source, Q464 "Not ours, ignore", Luke 15 Dec 2026)
-- AUTHOR ONLY. Luke runs sql/supabase/2026-12-15_0165_0166_data_sources_SUPABASE.sql.
-- Safe before the code: an empty table nothing reads until the code is live.
-- data_source_ignored_names: a platform name (channel + platform entity id) hidden from Sources and the
--   Data quality sweep, with a reason, until restored. Restore sets restored_at; the row stays as history.
--   One live (not restored) row per name.
-- RLS on, no policies, no ava grant. Marker 0166_data_source_ignored_names.
-- Mirror: db/schema/dataSourceArrivals.ts, snapshot db/drizzle/0069 (journal idx 66, prevId on 0068).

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
