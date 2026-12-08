/**
 * pacing_page_opens (migration 0141). SQL is source of truth.
 * Q161: how often each person opens each Pacing page, per Melbourne day, so
 * we can see whether the redesign gets used. Our own database, no outside
 * tracker. Written only by lib/pacing/pageOpens.server.ts. RLS on; no
 * ava_readonly grant. Staff only.
 */
import { sql } from "drizzle-orm"
import { check, date, integer, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core"

export const pacingPageOpens = pgTable(
  "pacing_page_opens",
  {
    /** Login email, lower case. */
    email: text("email").notNull(),
    /** today | lines | line | campaigns | data-issues | relabels */
    page: text("page").notNull(),
    /** Melbourne day. */
    day: date("day", { mode: "string" }).notNull(),
    opens: integer("opens").notNull().default(1),
    lastOpenedAt: timestamp("last_opened_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: "pacing_page_opens_pkey", columns: [table.email, table.page, table.day] }),
    check(
      "pacing_page_opens_email_check",
      sql`${table.email} = lower(btrim(${table.email})) AND char_length(${table.email}) BETWEEN 3 AND 320`,
    ),
    check(
      "pacing_page_opens_page_check",
      sql`${table.page} IN ('today', 'lines', 'line', 'campaigns', 'data-issues', 'relabels')`,
    ),
    check("pacing_page_opens_opens_check", sql`${table.opens} > 0`),
  ],
)
