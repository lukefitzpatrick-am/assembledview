-- 0147_m365_links_not_a_client: run file for Luke. Paste the whole file into the
-- Supabase SQL Editor once and press Run. Same DDL as db/migrations/0147_m365_links_not_a_client.sql.
--
-- What it does
--   Lets the Microsoft 365 links page mark a Team "not a client" (Assembled Media,
--   New Business, Agency, Management, Clients) so the scan stops listing it.
--   Changes two checks on public.m365_links and lets client_code be empty for
--   that one kind of row. Changes no data. Needs 0143 (already run).
--   Safe to run before the code is applied. Running it twice does nothing the second time.
--
-- What you see
--   One grid of checks. Every row should say ok = true.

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

-- ===================== CHECKS (one grid, every ok should be true) =====================
SELECT 'marker 0147 present' AS check_name,
       (SELECT count(*) FROM public.migration_markers WHERE key = '0147_m365_links_not_a_client')::text AS found, '1' AS expected,
       (SELECT count(*) FROM public.migration_markers WHERE key = '0147_m365_links_not_a_client') = 1 AS ok
UNION ALL
SELECT 'client_code allows null',
       (SELECT is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'm365_links' AND column_name = 'client_code'), 'YES',
       (SELECT is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'm365_links' AND column_name = 'client_code') = 'YES'
UNION ALL
SELECT 'record type check allows not_a_client',
       (SELECT count(*) FROM pg_constraint WHERE conname = 'm365_links_record_type_check' AND pg_get_constraintdef(oid) LIKE '%not_a_client%')::text, '1',
       (SELECT count(*) FROM pg_constraint WHERE conname = 'm365_links_record_type_check' AND pg_get_constraintdef(oid) LIKE '%not_a_client%') = 1
UNION ALL
SELECT 'client code check updated',
       (SELECT count(*) FROM pg_constraint WHERE conname = 'm365_links_client_code_check' AND pg_get_constraintdef(oid) LIKE '%not_a_client%')::text, '1',
       (SELECT count(*) FROM pg_constraint WHERE conname = 'm365_links_client_code_check' AND pg_get_constraintdef(oid) LIKE '%not_a_client%') = 1
UNION ALL
SELECT 'existing rows untouched (all still have a client code)',
       (SELECT count(*) FROM public.m365_links WHERE record_type <> 'not_a_client' AND client_code IS NULL)::text, '0',
       (SELECT count(*) FROM public.m365_links WHERE record_type <> 'not_a_client' AND client_code IS NULL) = 0
UNION ALL
SELECT 'row level security still on',
       (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.m365_links'::regclass)::text, 'true',
       (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.m365_links'::regclass);
