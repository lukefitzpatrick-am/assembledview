-- PH3-2: the Snowflake refresh runs at 07:25 and 10:25 Melbourne, not 06:30 (Q460, Luke 15 Dec 2026).
-- Run in Snowsight as ACCOUNTADMIN, one step at a time, top to bottom.
--
-- Why:
-- - Meta syncs about 06:40 and Pinterest about 07:07, after the 06:30 refresh, so pacing
--   shows them a day behind. 07:25 is after both.
-- - The Channel Factory email lands about 10:05 every day. The app reads the mailbox at 10:15
--   (this release), and the 10:25 run carries it into pacing the same day, not the next.
-- - The second run re-merges the last 14 days of every source. The merge is the same each
--   time, so running it twice changes nothing but freshness.
-- The app's pacing build runs at 08:00, so the 07:25 run must finish inside 35 minutes:
-- STEP 1 shows how long it takes today. If the longest run is over 30 minutes, stop and tell me.
--
-- Undo: step U at the bottom.

USE ROLE ACCOUNTADMIN;
USE SCHEMA ASSEMBLEDVIEW.MART;

-- STEP 1 (read only). How long each task took on its last 7 runs (minutes).
SELECT NAME,
       CONVERT_TIMEZONE('Australia/Melbourne', SCHEDULED_TIME) AS scheduled_melbourne,
       ROUND(DATEDIFF(second, QUERY_START_TIME, COMPLETED_TIME) / 60, 1) AS minutes,
       STATE
FROM TABLE(ASSEMBLEDVIEW.INFORMATION_SCHEMA.TASK_HISTORY(
  SCHEDULED_TIME_RANGE_START => DATEADD(day, -7, CURRENT_TIMESTAMP()),
  RESULT_LIMIT => 200))
WHERE SCHEMA_NAME = 'MART'
ORDER BY SCHEDULED_TIME DESC, NAME;

-- STEP 2 (the change). The root must be suspended to change its schedule.
ALTER TASK ASSEMBLEDVIEW.MART.TSK_ROOT_DAILY_REFRESH SUSPEND;
ALTER TASK ASSEMBLEDVIEW.MART.TSK_ROOT_DAILY_REFRESH SET SCHEDULE = 'USING CRON 25 7,10 * * * Australia/Melbourne';
ALTER TASK ASSEMBLEDVIEW.MART.TSK_ROOT_DAILY_REFRESH RESUME;

-- STEP 3 (read only). The root should show the new schedule and state "started".
SHOW TASKS LIKE 'TSK_ROOT_DAILY_REFRESH' IN SCHEMA ASSEMBLEDVIEW.MART;

-- STEP U (undo, only if needed): back to 06:30 once a day.
-- ALTER TASK ASSEMBLEDVIEW.MART.TSK_ROOT_DAILY_REFRESH SUSPEND;
-- ALTER TASK ASSEMBLEDVIEW.MART.TSK_ROOT_DAILY_REFRESH SET SCHEDULE = 'USING CRON 30 6 * * * Australia/Melbourne';
-- ALTER TASK ASSEMBLEDVIEW.MART.TSK_ROOT_DAILY_REFRESH RESUME;
