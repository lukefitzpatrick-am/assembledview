/**
 * D6 A: the daily Web Vitals line in the ops-health email. Pure: rows in, a
 * check result out. p75 per route and metric over the last day, rated with
 * web.dev's thresholds; routes with fewer than MIN_SAMPLES readings are left
 * out so one slow load does not colour the day.
 */
import type { OpsCheckResult } from "@/lib/ops/health/types"

export type VitalsP75Row = { route: string; metric: string; p75: number; samples: number }

/** web.dev "good" and "poor" boundaries (ms; CLS is a score). */
const THRESHOLDS: Record<string, { good: number; poor: number }> = {
  LCP: { good: 2500, poor: 4000 },
  INP: { good: 200, poor: 500 },
  CLS: { good: 0.1, poor: 0.25 },
  FCP: { good: 1800, poor: 3000 },
  TTFB: { good: 800, poor: 1800 },
}
/** The three Core Web Vitals set the status; FCP and TTFB are listed only. */
const CORE = new Set(["LCP", "INP", "CLS"])
const MIN_SAMPLES = 5
const NAME = "Web Vitals (last day, p75)"

type Rated = VitalsP75Row & { rating: "good" | "needs-improvement" | "poor"; over: number }

function rate(row: VitalsP75Row): Rated | null {
  const t = THRESHOLDS[row.metric]
  if (!t) return null
  const rating = row.p75 > t.poor ? "poor" : row.p75 > t.good ? "needs-improvement" : "good"
  return { ...row, rating, over: row.p75 / t.good }
}

function show(r: Rated): string {
  const value = r.metric === "CLS" ? r.p75.toFixed(2) : `${Math.round(r.p75)} ms`
  return `${r.route} ${r.metric} ${value} (${r.samples})`
}

/** null rows: the table isn't there yet (migration 0130 not applied). */
export function webVitalsCheck(rows: VitalsP75Row[] | null): OpsCheckResult {
  if (rows === null) {
    return { name: NAME, status: "amber", detail: "Not stored yet: migration 0130 (web_vitals) is not applied." }
  }
  const rated = rows
    .filter((r) => r.samples >= MIN_SAMPLES)
    .map(rate)
    .filter((r): r is Rated => r !== null)
  if (rated.length === 0) {
    return { name: NAME, status: "green", detail: `No page had ${MIN_SAMPLES} or more readings in the last day.` }
  }
  const core = rated.filter((r) => CORE.has(r.metric))
  const status = core.some((r) => r.rating === "poor")
    ? "red"
    : core.some((r) => r.rating === "needs-improvement")
      ? "amber"
      : "green"
  const worst = rated
    .filter((r) => r.rating !== "good")
    .toSorted((a, b) => b.over - a.over)
    .slice(0, 5)
  const pages = new Set(rated.map((r) => r.route)).size
  const detail =
    worst.length === 0
      ? `All ${pages} pages good.`
      : `Worst: ${worst.map(show).join("; ")}. ${pages} pages measured.`
  return { name: NAME, status, detail }
}
