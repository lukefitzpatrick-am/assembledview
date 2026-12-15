/**
 * data_source_arrivals (0165) and data_source_ignored_names (0166). SQL is source of truth.
 *
 * data_source_arrivals: the daily arrival record for Data quality > Sources
 * (Q458). One row per Melbourne day and source, written every 30 minutes in the
 * morning by /api/cron/data-source-arrivals (lib/dataQuality/arrivalRecord.server.ts).
 * first_synced_at is the sync time first seen that day and never moves, so a later
 * second sync does not make a source late. Stamps are Melbourne `YYYY-MM-DD HH:MM` text,
 * as the Snowflake read returns them. RLS on; no ava_readonly grant.
 *
 * data_source_ignored_names: "Not ours, ignore" (Q464). A platform name (channel and
 * platform entity id) hidden from Sources and the Data quality sweep for good, with a
 * reason, until someone restores it (restored_at set; the row stays as history).
 * One live row per name. RLS on; no ava_readonly grant.
 */
import { sql } from "drizzle-orm"
import { bigint, check, date, integer, pgTable, primaryKey, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"

export const dataSourceArrivals = pgTable(
  "data_source_arrivals",
  {
    day: date("day", { mode: "string" }).notNull(),
    sourceKey: text("source_key").notNull(),
    state: text("state").notNull(),
    syncedAt: text("synced_at"),
    firstSyncedAt: text("first_synced_at"),
    rowsYesterday: integer("rows_yesterday").notNull(),
    liveLines: integer("live_lines").notNull(),
    checkedAt: timestamp("checked_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: "data_source_arrivals_pkey", columns: [table.day, table.sourceKey] }),
    check(
      "data_source_arrivals_state_check",
      sql`${table.state} IN ('on_time', 'late', 'partial', 'no_rows', 'missing', 'waiting', 'quiet', 'not_expected')`,
    ),
  ],
)

export const dataSourceIgnoredNames = pgTable(
  "data_source_ignored_names",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    channel: text("channel").notNull(),
    platformEntityId: text("platform_entity_id").notNull(),
    name: text("name"),
    reason: text("reason").notNull(),
    ignoredBy: text("ignored_by").notNull(),
    ignoredAt: timestamp("ignored_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    restoredBy: text("restored_by"),
    restoredAt: timestamp("restored_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    uniqueIndex("data_source_ignored_names_live_uq")
      .on(table.channel, table.platformEntityId)
      .where(sql`${table.restoredAt} IS NULL`),
    check("data_source_ignored_names_reason_check", sql`char_length(btrim(${table.reason})) BETWEEN 1 AND 1000`),
  ],
)
