-- ASSEMBLEDVIEW.MART.VW_PACING_PINTEREST
-- Rev 1 (PIN1, 30 Nov 2026). Feeds TSK_REFRESH_SOCIAL_PACING_FACT.
-- Source: Fivetran Pinterest Ads connector, schema PINTEREST_ADS, daily
-- granularity (first sync 30 Nov 2026). Columns checked live with
-- INFORMATION_SCHEMA on 30 Nov: AD_GROUP_REPORT has no CLICKTHROUGH_2 and no
-- conversion columns, so RESULTS is 0.
-- Spend is micro-dollars (÷ 1e6). Impressions and clicks are the paid figures
-- (IMPRESSION_1, CLICKTHROUGH_1); IMPRESSION_2 is earned and is left out.
-- Line id: trailing "-" token of the ad group name (Brand-NSW-KW-SML001SM3 ->
-- sml001sm3), else the ad group id, the same rule as Reddit.
USE SCHEMA ASSEMBLEDVIEW.MART;

-- NR4 (naming decision D2, Luke 1 Dec 2026): the line id is the one published line id among
-- the name's whole segments (same rule as lib/mediaplan/lineIdInName.ts and the NR2 views),
-- so an edit after the id (" - Copy", "-v2") still matches. Two or more published ids, or
-- none, keep the last segment read exactly as before. Authored only; Luke applies it with
-- migrations/2026-12-01_NR4_last_segment_lookup_ACCOUNTADMIN.sql.
create or replace view VW_PACING_PINTEREST COPY GRANTS (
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
with latest_ad_group as (
  select id, name
  from ASSEMBLEDVIEW.PINTEREST_ADS.AD_GROUP_HISTORY
  qualify row_number() over (partition by id order by updated_time desc, _fivetran_synced desc) = 1
),
latest_campaign as (
  select id, name
  from ASSEMBLEDVIEW.PINTEREST_ADS.CAMPAIGN_HISTORY
  qualify row_number() over (partition by id order by updated_time desc, _fivetran_synced desc) = 1
),
nr_base (CHANNEL, DATE_DAY, LINE_ITEM_NAME, LINE_ITEM_ID, ENTITY_NAME, ENTITY_ID, CAMPAIGN_NAME, AMOUNT_SPENT, IMPRESSIONS, CLICKS, RESULTS, VIDEO_3S_VIEWS, MAX_FIVETRAN_SYNCED_AT, UPDATED_AT) as (
select
  'Social - Pinterest' as channel,
  r.date::date as date_day,

  /* Current ad group name first, so a rename in Pinterest relabels the line. */
  coalesce(g.name, r.ad_group_name) as line_item_name,

  lower(trim(
    coalesce(
      nullif(regexp_substr(coalesce(g.name, r.ad_group_name), '[^-]+$'), ''),
      r.ad_group_id::varchar
    )
  )) as line_item_id,

  coalesce(g.name, r.ad_group_name) as entity_name,

  /* immutable platform key */
  lower(trim(r.ad_group_id::varchar)) as entity_id,

  coalesce(c.name, r.campaign_name) as campaign_name,

  coalesce(r.spend_in_micro_dollar, 0) / 1e6 as amount_spent,
  coalesce(r.impression_1, 0) as impressions,
  coalesce(r.clickthrough_1, 0) as clicks,
  0 as results,
  coalesce(r.video_3_sec_views_1, 0) as video_3s_views,

  r._fivetran_synced as max_fivetran_synced_at,
  current_timestamp() as updated_at
from ASSEMBLEDVIEW.PINTEREST_ADS.AD_GROUP_REPORT r
left join latest_ad_group g
  on g.id::varchar = r.ad_group_id::varchar
left join latest_campaign c
  on c.id::varchar = r.campaign_id::varchar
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
