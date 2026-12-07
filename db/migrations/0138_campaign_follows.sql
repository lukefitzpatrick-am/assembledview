-- Migration 0138: campaign_follows (a staff member follows a campaign)
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- The guarded run file for Luke is sql/supabase/2026-12-08_0138_campaign_follows_SUPABASE.sql
-- (same DDL, with BEFORE and AFTER checks). Run that one.
-- Idempotent: migration_markers guard.
--
-- Why: Luke (8 Dec 2026) asked for a person to tag themselves to a campaign so
-- it ranks first for them and they follow its changes. The app had no link
-- between a person and a campaign.
--
-- What it adds: public.campaign_follows (empty, RLS on, no policies, no ava_readonly grant)
--   mba_number  text not null, FK media_plan_masters(mba_number) ON DELETE CASCADE ON UPDATE CASCADE
--   email       text not null, lower case, 3 to 320 characters (the login email)
--   created_at  timestamptz not null default now()
-- Primary key (mba_number, email). Index campaign_follows_email_idx on (email).
--
-- Unfollow deletes the row: a follow is a personal setting, not a business record.
-- Staff only; clients never read this table (no client route reads it).
-- Written and read by lib/campaignFollows/store.server.ts. Until this runs the
-- follow routes answer 503 and lists show nothing followed.
--
-- Mirror: db/schema/campaignFollows.ts, snapshot db/drizzle/0042_campaign_follows.

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0138_campaign_follows') THEN
    RAISE NOTICE '0138 already applied - no-op';
    RETURN;
  END IF;

  CREATE TABLE IF NOT EXISTS public.campaign_follows (
    mba_number  text NOT NULL,
    email       text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT campaign_follows_pkey PRIMARY KEY (mba_number, email),
    CONSTRAINT campaign_follows_mba_number_media_plan_masters_mba_number_fk FOREIGN KEY (mba_number)
      REFERENCES public.media_plan_masters (mba_number) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT campaign_follows_email_check CHECK (email = lower(btrim(email)) AND char_length(email) BETWEEN 3 AND 320)
  );

  CREATE INDEX IF NOT EXISTS campaign_follows_email_idx ON public.campaign_follows (email);

  COMMENT ON TABLE public.campaign_follows IS
    'Staff who follow a campaign (Luke 8 Dec 2026): ranks it first for them and tells them of changes. Unfollow deletes the row. Staff only.';

  ALTER TABLE public.campaign_follows ENABLE ROW LEVEL SECURITY;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0138_campaign_follows', 'campaign_follows (staff follow a campaign). Empty, RLS on, no ava grant.');
END
$$;
