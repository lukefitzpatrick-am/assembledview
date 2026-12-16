-- Migration 0182: Cartology and Jolt publisher set-ups (Q760, C-782)
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- Data only: two publisher_profiles rows, linked to the catalogue publishers
-- named exactly "Cartology" and "Jolt" (raises unless exactly one each).
-- WAIT: run only once the release carrying money_rules.bonus_row_labels and
-- unlabelled_total_row is live. Older code ignores those keys and would read
-- Jolt's total row as a buy line (double money).
-- Seeds: lib/mediaplans/ingest/seeds/publisherProfiles.json must agree.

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
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0182_publisher_profiles_cartology_jolt') THEN
    RAISE NOTICE '0182 already applied. Nothing changed.';
    RETURN;
  END IF;

  -- Cartology
  SELECT count(*), min(id) INTO n, pub_id FROM public.publishers WHERE publisher_name = 'Cartology';
  IF n <> 1 THEN
    RAISE EXCEPTION '0182: expected exactly one publishers row named Cartology, found %', n;
  END IF;
  IF EXISTS (SELECT 1 FROM public.publisher_profiles WHERE publisher_name = 'Cartology') THEN
    RAISE EXCEPTION '0182: a publisher_profiles row named Cartology already exists. Nothing was changed.';
  END IF;
  INSERT INTO public.publisher_profiles
    (publisher_name, publisher_id, media_type, active, detect_signature, column_map, field_defaults,
     money_rules, grid_semantics, line_granularity, legend_map, sheet_rules, notes, updated_by)
  VALUES (
    'Cartology', pub_id, 'ooh', true,
    $j${"header_text_includes": ["FORMAT", "MARKET", "TIMING", "PROXIMITY", "INVESTMENT"], "grouping_keys": ["format", "market"]}$j$::jsonb,
    $j${"FORMAT": "format", "MARKET": "market", "TIMING": "reference:ignore", "TARGETING": "placement", "PROXIMITY": "reference:ignore", "DURATION": "rotation_seconds", "MEDIA VALUE": "reference:ignore", "INVESTMENT": "media_rate:bought"}$j$::jsonb,
    $j${}$j$::jsonb,
    $j${"media_amount_basis": "line_total", "stated_total": {"label": "Total SF Investment"}, "bonus_row_labels": ["BONUS"]}$j$::jsonb,
    'count', 'per_row',
    $j${}$j$::jsonb,
    $j$[{"match": {"name_includes": "Site"}, "role": "ignore"}, {"match": {"name_includes": "Specs"}, "role": "ignore"}, {"match": {"name_includes": "INDEX"}, "role": "ignore"}, {"match": {"name_includes": "Move ID"}, "role": "ignore"}, {"match": {"name_includes": "Rate Card"}, "role": "ignore"}, {"match": {"name_includes": "ADvendio"}, "role": "ignore"}, {"match": {"any_line_item_sheet": true}, "role": "line_items", "default_booking_status": "paid"}]$j$::jsonb,
    'Woolworths in-store screens. One campaign per tab. Week grid holds panel counts. INVESTMENT is the line price (MEDIA VALUE is rate card). GTD and STA bonus rows are bonus at $0. Stated total is Total SF Investment.',
    'migration 0182'
  );

  -- Jolt
  SELECT count(*), min(id) INTO n, pub_id FROM public.publishers WHERE publisher_name = 'Jolt';
  IF n <> 1 THEN
    RAISE EXCEPTION '0182: expected exactly one publishers row named Jolt, found %', n;
  END IF;
  IF EXISTS (SELECT 1 FROM public.publisher_profiles WHERE publisher_name = 'Jolt') THEN
    RAISE EXCEPTION '0182: a publisher_profiles row named Jolt already exists. Nothing was changed.';
  END IF;
  INSERT INTO public.publisher_profiles
    (publisher_name, publisher_id, media_type, active, detect_signature, column_map, field_defaults,
     money_rules, grid_semantics, line_granularity, legend_map, sheet_rules, notes, updated_by)
  VALUES (
    'Jolt', pub_id, 'ooh', true,
    $j${"header_text_includes": ["Gross Media Cost", "Adslot Duration", "Media Type", "Screens"], "grouping_keys": ["market", "format"]}$j$::jsonb,
    $j${"Market": "market", "Format": "format", "Size": "size", "Days": "reference:ignore", "Adslot Duration": "rotation_seconds", "Share of Time": "advertiser_share", "Media Type": "reference:ignore", "Gross Media Cost": "media_rate:bought", "Rate": "reference:ignore", "Value": "reference:ignore", "Rate Card": "reference:ignore", "Screens": "reference:ignore"}$j$::jsonb,
    $j${}$j$::jsonb,
    $j${"media_amount_basis": "line_total", "bonus_row_labels": ["Bonus"], "unlabelled_total_row": true}$j$::jsonb,
    'count', 'per_row',
    $j${}$j$::jsonb,
    $j$[{"match": {"name_includes": "Site List"}, "role": "ignore"}, {"match": {"any_line_item_sheet": true}, "role": "line_items", "default_booking_status": "paid"}]$j$::jsonb,
    'Dan Murphy''s screens. One campaign per tab. Week grid holds screen counts. Gross Media Cost is the line price; Value and Rate Card are rate card. Media Type Bonus rows are bonus at $0. The unlabelled row under the lines is the stated total.',
    'migration 0182'
  );

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0182_publisher_profiles_cartology_jolt', 'Cartology + Jolt publisher_profiles rows (Q760).');
END
$mig$;
