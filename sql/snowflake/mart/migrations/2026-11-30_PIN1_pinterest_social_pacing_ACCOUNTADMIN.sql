-- PIN1: Pinterest Ads into social pacing (30 Nov 2026).
--   1. Creates MART.VW_PACING_PINTEREST over the Fivetran PINTEREST_ADS schema.
--   2. Adds it to TSK_REFRESH_SOCIAL_PACING_FACT (ALTER TASK ... MODIFY AS, so
--      warehouse, AFTER edge, owner and grants stay as they are).
--   3. One-off backfill of Pinterest from 2026-11-01, because the nightly task
--      only merges 14 days (SML001SM3 has delivered since 10 Nov).
-- Repo copies: views/vw_pacing_pinterest.sql, tasks/tsk_refresh_social_pacing_fact.sql.
-- Run as ACCOUNTADMIN in Snowsight, one block at a time. Stop on any check
-- that does not match. Rollback is at the foot.

USE ROLE ACCOUNTADMIN;
USE WAREHOUSE AV_APP_WH;
USE SCHEMA ASSEMBLEDVIEW.MART;

-- ===================================================================
-- STEP 0: the live task must still match the repo copy this is built from
-- (window, keys, label map join, insert list). Compare by eye; stop if the
-- live body differs from tasks/tsk_refresh_social_pacing_fact.sql apart from
-- the new Pinterest union block. Also note the root and child state.
-- ===================================================================
SELECT GET_DDL('task', 'ASSEMBLEDVIEW.MART.TSK_REFRESH_SOCIAL_PACING_FACT');
SHOW TASKS LIKE 'TSK_%' IN SCHEMA ASSEMBLEDVIEW.MART;
-- Expect TSK_ROOT_DAILY_REFRESH and TSK_REFRESH_SOCIAL_PACING_FACT both "started".

-- ===================================================================
-- BEFORE: the source has landed. Expect SML001SM3 ad groups (NSW, QLD, VIC)
-- from 10 Nov; on 30 Nov: 3 ad groups, $2,843.28, 208,444 paid impressions.
-- ===================================================================
SELECT ad_group_name, count(distinct date) AS days, min(date)::date AS first_day,
       max(date)::date AS last_day, round(sum(spend_in_micro_dollar) / 1e6, 2) AS spend,
       sum(impression_1) AS paid_impressions
FROM ASSEMBLEDVIEW.PINTEREST_ADS.AD_GROUP_REPORT
GROUP BY 1 ORDER BY 1;

-- Nothing for Pinterest in the fact yet. Expect 0.
SELECT count(*) FROM ASSEMBLEDVIEW.MART.SOCIAL_PACING_FACT WHERE channel = 'Social - Pinterest';

-- ===================================================================
-- DO 1: the view
-- ===================================================================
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

-- VIEW CHECK: one row per ad group and day (expect 0 rows), and the line ids.
SELECT entity_id, date_day, count(*) FROM VW_PACING_PINTEREST GROUP BY 1, 2 HAVING count(*) > 1;
SELECT line_item_id, count(*) AS days, round(sum(amount_spent), 2) AS spend, sum(impressions) AS impressions
FROM VW_PACING_PINTEREST GROUP BY 1 ORDER BY 1;
-- Expect sml001sm3 (and an old Smash ad group "interests" with no spend).

-- ===================================================================
-- DO 2: add the view to the nightly social refresh. A child task is changed
-- only while its root is suspended.
-- ===================================================================
ALTER TASK ASSEMBLEDVIEW.MART.TSK_ROOT_DAILY_REFRESH SUSPEND;
ALTER TASK ASSEMBLEDVIEW.MART.TSK_REFRESH_SOCIAL_PACING_FACT SUSPEND;

