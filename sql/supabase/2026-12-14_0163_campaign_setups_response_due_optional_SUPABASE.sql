-- Run in the Supabase SQL editor (production), once. Safe to run again: it does nothing the second time.
-- 0163: makes the Create campaign "Response due to client" date optional. Changes no existing row.
-- Paste all of it, press Run, check every ok is true in the one grid.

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

SELECT 'marker 0163 recorded' AS check_name,
       EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0163_campaign_setups_response_due_optional') AS ok
UNION ALL
SELECT 'response_due_on now optional',
       (SELECT is_nullable = 'YES' FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'campaign_setups' AND column_name = 'response_due_on')
UNION ALL
SELECT 'existing campaigns untouched (all still have a date)',
       NOT EXISTS (SELECT 1 FROM public.campaign_setups WHERE response_due_on IS NULL AND created_at < now() - interval '1 minute');
