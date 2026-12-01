-- ASSEMBLEDVIEW.MART.VW_PACING_REDDIT
-- Rev 2. Captured from production 2026-09-15. Feeds TSK_REFRESH_SOCIAL_PACING_FACT.
-- Spend is Reddit micros (÷ 1e6). Video views come from AD_GROUP_REPORT;
-- conversions come from the Ad Reporting staging model.
USE SCHEMA ASSEMBLEDVIEW.MART;

-- NR4 (naming decision D2, Luke 1 Dec 2026): the line id is the one published line id among
-- the name's whole segments (same rule as lib/mediaplan/lineIdInName.ts and the NR2 views),
-- so an edit after the id (" - Copy", "-v2") still matches. Two or more published ids, or
-- none, keep the last segment read exactly as before. Authored only; Luke applies it with
-- migrations/2026-12-01_NR4_last_segment_lookup_ACCOUNTADMIN.sql.
create or replace view VW_PACING_REDDIT COPY GRANTS (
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
select
  'Social - Reddit' as channel,
  r.date::date as date_day,

  /* Normalise display + join keys — raw Fivetran landing stays immutable. */
  g.name as line_item_name,

  /* relabellable id: trailing "-" token of the ad group name, else ad group id */
  lower(trim(
    coalesce(
      nullif(regexp_substr(g.name, '[^-]+$'), ''),
      r.ad_group_id::varchar
    )
  )) as line_item_id,

  g.name as entity_name,

  /* immutable platform key */
  lower(trim(r.ad_group_id::varchar)) as entity_id,

  c.name as campaign_name,

  coalesce(r.spend, 0) / 1e6 as amount_spent,
  coalesce(r.impressions, 0) as impressions,
  coalesce(r.clicks, 0) as clicks,
  coalesce(s.conversions, 0) as results,
  coalesce(r.video_watched_3_seconds, 0) as video_3s_views,

  r._fivetran_synced as max_fivetran_synced_at,
  current_timestamp() as updated_at
from ASSEMBLEDVIEW.REDDIT_ADS.AD_GROUP_REPORT r
left join ASSEMBLEDVIEW.REDDIT_ADS.AD_GROUP g
  on r.ad_group_id = g.id
left join ASSEMBLEDVIEW.REDDIT_ADS.CAMPAIGN c
  on g.campaign_id = c.id
left join ASSEMBLEDVIEW.AD_REPORTING_STAGING.REDDIT_ADS__AD_GROUP_REPORT s
  on r.ad_group_id::varchar = s.ad_group_id::varchar
 and r.date::date = s.date_day::date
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
