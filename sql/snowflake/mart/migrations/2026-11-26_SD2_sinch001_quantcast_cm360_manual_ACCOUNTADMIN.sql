-- =============================================================================
-- SD2: Sinch Quantcast delivery (sinch001pd1, pd2, pv1, pv2) to 8 Nov 2026
-- into MART.CM360_MANUAL_ROWS, the SQ1 path for partners that ran without
-- CM360 tags, then straight into MART.PACING_FACT.
-- Run as ACCOUNTADMIN in Snowsight, after SD1, top to bottom, away from the
-- nightly TSK_ROOT_DAILY_REFRESH run. Not run by Claude.
-- =============================================================================
-- Why the PACING_FACT step: TSK_REFRESH_PACING_FACT reads VW_PACING_CM360 for
-- the last 14 days only. Every row here is older (22 Jul to 8 Nov), so the
-- nightly task would never pick it up. The task's stale-row delete also only
-- looks at those 14 days, so these rows stay once written.
--
-- What it loads (from the staged CSV)
--   Daily delivery rows, IN_8_NOV_REPORT = True, PLATFORM = Quantcast, the
--   paid ad sets only: "| VA" (value add) ad sets are left out. They carry no
--   spend and roughly double each line (PD1 paid 1,132,514 imps = 99% of its
--   1,142,857 goal; with VA 2,244,491). To include them, delete the
--   AD_SET_OR_INSERTION_ORDER line in the INSERT and re-run.
--   One row per day per creative. PLACEMENT = CREATIVE_NAME, which ends in the
--   plan line id, so VW_PACING_CM360 keys it to the line (regex '[^-]+$').
--   VIDEO_COMPLETIONS = COMPLETED_VIEWS_REPORTING (actual plus estimated).
--   The 28 PV2 "OLV | Sep-Nov" days (12 Oct to 8 Nov) that Quantcast did not
--   report are estimated (impressions x PV1 completion rate 0.3841) and carry
--   SOURCE_NOTE manual_sinch001_20261108_est, so they can be dropped alone.
--   TOTAL_CONVERSIONS is NULL: Quantcast RESULTS is not conversions (PD1 has
--   246,543 on 1.13M impressions).
--   Spend is not loaded. The CM360 path has no spend; Quantcast spend in the
--   app stays modelled from plan rate (derive_spend_from_plan, INVARIANTS).
--
-- It replaces every earlier manual row on these four lines (SQ1 'manual_quantcast_20261028',
-- 448 rows, 12 to 27 Oct), which this file covers, and their PACING_FACT rows.
--
-- Expected (worked from the CSV):
--   CM360_MANUAL_ROWS 1,575 rows (1,547 + 28 _est), 22 Jul to 8 Nov
--     sinch001pd1  984 rows  1,132,514 imps    98 clicks          0 completions
--     sinch001pd2  460 rows  4,218,689 imps   819 clicks          0 completions
--     sinch001pv1   97 rows    930,347 imps    97 clicks    621,423 completions
--     sinch001pv2   34 rows  1,552,338 imps     4 clicks    618,297 completions
--     total      1,575 rows 7,833,888 imps 1,018 clicks  1,239,720 completions
--   (PV2 completions: 37,847 reported + 580,450 estimated.)
--   PACING_FACT 'Ad Serving - CM360': the same 1,575 rows and totals.
--
-- Re-run safety: the block deletes every Sinch manual row and its PACING_FACT
-- rows and writes them again, in one transaction. Running it twice is safe.
-- =============================================================================

USE ROLE ACCOUNTADMIN;
USE WAREHOUSE AV_APP_WH;

-- ----- 1. Backups (CREATE IF NOT EXISTS: a re-run keeps the first copy) -------
CREATE TABLE IF NOT EXISTS ASSEMBLEDVIEW.MART.CM360_MANUAL_ROWS_BAK_20261126
  CLONE ASSEMBLEDVIEW.MART.CM360_MANUAL_ROWS;
CREATE TABLE IF NOT EXISTS ASSEMBLEDVIEW.MART.BKP_PACING_FACT_CM360_20261126 AS
  SELECT * FROM ASSEMBLEDVIEW.MART.PACING_FACT WHERE channel = 'Ad Serving - CM360';

-- ----- 2. Load (one transaction, guarded) -------------------------------------
EXECUTE IMMEDIATE $$
DECLARE
  staged INTEGER;
  in_raw INTEGER;
  loaded INTEGER;
  fact_rows INTEGER;
  bad_load EXCEPTION (-20001, 'SD2: staging table is not the 17,594-row Sinch file. Run SD1 and check it.');
  raw_overlap EXCEPTION (-20002, 'SD2: CM_360_PACING already has delivery on a Sinch Quantcast line. Stop and send Claude SD0 c.');
  bad_count EXCEPTION (-20003, 'SD2: loaded row count is not 1,575. Rolled back.');
