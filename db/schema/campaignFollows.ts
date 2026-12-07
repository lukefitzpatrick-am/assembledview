/**
 * campaign_follows (migration 0138). SQL is source of truth.
 * A staff member follows a campaign: it ranks first for them and they hear of
 * its changes. Unfollow deletes the row. Read and written only by
 * lib/campaignFollows/store.server.ts. RLS on; no ava_readonly grant.
 */
import { sql } from "drizzle-orm"
import { check, index, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core"

import { mediaPlanMasters } from "./planCore"

export const campaignFollows = pgTable(
  "campaign_follows",
  {
    mbaNumber: text("mba_number")
      .notNull()
      .references(() => mediaPlanMasters.mbaNumber, { onDelete: "cascade", onUpdate: "cascade" }),
    /** Login email, lower case. */
    email: text("email").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: "campaign_follows_pkey", columns: [table.mbaNumber, table.email] }),
    index("campaign_follows_email_idx").on(table.email),
    check(
      "campaign_follows_email_check",
      sql`${table.email} = lower(btrim(${table.email})) AND char_length(${table.email}) BETWEEN 3 AND 320`,
    ),
  ],
)
