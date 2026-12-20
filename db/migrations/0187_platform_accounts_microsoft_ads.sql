-- Migration 0187: client_platform_accounts allows platform 'microsoft_ads'
-- AUTHOR ONLY. NOT APPLIED. Apply via the Supabase SQL Editor. Do not drizzle-kit migrate.
-- Why: Data quality > Connected clients assigns a client to an ad account
-- (Luke 20 Dec). Microsoft Ads accounts (the Bing account id, digits) need a
-- platform value. No new column, no data change. Until this runs, assigning a
-- Microsoft Ads account says "This platform needs a database update first";
-- every other platform works without it.
-- Idempotent: migration_markers guard. Mirrors db/schema/clientPlatformAccounts.ts.

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $mig$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0187_platform_accounts_microsoft_ads') THEN
    RAISE NOTICE '0187 already applied. Nothing changed.';
    RETURN;
  END IF;

  ALTER TABLE public.client_platform_accounts
    DROP CONSTRAINT IF EXISTS client_platform_accounts_platform_chk;

  ALTER TABLE public.client_platform_accounts
    ADD CONSTRAINT client_platform_accounts_platform_chk CHECK (
      platform IN (
        'meta_ads', 'meta_page', 'google_ads', 'microsoft_ads', 'cm360', 'dv360', 'tiktok', 'reddit',
        'taboola', 'vistar', 'channel_factory', 'linkedin', 'pinterest', 'snapchat', 'ga4', 'gsc'
      )
    );

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0187_platform_accounts_microsoft_ads', 'client_platform_accounts platform check adds microsoft_ads');
END
$mig$;
