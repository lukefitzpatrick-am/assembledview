-- ASSEMBLEDVIEW.MART.VW_PLATFORM_SPEND_LINE_MONTH
-- Platform spend per plan line per month, for Finance > Publishers > Fixed
-- cost margin (GET /api/finance/sections/costs/fixed-cost-margin).
-- Created by FCM1 (migrations/2026-10-26_FCM1_platform_spend_line_month_ACCOUNTADMIN.sql).
-- GET_DDL (CLAUDE_RW) on 2026-11-09 matched the FCM1 body byte for byte.
--
-- B29 (2026-11-09, not applied): prog_relabel joins label_map_one, one active
-- LINE_ITEM_LABEL_MAP row per (channel, platform id), instead of the raw map.
-- Everything else is the FCM1 text. With no duplicate active keys (68 active
-- rows, 68 keys on 2026-11-09) the result is unchanged. Deploy:
-- migrations/2026-11-09_LM1_platform_spend_label_map_one_row_ACCOUNTADMIN.sql
-- (same text, with checks). Until Luke runs it, live is the FCM1 body.
-- 2026-11-29 NR2 (C-459, not applied): the DV360 line id is looked up against
-- published ids, whole name segments only, any MBA length. Deploy:
-- migrations/2026-11-29_NR2_line_id_lookup_ACCOUNTADMIN.sql (same text).
USE SCHEMA ASSEMBLEDVIEW.MART;

