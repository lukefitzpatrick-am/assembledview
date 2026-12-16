/**
 * client_retainers and client_retainer_amounts (migration 0178, R1). SQL is source of truth.
 * A media retainer with whole-month start and end and a billing frequency, and its dated
 * monthly amounts in cents (added, never edited). Read only through lib/finance/retainers/*,
 * and only once marker 0178_media_retainers exists. RLS on; no ava_readonly grant.
 */
import { sql } from "drizzle-orm"
import { bigint, boolean, check, date, index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core"

import { clients } from "./ported"

export const clientRetainers = pgTable(
  "client_retainers",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    clientId: bigint("client_id", { mode: "number" })
      .notNull()
      .references(() => clients.id),
    label: text("label").notNull().default("Media retainer"),
    /** First month billed, YYYY-MM-01. */
    startMonth: date("start_month", { mode: "string" }).notNull(),
    /** Last month billed (inclusive), YYYY-MM-01; null = open. */
    endMonth: date("end_month", { mode: "string" }),
    /** monthly | quarterly | annual: quarterly and annual bill in the start month and every 3 or 12 months after. */
    billingFrequency: text("billing_frequency").notNull().default("monthly"),
    noticeDays: integer("notice_days"),
    rollsOver: boolean("rolls_over").notNull().default(true),
    reviewEveryMonths: integer("review_every_months"),
    nextReviewOn: date("next_review_on", { mode: "string" }),
    note: text("note"),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    archivedBy: text("archived_by"),
    archivedAt: timestamp("archived_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    index("client_retainers_client_idx").on(table.clientId),
    check("client_retainers_start_check", sql`extract(day FROM ${table.startMonth}) = 1`),
    check(
      "client_retainers_end_check",
      sql`${table.endMonth} IS NULL OR (extract(day FROM ${table.endMonth}) = 1 AND ${table.endMonth} >= ${table.startMonth})`,
    ),
    check("client_retainers_frequency_check", sql`${table.billingFrequency} IN ('monthly', 'quarterly', 'annual')`),
    check("client_retainers_notice_check", sql`${table.noticeDays} IS NULL OR ${table.noticeDays} >= 0`),
    check("client_retainers_review_check", sql`${table.reviewEveryMonths} IS NULL OR ${table.reviewEveryMonths} > 0`),
  ],
)

export const clientRetainerAmounts = pgTable(
  "client_retainer_amounts",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    retainerId: bigint("retainer_id", { mode: "number" })
      .notNull()
      .references(() => clientRetainers.id),
    /** First month this amount applies, YYYY-MM-01. */
    fromMonth: date("from_month", { mode: "string" }).notNull(),
    /** Amount ex GST, cents, per billing period (month, quarter or year, by the retainer billing_frequency). */
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    /** Part of each billing period amount held back for the performance payment, cents. */
    atRiskCents: bigint("at_risk_cents", { mode: "number" }).notNull().default(0),
    reason: text("reason").notNull(),
    filePathname: text("file_pathname"),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [
    index("client_retainer_amounts_retainer_idx").on(table.retainerId, table.fromMonth),
    check("client_retainer_amounts_month_check", sql`extract(day FROM ${table.fromMonth}) = 1`),
    check("client_retainer_amounts_amount_check", sql`${table.amountCents} >= 0`),
    check(
      "client_retainer_amounts_risk_check",
      sql`${table.atRiskCents} >= 0 AND ${table.atRiskCents} <= ${table.amountCents}`,
    ),
  ],
)
