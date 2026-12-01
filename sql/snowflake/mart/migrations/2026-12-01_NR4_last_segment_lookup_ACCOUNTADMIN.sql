-- =============================================================================
-- NR4 (naming decision D2, Luke 1 Dec 2026; C-480): last segment platforms find
-- the line id anywhere in the name. Run as ACCOUNTADMIN in Snowsight, top to
-- bottom. Replaces six views; no table changes, no data written.
-- AUTHOR ONLY: not run, not tested against live Snowflake (connector sign-in
-- expired). Same view text as the six files in sql/snowflake/mart/views (those
-- stay the source; lib/snowflake/__tests__/lastSegmentLookup.nr4.test.ts keeps
-- them equal).
-- =============================================================================
-- Why
--   Meta, TikTok, Reddit, Pinterest, CM360 and Google Search/Shopping/PMax took
--   everything after the last hyphen as the line id, so a duplicated ad set
--   ("... boss010sm1 - Copy") or an added "-v2" read as "copy" / "v2" and its
--   delivery went unmatched.
--
-- What changes
--   When exactly one published line id (XANO_LINE_ITEMS_SNAPSHOT) is among the
--   name's whole segments, that is the line id. Otherwise (none, or two or more
--   different ones) the last segment is read exactly as before. ENTITY_ID,
--   PLATFORM_LINE_ITEM_ID and every other column are unchanged; the fact tables
--   key on the platform id, and LINE_ITEM_LABEL_MAP still wins downstream.
--   Same rule as lib/mediaplan/lineIdInName.ts and the NR2 views (C-459).
--   A name whose last segment is already a published id gives the same id.
--
-- What moves when it runs (size it first with
-- 2026-12-01_NR4_last_segment_before_after_SELECT.sql)
--   * SOCIAL_PACING_FACT, PACING_FACT (CM360) and SEARCH_PACING_FACT: the next
--     refresh moves the last 14 days (search: its DAYS_BACK window) of edited
--     names onto their lines. Delivered spend on those lines rises; that is the
--     correction. Older rows keep their old id (relabel them on the Unmapped
--     list if they matter).
--   * Fixed cost margin reads SOCIAL_PACING_FACT and SEARCH_PACING_FACT, so it
--     follows the refresh. Fixed cost reported spend (FC10) follows PACING_FACT.
--
-- Re-run safety
--   CREATE OR REPLACE ... COPY GRANTS keeps grants; the GRANTs are idempotent.
--   Meta, TikTok, Reddit, Pinterest and Google had no COPY GRANTS; they have now.
--
-- Rollback
--   Re-run the Before a) GET_DDL output for each view.
-- =============================================================================
USE ROLE ACCOUNTADMIN;
USE WAREHOUSE AV_APP_WH;
USE SCHEMA ASSEMBLEDVIEW.MART;

