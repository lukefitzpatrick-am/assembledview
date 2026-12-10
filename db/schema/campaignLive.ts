/**
 * campaign_optimisations (0153) + campaign_month_end_marks (0154). SQL is source of truth.
 * Campaign path phase F (the live loop). Optimisations: the log on the campaign
 * (Q321): date, optional plan line, change, why, who; remove archives. Month-end
 * marks: hand ticks on the month-end card (Q323); a view only, billing never reads
 * it; untick archives. Read and written only by lib/campaignPath/live.server.ts.
 * RLS on; no ava_readonly grant. Staff only.
 */
import { sql } from "drizzle-orm"
import { bigint, check, date, index, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"

import { mediaPlanMasters } from "./planCore"

export const campaignOptimisations = pgTable(
  "campaign_optimisations",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    mbaNumber: text("mba_number")
      .notNull()
      .references(() => mediaPlanMasters.mbaNumber, { onDelete: "cascade", onUpdate: "cascade" }),
    loggedOn: date("logged_on", { mode: "string" }).notNull(),
    /** A line of the published plan when one was picked; null = the whole campaign. */
    lineItemId: text("line_item_id"),
    /** The line as it read when logged, so the log still reads after a re-plan. */
    lineLabel: text("line_label"),
    change: text("change").notNull(),
    why: text("why").notNull(),
    /** Login email, lower case. */
    loggedBy: text("logged_by").notNull(),
    loggedAt: timestamp("logged_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true, mode: "string" }),
    archivedBy: text("archived_by"),
  },
  (table) => [
    index("campaign_optimisations_mba_idx").on(table.mbaNumber, table.loggedOn).where(sql`archived_at IS NULL`),
    check("campaign_optimisations_change_check", sql`char_length(btrim(${table.change})) BETWEEN 1 AND 500`),
    check("campaign_optimisations_why_check", sql`char_length(btrim(${table.why})) BETWEEN 1 AND 500`),
    check("campaign_optimisations_line_label_check", sql`${table.lineLabel} IS NULL OR char_length(${table.lineLabel}) <= 200`),
    check(
      "campaign_optimisations_logged_by_check",
      sql`${table.loggedBy} = lower(btrim(${table.loggedBy})) AND char_length(${table.loggedBy}) BETWEEN 3 AND 320`,
    ),
  ],
)

export const campaignMonthEndMarks = pgTable(
  "campaign_month_end_marks",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    mbaNumber: text("mba_number")
      .notNull()
      .references(() => mediaPlanMasters.mbaNumber, { onDelete: "cascade", onUpdate: "cascade" }),
    /** YYYY-MM. */
    month: text("month").notNull(),
    /** partner_proformas | aa_proforma | delivery_locked (MONTH_END_ITEMS in lib/campaignPath/live.ts). */
    item: text("item").notNull(),
    /** Login email, lower case. */
    markedBy: text("marked_by").notNull(),
    markedAt: timestamp("marked_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true, mode: "string" }),
    archivedBy: text("archived_by"),
  },
  (table) => [
    uniqueIndex("campaign_month_end_marks_active_uq").on(table.mbaNumber, table.month, table.item).where(sql`archived_at IS NULL`),
    check("campaign_month_end_marks_month_check", sql`${table.month} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
    check("campaign_month_end_marks_item_check", sql`${table.item} IN ('partner_proformas', 'aa_proforma', 'delivery_locked')`),
    check(
      "campaign_month_end_marks_marked_by_check",
      sql`${table.markedBy} = lower(btrim(${table.markedBy})) AND char_length(${table.markedBy}) BETWEEN 3 AND 320`,
    ),
  ],
)
