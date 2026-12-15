-- PH3-2 2026-12-15: 07:25 and 10:25 Melbourne (was 06:30), after Meta and Pinterest sync and after the 10:15 partner read.
-- ASSEMBLEDVIEW.MART.TSK_ROOT_DAILY_REFRESH
-- Captured from Snowflake GET_DDL on 2026-06-08. Source of truth.
USE SCHEMA ASSEMBLEDVIEW.MART;

create or replace task TSK_ROOT_DAILY_REFRESH
	warehouse=AV_APP_WH
	schedule='USING CRON 25 7,10 * * * Australia/Melbourne'
	as select 1;
