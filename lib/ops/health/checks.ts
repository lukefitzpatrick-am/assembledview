import "server-only"

import { sql } from "drizzle-orm"

import { db } from "@/db"
import { arrivalRows, readFirstSyncs, withFirstSyncs } from "@/lib/dataQuality/arrivalRecord.server"
import { readSourceArrival } from "@/lib/dataQuality/sourceArrival.server"
import { getCachedPlanningMeta } from "@/lib/planning/metaCache"
import type { OpsCheckResult } from "./types"
import { sourcesHealth } from "./status"
import { getMelbourneTodayISO, melbourneParts } from "@/lib/dates/melbourne"
import { loadWebVitalsP75 } from "@/lib/vitals/store.server"
import { webVitalsCheck } from "@/lib/vitals/summary"

/** Q463: the same rules and sources as Data quality > Sources, with the first sync from the daily record. */
async function checkDataSources(now: Date): Promise<OpsCheckResult> {
  const asOfDate = getMelbourneTodayISO(now)
  try {
    const [reads, firstSyncs] = await Promise.all([readSourceArrival(), readFirstSyncs(asOfDate)])
    return sourcesHealth(arrivalRows(withFirstSyncs(reads, firstSyncs, asOfDate), melbourneParts(now)))
  } catch (err) {
    return { name: "Data sources", status: "red", detail: err instanceof Error ? err.message : String(err) }
  }
}

/** Methodology rows ≥ 9 (catches pending Snowsight seeds). */
export async function checkPlanningMethodology(): Promise<OpsCheckResult> {
  try {
    const meta = await getCachedPlanningMeta()
    const count = meta.methodology?.length ?? 0
    if (count >= 9) {
      return {
        name: "Planning methodology data",
        status: "green",
        detail: `${count} methodology rows (≥ 9)`,
      }
    }
    return {
      name: "Planning methodology data",
      status: "amber",
      detail: `${count} methodology rows (expected ≥ 9 — pending Snowsight seeds?)`,
    }
  } catch (err) {
    return {
      name: "Planning methodology data",
      status: "red",
      detail: err instanceof Error ? err.message : String(err),
    }
  }
}

export const XERO_SYNC_STAGES = ["invoices", "import", "contacts", "pdfs"] as const
export type XeroSyncStageName = (typeof XERO_SYNC_STAGES)[number]

const XERO_SYNC_GREEN_HOURS = 36
const STALE_RUNNING_MS = 2 * 60 * 60 * 1000

export type XeroStageSuccess = {
  stage: string
  run_started_at: string | Date | null
}

export type XeroStageLogRow = {
  id?: number
  stage: string | null
  status: string | null
  run_started_at: string | Date | null
  /** Rows the stage stored. An `incomplete` run that stored rows is progress. */
  invoices_upserted?: number | string | null
}

function ageHours(startedAt: Date, now: Date): number {
  return (now.getTime() - startedAt.getTime()) / 3_600_000
}

/**
 * Newest success row per stage (an `incomplete` run that stored rows counts,
 * so a PDF backlog draining 10 a run stays green). Green only when every stage
 * succeeded within 36h. Any missing or older success is red. There is no amber band.
 */
export function xeroSyncFreshnessFromStages(
  newestSuccessByStage: Partial<Record<XeroSyncStageName, XeroStageSuccess | null>>,
  now: Date = new Date(),
): OpsCheckResult {
  const name = "Xero sync freshness"
  const parts: string[] = []
  let red = false
  for (const stage of XERO_SYNC_STAGES) {
    const row = newestSuccessByStage[stage]
    if (!row?.run_started_at) {
      red = true
      parts.push(`${stage}=none`)
      continue
    }
    const startedAt = new Date(row.run_started_at)
    if (Number.isNaN(startedAt.getTime())) {
      red = true
      parts.push(`${stage}=unparseable`)
      continue
    }
    const hours = ageHours(startedAt, now)
    if (hours > XERO_SYNC_GREEN_HOURS) red = true
    parts.push(`${stage}=${Math.round(hours)}h`)
  }
  return {
    name,
    status: red ? "red" : "green",
    detail: parts.join("; "),
  }
}

function isStaleRunning(row: XeroStageLogRow, now: Date): boolean {
  if (row.status !== "running" || !row.run_started_at) return false
  const started = new Date(row.run_started_at)
  if (Number.isNaN(started.getTime())) return true
  return now.getTime() - started.getTime() > STALE_RUNNING_MS
}

function isStageFailure(row: XeroStageLogRow, now: Date): boolean {
  if (row.status === "failed") return true
  if (row.status === "incomplete") return !(Number(row.invoices_upserted ?? 0) > 0)
  return isStaleRunning(row, now)
}

