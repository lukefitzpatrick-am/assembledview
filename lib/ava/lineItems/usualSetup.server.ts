import "server-only"

import { and, desc, eq, sql } from "drizzle-orm"

import { getDb, schema } from "@/db"
import { fetchLineItemsFromPostgres } from "@/lib/data/readMediaPlans"
import { toCents } from "@/lib/money/cents"

import { PLAN_EDIT_LINE_CHANNEL, setupFromRow, type PlanEditChannel, type PlanLineSetup } from "./planEditOps"

/**
 * Q776 ("same targeting as normal"): the client's usual set-up for a channel is
 * the lines on that channel in the client's most recent published plan (by
 * campaign start). Read only. Budgets are shown for context, never copied.
 */
export type UsualLine = {
  line: number
  setup: PlanLineSetup
  buyType: string
  /** The last burst's rate, or null. */
  rate: number | null
  months: number
  totalCents: number
}
export type UsualSetup = { mba: string; campaignName: string | null; start: string | null; end: string | null; lines: UsualLine[] }

const { mediaPlanMasters, mediaPlanVersions, lineItems } = schema
const sameClient = (name: string) => sql`lower(trim(coalesce(${mediaPlanMasters.mpClientName}, ''))) = ${name.trim().toLowerCase()}`

function burstsOf(row: Record<string, unknown>): Record<string, unknown>[] {
  let raw = row.bursts ?? row.bursts_json
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw)
    } catch {
      return []
    }
  }
  return Array.isArray(raw) ? (raw.filter((b) => b && typeof b === "object") as Record<string, unknown>[]) : []
}

const num = (v: unknown) => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/[^0-9.-]/g, ""))
  return Number.isFinite(n) ? n : null
}

/** One saved line as the card and the tool see it. Exported for tests. */
export function usualLine(row: Record<string, unknown>, index: number): UsualLine {
  const bursts = burstsOf(row)
  const rate = num(bursts[bursts.length - 1]?.buyAmount)
  const months = new Set(bursts.map((b) => String(b.startDate ?? "").slice(0, 7)).filter((m) => /^\d{4}-\d{2}$/.test(m)))
  return {
    line: index + 1,
    setup: setupFromRow(row),
    buyType: String(row.buy_type ?? "").trim().toLowerCase(),
    rate: rate != null && rate > 0 ? rate : null,
    months: months.size,
    totalCents: bursts.reduce((n, b) => n + toCents(num(b.budget) ?? 0), 0),
  }
}

/** The plan a usual set-up comes from: published, this client, with lines on the channel. */
async function latestPublished(clientName: string, channel: PlanEditChannel, mba?: string) {
  const rows = await getDb()
    .select({
      mba: mediaPlanMasters.mbaNumber,
      versionNumber: mediaPlanVersions.versionNumber,
      campaignName: mediaPlanVersions.campaignName,
      start: mediaPlanVersions.campaignStartDate,
      end: mediaPlanVersions.campaignEndDate,
    })
    .from(mediaPlanMasters)
    .innerJoin(mediaPlanVersions, eq(mediaPlanVersions.id, mediaPlanMasters.publishedVersionId))
    .where(
      and(
        sameClient(clientName),
        mba ? eq(mediaPlanMasters.mbaNumber, mba) : undefined,
        sql`exists (select 1 from ${lineItems} where ${lineItems.versionId} = ${mediaPlanVersions.id} and ${lineItems.channel} = ${PLAN_EDIT_LINE_CHANNEL[channel]})`,
      ),
    )
    .orderBy(sql`${mediaPlanVersions.campaignStartDate} desc nulls last`, desc(mediaPlanVersions.id))
    .limit(1)
  return rows[0] ?? null
}

export async function readUsualSetup(clientName: string, channel: PlanEditChannel): Promise<UsualSetup | null> {
  const plan = await latestPublished(clientName, channel)
  if (!plan) return null
  const rows = await fetchLineItemsFromPostgres(plan.mba, plan.versionNumber, PLAN_EDIT_LINE_CHANNEL[channel])
  return {
    mba: plan.mba,
    campaignName: plan.campaignName ?? null,
    start: plan.start ?? null,
    end: plan.end ?? null,
    lines: rows.map((r, i) => usualLine(r, i)),
  }
}

/** One line of a published plan of this client, for copying; null when the plan or line isn't there. */
export async function readSetupLine(clientName: string, mba: string, channel: PlanEditChannel, line: number): Promise<UsualLine | null> {
  const plan = await latestPublished(clientName, channel, mba)
  if (!plan) return null
  const rows = await fetchLineItemsFromPostgres(plan.mba, plan.versionNumber, PLAN_EDIT_LINE_CHANNEL[channel])
  const row = rows[line - 1]
  return row ? usualLine(row, line - 1) : null
}