-- ----- Before ----------------------------------------------------------------
-- a) Save the live text and compare it with the repo files (stop if a view has
--    changed since the capture date in its file header):
-- SELECT GET_DDL('VIEW', 'ASSEMBLEDVIEW.MART.VW_PACING_META');
-- SELECT GET_DDL('VIEW', 'ASSEMBLEDVIEW.MART.VW_PACING_TIKTOK');
-- SELECT GET_DDL('VIEW', 'ASSEMBLEDVIEW.MART.VW_PACING_REDDIT');
-- SELECT GET_DDL('VIEW', 'ASSEMBLEDVIEW.MART.VW_PACING_PINTEREST');
-- SELECT GET_DDL('VIEW', 'ASSEMBLEDVIEW.MART.VW_PACING_CM360');
-- SELECT GET_DDL('VIEW', 'ASSEMBLEDVIEW.MART.VW_PACING_GOOGLE_SEARCH_DAILY');
-- b) Run 2026-12-01_NR4_last_segment_before_after_SELECT.sql. Expect only
--    "newly matched" rows. Any "moves to another line": stop and send it.
-- d) Speed. The name lookup reads every name in each view's history, so the
--    14-day refresh filter cannot narrow it. Time this before and after; if a
--    view is more than about 3 times slower, roll back (Before a) and send the
--    query profile:
-- SELECT COUNT(*) FROM VW_PACING_CM360 WHERE date_day >= DATEADD(day, -14, CURRENT_DATE());
-- SELECT COUNT(*) FROM VW_PACING_GOOGLE_SEARCH_DAILY WHERE date_day >= DATEADD(day, -14, CURRENT_DATE());
-- SELECT COUNT(*) FROM VW_PACING_META WHERE date_day >= DATEADD(day, -14, CURRENT_DATE());
-- c) Row counts, to compare after (same rows, only ids move):
-- SELECT 'meta', COUNT(*) FROM VW_PACING_META UNION ALL SELECT 'tiktok', COUNT(*) FROM VW_PACING_TIKTOK
-- UNION ALL SELECT 'reddit', COUNT(*) FROM VW_PACING_REDDIT UNION ALL SELECT 'pinterest', COUNT(*) FROM VW_PACING_PINTEREST
-- UNION ALL SELECT 'cm360', COUNT(*) FROM VW_PACING_CM360 UNION ALL SELECT 'google', COUNT(*) FROM VW_PACING_GOOGLE_SEARCH_DAILY;

-- ----- VW_PACING_META ----------------------------------------------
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

