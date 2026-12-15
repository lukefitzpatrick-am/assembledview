-- PH3-1: Channel Factory rows with no plan code reach pacing as unmatched (Q455, Luke 15 Dec 2026).
-- Run in Snowsight as ACCOUNTADMIN, one step at a time, top to bottom.
--
-- Today VW_PACING_PARTNER_FILE drops a Channel Factory row whose file has no plan code
-- (AV_LINE_ITEM_ID null), so it never reaches PACING_FACT and cannot be relabelled.
-- Your check on 15 Dec: 157 such rows, 9 names, 1.84M impressions since 12 Jan. Three are
-- live now (Squealing Pig CF12, CF13, CF14, from 9 Dec).
--
-- After this change those rows come through with no plan line. They show on
-- Data quality > Sources and in the Relabel tab, where a relabel attaches them to a line.
-- Coded rows are untouched: same keys, same numbers.
--
-- Why the key changes for uncoded rows only: Channel Factory reuses short line names
-- (cf12_at1_p25-64 appears on two different orders). An uncoded row's key is the line name
-- plus the campaign name, so it can never merge with a coded row of the same name, and a
-- relabel moves only that order's rows.
--
-- Undo: step U at the bottom. The next 06:30 (or 07:25) refresh then deletes the
-- uncoded rows from PACING_FACT by itself (the task's stale-key delete).

USE ROLE ACCOUNTADMIN;
USE SCHEMA ASSEMBLEDVIEW.MART;

-- STEP 1 (read only). Save this output somewhere first: it is the live view you are replacing.
SELECT GET_DDL('VIEW', 'ASSEMBLEDVIEW.MART.VW_PACING_PARTNER_FILE');

-- STEP 2 (read only). Before: rows and impressions in the view. Note the numbers.
SELECT COUNT(*) AS rows_, SUM(IMPRESSIONS) AS imps, COUNT_IF(LINE_ITEM_ID IS NULL) AS uncoded_rows
FROM ASSEMBLEDVIEW.MART.VW_PACING_PARTNER_FILE;

-- STEP 3 (the change).
CREATE OR REPLACE VIEW ASSEMBLEDVIEW.MART.VW_PACING_PARTNER_FILE COPY GRANTS (
  CHANNEL, DATE_DAY, LINE_ITEM_NAME, LINE_ITEM_ID, ENTITY_NAME, ENTITY_ID, CAMPAIGN_NAME,
  AMOUNT_SPENT, IMPRESSIONS, CLICKS, RESULTS, VIDEO_3S_VIEWS, MAX_FIVETRAN_SYNCED_AT
) AS
SELECT
  'Programmatic - Video'                   AS CHANNEL,
  d.REPORT_DATE                            AS DATE_DAY,
  MAX(d.PARTNER_LINE_ITEM_NAME)            AS LINE_ITEM_NAME,
  LOWER(TRIM(d.AV_LINE_ITEM_ID))           AS LINE_ITEM_ID,     -- our plan code; null = no code (PH3-1)
  MAX(d.PARTNER_CAMPAIGN_NAME)             AS ENTITY_NAME,
  -- Coded rows: the line name, as before. Uncoded rows: line name | campaign name (PH3-1).
  IFF(d.AV_LINE_ITEM_ID IS NULL,
      LOWER(TRIM(d.PARTNER_LINE_ITEM_NAME)) || '|' || COALESCE(LOWER(TRIM(d.PARTNER_CAMPAIGN_NAME)), ''),
      LOWER(TRIM(d.PARTNER_LINE_ITEM_NAME))) AS ENTITY_ID,
  MAX(d.PARTNER_CAMPAIGN_NAME)             AS CAMPAIGN_NAME,
  CAST(0 AS FLOAT)                         AS AMOUNT_SPENT,     -- CF reports no platform cost
  SUM(d.IMPRESSIONS)                       AS IMPRESSIONS,
  SUM(d.CLICKS)                            AS CLICKS,
  CAST(NULL AS FLOAT)                      AS RESULTS,
  SUM(d.COMPLETED_VIEWS)                   AS VIDEO_3S_VIEWS,   -- the proc reads this for cpv
  MAX(d.LOADED_AT)                         AS MAX_FIVETRAN_SYNCED_AT
FROM ASSEMBLEDVIEW.RAW.PARTNER_DELIVERY_DAILY d
WHERE d.SOURCE = 'Channel Factory'
GROUP BY 1, 2, 4, 6;

-- STEP 4 (read only). After: coded rows and impressions must equal STEP 2; uncoded rows about 157.
SELECT COUNT_IF(LINE_ITEM_ID IS NOT NULL) AS coded_rows, SUM(IFF(LINE_ITEM_ID IS NOT NULL, IMPRESSIONS, 0)) AS coded_imps,
       COUNT_IF(LINE_ITEM_ID IS NULL) AS uncoded_rows, SUM(IFF(LINE_ITEM_ID IS NULL, IMPRESSIONS, 0)) AS uncoded_imps,
       COUNT_IF(ENTITY_ID IS NULL) AS no_key_rows  -- must be 0
FROM ASSEMBLEDVIEW.MART.VW_PACING_PARTNER_FILE;

-- STEP 5 (read only). No key may appear twice on a day (must return no rows).
SELECT DATE_DAY, ENTITY_ID, COUNT(*) AS n
FROM ASSEMBLEDVIEW.MART.VW_PACING_PARTNER_FILE
GROUP BY 1, 2 HAVING COUNT(*) > 1;

-- The rows reach PACING_FACT at the next refresh (06:30, or 07:25 after PH3-2).

-- STEP U (undo, only if needed): puts back the 15 Dec definition (drops uncoded rows again).
-- CREATE OR REPLACE VIEW ASSEMBLEDVIEW.MART.VW_PACING_PARTNER_FILE COPY GRANTS (
--   CHANNEL, DATE_DAY, LINE_ITEM_NAME, LINE_ITEM_ID, ENTITY_NAME, ENTITY_ID, CAMPAIGN_NAME,
--   AMOUNT_SPENT, IMPRESSIONS, CLICKS, RESULTS, VIDEO_3S_VIEWS, MAX_FIVETRAN_SYNCED_AT
-- ) AS
-- SELECT 'Programmatic - Video', d.REPORT_DATE, MAX(d.PARTNER_LINE_ITEM_NAME), LOWER(TRIM(d.AV_LINE_ITEM_ID)),
--   MAX(d.PARTNER_CAMPAIGN_NAME), LOWER(TRIM(d.PARTNER_LINE_ITEM_NAME)), MAX(d.PARTNER_CAMPAIGN_NAME),
--   CAST(0 AS FLOAT), SUM(d.IMPRESSIONS), SUM(d.CLICKS), CAST(NULL AS FLOAT), SUM(d.COMPLETED_VIEWS), MAX(d.LOADED_AT)
-- FROM ASSEMBLEDVIEW.RAW.PARTNER_DELIVERY_DAILY d
-- WHERE d.SOURCE = 'Channel Factory' AND d.AV_LINE_ITEM_ID IS NOT NULL
-- GROUP BY 1, 2, 4, 6;
