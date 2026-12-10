-- 0147_m365_links_not_a_client (Luke, 10 Dec 2026)
-- m365_links gains record_type 'not_a_client': a Team a person marked as not a
-- client (Assembled Media, New Business ...), keyed by the Team id, so the scan
-- stops listing it. client_code becomes nullable, and null only for that type.
-- Needs 0143. No data change: existing rows already pass the new checks.
-- Safe before the code: older code never writes the new type.
-- Mirror: db/schema/m365Links.ts, snapshot db/drizzle/0055_m365_links_not_a_client.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0147_m365_links_not_a_client') THEN
    RAISE NOTICE '0147 already applied - no-op';
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0143_m365_links') THEN
    RAISE EXCEPTION 'Run 0143 (m365_links) first';
  END IF;

  ALTER TABLE public.m365_links ALTER COLUMN client_code DROP NOT NULL;
  ALTER TABLE public.m365_links DROP CONSTRAINT m365_links_record_type_check;
  ALTER TABLE public.m365_links ADD CONSTRAINT m365_links_record_type_check
    CHECK (record_type IN ('client', 'campaign', 'not_a_campaign', 'not_a_client'));
  ALTER TABLE public.m365_links DROP CONSTRAINT m365_links_client_code_check;
  ALTER TABLE public.m365_links ADD CONSTRAINT m365_links_client_code_check
    CHECK ((record_type = 'not_a_client' AND client_code IS NULL)
        OR (record_type <> 'not_a_client' AND client_code IS NOT NULL AND client_code = lower(btrim(client_code)) AND client_code <> ''));

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0147_m365_links_not_a_client', 'm365_links: not_a_client record type, client_code null only for it.');
END
$$;
