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

create or replace view VW_PACING_PINTEREST(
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
)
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
  on c.id::varchar = r.campaign_id::varchar;
