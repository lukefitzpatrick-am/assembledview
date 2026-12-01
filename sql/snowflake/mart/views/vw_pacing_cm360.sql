-- ASSEMBLEDVIEW.MART.VW_PACING_CM360
-- Captured from Snowflake GET_DDL (CLAUDE_RW) on 2026-10-28, after SQ1.
-- SQ1 (28 Oct, Sinch Quantcast 12 to 27 Oct) added the UNION ALL of
-- MART.CM360_MANUAL_ROWS: partner delivery that ran without CM360 tags, loaded
-- by hand in the CM360 shape. With no manual rows the view returns exactly the
-- Fivetran CM_360_PACING result. Table capture:
-- sql/snowflake/mart/tables/cm360_manual_rows.sql.
-- Read by TSK_REFRESH_PACING_FACT (14-day window). PF1's stale-key DELETE
-- treats manual rows as source rows, so they are not deleted from PACING_FACT.
-- Checked 2026-10-28: 448 manual rows (Sinch, 12 to 27 Oct), 2,656,066 imps.
USE SCHEMA ASSEMBLEDVIEW.MART;

-- NR4 (naming decision D2, Luke 1 Dec 2026): the line id is the one published line id among
-- the name's whole segments (same rule as lib/mediaplan/lineIdInName.ts and the NR2 views),
-- so an edit after the id (" - Copy", "-v2") still matches. Two or more published ids, or
-- none, keep the last segment read exactly as before. Authored only; Luke applies it with
-- migrations/2026-12-01_NR4_last_segment_lookup_ACCOUNTADMIN.sql.
create or replace view VW_PACING_CM360 COPY GRANTS (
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
with nr_base (CHANNEL, DATE_DAY, LINE_ITEM_NAME, LINE_ITEM_ID, ENTITY_NAME, ENTITY_ID, CAMPAIGN_NAME, AMOUNT_SPENT, IMPRESSIONS, CLICKS, RESULTS, VIDEO_3S_VIEWS, MAX_FIVETRAN_SYNCED_AT, UPDATED_AT) as (
SELECT
  'Ad Serving - CM360' AS channel,
  P.DATE AS date_day,
  P.PLACEMENT AS line_item_name,
  LOWER(TRIM(COALESCE(NULLIF(REGEXP_SUBSTR(P.PLACEMENT, '[^-]+$'), ''), P.PLACEMENT))) AS line_item_id,
  P.PLACEMENT AS entity_name,
  LOWER(TRIM(P.PLACEMENT)) AS entity_id,
  P.CAMPAIGN AS campaign_name,
  0                    AS amount_spent,
  P.IMPRESSIONS        AS impressions,
  P.CLICKS             AS clicks,
  P.TOTAL_CONVERSIONS  AS results,
  P.VIDEO_COMPLETIONS  AS video_3s_views,
  MAX(P._FIVETRAN_SYNCED) OVER (PARTITION BY P.DATE) AS max_fivetran_synced_at,
  CURRENT_TIMESTAMP() AS updated_at
FROM ASSEMBLEDVIEW.DOUBLE_CLICK_CAMPAIGN_MANAGER.CM_360_PACING P
UNION ALL
-- Manual rows (partners that ran without CM360 tags). Same shape and rules.
SELECT
  'Ad Serving - CM360',
  M.DATE,
  M.PLACEMENT,
  LOWER(TRIM(COALESCE(NULLIF(REGEXP_SUBSTR(M.PLACEMENT, '[^-]+$'), ''), M.PLACEMENT))),
  M.PLACEMENT,
  LOWER(TRIM(M.PLACEMENT)),
  M.CAMPAIGN,
  0,
  M.IMPRESSIONS,
  M.CLICKS,
  M.TOTAL_CONVERSIONS,
  M.VIDEO_COMPLETIONS,
  M.LOADED_AT,
  CURRENT_TIMESTAMP()
FROM ASSEMBLEDVIEW.MART.CM360_MANUAL_ROWS M
),
nr_published_ids as (
  select distinct lower(trim(line_item_id)) as id from ASSEMBLEDVIEW.MART.XANO_LINE_ITEMS_SNAPSHOT where trim(line_item_id) <> ''
),
nr_name_seg as (
  select n.nm,
         coalesce(regexp_substr(t.value::string, '^([a-z][a-z0-9]*[0-9]{3}(prod|pb|pa|pd|po|pv|ml|tv|np|sm|ra|mg|cn|dd|da|dv|bv|it|se|oh|in)[0-9]+)[a-z]', 1, 1, 'e', 1), t.value::string) as seg
  from (select distinct lower(trim(LINE_ITEM_NAME)) as nm from nr_base where LINE_ITEM_NAME is not null) n,
       lateral split_to_table(regexp_replace(n.nm, '[^a-z0-9]+', ' '), ' ') t
  where t.value <> ''
),
nr_name_hit as (
  select g.nm, count(distinct p.id) as n, min(p.id) as id
  from nr_name_seg g
  join nr_published_ids p on p.id = g.seg
  group by g.nm
)
select
  b.CHANNEL,
  b.DATE_DAY,
  b.LINE_ITEM_NAME,
  case when h.n = 1 then h.id else b.LINE_ITEM_ID end,
  b.ENTITY_NAME,
  b.ENTITY_ID,
  b.CAMPAIGN_NAME,
  b.AMOUNT_SPENT,
  b.IMPRESSIONS,
  b.CLICKS,
  b.RESULTS,
  b.VIDEO_3S_VIEWS,
  b.MAX_FIVETRAN_SYNCED_AT,
  b.UPDATED_AT
from nr_base b
left join nr_name_hit h on h.nm = lower(trim(b.LINE_ITEM_NAME));
