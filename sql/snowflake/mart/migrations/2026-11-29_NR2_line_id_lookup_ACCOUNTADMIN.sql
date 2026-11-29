-- =============================================================================
-- NR2 (C-447): plan line ids are looked up against published ids, any MBA length.
-- Run as ACCOUNTADMIN in Snowsight, top to bottom. Replaces four views; no table
-- changes, no data written. AUTHOR ONLY: not run, and not tested against live
-- Snowflake (the connector sign-in had expired on 29 Nov 2026).
-- Same view text as the four files in sql/snowflake/mart/views (those stay the
-- source; lib/snowflake/__tests__/lineIdLookup.nr2.test.ts keeps them equal).
-- =============================================================================
-- Why
--   VW_PACING_DV360, VW_PACING_TABOOLA and the platform spend views took
--   [a-z]{3,6}[0-9]{3} + line code + number anywhere in the name. Seven live
--   identifiers are outside it (penfold, challen, curatif, locshed, mitchwin:
--   too long; m1traf, iwd2026: digits). Unanchored, so penfold020pv1 read as
--   enfold020pv1 and matched no line.
--
-- What changes
--   The line id is: the one published line id (XANO_LINE_ITEMS_SNAPSHOT) among
--   the name's whole segments (split on anything but a-z and 0-9); two or more
--   different published ids is ambiguous and gets the platform key (unmatched,
--   never a guess); none published keeps the plan-style token as before, now any
--   MBA length as a whole segment, else the platform key. ENTITY_ID and every
--   other column are unchanged. LINE_ITEM_LABEL_MAP still wins downstream.
--   Same rule as lib/mediaplan/lineIdInName.ts.
--
-- What moves when it runs (size it first with
-- 2026-11-29_NR2_line_id_before_after_SELECT.sql, blocks 1 and 2)
--   * PACING_FACT, last 14 days: the next TSK_REFRESH_PACING_FACT run moves the
--     misread DV360 and Taboola rows onto their lines. Delivered spend on those
--     lines rises; that is the correction. Older history needs NR2b (optional).
--   * Fixed cost margin (Finance > Publishers): the platform spend views read the
--     raw sources, so the new ids show at once, all history. Platform cost on
--     those lines rises.
--   * Fixed cost reported spend (FC10, on since 29 Nov): the nightly run reads
--     PACING_FACT, so a fixed cost line that gains delivery gets new reported
--     spend from the next run; locked rows do not move.
--
-- Re-run safety
--   CREATE OR REPLACE ... COPY GRANTS keeps grants; the GRANTs are idempotent.
--   Running it twice is safe. VW_PACING_DV360 had no COPY GRANTS before; it has now.
--
-- Rollback
--   Re-create each view from the GET_DDL text saved in Before a).
-- =============================================================================

USE ROLE ACCOUNTADMIN;
USE SCHEMA ASSEMBLEDVIEW.MART;

-- ----- Before ----------------------------------------------------------------
-- a) Save the live text of each view (paste each result somewhere safe; it is
--    the rollback). Compare with git: the DV360 and Taboola bodies should be
--    the FX1 / TB1 text, the platform spend views the LM1 / FC9 text.
-- SELECT GET_DDL('view', 'ASSEMBLEDVIEW.MART.VW_PACING_DV360');
-- SELECT GET_DDL('view', 'ASSEMBLEDVIEW.MART.VW_PACING_TABOOLA');
-- SELECT GET_DDL('view', 'ASSEMBLEDVIEW.MART.VW_PLATFORM_SPEND_LINE_MONTH');
-- SELECT GET_DDL('view', 'ASSEMBLEDVIEW.MART.VW_PLATFORM_SPEND_LINE_DAY');
--
-- b) Run 2026-11-29_NR2_line_id_before_after_SELECT.sql blocks 1 and 2 and keep
--    the results. Stop if any row says 'moves to another line' or 'becomes
--    unmatched' without a reason you accept.
--
-- c) Row counts to compare after (keep the numbers):
-- SELECT 'dv360' v, COUNT(*) n, ROUND(SUM(amount_spent), 2) s FROM ASSEMBLEDVIEW.MART.VW_PACING_DV360
-- UNION ALL SELECT 'taboola', COUNT(*), ROUND(SUM(amount_spent), 2) FROM ASSEMBLEDVIEW.MART.VW_PACING_TABOOLA
-- UNION ALL SELECT 'month', COUNT(*), ROUND(SUM(amount_spent), 2) FROM ASSEMBLEDVIEW.MART.VW_PLATFORM_SPEND_LINE_MONTH
-- UNION ALL SELECT 'day', COUNT(*), ROUND(SUM(amount_spent), 2) FROM ASSEMBLEDVIEW.MART.VW_PLATFORM_SPEND_LINE_DAY;

