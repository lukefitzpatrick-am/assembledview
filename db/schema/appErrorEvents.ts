/**
 * Errors staff hit (0189, AUTHOR ONLY; Q864): one row per refused or failed
 * request answered through `apiErrorResponse`, for the Admin > Errors page.
 * Holds the plain message people saw, the reference, who, where and the
 * error type. Never a typed value, SQL or stack (Q863). Rows older than 30
 * days are deleted on the next write. RLS on, no policies (server connection
 * only), no ava_readonly grant. Code reads and writes only once marker
 * 0189_app_error_events exists.
 */
import { sql } from "drizzle-orm"
import { bigint, check, index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core"

export const appErrorEvents = pgTable(
  "app_error_events",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    ref: text("ref").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    userEmail: text("user_email"),
    method: text("method").notNull(),
    route: text("route").notNull(),
    page: text("page"),
    action: text("action").notNull(),
    status: integer("status").notNull(),
    code: text("code").notNull(),
    field: text("field"),
    message: text("message").notNull(),
    cause: text("cause"),
  },
  (table) => [
    check("app_error_events_ref_check", sql`${table.ref} ~ '^[A-Z2-9]{6}$'`),
    check("app_error_events_text_check", sql`length(${table.message}) <= 1000 AND length(${table.action}) <= 200 AND length(${table.route}) <= 300`),
    check("app_error_events_cause_check", sql`${table.cause} IS NULL OR length(${table.cause}) <= 2000`),
    index("idx_app_error_events_occurred").on(table.occurredAt),
    index("idx_app_error_events_ref").on(table.ref),
  ],
)
