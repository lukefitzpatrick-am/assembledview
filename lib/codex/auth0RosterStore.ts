import { eq, or, sql } from "drizzle-orm"

import { db, schema } from "@/db"

import {
  pickRosterRowByAddress,
  type RosterLoginStore,
  type RosterSource,
  type StoredRosterRow,
} from "./auth0LoginUpsert"
import type { RosterSyncStore } from "./auth0RosterSync"

function asAliases(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === "string")
}

function asSource(value: unknown): RosterSource {
  if (value === "auth0_login" || value === "auth0_sync" || value === "manual") {
    return value
  }
  return "manual"
}

function mapRow(row: typeof schema.teamMembers.$inferSelect): StoredRosterRow {
  return {
    email: row.email,
    name: row.name,
    auth0UserId: row.auth0UserId ?? null,
    emailAliases: asAliases(row.emailAliases),
    roleTitle: row.roleTitle ?? null,
    lastLoginAt: row.lastLoginAt ?? null,
    rosterSource: asSource(row.rosterSource),
  }
}

/** By primary, else by an alias one row holds (C-291, `pickRosterRowByAddress`). */
async function findByEmail(email: string): Promise<StoredRosterRow | null> {
  const t = schema.teamMembers
  const rows = await db
    .select()
    .from(t)
    .where(
      or(
        eq(t.email, email),
        sql`EXISTS (SELECT 1 FROM jsonb_array_elements_text(${t.emailAliases}) AS a(alias) WHERE lower(trim(a.alias)) = ${email})`,
      ),
    )
  return pickRosterRowByAddress(email, rows.map(mapRow))
}

async function insert(row: StoredRosterRow): Promise<void> {
  const now = row.lastLoginAt ?? new Date().toISOString()
  await db.insert(schema.teamMembers).values({
    email: row.email,
    name: row.name,
    auth0UserId: row.auth0UserId,
    emailAliases: row.emailAliases,
    rosterSource: row.rosterSource,
    lastLoginAt: row.lastLoginAt,
    createdAt: now,
    updatedAt: now,
  })
}

async function updateLoginFields(
  email: string,
  patch: { auth0UserId?: string; lastLoginAt?: string },
): Promise<void> {
  const values: Partial<typeof schema.teamMembers.$inferInsert> = {
    updatedAt: new Date().toISOString(),
  }
  if (patch.lastLoginAt !== undefined) values.lastLoginAt = patch.lastLoginAt
  if (patch.auth0UserId !== undefined) values.auth0UserId = patch.auth0UserId
  await db
    .update(schema.teamMembers)
    .set(values)
    .where(eq(schema.teamMembers.email, email))
}

async function listRoster(): Promise<StoredRosterRow[]> {
  const rows = await db.select().from(schema.teamMembers)
  return rows.map(mapRow)
}

export const postgresRosterStore: RosterLoginStore & RosterSyncStore = {
  findByEmail,
  insert,
  updateOnLogin: (email, patch) => updateLoginFields(email, patch),
  updateOnSync: (email, patch) => updateLoginFields(email, patch),
  listRoster,
}
