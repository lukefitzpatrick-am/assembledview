/**
 * scope_templates (migration 0145, scopes of work pack 3). SQL is source of truth.
 * One row per save; the newest row per scope_type is that type's template,
 * older rows are its history. Append only (a trigger refuses UPDATE and DELETE).
 * Empty until an admin saves: lib/scopes/scopeTemplates.ts holds the built-in drafts.
 * Read and written only by lib/data/scopeTemplatesStore.ts. RLS on; no ava_readonly grant.
 */
import { sql } from "drizzle-orm"
import { bigint, boolean, check, index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core"

export const scopeTemplates = pgTable(
  "scope_templates",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    scopeType: text("scope_type").notNull(),
    /** ScopeTemplate (lib/scopes/scopeTemplates.ts) without its type. */
    body: jsonb("body").notNull(),
    approved: boolean("approved").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    createdBy: text("created_by"),
  },
  (table) => [
    index("scope_templates_type_idx").on(table.scopeType, sql`${table.id} DESC`),
    check("scope_templates_type_check", sql`${table.scopeType} IN ('seo','ai_search','seo_ai_search','digital_decode','found_or_forgotten','pilot_or_passenger','organic_social','influencer','other')`),
    check("scope_templates_body_check", sql`jsonb_typeof(${table.body}) = 'object'`),
  ],
)
