/**
 * client_finance_owners (migration 0105, FP-6). SQL is source of truth.
 * 0105 is authored and not applied. Do not db.select() this table until
 * migration_markers contains 0105_client_finance_owners (C-76).
 * Reads and writes go through lib/finance/financeOwnersStore.ts, which
 * reports not-ready while the table is missing. RLS on; no ava_readonly grant.
 * 0183 (FIN4) adds the billing profile columns and client_purchase_orders; read
 * them only once migration_markers has 0183_client_billing_profile
 * (lib/finance/billingProfileStore.server.ts).
 */
import { sql } from "drizzle-orm"
import { bigint, boolean, check, date, index, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"

import { teamMembers } from "./codex"
import { clients } from "./ported"

export const clientFinanceOwners = pgTable(
  "client_finance_owners",
  {
    clientId: bigint("client_id", { mode: "number" })
      .primaryKey()
      .references(() => clients.id, { onDelete: "cascade" }),
    teamMemberId: bigint("team_member_id", { mode: "number" }).references(() => teamMembers.id, {
      onDelete: "set null",
    }),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    updatedBy: bigint("updated_by", { mode: "number" }),
    updatedByName: text("updated_by_name"),
    /** 0109: same_month | month_ahead | in_arrears. Null = same month. Do not read until 0109_true_up. */
    billingTiming: text("billing_timing"),
    /** 0183: second finance owner who covers when the owner is away. */
    backupTeamMemberId: bigint("backup_team_member_id", { mode: "number" }).references(() => teamMembers.id, {
      onDelete: "set null",
    }),
    /** 0183: the client needs a PO on its invoices. A missing PO is a flag, never a block (Q438). */
    poRequired: boolean("po_required").notNull().default(false),
    /** 0183: unused. Every campaign keeps its own invoice (Luke, Q769/Q775): no app code reads or writes it. */
    invoiceGrouping: text("invoice_grouping"),
  },
  (table) => [
    index("client_finance_owners_team_member_idx").on(table.teamMemberId),
    check(
      "client_finance_owners_billing_timing_check",
      sql`${table.billingTiming} IS NULL OR ${table.billingTiming} IN ('same_month', 'month_ahead', 'in_arrears')`,
    ),
    check(
      "client_finance_owners_invoice_grouping_check",
      sql`${table.invoiceGrouping} IS NULL OR ${table.invoiceGrouping} IN ('client_month')`,
    ),
  ],
)

/** client_purchase_orders (0183, FIN4). Archive, never delete. Amounts ex GST, integer cents. */
export const clientPurchaseOrders = pgTable(
  "client_purchase_orders",
  {
    id: bigint("id", { mode: "number" }).generatedByDefaultAsIdentity().primaryKey(),
    clientId: bigint("client_id", { mode: "number" })
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    poNumber: text("po_number").notNull(),
    amountCents: bigint("amount_cents", { mode: "number" }),
    publisher: text("publisher"),
    mbaNumber: text("mba_number"),
    startsOn: date("starts_on", { mode: "string" }),
    expiresOn: date("expires_on", { mode: "string" }),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    createdBy: bigint("created_by", { mode: "number" }),
    createdByName: text("created_by_name"),
    archivedAt: timestamp("archived_at", { withTimezone: true, mode: "string" }),
    archivedByName: text("archived_by_name"),
  },
  (table) => [
    index("client_purchase_orders_client_idx").on(table.clientId),
    uniqueIndex("client_purchase_orders_live_number_uq")
      .on(table.clientId, sql`lower(btrim(${table.poNumber}))`)
      .where(sql`${table.archivedAt} IS NULL`),
    check("client_purchase_orders_po_number_check", sql`char_length(btrim(${table.poNumber})) BETWEEN 1 AND 100`),
    check("client_purchase_orders_amount_check", sql`${table.amountCents} IS NULL OR ${table.amountCents} >= 0`),
    check(
      "client_purchase_orders_dates_check",
      sql`${table.startsOn} IS NULL OR ${table.expiresOn} IS NULL OR ${table.expiresOn} >= ${table.startsOn}`,
    ),
  ],
)
