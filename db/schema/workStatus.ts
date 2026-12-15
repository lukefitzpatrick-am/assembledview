/**
 * work_status_items + work_status_runs (0171). SQL is source of truth.
 * The Fixes and features page (Luke, Q595-609): one row per fix or feature,
 * written twice a day by the Claude run through /api/cron/work-status. Read
 * and written only by lib/workStatus/store.server.ts. RLS on; no
 * ava_readonly grant. Staff only.
 */
import { sql } from "drizzle-orm"
import { bigint, boolean, check, date, index, integer, jsonb, pgTable, smallint, text, timestamp } from "drizzle-orm/pg-core"

export const workStatusItems = pgTable(
  "work_status_items",
  {
    /** source:id, e.g. patch:m1791845605271 or feature:pacing-redesign. */
    key: text("key").primaryKey(),
    kind: text("kind").$type<"fix" | "feature" | "improvement">().notNull(),
    title: text("title").notNull(),
    summary: text("summary"),
    area: text("area"),
    /** 0 Heard, 1 Looking into it, 2 Agreed, 3 Being built, 4 In the next update, 5 Live. */
    step: smallint("step").notNull(),
    waitingOn: text("waiting_on"),
    onHold: boolean("on_hold").notNull().default(false),
    raisedBy: text("raised_by"),
    raisedByEmails: text("raised_by_emails").array().notNull().default(sql`'{}'`),
    raisedOn: date("raised_on", { mode: "string" }),
    nextStep: text("next_step"),
    clients: text("clients"),
    reference: text("reference"),
    history: jsonb("history").$type<Array<{ on: string; text: string }>>().notNull().default(sql`'[]'::jsonb`),
    changedAt: timestamp("changed_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    liveOn: date("live_on", { mode: "string" }),
    hidden: boolean("hidden").notNull().default(false),
    titleOverride: text("title_override"),
    nextStepOverride: text("next_step_override"),
    editedBy: text("edited_by"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [
    index("work_status_items_changed_idx").on(table.changedAt.desc()),
    check("work_status_items_key_check", sql`${table.key} ~ '^[a-z][a-z0-9_-]{0,19}:[A-Za-z0-9._-]{1,79}$'`),
    check("work_status_items_kind_check", sql`${table.kind} IN ('fix', 'feature', 'improvement')`),
    check("work_status_items_title_check", sql`char_length(btrim(${table.title})) BETWEEN 1 AND 140`),
    check("work_status_items_step_check", sql`${table.step} BETWEEN 0 AND 5`),
    check("work_status_items_history_check", sql`jsonb_typeof(${table.history}) = 'array'`),
    check(
      "work_status_items_override_check",
      sql`(${table.titleOverride} IS NULL OR char_length(btrim(${table.titleOverride})) BETWEEN 1 AND 140)
      AND (${table.nextStepOverride} IS NULL OR char_length(${table.nextStepOverride}) <= 300)`,
    ),
  ],
)

export const workStatusRuns = pgTable("work_status_runs", {
  id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
  ranAt: timestamp("ran_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  itemCount: integer("item_count").notNull(),
  wentLive: integer("went_live").notNull().default(0),
})