-- ----- 1. VW_PACING_DV360 -------------------------------------------------------
create or replace view VW_PACING_DV360 COPY GRANTS (
	CHANNEL,
	DATE_DAY,
	LINE_ITEM_NAME,
	LINE_ITEM_ID,
	ENTITY_NAME,
	ENTITY_ID,
	CAMPAIGN_NAME,
	AMOUNT_SPENT,
	IMPRESSIONS,
	CLICKS,
	RESULTS,
	VIDEO_3S_VIEWS,
	MAX_FIVETRAN_SYNCED_AT,
	UPDATED_AT
) as
with src as (
  select s.*,
    /* stable platform key: one per DV360 line item (advertiser, insertion order,
       line item name). The DV360 report has no line item id column. This is what
       PACING_FACT.PLATFORM_LINE_ITEM_ID and LINE_ITEM_LABEL_MAP key on. */
    md5(
      lower(trim(coalesce(s.advertiser_name, ''))) || '|' ||
      lower(trim(coalesce(s.insertion_order, ''))) || '|' ||
      lower(trim(coalesce(s.line_item_name, '')))
    ) as entity_key,
    lower(trim(s.line_item_name)) as nm
  from ASSEMBLEDVIEW.MART.VW_STG_DV360_PACING s
),
-- NR2 (C-447): the plan line id a name carries, looked up against published ids.
-- Whole segments only (split on anything but a-z and 0-9); exactly one published
-- segment wins, two different ones (n > 1) is ambiguous and stays unmatched.
-- Same rule as lib/mediaplan/lineIdInName.ts.
published_ids as (
  select distinct lower(trim(line_item_id)) as id from ASSEMBLEDVIEW.MART.XANO_LINE_ITEMS_SNAPSHOT where trim(line_item_id) <> ''
),
name_seg as (
  select n.nm,
         coalesce(regexp_substr(t.value::string, '^([a-z][a-z0-9]*[0-9]{3}(prod|pb|pa|pd|po|pv|ml|tv|np|sm|ra|mg|cn|dd|da|dv|bv|it|se|oh|in)[0-9]+)[a-z]', 1, 1, 'e', 1), t.value::string) as seg
  from (select distinct nm from src where nm is not null) n,
       lateral split_to_table(regexp_replace(n.nm, '[^a-z0-9]+', ' '), ' ') t
  where t.value <> ''
),
name_hit as (
  select g.nm, count(distinct p.id) as n, min(p.id) as id
  from name_seg g
  join published_ids p on p.id = g.seg
  group by g.nm
)
select
  case
    when upper(src.media_type) = 'DISPLAY' then 'Programmatic - Display'
    when upper(src.media_type) = 'VIDEO'   then 'Programmatic - Video'
    else 'Programmatic - DV360'
  end as channel,

  src.date_day as date_day,

  /* Normalise display + join keys — raw Fivetran landing stays immutable. */
  src.nm as line_item_name,

  /* relabellable plan id, case-insensitive:
     1. one published line id among the name's segments (NR2);
     2. two or more: ambiguous, the entity key (unmatched, never a guess);
     3. none published: the plan-style token, so the Unmapped list can name it
        (old style BICAU002PV1, then any MBA length + line code + number as a
        whole segment), else the entity key. Never FIVETRAN_ID. */
  lower(trim(
    case
      when h.n = 1 then h.id
      when h.n > 1 then src.entity_key
      else coalesce(
        nullif(regexp_substr(upper(src.line_item_name), '[A-Z]{3}AU[0-9]{3,}[A-Z0-9]+'), ''),
        nullif(regexp_substr(src.nm, '(^|[^a-z0-9])([a-z][a-z0-9]*[0-9]{3}(prod|pb|pa|pd|po|pv|ml|tv|np|sm|ra|mg|cn|dd|da|dv|bv|it|se|oh|in)[0-9]+)($|[^a-z0-9])', 1, 1, 'e', 2), ''),
        src.entity_key
      )
    end
  )) as line_item_id,

  src.nm as entity_name,
  src.entity_key as entity_id,

  src.advertiser_name as campaign_name,

  src.amount_spent as amount_spent,
  src.impressions as impressions,
  src.clicks as clicks,
  src.results as results,
  src.video_3s_views as video_3s_views,

  max(src.fivetran_synced_at) over (partition by src.date_day) as max_fivetran_synced_at,
  current_timestamp() as updated_at
