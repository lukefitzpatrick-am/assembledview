-- =============================================================================
-- 2026-11-30  C-318: remove plan masters that never got a version
-- Target: Supabase (project slpdibnxtpdlttbbczvg). Run in the Supabase SQL editor.
-- Author: Claude for Luke. Luke's go (1 Dec 2026): run it, archiving every
--   deleted row first (needs migration 0134). golf022 stays (Q1: leave it).
--   Plan: docs/superpowers/DISCOVERY-c318-versionless-masters-2026-11-30.md
--
-- Read-only survey, 30 Nov 2026: 15 masters have no media_plan_versions row.
--   11 test rows from the X9 / X9.1 sequence tests (2-3 Aug 2026), no client:
--     291-301 (x9seq..., x91a..., x91b...)
--   3 real plans the planner re-made under a new MBA number minutes or days later:
--     10014158 penfold024  -> penfold026 (5 versions)
--     10015358 golf030     -> golf031    (2 versions)
--     10015866 bicau010    -> bicau011   (2 versions)
--   1 real plan with no twin, KEPT here until Luke decides (Q1 in the doc):
--     191 golf022 "TeeMates FY26 July" (completed, Jul 2025, $3,896)
--
-- What points at the 14 rows (all 35 public tables with mba_number or a master id):
--   myhours_links: penfold024, golf030, bicau010 (one row each, by text).
--   plan_working_drafts + plan_presence: bicau010 (FK, ON DELETE CASCADE).
--   Nothing else: no versions, billing, finance, Xero, KPI, creative, tasks
--   or time entries. The step-1 guard stops the run if that has changed.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Step 0. Before: expect 15 rows, the ids listed above.
-- ---------------------------------------------------------------------------
SELECT m.id, m.mba_number, m.mp_client_name, m.campaign_name, m.created_at
FROM public.media_plan_masters m
WHERE NOT EXISTS (SELECT 1 FROM public.media_plan_versions v WHERE v.master_id = m.id)
ORDER BY m.created_at;

