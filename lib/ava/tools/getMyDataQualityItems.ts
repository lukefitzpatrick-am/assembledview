/**
 * get_my_data_quality_items (switch `ava_helpers`, and `data_quality_queue` with `data_quality_plan_list`):
 * open Data quality items for a person, read through the queue screen's own
 * `listOpenDataQualityItems` after the admin check (fixed helper tools may use
 * app read functions; free SQL stays on `ava_readonly`). Read only: Resolve
 * and Dismiss stay on /data-quality.
 */
import { listOpenDataQualityItems } from "@/lib/dataQuality/items.server"
import { daysOpen, isOverdue, ruleLabel, type DataQualityItem } from "@/lib/dataQuality/rules"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { isFeatureOn } from "@/lib/features/server"

import type { AvaEvidence } from "./evidence"
import { asRecord, asString, jsonContent } from "./helpers"
import type AvaTool from "./types"

const MAX_ITEMS = 40

export type DqFilter = { owner: string; mba?: string; overdueOnly: boolean }

/** `owner` is "all", "unassigned" or a lower-case email. Overdue first, then oldest, as the queue screen orders them. */
export function shapeDataQualityItems(all: readonly DataQualityItem[], filter: DqFilter, now: Date) {
  const items = all
    .filter((r) =>
      filter.owner === "all" ? true : filter.owner === "unassigned" ? r.ownerEmail == null : r.ownerEmail?.toLowerCase() === filter.owner,
    )
    .filter((r) => !filter.mba || r.mbaNumber.toLowerCase() === filter.mba)
    .map((r) => ({
      id: r.id,
      rule: ruleLabel(r.ruleKey),
      plan: r.mbaNumber,
      client: r.clientName,
      line: r.lineItemId,
      message: r.message,
      owner: r.ownerName ?? r.ownerEmail ?? "unassigned",
      daysOpen: daysOpen(r.firstSeenAt, now),
      overdue: isOverdue(r, now),
      fix: { label: r.fixLabel, href: r.fixHref },
    }))
    .filter((i) => !filter.overdueOnly || i.overdue)
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || b.daysOpen - a.daysOpen || a.id - b.id)
  const asAt = getMelbourneTodayISO(now)
  const who = filter.owner
  const evidence: AvaEvidence[] = [
    { label: `Open items (${who})`, value: items.length, source: "listOpenDataQualityItems (Data quality queue)", asAt, href: "/data-quality/queue" },
    { label: `Overdue items (${who})`, value: items.filter((i) => i.overdue).length, source: "isOverdue (lib/dataQuality/rules)", asAt, href: "/data-quality/queue" },
  ]
  return { who, open: items.length, items: items.slice(0, MAX_ITEMS), more: Math.max(0, items.length - MAX_ITEMS), evidence }
}

export const getMyDataQualityItemsTool: AvaTool = {
  definition: {
    name: "get_my_data_quality_items",
    description:
      "Open Data quality items (plan problems the app's checks found: missing publisher, overlapping bursts, relabel drift, delivery on no line), each with its rule, plan, line, owner, days open, overdue flag and fix link. Default: the signed-in person's items. Read only: resolving or dismissing happens on the Data quality screen.",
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
    if (!(await isFeatureOn("data_quality_queue")) || !(await isFeatureOn("data_quality_plan_list"))) {
      return { content: "The Data quality plan problems list is turned off (Admin > Features).", isError: true }
    }
    const args = asRecord(input)
    const asked = (asString(args.owner) ?? "me").trim().toLowerCase()
    const me = context.userEmail?.trim().toLowerCase()
    if (asked === "me" && !me) return { content: "I can't tell who you are. Ask for \"all\" items or name an email.", isError: true }
    const owner = asked === "me" ? (me as string) : asked
    try {
      const all = await listOpenDataQualityItems()
      return {
        content: jsonContent(
          shapeDataQualityItems(all, { owner, mba: asString(args.mba)?.trim().toLowerCase(), overdueOnly: args.overdueOnly === true }, new Date()),
        ),
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      return { content: `Failed to load data quality items: ${message}`, isError: true }
    }
  },
}
