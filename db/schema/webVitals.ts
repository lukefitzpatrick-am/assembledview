/**
 * web_vitals (migration 0129, D6 A). SQL is source of truth.
 * Core Web Vitals readings by route pattern (never a concrete path), kept 35
 * days. Written by /api/vitals, read and pruned by the daily ops-health run
 * (lib/vitals/store.server.ts). RLS on; no ava_readonly grant.
 */
import { sql } from "drizzle-orm"
import { bigint, check, doublePrecision, index, pgTable, text, timestamp } from "drizzle-orm/pg-core"

export const webVitals = pgTable(
  "web_vitals",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    recordedAt: timestamp("recorded_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    /** CLS | FCP | FID | INP | LCP | TTFB */
    metric: text("metric").notNull(),
    /** Milliseconds; CLS is a score. */
    value: doublePrecision("value").notNull(),
    /** good | needs-improvement | poor | unknown */
    rating: text("rating").notNull(),
    /** Route manifest pattern, e.g. /mediaplans/mba/[mba_number]/edit. */
    route: text("route").notNull(),
  },
  (table) => [
    index("web_vitals_recorded_at_idx").on(table.recordedAt),
    check("web_vitals_metric_check", sql`${table.metric} IN ('CLS', 'FCP', 'FID', 'INP', 'LCP', 'TTFB')`),
    check("web_vitals_value_check", sql`${table.value} >= 0`),
    check("web_vitals_rating_check", sql`${table.rating} IN ('good', 'needs-improvement', 'poor', 'unknown')`),
    check("web_vitals_route_check", sql`char_length(${table.route}) BETWEEN 1 AND 200`),
  ],
)
