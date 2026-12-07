/**
 * AVA action log (0131, AUTHOR ONLY): one row per AVA proposal a person
 * confirmed, or that waits for a second finance admin (R4, R5). Written only
 * behind switches that need marker 0131_ava_action_log. RLS on, no policies,
 * no ava_readonly grant.
 */
import { sql } from "drizzle-orm"
import { bigint, check, index, jsonb, pgTable, text, timestamp, unique } from "drizzle-orm/pg-core"

export const avaActionLog = pgTable(
  "ava_action_log",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    action: text("action").notNull(),
    proposalHash: text("proposal_hash").notNull(),
    ask: text("ask"),
    proposal: jsonb("proposal").notNull(),
    proposedByEmail: text("proposed_by_email").notNull(),
    confirmedByEmail: text("confirmed_by_email"),
    secondConfirmedByEmail: text("second_confirmed_by_email"),
    status: text("status").notNull().default("proposed"),
    resultRef: text("result_ref"),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "ava_action_log_action_check",
      sql`${table.action} IN ('codex_task_create', 'm365_mail_draft', 'plan_draft', 'billing_revision', 'client_brain_save')`,
    ),
    check(
      "ava_action_log_status_check",
      sql`${table.status} IN ('proposed', 'awaiting_second', 'applying', 'applied', 'failed', 'refused')`,
    ),
    check("ava_action_log_ask_check", sql`${table.ask} IS NULL OR length(${table.ask}) <= 4000`),
    check(
      "ava_action_log_second_check",
      sql`${table.secondConfirmedByEmail} IS NULL OR ${table.secondConfirmedByEmail} <> ${table.confirmedByEmail}`,
    ),
    unique("ava_action_log_hash_unique").on(table.proposalHash),
    index("idx_ava_action_log_status").on(table.status, table.createdAt),
  ],
)
