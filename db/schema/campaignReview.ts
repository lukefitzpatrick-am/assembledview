/**
 * plan_publish_notes + campaign_approvals (migration 0152). SQL is source of truth.
 * Campaign path phase E (the review step). Notes: one line per published version
 * (Q318), AVA may draft it, empty = not needed, editing archives the old row.
 * Approvals: a client approval file uploaded against a published version (Q305);
 * the file is in the campaign's 07. MBA & PO folder. Read and written only by
 * lib/campaignPath/review.server.ts. RLS on; no ava_readonly grant. Staff only.
 */
import { sql } from "drizzle-orm"
import { bigint, boolean, check, date, index, integer, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"

import { mediaPlanMasters } from "./planCore"

export const planPublishNotes = pgTable(
  "plan_publish_notes",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    mbaNumber: text("mba_number")
      .notNull()
      .references(() => mediaPlanMasters.mbaNumber, { onDelete: "cascade", onUpdate: "cascade" }),
    versionNumber: integer("version_number").notNull(),
    /** At most 300 characters; empty = the person said no note is needed. */
    note: text("note").notNull(),
    avaDrafted: boolean("ava_drafted").notNull().default(false),
    /** Login email, lower case. */
    writtenBy: text("written_by").notNull(),
    writtenAt: timestamp("written_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true, mode: "string" }),
    archivedBy: text("archived_by"),
  },
  (table) => [
    uniqueIndex("plan_publish_notes_active_uq").on(table.mbaNumber, table.versionNumber).where(sql`archived_at IS NULL`),
    check("plan_publish_notes_version_check", sql`${table.versionNumber} > 0`),
    check("plan_publish_notes_note_check", sql`char_length(${table.note}) <= 300`),
    check(
      "plan_publish_notes_written_by_check",
      sql`${table.writtenBy} = lower(btrim(${table.writtenBy})) AND char_length(${table.writtenBy}) BETWEEN 3 AND 320`,
    ),
  ],
)

export const campaignApprovals = pgTable(
  "campaign_approvals",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    mbaNumber: text("mba_number")
      .notNull()
      .references(() => mediaPlanMasters.mbaNumber, { onDelete: "cascade", onUpdate: "cascade" }),
    versionNumber: integer("version_number").notNull(),
    approvedOn: date("approved_on", { mode: "string" }).notNull(),
    fileName: text("file_name").notNull(),
    webUrl: text("web_url").notNull(),
    driveItemId: text("drive_item_id").notNull(),
    /** Login email, lower case. */
    uploadedBy: text("uploaded_by").notNull(),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true, mode: "string" }),
    archivedBy: text("archived_by"),
  },
  (table) => [
    index("campaign_approvals_mba_idx").on(table.mbaNumber).where(sql`archived_at IS NULL`),
    check("campaign_approvals_version_check", sql`${table.versionNumber} > 0`),
    check("campaign_approvals_web_url_check", sql`${table.webUrl} LIKE 'https://%'`),
    check(
      "campaign_approvals_uploaded_by_check",
      sql`${table.uploadedBy} = lower(btrim(${table.uploadedBy})) AND char_length(${table.uploadedBy}) BETWEEN 3 AND 320`,
    ),
  ],
)
