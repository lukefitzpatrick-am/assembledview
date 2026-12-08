-- Migration 0141: pacing_page_opens (count Pacing page opens per person, Q161)
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- The guarded run file for Luke is sql/supabase/2026-12-08_0140_0141_pacing_SUPABASE.sql. Run that one.
-- Idempotent: migration_markers guard. Safe to run before the code is live.
--
-- Why: Luke (8 Dec 2026, Q161) approved counting page opens per person on
-- Pacing, in our own database (no outside tracker), to see whether the
-- redesign gets used.
--
-- What it adds: public.pacing_page_opens (empty, RLS on, no policies, no ava_readonly grant)
--   email           text not null, login email lower case
--   page            text not null: today | lines | line | campaigns | data-issues | relabels
--   day             date not null (Melbourne day)
--   opens           integer not null default 1, above 0
--   last_opened_at  timestamptz not null default now()
-- Primary key (email, page, day). One row per person, page and day; each open adds 1.
--
-- Written only by lib/pacing/pageOpens.server.ts (staff route POST /api/pacing/page-opens).
-- Mirror: db/schema/pacingPageOpens.ts, snapshot db/drizzle/0045_pacing_page_opens.

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0141_pacing_page_opens') THEN
    RAISE NOTICE '0141 already applied - no-op';
    RETURN;
  END IF;

  CREATE TABLE IF NOT EXISTS public.pacing_page_opens (
    email           text NOT NULL,
    page            text NOT NULL,
    day             date NOT NULL,
    opens           integer NOT NULL DEFAULT 1,
    last_opened_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT pacing_page_opens_pkey PRIMARY KEY (email, page, day),
    CONSTRAINT pacing_page_opens_email_check CHECK (email = lower(btrim(email)) AND char_length(email) BETWEEN 3 AND 320),
    CONSTRAINT pacing_page_opens_page_check CHECK (page IN ('today', 'lines', 'line', 'campaigns', 'data-issues', 'relabels')),
    CONSTRAINT pacing_page_opens_opens_check CHECK (opens > 0)
  );

  COMMENT ON TABLE public.pacing_page_opens IS
    'Pacing page opens per person, page and Melbourne day (Luke 8 Dec 2026, Q161). Our own count, no outside tracker. Staff only.';

  ALTER TABLE public.pacing_page_opens ENABLE ROW LEVEL SECURITY;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0141_pacing_page_opens', 'pacing_page_opens (Pacing page opens per person per day). Empty, RLS on, no ava grant.');
END
$$;