from src
left join name_hit h on h.nm = src.nm;

-- Read access for checks (CREATE OR REPLACE without COPY GRANTS drops grants).
GRANT SELECT ON VIEW ASSEMBLEDVIEW.MART.VW_PACING_DV360 TO ROLE CLAUDE_RW;

-- ----- 2. VW_PACING_TABOOLA -----------------------------------------------------
CREATE OR REPLACE VIEW VW_PACING_TABOOLA COPY GRANTS (
  CHANNEL,
  DATE_DAY,
  LINE_ITEM_NAME,
  LINE_ITEM_ID,
  ENTITY_NAME,
  ENTITY_ID,
  CAMPAIGN_NAME,
  AMOUNT_SPENT,
  IMPRESSIONS,
  CLICKS,
  RESULTS,
  VIDEO_3S_VIEWS,
  MAX_FIVETRAN_SYNCED_AT,
  UPDATED_AT
) AS
WITH camp AS (
  SELECT ID, NAME, BRANDING_TEXT
  FROM ASSEMBLEDVIEW.TABOOLA.CAMPAIGN
  QUALIFY ROW_NUMBER() OVER (PARTITION BY ID ORDER BY _FIVETRAN_SYNCED DESC NULLS LAST, LENGTH(NAME) DESC) = 1
),
daily AS (
  SELECT
    P.CAMPAIGN_ID,
    P.DATE AS date_day,
    SUM(COALESCE(P.SPENT, 0)) AS amount_spent,
    SUM(COALESCE(P.VISIBLE_IMPRESSIONS, 0)) AS impressions,   -- was P.IMPRESSIONS (26 Oct, Luke: viewable)
    SUM(COALESCE(P.CLICKS, 0)) AS clicks,
    SUM(COALESCE(P.CPA_ACTIONS_NUM, 0)) AS results,
    MAX(P._FIVETRAN_SYNCED) AS max_fivetran_synced_at
  FROM ASSEMBLEDVIEW.TABOOLA.PLATFORM_REPORT P
  WHERE P.DATE IS NOT NULL AND P.CAMPAIGN_ID IS NOT NULL
  GROUP BY 1, 2
),
-- NR2 (C-447): the plan line id a name carries, looked up against published ids.
-- Whole segments only (split on anything but a-z and 0-9); exactly one published
-- segment wins, two different ones (n > 1) is ambiguous and stays unmatched.
-- Same rule as lib/mediaplan/lineIdInName.ts.
published_ids AS (
  SELECT DISTINCT LOWER(TRIM(LINE_ITEM_ID)) AS id FROM ASSEMBLEDVIEW.MART.XANO_LINE_ITEMS_SNAPSHOT WHERE TRIM(LINE_ITEM_ID) <> ''
),
name_seg AS (
  SELECT n.nm,
         COALESCE(REGEXP_SUBSTR(t.VALUE::string, '^([a-z][a-z0-9]*[0-9]{3}(prod|pb|pa|pd|po|pv|ml|tv|np|sm|ra|mg|cn|dd|da|dv|bv|it|se|oh|in)[0-9]+)[a-z]', 1, 1, 'e', 1), t.VALUE::string) AS seg
  FROM (SELECT DISTINCT LOWER(TRIM(NAME)) AS nm FROM camp WHERE NAME IS NOT NULL) n,
       LATERAL SPLIT_TO_TABLE(REGEXP_REPLACE(n.nm, '[^a-z0-9]+', ' '), ' ') t
  WHERE t.VALUE <> ''
),
name_hit AS (
  SELECT g.nm, COUNT(DISTINCT p.id) AS n, MIN(p.id) AS id
  FROM name_seg g
  JOIN published_ids p ON p.id = g.seg
  GROUP BY g.nm
)
SELECT
  'Programmatic - Display' AS channel,
  d.date_day,
  COALESCE(c.NAME, d.CAMPAIGN_ID::varchar) AS line_item_name,
  LOWER(TRIM(CASE
    -- 1. one published line id among the name's segments (NR2)
    WHEN h.n = 1 THEN h.id
    -- 2. two or more: ambiguous, the campaign id (unmatched, never a guess)
    WHEN h.n > 1 THEN d.CAMPAIGN_ID::varchar
    ELSE COALESCE(
      -- 3. none published: old style (BICAU002PD1), then any MBA length + line code
      --    + number as a whole segment, so the Unmapped list can name it
      NULLIF(REGEXP_SUBSTR(COALESCE(c.NAME, ''), '[A-Z]{3}AU[0-9]{3,}[A-Z0-9]+'), ''),
      NULLIF(REGEXP_SUBSTR(LOWER(COALESCE(c.NAME, '')), '(^|[^a-z0-9])([a-z][a-z0-9]*[0-9]{3}(prod|pb|pa|pd|po|pv|ml|tv|np|sm|ra|mg|cn|dd|da|dv|bv|it|se|oh|in)[0-9]+)($|[^a-z0-9])', 1, 1, 'e', 2), ''),
      -- 4. else the campaign id
      d.CAMPAIGN_ID::varchar
    )
  END)) AS line_item_id,
  COALESCE(c.NAME, d.CAMPAIGN_ID::varchar) AS entity_name,
  LOWER(TRIM(d.CAMPAIGN_ID::varchar)) AS entity_id,
  COALESCE(c.BRANDING_TEXT, c.NAME, d.CAMPAIGN_ID::varchar) AS campaign_name,
  d.amount_spent,
  d.impressions,
  d.clicks,
  d.results,
  0 AS video_3s_views,
  d.max_fivetran_synced_at,
  CURRENT_TIMESTAMP() AS updated_at
