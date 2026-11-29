-- =============================================================================
-- NR2b (C-459, optional): move PACING_FACT history older than the 14-day refresh
-- onto the ids the NR2 views now read. Same shape as the TB1 one-off.
-- Run as ACCOUNTADMIN in Snowsight AFTER 2026-11-29_NR2_line_id_lookup_ACCOUNTADMIN.sql.
-- AUTHOR ONLY: not run, not tested against live Snowflake (sign-in expired 29 Nov).
--
-- Only rows that are unmatched today move: the row's current id is not a
-- published line, the view's new id is, and the key has no active
-- LINE_ITEM_LABEL_MAP row. A row already on a published line never moves.
-- Re-run safe: a moved row carries the new id, so the WHERE no longer holds
-- (a second run updates 0 rows). Snowflake has no migration_markers table; that
-- condition is the guard.
-- Undo: the backup clone in step 1 (swap it back the same day).
-- =============================================================================
USE ROLE ACCOUNTADMIN;
USE WAREHOUSE AV_APP_WH;
USE SCHEMA ASSEMBLEDVIEW.MART;

-- 1. Backup.
CREATE OR REPLACE TABLE ASSEMBLEDVIEW.MART.BKP_PACING_FACT_NR2_20261129 CLONE ASSEMBLEDVIEW.MART.PACING_FACT;

-- 2. Preview (run 2026-11-29_NR2_line_id_before_after_SELECT.sql block 3; the
--    UPDATE below moves exactly those rows). Stop if it lists anything you do
--    not expect.

-- 3. Move.
UPDATE ASSEMBLEDVIEW.MART.PACING_FACT f
SET line_item_id = v.line_item_id, updated_at = CURRENT_TIMESTAMP()
FROM (
  SELECT DISTINCT channel, LOWER(TRIM(entity_id::string)) AS pid, line_item_id FROM ASSEMBLEDVIEW.MART.VW_PACING_DV360
  UNION
  SELECT DISTINCT channel, LOWER(TRIM(entity_id::string)), line_item_id FROM ASSEMBLEDVIEW.MART.VW_PACING_TABOOLA
) v
WHERE v.channel = f.channel
  AND v.pid = LOWER(TRIM(f.platform_line_item_id))
  AND f.date_day < DATEADD(day, -14, CURRENT_DATE())
  AND v.line_item_id <> LOWER(TRIM(f.line_item_id))
  AND v.line_item_id IN (SELECT LOWER(TRIM(line_item_id)) FROM ASSEMBLEDVIEW.MART.XANO_LINE_ITEMS_SNAPSHOT)
  AND LOWER(TRIM(f.line_item_id)) NOT IN (SELECT LOWER(TRIM(line_item_id)) FROM ASSEMBLEDVIEW.MART.XANO_LINE_ITEMS_SNAPSHOT)
  AND NOT EXISTS (SELECT 1 FROM ASSEMBLEDVIEW.MART.LINE_ITEM_LABEL_MAP m WHERE m.is_active
    AND LOWER(TRIM(m.channel)) = LOWER(TRIM(f.channel))
    AND LOWER(TRIM(m.platform_line_item_id)) = LOWER(TRIM(f.platform_line_item_id)));

-- 4. After: block 3 of the before/after SELECT returns 0 rows; total spend is unchanged:
-- SELECT (SELECT ROUND(SUM(amount_spent), 2) FROM ASSEMBLEDVIEW.MART.PACING_FACT) AS now_,
--        (SELECT ROUND(SUM(amount_spent), 2) FROM ASSEMBLEDVIEW.MART.BKP_PACING_FACT_NR2_20261129) AS before_;
--
-- 5. Fixed cost lines that gained history: the nightly run recomputes unlocked
--    rows. To see it straight away, one CALL per fixed cost line from block 2:
-- CALL ASSEMBLEDVIEW.MART.SP_REFRESH_FIXED_COST_REPORTED_DAILY('<line id, lower case>', TRUE);
