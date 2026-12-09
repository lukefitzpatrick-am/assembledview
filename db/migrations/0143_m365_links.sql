-- Migration 0143: m365_links (AV records linked to Microsoft 365 Teams, channels and folders)
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- The run file for Luke is sql/supabase/2026-12-09_0143_m365_links_SUPABASE.sql
-- (same DDL, with checks that show in one result). Run that one.
-- Idempotent: migration_markers guard.
--
-- Why: Luke approved (9 Dec 2026, Q232-239) one Create in AV that links each
-- client, campaign and scope to its Team, channel and folders. Phase 0 matches
-- what already exists and stores the links. Nothing in Microsoft 365 is made,
-- moved, renamed or deleted.
--
-- What it adds: public.m365_links (empty, RLS on, no policies, no ava_readonly grant)
--   record_type   client | campaign | not_a_campaign
--   record_key    client: lower client code; campaign: the master's MBA; not_a_campaign: folder item id
--   client_code   lower client code of the Team
--   team_id, channel_id, drive_id, item_id, name, web_url, channel_web_url
--   linked_by     matched (scan) | person (an admin picked it)
--   created_by_email, created_at, archived_at, archived_by_email
-- One active row per record (unique on record_type, lower(record_key) where not archived).
-- Unlink archives the row; nothing is deleted (archive rule, 1 Dec).
--
-- Mirror: db/schema/m365Links.ts, snapshot db/drizzle/0053_m365_links.

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0143_m365_links') THEN
    RAISE NOTICE '0143 already applied - no-op';
    RETURN;
  END IF;

  CREATE TABLE IF NOT EXISTS public.m365_links (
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

  CREATE UNIQUE INDEX IF NOT EXISTS m365_links_active_record_uq
    ON public.m365_links (record_type, lower(record_key)) WHERE archived_at IS NULL;
  CREATE INDEX IF NOT EXISTS m365_links_client_code_idx ON public.m365_links (client_code);

  COMMENT ON TABLE public.m365_links IS
    'AV records linked to Microsoft 365 Teams, channels and folders (Luke 9 Dec 2026). Unlink archives. Staff only.';

  ALTER TABLE public.m365_links ENABLE ROW LEVEL SECURITY;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0143_m365_links', 'm365_links (AV to Microsoft 365 links). Empty, RLS on, no ava grant.');
END
$$;
