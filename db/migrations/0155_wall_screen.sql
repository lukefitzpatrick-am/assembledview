-- Migration 0155: wall_screen (agency wall screen, phase 1)
-- Authored as 0135 on localhost; renumbered to 0155 when merged into the
-- next release (0135 there is revoke_api_role_table_privileges). The marker
-- key stays 0135_wall_screen: it was applied under that key on 10 Dec 2026.
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- The guarded run file for Luke is sql/supabase/2026-12-10_0155_wall_screen_SUPABASE.sql
-- (same DDL, with BEFORE and AFTER checks). Run that one.
-- Idempotent: migration_markers guard.
--
-- Why: wall screen discovery (docs/superpowers/specs/2026-12-10-wall-screen-discovery.md),
-- decisions D1 to D6. The office TV loops an agency overview built from one
-- aggregate snapshot, opened through a signed, revocable device link (D6).
--
-- What it adds (both empty, RLS on, no policies, no ava_readonly grant):
--   screen_snapshots  one aggregate JSON per build (no dollar amounts, D1);
--                     the screen serves the newest row; rows older than two
--                     days are deleted by the cron, the newest is always kept
--   screen_links      one row per device link: label, who made it, optional
--                     expiry, revoked time and who revoked it, last seen.
--                     The token is "<id>.<HMAC>" under SigningPurpose
--                     wall-screen; no token or hash is stored.
--
-- Mirror: db/schema/wallScreen.ts, snapshot db/drizzle/0033. Read and written
-- only with the switch wall_screen on, which can't be turned on until the
-- marker exists.

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0135_wall_screen') THEN
    RAISE NOTICE '0135 already applied - no-op';
    RETURN;
  END IF;

  CREATE TABLE IF NOT EXISTS public.screen_snapshots (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    built_at     timestamptz NOT NULL DEFAULT now(),
    payload      jsonb NOT NULL,
    duration_ms  integer,
    CONSTRAINT screen_snapshots_payload_check CHECK (jsonb_typeof(payload) = 'object')
  );
  CREATE INDEX IF NOT EXISTS screen_snapshots_built_at_idx
    ON public.screen_snapshots (built_at DESC);

  CREATE TABLE IF NOT EXISTS public.screen_links (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    label         text NOT NULL,
    created_at    timestamptz NOT NULL DEFAULT now(),
    created_by    text NOT NULL,
    expires_at    timestamptz,
    revoked_at    timestamptz,
    revoked_by    text,
    last_seen_at  timestamptz,
    CONSTRAINT screen_links_label_check CHECK (char_length(btrim(label)) BETWEEN 1 AND 80),
    CONSTRAINT screen_links_revoked_pair_check CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
  );

  COMMENT ON TABLE public.screen_snapshots IS 'Wall screen: aggregate snapshot per build, no dollar amounts (0135).';
  COMMENT ON TABLE public.screen_links IS 'Wall screen: signed, revocable device links; token not stored (0135).';

  ALTER TABLE public.screen_snapshots ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.screen_links     ENABLE ROW LEVEL SECURITY;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0135_wall_screen', 'Wall screen phase 1: screen_snapshots, screen_links. Empty, RLS on, no ava grant.');
END
$$;