CREATE OR REPLACE VIEW ASSEMBLEDVIEW.MART.VW_PLATFORM_SPEND_LINE_MONTH COPY GRANTS (
  LINE_ITEM_ID,
  MONTH,
  SOURCE,
  CHANNEL,
  AMOUNT_SPENT,
  MEDIA_COST,
  IMPRESSIONS,
  ROW_COUNT,
  FIRST_DAY,
  LAST_DAY
) AS
WITH dv360 AS (
  SELECT
    CASE
      WHEN UPPER(media_type) = 'DISPLAY' THEN 'Programmatic - Display'
      WHEN UPPER(media_type) = 'VIDEO'   THEN 'Programmatic - Video'
      ELSE 'Programmatic - DV360'
    END AS channel,
    date::date AS date_day,
    LOWER(TRIM(line_item)) AS nm,
    -- Used only when no published id is in the name (NR2): old style, then any MBA
    -- length + line code + number as a whole segment, else the platform key.
    LOWER(TRIM(COALESCE(
      NULLIF(REGEXP_SUBSTR(UPPER(line_item), '[A-Z]{3}AU[0-9]{3,}[A-Z0-9]+'), ''),
      NULLIF(REGEXP_SUBSTR(LOWER(line_item), '(^|[^a-z0-9])([a-z][a-z0-9]*[0-9]{3}(prod|pb|pa|pd|po|pv|ml|tv|np|sm|ra|mg|cn|dd|da|dv|bv|it|se|oh|in)[0-9]+)($|[^a-z0-9])', 1, 1, 'e', 2), ''),
      MD5(LOWER(TRIM(COALESCE(advertiser, ''))) || '|' || LOWER(TRIM(COALESCE(insertion_order, ''))) || '|' || LOWER(TRIM(COALESCE(line_item, ''))))
    ))) AS fallback_line_item_id,
    MD5(LOWER(TRIM(COALESCE(advertiser, ''))) || '|' || LOWER(TRIM(COALESCE(insertion_order, ''))) || '|' || LOWER(TRIM(COALESCE(line_item, '')))) AS platform_line_item_id,
    COALESCE(cost_adv_currency, 0)::float AS amount_spent,
    COALESCE(total_media_cost_advertiser_currency, 0)::float AS media_cost,
    COALESCE(impressions, 0)::number AS impressions
  FROM ASSEMBLEDVIEW.GOOGLE_DISPLAY_AND_VIDEO_360.DV_360_PACING
  WHERE date IS NOT NULL
),
-- NR2 (C-459): the plan line id a name carries, looked up against published ids.
-- Whole segments only (split on anything but a-z and 0-9); exactly one published
-- segment wins, two different ones (n > 1) is ambiguous and stays unmatched.
-- Same rule as lib/mediaplan/lineIdInName.ts and VW_PACING_DV360.
published_ids AS (
  SELECT DISTINCT LOWER(TRIM(line_item_id)) AS id FROM ASSEMBLEDVIEW.MART.XANO_LINE_ITEMS_SNAPSHOT WHERE TRIM(LINE_ITEM_ID) <> ''
),
name_seg AS (
  SELECT n.nm,
         COALESCE(REGEXP_SUBSTR(t.value::string, '^([a-z][a-z0-9]*[0-9]{3}(prod|pb|pa|pd|po|pv|ml|tv|np|sm|ra|mg|cn|dd|da|dv|bv|it|se|oh|in)[0-9]+)[a-z]', 1, 1, 'e', 1), t.value::string) AS seg
  FROM (SELECT DISTINCT nm FROM dv360 WHERE nm IS NOT NULL) n,
       LATERAL SPLIT_TO_TABLE(REGEXP_REPLACE(n.nm, '[^a-z0-9]+', ' '), ' ') t
  WHERE t.VALUE <> ''
),
name_hit AS (
  SELECT g.nm, COUNT(DISTINCT p.id) AS n, MIN(p.id) AS id
  FROM name_seg g
  JOIN published_ids p ON p.id = g.seg
  GROUP BY g.nm
),
prog AS (
  SELECT d.channel, d.date_day, 'DV360' AS source, d.platform_line_item_id,
         CASE WHEN h.n = 1 THEN h.id WHEN h.n > 1 THEN d.platform_line_item_id ELSE d.fallback_line_item_id END AS line_item_id,
         d.amount_spent, d.media_cost, d.impressions
  FROM dv360 d
  LEFT JOIN name_hit h ON h.nm = d.nm
  UNION ALL
  SELECT channel, date_day, 'Taboola', LOWER(TRIM(entity_id::string)), line_item_id,
         COALESCE(amount_spent, 0)::float, NULL, COALESCE(impressions, 0)::number
  FROM ASSEMBLEDVIEW.MART.VW_PACING_TABOOLA
  UNION ALL
  SELECT channel, date_day, 'Channel Factory', LOWER(TRIM(entity_id::string)), line_item_id,
         COALESCE(amount_spent, 0)::float, NULL, COALESCE(impressions, 0)::number
  FROM ASSEMBLEDVIEW.MART.VW_PACING_PARTNER_FILE
  UNION ALL
  SELECT channel, date_day, 'Vistar', LOWER(TRIM(entity_id::string)), line_item_id,
         COALESCE(amount_spent, 0)::float, NULL, COALESCE(impressions, 0)::number
  FROM ASSEMBLEDVIEW.MART.VW_PACING_PARTNER_OOH
),
-- One active map row per (channel, platform id) before the join. Snowflake
-- does not enforce unique keys, and a duplicate map row would multiply every
-- SUM below (C-180).
label_map_one AS (
  SELECT channel, platform_line_item_id, line_item_id, line_item_name, is_active
  FROM ASSEMBLEDVIEW.MART.LINE_ITEM_LABEL_MAP
  WHERE is_active = TRUE
  QUALIFY ROW_NUMBER() OVER (
    PARTITION BY LOWER(TRIM(channel)), LOWER(TRIM(platform_line_item_id))
    ORDER BY updated_at DESC NULLS LAST, created_at DESC NULLS LAST,
             LOWER(TRIM(line_item_id)) DESC NULLS LAST
  ) = 1
),
prog_relabel AS (
  SELECT
    p.channel, p.date_day, p.source,
    COALESCE(m.line_item_id, p.line_item_id) AS line_item_id,
    p.amount_spent, p.media_cost, p.impressions
  FROM prog p
  LEFT JOIN label_map_one m
    ON LOWER(TRIM(m.channel)) = LOWER(TRIM(p.channel))
   AND LOWER(TRIM(m.platform_line_item_id)) = LOWER(TRIM(p.platform_line_item_id))
   AND m.is_active = TRUE
  WHERE p.platform_line_item_id IS NOT NULL AND p.platform_line_item_id <> ''
),
social AS (
  SELECT channel, date_day,
         CASE channel
           WHEN 'Social - Meta' THEN 'Meta'
           WHEN 'Social - TikTok' THEN 'TikTok'
           WHEN 'Social - Reddit' THEN 'Reddit'
           ELSE channel
         END AS source,
         line_item_id, COALESCE(amount_spent, 0)::float AS amount_spent,
         NULL::float AS media_cost, COALESCE(impressions, 0)::number AS impressions
  FROM ASSEMBLEDVIEW.MART.SOCIAL_PACING_FACT
),
search AS (
  SELECT channel, date_day,
         CASE WHEN channel ILIKE '%Microsoft%' THEN 'Microsoft Ads' ELSE 'Google Ads' END AS source,
         line_item_id, COALESCE(amount_spent, 0)::float AS amount_spent,
         NULL::float AS media_cost, COALESCE(impressions, 0)::number AS impressions
  FROM ASSEMBLEDVIEW.MART.SEARCH_PACING_FACT
),
all_rows AS (
  SELECT * FROM prog_relabel
  UNION ALL SELECT * FROM social
  UNION ALL SELECT * FROM search
)
SELECT
  LOWER(TRIM(line_item_id))                       AS LINE_ITEM_ID,
  TO_CHAR(DATE_TRUNC('month', date_day), 'YYYY-MM') AS MONTH,
  source                                          AS SOURCE,
  channel                                         AS CHANNEL,
  SUM(amount_spent)                               AS AMOUNT_SPENT,
  SUM(media_cost)                                 AS MEDIA_COST,
  SUM(impressions)                                AS IMPRESSIONS,
  COUNT(*)                                        AS ROW_COUNT,
  MIN(date_day)                                   AS FIRST_DAY,
  MAX(date_day)                                   AS LAST_DAY
FROM all_rows
WHERE line_item_id IS NOT NULL AND TRIM(line_item_id) <> '' AND date_day IS NOT NULL
GROUP BY 1, 2, 3, 4;

GRANT SELECT ON VIEW ASSEMBLEDVIEW.MART.VW_PLATFORM_SPEND_LINE_MONTH TO ROLE AV_APP_WRITE_ROLE;
GRANT SELECT ON VIEW ASSEMBLEDVIEW.MART.VW_PLATFORM_SPEND_LINE_MONTH TO ROLE AV_APP_READ_ROLE;
GRANT SELECT ON VIEW ASSEMBLEDVIEW.MART.VW_PLATFORM_SPEND_LINE_MONTH TO ROLE CLAUDE_RW;
