-- ASSEMBLEDVIEW.MART.VW_PACING_FACT_CM360_DRIFT
-- Read-only check (C-180, B29). One row per CM360 placement and day where
-- MART.PACING_FACT (channel 'Ad Serving - CM360') does not equal its source
-- (DOUBLE_CLICK_CAMPAIGN_MANAGER.CM_360_PACING with the manual rows below)
-- summed per placement and day.
-- No rows means the fact matches its source.
--
-- Key: LOWER(TRIM(PLACEMENT)), the value VW_PACING_CM360 writes as ENTITY_ID
-- and the refresh task stores as PLATFORM_LINE_ITEM_ID.
-- DRIFT_KIND:
--   values_differ      both sides have the key and a metric differs, or the
--                      fact has more than one row for it (FACT_ROWS)
--   missing_in_fact    CM360 has the key and PACING_FACT does not
--   missing_in_source  PACING_FACT has the key and CM360 does not
-- Rows loaded by hand into MART.CM360_MANUAL_ROWS (VW_PACING_CM360 unions
-- them in) are part of the source. A manual file for a line and day replaces
-- raw CM360 on that line and day (SD2, C-438): raw rows on that line and day
-- leave the source, so a fact that still holds them (raw and manual both
-- written) shows as drift, and a replaced raw placement does not.
-- IN_REFRESH_WINDOW: the day is inside the task's 14-day MERGE window, so the
-- next 06:30 run rewrites it. Drift outside the window stays until fixed.
-- IMPRESSIONS_RATIO 4.0 on a values_differ row is the C-180 label map fan-out.
--
-- Authored 2026-11-09 (CD1), manual replacement 2026-11-29 (CD2), not applied.
-- Deploy: migrations/2026-11-29_CD2_drift_view_manual_replaces_raw_ACCOUNTADMIN.sql
-- (same text, with checks). Read by the pacing digest data checks (Tue and Fri)
-- (lib/ops/digest/dataChecks.ts, switch pacing_digest_data_checks, B34).
USE SCHEMA ASSEMBLEDVIEW.MART;

