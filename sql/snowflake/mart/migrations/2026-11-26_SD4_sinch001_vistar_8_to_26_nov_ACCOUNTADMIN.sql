-- 115 (RUN 26 Nov 2026 ~2:50 PM Sydney): Sinch Vistar 8-26 Nov from Vistar UI export 'sinch (5).csv' (with Insertion Order). Revenue = AMOUNT_SPENT.
-- 1. stage
CREATE OR REPLACE TABLE ASSEMBLEDVIEW.RAW.SINCH001_VISTAR_20261126 (report_date DATE, partner_insertion_order_id VARCHAR, partner_insertion_order_name VARCHAR, impressions NUMBER(38,0), amount_spent NUMBER(18,4)) AS
SELECT * FROM VALUES
('2026-11-08','5WlxO78aQY2Z7JF_DvqisA','Sinch - Small Format B2B Targeting - sinch001PO2',4465,115.3236),
('2026-11-09','5WlxO78aQY2Z7JF_DvqisA','Sinch - Small Format B2B Targeting - sinch001PO2',20999,530.2165),
('2026-11-09','QQazuPCLRo2MRIf_0IvlFA','Sinch - Campaign Current Customers - sinch001PO1',5518,145.8428),
('2026-11-09','bQNGtD0VRMGhfUdyG4T5lw','Sinch - SME Business Owners - Large Format - sinch001PO3',9546,406.0340),
('2026-11-09','xJ_2J9cxRgOQhBAv7USHZw','Sinch - Workplace Media',28308,596.1653),
('2026-11-10','5WlxO78aQY2Z7JF_DvqisA','Sinch - Small Format B2B Targeting - sinch001PO2',6383,160.3433),
('2026-11-10','QQazuPCLRo2MRIf_0IvlFA','Sinch - Campaign Current Customers - sinch001PO1',6819,176.0174),
('2026-11-10','bQNGtD0VRMGhfUdyG4T5lw','Sinch - SME Business Owners - Large Format - sinch001PO3',3187,139.6652),
('2026-11-10','xJ_2J9cxRgOQhBAv7USHZw','Sinch - Workplace Media',7844,165.1881),
('2026-11-11','5WlxO78aQY2Z7JF_DvqisA','Sinch - Small Format B2B Targeting - sinch001PO2',9007,219.6099),
('2026-11-11','QQazuPCLRo2MRIf_0IvlFA','Sinch - Campaign Current Customers - sinch001PO1',6141,160.7401),
('2026-11-11','bQNGtD0VRMGhfUdyG4T5lw','Sinch - SME Business Owners - Large Format - sinch001PO3',12442,531.1010),
('2026-11-11','xJ_2J9cxRgOQhBAv7USHZw','Sinch - Workplace Media',10265,216.1810),
('2026-11-12','5WlxO78aQY2Z7JF_DvqisA','Sinch - Small Format B2B Targeting - sinch001PO2',6721,167.7530),
('2026-11-12','QQazuPCLRo2MRIf_0IvlFA','Sinch - Campaign Current Customers - sinch001PO1',5947,155.1903),
('2026-11-12','bQNGtD0VRMGhfUdyG4T5lw','Sinch - SME Business Owners - Large Format - sinch001PO3',3193,135.5681),
('2026-11-12','xJ_2J9cxRgOQhBAv7USHZw','Sinch - Workplace Media',7172,151.0424),
('2026-11-13','5WlxO78aQY2Z7JF_DvqisA','Sinch - Small Format B2B Targeting - sinch001PO2',6641,165.9924),
('2026-11-13','QQazuPCLRo2MRIf_0IvlFA','Sinch - Campaign Current Customers - sinch001PO1',5853,153.2437),
('2026-11-13','bQNGtD0VRMGhfUdyG4T5lw','Sinch - SME Business Owners - Large Format - sinch001PO3',7664,325.9847),
('2026-11-13','xJ_2J9cxRgOQhBAv7USHZw','Sinch - Workplace Media',9438,198.7628),
('2026-11-14','5WlxO78aQY2Z7JF_DvqisA','Sinch - Small Format B2B Targeting - sinch001PO2',13752,372.8236),
('2026-11-15','5WlxO78aQY2Z7JF_DvqisA','Sinch - Small Format B2B Targeting - sinch001PO2',3818,98.8537),
('2026-11-16','5WlxO78aQY2Z7JF_DvqisA','Sinch - Small Format B2B Targeting - sinch001PO2',31249,1125.8679),
('2026-11-16','QQazuPCLRo2MRIf_0IvlFA','Sinch - Campaign Current Customers - sinch001PO1',24701,620.2126),
('2026-11-16','bQNGtD0VRMGhfUdyG4T5lw','Sinch - SME Business Owners - Large Format - sinch001PO3',175978,6761.0500),
('2026-11-17','5WlxO78aQY2Z7JF_DvqisA','Sinch - Small Format B2B Targeting - sinch001PO2',38977,1556.7024),
('2026-11-17','QQazuPCLRo2MRIf_0IvlFA','Sinch - Campaign Current Customers - sinch001PO1',67183,1747.8158),
('2026-11-17','bQNGtD0VRMGhfUdyG4T5lw','Sinch - SME Business Owners - Large Format - sinch001PO3',36292,1555.7236),
('2026-11-18','5WlxO78aQY2Z7JF_DvqisA','Sinch - Small Format B2B Targeting - sinch001PO2',42875,1525.0256),
('2026-11-18','QQazuPCLRo2MRIf_0IvlFA','Sinch - Campaign Current Customers - sinch001PO1',58914,1554.0530),
('2026-11-18','bQNGtD0VRMGhfUdyG4T5lw','Sinch - SME Business Owners - Large Format - sinch001PO3',38782,1630.0324),
('2026-11-19','5WlxO78aQY2Z7JF_DvqisA','Sinch - Small Format B2B Targeting - sinch001PO2',7531,215.5129),
('2026-11-19','QQazuPCLRo2MRIf_0IvlFA','Sinch - Campaign Current Customers - sinch001PO1',60218,1586.2829),
('2026-11-19','bQNGtD0VRMGhfUdyG4T5lw','Sinch - SME Business Owners - Large Format - sinch001PO3',36539,1575.9419),
('2026-11-20','5WlxO78aQY2Z7JF_DvqisA','Sinch - Small Format B2B Targeting - sinch001PO2',7985,222.4320),
('2026-11-20','QQazuPCLRo2MRIf_0IvlFA','Sinch - Campaign Current Customers - sinch001PO1',59832,1567.7525),
('2026-11-20','bQNGtD0VRMGhfUdyG4T5lw','Sinch - SME Business Owners - Large Format - sinch001PO3',47682,2006.1844),
('2026-11-21','5WlxO78aQY2Z7JF_DvqisA','Sinch - Small Format B2B Targeting - sinch001PO2',6168,183.0960),
('2026-11-22','5WlxO78aQY2Z7JF_DvqisA','Sinch - Small Format B2B Targeting - sinch001PO2',4852,148.1197),
('2026-11-23','5WlxO78aQY2Z7JF_DvqisA','Sinch - Small Format B2B Targeting - sinch001PO2',16673,429.9498),
('2026-11-23','QQazuPCLRo2MRIf_0IvlFA','Sinch - Campaign Current Customers - sinch001PO1',59263,1560.8138),
('2026-11-23','bQNGtD0VRMGhfUdyG4T5lw','Sinch - SME Business Owners - Large Format - sinch001PO3',33417,1414.6776),
('2026-11-24','5WlxO78aQY2Z7JF_DvqisA','Sinch - Small Format B2B Targeting - sinch001PO2',19454,668.5236),
('2026-11-24','QQazuPCLRo2MRIf_0IvlFA','Sinch - Campaign Current Customers - sinch001PO1',59557,1566.6176),
('2026-11-24','bQNGtD0VRMGhfUdyG4T5lw','Sinch - SME Business Owners - Large Format - sinch001PO3',38164,1637.1130),
('2026-11-25','5WlxO78aQY2Z7JF_DvqisA','Sinch - Small Format B2B Targeting - sinch001PO2',6566,185.8632),
('2026-11-25','QQazuPCLRo2MRIf_0IvlFA','Sinch - Campaign Current Customers - sinch001PO1',58922,1550.9016),
('2026-11-25','bQNGtD0VRMGhfUdyG4T5lw','Sinch - SME Business Owners - Large Format - sinch001PO3',41236,1741.5619),
('2026-11-26','5WlxO78aQY2Z7JF_DvqisA','Sinch - Small Format B2B Targeting - sinch001PO2',5834,156.8720),
('2026-11-26','QQazuPCLRo2MRIf_0IvlFA','Sinch - Campaign Current Customers - sinch001PO1',32244,858.2202),
('2026-11-26','bQNGtD0VRMGhfUdyG4T5lw','Sinch - SME Business Owners - Large Format - sinch001PO3',19402,805.3557);

