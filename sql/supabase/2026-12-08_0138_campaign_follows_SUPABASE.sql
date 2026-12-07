-- 0138_campaign_follows: guarded run file for Luke.
-- Luke runs this by hand in the Supabase SQL Editor.
-- Same DDL as db/migrations/0138_campaign_follows.sql (the repo copy, AUTHOR ONLY).
--
-- What it does
--   Adds an empty table, public.campaign_follows: one row per person per
--   campaign they follow (MBA number, login email, when). RLS on, no
--   policies, no ava_readonly grant: only the app's server connection reads
--   and writes it. A campaign's rows go with it if the plan master is ever
--   deleted. Touches no other table. Writes the marker 0138_campaign_follows.
--
-- Run order
--   1. Run the BEFORE block. Check every expected value.
--   2. Run the DO block. It does nothing if the marker exists, and rolls back
--      if any check inside fails.
--   3. Run the AFTER block. Check every expected value.

-- ===================== BEFORE (read only) =====================
SELECT key FROM public.migration_markers WHERE key = '0138_campaign_follows';   -- expect 0 rows
SELECT to_regclass('public.campaign_follows') AS campaign_follows;              -- expect null
SELECT count(*) AS mba_unique FROM pg_constraint
 WHERE conrelid = 'public.media_plan_masters'::regclass AND contype = 'u'
   AND pg_get_constraintdef(oid) = 'UNIQUE (mba_number)';                        -- expect 1

-- ===================== CHANGE (one DO block) =====================
DO $$
DECLARE
  n_cols integer;
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0138_campaign_follows') THEN
    RAISE NOTICE '0138 already applied - no-op';
    RETURN;
  END IF;

  CREATE TABLE public.campaign_follows (
    mba_number  text NOT NULL,
    email       text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT campaign_follows_pkey PRIMARY KEY (mba_number, email),
    CONSTRAINT campaign_follows_mba_number_media_plan_masters_mba_number_fk FOREIGN KEY (mba_number)
      REFERENCES public.media_plan_masters (mba_number) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT campaign_follows_email_check CHECK (email = lower(btrim(email)) AND char_length(email) BETWEEN 3 AND 320)
  );

  CREATE INDEX campaign_follows_email_idx ON public.campaign_follows (email);

  COMMENT ON TABLE public.campaign_follows IS
    'Staff who follow a campaign (Luke 8 Dec 2026): ranks it first for them and tells them of changes. Unfollow deletes the row. Staff only.';

  ALTER TABLE public.campaign_follows ENABLE ROW LEVEL SECURITY;

  SELECT count(*) INTO n_cols FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'campaign_follows';
  IF n_cols <> 3 THEN
    RAISE EXCEPTION 'expected 3 columns on campaign_follows, found %', n_cols;
  END IF;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0138_campaign_follows', 'campaign_follows (staff follow a campaign). Empty, RLS on, no ava grant.');
END
$$;

-- ===================== AFTER (read only) =====================
SELECT key FROM public.migration_markers WHERE key = '0138_campaign_follows';   -- expect 1 row
SELECT count(*) AS rows FROM public.campaign_follows;                           -- expect 0
SELECT relrowsecurity FROM pg_class WHERE oid = 'public.campaign_follows'::regclass;   -- expect true
SELECT count(*) AS policies FROM pg_policies WHERE tablename = 'campaign_follows';     -- expect 0
SELECT count(*) AS ava_grants FROM information_schema.role_table_grants
 WHERE grantee = 'ava_readonly' AND table_name = 'campaign_follows';                  -- expect 0
