/**
 * Read side of the plan Changes panel: one saved version, the saved version
 * before it, and what changed (lib/mediaplan/versionChanges.ts). Reads only.
 */
import "server-only"

import { asc, eq, inArray, sql } from "drizzle-orm"

import { getDb, schema } from "@/db"
import {
  diffPlanVersions,
  type PlanVersionStamp,
  type VersionChanges,
  type VersionChangesLine,
  type VersionChangesPlan,
} from "@/lib/mediaplan/versionChanges"


export type PlanVersionChangesResult =
  | { ok: false; status: 404; error: string }
  | {
      ok: true
      version: PlanVersionStamp
      /** The saved version this one is compared with; null for the first. */
      previous: PlanVersionStamp | null
      /** Every saved version number, oldest first, for previous and next. */
      versionNumbers: number[]
      changes: VersionChanges | null
    }

type VersionRow = Pick<
  typeof schema.mediaPlanVersions.$inferSelect,
  | "id" | "versionNumber" | "createdAt" | "publishedAt" | "publishedBy" | "campaignName" | "campaignStatus"
  | "campaignStartDate" | "campaignEndDate" | "campaignBudgetCents" | "brand" | "clientContact" | "poNumber" | "fixedFee"
>

function stamp(row: VersionRow): PlanVersionStamp {
  return {
    versionNumber: row.versionNumber,
    createdAt: row.createdAt,
    publishedAt: row.publishedAt ?? null,
    publishedBy: row.publishedBy ?? null,
  }
}

function planOf(row: VersionRow): VersionChangesPlan {
  return {
    campaignName: row.campaignName,
    campaignStatus: row.campaignStatus,
    campaignStartDate: row.campaignStartDate,
    campaignEndDate: row.campaignEndDate,
    campaignBudgetCents: row.campaignBudgetCents,
    brand: row.brand,
    clientContact: row.clientContact,
    poNumber: row.poNumber,
    fixedFee: row.fixedFee,
  }
}

/** `versionNumber` null: the newest saved version. `againstPublished`: compare with the last published version before it. */
export async function readPlanVersionChanges(
  mbaNumber: string,
  versionNumber: number | null,
  opts?: { againstPublished?: boolean },
): Promise<PlanVersionChangesResult> {
  const db = getDb()
  const masters = await db
    .select({ id: schema.mediaPlanMasters.id })
    .from(schema.mediaPlanMasters)
    .where(sql`lower(${schema.mediaPlanMasters.mbaNumber}) = ${mbaNumber.trim().toLowerCase()}`)
    .limit(1)
  const master = masters[0]
  if (!master) return { ok: false, status: 404, error: "Media plan not found" }

  const v = schema.mediaPlanVersions
  // Only what the panel shows: not the schedules, slices or files.
  const versions = await db
    .select({
      id: v.id,
      versionNumber: v.versionNumber,
      createdAt: v.createdAt,
      publishedAt: v.publishedAt,
      publishedBy: v.publishedBy,
      campaignName: v.campaignName,
      campaignStatus: v.campaignStatus,
      campaignStartDate: v.campaignStartDate,
      campaignEndDate: v.campaignEndDate,
      campaignBudgetCents: v.campaignBudgetCents,
      brand: v.brand,
      clientContact: v.clientContact,
      poNumber: v.poNumber,
      fixedFee: v.fixedFee,
    })
    .from(v)
    .where(eq(schema.mediaPlanVersions.masterId, master.id))
    .orderBy(asc(schema.mediaPlanVersions.versionNumber))
  if (versions.length === 0) return { ok: false, status: 404, error: "This plan has no saved version" }

  const at =
    versionNumber == null
      ? versions.length - 1
      : versions.findIndex((v) => v.versionNumber === versionNumber)
  if (at < 0) return { ok: false, status: 404, error: `Version ${versionNumber} not found` }
  const current = versions[at]!
  // againstPublished (the publish note, Q318): the last version sent to the client before this one.
  const prior = opts?.againstPublished
    ? (versions.slice(0, at).reverse().find((v) => v.publishedAt != null) ?? null)
    : at > 0
      ? versions[at - 1]!
      : null

  let changes: VersionChanges | null = null
  if (prior) {
    const ids = [prior.id, current.id]
    const rows = await db
      .select({
        versionId: schema.lineItems.versionId,
        lineItemId: schema.lineItems.lineItemId,
        channel: schema.lineItems.channel,
        publisher: schema.lineItems.publisher,
        platform: schema.lineItems.platform,
        market: schema.lineItems.market,
        buyType: schema.lineItems.buyType,
        bidStrategy: schema.lineItems.bidStrategy,
        fixedCostMedia: schema.lineItems.fixedCostMedia,
        fixedCostFrom: schema.lineItems.fixedCostFrom,
        clientPaysForMedia: schema.lineItems.clientPaysForMedia,
        budgetIncludesFees: schema.lineItems.budgetIncludesFees,
        noAdserving: schema.lineItems.noAdserving,
        bursts: schema.lineItems.bursts,
      })
      .from(schema.lineItems)
      .where(inArray(schema.lineItems.versionId, ids))
      .orderBy(asc(schema.lineItems.position), asc(schema.lineItems.lineItemId))
    const linesOf = (versionId: number): VersionChangesLine[] =>
      rows.filter((r) => r.versionId === versionId)
    changes = diffPlanVersions(
      { plan: planOf(prior), lines: linesOf(prior.id) },
      { plan: planOf(current), lines: linesOf(current.id) },
    )
  }

  return {
    ok: true,
    version: stamp(current),
    previous: prior ? stamp(prior) : null,
    versionNumbers: versions.map((v) => v.versionNumber),
    changes,
  }
}

export type { PlanVersionStamp }