-- 2. view: manual file covers its own first..last day
CREATE OR REPLACE VIEW ASSEMBLEDVIEW.MART.VW_PACING_PARTNER_OOH COPY GRANTS (
  CHANNEL, DATE_DAY, LINE_ITEM_NAME, LINE_ITEM_ID, ENTITY_NAME, ENTITY_ID, CAMPAIGN_NAME,
  AMOUNT_SPENT, IMPRESSIONS, CLICKS, RESULTS, VIDEO_3S_VIEWS, MAX_FIVETRAN_SYNCED_AT
) AS
WITH manual_cover AS (
  -- each IO in a manual file is covered from that file's first day to its last day.
  -- Manual files must not overlap for the same IO (the load deletes the overlap first).
  SELECT DISTINCT LOWER(TRIM(PARTNER_INSERTION_ORDER_ID)) AS io_key,
         MIN(REPORT_DATE) OVER (PARTITION BY SOURCE_FILE) AS cover_from,
         MAX(REPORT_DATE) OVER (PARTITION BY SOURCE_FILE) AS cover_to
  FROM ASSEMBLEDVIEW.RAW.PARTNER_DELIVERY_DAILY
  WHERE SOURCE = 'Vistar manual'
),
io_map AS (
  -- collapsed: Snowflake does not enforce the map's key
  SELECT LOWER(TRIM(PARTNER_INSERTION_ORDER_ID)) AS io_key,
         MAX(NULLIF(TRIM(AV_LINE_ITEM_ID), '')) AS AV_LINE_ITEM_ID
  FROM ASSEMBLEDVIEW.RAW.PARTNER_LINE_MAP
  WHERE SOURCE_SLUG = 'vistar' AND IS_ACTIVE
    AND NULLIF(TRIM(PARTNER_INSERTION_ORDER_ID), '') IS NOT NULL
  GROUP BY 1
),
src AS (
  SELECT d.REPORT_DATE,
         LOWER(TRIM(d.PARTNER_INSERTION_ORDER_ID)) AS io_key,
         d.PARTNER_INSERTION_ORDER_NAME,
         IFF(c.io_key IS NULL, d.AMOUNT_SPENT, 0) AS AMOUNT_SPENT,
         IFF(c.io_key IS NULL, d.IMPRESSIONS, 0) AS IMPRESSIONS,
         d.PLAYS, d.LOADED_AT,
         LOWER(REGEXP_SUBSTR(d.AV_LINE_ITEM_ID, '[A-Za-z]{3,}[0-9]{3}P[VO][0-9]+', 1, 1, 'i')) AS file_code,
         LOWER(TRIM(COALESCE(
           REGEXP_SUBSTR(d.AV_LINE_ITEM_ID, '[A-Za-z]{3,}[0-9]{3}P[VO][0-9]+', 1, 1, 'i'),
           m.AV_LINE_ITEM_ID
         ))) AS resolved_line_item_id
  FROM ASSEMBLEDVIEW.RAW.PARTNER_DELIVERY_DAILY d
  LEFT JOIN io_map m ON m.io_key = LOWER(TRIM(d.PARTNER_INSERTION_ORDER_ID))
  LEFT JOIN manual_cover c
    ON d.SOURCE = 'Vistar'
   AND c.io_key = LOWER(TRIM(d.PARTNER_INSERTION_ORDER_ID))
   AND d.REPORT_DATE BETWEEN c.cover_from AND c.cover_to
  WHERE d.SOURCE IN ('Vistar', 'Vistar manual')
    AND NULLIF(TRIM(d.PARTNER_INSERTION_ORDER_ID), '') IS NOT NULL
)
SELECT
  'Programmatic - OOH'                    AS CHANNEL,
  REPORT_DATE                             AS DATE_DAY,
  MAX(PARTNER_INSERTION_ORDER_NAME)       AS LINE_ITEM_NAME,
  resolved_line_item_id                   AS LINE_ITEM_ID,
  MAX(PARTNER_INSERTION_ORDER_NAME)       AS ENTITY_NAME,
  -- IO id. A row whose Contract Number carries a plan code gets io:code so it can
  -- never share a PACING_FACT key with the IO's mapped rows on another line.
  io_key || IFF(file_code IS NULL, '', ':' || file_code) AS ENTITY_ID,
  MAX(PARTNER_INSERTION_ORDER_NAME)       AS CAMPAIGN_NAME,
  SUM(AMOUNT_SPENT)                       AS AMOUNT_SPENT,      -- Vistar Revenue = client cost
  ROUND(SUM(IMPRESSIONS))                 AS IMPRESSIONS,
  0                                       AS CLICKS,
  SUM(PLAYS)                              AS RESULTS,           -- plays ride in RESULTS on this channel
  0                                       AS VIDEO_3S_VIEWS,
  MAX(LOADED_AT)                          AS MAX_FIVETRAN_SYNCED_AT
FROM src
WHERE resolved_line_item_id IS NOT NULL
GROUP BY REPORT_DATE, resolved_line_item_id, io_key || IFF(file_code IS NULL, '', ':' || file_code);

-- 3. load: delete this file and overlapping manual rows for the same IOs, insert 52 rows (guarded block as run). Then EXECUTE TASK ASSEMBLEDVIEW.MART.TSK_ROOT_DAILY_REFRESH;
