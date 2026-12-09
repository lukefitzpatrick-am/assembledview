/**
 * scope_of_work_versions (migration 0144, scopes of work pack 2). SQL is source of truth.
 * One read-only copy of a scope for each earlier version: written when a
 * scope that is past Draft is changed, before the change is saved.
 * Append only (a trigger refuses UPDATE and DELETE). Written only by
 * lib/data/writeScopeOfWork.ts. RLS on; no ava_readonly grant.
 */
import { sql } from "drizzle-orm"
import { bigint, check, foreignKey, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"

import { scopeOfWork } from "./ported"

export const scopeOfWorkVersions = pgTable(
  "scope_of_work_versions",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    scopeOfWorkId: bigint("scope_of_work_id", { mode: "number" }).notNull(),
    version: integer("version").notNull(),
    /** The whole scope as the API returns it (snake_case keys). */
    snapshot: jsonb("snapshot").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    /** Email of the admin whose save replaced this version. */
    createdBy: text("created_by"),
  },
  (table) => [
    foreignKey({
      name: "scope_of_work_versions_scope_fk",
      columns: [table.scopeOfWorkId],
      foreignColumns: [scopeOfWork.id],
    }).onDelete("restrict"),
    uniqueIndex("scope_of_work_versions_scope_version_idx").on(table.scopeOfWorkId, table.version),
    check("scope_of_work_versions_version_check", sql`${table.version} >= 1`),
    check("scope_of_work_versions_snapshot_check", sql`jsonb_typeof(${table.snapshot}) = 'object'`),
  ],
)
