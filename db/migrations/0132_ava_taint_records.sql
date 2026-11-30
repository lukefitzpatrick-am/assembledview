-- Migration 0132: ava_taint_records (AVA roadmap 4.1, closes the C-195 gap)
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- The guarded run file for Luke is sql/supabase/2026-11-30_0132_ava_taint_records_SUPABASE.sql
-- (same DDL, with BEFORE and AFTER checks). Run that one.
-- Idempotent: migration_markers guard.
--
-- Why: Ava chats are held by the browser, so today the server learns that a
-- chat read captured (untrusted) text only from what the browser sends back.
-- This table is the server's own record: one row per tainted reply, keyed by
-- the person (Auth0 sub), the chat id and a hash of the reply text. A later
-- turn is tainted when its chat id matches a row for that person, or when an
-- earlier reply of 40 or more characters in its history matches one from the
-- last 30 days (a new chat id carrying old replies verbatim). Rows older than
-- 90 days are removed as new ones are written.
-- No reply text is stored, only its SHA-256.
--
-- RLS on, no policies (server connection only), no ava_readonly grant.
-- Code reads and writes it only behind switch ava_taint_record, which needs
-- this marker (requiresMarker), so the mirror deploys in any order.
-- Mirror: db/schema/avaTaintRecords.ts (avaTaintRecords).

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0132_ava_taint_records') THEN
    RAISE NOTICE '0132 already applied - no-op';
    RETURN;
  END IF;

  CREATE TABLE public.ava_taint_records (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    owner_sub        text NOT NULL,
    conversation_id  text NOT NULL,
    reply_hash       text NOT NULL,
    created_at       timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ava_taint_records_owner_check CHECK (length(owner_sub) BETWEEN 1 AND 300),
    CONSTRAINT ava_taint_records_conversation_check CHECK (length(conversation_id) BETWEEN 1 AND 200),
    CONSTRAINT ava_taint_records_hash_check CHECK (reply_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT ava_taint_records_reply_unique UNIQUE (owner_sub, conversation_id, reply_hash)
  );
  CREATE INDEX idx_ava_taint_records_hash ON public.ava_taint_records (owner_sub, reply_hash, created_at);
  COMMENT ON TABLE public.ava_taint_records IS
    'AVA taint record (4.1, C-195): one row per Ava reply given in a chat that read captured text. Owner sub, chat id and the SHA-256 of the reply text (no text). The server trusts it over what the browser sends.';
  ALTER TABLE public.ava_taint_records ENABLE ROW LEVEL SECURITY;
  INSERT INTO public.migration_markers (key, note)
  VALUES ('0132_ava_taint_records', 'ava_taint_records (AVA 4.1 server taint record). Empty, RLS on, no policies, no ava grant.');
END
$$;
