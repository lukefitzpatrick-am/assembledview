-- Migration 0186: ava_chats (saved Ava chats, Q794-798)
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- Luke's run file is sql/supabase/2026-12-16_0186_ava_chats_SUPABASE.sql (same DDL, with a check grid).
-- Idempotent: migration_markers guard. Safe before the code: the code saves nothing until this marker exists.
--
-- Why: people come back to earlier Ava chats. One row per chat, owner only (Auth0 sub), the text of each
-- turn (no attachments or cards), tainted never clears, rows unused for 90 days are deleted by the code.
-- RLS on, no policies (server connection only), no ava_readonly grant.
-- Mirror: db/schema/avaChats.ts; Drizzle 0088.

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $mig$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0186_ava_chats') THEN
    RAISE NOTICE '0186 already applied. Nothing changed.';
    RETURN;
  END IF;
  CREATE TABLE public.ava_chats (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    owner_sub       text NOT NULL,
    conversation_id text NOT NULL,
    title           text NOT NULL,
    route           text,
    client_name     text,
    mba_number      text,
    messages        jsonb NOT NULL DEFAULT '[]'::jsonb,
    tainted         boolean NOT NULL DEFAULT false,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ava_chats_conversation_unique UNIQUE (owner_sub, conversation_id),
    CONSTRAINT ava_chats_owner_check CHECK (length(owner_sub) BETWEEN 1 AND 300),
    CONSTRAINT ava_chats_conversation_check CHECK (conversation_id ~ '^[A-Za-z0-9-]{8,64}$'),
    CONSTRAINT ava_chats_title_check CHECK (length(title) BETWEEN 1 AND 120),
    CONSTRAINT ava_chats_route_check CHECK (route IS NULL OR length(route) <= 512),
    CONSTRAINT ava_chats_client_check CHECK (client_name IS NULL OR length(client_name) <= 200),
    CONSTRAINT ava_chats_mba_check CHECK (mba_number IS NULL OR length(mba_number) <= 64),
    CONSTRAINT ava_chats_messages_check CHECK (jsonb_typeof(messages) = 'array')
  );
  CREATE INDEX idx_ava_chats_owner_updated ON public.ava_chats USING btree (owner_sub, updated_at);
  COMMENT ON TABLE public.ava_chats IS
    'Saved Ava chats (Q794-798). Owner only, no admin view. Text of each turn only. tainted never clears. Deleted 90 days after last use.';
  ALTER TABLE public.ava_chats ENABLE ROW LEVEL SECURITY;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0186_ava_chats', 'ava_chats (saved Ava chats, owner only, 90 days). RLS on, no policies, no ava grant.');
END
$mig$;
