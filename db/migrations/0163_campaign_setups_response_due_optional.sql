-- 0163_campaign_setups_response_due_optional (Luke, 14 Dec 2026: "response due to client [to] be optional")
-- campaign_setups.response_due_on may be null: a campaign made with no response
-- date. Its early tasks are dated from the start instead. No row changes.
-- Before this marker the Create screen still asks for the date
-- (lib/campaignSetup/store.server.ts, RESPONSE_DUE_OPTIONAL_MARKER).
-- Marker 0163_campaign_setups_response_due_optional. Mirror: db/schema/campaignSetups.ts, snapshot db/drizzle/0066.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0163_campaign_setups_response_due_optional') THEN
    RAISE NOTICE '0163 already applied - no-op';
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0150_campaign_setups') THEN
    RAISE EXCEPTION '0150_campaign_setups is not applied; run 0150 first';
  END IF;

  ALTER TABLE public.campaign_setups ALTER COLUMN response_due_on DROP NOT NULL;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0163_campaign_setups_response_due_optional', 'campaign_setups.response_due_on nullable (Create campaign: response date optional).');
END
$$;
