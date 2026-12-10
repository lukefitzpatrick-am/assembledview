-- 0149_m365_links_status (phase 1, Luke approved 9 Dec 2026)
-- m365_links gains a status for links AV creates: pending while the channel and
-- folders are being made, failed with last_error when a step fails (Retry
-- finishes it), ready when done. Existing rows become ready. linked_by gains
-- 'created' (AV made it). updated_at records the last change. No row is removed.
-- Needs 0143. Safe before the code: older code never writes the new values.
-- Mirror: db/schema/m365Links.ts, snapshot db/drizzle/0057.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0149_m365_links_status') THEN
    RAISE NOTICE '0149 already applied - no-op';
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0143_m365_links') THEN
    RAISE EXCEPTION 'Run 0143 (m365_links) first';
  END IF;

  ALTER TABLE public.m365_links ADD COLUMN status text NOT NULL DEFAULT 'ready';
  ALTER TABLE public.m365_links ADD COLUMN last_error text;
  ALTER TABLE public.m365_links ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
  ALTER TABLE public.m365_links ADD CONSTRAINT m365_links_status_check CHECK (status IN ('ready', 'pending', 'failed'));
  ALTER TABLE public.m365_links DROP CONSTRAINT m365_links_linked_by_check;
  ALTER TABLE public.m365_links ADD CONSTRAINT m365_links_linked_by_check CHECK (linked_by IN ('matched', 'person', 'created'));

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0149_m365_links_status', 'm365_links: status, last_error, updated_at; linked_by created.');
END
$$;
