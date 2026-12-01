-- =============================================================================
-- NR4 (D2, C-480): what moves when last segment platforms find the line id
-- anywhere in the name. READ ONLY. Run in Snowsight BEFORE
-- 2026-12-01_NR4_last_segment_lookup_ACCOUNTADMIN.sql, any role that reads MART
-- (CLAUDE_RW is enough). Run it again after: expect 0 rows.
--
-- old_id = the id the live view gives today (last hyphen segment).
-- new_id = the one published line id among the name's whole segments; none, or
--          two or more different ones, = old_id unchanged.
-- An entity with an active LINE_ITEM_LABEL_MAP row does not move (the map wins);
-- it is listed with has_map = TRUE.
-- Expect: only "newly matched" (copies, "-v2" and similar edits after the id).
-- "moves to another line" means a name whose last segment was a published id
-- also carries a different published id: stop and send it.
-- =============================================================================
USE SCHEMA ASSEMBLEDVIEW.MART;

WITH published AS (
  SELECT LOWER(TRIM(line_item_id)) AS id, ANY_VALUE(LOWER(TRIM(mba_number))) AS mba,
         BOOLOR_AGG(COALESCE(fixed_cost_media, FALSE)) AS fixed_cost
  FROM ASSEMBLEDVIEW.MART.XANO_LINE_ITEMS_SNAPSHOT WHERE TRIM(line_item_id) <> '' GROUP BY 1
),
src AS (
  SELECT channel, date_day, LOWER(TRIM(entity_id::string)) AS pid, LOWER(TRIM(line_item_name)) AS nm,
         LOWER(TRIM(line_item_id)) AS old_id, amount_spent, impressions FROM ASSEMBLEDVIEW.MART.VW_PACING_META
  UNION ALL SELECT channel, date_day, LOWER(TRIM(entity_id::string)), LOWER(TRIM(line_item_name)),
         LOWER(TRIM(line_item_id)), amount_spent, impressions FROM ASSEMBLEDVIEW.MART.VW_PACING_TIKTOK
  UNION ALL SELECT channel, date_day, LOWER(TRIM(entity_id::string)), LOWER(TRIM(line_item_name)),
         LOWER(TRIM(line_item_id)), amount_spent, impressions FROM ASSEMBLEDVIEW.MART.VW_PACING_REDDIT
  UNION ALL SELECT channel, date_day, LOWER(TRIM(entity_id::string)), LOWER(TRIM(line_item_name)),
         LOWER(TRIM(line_item_id)), amount_spent, impressions FROM ASSEMBLEDVIEW.MART.VW_PACING_PINTEREST
  UNION ALL SELECT channel, date_day, LOWER(TRIM(entity_id::string)), LOWER(TRIM(line_item_name)),
         LOWER(TRIM(line_item_id)), amount_spent, impressions FROM ASSEMBLEDVIEW.MART.VW_PACING_CM360
  UNION ALL SELECT channel, date_day, LOWER(TRIM(platform_line_item_id::string)), LOWER(TRIM(line_item_name)),
         LOWER(TRIM(line_item_id)), amount_spent, impressions FROM ASSEMBLEDVIEW.MART.VW_PACING_GOOGLE_SEARCH_DAILY
),
name_seg AS (
  SELECT n.nm,
         COALESCE(REGEXP_SUBSTR(t.value::string, '^([a-z][a-z0-9]*[0-9]{3}(prod|pb|pa|pd|po|pv|ml|tv|np|sm|ra|mg|cn|dd|da|dv|bv|it|se|oh|in)[0-9]+)[a-z]', 1, 1, 'e', 1), t.value::string) AS seg
  FROM (SELECT DISTINCT nm FROM src WHERE nm IS NOT NULL) n,
       LATERAL SPLIT_TO_TABLE(REGEXP_REPLACE(n.nm, '[^a-z0-9]+', ' '), ' ') t
  WHERE t.value <> ''
),
name_hit AS (
  SELECT g.nm, COUNT(DISTINCT p.id) AS n, MIN(p.id) AS id
  FROM name_seg g JOIN published p ON p.id = g.seg GROUP BY g.nm
),
map_one AS (
  SELECT DISTINCT LOWER(TRIM(channel)) AS ch, LOWER(TRIM(platform_line_item_id)) AS pid
  FROM ASSEMBLEDVIEW.MART.LINE_ITEM_LABEL_MAP WHERE is_active = TRUE
),
cmp AS (
  SELECT s.*, CASE WHEN h.n = 1 THEN h.id ELSE s.old_id END AS new_id, m.pid IS NOT NULL AS has_map
  FROM src s
  LEFT JOIN name_hit h ON h.nm = s.nm
  LEFT JOIN map_one m ON m.ch = LOWER(TRIM(s.channel)) AND m.pid = s.pid
)
SELECT c.channel,
       COALESCE(pn.mba, po.mba) AS mba,
       CASE WHEN po.id IS NULL THEN 'newly matched' ELSE 'moves to another line' END AS change,
       c.has_map,
       BOOLOR_AGG(COALESCE(pn.fixed_cost, FALSE)) AS includes_fixed_cost_line,
       COUNT(DISTINCT c.pid) AS entities,
       COUNT(*) AS day_rows,
       ROUND(SUM(c.amount_spent), 2) AS spend_all_time,
       ROUND(SUM(IFF(c.date_day >= DATEADD(day, -14, CURRENT_DATE()), c.amount_spent, 0)), 2) AS spend_last_14_days,
       SUM(c.impressions) AS impressions,
       MIN(c.date_day) AS first_day, MAX(c.date_day) AS last_day,
       ANY_VALUE(c.nm) AS example_name, ANY_VALUE(c.old_id) AS example_old_id, ANY_VALUE(c.new_id) AS example_new_id
FROM cmp c
LEFT JOIN published po ON po.id = c.old_id
LEFT JOIN published pn ON pn.id = c.new_id
WHERE c.new_id <> c.old_id
GROUP BY 1, 2, 3, 4
ORDER BY spend_all_time DESC;