FROM daily d
LEFT JOIN camp c ON c.ID = d.CAMPAIGN_ID
LEFT JOIN name_hit h ON h.nm = LOWER(TRIM(c.NAME));

GRANT SELECT ON VIEW ASSEMBLEDVIEW.MART.VW_PACING_TABOOLA TO ROLE CLAUDE_RW;

-- ----- 3. VW_PLATFORM_SPEND_LINE_MONTH ------------------------------------------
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
-- NR2 (C-447): the plan line id a name carries, looked up against published ids.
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

-- ----- 4. VW_PLATFORM_SPEND_LINE_DAY --------------------------------------------
CREATE OR REPLACE VIEW ASSEMBLEDVIEW.MART.VW_PLATFORM_SPEND_LINE_DAY COPY GRANTS (
  LINE_ITEM_ID,
  DATE_DAY,
  MONTH,
  SOURCE,
  CHANNEL,
  AMOUNT_SPENT,
  MEDIA_COST,
  IMPRESSIONS,
  ROW_COUNT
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
-- NR2 (C-447): the plan line id a name carries, looked up against published ids.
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
  date_day                                        AS DATE_DAY,
  TO_CHAR(DATE_TRUNC('month', date_day), 'YYYY-MM') AS MONTH,
  source                                          AS SOURCE,
  channel                                         AS CHANNEL,
  SUM(amount_spent)                               AS AMOUNT_SPENT,
  SUM(media_cost)                                 AS MEDIA_COST,
  SUM(impressions)                                AS IMPRESSIONS,
  COUNT(*)                                        AS ROW_COUNT
FROM all_rows
WHERE line_item_id IS NOT NULL AND TRIM(line_item_id) <> '' AND date_day IS NOT NULL
GROUP BY 1, 2, 3, 4, 5;

GRANT SELECT ON VIEW ASSEMBLEDVIEW.MART.VW_PLATFORM_SPEND_LINE_DAY TO ROLE AV_APP_WRITE_ROLE;
GRANT SELECT ON VIEW ASSEMBLEDVIEW.MART.VW_PLATFORM_SPEND_LINE_DAY TO ROLE AV_APP_READ_ROLE;
GRANT SELECT ON VIEW ASSEMBLEDVIEW.MART.VW_PLATFORM_SPEND_LINE_DAY TO ROLE CLAUDE_RW;

-- ----- After -----------------------------------------------------------------
-- a) Same counts as Before c) for dv360 and taboola (same rows, only ids move);
--    month and day: same total spend (rows can regroup onto the new ids).
-- b) before_after block 1 now returns 0 rows.
-- c) A Penfolds DV360 line, if any ran (expect penfold..., never enfold...):
-- SELECT line_item_id, COUNT(*) n, ROUND(SUM(amount_spent), 2) s FROM ASSEMBLEDVIEW.MART.VW_PACING_DV360
-- WHERE line_item_name ILIKE '%penfold%' GROUP BY 1 ORDER BY s DESC;
-- d) The next TSK_REFRESH_PACING_FACT run applies it to the last 14 days. To
--    move older history, run 2026-11-29_NR2b_pacing_fact_history_ACCOUNTADMIN.sql.
