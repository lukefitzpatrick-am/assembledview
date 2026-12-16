-- 0175_client_archive (archive clients, Luke 16 Dec 2026, Q705-714)
-- AUTHOR ONLY. Luke runs sql/supabase/2026-12-16_0175_client_archive_SUPABASE.sql.
-- clients gains archived_at, archived_by, archived_reason (all null = active). No row changes.
-- Run BEFORE the CA1 code: the Drizzle mirror selects these columns on every client read.
-- Marker 0175_client_archive. Mirror: db/schema/ported.ts clients, snapshot db/drizzle/0080 (Drizzle 0079 went to client_follows first).

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0175_client_archive') THEN
    RAISE NOTICE '0175 already applied - no-op';
    RETURN;
  END IF;

  ALTER TABLE public.clients
    ADD COLUMN IF NOT EXISTS archived_at timestamptz,
    ADD COLUMN IF NOT EXISTS archived_by text,
    ADD COLUMN IF NOT EXISTS archived_reason text;

  COMMENT ON COLUMN public.clients.archived_at IS
    'When the client was archived (Q705-714). Null = active. Archived: out of pickers and list counters, no new plans or campaigns; history kept.';
  COMMENT ON COLUMN public.clients.archived_by IS 'Login email of the person who archived the client.';
  COMMENT ON COLUMN public.clients.archived_reason IS 'Why the client was archived, as typed.';

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0175_client_archive', 'clients.archived_at, archived_by, archived_reason (archive clients, Q705-714).');
END
$$;
