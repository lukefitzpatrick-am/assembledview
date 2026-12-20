/**
 * Q104/Q109: lines and bursts on published plans that start soon, from the
 * app's own data (not outside text). Every client for now: the app records no
 * planner per plan. `followedMbas` (listFollowedMbas, campaign follow thread, after
 * SQL 0138) puts the campaigns a person follows first; null or empty shows all.
 */
import "server-only"

import { sql } from "drizzle-orm"

import { getDb } from "@/db"
import { rowsOf } from "@/lib/xero/dbRows"

import type { MyListItem } from "./myList"
import { BUSINESS_TZ } from "@/lib/dates/melbourne"

const UPCOMING_LIMIT = 100

type Row = { mba: string; line: string; client: string | null; campaign: string | null; channel: string; platform: string | null; publisher: string | null; burst: number; bursts: number; start: string }

const CHANNEL_LABEL: Record<string, string> = {
  television: "TV", radio: "Radio", cinema: "Cinema", newspaper: "Newspaper", magazines: "Magazines", ooh: "OOH",
  prog_display: "Programmatic display", prog_video: "Programmatic video", prog_audio: "Programmatic audio", prog_bvod: "Programmatic BVOD", prog_ooh: "Programmatic OOH",
  digi_display: "Digital display", digi_video: "Digital video", digi_audio: "Digital audio", digi_bvod: "BVOD",
  social: "Social", search: "Search", influencers: "Influencers", integrations: "Integration", production: "Production",
}
const label = (channel: string) => CHANNEL_LABEL[channel] ?? channel.charAt(0).toUpperCase() + channel.slice(1)

/** One item per burst starting from `from` to `to` (YYYY-MM-DD, inclusive). */
export function upcomingStartItems(rows: readonly Row[]): MyListItem[] {
  return rows.map((r) => {
    const what = [r.platform || r.publisher, label(r.channel)].filter(Boolean).join(" ")
    const burst = r.bursts > 1 ? `, burst ${r.burst} of ${r.bursts}` : ""
    return {
      // Several lines can share channel, publisher, burst number and day (PENFOLD020 OOH), so the line id keeps the key unique.
      key: `start:${r.line}:${r.burst}:${r.start}`,
      source: "start" as const,
      title: `${what} line starts${burst}: check tags, trafficking and creative are ready`,
      note: [r.client, r.campaign, r.mba, r.line].filter(Boolean).join(" · "),
      date: r.start,
      client: r.client,
      href: `/mediaplans/mba/${encodeURIComponent(r.mba)}/trafficking`,
      start: { mba: r.mba, campaign: r.campaign, line: r.line, what: `${what}${burst}` },
    }
  })
}

/** The burst's start day: a plain date as is; an older full timestamp as its Melbourne day; anything else no day. */
const START = sql.raw(`(CASE
  WHEN b.burst ->> 'startDate' ~ '^\\d{4}-\\d{2}-\\d{2}$' THEN b.burst ->> 'startDate'
  WHEN b.burst ->> 'startDate' ~ '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}(:\\d{2}(\\.\\d+)?)?(Z|[+-]\\d{2}:?\\d{2})$'
    THEN (((b.burst ->> 'startDate')::timestamptz) AT TIME ZONE '${BUSINESS_TZ}')::date::text
END)`)

export async function readUpcomingStarts(from: string, to: string, onlyMbas?: ReadonlySet<string> | null): Promise<MyListItem[]> {
  const rows = rowsOf<Row>(
    await getDb().execute(sql`
      SELECT m.mba_number AS mba, li.line_item_id AS line, m.mp_client_name AS client, m.campaign_name AS campaign,
             li.channel::text AS channel, li.platform, li.publisher,
             b.ord::int AS burst, jsonb_array_length(li.bursts)::int AS bursts,
             ${START} AS start
      FROM media_plan_masters m
      JOIN media_plan_versions v ON v.id = m.published_version_id AND v.published_at IS NOT NULL
      JOIN line_items li ON li.version_id = v.id AND jsonb_typeof(li.bursts) = 'array'
      CROSS JOIN LATERAL jsonb_array_elements(li.bursts) WITH ORDINALITY AS b(burst, ord)
      WHERE ${START} BETWEEN ${from} AND ${to}
      ORDER BY start, m.mba_number
      LIMIT ${UPCOMING_LIMIT}
    `),
  )
  // Followed campaigns are marked, and My list puts them first (campaign follow thread's recommendation, not yet answered).
  return upcomingStartItems(rows).map((item, i) => (onlyMbas?.has(rows[i]!.mba.toLowerCase()) ? { ...item, followed: true } : item))
}
