/**
 * pacing_line_snapshots (migration 0142). SQL is source of truth.
 * The Pacing lines from the daily 8am build, one row per scope, overwritten
 * each build (a cache, never grows). Written and read only by
 * lib/pacing/lines/lineSnapshotStore.ts. RLS on; no ava_readonly grant.
 */
import { sql } from "drizzle-orm"
import { check, date, integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core"

export const pacingLineSnapshots = pgTable(
  "pacing_line_snapshots",
  {
    /** 'all' (staff, unscoped). */
    scopeKey: text("scope_key").primaryKey(),
    asOfDate: date("as_of_date", { mode: "string" }).notNull(),
    countToDate: date("count_to_date", { mode: "string" }).notNull(),
    /** PacingLine[] */
    lines: jsonb("lines").$type<unknown[]>().notNull(),
    lineCount: integer("line_count").notNull(),
    generatedAt: timestamp("generated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [
    check("pacing_line_snapshots_lines_check", sql`jsonb_typeof(${table.lines}) = 'array'`),
    check("pacing_line_snapshots_count_check", sql`${table.lineCount} >= 0`),
  ],
)
