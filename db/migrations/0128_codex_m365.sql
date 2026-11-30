-- Migration 0128: codex_m365_connections (Codex phase 2, Microsoft 365 per person)
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- The guarded run file for Luke is sql/supabase/2026-11-30_0128_codex_m365_SUPABASE.sql
-- (same DDL, with BEFORE and AFTER checks). Run that one.
-- Idempotent: migration_markers guard.
--
-- Why: Codex roadmap phase 2 (discovery docs/superpowers/DISCOVERY-codex-phase2-m365-2026-11-29.md,
-- approved 30 Nov). Each person connects their own Microsoft 365 account
-- (delegated sign-in on the separate Entra app "AssembledView Codex M365")
-- so Codex can link their emails and OneDrive files to tasks.
--
-- What it adds: public.codex_m365_connections, one row per person.
--   owner_email: the Auth0 session email, lower case. Never from a request body.
--   tenant_id, ms_user_id, ms_account: the Microsoft account that signed in
--     (it must be the same person as the session; checked by the callback).
--   refresh_token_enc, token_iv: the refresh token, AES-256-GCM (tag
--     appended), key derived with HKDF-SHA256 from APP_SIGNING_SECRET and
--     the label assembledview/m365-token/v<key_version>. Access tokens are
--     never stored.
--   key_version: which key encrypted it. A row whose version the server no
--     longer derives asks that person to connect again.
--   scopes: the Graph scopes granted so far (incremental consent).
-- RLS on, no policies (server connection only), no ava_readonly grant.
-- Disconnect deletes the row.
--
-- Mirror: db/schema/codex.ts (codexM365Connections). Read only behind the
-- switch codex_m365, which needs this marker (requiresMarker).

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0128_codex_m365') THEN
    RAISE NOTICE '0128 already applied - no-op';
    RETURN;
  END IF;

  CREATE TABLE IF NOT EXISTS public.codex_m365_connections (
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
END
$$;
