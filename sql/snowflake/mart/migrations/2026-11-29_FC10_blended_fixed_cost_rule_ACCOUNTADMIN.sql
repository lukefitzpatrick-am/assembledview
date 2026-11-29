-- =============================================================================
-- FC10: blended fixed cost rule for delivery buy types (Luke, 29 Nov 2026:
-- all fixed cost lines, settings as proposed: damping 0.5, rate flex ±20%,
-- even-spread guard, end of flight at budget x damped pace).
-- Run in Snowsight as ACCOUNTADMIN, top to bottom.
--   1. Back up the three fixed cost facts (same-day undo: swap the clones back
--      and re-run the previous procedure from git).
--   2. Run sql/snowflake/mart/procedures/sp_refresh_fixed_cost_reported_daily.sql.
--   3. Backfill every fixed cost line (one CALL per line, lowercase ids).
--   4. Before/after by line from the backup.
-- =============================================================================
USE ROLE ACCOUNTADMIN;
USE WAREHOUSE AV_APP_WH;
USE SCHEMA ASSEMBLEDVIEW.MART;

-- 1. backups
CREATE OR REPLACE TABLE MART.BKP_FIXED_COST_REPORTED_DAILY_FACT_20261129 CLONE MART.FIXED_COST_REPORTED_DAILY_FACT;
CREATE OR REPLACE TABLE MART.BKP_FIXED_COST_BURST_FACT_20261129 CLONE MART.FIXED_COST_BURST_FACT;
CREATE OR REPLACE TABLE MART.BKP_FIXED_COST_LINE_ITEM_FACT_20261129 CLONE MART.FIXED_COST_LINE_ITEM_FACT;

-- 2. run the procedure file here (CREATE OR REPLACE PROCEDURE ... FC10).

-- 3. backfill every fixed cost line that is not assumed spend
EXECUTE IMMEDIATE $$
DECLARE
  n INTEGER DEFAULT 0;
  c CURSOR FOR
    SELECT DISTINCT LOWER(LINE_ITEM_ID) AS id
    FROM ASSEMBLEDVIEW.MART.XANO_LINE_ITEMS_SNAPSHOT
    WHERE FIXED_COST_MEDIA = TRUE AND COALESCE(ASSUME_SPEND, FALSE) = FALSE;
BEGIN
  FOR r IN c DO
    LET id VARCHAR := r.id;
    CALL ASSEMBLEDVIEW.MART.SP_REFRESH_FIXED_COST_REPORTED_DAILY(:id, TRUE);
    n := n + 1;
  END FOR;
  RETURN 'FC10 backfill: ' || n::VARCHAR || ' lines';
END;
$$;

-- 4. before/after by line (lines that moved more than 10% first)
WITH b AS (
  SELECT LOWER(LINE_ITEM_ID) id, MAX(BUY_TYPE) buy_type, SUM(REPORTED_SPEND) spend
  FROM MART.BKP_FIXED_COST_REPORTED_DAILY_FACT_20261129
  WHERE COALESCE(CAP_APPLIED, '') <> 'assumed_spend' GROUP BY 1
), a AS (
  SELECT LOWER(LINE_ITEM_ID) id, MAX(BUY_TYPE) buy_type, SUM(REPORTED_SPEND) spend
  FROM MART.FIXED_COST_REPORTED_DAILY_FACT
  WHERE COALESCE(CAP_APPLIED, '') <> 'assumed_spend' GROUP BY 1
)
SELECT COALESCE(a.id, b.id) AS line_item_id, COALESCE(a.buy_type, b.buy_type) AS buy_type,
       ROUND(b.spend, 2) AS before_spend, ROUND(a.spend, 2) AS after_spend,
       ROUND(a.spend - b.spend, 2) AS change,
       ROUND(100 * (a.spend - b.spend) / NULLIF(b.spend, 0), 1) AS change_pct
FROM a FULL JOIN b ON a.id = b.id
ORDER BY ABS(COALESCE(a.spend, 0) - COALESCE(b.spend, 0)) / NULLIF(b.spend, 0) DESC NULLS FIRST;
