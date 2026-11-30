/**
 * D6 A: keep Web Vitals past Vercel's one day of logs (web_vitals, migration
 * 0130). Readings are stored by route pattern, never the concrete path. Until
 * the table exists both calls skip it: the insert is dropped (the log line
 * stays) and the summary reports the table missing.
 */
import "server-only"

import { sql } from "drizzle-orm"

import { getDb } from "@/db"
import { isMissingRelation } from "@/lib/db/pgError"
import { webVitals } from "@/db/schema"
import { matchRoute } from "@/lib/nav/routeManifest"
import { rowsOf } from "@/lib/xero/dbRows"

import type { VitalsP75Row } from "./summary"
import type { WebVital } from "./webVital"

/** Readings older than this are deleted by the daily summary. */
const KEEP_DAYS = 35

/** The manifest pattern for a path; "other" when no page matches. */
export function vitalRoute(path: string): string {
  return matchRoute(path)?.path ?? "other"
}

export async function recordWebVital(vital: WebVital): Promise<void> {
  try {
    await getDb()
      .insert(webVitals)
      .values({ metric: vital.name, value: vital.value, rating: vital.rating, route: vitalRoute(vital.path) })
  } catch (err) {
    if (!isMissingRelation(err)) console.error("[web-vitals] store failed", err)
  }
}

/** p75 per route and metric over the last day, and prunes old rows. null when the table is missing. */
export async function loadWebVitalsP75(): Promise<VitalsP75Row[] | null> {
  const db = getDb()
  try {
    const result = await db.execute(sql`
      SELECT route, metric,
             percentile_cont(0.75) WITHIN GROUP (ORDER BY value) AS p75,
             count(*)::int AS samples
      FROM web_vitals
      WHERE recorded_at >= now() - interval '1 day'
      GROUP BY route, metric
    `)
    try {
      await db.execute(sql`DELETE FROM web_vitals WHERE recorded_at < now() - make_interval(days => ${KEEP_DAYS})`)
    } catch (err) {
      console.error("[web-vitals] prune failed", err)
    }
    return rowsOf<{ route: string; metric: string; p75: number | string; samples: number | string }>(result).map((r) => ({
      route: r.route,
      metric: r.metric,
      p75: Number(r.p75),
      samples: Number(r.samples),
    }))
  } catch (err) {
    if (isMissingRelation(err)) return null
    throw err
  }
}
