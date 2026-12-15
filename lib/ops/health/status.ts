import type { ArrivalRow } from "@/lib/dataQuality/arrivalRecord.server"
import { ARRIVAL_LABEL, SOURCES, type ArrivalState } from "@/lib/dataQuality/sourceArrival"

import type { OpsCheckResult, OpsCheckStatus, OpsHealthReport } from "./types"

export function summariseStatuses(results: OpsCheckResult[]): Pick<
  OpsHealthReport,
  "redCount" | "amberCount" | "greenCount"
> {
  let redCount = 0
  let amberCount = 0
  let greenCount = 0
  for (const r of results) {
    if (r.status === "red") redCount++
    else if (r.status === "amber") amberCount++
    else greenCount++
  }
  return { redCount, amberCount, greenCount }
}

/**
 * Subject: `AV ops ✅ all green` / `AV ops ⚠ n amber` / `AV ops 🔴 n red — <first red name>`
 */
export function buildOpsHealthSubject(results: OpsCheckResult[]): string {
  const { redCount, amberCount } = summariseStatuses(results)
  if (redCount > 0) {
    const firstRed = results.find((r) => r.status === "red")?.name ?? "check"
    return `AV ops 🔴 ${redCount} red — ${firstRed}`
  }
  if (amberCount > 0) {
    return `AV ops ⚠ ${amberCount} amber`
  }
  return "AV ops ✅ all green"
}

export function worstStatus(statuses: OpsCheckStatus[]): OpsCheckStatus {
  if (statuses.includes("red")) return "red"
  if (statuses.includes("amber")) return "amber"
  return "green"
}

const SOURCE_STATUS: Partial<Record<ArrivalState, OpsCheckStatus>> = { missing: "red", no_rows: "red", late: "amber", partial: "amber" }

/**
 * Data sources (Q463): the Data quality > Sources rules (`judgeSource`), every
 * source. Missing or no rows with a live line is red; late or partial is amber.
 * Synced with nothing running, waiting and not expected are green.
 */
export function sourcesHealth(rows: readonly Pick<ArrivalRow, "sourceKey" | "state">[]): OpsCheckResult {
  const problems = rows.filter((r) => SOURCE_STATUS[r.state])
  const label = (key: string) => SOURCES.find((s) => s.key === key)?.label ?? key
  return {
    name: "Data sources",
    status: worstStatus(problems.map((r) => SOURCE_STATUS[r.state]!)),
    detail: problems.length
      ? problems.map((r) => `${label(r.sourceKey)}: ${ARRIVAL_LABEL[r.state]}`).join("; ")
      : `All ${rows.length} sources fine`,
  }
}
