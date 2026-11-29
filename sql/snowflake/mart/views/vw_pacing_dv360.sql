-- ASSEMBLEDVIEW.MART.VW_PACING_DV360
-- Captured from Snowflake GET_DDL on 2026-06-08. Source of truth.
-- 2026-10-20 FX1: reads new-style plan ids (hartm001PD1, golf025PV1) as well as
-- old-style ids (BICAU002PV1), and keys each DV360 line item on a stable hash
-- instead of FIVETRAN_ID. FIVETRAN_ID is different on every raw row (every day),
-- so it could neither match a plan line nor hold a relabel. Run
-- sql/snowflake/mart/migrations/2026-10-20_fx1_dv360_rekey_and_rebuild_ACCOUNTADMIN.sql
-- straight after this view, before the next TSK_REFRESH_PACING_FACT run.
-- 2026-11-29 NR2 (C-447): the line id is looked up against published ids,
-- whole name segments only, any MBA length. The 3 to 6 letter rule read
-- penfold020pv1 as enfold020pv1. AUTHOR ONLY: run
-- sql/snowflake/mart/migrations/2026-11-29_NR2_line_id_lookup_ACCOUNTADMIN.sql.
USE SCHEMA ASSEMBLEDVIEW.MART;

create or replace view VW_PACING_DV360 COPY GRANTS (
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
with src as (
  select s.*,
    /* stable platform key: one per DV360 line item (advertiser, insertion order,
       line item name). The DV360 report has no line item id column. This is what
       PACING_FACT.PLATFORM_LINE_ITEM_ID and LINE_ITEM_LABEL_MAP key on. */
    md5(
      lower(trim(coalesce(s.advertiser_name, ''))) || '|' ||
      lower(trim(coalesce(s.insertion_order, ''))) || '|' ||
      lower(trim(coalesce(s.line_item_name, '')))
    ) as entity_key,
    lower(trim(s.line_item_name)) as nm
  from ASSEMBLEDVIEW.MART.VW_STG_DV360_PACING s
),
-- NR2 (C-447): the plan line id a name carries, looked up against published ids.
-- Whole segments only (split on anything but a-z and 0-9); exactly one published
-- segment wins, two different ones (n > 1) is ambiguous and stays unmatched.
-- Same rule as lib/mediaplan/lineIdInName.ts.
published_ids as (
  select distinct lower(trim(line_item_id)) as id from ASSEMBLEDVIEW.MART.XANO_LINE_ITEMS_SNAPSHOT where trim(line_item_id) <> ''
),
name_seg as (
  select n.nm,
         coalesce(regexp_substr(t.value::string, '^([a-z][a-z0-9]*[0-9]{3}(prod|pb|pa|pd|po|pv|ml|tv|np|sm|ra|mg|cn|dd|da|dv|bv|it|se|oh|in)[0-9]+)[a-z]', 1, 1, 'e', 1), t.value::string) as seg
  from (select distinct nm from src where nm is not null) n,
       lateral split_to_table(regexp_replace(n.nm, '[^a-z0-9]+', ' '), ' ') t
  where t.value <> ''
),
name_hit as (
  select g.nm, count(distinct p.id) as n, min(p.id) as id
  from name_seg g
  join published_ids p on p.id = g.seg
  group by g.nm
)
select
  case
    when upper(src.media_type) = 'DISPLAY' then 'Programmatic - Display'
    when upper(src.media_type) = 'VIDEO'   then 'Programmatic - Video'
    else 'Programmatic - DV360'
  end as channel,

  src.date_day as date_day,

  /* Normalise display + join keys — raw Fivetran landing stays immutable. */
  src.nm as line_item_name,

  /* relabellable plan id, case-insensitive:
     1. one published line id among the name's segments (NR2);
     2. two or more: ambiguous, the entity key (unmatched, never a guess);
     3. none published: the plan-style token, so the Unmapped list can name it
        (old style BICAU002PV1, then any MBA length + line code + number as a
        whole segment), else the entity key. Never FIVETRAN_ID. */
  lower(trim(
    case
      when h.n = 1 then h.id
      when h.n > 1 then src.entity_key
      else coalesce(
        nullif(regexp_substr(upper(src.line_item_name), '[A-Z]{3}AU[0-9]{3,}[A-Z0-9]+'), ''),
        nullif(regexp_substr(src.nm, '(^|[^a-z0-9])([a-z][a-z0-9]*[0-9]{3}(prod|pb|pa|pd|po|pv|ml|tv|np|sm|ra|mg|cn|dd|da|dv|bv|it|se|oh|in)[0-9]+)($|[^a-z0-9])', 1, 1, 'e', 2), ''),
        src.entity_key
      )
    end
  )) as line_item_id,

  src.nm as entity_name,
  src.entity_key as entity_id,

  src.advertiser_name as campaign_name,

  src.amount_spent as amount_spent,
  src.impressions as impressions,
  src.clicks as clicks,
  src.results as results,
  src.video_3s_views as video_3s_views,

  max(src.fivetran_synced_at) over (partition by src.date_day) as max_fivetran_synced_at,
  current_timestamp() as updated_at
from src
left join name_hit h on h.nm = src.nm;

-- Read access for checks (CREATE OR REPLACE without COPY GRANTS drops grants).
GRANT SELECT ON VIEW ASSEMBLEDVIEW.MART.VW_PACING_DV360 TO ROLE CLAUDE_RW;
