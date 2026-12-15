/**
 * Published plan lines for the Sources "Link to plan line" pickers (Luke 15
 * Dec: pick the client, then the plan, then a line of that plan for that
 * media type). Read only. Lines on each plan's published version only, of
 * the plan channels that the relabel preview accepts for the name's
 * warehouse channel (the same card channel rule as its channel_mismatch block).
 */
import "server-only"

import { sql } from "drizzle-orm"

import { getDb, type Db } from "@/db"
import { LINE_CHANNELS } from "@/db/schema/lineChannelValues"
import { cardChannelFromPlanLine, cardChannelFromWarehouse } from "@/lib/pacing/relabel/shared/channels"
import { rowsOf } from "@/lib/xero/dbRows"

import type { PlanLineOption } from "./planLines"

/** The plan `line_channel` values a warehouse CHANNEL can link to. */
export function planChannelsFor(warehouseChannel: string): string[] {
  const card = cardChannelFromWarehouse(warehouseChannel)
  return LINE_CHANNELS.filter((c) => cardChannelFromPlanLine(c) === card)
}

export async function readPlanLines(warehouseChannel: string, db: Pick<Db, "execute"> = getDb()): Promise<PlanLineOption[]> {
  const channels = planChannelsFor(warehouseChannel)
  return rowsOf<PlanLineOption>(
    await db.execute(sql`
      SELECT COALESCE(NULLIF(trim(c.mp_client_name), ''), NULLIF(trim(m.mp_client_name), ''), 'No client') AS "client",
        lower(m.mba_number) AS "mba", COALESCE(v.campaign_name, m.campaign_name) AS "campaignName",
        v.campaign_start_date::text AS "startDate", v.campaign_end_date::text AS "endDate",
        lower(li.line_item_id) AS "lineItemId", li.channel::text AS "lineChannel",
        NULLIF(trim(li.platform), '') AS "platform", NULLIF(trim(li.publisher), '') AS "publisher",
        NULLIF(trim(li.attrs->>'site'), '') AS "site", NULLIF(trim(li.market), '') AS "market",
        NULLIF(trim(li.buying_demo), '') AS "buyingDemo", NULLIF(trim(li.buy_type), '') AS "buyType",
        NULLIF(concat_ws(' · ', NULLIF(trim(li.attrs->>'creative_targeting'), ''), NULLIF(trim(li.attrs->>'targeting_attribute'), '')), '') AS "targeting"
      FROM media_plan_masters m
      JOIN media_plan_versions v ON v.id = m.published_version_id AND v.published_at IS NOT NULL
      JOIN line_items li ON li.version_id = v.id
      LEFT JOIN clients c ON c.id = m.client_id
      WHERE li.channel::text IN (SELECT jsonb_array_elements_text(${JSON.stringify(channels)}::jsonb))
      ORDER BY 1, v.campaign_end_date DESC NULLS LAST, 2, li.position NULLS LAST, 6
    `),
  )
}
