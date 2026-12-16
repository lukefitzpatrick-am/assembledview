-- WAIT: DO NOT RUN until the oOh! pack (av-PUB2-ooh-reader.mbox) is applied and live. Run before that and the app repeats the oOh! price on every row.
-- 0184 oOh! media publisher set-up. Paste all of this into the Supabase SQL editor and press Run.
-- Safe to run twice: the second run changes nothing.
-- The last grid shows 1 row, linked to publisher id 43 (oOh! media).
-- Undo (only if asked):
--   DELETE FROM public.publisher_profiles WHERE publisher_name = 'oOh! media' AND updated_by = 'migration 0184';
--   DELETE FROM public.migration_markers WHERE key = '0184_publisher_profiles_ooh_media';

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $mig$
DECLARE
  n bigint;
  pub_id bigint;
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0184_publisher_profiles_ooh_media') THEN
    RAISE NOTICE '0184 already applied. Nothing changed.';
    RETURN;
  END IF;
  SELECT count(*), min(id) INTO n, pub_id FROM public.publishers WHERE publisher_name = 'oOh! media';
  IF n <> 1 THEN
    RAISE EXCEPTION '0184: expected exactly one publishers row named oOh! media, found %', n;
  END IF;
  IF EXISTS (SELECT 1 FROM public.publisher_profiles WHERE publisher_name = 'oOh! media') THEN
    RAISE EXCEPTION '0184: a publisher_profiles row named oOh! media already exists. Nothing was changed.';
  END IF;
  INSERT INTO public.publisher_profiles
    (publisher_name, publisher_id, media_type, active, detect_signature, column_map, field_defaults,
     money_rules, grid_semantics, line_granularity, legend_map, sheet_rules, notes, updated_by)
  VALUES (
    'oOh! media', pub_id, 'ooh', true,
    $j${"header_text_includes": ["Network", "Frame Type", "Total Panels", "Media Investment"], "grouping_keys": ["format", "market"]}$j$::jsonb,
    $j${"Network": "format", "Market": "market", "Frame Type": "type", "Total Panels": "reference:ignore", "Media Value": "reference:ignore", "Media Investment": "media_rate:bought"}$j$::jsonb,
    $j${}$j$::jsonb,
    $j${"media_amount_basis": "line_total", "stated_total": {"label": "Total Investment"}, "bonus_row_labels": ["GTD Bonus"]}$j$::jsonb,
    'count', 'per_row',
    $j${}$j$::jsonb,
    $j$[{"match": {"name_includes": "Centre List"}, "role": "ignore"}, {"match": {"any_line_item_sheet": true}, "role": "line_items", "default_booking_status": "paid"}]$j$::jsonb,
    'Small format retail and street furniture. A Schedules tab can stack several campaigns (each with its own date row and header row); each is offered as its own tab. Week dates are "03-Aug" over "2026". Grid holds panel counts. Media Investment is merged down a group of rows: one package price on the first row, the rest inclusions at $0. Media Value is rate card. GTD Bonus rows are bonus. Stated total is Total Investment when present.',
    'migration 0184'
  );
  INSERT INTO public.migration_markers (key, note)
  VALUES ('0184_publisher_profiles_ooh_media', 'oOh! media publisher_profiles row (Q765, C-783).');
END
$mig$;

SELECT pp.publisher_name, pp.publisher_id, p.publisher_name AS catalogue_name, pp.grid_semantics,
       pp.money_rules ->> 'media_amount_basis' AS basis,
       (SELECT applied_at FROM public.migration_markers WHERE key = '0184_publisher_profiles_ooh_media') AS marker
FROM public.publisher_profiles pp
LEFT JOIN public.publishers p ON p.id = pp.publisher_id
WHERE pp.publisher_name = 'oOh! media';
