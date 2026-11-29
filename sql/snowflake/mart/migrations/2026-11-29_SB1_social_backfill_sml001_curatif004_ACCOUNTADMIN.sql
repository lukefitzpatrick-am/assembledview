-- SB1: one-off backfill of MART.SOCIAL_PACING_FACT for two lines whose ad
-- accounts were added to Fivetran late (Patch Adams, 29 Nov 2026).
--   PART A  sml001sm1     Simmone Logue Meta, from 2026-11-01 (account added 29 Nov)
--   PART B  curatif004sm2 Curatif TikTok 7566787194846003201, from 2026-09-01
--           (run only after the account is in the Fivetran TikTok connector and synced)
--
-- Why: TSK_REFRESH_SOCIAL_PACING_FACT merges a 14-day window only, so spend
-- older than 14 days never reaches the fact once Fivetran has synced it.
-- This is the task's own MERGE (sql/snowflake/mart/tasks/
-- tsk_refresh_social_pacing_fact.sql) with the window widened to the line's
-- start and filtered to the one line. Same keys, same label map, so a later
-- nightly run updates these rows in place; nothing is double counted.
--
-- Run as ACCOUNTADMIN in Snowsight, one block at a time: BEFORE, DO, AFTER.
-- Each part is independent. Re-running is safe (MERGE on channel, day,
-- platform id). Rollback: the DELETE at the foot of each part.

USE ROLE ACCOUNTADMIN;
USE WAREHOUSE AV_APP_WH;
USE SCHEMA ASSEMBLEDVIEW.MART;

-- ===================================================================
-- STEP 0 (both parts): the task text in production must still match the
-- repo copy this file is built from. Compare the MERGE body by eye; stop if
-- the window, keys or label map join differ.
-- ===================================================================
SELECT GET_DDL('task', 'ASSEMBLEDVIEW.MART.TSK_REFRESH_SOCIAL_PACING_FACT');

-- ===================================================================
-- PART A: sml001sm1 (Social - Meta), from 2026-11-01
-- ===================================================================

-- A BEFORE 1: is the Meta spend in the view at all? Expect rows from early
-- November with ad set names ending in -sml001sm1. Zero rows means Fivetran
-- has not synced the account yet, or the ad set names lack the suffix: stop.
SELECT date_day, line_item_id, entity_id, entity_name, amount_spent, impressions
FROM ASSEMBLEDVIEW.MART.VW_PACING_META
WHERE date_day >= '2026-11-01'
  AND (line_item_id = 'sml001sm1' OR entity_name ILIKE '%sml001%' OR campaign_name ILIKE '%simmone%')
ORDER BY date_day, entity_id;

-- A BEFORE 2: no duplicate active label map row for these ad sets (C-180).
-- Expect 0 rows.
SELECT m.channel, m.platform_line_item_id, COUNT(*) AS active_rows
FROM ASSEMBLEDVIEW.MART.LINE_ITEM_LABEL_MAP m
WHERE m.is_active = TRUE
  AND lower(trim(m.channel)) = 'social - meta'
  AND lower(trim(m.platform_line_item_id)) IN (
    SELECT DISTINCT lower(trim(entity_id::string)) FROM ASSEMBLEDVIEW.MART.VW_PACING_META
    WHERE date_day >= '2026-11-01' AND line_item_id = 'sml001sm1')
GROUP BY 1, 2
HAVING COUNT(*) > 1;

-- A BEFORE 3: what the fact holds now (note the totals).
SELECT COUNT(*) AS days, MIN(date_day) AS first_day, MAX(date_day) AS last_day,
       SUM(amount_spent) AS spend, SUM(impressions) AS impressions
FROM ASSEMBLEDVIEW.MART.SOCIAL_PACING_FACT
WHERE lower(line_item_id) = 'sml001sm1';

