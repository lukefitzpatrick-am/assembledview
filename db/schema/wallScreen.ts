/**
 * Wall screen (migration 0155, marker 0135_wall_screen). SQL is source of truth. One aggregate
 * snapshot per build (no dollar amounts, wall screen D1) and the signed,
 * revocable device links that open the screen (D6). Read and written only
 * through lib/screen/store.server.ts, behind the switch wall_screen, which
 * needs the marker 0135_wall_screen. RLS on; no ava_readonly grant.
 */
import { sql } from "drizzle-orm"
import { bigint, check, index, integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core"

export const screenSnapshots = pgTable(
  "screen_snapshots",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    builtAt: timestamp("built_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    /** `ScreenSnapshot` (lib/screen/types.ts). Never holds a money field. */
    payload: jsonb("payload").notNull(),
    durationMs: integer("duration_ms"),
  },
  (table) => [
    index("screen_snapshots_built_at_idx").on(table.builtAt.desc()),
    check("screen_snapshots_payload_check", sql`jsonb_typeof(${table.payload}) = 'object'`),
  ],
)

export const screenLinks = pgTable(
  "screen_links",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    label: text("label").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    /** Lowercase email of the admin who made it. */
    createdBy: text("created_by").notNull(),
    /** Null = no expiry. */
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "string" }),
    revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "string" }),
    revokedBy: text("revoked_by"),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    check("screen_links_label_check", sql`char_length(btrim(${table.label})) BETWEEN 1 AND 80`),
    check("screen_links_revoked_pair_check", sql`(${table.revokedAt} IS NULL) = (${table.revokedBy} IS NULL)`),
  ],
)