ALTER TASK ASSEMBLEDVIEW.MART.TSK_REFRESH_SOCIAL_PACING_FACT MODIFY AS
merge into ASSEMBLEDVIEW.MART.SOCIAL_PACING_FACT t
using (
  with unioned as (
    select channel, date_day, line_item_name, line_item_id, entity_name, entity_id,
           campaign_name, amount_spent, impressions, clicks, results, video_3s_views,
           max_fivetran_synced_at::timestamp_ntz as max_fivetran_synced_at
    from ASSEMBLEDVIEW.MART.VW_PACING_TIKTOK
    where date_day >= dateadd(day, -14, current_date())
    union all
    select channel, date_day, line_item_name, line_item_id, entity_name, entity_id,
           campaign_name, amount_spent, impressions, clicks, results, video_3s_views,
           max_fivetran_synced_at::timestamp_ntz
    from ASSEMBLEDVIEW.MART.VW_PACING_META
    where date_day >= dateadd(day, -14, current_date())
    union all
    select channel, date_day, line_item_name, line_item_id, entity_name, entity_id,
           campaign_name, amount_spent, impressions, clicks, results, video_3s_views,
           max_fivetran_synced_at::timestamp_ntz
    from ASSEMBLEDVIEW.MART.VW_PACING_REDDIT
    where date_day >= dateadd(day, -14, current_date())
    union all
    select channel, date_day, line_item_name, line_item_id, entity_name, entity_id,
           campaign_name, amount_spent, impressions, clicks, results, video_3s_views,
           max_fivetran_synced_at::timestamp_ntz
    from ASSEMBLEDVIEW.MART.VW_PACING_PINTEREST
    where date_day >= dateadd(day, -14, current_date())
  ),
  keyed as (
    select channel, date_day,
           lower(trim(entity_id::string)) as platform_line_item_id,
           line_item_id, line_item_name, entity_name, entity_id,
           campaign_name, amount_spent, impressions, clicks, results,
           video_3s_views, max_fivetran_synced_at
    from unioned
    where entity_id is not null and trim(entity_id::string) <> ''
  ),
  relabel as (
    select k.*,
           coalesce(m.line_item_id, k.line_item_id) as final_line_item_id,
           coalesce(m.line_item_name, k.line_item_name) as final_line_item_name
    from keyed k
    left join ASSEMBLEDVIEW.MART.LINE_ITEM_LABEL_MAP m
      on lower(trim(m.channel)) = lower(trim(k.channel))
     and lower(trim(m.platform_line_item_id)) = lower(trim(k.platform_line_item_id))
     and m.is_active = true
  ),
  deduped as (
    select channel, date_day, platform_line_item_id,
           max(final_line_item_id) as line_item_id,
           max(final_line_item_name) as line_item_name,
           max(entity_name) as entity_name, max(entity_id) as entity_id,
           max(campaign_name) as campaign_name,
           sum(amount_spent) as amount_spent, sum(impressions) as impressions,
           sum(clicks) as clicks, sum(results) as results,
           sum(video_3s_views) as video_3s_views,
           max(max_fivetran_synced_at) as max_fivetran_synced_at
    from relabel
    group by 1,2,3
  )
  select *, current_timestamp() as updated_at
  from deduped
) s
on  t.channel = s.channel
and t.date_day = s.date_day
and lower(trim(t.platform_line_item_id)) = lower(trim(s.platform_line_item_id))  -- FIXED
when matched then update set
  t.line_item_id = s.line_item_id, t.line_item_name = s.line_item_name,
  t.entity_name = s.entity_name, t.entity_id = s.entity_id,
  t.campaign_name = s.campaign_name, t.amount_spent = s.amount_spent,
  t.impressions = s.impressions, t.clicks = s.clicks, t.results = s.results,
  t.video_3s_views = s.video_3s_views,
  t.max_fivetran_synced_at = s.max_fivetran_synced_at,
  t.updated_at = current_timestamp()
when not matched then insert (
  channel, date_day, platform_line_item_id, line_item_id, line_item_name,
  entity_name, entity_id, campaign_name, amount_spent, impressions, clicks,
  results, video_3s_views, max_fivetran_synced_at, updated_at
) values (
  s.channel, s.date_day, s.platform_line_item_id, s.line_item_id, s.line_item_name,
  s.entity_name, s.entity_id, s.campaign_name, s.amount_spent, s.impressions,
  s.clicks, s.results, s.video_3s_views, s.max_fivetran_synced_at, current_timestamp()
);

ALTER TASK ASSEMBLEDVIEW.MART.TSK_REFRESH_SOCIAL_PACING_FACT RESUME;
ALTER TASK ASSEMBLEDVIEW.MART.TSK_ROOT_DAILY_REFRESH RESUME;

-- TASK CHECK: both "started" again, and the body names VW_PACING_PINTEREST.
SHOW TASKS LIKE 'TSK_%' IN SCHEMA ASSEMBLEDVIEW.MART;
SELECT contains(GET_DDL('task', 'ASSEMBLEDVIEW.MART.TSK_REFRESH_SOCIAL_PACING_FACT'), 'VW_PACING_PINTEREST') AS has_pinterest;

