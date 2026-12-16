/**
 * client_follows (migration 0176). SQL is source of truth.
 * A staff member stars a client they work on (Luke 16 Dec 2026), from the
 * Clients list. Starred clients join their Following counter and sidebar
 * Clients. Unstar deletes the row. Read and written only by
 * lib/clientFollows/store.server.ts. RLS on; no ava_readonly grant.
 */
import { sql } from "drizzle-orm"
import { bigint, check, index, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core"

import { clients } from "./ported"

export const clientFollows = pgTable(
  "client_follows",
  {
    clientId: bigint("client_id", { mode: "number" })
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    /** Login email (the follow identity), lower case. */
    email: text("email").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: "client_follows_pkey", columns: [table.clientId, table.email] }),
    index("client_follows_email_idx").on(table.email),
    check(
      "client_follows_email_check",
      sql`${table.email} = lower(btrim(${table.email})) AND char_length(${table.email}) BETWEEN 3 AND 320`,
    ),
  ],
)
