-- =============================================================================
-- NR2 (C-447): what moves when the line id lookup goes live. READ ONLY.
-- Run in Snowsight BEFORE 2026-11-29_NR2_line_id_lookup_ACCOUNTADMIN.sql, any
-- role that reads MART (CLAUDE_RW is enough). Run it again after, and expect
-- block 1 to return 0 rows (the live views then give the new ids).
--
-- old_id = the id the live view gives today (3 to 6 letter rule).
-- new_id = the NR2 rule on the same name: the one published line id among the
--          name's whole segments; two or more = ambiguous (the entity key,
--          unmatched); none = the views' fallback (old style, then a whole
--          id-shaped segment, then the entity key), as the new views do.
-- An entity with an active LINE_ITEM_LABEL_MAP row does not move in pacing
-- (the map wins); it is listed with has_map = TRUE so you can see it.
-- Expect: Penfolds (penfold...), Challen, Curatif, Locshed, Mitchwin, M1traf,
-- IWD2026 rows going from not matched to newly matched; expect 0 rows that go
-- from matched to another line or to unmatched. Anything else: stop and send it.
-- =============================================================================
USE SCHEMA ASSEMBLEDVIEW.MART;

-- 1. Per client (MBA) and kind of change: entities, day rows and dollars.
WITH published AS (
  SELECT LOWER(TRIM(line_item_id)) AS id, ANY_VALUE(LOWER(TRIM(mba_number))) AS mba,
         BOOLOR_AGG(COALESCE(fixed_cost_media, FALSE)) AS fixed_cost
  FROM ASSEMBLEDVIEW.MART.XANO_LINE_ITEMS_SNAPSHOT WHERE TRIM(line_item_id) <> '' GROUP BY 1
),
src AS (
  SELECT 'DV360' AS source, channel, date_day, LOWER(TRIM(entity_id)) AS pid,
         LOWER(TRIM(line_item_name)) AS nm, LOWER(TRIM(line_item_id)) AS old_id, amount_spent,
         LOWER(TRIM(COALESCE(NULLIF(REGEXP_SUBSTR(UPPER(line_item_name), '[A-Z]{3}AU[0-9]{3,}[A-Z0-9]+'), ''),
           NULLIF(REGEXP_SUBSTR(LOWER(TRIM(line_item_name)), '(^|[^a-z0-9])([a-z][a-z0-9]*[0-9]{3}(prod|pb|pa|pd|po|pv|ml|tv|np|sm|ra|mg|cn|dd|da|dv|bv|it|se|oh|in)[0-9]+)($|[^a-z0-9])', 1, 1, 'e', 2), ''), entity_id))) AS fb
  FROM ASSEMBLEDVIEW.MART.VW_PACING_DV360
  UNION ALL
  SELECT 'Taboola', channel, date_day, LOWER(TRIM(entity_id::string)),
         LOWER(TRIM(line_item_name)), LOWER(TRIM(line_item_id)), amount_spent,
         LOWER(TRIM(COALESCE(NULLIF(REGEXP_SUBSTR(line_item_name, '[A-Z]{3}AU[0-9]{3,}[A-Z0-9]+'), ''),
           NULLIF(REGEXP_SUBSTR(LOWER(line_item_name), '(^|[^a-z0-9])([a-z][a-z0-9]*[0-9]{3}(prod|pb|pa|pd|po|pv|ml|tv|np|sm|ra|mg|cn|dd|da|dv|bv|it|se|oh|in)[0-9]+)($|[^a-z0-9])', 1, 1, 'e', 2), ''), entity_id::string)))
  FROM ASSEMBLEDVIEW.MART.VW_PACING_TABOOLA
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
  SELECT s.*,
         CASE WHEN h.n = 1 THEN h.id WHEN h.n > 1 THEN s.pid ELSE s.fb END AS new_id,
         m.pid IS NOT NULL AS has_map
  FROM src s
  LEFT JOIN name_hit h ON h.nm = s.nm
  LEFT JOIN map_one m ON m.ch = LOWER(TRIM(s.channel)) AND m.pid = s.pid
)
SELECT c.source,
       COALESCE(pn.mba, po.mba) AS mba,
       CASE
         WHEN po.id IS NULL AND pn.id IS NOT NULL THEN 'newly matched'
         WHEN po.id IS NOT NULL AND pn.id IS NOT NULL THEN 'moves to another line'
         WHEN po.id IS NOT NULL AND pn.id IS NULL THEN 'becomes unmatched (ambiguous name)'
         ELSE 'stays unmatched, different id'
       END AS change,
       c.has_map,
       BOOLOR_AGG(COALESCE(pn.fixed_cost, FALSE)) AS includes_fixed_cost_line,
       COUNT(DISTINCT c.pid) AS entities,
       COUNT(*) AS day_rows,
       ROUND(SUM(c.amount_spent), 2) AS spend_all_time,
       ROUND(SUM(IFF(c.date_day >= DATEADD(day, -14, CURRENT_DATE()), c.amount_spent, 0)), 2) AS spend_last_14_days,
       MIN(c.date_day) AS first_day, MAX(c.date_day) AS last_day,
       ANY_VALUE(c.old_id) AS example_old_id, ANY_VALUE(c.new_id) AS example_new_id
