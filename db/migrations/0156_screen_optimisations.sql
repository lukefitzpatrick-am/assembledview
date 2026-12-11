-- Migration 0156: screen_optimisation_days (agency wall screen, optimisations)
-- Authored as 0136 on localhost; renumbered to 0156 for the next release
-- (0136 there is admin_audit_log). The marker key stays
-- 0136_screen_optimisations: it was applied under that key on 11 Dec 2026.
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- The guarded run file for Luke is sql/supabase/2026-12-10_0156_screen_optimisations_SUPABASE.sql
-- (same DDL, with BEFORE and AFTER checks). Run that one.
-- Idempotent: migration_markers guard. Needs 0155 (marker 0135_wall_screen) first.
--
-- Why: wall screen D4, every change a person makes in Google Ads or Meta is
-- one optimisation. Changes by the platforms, rules and scripts are not.
-- Until AssembledView reads the change logs itself (an Ava capability, later),
-- Claude pulls them through the Google Ads and Meta connectors and an admin
-- imports the daily counts (Luke, 10 Dec 2026). The later reader writes the
-- same rows with source 'ava'; the slide does not change.
--
-- What it adds (empty, RLS on, no policies, no ava_readonly grant):
--   screen_optimisation_days  one row per day, platform and ad account: the
--                             count of changes made by people that day. No
--                             person's name, no money. A re-import replaces
--                             the row (primary key day, platform, account_id).
--
-- Mirror: db/schema/wallScreen.ts, snapshot db/drizzle/0034.

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0136_screen_optimisations') THEN
    RAISE NOTICE '0136 already applied - no-op';
    RETURN;
  END IF;

  CREATE TABLE IF NOT EXISTS public.screen_optimisation_days (
    day            date NOT NULL,
    platform       text NOT NULL,
    account_id     text NOT NULL,
    account_name   text NOT NULL,
    human_changes  integer NOT NULL,
    source         text NOT NULL,
    imported_at    timestamptz NOT NULL DEFAULT now(),
    imported_by    text NOT NULL,
    CONSTRAINT screen_optimisation_days_pkey PRIMARY KEY (day, platform, account_id),
    CONSTRAINT screen_optimisation_days_platform_check CHECK (platform IN ('google_ads', 'meta')),
    CONSTRAINT screen_optimisation_days_account_id_check CHECK (account_id ~ '^[0-9-]{1,40}$'),
    CONSTRAINT screen_optimisation_days_account_name_check CHECK (char_length(btrim(account_name)) BETWEEN 1 AND 120),
    CONSTRAINT screen_optimisation_days_changes_check CHECK (human_changes >= 0),
    CONSTRAINT screen_optimisation_days_source_check CHECK (source IN ('connector_import', 'ava'))
  );

  COMMENT ON TABLE public.screen_optimisation_days IS 'Wall screen: changes made by people per day, platform and ad account (D4, 0136).';

  ALTER TABLE public.screen_optimisation_days ENABLE ROW LEVEL SECURITY;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0136_screen_optimisations', 'Wall screen optimisations: screen_optimisation_days. Empty, RLS on, no ava grant.');
END
$$;
