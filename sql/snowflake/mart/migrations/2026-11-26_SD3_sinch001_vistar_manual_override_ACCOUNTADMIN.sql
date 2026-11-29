-- =============================================================================
-- SD3: Sinch Vistar (Programmatic OOH, sinch001po1, po2, po3) delivery to
-- 8 Nov 2026 from the hand-supplied CSV, winning over the Vistar email feed.
-- Run as ACCOUNTADMIN in Snowsight, after SD1, top to bottom, away from the
-- nightly TSK_ROOT_DAILY_REFRESH run and the 08:30 Sydney partner-ingest cron.
-- =============================================================================
-- Why a view change: the Vistar feed range-replaces every Vistar row in its
-- date range on each send (it restates year to date), so rows loaded as
-- SOURCE 'Vistar' would be wiped by the next email. The rows go in as SOURCE
-- 'Vistar manual', which the feed never deletes, and VW_PACING_PARTNER_OOH
-- now prefers them: for an insertion order (IO) in a manual file, feed rows up
-- to that file's last day (8 Nov) count PLAYS only. After 8 Nov the feed
-- counts as before. The CSV has no plays column, so plays stay the feed's.
--
-- The view also feeds VW_PLATFORM_SPEND_LINE_MONTH and _DAY, so Finance
-- platform cost for these lines moves to the CSV numbers too.
--
-- Mapping (from the CSV's own LINE_ITEM_ID per IO):
--   QQazuPCLRo2MRIf_0IvlFA  Sinch - Campaign Current Customers            -> sinch001po1
--   5WlxO78aQY2Z7JF_DvqisA  Sinch - Small Format B2B Targeting            -> sinch001po2
--   xJ_2J9cxRgOQhBAv7USHZw  Sinch - Workplace Media                       -> sinch001po2
--   bQNGtD0VRMGhfUdyG4T5lw  Sinch - SME Business Owners - Large Format    -> sinch001po3
--   The last three were blank in PARTNER_LINE_MAP on 26 Oct, so none of their
--   delivery reached AssembledView. Step 2 fills them only where blank and
--   stops if any is mapped to another line.
--
-- What it loads: Daily delivery rows, IN_8_NOV_REPORT = True, PLATFORM =
-- Vistar, one row per day per IO (180 rows, 4 Aug to 8 Nov). SPEND (Vistar
-- revenue, the client cost the feed stores as AMOUNT_SPENT) and IMPRESSIONS,
-- rounded once per day per IO. 9 and 10 Nov (not in the 8 Nov report, 10 Nov
-- partial) are left to the feed.
--
-- Expected through the view, to 8 Nov:
--   sinch001po1  $15,091.92    585,801 imps
--   sinch001po2  $23,865.83  1,022,737 imps
--   sinch001po3  $13,635.20    316,713 imps
--   total        $52,592.95  1,925,251 imps; RESULTS = the feed's plays
--
-- Re-run safety: step 2 only fills blanks; step 3 deletes this file's manual
-- rows and writes them again; step 4 is CREATE OR REPLACE ... COPY GRANTS.
-- Undo: DELETE the 'Vistar manual' rows (step 3 filter). The view then reads
-- exactly as before, because no IO is covered.
-- =============================================================================

USE ROLE ACCOUNTADMIN;
USE WAREHOUSE AV_APP_WH;
USE SCHEMA ASSEMBLEDVIEW.RAW;   -- step 2 makes a temporary table and needs a current schema

-- ----- 1. Backups -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ASSEMBLEDVIEW.RAW.PARTNER_LINE_MAP_BAK_20261126
  CLONE ASSEMBLEDVIEW.RAW.PARTNER_LINE_MAP;
CREATE TABLE IF NOT EXISTS ASSEMBLEDVIEW.MART.BKP_PACING_FACT_PROGOOH_20261126 AS
  SELECT * FROM ASSEMBLEDVIEW.MART.PACING_FACT WHERE channel = 'Programmatic - OOH';

-- ----- 2. Map the IOs (fills blanks only, guarded) ----------------------------
EXECUTE IMMEDIATE $$
DECLARE
  clash INTEGER;
  unresolved INTEGER;
  map_clash EXCEPTION (-20011, 'SD3: a Sinch IO is mapped to a different line. Stop and send Claude SD0 f.');
  map_missing EXCEPTION (-20012, 'SD3: a Sinch IO still does not resolve to its line (inactive map row?). Rolled back.');
BEGIN
  CREATE OR REPLACE TEMPORARY TABLE sd3_io (io VARCHAR, io_name VARCHAR, line VARCHAR) AS
  SELECT * FROM VALUES
    ('QQazuPCLRo2MRIf_0IvlFA', 'Sinch - Campaign Current Customers', 'sinch001po1'),
    ('5WlxO78aQY2Z7JF_DvqisA', 'Sinch - Small Format B2B Targeting', 'sinch001po2'),
    ('xJ_2J9cxRgOQhBAv7USHZw', 'Sinch - Workplace Media', 'sinch001po2'),
    ('bQNGtD0VRMGhfUdyG4T5lw', 'Sinch - SME Business Owners - Large Format', 'sinch001po3');

  SELECT COUNT(*) INTO :clash
  FROM ASSEMBLEDVIEW.RAW.PARTNER_LINE_MAP t JOIN sd3_io s
    ON t.source_slug = 'vistar' AND LOWER(TRIM(t.partner_insertion_order_id)) = LOWER(s.io)
  WHERE t.is_active AND NULLIF(TRIM(t.av_line_item_id), '') IS NOT NULL
    AND LOWER(TRIM(t.av_line_item_id)) <> s.line;
  IF (clash > 0) THEN RAISE map_clash; END IF;

  BEGIN TRANSACTION;

  MERGE INTO ASSEMBLEDVIEW.RAW.PARTNER_LINE_MAP t
  USING sd3_io s
    ON t.source_slug = 'vistar' AND LOWER(TRIM(t.partner_insertion_order_id)) = LOWER(s.io)
  WHEN MATCHED AND NULLIF(TRIM(t.av_line_item_id), '') IS NULL THEN UPDATE SET
    t.av_line_item_id = s.line,
    t.notes = COALESCE(t.notes || ' | ', '') || 'SD3 2026-11-26 mapped from Sinch CSV',
    t.updated_at = CURRENT_TIMESTAMP()
  WHEN NOT MATCHED THEN INSERT
    (source_slug, partner_campaign_id, partner_campaign_name, av_line_item_id, is_active,
     notes, partner_insertion_order_id, partner_insertion_order_name)
  VALUES ('vistar', NULL, NULL, s.line, TRUE, 'SD3 2026-11-26 mapped from Sinch CSV', s.io, s.io_name);

  -- the view's own io_map must now resolve each IO to its line
  SELECT COUNT(*) INTO :unresolved
  FROM sd3_io s
  LEFT JOIN (
    SELECT LOWER(TRIM(partner_insertion_order_id)) AS io_key,
           MAX(NULLIF(TRIM(av_line_item_id), '')) AS line
    FROM ASSEMBLEDVIEW.RAW.PARTNER_LINE_MAP
    WHERE source_slug = 'vistar' AND is_active
    GROUP BY 1
  ) m ON m.io_key = LOWER(s.io)
  WHERE LOWER(m.line) IS DISTINCT FROM s.line;
  IF (unresolved > 0) THEN ROLLBACK; RAISE map_missing; END IF;

  COMMIT;
  RETURN 'SD3 step 2 OK: 4 IOs resolve';
EXCEPTION
  WHEN OTHER THEN
    ROLLBACK;
    RAISE;
END;
$$;

-- ----- 3. Load the manual rows ------------------------------------------------
-- (Nothing reads SOURCE 'Vistar manual' until step 4, so this step alone
-- changes nothing in AssembledView.)
EXECUTE IMMEDIATE $$
DECLARE
  staged INTEGER;
  loaded INTEGER;
  bad_load EXCEPTION (-20013, 'SD3: RAW.SINCH001_VISTAR_20261108 is not 180 rows. Run SD1 and check it.');
  bad_count EXCEPTION (-20014, 'SD3: loaded row count is not 180. Rolled back.');
BEGIN
  SELECT COUNT(*) INTO :staged FROM ASSEMBLEDVIEW.RAW.SINCH001_VISTAR_20261108;
  IF (staged <> 180) THEN RAISE bad_load; END IF;

  BEGIN TRANSACTION;

  DELETE FROM ASSEMBLEDVIEW.RAW.PARTNER_DELIVERY_DAILY
  WHERE source = 'Vistar manual'
    AND source_file = 'manual/sinch001_campaign_data_to_8_nov_2026.csv';

  INSERT INTO ASSEMBLEDVIEW.RAW.PARTNER_DELIVERY_DAILY
    (SOURCE, REPORT_DATE, PARTNER_CAMPAIGN_NAME, PARTNER_LINE_ITEM_NAME, AV_LINE_ITEM_ID,
     IMPRESSIONS, AMOUNT_SPENT, PLAYS, SOURCE_FILE,
     PARTNER_INSERTION_ORDER_ID, PARTNER_INSERTION_ORDER_NAME)
  SELECT 'Vistar manual', report_date,
         partner_insertion_order_name, partner_insertion_order_name,
         NULL,                                   -- line comes from PARTNER_LINE_MAP, same key as the feed
         impressions, amount_spent,
         NULL,                                   -- no plays in the CSV, the view keeps the feed's
         'manual/sinch001_campaign_data_to_8_nov_2026.csv',
         partner_insertion_order_id, partner_insertion_order_name
  FROM ASSEMBLEDVIEW.RAW.SINCH001_VISTAR_20261108;

  SELECT COUNT(*) INTO :loaded FROM ASSEMBLEDVIEW.RAW.PARTNER_DELIVERY_DAILY
  WHERE source = 'Vistar manual'
    AND source_file = 'manual/sinch001_campaign_data_to_8_nov_2026.csv';
  IF (loaded <> 180) THEN ROLLBACK; RAISE bad_count; END IF;

  COMMIT;
  RETURN 'SD3 step 3 OK: ' || loaded || ' manual rows';
EXCEPTION
  WHEN OTHER THEN
    ROLLBACK;
    RAISE;
END;
$$;

-- Before step 4, save the live view so it can be put back exactly:
CREATE TABLE IF NOT EXISTS ASSEMBLEDVIEW.MART.BKP_VW_PACING_PARTNER_OOH_DDL_20261126 AS
  SELECT GET_DDL('VIEW', 'ASSEMBLEDVIEW.MART.VW_PACING_PARTNER_OOH', TRUE) AS ddl, CURRENT_TIMESTAMP() AS saved_at;

-- ----- 4. View: manual rows win (same text as the repo capture) -------------
-- sql/snowflake/mart/views/vw_pacing_partner_ooh.sql
CREATE OR REPLACE VIEW ASSEMBLEDVIEW.MART.VW_PACING_PARTNER_OOH COPY GRANTS (
  CHANNEL, DATE_DAY, LINE_ITEM_NAME, LINE_ITEM_ID, ENTITY_NAME, ENTITY_ID, CAMPAIGN_NAME,
  AMOUNT_SPENT, IMPRESSIONS, CLICKS, RESULTS, VIDEO_3S_VIEWS, MAX_FIVETRAN_SYNCED_AT
) AS
WITH manual_cover AS (
  -- each IO in a manual file is covered up to that file's last day
  SELECT io_key, MAX(file_to) AS cover_to
  FROM (
    SELECT LOWER(TRIM(PARTNER_INSERTION_ORDER_ID)) AS io_key,
           MAX(REPORT_DATE) OVER (PARTITION BY SOURCE_FILE) AS file_to
    FROM ASSEMBLEDVIEW.RAW.PARTNER_DELIVERY_DAILY
    WHERE SOURCE = 'Vistar manual'
  )
  GROUP BY 1
),
io_map AS (
  -- collapsed: Snowflake does not enforce the map's key
  SELECT LOWER(TRIM(PARTNER_INSERTION_ORDER_ID)) AS io_key,
         MAX(NULLIF(TRIM(AV_LINE_ITEM_ID), '')) AS AV_LINE_ITEM_ID
  FROM ASSEMBLEDVIEW.RAW.PARTNER_LINE_MAP
  WHERE SOURCE_SLUG = 'vistar' AND IS_ACTIVE
    AND NULLIF(TRIM(PARTNER_INSERTION_ORDER_ID), '') IS NOT NULL
  GROUP BY 1
),
src AS (
  SELECT d.REPORT_DATE,
         LOWER(TRIM(d.PARTNER_INSERTION_ORDER_ID)) AS io_key,
         d.PARTNER_INSERTION_ORDER_NAME,
         IFF(c.io_key IS NULL, d.AMOUNT_SPENT, 0) AS AMOUNT_SPENT,
         IFF(c.io_key IS NULL, d.IMPRESSIONS, 0) AS IMPRESSIONS,
         d.PLAYS, d.LOADED_AT,
         LOWER(REGEXP_SUBSTR(d.AV_LINE_ITEM_ID, '[A-Za-z]{3,}[0-9]{3}P[VO][0-9]+', 1, 1, 'i')) AS file_code,
         LOWER(TRIM(COALESCE(
           REGEXP_SUBSTR(d.AV_LINE_ITEM_ID, '[A-Za-z]{3,}[0-9]{3}P[VO][0-9]+', 1, 1, 'i'),
           m.AV_LINE_ITEM_ID
         ))) AS resolved_line_item_id
  FROM ASSEMBLEDVIEW.RAW.PARTNER_DELIVERY_DAILY d
  LEFT JOIN io_map m ON m.io_key = LOWER(TRIM(d.PARTNER_INSERTION_ORDER_ID))
  LEFT JOIN manual_cover c
    ON d.SOURCE = 'Vistar'
   AND c.io_key = LOWER(TRIM(d.PARTNER_INSERTION_ORDER_ID))
   AND d.REPORT_DATE <= c.cover_to
  WHERE d.SOURCE IN ('Vistar', 'Vistar manual')
    AND NULLIF(TRIM(d.PARTNER_INSERTION_ORDER_ID), '') IS NOT NULL
)
SELECT
  'Programmatic - OOH'                    AS CHANNEL,
  REPORT_DATE                             AS DATE_DAY,
  MAX(PARTNER_INSERTION_ORDER_NAME)       AS LINE_ITEM_NAME,
  resolved_line_item_id                   AS LINE_ITEM_ID,
  MAX(PARTNER_INSERTION_ORDER_NAME)       AS ENTITY_NAME,
  -- IO id. A row whose Contract Number carries a plan code gets io:code so it can
  -- never share a PACING_FACT key with the IO's mapped rows on another line.
  io_key || IFF(file_code IS NULL, '', ':' || file_code) AS ENTITY_ID,
  MAX(PARTNER_INSERTION_ORDER_NAME)       AS CAMPAIGN_NAME,
  SUM(AMOUNT_SPENT)                       AS AMOUNT_SPENT,      -- Vistar Revenue = client cost
  ROUND(SUM(IMPRESSIONS))                 AS IMPRESSIONS,
  0                                       AS CLICKS,
  SUM(PLAYS)                              AS RESULTS,           -- plays ride in RESULTS on this channel
  0                                       AS VIDEO_3S_VIEWS,
  MAX(LOADED_AT)                          AS MAX_FIVETRAN_SYNCED_AT
FROM src
WHERE resolved_line_item_id IS NOT NULL
GROUP BY REPORT_DATE, resolved_line_item_id, io_key || IFF(file_code IS NULL, '', ':' || file_code);

-- ----- 5. Check the view (expect the header numbers; plays = SD0 g) ---------
SELECT line_item_id, COUNT(*) AS n, MIN(date_day), MAX(date_day),
       ROUND(SUM(amount_spent), 2) AS spend, SUM(impressions) AS imps, SUM(results) AS plays
FROM ASSEMBLEDVIEW.MART.VW_PACING_PARTNER_OOH
WHERE line_item_id LIKE 'sinch001po%' AND date_day <= '2026-11-08'
GROUP BY 1 ORDER BY 1;

-- Other advertisers unchanged (compare with the same query run before step 4,
-- or with BKP_PACING_FACT_PROGOOH_20261126 after the refresh):
SELECT line_item_id, ROUND(SUM(amount_spent), 2) AS spend, SUM(impressions) AS imps
FROM ASSEMBLEDVIEW.MART.VW_PACING_PARTNER_OOH
WHERE line_item_id NOT LIKE 'sinch001%'
GROUP BY 1 ORDER BY 1;

-- ----- 6. Into PACING_FACT ------------------------------------------------------
-- The nightly TSK_REFRESH_PACING_FACT reads this view in full (no date window),
-- so it lands tonight. To land it now, run the graph once (same as nightly):
-- EXECUTE TASK ASSEMBLEDVIEW.MART.TSK_ROOT_DAILY_REFRESH;
-- Then (expect the step 5 numbers):
-- SELECT line_item_id, COUNT(*), ROUND(SUM(amount_spent), 2), SUM(impressions), SUM(results)
-- FROM ASSEMBLEDVIEW.MART.PACING_FACT
-- WHERE channel = 'Programmatic - OOH' AND line_item_id LIKE 'sinch001po%' AND date_day <= '2026-11-08'
-- GROUP BY 1 ORDER BY 1;
