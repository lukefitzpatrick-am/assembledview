-- 0150: run file for Luke (campaign path phase A, Create campaign).
-- Paste the whole file into the Supabase SQL Editor once and press Run.
-- Same DDL as db/migrations/0150_campaign_setups.sql.
--
-- What it does
--   Adds public.campaign_setups: one row per campaign made by the new Create
--   campaign screen (client, MBA, account lead, response date, brief files),
--   before any media plan exists. Changes no existing data.
--   Safe to run before the code is applied. Running it twice does nothing the second time.
--
-- What you see
--   One grid of checks. Every row should say ok = true.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0150_campaign_setups') THEN
    RAISE NOTICE '0150 already applied - no-op';
    RETURN;
  END IF;
  IF to_regclass('public.campaign_setups') IS NOT NULL THEN
    RAISE EXCEPTION 'public.campaign_setups already exists without the 0150 marker; stop and ask before going on';
  END IF;

  CREATE TABLE public.campaign_setups (
    id                    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    master_id             bigint NOT NULL,
    mba_number            text NOT NULL,
    request_id            text NOT NULL,
    account_lead_email    text NOT NULL,
    team_emails           text[] NOT NULL DEFAULT '{}',
    response_due_on       date NOT NULL,
    approval_due_on       date,
    how_briefed           text,
    teams_skipped_reason  text,
    brief_files           jsonb NOT NULL DEFAULT '[]'::jsonb,
    brief_confirmed_at    timestamptz,
    brief_confirmed_by    text,
    created_by_email      text NOT NULL,
    created_at            timestamptz NOT NULL DEFAULT now(),
    archived_at           timestamptz,
    CONSTRAINT campaign_setups_master_id_media_plan_masters_id_fk FOREIGN KEY (master_id) REFERENCES public.media_plan_masters (id),
    CONSTRAINT campaign_setups_master_uq UNIQUE (master_id),
    CONSTRAINT campaign_setups_request_uq UNIQUE (request_id),
    CONSTRAINT campaign_setups_mba_lower_check CHECK (mba_number = lower(btrim(mba_number)) AND mba_number <> ''),
    CONSTRAINT campaign_setups_how_briefed_check CHECK (how_briefed IS NULL OR how_briefed IN ('email', 'meeting', 'other')),
    CONSTRAINT campaign_setups_skip_reason_check CHECK (teams_skipped_reason IS NULL OR btrim(teams_skipped_reason) <> ''),
    CONSTRAINT campaign_setups_team_check CHECK (cardinality(team_emails) <= 10),
    CONSTRAINT campaign_setups_brief_files_check CHECK (jsonb_typeof(brief_files) = 'array')
  );
  CREATE UNIQUE INDEX campaign_setups_mba_active_uq ON public.campaign_setups (mba_number) WHERE archived_at IS NULL;
  ALTER TABLE public.campaign_setups ENABLE ROW LEVEL SECURITY;
  COMMENT ON TABLE public.campaign_setups IS
    'Campaigns made by the Create campaign screen (shells until their first plan version). Staff only.';

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0150_campaign_setups', 'campaign_setups for the Create campaign screen (phase A). RLS on, no ava grant.');
END
$$;

-- ===================== CHECKS (one grid, every ok should be true) =====================
SELECT 'marker 0150 present' AS check_name,
       (SELECT count(*) FROM public.migration_markers WHERE key = '0150_campaign_setups')::text AS found, '1' AS expected,
       (SELECT count(*) FROM public.migration_markers WHERE key = '0150_campaign_setups') = 1 AS ok
UNION ALL
SELECT 'campaign_setups: 16 columns',
       (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'campaign_setups')::text, '16',
       (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'campaign_setups') = 16
UNION ALL
SELECT 'campaign_setups: row level security on',
       (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.campaign_setups'::regclass)::text, 'true',
       (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.campaign_setups'::regclass)
UNION ALL
SELECT 'campaign_setups: no ava_readonly grant',
       (SELECT count(*) FROM information_schema.role_table_grants WHERE grantee = 'ava_readonly' AND table_name = 'campaign_setups')::text, '0',
       (SELECT count(*) FROM information_schema.role_table_grants WHERE grantee = 'ava_readonly' AND table_name = 'campaign_setups') = 0
UNION ALL
SELECT 'campaign_setups: one active row per MBA (unique index)',
       (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'campaign_setups_mba_active_uq')::text, '1',
       (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'campaign_setups_mba_active_uq') = 1;
