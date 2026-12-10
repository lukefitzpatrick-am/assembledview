/**
 * campaign_step_marks (migration 0151). SQL is source of truth.
 * Campaign path phase C: the ticks a person makes on the seven-step strip
 * (Brief confirmed, Response presented, Peer reviewed for one plan version,
 * Closed). Untick stamps archived_at (the row is kept). One active row per
 * (MBA, step, version). Read and written only by lib/campaignPath/marks.server.ts.
 * RLS on; no ava_readonly grant. Staff only.
 */
import { sql } from "drizzle-orm"
import { bigint, check, integer, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"

import { mediaPlanMasters } from "./planCore"

export const CAMPAIGN_STEP_MARKS = ["brief_confirmed", "response_presented", "peer_reviewed", "closed"] as const
export type CampaignStepMark = (typeof CAMPAIGN_STEP_MARKS)[number]

export const campaignStepMarks = pgTable(
  "campaign_step_marks",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    mbaNumber: text("mba_number")
      .notNull()
      .references(() => mediaPlanMasters.mbaNumber, { onDelete: "cascade", onUpdate: "cascade" }),
    step: text("step").$type<CampaignStepMark>().notNull(),
    /** Peer reviewed only: the plan version reviewed. Null for the other steps. */
    versionNumber: integer("version_number"),
    /** Login email, lower case. */
    markedBy: text("marked_by").notNull(),
    markedAt: timestamp("marked_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true, mode: "string" }),
    archivedBy: text("archived_by"),
  },
  (table) => [
    uniqueIndex("campaign_step_marks_active_uq")
      .on(table.mbaNumber, table.step, sql`coalesce(${table.versionNumber}, 0)`)
      .where(sql`archived_at IS NULL`),
    check("campaign_step_marks_step_check", sql`${table.step} IN ('brief_confirmed', 'response_presented', 'peer_reviewed', 'closed')`),
    check(
      "campaign_step_marks_version_check",
      sql`(${table.step} = 'peer_reviewed') = (${table.versionNumber} IS NOT NULL AND ${table.versionNumber} > 0)`,
    ),
    check(
      "campaign_step_marks_marked_by_check",
      sql`${table.markedBy} = lower(btrim(${table.markedBy})) AND char_length(${table.markedBy}) BETWEEN 3 AND 320`,
    ),
  ],
)
