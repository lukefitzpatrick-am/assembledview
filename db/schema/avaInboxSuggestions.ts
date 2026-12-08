/**
 * Ava's task suggestions from a person's own mail, Teams chats and calendar
 * (0137, AUTHOR ONLY; Q88, Q103-108). Owner only: a row is read and decided
 * only by `owner_email`. Never the message text: a title, a one-line note and
 * a link back. Unaccepted rows are deleted after 14 days. RLS on, no
 * policies, no ava_readonly grant. Written only behind switch
 * `ava_inbox_scan`, which needs marker 0137_ava_inbox_suggestions.
 */
import { sql } from "drizzle-orm"
import { bigint, check, date, foreignKey, index, pgTable, text, timestamp, unique } from "drizzle-orm/pg-core"

import { tasks } from "./codex"
import { clients } from "./ported"

export const avaInboxSuggestions = pgTable(
  "ava_inbox_suggestions",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    ownerEmail: text("owner_email").notNull(),
    sourceKind: text("source_kind").notNull(),
    sourceRef: text("source_ref").notNull(),
    sourceLink: text("source_link"),
    receivedAt: timestamp("received_at", { withTimezone: true, mode: "string" }),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    note: text("note"),
    dueDate: date("due_date", { mode: "string" }),
    clientId: bigint("client_id", { mode: "number" }),
    status: text("status").notNull().default("proposed"),
    createdTaskId: bigint("created_task_id", { mode: "number" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    check("ava_inbox_suggestions_source_kind_check", sql`${table.sourceKind} IN ('mail', 'teams', 'calendar')`),
    check("ava_inbox_suggestions_kind_check", sql`${table.kind} IN ('action', 'reply', 'meeting')`),
    check("ava_inbox_suggestions_status_check", sql`${table.status} IN ('proposed', 'accepted', 'dismissed')`),
    check("ava_inbox_suggestions_title_check", sql`length(${table.title}) BETWEEN 1 AND 200`),
    check("ava_inbox_suggestions_note_check", sql`${table.note} IS NULL OR length(${table.note}) <= 300`),
    check("ava_inbox_suggestions_ref_check", sql`length(${table.sourceRef}) <= 512`),
    check("ava_inbox_suggestions_link_check", sql`${table.sourceLink} IS NULL OR (length(${table.sourceLink}) <= 2000 AND ${table.sourceLink} LIKE 'https://%')`),
    check("ava_inbox_suggestions_owner_check", sql`${table.ownerEmail} = lower(${table.ownerEmail})`),
    unique("ava_inbox_suggestions_source_unique").on(table.ownerEmail, table.sourceKind, table.sourceRef),
    index("idx_ava_inbox_suggestions_owner").on(table.ownerEmail, table.status, table.createdAt),
    foreignKey({ columns: [table.clientId], foreignColumns: [clients.id], name: "ava_inbox_suggestions_client_id_fkey" }).onDelete("set null"),
    foreignKey({ columns: [table.createdTaskId], foreignColumns: [tasks.id], name: "ava_inbox_suggestions_created_task_id_fkey" }).onDelete("set null"),
  ],
)

/** One row per person: when their list was last refreshed (the once-a-day rule, Q103). */
export const avaInboxScans = pgTable(
  "ava_inbox_scans",
  {
    ownerEmail: text("owner_email").primaryKey(),
    scannedAt: timestamp("scanned_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    /** The person's first reading that reached at least one source, never changed after: the earliest starts the Q105 two weeks. */
    firstScannedAt: timestamp("first_scanned_at", { withTimezone: true, mode: "string" }),
    lastError: text("last_error"),
  },
  (table) => [
    check("ava_inbox_scans_owner_check", sql`${table.ownerEmail} = lower(${table.ownerEmail})`),
    check("ava_inbox_scans_error_check", sql`${table.lastError} IS NULL OR length(${table.lastError}) <= 200`),
  ],
)
