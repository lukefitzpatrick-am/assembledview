/**
 * pacing_line_actions (migration 0140). SQL is source of truth.
 * Q158: staff mark a Today issue as actioned. It leaves Today for 3 working
 * days with their name on it. Undo stamps `undone_at` (the row is kept).
 * Read and written only by lib/pacing/lines/lineActions.server.ts.
 * RLS on; no ava_readonly grant. Staff only.
 */
import { sql } from "drizzle-orm"
import { bigint, check, date, index, pgTable, text, timestamp } from "drizzle-orm/pg-core"

import { mediaPlanMasters } from "./planCore"

export const pacingLineActions = pgTable(
  "pacing_line_actions",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    mbaNumber: text("mba_number")
      .notNull()
      .references(() => mediaPlanMasters.mbaNumber, { onDelete: "cascade", onUpdate: "cascade" }),
    /** Lower case. */
    lineItemId: text("line_item_id").notNull(),
    /** behind | over_pacing | ahead | kpi_off | no_delivery (lib/pacing/lines/lineIssues.ts). */
    issueKind: text("issue_kind").notNull(),
    /** Login email, lower case. */
    actionedBy: text("actioned_by").notNull(),
    actionedByName: text("actioned_by_name"),
    note: text("note"),
    /** Melbourne day the mark was made. */
    actionedOn: date("actioned_on", { mode: "string" }).notNull(),
    /** Last Melbourne day the issue stays off Today (3 working days on). */
    hiddenUntil: date("hidden_until", { mode: "string" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    undoneAt: timestamp("undone_at", { withTimezone: true, mode: "string" }),
    undoneBy: text("undone_by"),
  },
  (table) => [
    index("pacing_line_actions_hidden_until_idx").on(table.hiddenUntil),
    check(
      "pacing_line_actions_line_item_id_check",
      sql`${table.lineItemId} = lower(btrim(${table.lineItemId})) AND char_length(${table.lineItemId}) BETWEEN 1 AND 200`,
    ),
    check(
      "pacing_line_actions_issue_kind_check",
      sql`${table.issueKind} IN ('behind', 'over_pacing', 'ahead', 'kpi_off', 'no_delivery')`,
    ),
    check(
      "pacing_line_actions_actioned_by_check",
      sql`${table.actionedBy} = lower(btrim(${table.actionedBy})) AND char_length(${table.actionedBy}) BETWEEN 3 AND 320`,
    ),
    check("pacing_line_actions_name_check", sql`${table.actionedByName} IS NULL OR char_length(${table.actionedByName}) <= 200`),
    check("pacing_line_actions_note_check", sql`${table.note} IS NULL OR char_length(${table.note}) <= 500`),
    check("pacing_line_actions_dates_check", sql`${table.hiddenUntil} >= ${table.actionedOn}`),
  ],
)
