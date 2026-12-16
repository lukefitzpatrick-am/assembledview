-- 0176_client_follows: guarded run file for Luke.
-- Luke runs this by hand in the Supabase SQL Editor.
-- Same DDL as db/migrations/0176_client_follows.sql (the repo copy, AUTHOR ONLY).
--
-- What it does
--   Adds an empty table, public.client_follows: one row per person per client
--   they star on the Clients list (client id, login email, when). RLS on, no
--   policies, no ava_readonly grant: only the app's server connection reads
--   and writes it. A client's rows go with it if the client is ever deleted.
--   Touches no other table. Writes the marker 0176_client_follows.
--
-- Run order
--   1. Run the BEFORE block. Check every expected value.
--   2. Run the DO block. It does nothing if the marker exists, and rolls back
--      if any check inside fails.
--   3. Run the AFTER block. Check every expected value.

-- ===================== BEFORE (read only) =====================
SELECT key FROM public.migration_markers WHERE key = '0176_client_follows';   -- expect 0 rows
SELECT to_regclass('public.client_follows') AS client_follows;                -- expect null
SELECT count(*) AS clients_pk FROM pg_constraint
 WHERE conrelid = 'public.clients'::regclass AND contype = 'p';                -- expect 1

-- ===================== CHANGE (one DO block) =====================
DO $$
DECLARE
  n_cols integer;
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

  SELECT count(*) INTO n_cols FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'client_follows';
  IF n_cols <> 3 THEN
    RAISE EXCEPTION 'expected 3 columns on client_follows, found %', n_cols;
  END IF;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0176_client_follows', 'client_follows (staff star a client). Empty, RLS on, no ava grant.');
END
$$;

-- ===================== AFTER (read only) =====================
SELECT key FROM public.migration_markers WHERE key = '0176_client_follows';   -- expect 1 row
SELECT count(*) AS rows FROM public.client_follows;                           -- expect 0
SELECT relrowsecurity FROM pg_class WHERE oid = 'public.client_follows'::regclass;   -- expect true
SELECT count(*) AS policies FROM pg_policies WHERE tablename = 'client_follows';     -- expect 0
SELECT count(*) AS ava_grants FROM information_schema.role_table_grants
 WHERE grantee = 'ava_readonly' AND table_name = 'client_follows';                  -- expect 0
