/**
 * client_setups, client_onboarding_template_items and client_onboarding_items
 * (migration 0168). SQL is source of truth. Client set-up and onboarding (CC1,
 * Luke Q530 to Q549 and Q570 to Q579, 15 Dec 2026): a client being onboarded,
 * the editable full and light checklists, and the items a person changed.
 * Auto ticks are worked out at read time and never stored. Rows are never
 * deleted. Read and written only by lib/clientOnboarding/store.server.ts.
 * RLS on; no ava_readonly grant.
 */
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";

import { clients } from "./ported";

export const clientSetups = pgTable(
  "client_setups",
  {
    clientId: bigint("client_id", { mode: "number" })
      .primaryKey()
      .references(() => clients.id),
    /** setting_up | active (onboarding closed) | archived */
    status: text("status").notNull().default("setting_up"),
    /** full | light */
    template: text("template").notNull().default("full"),
    startDate: date("start_date", { mode: "string" }).notNull(),
    leadEmail: text("lead_email"),
    opportunityId: bigint("opportunity_id", { mode: "number" }),
    startedBy: text("started_by").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    closedBy: text("closed_by"),
    closedAt: timestamp("closed_at", { withTimezone: true, mode: "string" }),
    updatedBy: text("updated_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("client_setups_status_idx").on(table.status),
    check(
      "client_setups_status_check",
      sql`${table.status} IN ('setting_up', 'active', 'archived')`,
    ),
    check(
      "client_setups_template_check",
      sql`${table.template} IN ('full', 'light')`,
    ),
  ],
);

export const clientOnboardingTemplateItems = pgTable(
  "client_onboarding_template_items",
  {
    id: bigint("id", { mode: "number" })
      .generatedAlwaysAsIdentity()
      .primaryKey(),
    template: text("template").notNull(),
    itemKey: text("item_key").notNull(),
    phase: smallint("phase").notNull(),
    label: text("label").notNull(),
    ownerRole: text("owner_role").notNull(),
    how: text("how").notNull(),
    dueDay: integer("due_day").notNull(),
    /** R | D30 */
    required: text("required").notNull(),
    autoRule: text("auto_rule"),
    sort: integer("sort").notNull(),
    active: boolean("active").notNull().default(true),
    updatedBy: text("updated_by").notNull().default("seed@0168"),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("client_onboarding_template_items_uq").on(
      table.template,
      table.itemKey,
    ),
    check(
      "client_onboarding_template_items_template_check",
      sql`${table.template} IN ('full', 'light')`,
    ),
    check(
      "client_onboarding_template_items_phase_check",
      sql`${table.phase} BETWEEN 1 AND 5`,
    ),
    check(
      "client_onboarding_template_items_due_check",
      sql`${table.dueDay} BETWEEN 0 AND 365`,
    ),
    check(
      "client_onboarding_template_items_required_check",
      sql`${table.required} IN ('R', 'D30')`,
    ),
  ],
);

export const clientOnboardingItems = pgTable(
  "client_onboarding_items",
  {
    clientId: bigint("client_id", { mode: "number" })
      .notNull()
      .references(() => clients.id),
    itemKey: text("item_key").notNull(),
    /** todo | waiting | done | not_needed */
    state: text("state").notNull(),
    note: text("note"),
    ownerEmail: text("owner_email"),
    waitingSince: date("waiting_since", { mode: "string" }),
    doneBy: text("done_by"),
    doneAt: timestamp("done_at", { withTimezone: true, mode: "string" }),
    updatedBy: text("updated_by").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      name: "client_onboarding_items_pkey",
      columns: [table.clientId, table.itemKey],
    }),
    check(
      "client_onboarding_items_state_check",
      sql`${table.state} IN ('todo', 'waiting', 'done', 'not_needed')`,
    ),
  ],
);
