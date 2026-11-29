-- =============================================================================
-- SD2: Sinch Quantcast delivery (sinch001pd1, pd2, pv1, pv2) to 8 Nov 2026
-- into MART.CM360_MANUAL_ROWS, the SQ1 path for partners that ran without
-- CM360 tags, then straight into MART.PACING_FACT.
-- Run as ACCOUNTADMIN in Snowsight, after SD1, top to bottom, away from the
-- nightly TSK_ROOT_DAILY_REFRESH run.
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
--   filter in SD1 and re-run SD1 and SD2.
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
-- 448 rows, 12 to 27 Oct) AND the CM360 (Fivetran) delivery on them up to 8 Nov
-- in PACING_FACT (Luke, 26 Nov: the CSV replaces old data to 8 Nov, newer data
-- stays). CM360 rows from 9 Nov are untouched. The nightly task only rewrites
-- the last 14 days, so it never puts the old CM360 days back.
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
-- Replaces ALL Sinch Quantcast delivery up to 8 Nov (CM360 and the SQ1 manual
-- rows) with the CSV. CM360 from 9 Nov stays. PACING_FACT is written from the
-- manual table directly, not from VW_PACING_CM360, because the view would add
-- the raw CM360 rows on the same placement and day back in.
EXECUTE IMMEDIATE $$
DECLARE
  staged INTEGER;
  loaded INTEGER;
  fact_rows INTEGER;
  bad_load EXCEPTION (-20001, 'SD2: RAW.SINCH001_QUANTCAST_20261108 is not 1,575 rows. Run SD1 and check it.');
  bad_count EXCEPTION (-20003, 'SD2: row count is not 1,575. Rolled back.');
BEGIN
  SELECT COUNT(*) INTO :staged FROM ASSEMBLEDVIEW.RAW.SINCH001_QUANTCAST_20261108;
  IF (staged <> 1575) THEN RAISE bad_load; END IF;

  BEGIN TRANSACTION;

  DELETE FROM ASSEMBLEDVIEW.MART.CM360_MANUAL_ROWS
  WHERE LOWER(TRIM(REGEXP_SUBSTR(placement, '[^-]+$'))) IN
        ('sinch001pd1', 'sinch001pd2', 'sinch001pv1', 'sinch001pv2');

  INSERT INTO ASSEMBLEDVIEW.MART.CM360_MANUAL_ROWS
    (DATE, PLACEMENT, CAMPAIGN, CREATIVE, CREATIVE_PIXEL_SIZE, ADVERTISER,
     IMPRESSIONS, CLICKS, VIDEO_COMPLETIONS, TOTAL_CONVERSIONS, SOURCE_NOTE)
  SELECT date, placement, campaign, placement, creative_pixel_size, 'Sinch',
         impressions, clicks, video_completions, NULL,
         IFF(is_estimated, 'manual_sinch001_20261108_est', 'manual_sinch001_20261108')
  FROM ASSEMBLEDVIEW.RAW.SINCH001_QUANTCAST_20261108;   -- SD1: paid ad sets only, VA left out

  SELECT COUNT(*) INTO :loaded FROM ASSEMBLEDVIEW.MART.CM360_MANUAL_ROWS
  WHERE source_note LIKE 'manual_sinch001_20261108%';
  IF (loaded <> 1575) THEN ROLLBACK; RAISE bad_count; END IF;

  -- Every CM360 fact row on these four lines up to 8 Nov goes (raw and manual).
  DELETE FROM ASSEMBLEDVIEW.MART.PACING_FACT
  WHERE channel = 'Ad Serving - CM360'
    AND date_day <= '2026-11-08'
    AND (LOWER(TRIM(line_item_id)) IN ('sinch001pd1', 'sinch001pd2', 'sinch001pv1', 'sinch001pv2')
         OR LOWER(TRIM(REGEXP_SUBSTR(platform_line_item_id, '[^-]+$'))) IN
            ('sinch001pd1', 'sinch001pd2', 'sinch001pv1', 'sinch001pv2'));

  -- The CSV rows, in VW_PACING_CM360's shape, relabelled like the task
  -- (map held to one active row per key, B29 label_map_one, C-180).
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
  )
  SELECT 'Ad Serving - CM360', m.date, LOWER(TRIM(m.placement)),
         COALESCE(l.line_item_id, LOWER(TRIM(COALESCE(NULLIF(REGEXP_SUBSTR(m.placement, '[^-]+$'), ''), m.placement)))),
         COALESCE(l.line_item_name, m.placement),
         m.placement, LOWER(TRIM(m.placement)), m.campaign,
         0, m.impressions, m.clicks, m.total_conversions, m.video_completions,
         m.loaded_at::TIMESTAMP_NTZ, CURRENT_TIMESTAMP()
  FROM ASSEMBLEDVIEW.MART.CM360_MANUAL_ROWS m
  LEFT JOIN label_map_one l
    ON LOWER(TRIM(l.channel)) = 'ad serving - cm360'
   AND LOWER(TRIM(l.platform_line_item_id)) = LOWER(TRIM(m.placement))
  WHERE m.source_note LIKE 'manual_sinch001_20261108%';

  SELECT COUNT(*) INTO :fact_rows FROM ASSEMBLEDVIEW.MART.PACING_FACT
  WHERE channel = 'Ad Serving - CM360' AND date_day <= '2026-11-08'
    AND LOWER(TRIM(line_item_id)) IN ('sinch001pd1', 'sinch001pd2', 'sinch001pv1', 'sinch001pv2');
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

-- b) PACING_FACT by line to 8 Nov (same numbers as a); CM360 from 9 Nov on is extra
SELECT LOWER(line_item_id) AS line, COUNT(*) AS n, MIN(date_day), MAX(date_day),
       SUM(impressions) AS imps, SUM(clicks) AS clicks, SUM(video_3s_views) AS completions
FROM ASSEMBLEDVIEW.MART.PACING_FACT
WHERE channel = 'Ad Serving - CM360' AND LOWER(line_item_id) LIKE 'sinch001p%'
  AND date_day <= '2026-11-08'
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
-- To load without the 28 estimated PV2 days: add WHERE NOT is_estimated to the
-- INSERT, change 1575 to 1547 (three places), re-run section 2.
