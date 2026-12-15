/**
 * m365_folder_templates (migration 0148). SQL is source of truth.
 * The folders AV makes inside a new campaign's channel folder. One row per
 * saved version; the newest row for a kind is in use, older rows are history.
 * Read and written only by lib/m365/links/templates.server.ts. RLS on; no ava_readonly grant.
 */
import { sql } from "drizzle-orm"
import { bigint, check, index, pgTable, text, timestamp } from "drizzle-orm/pg-core"

export const m365FolderTemplates = pgTable(
  "m365_folder_templates",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    /** campaign | client_general (the General channel's folders, 0167) */
    kind: text("kind").notNull(),
    folders: text("folders").array().notNull(),
    createdByEmail: text("created_by_email").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [
    index("m365_folder_templates_kind_idx").on(table.kind, table.id.desc()),
    check("m365_folder_templates_kind_check", sql`${table.kind} IN ('campaign', 'client_general')`),
    check("m365_folder_templates_folders_check", sql`cardinality(${table.folders}) BETWEEN 1 AND 40`),
  ],
)
