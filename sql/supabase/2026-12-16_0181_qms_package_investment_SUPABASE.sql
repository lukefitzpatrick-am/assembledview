-- 0181 QMS package price: paste the whole file into the Supabase SQL Editor and press Run.
-- Safe to run now, before the code ships (today's app ignores the new setting).
-- Safe to run twice: the second run changes nothing.
--
-- What it does: tells the QMS file reader that the price is the
-- "MEDIA INVESTMENT (ex. P&I)" row, not the weekly rate card on each site.
-- Touches one row (QMS) in publisher_profiles. Writes marker 0181.
--
-- Undo (only if asked):
--   UPDATE public.publisher_profiles SET money_rules = money_rules - 'package_investment' WHERE publisher_name = 'QMS';
--   DELETE FROM public.migration_markers WHERE key = '0181_publisher_profiles_qms_package_investment';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers
             WHERE key = '0181_publisher_profiles_qms_package_investment') THEN
    RAISE NOTICE '0181 already applied - no-op';
    RETURN;
  END IF;
  IF (SELECT count(*) FROM public.publisher_profiles WHERE publisher_name = 'QMS') <> 1 THEN
    RAISE EXCEPTION '0181: expected exactly one QMS profile row';
  END IF;
  UPDATE public.publisher_profiles
  SET
    money_rules = coalesce(money_rules, '{}'::jsonb) || jsonb_build_object(
      'package_investment',
      jsonb_build_object('label_includes', 'MEDIA INVESTMENT (ex. P&I)')
    ),
    notes = 'OOH status letters in the flight grid. Paid and Bonus are separate sheets. Weekly market rate is rate card only: the price is each MEDIA INVESTMENT (ex. P&I) package row, placed whole on the first paid site above it, $0 on the rest.',
    updated_at = now()
  WHERE publisher_name = 'QMS';
  INSERT INTO public.migration_markers (key, note)
  VALUES ('0181_publisher_profiles_qms_package_investment',
          'QMS money_rules.package_investment = MEDIA INVESTMENT (ex. P&I). jsonb merge only.');
END
$$;

-- One result grid: expect qms_rows 1, package_label "MEDIA INVESTMENT (ex. P&I)",
-- basis "weekly_rate", marker true.
SELECT
  (SELECT count(*) FROM public.publisher_profiles WHERE publisher_name = 'QMS') AS qms_rows,
  (SELECT money_rules -> 'package_investment' ->> 'label_includes'
     FROM public.publisher_profiles WHERE publisher_name = 'QMS') AS package_label,
  (SELECT money_rules ->> 'media_amount_basis'
     FROM public.publisher_profiles WHERE publisher_name = 'QMS') AS basis,
  EXISTS (SELECT 1 FROM public.migration_markers
          WHERE key = '0181_publisher_profiles_qms_package_investment') AS marker;
