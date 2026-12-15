-- 0167_m365_previous_campaigns (Luke, Q490 to Q499, 15 Dec 2026)
-- The zz Previous Campaigns rule. A campaign that is cancelled, or whose
-- published end date is more than 6 months ago, has its folder moved into
-- "zz Previous Campaigns / FY<yy>" (FY of the start date) and its channel
-- archived. Only for clients the rule is turned on for (Boss first, Q498).
--   m365_campaign_moves             one row per move; Move back sets undone_at (never deleted)
--   m365_previous_campaign_clients  clients the daily rule acts on; off sets turned_off_at
--   m365_folder_templates           kind gains 'client_general', seeded with the 8 General
--                                   folders every client Team has (checked read-only 15 Dec
--                                   2026 on Jayco, Boss and about 22 other client sites)
-- RLS on, no policies, no ava grant. Needs 0148. Marker 0167_m365_previous_campaigns.
-- Mirror: db/schema/m365CampaignMoves.ts, db/schema/m365FolderTemplates.ts, snapshot db/drizzle/0070.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0167_m365_previous_campaigns') THEN
    RAISE NOTICE '0167 already applied - no-op';
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0148_m365_folder_templates') THEN
    RAISE EXCEPTION 'Run 0148 (m365_folder_templates) first';
  END IF;
  IF to_regclass('public.m365_campaign_moves') IS NOT NULL OR to_regclass('public.m365_previous_campaign_clients') IS NOT NULL THEN
    RAISE EXCEPTION '0167 tables already exist without the 0167 marker; stop and ask before going on';
  END IF;

  CREATE TABLE public.m365_campaign_moves (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    mba_number       text NOT NULL,
    client_code      text NOT NULL,
    reason           text NOT NULL,
    team_id          text NOT NULL,
    channel_id       text NOT NULL,
    site_path        text NOT NULL,
    item_id          text NOT NULL,
    folder_name      text NOT NULL,
    fy               text NOT NULL,
    from_parent_id   text NOT NULL,
    to_parent_id     text NOT NULL,
    from_web_url     text NOT NULL,
    to_web_url       text NOT NULL,
    channel_archived boolean NOT NULL DEFAULT false,
    last_error       text,
    moved_by         text NOT NULL,
    moved_at         timestamptz NOT NULL DEFAULT now(),
    undone_at        timestamptz,
    undone_by_email  text,
    CONSTRAINT m365_campaign_moves_reason_check CHECK (reason IN ('cancelled', 'ended', 'person'))
  );
  CREATE UNIQUE INDEX m365_campaign_moves_active_uq ON public.m365_campaign_moves (lower(mba_number)) WHERE undone_at IS NULL;
  CREATE INDEX m365_campaign_moves_mba_idx ON public.m365_campaign_moves (lower(mba_number), id DESC NULLS LAST);
  CREATE INDEX m365_campaign_moves_moved_at_idx ON public.m365_campaign_moves (moved_at DESC NULLS LAST);
  ALTER TABLE public.m365_campaign_moves ENABLE ROW LEVEL SECURITY;
  COMMENT ON TABLE public.m365_campaign_moves IS
    'Campaign folders moved into zz Previous Campaigns and their channels archived. Move back sets undone_at. Staff only.';

  CREATE TABLE public.m365_previous_campaign_clients (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_code   text NOT NULL,
    turned_on_by  text NOT NULL,
    turned_on_at  timestamptz NOT NULL DEFAULT now(),
    turned_off_at timestamptz,
    turned_off_by text,
    CONSTRAINT m365_previous_campaign_clients_code_check CHECK (client_code = lower(btrim(client_code)) AND client_code <> '')
  );
  CREATE UNIQUE INDEX m365_previous_campaign_clients_on_uq ON public.m365_previous_campaign_clients (client_code) WHERE turned_off_at IS NULL;
  ALTER TABLE public.m365_previous_campaign_clients ENABLE ROW LEVEL SECURITY;
  COMMENT ON TABLE public.m365_previous_campaign_clients IS
    'Clients the daily zz Previous Campaigns rule acts on. Turning one off sets turned_off_at. Staff only.';

  ALTER TABLE public.m365_folder_templates DROP CONSTRAINT m365_folder_templates_kind_check;
  ALTER TABLE public.m365_folder_templates ADD CONSTRAINT m365_folder_templates_kind_check CHECK (kind IN ('campaign', 'client_general'));
  INSERT INTO public.m365_folder_templates (kind, folders, created_by_email) VALUES (
    'client_general',
    ARRAY['01. Client Presentations', '02. Pitch', '03. Contracts', '04. Competitive', '05. Scopes of Work',
          '06. Finance', '07. Admin', '99. Archive'],
    'seed@0167'
  );

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0167_m365_previous_campaigns', 'm365_campaign_moves, m365_previous_campaign_clients, client_general folder template. RLS on, no ava grant.');
END
$$;
