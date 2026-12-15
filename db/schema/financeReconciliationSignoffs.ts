/**
 * finance_reconciliation_signoffs (0164). SQL is source of truth.
 * Month-end and reconciliation page (FIN2, Q451): one line per client sign-off
 * of the reconciliation from from_month to through_month, by the finance owner
 * then a different person as finance lead. Insert-only: a trigger refuses
 * UPDATE and DELETE, and each role signs a client's month once (unique). Written only by
 * lib/finance/monthEnd/load.server.ts. RLS on; no ava_readonly grant.
 */
import { sql } from "drizzle-orm"
import { bigint, check, date, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"

import { clients } from "./ported"

export const financeReconciliationSignoffs = pgTable(
  "finance_reconciliation_signoffs",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    clientId: bigint("client_id", { mode: "number" })
      .notNull()
      .references(() => clients.id, { onDelete: "restrict" }),
    fromMonth: date("from_month", { mode: "string" }).notNull(),
    throughMonth: date("through_month", { mode: "string" }).notNull(),
    /** owner | finance_lead (a role, never a name: Q437). */
    role: text("role").notNull(),
    signedByEmail: text("signed_by_email").notNull(),
    signedByName: text("signed_by_name"),
    signedAt: timestamp("signed_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    /** Booked (scheduled) and billed to date at signing, ex GST, cents. */
    bookedCents: bigint("booked_cents", { mode: "number" }).notNull(),
    billedCents: bigint("billed_cents", { mode: "number" }).notNull(),
  },
  (table) => [
    /** One sign-off per client, month and role: two people sign each client once. */
    uniqueIndex("finance_reconciliation_signoffs_once_uq").on(table.throughMonth, table.clientId, table.role),
    check("finance_reconciliation_signoffs_role_check", sql`${table.role} IN ('owner', 'finance_lead')`),
    check(
      "finance_reconciliation_signoffs_months_check",
      sql`EXTRACT(DAY FROM ${table.fromMonth}) = 1 AND EXTRACT(DAY FROM ${table.throughMonth}) = 1 AND ${table.fromMonth} <= ${table.throughMonth}`,
    ),
    check(
      "finance_reconciliation_signoffs_email_check",
      sql`${table.signedByEmail} = lower(btrim(${table.signedByEmail})) AND char_length(${table.signedByEmail}) BETWEEN 3 AND 320`,
    ),
  ],
)