FROM cmp c
LEFT JOIN published po ON po.id = c.old_id
LEFT JOIN published pn ON pn.id = c.new_id
WHERE c.new_id <> c.old_id
GROUP BY 1, 2, 3, 4
ORDER BY spend_all_time DESC;

-- 2. Fixed cost lines only (FIXED_COST_MEDIA in the snapshot): spend that lands on
--    each line by month. This is new platform cost on Finance > Publishers > Fixed
--    cost margin, and new delivery the nightly fixed cost run (FC10) reads from
--    PACING_FACT. Locked fixed cost rows do not move.
WITH published AS (
  SELECT LOWER(TRIM(line_item_id)) AS id, ANY_VALUE(LOWER(TRIM(mba_number))) AS mba,
         BOOLOR_AGG(COALESCE(fixed_cost_media, FALSE)) AS fixed_cost
  FROM ASSEMBLEDVIEW.MART.XANO_LINE_ITEMS_SNAPSHOT WHERE TRIM(line_item_id) <> '' GROUP BY 1
),
src AS (
  SELECT channel, date_day, LOWER(TRIM(entity_id)) AS pid, LOWER(TRIM(line_item_name)) AS nm,
         LOWER(TRIM(line_item_id)) AS old_id, amount_spent
  FROM ASSEMBLEDVIEW.MART.VW_PACING_DV360
  UNION ALL
  SELECT channel, date_day, LOWER(TRIM(entity_id::string)), LOWER(TRIM(line_item_name)),
         LOWER(TRIM(line_item_id)), amount_spent
  FROM ASSEMBLEDVIEW.MART.VW_PACING_TABOOLA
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
)
SELECT p.mba, h.id AS line_item_id, TO_CHAR(DATE_TRUNC('month', s.date_day), 'YYYY-MM') AS month,
       COUNT(*) AS day_rows, ROUND(SUM(s.amount_spent), 2) AS spend_moving_onto_line
FROM src s
JOIN name_hit h ON h.nm = s.nm AND h.n = 1
JOIN published p ON p.id = h.id AND p.fixed_cost
WHERE h.id <> s.old_id
GROUP BY 1, 2, 3
ORDER BY 1, 2, 3;

-- 3. History the 14-day refresh will not rewrite: PACING_FACT rows older than 14
--    days that carry an old id, no active map row, and would move. This is the
--    size of the optional history step (2026-11-29_NR2b_pacing_fact_history_ACCOUNTADMIN.sql).
--    Run AFTER the views are replaced (it reads the new view ids).
-- SELECT f.channel, f.line_item_id AS old_id, v.line_item_id AS new_id,
--        COUNT(*) AS rows_, ROUND(SUM(f.amount_spent), 2) AS spend, MIN(f.date_day) AS first_day, MAX(f.date_day) AS last_day
-- FROM ASSEMBLEDVIEW.MART.PACING_FACT f
-- JOIN (SELECT DISTINCT channel, LOWER(TRIM(entity_id::string)) AS pid, line_item_id FROM ASSEMBLEDVIEW.MART.VW_PACING_DV360
--       UNION SELECT DISTINCT channel, LOWER(TRIM(entity_id::string)), line_item_id FROM ASSEMBLEDVIEW.MART.VW_PACING_TABOOLA) v
--   ON v.channel = f.channel AND v.pid = LOWER(TRIM(f.platform_line_item_id))
-- WHERE f.date_day < DATEADD(day, -14, CURRENT_DATE())
--   AND v.line_item_id <> LOWER(TRIM(f.line_item_id))
--   AND v.line_item_id IN (SELECT LOWER(TRIM(line_item_id)) FROM ASSEMBLEDVIEW.MART.XANO_LINE_ITEMS_SNAPSHOT)
--   AND LOWER(TRIM(f.line_item_id)) NOT IN (SELECT LOWER(TRIM(line_item_id)) FROM ASSEMBLEDVIEW.MART.XANO_LINE_ITEMS_SNAPSHOT)
--   AND NOT EXISTS (SELECT 1 FROM ASSEMBLEDVIEW.MART.LINE_ITEM_LABEL_MAP m WHERE m.is_active
--     AND LOWER(TRIM(m.channel)) = LOWER(TRIM(f.channel)) AND LOWER(TRIM(m.platform_line_item_id)) = LOWER(TRIM(f.platform_line_item_id)))
-- GROUP BY 1, 2, 3 ORDER BY spend DESC;
