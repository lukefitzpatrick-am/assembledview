-- 0187 lets Data quality assign a client to a Microsoft Ads account. Safe to run now, before or after the code.
-- Paste all of this into the Supabase SQL editor and press Run.
-- Safe to run twice: the second run changes nothing.
-- The last grid shows 1 row: has_microsoft_ads true, marker true.
-- Undo (only if asked, and only while no microsoft_ads rows exist): re-run 0187's DO block
--   without 'microsoft_ads', then DELETE FROM public.migration_markers WHERE key = '0187_platform_accounts_microsoft_ads';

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

SELECT
  pg_get_constraintdef(c.oid) LIKE '%microsoft_ads%' AS has_microsoft_ads,
  EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0187_platform_accounts_microsoft_ads') AS marker
FROM pg_constraint c
WHERE c.conname = 'client_platform_accounts_platform_chk';
