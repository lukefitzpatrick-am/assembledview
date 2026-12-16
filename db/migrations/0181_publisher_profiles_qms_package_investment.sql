-- Migration 0181: QMS money_rules.package_investment (price = package row, not rate card)
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- Merges one key onto the live QMS money_rules (jsonb). Older app code ignores
-- unknown money_rules keys, so this is safe before the code ships.
-- Seeds: lib/mediaplans/ingest/seeds/publisherProfiles.json must agree.

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

UPDATE public.publisher_profiles
SET
  money_rules = coalesce(money_rules, '{}'::jsonb) || jsonb_build_object(
    'package_investment',
    jsonb_build_object('label_includes', 'MEDIA INVESTMENT (ex. P&I)')
  ),
  notes = 'OOH status letters in the flight grid. Paid and Bonus are separate sheets. Weekly market rate is rate card only: the price is each MEDIA INVESTMENT (ex. P&I) package row, placed whole on the first paid site above it, $0 on the rest.',
  updated_at = now()
WHERE publisher_name = 'QMS'
  AND NOT EXISTS (
    SELECT 1 FROM public.migration_markers
    WHERE key = '0181_publisher_profiles_qms_package_investment'
  );

INSERT INTO public.migration_markers (key, note)
VALUES (
  '0181_publisher_profiles_qms_package_investment',
  'QMS money_rules.package_investment = MEDIA INVESTMENT (ex. P&I). jsonb merge only.'
)
ON CONFLICT (key) DO NOTHING;
