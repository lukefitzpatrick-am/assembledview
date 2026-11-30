-- 0128_codex_m365: guarded run file for Luke.
-- Supabase project slpdibnxtpdlttbbczvg. Luke runs this by hand in the SQL Editor.
-- Same DDL as db/migrations/0128_codex_m365.sql (the repo copy, AUTHOR ONLY).
--
-- What it does
--   Creates public.codex_m365_connections (empty, RLS on, no policies, no
--   ava_readonly grant) and writes the marker 0128_codex_m365. Touches no
--   existing rows. Until this runs the codex_m365 switch reads off and can't
--   be turned on.
--
-- Order
--   1. Run the BEFORE block. Check every expected value.
--   2. Run the DO block. It refuses (nothing done) if the marker or the
--      table already exists, and rolls back if any AFTER check inside fails.
--   3. Run the AFTER block. Check every expected value.

-- ===================== 1. BEFORE (read only) =====================
SELECT to_regclass('public.codex_m365_connections') AS codex_m365_connections; -- expect NULL
SELECT count(*) AS marker_rows FROM public.migration_markers
 WHERE key = '0128_codex_m365';                                               -- expect 0

-- ===================== 2. CHANGE (one DO block) =====================
DO $$
DECLARE
  n_cols   integer;
  n_rls    integer;
  n_grant  integer;
  n_marker integer;
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0128_codex_m365') THEN
    RAISE EXCEPTION 'marker 0128_codex_m365 already exists - nothing done';
  END IF;
  IF to_regclass('public.codex_m365_connections') IS NOT NULL THEN
    RAISE EXCEPTION 'codex_m365_connections already exists - nothing done';
  END IF;

  CREATE TABLE public.codex_m365_connections (
    owner_email        text PRIMARY KEY,
    tenant_id          text NOT NULL,
    ms_user_id         text NOT NULL,
    ms_account         text NOT NULL,
    refresh_token_enc  text NOT NULL,
    token_iv           text NOT NULL,
    key_version        smallint NOT NULL,
    scopes             text[] NOT NULL DEFAULT '{}',
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now(),
    last_used_at       timestamptz,
    CONSTRAINT codex_m365_owner_lower_check CHECK (owner_email = lower(owner_email) AND length(owner_email) BETWEEN 3 AND 320),
    CONSTRAINT codex_m365_key_version_check CHECK (key_version >= 1),
    CONSTRAINT codex_m365_token_check CHECK (length(refresh_token_enc) BETWEEN 16 AND 16000 AND length(token_iv) BETWEEN 8 AND 64)
  );
  COMMENT ON TABLE public.codex_m365_connections IS
    'Codex phase 2: one row per person who connected Microsoft 365 (delegated). refresh_token_enc is AES-256-GCM with a key derived from APP_SIGNING_SECRET (HKDF, version key_version); never readable without it. owner_email is the session email. Disconnect deletes the row.';
  ALTER TABLE public.codex_m365_connections ENABLE ROW LEVEL SECURITY;
  INSERT INTO public.migration_markers (key, note)
  VALUES ('0128_codex_m365', 'codex_m365_connections (Codex phase 2 Microsoft 365). Empty, RLS on, no policies, no ava grant.');

  -- AFTER checks inside the block: any failure rolls the whole block back.
  SELECT count(*) INTO n_cols FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'codex_m365_connections';
  IF n_cols <> 11 THEN RAISE EXCEPTION 'expected 11 columns, found %', n_cols; END IF;
  SELECT count(*) INTO n_rls FROM pg_class
   WHERE oid = 'public.codex_m365_connections'::regclass AND relrowsecurity;
  IF n_rls <> 1 THEN RAISE EXCEPTION 'RLS is not on'; END IF;
  SELECT count(*) INTO n_grant FROM information_schema.role_table_grants
   WHERE table_schema = 'public' AND table_name = 'codex_m365_connections' AND grantee = 'ava_readonly';
  IF n_grant <> 0 THEN RAISE EXCEPTION 'ava_readonly has a grant on codex_m365_connections'; END IF;
  SELECT count(*) INTO n_marker FROM public.migration_markers WHERE key = '0128_codex_m365';
  IF n_marker <> 1 THEN RAISE EXCEPTION 'marker missing'; END IF;
END
$$;

-- ===================== 3. AFTER (read only) =====================
SELECT count(*) AS connection_rows FROM public.codex_m365_connections;        -- expect 0
SELECT conname FROM pg_constraint
 WHERE conrelid = 'public.codex_m365_connections'::regclass ORDER BY conname; -- expect 4 rows:
  -- codex_m365_connections_pkey, codex_m365_key_version_check,
  -- codex_m365_owner_lower_check, codex_m365_token_check
SELECT key FROM public.migration_markers WHERE key = '0128_codex_m365';       -- expect 1 row
