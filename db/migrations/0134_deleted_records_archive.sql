-- Migration 0134: deleted_records_archive (C-318 cleanup, Luke 1 Dec 2026)
-- Idempotent: migration_markers guard.
--
-- Why: Luke approved deleting the 14 plan masters that never got a version,
-- on the condition that they are archived first so they are not lost. This
-- is one general table: a cleanup copies each row it deletes here, whole, as
-- JSON, in the same transaction as the delete.
--
-- What it adds: public.deleted_records_archive (empty, RLS on, no policies,
-- no ava_readonly grant; only the service role reads it)
--   id            bigint identity primary key
--   archived_at   timestamptz not null default now()
--   batch_key     text not null, the cleanup that wrote it (e.g. a migration_markers key)
--   source_table  text not null, the table the row came from
--   source_id     text, that row's primary key as text (null if it has none)
--   mba_number    text, the plan, when the row has one
--   reason        text not null
--   row_data      jsonb not null, the whole row (to_jsonb)
-- Index (batch_key), index (mba_number).
--
-- Mirror: db/schema/deletedRecordsArchive.ts.

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0134_deleted_records_archive') THEN
    RAISE NOTICE '0134 already applied - no-op';
    RETURN;
  END IF;

  CREATE TABLE IF NOT EXISTS public.deleted_records_archive (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    archived_at   timestamptz NOT NULL DEFAULT now(),
    batch_key     text NOT NULL,
    source_table  text NOT NULL,
    source_id     text,
    mba_number    text,
    reason        text NOT NULL,
    row_data      jsonb NOT NULL
  );
  CREATE INDEX IF NOT EXISTS deleted_records_archive_batch_idx ON public.deleted_records_archive (batch_key);
  CREATE INDEX IF NOT EXISTS deleted_records_archive_mba_idx ON public.deleted_records_archive (mba_number);

  ALTER TABLE public.deleted_records_archive ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON public.deleted_records_archive FROM anon, authenticated;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0134_deleted_records_archive', 'C-318: archive for rows a cleanup deletes');
END $$;