-- ----- VW_PACING_TIKTOK --------------------------------------------
create or replace view VW_PACING_TIKTOK COPY GRANTS (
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
with latest_adgroup as (
  select
    adgroup_id,
    adgroup_name,
    campaign_id,
    updated_at,
    row_number() over (partition by adgroup_id order by updated_at desc) as rn
  from ASSEMBLEDVIEW.TIKTOK_ADS.ADGROUP_HISTORY
),
nr_base (CHANNEL, DATE_DAY, LINE_ITEM_NAME, LINE_ITEM_ID, ENTITY_NAME, ENTITY_ID, CAMPAIGN_NAME, AMOUNT_SPENT, IMPRESSIONS, CLICKS, RESULTS, VIDEO_3S_VIEWS, MAX_FIVETRAN_SYNCED_AT, UPDATED_AT) as (
select
  'Social - TikTok' as channel,
  r.stat_time_day::date as date_day,

  /* Normalise display + join keys — raw Fivetran landing stays immutable. */
  lower(trim(h.adgroup_name)) as line_item_name,

  /* relabellable id: suffix if present, else fallback to adgroup_id (always lower) */
  lower(trim(
    coalesce(
      nullif(regexp_substr(h.adgroup_name, '[^-]+$'), ''),
      r.adgroup_id::varchar
    )
  )) as line_item_id,

  lower(trim(h.adgroup_name)) as entity_name,

  /* immutable platform key */
  lower(trim(r.adgroup_id::varchar)) as entity_id,

  /* optional: you can swap this to campaign name if you have it available */
  coalesce(h.campaign_id::varchar, null) as campaign_name,

  coalesce(r.spend, 0) as amount_spent,
  coalesce(r.impressions, 0) as impressions,
  coalesce(r.clicks, 0) as clicks,
  coalesce(r.conversion, 0) as results,
  coalesce(r.video_watched_2_s, 0) as video_3s_views,

  r._fivetran_synced as max_fivetran_synced_at,
  current_timestamp() as updated_at
from ASSEMBLEDVIEW.TIKTOK_ADS.ADGROUP_REPORT_DAILY r
left join latest_adgroup h
  on r.adgroup_id = h.adgroup_id
 and h.rn = 1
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
GRANT SELECT ON VIEW ASSEMBLEDVIEW.MART.VW_PACING_TIKTOK TO ROLE CLAUDE_RW;

-- ----- VW_PACING_REDDIT --------------------------------------------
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
GRANT SELECT ON VIEW ASSEMBLEDVIEW.MART.VW_PACING_REDDIT TO ROLE CLAUDE_RW;

-- ----- VW_PACING_PINTEREST -----------------------------------------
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
GRANT SELECT ON VIEW ASSEMBLEDVIEW.MART.VW_PACING_PINTEREST TO ROLE CLAUDE_RW;

-- ----- VW_PACING_CM360 ---------------------------------------------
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
GRANT SELECT ON VIEW ASSEMBLEDVIEW.MART.VW_PACING_CM360 TO ROLE CLAUDE_RW;

-- ----- VW_PACING_GOOGLE_SEARCH_DAILY -------------------------------
create or replace view VW_PACING_GOOGLE_SEARCH_DAILY COPY GRANTS (
	CHANNEL,
	DATE_DAY,
	CUSTOMER_ID,
	CAMPAIGN_NAME,
	LINE_ITEM_NAME,
	LINE_ITEM_ID,
	PLATFORM_LINE_ITEM_ID,
	CAMPAIGN_ID,
	AMOUNT_SPENT,
	IMPRESSIONS,
	CLICKS,
	CONVERSIONS,
	REVENUE,
	TOP_IMPRESSION_PERCENTAGE,
	ABSOLUTE_TOP_IMPRESSION_PERCENTAGE,
	MAX_FIVETRAN_SYNCED_AT,
	UPDATED_AT
) as
with

-- ─── SEARCH BRANCH ───────────────────────────────────────────────────────────

keyword_rollup as (
    select
        cast(s.DATE as date)                            as DATE_DAY,
        s.CAMPAIGN_ID::string                           as CAMPAIGN_ID,
        s.AD_GROUP_ID::string                           as AD_GROUP_ID,
        s.CUSTOMER_ID::string                           as CUSTOMER_ID,
        sum(coalesce(s.COST_MICROS, 0)) / 1000000.0    as AMOUNT_SPENT,
        sum(coalesce(s.IMPRESSIONS, 0))                 as IMPRESSIONS,
        sum(coalesce(s.CLICKS, 0))                      as CLICKS,
        avg(s.TOP_IMPRESSION_PERCENTAGE)                as TOP_IMPRESSION_PERCENTAGE,
        avg(s.ABSOLUTE_TOP_IMPRESSION_PERCENTAGE)       as ABSOLUTE_TOP_IMPRESSION_PERCENTAGE,
        max(s._FIVETRAN_SYNCED)::timestamp_ntz          as MAX_FIVETRAN_SYNCED_AT
    from ASSEMBLEDVIEW.GOOGLE_ADS.SEARCH_KEYWORD_STATS s
    group by 1, 2, 3, 4
),

adgroup_conv_rollup as (
    select
        cast(a.DATE as date)                            as DATE_DAY,
        a.CAMPAIGN_ID::string                           as CAMPAIGN_ID,
        a.ID::string                                    as AD_GROUP_ID,
        sum(coalesce(a.CONVERSIONS, 0))                 as CONVERSIONS,
        sum(coalesce(a.CONVERSIONS_VALUE, 0))           as REVENUE
    from ASSEMBLEDVIEW.GOOGLE_ADS.AD_GROUP_STATS a
    group by 1, 2, 3
),

combined as (
    select
        k.DATE_DAY,
        k.CAMPAIGN_ID,
        k.AD_GROUP_ID,
        k.CUSTOMER_ID,
        k.AMOUNT_SPENT,
        k.IMPRESSIONS,
        k.CLICKS,
        coalesce(c.CONVERSIONS, 0)                      as CONVERSIONS,
        coalesce(c.REVENUE, 0)                          as REVENUE,
        k.TOP_IMPRESSION_PERCENTAGE,
        k.ABSOLUTE_TOP_IMPRESSION_PERCENTAGE,
        k.MAX_FIVETRAN_SYNCED_AT
    from keyword_rollup k
    left join adgroup_conv_rollup c
        on  c.DATE_DAY    = k.DATE_DAY
        and c.CAMPAIGN_ID = k.CAMPAIGN_ID
        and c.AD_GROUP_ID = k.AD_GROUP_ID
),

named as (
    select
        'Search - Google Ads'                                               as CHANNEL,
        c.DATE_DAY,
        c.CUSTOMER_ID,
        g.CAMPAIGN_NAME,
        /* Normalise display + plan-code suffix — raw Google Ads landing stays immutable. */
        lower(trim(g.AD_GROUP_NAME))                                        as LINE_ITEM_NAME,
        lower(trim(regexp_substr(g.AD_GROUP_NAME, '[^-]+$')))               as LINE_ITEM_ID,
        c.AD_GROUP_ID                                                       as PLATFORM_LINE_ITEM_ID,
        c.CAMPAIGN_ID,
        c.AMOUNT_SPENT,
        c.IMPRESSIONS,
        c.CLICKS,
        c.CONVERSIONS,
        c.REVENUE,
        c.TOP_IMPRESSION_PERCENTAGE,
        c.ABSOLUTE_TOP_IMPRESSION_PERCENTAGE,
        c.MAX_FIVETRAN_SYNCED_AT,
        current_timestamp()                                                 as UPDATED_AT
    from combined c
    left join ASSEMBLEDVIEW.MART.VW_GOOGLE_AD_GROUP_LATEST g
        on g.AD_GROUP_ID = c.AD_GROUP_ID
),

-- ─── SHOPPING BRANCH ─────────────────────────────────────────────────────────

-- Get the current active name record for each Shopping ad group
shopping_adgroup_latest as (
    select
        ID::string                                      as AD_GROUP_ID,
        NAME                                            as AD_GROUP_NAME,
        CAMPAIGN_ID::string                             as CAMPAIGN_ID,
        CAMPAIGN_NAME
    from ASSEMBLEDVIEW.GOOGLE_ADS.AD_GROUP_HISTORY
    where TYPE = 'SHOPPING_PRODUCT_ADS'
      and _FIVETRAN_ACTIVE = true
),

-- Get the set of Shopping campaign IDs to filter AD_GROUP_STATS
shopping_campaign_ids as (
    select distinct CAMPAIGN_ID
    from shopping_adgroup_latest
),

-- Roll up AD_GROUP_STATS for Shopping ad groups only
shopping_stats as (
    select
        cast(a.DATE as date)                            as DATE_DAY,
        a.CAMPAIGN_ID::string                           as CAMPAIGN_ID,
        a.ID::string                                    as AD_GROUP_ID,
        a.CUSTOMER_ID::string                           as CUSTOMER_ID,
        sum(coalesce(a.COST_MICROS, 0)) / 1000000.0    as AMOUNT_SPENT,
        sum(coalesce(a.IMPRESSIONS, 0))                 as IMPRESSIONS,
        sum(coalesce(a.CLICKS, 0))                      as CLICKS,
        sum(coalesce(a.CONVERSIONS, 0))                 as CONVERSIONS,
        sum(coalesce(a.CONVERSIONS_VALUE, 0))           as REVENUE,
        max(a._FIVETRAN_SYNCED)::timestamp_ntz          as MAX_FIVETRAN_SYNCED_AT
    from ASSEMBLEDVIEW.GOOGLE_ADS.AD_GROUP_STATS a
    where a.CAMPAIGN_ID::string in (select CAMPAIGN_ID from shopping_campaign_ids)
    group by 1, 2, 3, 4
),

shopping as (
    select
        'Shopping - Google Ads'                                             as CHANNEL,
        s.DATE_DAY,
        s.CUSTOMER_ID,
        g.CAMPAIGN_NAME,
        lower(trim(g.AD_GROUP_NAME))                                        as LINE_ITEM_NAME,
        lower(trim(regexp_substr(g.AD_GROUP_NAME, '[^-]+$')))               as LINE_ITEM_ID,
        s.AD_GROUP_ID                                                       as PLATFORM_LINE_ITEM_ID,
        s.CAMPAIGN_ID,
        s.AMOUNT_SPENT,
        s.IMPRESSIONS,
        s.CLICKS,
        s.CONVERSIONS,
        s.REVENUE,
        NULL::float                                                         as TOP_IMPRESSION_PERCENTAGE,
        NULL::float                                                         as ABSOLUTE_TOP_IMPRESSION_PERCENTAGE,
        s.MAX_FIVETRAN_SYNCED_AT,
        current_timestamp()                                                 as UPDATED_AT
    from shopping_stats s
    left join shopping_adgroup_latest g
        on g.AD_GROUP_ID = s.AD_GROUP_ID
),

-- ─── PMAX BRANCH ─────────────────────────────────────────────────────────────

pmax as (
    select
        'PMax - Google Ads'                                                 as CHANNEL,
        cast(DATE as date)                                                  as DATE_DAY,
        CUSTOMER_ID::string                                                 as CUSTOMER_ID,
        CAMPAIGN_NAME,
        lower(trim(NAME))                                                   as LINE_ITEM_NAME,
        lower(trim(regexp_substr(NAME, '[^-]+$')))                          as LINE_ITEM_ID,
        ID::string                                                          as PLATFORM_LINE_ITEM_ID,
        CAMPAIGN_ID::string                                                 as CAMPAIGN_ID,
        sum(coalesce(COST_MICROS, 0)) / 1000000.0                          as AMOUNT_SPENT,
        sum(coalesce(IMPRESSIONS, 0))                                       as IMPRESSIONS,
        sum(coalesce(CLICKS, 0))                                            as CLICKS,
        sum(coalesce(CONVERSIONS, 0))                                       as CONVERSIONS,
        sum(coalesce(CONVERSIONS_VALUE, 0))                                 as REVENUE,
        NULL::float                                                         as TOP_IMPRESSION_PERCENTAGE,
        NULL::float                                                         as ABSOLUTE_TOP_IMPRESSION_PERCENTAGE,
        max(_FIVETRAN_SYNCED)::timestamp_ntz                                as MAX_FIVETRAN_SYNCED_AT,
        current_timestamp()                                                 as UPDATED_AT
    from ASSEMBLEDVIEW.GOOGLE_ADS.ASSET_GROUP
    group by
        cast(DATE as date),
        CUSTOMER_ID::string,
        CAMPAIGN_NAME,
        NAME,
        ID::string,
        CAMPAIGN_ID::string
),
nr_base (CHANNEL, DATE_DAY, CUSTOMER_ID, CAMPAIGN_NAME, LINE_ITEM_NAME, LINE_ITEM_ID, PLATFORM_LINE_ITEM_ID, CAMPAIGN_ID, AMOUNT_SPENT, IMPRESSIONS, CLICKS, CONVERSIONS, REVENUE, TOP_IMPRESSION_PERCENTAGE, ABSOLUTE_TOP_IMPRESSION_PERCENTAGE, MAX_FIVETRAN_SYNCED_AT, UPDATED_AT) as (
select * from named

union all

select * from shopping

union all

select * from pmax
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
  b.CUSTOMER_ID,
  b.CAMPAIGN_NAME,
  b.LINE_ITEM_NAME,
  case when h.n = 1 then h.id else b.LINE_ITEM_ID end,
  b.PLATFORM_LINE_ITEM_ID,
  b.CAMPAIGN_ID,
  b.AMOUNT_SPENT,
  b.IMPRESSIONS,
  b.CLICKS,
  b.CONVERSIONS,
  b.REVENUE,
  b.TOP_IMPRESSION_PERCENTAGE,
  b.ABSOLUTE_TOP_IMPRESSION_PERCENTAGE,
  b.MAX_FIVETRAN_SYNCED_AT,
  b.UPDATED_AT
from nr_base b
left join nr_name_hit h on h.nm = lower(trim(b.LINE_ITEM_NAME));
GRANT SELECT ON VIEW ASSEMBLEDVIEW.MART.VW_PACING_GOOGLE_SEARCH_DAILY TO ROLE CLAUDE_RW;

-- ----- After -----------------------------------------------------------------
-- a) Same counts as Before c), and the Before d) timings are close.
-- b) The before/after SELECT now returns 0 rows.
-- c) The next social, pacing and search refreshes apply it to recent days.
