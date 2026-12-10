-- 0150_campaign_setups (campaign path phase A, Luke decided Q290-329 on 10 Dec 2026)
-- One row per campaign made by the Create campaign screen (a "shell": a master
-- with no plan version yet). A master with a campaign_setups row and no version
-- is a shell on purpose, not a failed save (C-318).
-- brief_files: the brief files dropped in at Create, held in private Blob under
-- campaign-setup/<mba>/ until they are filed into the campaign's 01. Brief folder
-- ([{ name, pathname, size, contentType, uploadedAt, filedAt, filedName, filedWebUrl, filedError }]).
-- request_id: the Create screen's one-time id, so a double press makes one campaign.
-- brief_confirmed_at/_by are written by phase C (the Brief confirmed tick), not yet.
-- RLS on, no policies, no ava grant. Marker 0150_campaign_setups.
-- Mirror: db/schema/campaignSetups.ts, snapshot db/drizzle/0058.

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
