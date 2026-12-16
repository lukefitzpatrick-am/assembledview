-- Migration 0176: client_follows (a staff member stars a client they work on)
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- The guarded run file for Luke is sql/supabase/2026-12-16_0176_client_follows_SUPABASE.sql
-- (same DDL, with BEFORE and AFTER checks). Run that one.
-- Idempotent: migration_markers guard.
--
-- Why: Luke (16 Dec 2026) wants to star the clients he works on straight from
-- the Clients list. Following a client was only ever worked out from followed
-- or owned campaigns; campaign_follows keys on a plan, so it cannot hold a client.
--
-- What it adds: public.client_follows (empty, RLS on, no policies, no ava_readonly grant)
--   client_id   bigint not null, FK clients(id) ON DELETE CASCADE
--   email       text not null, lower case, 3 to 320 characters (the follow identity)
--   created_at  timestamptz not null default now()
-- Primary key (client_id, email). Index client_follows_email_idx on (email).
--
-- Unstar deletes the row: a star is a personal setting, not a business record.
-- Staff only. Written and read by lib/clientFollows/store.server.ts. Until this
-- runs the star route answers 503 and the stars on the Clients list are read only.
--
-- Mirror: db/schema/clientFollows.ts, snapshot db/drizzle/0079_client_follows.

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0176_client_follows') THEN
    RAISE NOTICE '0176 already applied - no-op';
    RETURN;
  END IF;

  CREATE TABLE public.client_follows (
    client_id   bigint NOT NULL,
    email       text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT client_follows_pkey PRIMARY KEY (client_id, email),
    CONSTRAINT client_follows_client_id_clients_id_fk FOREIGN KEY (client_id)
      REFERENCES public.clients (id) ON DELETE CASCADE,
    CONSTRAINT client_follows_email_check CHECK (email = lower(btrim(email)) AND char_length(email) BETWEEN 3 AND 320)
  );

  CREATE INDEX client_follows_email_idx ON public.client_follows (email);

  COMMENT ON TABLE public.client_follows IS
    'Staff who star a client they work on (Luke 16 Dec 2026), from the Clients list. Unstar deletes the row. Staff only.';

  ALTER TABLE public.client_follows ENABLE ROW LEVEL SECURITY;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0176_client_follows', 'client_follows (staff star a client). Empty, RLS on, no ava grant.');
END
$$;
