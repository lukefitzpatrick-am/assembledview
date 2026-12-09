-- Migration 0144: scope_of_work record keeping (versions, sign-off, closing, client link, unique scope ID)
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- The run file for Luke is sql/supabase/2026-12-09_0144_scope_of_work_record_keeping_SUPABASE.sql. Run that one.
-- Idempotent: migration_markers guard. Run it BEFORE the pack 2 code goes live:
-- the code reads the new columns.
--
-- Why (scopes of work pack 2, record keeping; Luke approved the plan 9 Dec 2026):
--   B1 editing a sent scope overwrote it. Now each change to a sent or signed
--      scope keeps the old version in scope_of_work_versions.
--   B2 closing a scope dropped its months from booked finance. closed_on keeps
--      the months up to and including the close month.
--   B3 scope IDs could repeat, and finance drops a repeat. Unique index below.
--   B6 the client was linked by name only. client_id links it by id.
--   Q208 any admin marks a scope signed: signer name, date, link to the signed
--      file, and the admin who marked it.
--
-- What it adds
--   scope_of_work: client_id (-> clients.id, on delete set null), signed_by_name,
--     signed_on (date), signed_file_url (a link, e.g. SharePoint), signed_marked_by
--     (admin email), closed_on (first day of the close month), closed_reason.
--   scope_of_work_versions: id, scope_of_work_id (-> scope_of_work.id, on delete
--     restrict), version, snapshot jsonb (the whole row as the API returns it),
--     created_at, created_by. Unique (scope_of_work_id, version). Append only
--     (trigger refuses UPDATE and DELETE). RLS on, no policies, no ava grant.
--   Unique index on lower(btrim(scope_id)) where not blank, only when there are
--     no duplicates today (a notice says so otherwise).
--   Backfill: client_id where the client name matches exactly one client.
--   No status is rewritten. No other data changes.
--
-- Mirror: db/schema/ported.ts (scopeOfWork) and db/schema/scopeOfWorkVersions.ts,
-- snapshot db/drizzle/0050_scope_of_work_record_keeping.

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $$
DECLARE
  n_dupes  integer;
  n_linked integer;
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0144_scope_of_work_record_keeping') THEN
    RAISE NOTICE '0144 already applied - no-op';
    RETURN;
  END IF;

  -- 1. Record-keeping columns on scope_of_work (all nullable, no defaults: old rows unchanged).
  ALTER TABLE public.scope_of_work
    ADD COLUMN IF NOT EXISTS client_id        bigint,
    ADD COLUMN IF NOT EXISTS signed_by_name   text,
    ADD COLUMN IF NOT EXISTS signed_on        date,
    ADD COLUMN IF NOT EXISTS signed_file_url  text,
    ADD COLUMN IF NOT EXISTS signed_marked_by text,
    ADD COLUMN IF NOT EXISTS closed_on        date,
    ADD COLUMN IF NOT EXISTS closed_reason    text;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'scope_of_work_client_fk') THEN
    ALTER TABLE public.scope_of_work
      ADD CONSTRAINT scope_of_work_client_fk FOREIGN KEY (client_id)
      REFERENCES public.clients(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'scope_of_work_closed_on_month_check') THEN
    ALTER TABLE public.scope_of_work
      ADD CONSTRAINT scope_of_work_closed_on_month_check
      CHECK (closed_on IS NULL OR extract(day FROM closed_on) = 1);
  END IF;
  CREATE INDEX IF NOT EXISTS idx_scope_of_work_client_id ON public.scope_of_work (client_id);

  -- 2. Versions: a full copy of the scope each time a sent or signed scope is changed.
  CREATE TABLE IF NOT EXISTS public.scope_of_work_versions (
    id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    scope_of_work_id  bigint NOT NULL,
    version           integer NOT NULL,
    snapshot          jsonb NOT NULL,
    created_at        timestamptz NOT NULL DEFAULT now(),
    created_by        text,
    CONSTRAINT scope_of_work_versions_scope_fk FOREIGN KEY (scope_of_work_id)
      REFERENCES public.scope_of_work(id) ON DELETE RESTRICT,
    CONSTRAINT scope_of_work_versions_version_check CHECK (version >= 1),
    CONSTRAINT scope_of_work_versions_snapshot_check CHECK (jsonb_typeof(snapshot) = 'object')
  );
  CREATE UNIQUE INDEX IF NOT EXISTS scope_of_work_versions_scope_version_idx
    ON public.scope_of_work_versions (scope_of_work_id, version);
  COMMENT ON TABLE public.scope_of_work_versions IS
    'Scopes of work: one read-only copy per earlier version of a sent or signed scope. Append only.';
  ALTER TABLE public.scope_of_work_versions ENABLE ROW LEVEL SECURITY;

  CREATE OR REPLACE FUNCTION public.scope_of_work_versions_append_only() RETURNS trigger
  LANGUAGE plpgsql SET search_path = '' AS $fn$
  BEGIN
    RAISE EXCEPTION USING
      ERRCODE = 'restrict_violation',
      MESSAGE = 'scope_of_work_versions is append only: earlier versions are never changed';
  END
  $fn$;
  DROP TRIGGER IF EXISTS trg_scope_of_work_versions_append_only ON public.scope_of_work_versions;
  CREATE TRIGGER trg_scope_of_work_versions_append_only
    BEFORE UPDATE OR DELETE ON public.scope_of_work_versions
    FOR EACH ROW EXECUTE FUNCTION public.scope_of_work_versions_append_only();

  -- 3. Unique scope ID (case and spaces ignored, blanks allowed). Skipped with a
  --    notice while duplicates exist: the app refuses new duplicates either way.
  SELECT count(*) INTO n_dupes FROM (
    SELECT lower(btrim(scope_id)) FROM public.scope_of_work
     WHERE btrim(coalesce(scope_id, '')) <> ''
     GROUP BY 1 HAVING count(*) > 1
  ) d;
  IF n_dupes = 0 THEN
    CREATE UNIQUE INDEX IF NOT EXISTS scope_of_work_scope_id_unique_idx
      ON public.scope_of_work (lower(btrim(scope_id)))
      WHERE btrim(coalesce(scope_id, '')) <> '';
  ELSE
    RAISE NOTICE '0144: % scope IDs are used more than once, unique index skipped. Fix them by hand, then run the CREATE UNIQUE INDEX line again.', n_dupes;
  END IF;

  -- 4. One-off backfill: link client_id where the scope's client name matches
  --    exactly one client (case and outer spaces ignored). No other row changes.
  UPDATE public.scope_of_work s
     SET client_id = c.id
    FROM (
      SELECT lower(btrim(mp_client_name)) AS k, min(id) AS id
        FROM public.clients
       WHERE btrim(coalesce(mp_client_name, '')) <> ''
       GROUP BY 1 HAVING count(*) = 1
    ) c
   WHERE s.client_id IS NULL
     AND lower(btrim(s.client_name)) = c.k;
  GET DIAGNOSTICS n_linked = ROW_COUNT;

  RAISE NOTICE '0144: linked % scopes to their client', n_linked;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0144_scope_of_work_record_keeping', 'scope_of_work sign-off, closing and client_id columns; scope_of_work_versions; unique scope ID when no duplicates.');
END
$$;