CREATE OR REPLACE VIEW ASSEMBLEDVIEW.MART.VW_PACING_FACT_CM360_DRIFT COPY GRANTS (
  DATE_DAY,
  ENTITY_KEY,
  LINE_ITEM_ID,
  DRIFT_KIND,
  IN_REFRESH_WINDOW,
  FACT_ROWS,
  FACT_IMPRESSIONS,
  SOURCE_IMPRESSIONS,
  IMPRESSIONS_RATIO,
  FACT_CLICKS,
  SOURCE_CLICKS,
  FACT_VIDEO_COMPLETIONS,
  SOURCE_VIDEO_COMPLETIONS,
  FACT_RESULTS,
  SOURCE_RESULTS,
  FACT_UPDATED_AT
) AS
WITH manual AS (
  -- Hand-loaded rows (MART.CM360_MANUAL_ROWS), keyed like raw CM360. LINE_KEY
  -- is the line id VW_PACING_CM360 derives from the placement.
  SELECT
    m.date AS date_day,
    LOWER(TRIM(m.placement)) AS entity_key,
    LOWER(TRIM(COALESCE(NULLIF(REGEXP_SUBSTR(m.placement, '[^-]+$'), ''), m.placement))) AS line_key,
    m.impressions,
    m.clicks,
    m.video_completions,
    m.total_conversions
  FROM ASSEMBLEDVIEW.MART.CM360_MANUAL_ROWS m
),
raw AS (
  -- CM360 as Fivetran lands it, keyed the way VW_PACING_CM360 keys ENTITY_ID.
  SELECT
    p.date::date AS date_day,
    LOWER(TRIM(p.placement)) AS entity_key,
    LOWER(TRIM(COALESCE(NULLIF(REGEXP_SUBSTR(p.placement, '[^-]+$'), ''), p.placement))) AS line_key,
    p.impressions,
    p.clicks,
    p.video_completions,
    p.total_conversions
  FROM ASSEMBLEDVIEW.DOUBLE_CLICK_CAMPAIGN_MANAGER.CM_360_PACING p
  WHERE p.date IS NOT NULL
    AND p.placement IS NOT NULL
    AND TRIM(p.placement) <> ''
),
src AS (
  -- What PACING_FACT should hold: a manual file for a line and day replaces
  -- raw CM360 on that line and day (SD2, C-438), so raw rows there leave the
  -- source and the manual rows stand in. A fact still holding the raw rows
  -- as well (VW_PACING_CM360 unions both) shows as drift.
  SELECT
    u.date_day,
    u.entity_key,
    SUM(u.impressions) AS impressions,
    SUM(u.clicks) AS clicks,
    SUM(u.video_completions) AS video_completions,
    SUM(u.total_conversions) AS results
  FROM (
    SELECT r.date_day, r.entity_key, r.impressions, r.clicks, r.video_completions, r.total_conversions
    FROM raw r
    WHERE NOT EXISTS (
      SELECT 1 FROM manual m
      WHERE m.date_day = r.date_day AND m.line_key = r.line_key
    )
    UNION ALL
    SELECT m.date_day, m.entity_key, m.impressions, m.clicks, m.video_completions, m.total_conversions
    FROM manual m
  ) u
  GROUP BY 1, 2
),
fact AS (
  SELECT
    f.date_day,
    LOWER(TRIM(f.platform_line_item_id)) AS entity_key,
    MAX(f.line_item_id) AS line_item_id,
    COUNT(*) AS fact_rows,
    SUM(f.impressions) AS impressions,
    SUM(f.clicks) AS clicks,
    SUM(f.video_3s_views) AS video_completions,
    SUM(f.results) AS results,
    MAX(f.updated_at) AS updated_at
  FROM ASSEMBLEDVIEW.MART.PACING_FACT f
  WHERE f.channel = 'Ad Serving - CM360'
  GROUP BY 1, 2
),
joined AS (
  SELECT
    COALESCE(f.date_day, s.date_day) AS date_day,
    COALESCE(f.entity_key, s.entity_key) AS entity_key,
    f.line_item_id,
    CASE
      WHEN f.entity_key IS NULL THEN 'missing_in_fact'
      WHEN s.entity_key IS NULL THEN 'missing_in_source'
      ELSE 'values_differ'
    END AS drift_kind,
    f.fact_rows,
    f.impressions AS fact_impressions,
    s.impressions AS source_impressions,
    f.clicks AS fact_clicks,
    s.clicks AS source_clicks,
    f.video_completions AS fact_video_completions,
    s.video_completions AS source_video_completions,
    f.results AS fact_results,
    s.results AS source_results,
    f.updated_at AS fact_updated_at
  FROM fact f
  FULL OUTER JOIN src s
    ON s.date_day = f.date_day
   AND s.entity_key = f.entity_key
)
SELECT
  j.date_day,
  j.entity_key,
  j.line_item_id,
  j.drift_kind,
  j.date_day >= DATEADD(day, -14, CURRENT_DATE()) AS in_refresh_window,
  j.fact_rows,
  j.fact_impressions,
  j.source_impressions,
  ROUND(j.fact_impressions / NULLIF(j.source_impressions, 0), 4) AS impressions_ratio,
  j.fact_clicks,
  j.source_clicks,
  j.fact_video_completions,
  j.source_video_completions,
  j.fact_results,
  j.source_results,
  j.fact_updated_at
FROM joined j
WHERE (
    j.drift_kind <> 'values_differ'
    OR j.fact_rows <> 1
    OR j.fact_impressions IS DISTINCT FROM j.source_impressions
    OR j.fact_clicks IS DISTINCT FROM j.source_clicks
    OR j.fact_video_completions IS DISTINCT FROM j.source_video_completions
    OR ROUND(j.fact_results, 4) IS DISTINCT FROM ROUND(j.source_results, 4)
  );

GRANT SELECT ON VIEW ASSEMBLEDVIEW.MART.VW_PACING_FACT_CM360_DRIFT TO ROLE AV_APP_READ_ROLE;
GRANT SELECT ON VIEW ASSEMBLEDVIEW.MART.VW_PACING_FACT_CM360_DRIFT TO ROLE CLAUDE_RW;