-- ---------------------------------------------------------------------------
-- Step 1. Archive, then delete, the 14 (one transaction, guarded, runs once).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $$
DECLARE
  target_ids bigint[] := ARRAY[291,292,293,294,295,296,297,298,299,300,301,10014158,10015358,10015866];
  target_mbas text[];
  n int;
  archived int;
  deleted int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0134_deleted_records_archive') THEN
    RAISE EXCEPTION 'run db/migrations/0134_deleted_records_archive.sql first';
  END IF;
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = 'c318_versionless_masters') THEN
    RAISE NOTICE 'c318_versionless_masters already applied, no-op';
    RETURN;
  END IF;

  SELECT array_agg(lower(mba_number)) INTO target_mbas
  FROM public.media_plan_masters WHERE id = ANY(target_ids);
  IF coalesce(array_length(target_mbas, 1), 0) <> 14 THEN
    RAISE EXCEPTION 'expected 14 target masters, found %', coalesce(array_length(target_mbas, 1), 0);
  END IF;

  -- Still no version on any of them.
  SELECT count(*) INTO n FROM public.media_plan_versions WHERE master_id = ANY(target_ids);
  IF n <> 0 THEN RAISE EXCEPTION 'a target master now has % version(s), stop', n; END IF;

  -- Nothing new points at them (myhours_links is handled below; drafts and presence cascade).
  SELECT
      (SELECT count(*) FROM public.billing_revisions WHERE master_id = ANY(target_ids) OR lower(mba_number) = ANY(target_mbas))
    + (SELECT count(*) FROM public.creative_asset WHERE media_plan_master_id = ANY(target_ids) OR lower(mba_number) = ANY(target_mbas))
    + (SELECT count(*) FROM public.ingest_stages WHERE master_id = ANY(target_ids))
    + (SELECT count(*) FROM public.finance_billing_records WHERE lower(mba_number) = ANY(target_mbas))
    + (SELECT count(*) FROM public.xero_ar_invoices WHERE lower(mba_number) = ANY(target_mbas))
    + (SELECT count(*) FROM public.campaign_kpi WHERE lower(mba_number) = ANY(target_mbas))
    + (SELECT count(*) FROM public.mba_line_approvals WHERE lower(mba_number) = ANY(target_mbas))
    + (SELECT count(*) FROM public.line_item_panels WHERE lower(mba_number) = ANY(target_mbas))
    + (SELECT count(*) FROM public.tasks WHERE lower(mba_number) = ANY(target_mbas))
    + (SELECT count(*) FROM public.time_entries WHERE lower(mba_number) = ANY(target_mbas))
    + (SELECT count(*) FROM public.codex_projects WHERE lower(mba_number) = ANY(target_mbas))
    + (SELECT count(*) FROM public.client_notes WHERE lower(mba_number) = ANY(target_mbas))
    + (SELECT count(*) FROM public.ap_bill_line_matches WHERE lower(mba_number) = ANY(target_mbas))
    + (SELECT count(*) FROM public.ava_time_entry_proposals WHERE lower(mba_number) = ANY(target_mbas))
    + (SELECT count(*) FROM public.billing_partner_pack_items WHERE lower(mba_number) = ANY(target_mbas))
    + (SELECT count(*) FROM public.campaign_insights WHERE lower(mba_number) = ANY(target_mbas))
    + (SELECT count(*) FROM public.campaign_reads WHERE lower(mba_number) = ANY(target_mbas))
    + (SELECT count(*) FROM public.data_quality_items WHERE lower(mba_number) = ANY(target_mbas))
    + (SELECT count(*) FROM public.delivery_relabels WHERE lower(mba_number) = ANY(target_mbas))
    + (SELECT count(*) FROM public.finance_forecast_snapshot_lines WHERE lower(mba_number) = ANY(target_mbas))
    + (SELECT count(*) FROM public.finance_run_items WHERE lower(mba_number) = ANY(target_mbas))
    + (SELECT count(*) FROM public.pacing_scenarios WHERE lower(mba_number) = ANY(target_mbas))
    + (SELECT count(*) FROM public.planning_audiences WHERE lower(mba_number) = ANY(target_mbas))
    + (SELECT count(*) FROM public.report_runs WHERE lower(mba_number) = ANY(target_mbas))
    + (SELECT count(*) FROM public.spec_deadline_overrides WHERE lower(mba_number) = ANY(target_mbas))
    + (SELECT count(*) FROM public.true_up_actions WHERE lower(mba_number) = ANY(target_mbas))
    + (SELECT count(*) FROM public.true_up_invoice_links WHERE lower(mba_number) = ANY(target_mbas))
    INTO n;
  IF n <> 0 THEN RAISE EXCEPTION '% row(s) now reference a target master, stop and re-survey', n; END IF;

  -- Archive first (Luke, 1 Dec 2026): every row this step deletes, whole, into
  -- public.deleted_records_archive (migration 0134), in this same transaction.
  -- The masters, their My Hours links, and the rows the delete cascades to.
  INSERT INTO public.deleted_records_archive (batch_key, source_table, source_id, mba_number, reason, row_data)
  SELECT 'c318_versionless_masters', 'media_plan_masters', m.id::text, m.mba_number,
         'C-318: plan master with no version', to_jsonb(m)
  FROM public.media_plan_masters m WHERE m.id = ANY(target_ids);
  INSERT INTO public.deleted_records_archive (batch_key, source_table, source_id, mba_number, reason, row_data)
  SELECT 'c318_versionless_masters', 'myhours_links', l.id::text, l.mba_number,
         'C-318: My Hours link of a deleted master', to_jsonb(l)
  FROM public.myhours_links l WHERE lower(l.mba_number) = ANY(target_mbas);
  INSERT INTO public.deleted_records_archive (batch_key, source_table, source_id, mba_number, reason, row_data)
  SELECT 'c318_versionless_masters', 'plan_working_drafts', d.id::text, m.mba_number,
         'C-318: cascades from a deleted master', to_jsonb(d)
  FROM public.plan_working_drafts d JOIN public.media_plan_masters m ON m.id = d.master_id
  WHERE d.master_id = ANY(target_ids);
  INSERT INTO public.deleted_records_archive (batch_key, source_table, source_id, mba_number, reason, row_data)
  SELECT 'c318_versionless_masters', 'plan_presence', p.master_id::text || ':' || p.user_id, m.mba_number,
         'C-318: cascades from a deleted master', to_jsonb(p)
  FROM public.plan_presence p JOIN public.media_plan_masters m ON m.id = p.master_id
  WHERE p.master_id = ANY(target_ids);
  -- media_plan_versions and billing_revisions also cascade; both are 0 rows
  -- for these masters (checked above), so there is nothing to archive.
  SELECT count(*) INTO archived FROM public.deleted_records_archive WHERE batch_key = 'c318_versionless_masters';

  DELETE FROM public.myhours_links WHERE lower(mba_number) = ANY(target_mbas);
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n > 3 THEN RAISE EXCEPTION 'expected at most 3 myhours_links rows, deleted %', n; END IF;
  deleted := n;

  SELECT count(*) INTO n FROM public.plan_working_drafts WHERE master_id = ANY(target_ids);
  deleted := deleted + n;
  SELECT count(*) INTO n FROM public.plan_presence WHERE master_id = ANY(target_ids);
  deleted := deleted + n;

  DELETE FROM public.media_plan_masters WHERE id = ANY(target_ids);
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 14 THEN RAISE EXCEPTION 'expected to delete 14 masters, deleted %', n; END IF;
  deleted := deleted + n;

  IF archived <> deleted THEN
    RAISE EXCEPTION 'archived % rows but deleted %, stop', archived, deleted;
  END IF;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('c318_versionless_masters', 'C-318: removed 14 masters with no version (11 X9 test, 3 re-made plans), archived in deleted_records_archive; golf022 kept');
END $$;

-- ---------------------------------------------------------------------------
-- Step 2. After: expect 1 row (191 golf022), 0 rows left in myhours_links
--   for the three numbers, and the archived rows by table.
-- ---------------------------------------------------------------------------
SELECT m.id, m.mba_number, m.campaign_name
FROM public.media_plan_masters m
WHERE NOT EXISTS (SELECT 1 FROM public.media_plan_versions v WHERE v.master_id = m.id);

SELECT count(*) AS myhours_links_left
FROM public.myhours_links
WHERE lower(mba_number) IN ('penfold024', 'golf030', 'bicau010');

SELECT source_table, count(*) AS archived
FROM public.deleted_records_archive
WHERE batch_key = 'c318_versionless_masters'
GROUP BY source_table ORDER BY source_table;
