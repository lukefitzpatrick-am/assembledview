/**
 * get_my_data_quality_items (switch `ava_helpers`, and `data_quality_queue`):
 * open Data quality items for a person, read as `ava_readonly` (grant 0130).
 * Read only: Resolve and Dismiss stay on /data-quality. Owner names are not
 * read (team_members is not on AVA's allowlist); the owner is an email.
 */
import { sql } from "drizzle-orm"

import { getAvaDb } from "@/db/avaClient"
import { isOverdue, daysOpen, ruleLabel } from "@/lib/dataQuality/rules"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { isFeatureOn } from "@/lib/features/server"
import { rowsOf } from "@/lib/xero/dbRows"

import type { AvaEvidence } from "./evidence"
import { asRecord, asString, jsonContent } from "./helpers"
import { requireAvaDbOrSoftFail } from "./postgresShared"
import type AvaTool from "./types"

export type DqRow = {
  id: number | string
  rule_key: string
  mba_number: string
  line_item_id: string | null
  client_name: string | null
  message: string
  fix_label: string
  fix_href: string
  owner_email: string | null
  first_seen_at: string
}

const MAX_ITEMS = 40

/** Overdue first, then oldest, as the queue screen orders them. */
export function shapeDataQualityItems(rows: DqRow[], who: string, overdueOnly: boolean, now: Date) {
  const items = rows
    .map((r) => {
      const item = { ruleKey: r.rule_key, firstSeenAt: r.first_seen_at }
      return {
        id: Number(r.id),
        rule: ruleLabel(r.rule_key),
        plan: r.mba_number,
        client: r.client_name,
        line: r.line_item_id,
        message: r.message,
        owner: r.owner_email ?? "unassigned",
        daysOpen: daysOpen(r.first_seen_at, now),
        overdue: isOverdue(item, now),
        fix: { label: r.fix_label, href: r.fix_href },
      }
    })
    .filter((i) => !overdueOnly || i.overdue)
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || b.daysOpen - a.daysOpen || a.id - b.id)
  const asAt = getMelbourneTodayISO(now)
  const evidence: AvaEvidence[] = [
    { label: `Open items (${who})`, value: items.length, source: "data_quality_items (Data quality queue)", asAt, href: "/data-quality" },
    { label: `Overdue items (${who})`, value: items.filter((i) => i.overdue).length, source: "isOverdue (lib/dataQuality/rules)", asAt, href: "/data-quality" },
  ]
  return { who, open: items.length, items: items.slice(0, MAX_ITEMS), more: Math.max(0, items.length - MAX_ITEMS), evidence }
}

function isMissingGrant(err: unknown): boolean {
  const code = (err as { code?: unknown })?.code
  const msg = err instanceof Error ? err.message : String(err)
  // Only a missing grant or table, never a column drift (that should surface as itself).
  return code === "42501" || /permission denied for (table|relation) data_quality_items|relation "data_quality_items" does not exist/i.test(msg)
}

export const getMyDataQualityItemsTool: AvaTool = {
  definition: {
    name: "get_my_data_quality_items",
    description:
      "Open Data quality items (plan problems the app's checks found: missing publisher, overlapping bursts, relabel drift, delivery on no line), each with its rule, plan, line, days open, overdue flag and fix link. Default: the signed-in person's items. Read only: resolving or dismissing happens on the Data quality screen.",
    input_schema: {
      type: "object",
      properties: {
        owner: { type: "string", description: "\"me\" (default), \"all\", \"unassigned\", or a person's email." },
        mba: { type: "string", description: "Only this plan's items." },
        overdueOnly: { type: "boolean", description: "Only overdue items. Default false." },
      },
      required: [],
      additionalProperties: false,
    },
  },
  async execute(input, context) {
    if (!context.roles.includes("admin")) return { content: "Data quality items are for staff only.", isError: true }
    if (!(await isFeatureOn("data_quality_queue"))) return { content: "The Data quality queue is turned off (Admin > Features).", isError: true }
    const gate = requireAvaDbOrSoftFail()
    if (!gate.ok) return gate.result
    const args = asRecord(input)
    const owner = (asString(args.owner) ?? "me").trim().toLowerCase()
    const me = context.userEmail?.trim().toLowerCase()
    if (owner === "me" && !me) return { content: "I can't tell who you are. Ask for \"all\" items or name an email.", isError: true }
    const ownerSql =
      owner === "all" ? sql`true` : owner === "unassigned" ? sql`i.owner_email IS NULL` : sql`i.owner_email = ${owner === "me" ? me : owner}`
    const mba = asString(args.mba)?.trim().toLowerCase()
    try {
      const rows = rowsOf<DqRow>(
        await getAvaDb().execute(sql`
          SELECT i.id, i.rule_key, i.mba_number, i.line_item_id, c.mp_client_name AS client_name, i.message,
            i.fix_label, i.fix_href, i.owner_email,
            to_char(i.first_seen_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS first_seen_at
          FROM data_quality_items i
          LEFT JOIN clients c ON c.id = i.client_id
          WHERE i.status = 'open' AND ${ownerSql} ${mba ? sql`AND lower(i.mba_number) = ${mba}` : sql``}
          ORDER BY i.first_seen_at ASC
          LIMIT 500
        `),
      )
      const who = owner === "me" ? (me as string) : owner
      return { content: jsonContent(shapeDataQualityItems(rows, who, args.overdueOnly === true, new Date())) }
    } catch (err) {
      if (isMissingGrant(err)) return { content: "AVA can't read the Data quality queue yet: it needs migrations 0123 and 0130.", isError: true }
      const message = err instanceof Error ? err.message : String(err)
      return { content: `Failed to load data quality items: ${message}`, isError: true }
    }
  },
}