BEGIN
  SELECT COUNT(*) INTO :staged FROM ASSEMBLEDVIEW.RAW.SINCH001_DELIVERY_20261108;
  IF (staged <> 17594) THEN RAISE bad_load; END IF;

  SELECT COUNT(*) INTO :in_raw
  FROM ASSEMBLEDVIEW.DOUBLE_CLICK_CAMPAIGN_MANAGER.CM_360_PACING
  WHERE LOWER(TRIM(REGEXP_SUBSTR(placement, '[^-]+$'))) IN
        ('sinch001pd1', 'sinch001pd2', 'sinch001pv1', 'sinch001pv2');
  IF (in_raw > 0) THEN RAISE raw_overlap; END IF;

  -- PACING_FACT keys of every Sinch Quantcast manual placement, old and new.
  -- Before BEGIN: DDL inside a transaction would commit it.
  CREATE OR REPLACE TEMPORARY TABLE sd2_keys AS
  SELECT DISTINCT LOWER(TRIM(placement)) AS pid
  FROM ASSEMBLEDVIEW.MART.CM360_MANUAL_ROWS
  WHERE LOWER(TRIM(REGEXP_SUBSTR(placement, '[^-]+$'))) IN
        ('sinch001pd1', 'sinch001pd2', 'sinch001pv1', 'sinch001pv2')
  UNION
  SELECT DISTINCT LOWER(TRIM(creative_name))
  FROM ASSEMBLEDVIEW.RAW.SINCH001_DELIVERY_20261108
  WHERE platform = 'Quantcast';

  BEGIN TRANSACTION;

  DELETE FROM ASSEMBLEDVIEW.MART.CM360_MANUAL_ROWS
  WHERE LOWER(TRIM(REGEXP_SUBSTR(placement, '[^-]+$'))) IN
        ('sinch001pd1', 'sinch001pd2', 'sinch001pv1', 'sinch001pv2');

  INSERT INTO ASSEMBLEDVIEW.MART.CM360_MANUAL_ROWS
    (DATE, PLACEMENT, CAMPAIGN, CREATIVE, CREATIVE_PIXEL_SIZE, ADVERTISER,
     IMPRESSIONS, CLICKS, VIDEO_COMPLETIONS, TOTAL_CONVERSIONS, SOURCE_NOTE)
  SELECT s.date::DATE,
         TRIM(s.creative_name),
         MAX(s.platform_campaign_name),
         TRIM(s.creative_name),
         MAX(s.creative_size),
         'Sinch',
         ROUND(SUM(s.impressions::FLOAT)),
         ROUND(SUM(COALESCE(s.clicks::FLOAT, 0))),
         ROUND(SUM(COALESCE(s.completed_views_reporting::FLOAT, 0))),
         NULL,
         IFF(s.is_estimated = 'True', 'manual_sinch001_20261108_est', 'manual_sinch001_20261108')
  FROM ASSEMBLEDVIEW.RAW.SINCH001_DELIVERY_20261108 s
  WHERE s.record_type = 'Daily delivery'
    AND s.in_8_nov_report = 'True'
    AND s.platform = 'Quantcast'
    AND s.ad_set_or_insertion_order NOT LIKE '%| VA'   -- value add left out (header)
  GROUP BY s.date::DATE, TRIM(s.creative_name), s.is_estimated;

  SELECT COUNT(*) INTO :loaded FROM ASSEMBLEDVIEW.MART.CM360_MANUAL_ROWS
  WHERE source_note LIKE 'manual_sinch001_20261108%';
  IF (loaded <> 1575) THEN ROLLBACK; RAISE bad_count; END IF;

  -- PACING_FACT: drop the Sinch manual keys, write them again from the view.
  DELETE FROM ASSEMBLEDVIEW.MART.PACING_FACT
  WHERE channel = 'Ad Serving - CM360'
    AND LOWER(TRIM(platform_line_item_id)) IN (SELECT pid FROM sd2_keys);

  -- Same keyed / relabel / deduped shape as TSK_REFRESH_PACING_FACT (PF1),
  -- with the map held to one active row per key (B29 label_map_one, C-180).
  INSERT INTO ASSEMBLEDVIEW.MART.PACING_FACT (
    channel, date_day, platform_line_item_id, line_item_id, line_item_name,
    entity_name, entity_id, campaign_name,
    amount_spent, impressions, clicks, results, video_3s_views,
    max_fivetran_synced_at, updated_at)
  WITH label_map_one AS (
    SELECT channel, platform_line_item_id, line_item_id, line_item_name
    FROM ASSEMBLEDVIEW.MART.LINE_ITEM_LABEL_MAP
    WHERE is_active = TRUE
    QUALIFY ROW_NUMBER() OVER (
      PARTITION BY LOWER(TRIM(channel)), LOWER(TRIM(platform_line_item_id))
      ORDER BY updated_at DESC NULLS LAST, created_at DESC NULLS LAST,
               LOWER(TRIM(line_item_id)) DESC NULLS LAST
    ) = 1
  ),
  keyed AS (
    SELECT v.*, LOWER(TRIM(v.entity_id::STRING)) AS platform_line_item_id
    FROM ASSEMBLEDVIEW.MART.VW_PACING_CM360 v
    WHERE LOWER(TRIM(v.entity_id::STRING)) IN (SELECT pid FROM sd2_keys)
  ),
  relabel AS (
    SELECT k.*,
           COALESCE(m.line_item_id, k.line_item_id) AS final_line_item_id,
           COALESCE(m.line_item_name, k.line_item_name) AS final_line_item_name
    FROM keyed k
    LEFT JOIN label_map_one m
      ON LOWER(TRIM(m.channel)) = LOWER(TRIM(k.channel))
     AND LOWER(TRIM(m.platform_line_item_id)) = k.platform_line_item_id
  )
  SELECT channel, date_day, platform_line_item_id,
         MAX(final_line_item_id), MAX(final_line_item_name),
         MAX(entity_name), MAX(entity_id), MAX(campaign_name),
         SUM(amount_spent), SUM(impressions), SUM(clicks), SUM(results), SUM(video_3s_views),
         MAX(max_fivetran_synced_at::TIMESTAMP_NTZ), CURRENT_TIMESTAMP()
  FROM relabel
  GROUP BY channel, date_day, platform_line_item_id;

  SELECT COUNT(*) INTO :fact_rows FROM ASSEMBLEDVIEW.MART.PACING_FACT
  WHERE channel = 'Ad Serving - CM360'
    AND LOWER(TRIM(platform_line_item_id)) IN (SELECT pid FROM sd2_keys);
  IF (fact_rows <> 1575) THEN ROLLBACK; RAISE bad_count; END IF;

  COMMIT;
  RETURN 'SD2 OK: ' || loaded || ' manual rows, ' || fact_rows || ' PACING_FACT rows';
