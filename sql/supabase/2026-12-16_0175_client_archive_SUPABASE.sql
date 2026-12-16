-- 0175 Archive clients: three new columns on clients. Supabase SQL Editor: paste this whole file and press Run once.
-- Run it BEFORE applying the CA1 pack (the new code reads these columns). Safe before the code: nothing reads them yet.
-- Safe to run twice: the second run does nothing. No client is archived by this file.
-- The last result is one row of checks: every column should say true.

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

SELECT
  EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0175_client_archive') AS marker_set,
  (SELECT count(*) = 3 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'clients'
      AND column_name IN ('archived_at', 'archived_by', 'archived_reason')) AS columns_added,
  (SELECT count(*) = 0 FROM public.clients WHERE archived_at IS NOT NULL) AS no_client_archived_yet;