/**
 * A stage alerts when its two newest considered runs both failed or timed out.
 * `incomplete` is the clean budget stop; it counts as a failure only when it
 * stored nothing (an incomplete run that stored rows is a backlog draining). A `running` row older than 2h is a
 * platform kill. A `running` row newer than 2h is still in flight and skipped.
 */
export function xeroStageConsecutiveFailures(
  rows: XeroStageLogRow[],
  now: Date = new Date(),
): XeroSyncStageName[] {
  const alerted: XeroSyncStageName[] = []
  for (const stage of XERO_SYNC_STAGES) {
    const considered = rows
      .filter((r) => r.stage === stage)
      .filter((r) => r.status !== "running" || isStaleRunning(r, now))
      .toSorted((a, b) => (b.id ?? 0) - (a.id ?? 0))
    const newest = considered.slice(0, 2)
    if (newest.length === 2 && newest.every((r) => isStageFailure(r, now))) {
      alerted.push(stage)
    }
  }
  return alerted
}

export function xeroStageFailureCheck(
  rows: XeroStageLogRow[],
  now: Date = new Date(),
): OpsCheckResult {
  const name = "Xero sync stage failures"
  const alerted = xeroStageConsecutiveFailures(rows, now)
  if (alerted.length === 0) {
    return { name, status: "green", detail: "no stage failed twice in a row" }
  }
  return {
    name,
    status: "red",
    detail: alerted
      .map((stage) => `${stage} failed or timed out on 2 consecutive runs`)
      .join("; "),
  }
}

export async function checkXeroSyncFreshness(
  now: Date = new Date(),
): Promise<OpsCheckResult> {
  try {
    const result = await db.execute(sql`
      SELECT DISTINCT ON (stage)
        stage, run_started_at
      FROM xero_sync_log
      WHERE (status = 'success' OR (status = 'incomplete' AND COALESCE(invoices_upserted, 0) > 0))
        AND stage IN ('invoices', 'import', 'contacts', 'pdfs')
      ORDER BY stage, run_started_at DESC NULLS LAST
    `)
    const rows = (
      Array.isArray(result)
        ? result
        : ((result as { rows?: XeroStageSuccess[] }).rows ?? [])
    ) as XeroStageSuccess[]
    const byStage: Partial<Record<XeroSyncStageName, XeroStageSuccess | null>> = {}
    for (const stage of XERO_SYNC_STAGES) byStage[stage] = null
    for (const row of rows) {
      if (
        row.stage === "invoices" ||
        row.stage === "import" ||
        row.stage === "contacts" ||
        row.stage === "pdfs"
      ) {
        byStage[row.stage] = row
      }
    }
    return xeroSyncFreshnessFromStages(byStage, now)
  } catch (err) {
    return {
      name: "Xero sync freshness",
      status: "red",
      detail: err instanceof Error ? err.message : String(err),
    }
  }
}

export async function checkXeroStageFailures(
  now: Date = new Date(),
): Promise<OpsCheckResult> {
  try {
    const result = await db.execute(sql`
      SELECT id, stage, status, run_started_at, invoices_upserted
      FROM xero_sync_log
      WHERE stage IN ('invoices', 'import', 'contacts', 'pdfs')
      ORDER BY id DESC
      LIMIT 40
    `)
    const rows = (
      Array.isArray(result)
        ? result
        : ((result as { rows?: XeroStageLogRow[] }).rows ?? [])
    ) as XeroStageLogRow[]
    return xeroStageFailureCheck(
      rows.map((r) => ({ ...r, id: r.id != null ? Number(r.id) : undefined })),
      now,
    )
  } catch (err) {
    return {
      name: "Xero sync stage failures",
      status: "red",
      detail: err instanceof Error ? err.message : String(err),
    }
  }
}

/** D6 A: p75 Web Vitals per page for the last day (lib/vitals). */
async function checkWebVitals(): Promise<OpsCheckResult> {
  try {
    return webVitalsCheck(await loadWebVitalsP75())
  } catch (err) {
    console.error("[ops-health] web vitals read failed", err)
    return { name: "Web Vitals (last day, p75)", status: "amber", detail: "Could not read web_vitals." }
  }
}

export async function runOpsHealthChecks(now: Date = new Date()) {
  const asOfDate = getMelbourneTodayISO(now)

  const [sources, methodology, xeroSync, xeroFailures, vitals] = await Promise.all([
    checkDataSources(now),
    checkPlanningMethodology(),
    checkXeroSyncFreshness(now),
    checkXeroStageFailures(now),
    checkWebVitals(),
  ])

  return {
    asOfDate,
    checkedAt: now.toISOString(),
    results: [
      sources,
      methodology,
      xeroSync,
      xeroFailures,
      vitals,
    ],
  }
}