-- ===================================================================
-- DO 3: one-off backfill from 2026-11-01. The task's own MERGE, Pinterest
-- only. Same keys, so the nightly run updates these rows in place.
-- ===================================================================
MERGE INTO ASSEMBLEDVIEW.MART.SOCIAL_PACING_FACT t
USING (
  WITH keyed AS (
    SELECT channel, date_day,
           lower(trim(entity_id::string)) AS platform_line_item_id,
           line_item_id, line_item_name, entity_name, entity_id,
           campaign_name, amount_spent, impressions, clicks, results,
           video_3s_views, max_fivetran_synced_at::timestamp_ntz AS max_fivetran_synced_at
    FROM ASSEMBLEDVIEW.MART.VW_PACING_PINTEREST
    WHERE date_day >= '2026-11-01'
      AND entity_id IS NOT NULL AND trim(entity_id::string) <> ''
  ),
  relabel AS (
    SELECT k.*,
           coalesce(m.line_item_id, k.line_item_id) AS final_line_item_id,
           coalesce(m.line_item_name, k.line_item_name) AS final_line_item_name
    FROM keyed k
    LEFT JOIN ASSEMBLEDVIEW.MART.LINE_ITEM_LABEL_MAP m
      ON lower(trim(m.channel)) = lower(trim(k.channel))
     AND lower(trim(m.platform_line_item_id)) = lower(trim(k.platform_line_item_id))
     AND m.is_active = TRUE
  ),
  deduped AS (
    SELECT channel, date_day, platform_line_item_id,
           max(final_line_item_id) AS line_item_id,
           max(final_line_item_name) AS line_item_name,
           max(entity_name) AS entity_name, max(entity_id) AS entity_id,
           max(campaign_name) AS campaign_name,
           sum(amount_spent) AS amount_spent, sum(impressions) AS impressions,
           sum(clicks) AS clicks, sum(results) AS results,
           sum(video_3s_views) AS video_3s_views,
           max(max_fivetran_synced_at) AS max_fivetran_synced_at
    FROM relabel
    GROUP BY 1, 2, 3
  )
  SELECT * FROM deduped
) s
ON  t.channel = s.channel
AND t.date_day = s.date_day
AND lower(trim(t.platform_line_item_id)) = lower(trim(s.platform_line_item_id))
WHEN MATCHED THEN UPDATE SET
  t.line_item_id = s.line_item_id, t.line_item_name = s.line_item_name,
  t.entity_name = s.entity_name, t.entity_id = s.entity_id,
  t.campaign_name = s.campaign_name, t.amount_spent = s.amount_spent,
  t.impressions = s.impressions, t.clicks = s.clicks, t.results = s.results,
  t.video_3s_views = s.video_3s_views,
  t.max_fivetran_synced_at = s.max_fivetran_synced_at,
  t.updated_at = current_timestamp()
WHEN NOT MATCHED THEN INSERT (
  channel, date_day, platform_line_item_id, line_item_id, line_item_name,
  entity_name, entity_id, campaign_name, amount_spent, impressions, clicks,
  results, video_3s_views, max_fivetran_synced_at, updated_at
) VALUES (
  s.channel, s.date_day, s.platform_line_item_id, s.line_item_id, s.line_item_name,
  s.entity_name, s.entity_id, s.campaign_name, s.amount_spent, s.impressions,
  s.clicks, s.results, s.video_3s_views, s.max_fivetran_synced_at, current_timestamp()
);

-- AFTER: fact equals view for Pinterest (difference 0).
SELECT f.line_item_id, f.days, f.spend, v.spend AS view_spend, f.spend - v.spend AS difference
FROM (SELECT lower(line_item_id) AS line_item_id, count(distinct date_day) AS days, sum(amount_spent) AS spend
      FROM ASSEMBLEDVIEW.MART.SOCIAL_PACING_FACT WHERE channel = 'Social - Pinterest' GROUP BY 1) f
JOIN (SELECT line_item_id, sum(amount_spent) AS spend
      FROM ASSEMBLEDVIEW.MART.VW_PACING_PINTEREST WHERE date_day >= '2026-11-01' GROUP BY 1) v
  ON v.line_item_id = f.line_item_id;

-- ===================================================================
-- ROLLBACK (only if a check fails)
-- ===================================================================
-- DELETE FROM ASSEMBLEDVIEW.MART.SOCIAL_PACING_FACT WHERE channel = 'Social - Pinterest';
-- Task: suspend the root, MODIFY AS the body from GET_DDL in STEP 0, resume
-- the child, then the root.
-- DROP VIEW ASSEMBLEDVIEW.MART.VW_PACING_PINTEREST;
