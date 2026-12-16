/**
 * meta_ad_builds and meta_settings_profiles (migration 0180). SQL is source of truth.
 * Meta ad builder phase 1 (Luke 16 Dec 2026): one saved build per plan, and the
 * Assembled defaults profile as edited by admins. Nothing here is pushed to Meta.
 * Read and written only by lib/meta/builderStore.server.ts. RLS on; no ava_readonly grant.
 */
import { sql } from "drizzle-orm"
import { bigint, check, integer, jsonb, pgTable, text, timestamp, unique } from "drizzle-orm/pg-core"

export const metaAdBuilds = pgTable(
  "meta_ad_builds",
  {
    id: bigint("id", { mode: "number" }).generatedByDefaultAsIdentity().primaryKey(),
    /** Lower case. One build per plan. */
    mbaNumber: text("mba_number").notNull(),
    /** The published version the build was saved against. */
    versionNumber: integer("version_number"),
    /** BuildSpec (lib/meta/builder.ts): campaigns, adSets, ads. */
    spec: jsonb("spec").notNull(),
    updatedBy: text("updated_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [
    unique("meta_ad_builds_mba_number_key").on(table.mbaNumber),
    check(
      "meta_ad_builds_mba_lower_check",
      sql`${table.mbaNumber} = lower(btrim(${table.mbaNumber})) AND char_length(${table.mbaNumber}) BETWEEN 4 AND 40`,
    ),
    check("meta_ad_builds_spec_object_check", sql`jsonb_typeof(${table.spec}) = 'object'`),
  ],
)

export const metaSettingsProfiles = pgTable(
  "meta_settings_profiles",
  {
    key: text("key").primaryKey(),
    /** MetaSettings (lib/meta/builder.ts). */
    settings: jsonb("settings").notNull(),
    updatedBy: text("updated_by").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [
    check("meta_settings_profiles_key_check", sql`${table.key} = 'assembled_defaults'`),
    check("meta_settings_profiles_settings_object_check", sql`jsonb_typeof(${table.settings}) = 'object'`),
  ],
)
