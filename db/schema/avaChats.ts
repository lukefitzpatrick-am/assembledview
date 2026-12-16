/**
 * Saved AVA chats (0186, AUTHOR ONLY; Q794-798): one row per chat, owner only.
 * The messages are the text of each turn (no attachments, cards or questions).
 * `tainted` never clears: a chat that read captured text reopens read-only.
 * Rows unused for 90 days are deleted when the owner saves another turn. RLS
 * on, no policies (server connection only), no ava_readonly grant. Code reads
 * and writes it only once marker 0186_ava_chats exists.
 */
import { sql } from "drizzle-orm"
import { bigint, boolean, check, index, jsonb, pgTable, text, timestamp, unique } from "drizzle-orm/pg-core"

export const avaChats = pgTable(
  "ava_chats",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    ownerSub: text("owner_sub").notNull(),
    conversationId: text("conversation_id").notNull(),
    title: text("title").notNull(),
    route: text("route"),
    clientName: text("client_name"),
    mbaNumber: text("mba_number"),
    messages: jsonb("messages").notNull().default(sql`'[]'::jsonb`),
    tainted: boolean("tainted").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [
    check("ava_chats_owner_check", sql`length(${table.ownerSub}) BETWEEN 1 AND 300`),
    check("ava_chats_conversation_check", sql`${table.conversationId} ~ '^[A-Za-z0-9-]{8,64}$'`),
    check("ava_chats_title_check", sql`length(${table.title}) BETWEEN 1 AND 120`),
    check("ava_chats_route_check", sql`${table.route} IS NULL OR length(${table.route}) <= 512`),
    check("ava_chats_client_check", sql`${table.clientName} IS NULL OR length(${table.clientName}) <= 200`),
    check("ava_chats_mba_check", sql`${table.mbaNumber} IS NULL OR length(${table.mbaNumber}) <= 64`),
    check("ava_chats_messages_check", sql`jsonb_typeof(${table.messages}) = 'array'`),
    unique("ava_chats_conversation_unique").on(table.ownerSub, table.conversationId),
    index("idx_ava_chats_owner_updated").on(table.ownerSub, table.updatedAt),
  ],
)
