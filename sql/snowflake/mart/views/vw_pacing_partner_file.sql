-- ASSEMBLEDVIEW.MART.VW_PACING_PARTNER_FILE
-- Captured from production 2026-09-15 (Channel Factory runbook rev3); PH3-1 2026-12-15
-- (sql/snowflake/mart/migrations/2026-12-15_PH3-1_channel_factory_uncoded_rows_ACCOUNTADMIN.sql):
-- uncoded rows come through with no plan line, keyed line name | campaign name (Q455).
-- Feeds TSK_REFRESH_PACING_FACT. Capture only; Luke applies the migration file.
USE SCHEMA ASSEMBLEDVIEW.MART;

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