EXCEPTION
  WHEN OTHER THEN
    ROLLBACK;
    RAISE;
END;
$$;

-- ----- 3. After (expect the header numbers) ----------------------------------
-- a) manual rows by line
SELECT LOWER(TRIM(REGEXP_SUBSTR(placement, '[^-]+$'))) AS line, COUNT(*) AS n,
       MIN(date), MAX(date), SUM(impressions) AS imps, SUM(clicks) AS clicks,
       SUM(video_completions) AS completions
FROM ASSEMBLEDVIEW.MART.CM360_MANUAL_ROWS
WHERE source_note LIKE 'manual_sinch001_20261108%'
GROUP BY 1 ORDER BY 1;

-- b) PACING_FACT by line (same numbers as a)
SELECT LOWER(line_item_id) AS line, COUNT(*) AS n, MIN(date_day), MAX(date_day),
       SUM(impressions) AS imps, SUM(clicks) AS clicks, SUM(video_3s_views) AS completions
FROM ASSEMBLEDVIEW.MART.PACING_FACT
WHERE channel = 'Ad Serving - CM360' AND LOWER(line_item_id) LIKE 'sinch001p%'
GROUP BY 1 ORDER BY 1;

-- c) no other CM360 manual rows changed (compare with SD0 a; only Sinch moved)
SELECT source_note, COUNT(*) FROM ASSEMBLEDVIEW.MART.CM360_MANUAL_ROWS GROUP BY 1 ORDER BY 1;

-- ----- Undo (only if needed) --------------------------------------------------
-- BEGIN;
-- DELETE FROM ASSEMBLEDVIEW.MART.CM360_MANUAL_ROWS;
-- INSERT INTO ASSEMBLEDVIEW.MART.CM360_MANUAL_ROWS SELECT * FROM ASSEMBLEDVIEW.MART.CM360_MANUAL_ROWS_BAK_20261126;
-- DELETE FROM ASSEMBLEDVIEW.MART.PACING_FACT WHERE channel = 'Ad Serving - CM360';
-- INSERT INTO ASSEMBLEDVIEW.MART.PACING_FACT SELECT * FROM ASSEMBLEDVIEW.MART.BKP_PACING_FACT_CM360_20261126;
-- COMMIT;
-- (Undo puts back the whole CM360 channel as it was at the backup. Run it the
-- same day, before the nightly refresh adds new days.)
-- To load without the 28 estimated PV2 days: add AND s.is_estimated = 'False'
-- to the INSERT's WHERE, change 1575 to 1547 (two places), re-run section 2.