-- A DO
MERGE INTO ASSEMBLEDVIEW.MART.SOCIAL_PACING_FACT t
USING (
  WITH keyed AS (
    SELECT channel, date_day,
           lower(trim(entity_id::string)) AS platform_line_item_id,
           line_item_id, line_item_name, entity_name, entity_id,
           campaign_name, amount_spent, impressions, clicks, results,
           video_3s_views, max_fivetran_synced_at::timestamp_ntz AS max_fivetran_synced_at
    FROM ASSEMBLEDVIEW.MART.VW_PACING_META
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
    WHERE lower(final_line_item_id) = 'sml001sm1'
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

-- A AFTER: the fact now starts at the line's first live day and its spend
-- equals the view's spend for the same days (difference 0).
SELECT f.days, f.first_day, f.last_day, f.spend, v.spend AS view_spend, f.spend - v.spend AS difference
FROM (SELECT COUNT(DISTINCT date_day) AS days, MIN(date_day) AS first_day, MAX(date_day) AS last_day,
             SUM(amount_spent) AS spend
      FROM ASSEMBLEDVIEW.MART.SOCIAL_PACING_FACT WHERE lower(line_item_id) = 'sml001sm1') f,
     (SELECT SUM(amount_spent) AS spend FROM ASSEMBLEDVIEW.MART.VW_PACING_META
      WHERE date_day >= '2026-11-01' AND line_item_id = 'sml001sm1') v;

-- A ROLLBACK (only if AFTER looks wrong): removes rows this backfill wrote
-- before the 14-day window; the nightly task refills the recent days.
-- DELETE FROM ASSEMBLEDVIEW.MART.SOCIAL_PACING_FACT
-- WHERE lower(line_item_id) = 'sml001sm1' AND date_day < dateadd(day, -14, current_date());

-- ===================================================================
-- PART B: curatif004sm2 (Social - TikTok), from 2026-09-01
-- Run only once account 7566787194846003201 is in the Fivetran TikTok
-- connector and has finished its first sync.
-- ===================================================================

-- B BEFORE 1: the account has landed. Expect one row.
SELECT * FROM ASSEMBLEDVIEW.TIKTOK_ADS.ADVERTISER WHERE id::string = '7566787194846003201';

-- B BEFORE 2: Curatif spend in the view under the line id. Zero rows means
-- the ad group names don't end in -curatif004sm2: stop and check naming.
SELECT date_day, line_item_id, entity_id, entity_name, amount_spent, impressions
FROM ASSEMBLEDVIEW.MART.VW_PACING_TIKTOK
WHERE date_day >= '2026-09-01'
  AND (line_item_id = 'curatif004sm2' OR entity_name ILIKE '%curatif%')
ORDER BY date_day, entity_id;

-- B BEFORE 3: duplicate active label map rows (C-180). Expect 0 rows.
SELECT m.channel, m.platform_line_item_id, COUNT(*) AS active_rows
FROM ASSEMBLEDVIEW.MART.LINE_ITEM_LABEL_MAP m
WHERE m.is_active = TRUE
  AND lower(trim(m.platform_line_item_id)) IN (
    SELECT DISTINCT lower(trim(entity_id::string)) FROM ASSEMBLEDVIEW.MART.VW_PACING_TIKTOK
    WHERE date_day >= '2026-09-01' AND line_item_id = 'curatif004sm2')
GROUP BY 1, 2
HAVING COUNT(*) > 1;

-- B BEFORE 4: what the fact holds now (expect nothing).
SELECT COUNT(*) AS days, SUM(amount_spent) AS spend
FROM ASSEMBLEDVIEW.MART.SOCIAL_PACING_FACT
WHERE lower(line_item_id) = 'curatif004sm2';

-- B DO
MERGE INTO ASSEMBLEDVIEW.MART.SOCIAL_PACING_FACT t
USING (
  WITH keyed AS (
    SELECT channel, date_day,
           lower(trim(entity_id::string)) AS platform_line_item_id,
           line_item_id, line_item_name, entity_name, entity_id,
           campaign_name, amount_spent, impressions, clicks, results,
           video_3s_views, max_fivetran_synced_at::timestamp_ntz AS max_fivetran_synced_at
    FROM ASSEMBLEDVIEW.MART.VW_PACING_TIKTOK
    WHERE date_day >= '2026-09-01'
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
    WHERE lower(final_line_item_id) = 'curatif004sm2'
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

-- B AFTER: difference 0 between fact and view.
SELECT f.days, f.first_day, f.last_day, f.spend, v.spend AS view_spend, f.spend - v.spend AS difference
FROM (SELECT COUNT(DISTINCT date_day) AS days, MIN(date_day) AS first_day, MAX(date_day) AS last_day,
             SUM(amount_spent) AS spend
      FROM ASSEMBLEDVIEW.MART.SOCIAL_PACING_FACT WHERE lower(line_item_id) = 'curatif004sm2') f,
     (SELECT SUM(amount_spent) AS spend FROM ASSEMBLEDVIEW.MART.VW_PACING_TIKTOK
      WHERE date_day >= '2026-09-01' AND line_item_id = 'curatif004sm2') v;

-- B ROLLBACK (only if AFTER looks wrong):
-- DELETE FROM ASSEMBLEDVIEW.MART.SOCIAL_PACING_FACT
-- WHERE lower(line_item_id) = 'curatif004sm2' AND date_day < dateadd(day, -14, current_date());
