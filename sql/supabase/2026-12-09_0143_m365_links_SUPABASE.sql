-- 0143_m365_links: run file for Luke. Paste the whole file into the Supabase
-- SQL Editor once and press Run. Same DDL as db/migrations/0143_m365_links.sql.
--
-- What it does
--   Adds one empty table, public.m365_links: the links between AV clients and
--   campaigns and their Teams, channels and folders. RLS on, no policies, no
--   ava_readonly grant: only the app's server connection reads and writes it.
--   Touches no other table. Writes the marker 0143_m365_links.
--   Safe to run before the code is live: nothing reads the table until then.
--   Running it twice does nothing the second time.
--
-- What you see
--   One grid of checks. Every row should say ok = true.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0143_m365_links') THEN
    RAISE NOTICE '0143 already applied - no-op';
    RETURN;
  END IF;
  IF to_regclass('public.m365_links') IS NOT NULL THEN
    RAISE EXCEPTION 'public.m365_links already exists without the 0143 marker; stop and ask before going on';
  END IF;

  CREATE TABLE public.m365_links (
    id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    record_type       text NOT NULL,
    record_key        text NOT NULL,
    client_code       text NOT NULL,
    team_id           text,
    channel_id        text,
    drive_id          text,
    item_id           text,
    name              text NOT NULL,
    web_url           text NOT NULL,
    channel_web_url   text,
    linked_by         text NOT NULL,
    created_by_email  text NOT NULL,
    created_at        timestamptz NOT NULL DEFAULT now(),
    archived_at       timestamptz,
    archived_by_email text,
    CONSTRAINT m365_links_record_type_check CHECK (record_type IN ('client', 'campaign', 'not_a_campaign')),
    CONSTRAINT m365_links_linked_by_check CHECK (linked_by IN ('matched', 'person')),
    CONSTRAINT m365_links_client_code_check CHECK (client_code = lower(btrim(client_code)) AND client_code <> '')
  );

  CREATE UNIQUE INDEX m365_links_active_record_uq
    ON public.m365_links (record_type, lower(record_key)) WHERE archived_at IS NULL;
  CREATE INDEX m365_links_client_code_idx ON public.m365_links (client_code);

  COMMENT ON TABLE public.m365_links IS
    'AV records linked to Microsoft 365 Teams, channels and folders (Luke 9 Dec 2026). Unlink archives. Staff only.';

  ALTER TABLE public.m365_links ENABLE ROW LEVEL SECURITY;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0143_m365_links', 'm365_links (AV to Microsoft 365 links). Empty, RLS on, no ava grant.');
END
$$;

-- ===================== CHECKS (one grid, every ok should be true) =====================
SELECT 'marker 0143_m365_links present' AS check_name,
       (SELECT count(*) FROM public.migration_markers WHERE key = '0143_m365_links')::text AS found, '1' AS expected,
       (SELECT count(*) FROM public.migration_markers WHERE key = '0143_m365_links') = 1 AS ok
UNION ALL
SELECT 'table has 16 columns',
       (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'm365_links')::text, '16',
       (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'm365_links') = 16
UNION ALL
SELECT 'row level security on',
       (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.m365_links'::regclass)::text, 'true',
       (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.m365_links'::regclass)
UNION ALL
SELECT 'no policies',
       (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'm365_links')::text, '0',
       (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'm365_links') = 0
UNION ALL
SELECT 'no ava_readonly grant',
       (SELECT count(*) FROM information_schema.role_table_grants WHERE grantee = 'ava_readonly' AND table_name = 'm365_links')::text, '0',
       (SELECT count(*) FROM information_schema.role_table_grants WHERE grantee = 'ava_readonly' AND table_name = 'm365_links') = 0
UNION ALL
SELECT 'unique active-record index present',
       (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'm365_links_active_record_uq')::text, '1',
       (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'm365_links_active_record_uq') = 1;
