-- ASSEMBLEDVIEW.MART.VW_PACING_META
-- Captured from Snowflake GET_DDL on 2026-06-08. Source of truth.
-- MR1 2026-10-20: RESULTS = purchase + lead + complete_registration (no double count).
USE SCHEMA ASSEMBLEDVIEW.MART;

-- NR4 (naming decision D2, Luke 1 Dec 2026): the line id is the one published line id among
-- the name's whole segments (same rule as lib/mediaplan/lineIdInName.ts and the NR2 views),
-- so an edit after the id (" - Copy", "-v2") still matches. Two or more published ids, or
-- none, keep the last segment read exactly as before. Authored only; Luke applies it with
-- migrations/2026-12-01_NR4_last_segment_lookup_ACCOUNTADMIN.sql.
create or replace view VW_PACING_META COPY GRANTS (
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
with actions as (
  select
    adset_id,
    date::date as date_day,
    sum(case
      when lower(action_type) in ('3_sec_video_view','video_view','thruplay')
      then coalesce(value,0) else 0 end
    ) as video_3s_views,
    sum(case
      when lower(action_type) in ('link_click','inline_link_click','outbound_click')
      then coalesce(value,0) else 0 end
    ) as action_clicks,
    /* MR1 (2026-10-20): Meta's own de-duplicated totals only.
       'purchase' already includes pixel and on-site purchases; 'omni_purchase'
       is the same number again, so adding both double counted. 'lead' already
       includes pixel leads and instant-form leads (onsite_conversion.lead_grouped).
       'offsite_conversion' and 'onsite_conversion' never match a real action type. */
    sum(case
      when lower(action_type) in ('purchase','lead','complete_registration')
      then coalesce(value,0) else 0 end
    ) as results
  from ASSEMBLEDVIEW.FACEBOOK_ADS.BASIC_AD_SET_ACTIONS
  group by 1,2
),
nr_base (CHANNEL, DATE_DAY, LINE_ITEM_NAME, LINE_ITEM_ID, ENTITY_NAME, ENTITY_ID, CAMPAIGN_NAME, AMOUNT_SPENT, IMPRESSIONS, CLICKS, RESULTS, VIDEO_3S_VIEWS, MAX_FIVETRAN_SYNCED_AT, UPDATED_AT) as (
select
  'Social - Meta' as channel,
  b.date::date as date_day,

  /* Normalise display + join keys — raw Fivetran landing stays immutable. */
  lower(trim(b.adset_name)) as line_item_name,

  /* relabellable id: suffix if present, else fallback to adset_id (always lower) */
  lower(trim(
    coalesce(
      nullif(regexp_substr(b.adset_name, '[^-]+$'), ''),
      b.adset_id::varchar
    )
  )) as line_item_id,

  lower(trim(b.adset_name)) as entity_name,

  /* immutable platform key */
  lower(trim(b.adset_id::varchar)) as entity_id,

  b.campaign_name as campaign_name,

  coalesce(b.spend, 0) as amount_spent,
  coalesce(b.impressions, 0) as impressions,
  coalesce(b.inline_link_clicks, a.action_clicks, 0) as clicks,
  coalesce(a.results, 0) as results,
  coalesce(a.video_3s_views, 0) as video_3s_views,

  b._fivetran_synced as max_fivetran_synced_at,
  current_timestamp() as updated_at
from ASSEMBLEDVIEW.FACEBOOK_ADS.BASIC_AD_SET b
left join actions a
  on b.adset_id = a.adset_id
 and b.date::date = a.date_day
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

-- Read access for checks (CREATE OR REPLACE without COPY GRANTS drops grants).
GRANT SELECT ON VIEW ASSEMBLEDVIEW.MART.VW_PACING_META TO ROLE CLAUDE_RW;
