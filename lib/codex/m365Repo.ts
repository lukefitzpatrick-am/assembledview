/**
 * Codex phase 2 (P2-2, migration 0128): the Microsoft 365 connection store,
 * one row per person in codex_m365_connections. Every caller is behind the
 * switch codex_m365, which can't be on before marker 0128_codex_m365.
 *
 * `ownerEmail` is always the session email the caller was given by
 * `requireCodexInternalAccess` (routes) or read from the session
 * (m365Token.ts). Nothing here takes it from a request body. Rows hold the
 * refresh token sealed (lib/m365/tokenCrypto.ts); this module never sees
 * plaintext and never logs.
 */
import "server-only"

import { eq, sql } from "drizzle-orm"

import { db, schema, type Db } from "@/db"
import type { SealedToken } from "@/lib/m365/tokenCrypto"
import { normaliseEmail } from "@/lib/email/address"

const { codexM365Connections, teamMembers } = schema

export type M365Connection = {
  ownerEmail: string
  tenantId: string
  msUserId: string
  msAccount: string
  sealed: SealedToken
  scopes: string[]
  createdAt: string
  updatedAt: string
  lastUsedAt: string | null
}

type Row = typeof codexM365Connections.$inferSelect

function fromRow(r: Row): M365Connection {
  return {
    ownerEmail: r.ownerEmail,
    tenantId: r.tenantId,
    msUserId: r.msUserId,
    msAccount: r.msAccount,
    sealed: { ciphertext: r.refreshTokenEnc, iv: r.tokenIv, keyVersion: Number(r.keyVersion) },
    scopes: Array.isArray(r.scopes) ? r.scopes : [],
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    lastUsedAt: r.lastUsedAt,
  }
}

export async function readM365Connection(ownerEmail: string, database: Db = db): Promise<M365Connection | null> {
  const [row] = await database
    .select()
    .from(codexM365Connections)
    .where(eq(codexM365Connections.ownerEmail, normaliseEmail(ownerEmail)))
    .limit(1)
  return row ? fromRow(row) : null
}

/** Insert or replace the person's connection (a reconnect replaces the token and account). */
export async function saveM365Connection(
  input: { ownerEmail: string; tenantId: string; msUserId: string; msAccount: string; sealed: SealedToken; scopes: string[] },
  database: Db = db,
): Promise<void> {
  const values = {
    ownerEmail: normaliseEmail(input.ownerEmail),
    tenantId: input.tenantId,
    msUserId: input.msUserId,
    msAccount: input.msAccount,
    refreshTokenEnc: input.sealed.ciphertext,
    tokenIv: input.sealed.iv,
    keyVersion: input.sealed.keyVersion,
    scopes: input.scopes,
  }
  await database
    .insert(codexM365Connections)
    .values(values)
    .onConflictDoUpdate({
      target: codexM365Connections.ownerEmail,
      set: { ...values, updatedAt: sql`now()` },
    })
}

/** After a refresh: the rotated token (when Microsoft sent one), the scopes, and last use. */
export async function touchM365Connection(
  ownerEmail: string,
  update: { sealed: SealedToken | null; scopes: string[] | null },
  database: Db = db,
): Promise<void> {
  await database
    .update(codexM365Connections)
    .set({
      lastUsedAt: sql`now()`,
      ...(update.sealed
        ? { refreshTokenEnc: update.sealed.ciphertext, tokenIv: update.sealed.iv, keyVersion: update.sealed.keyVersion, updatedAt: sql`now()` }
        : {}),
      ...(update.scopes && update.scopes.length ? { scopes: update.scopes } : {}),
    })
    .where(eq(codexM365Connections.ownerEmail, normaliseEmail(ownerEmail)))
}

/** Disconnect: the row is gone at once. True when there was one. */
export async function deleteM365Connection(ownerEmail: string, database: Db = db): Promise<boolean> {
  const rows = await database
    .delete(codexM365Connections)
    .where(eq(codexM365Connections.ownerEmail, normaliseEmail(ownerEmail)))
    .returning({ owner: codexM365Connections.ownerEmail })
  return rows.length > 0
}

/** The person's roster aliases (team_members.email_aliases), for the account match. */
export async function readOwnAliases(ownerEmail: string, database: Db = db): Promise<string[]> {
  const [row] = await database
    .select({ aliases: teamMembers.emailAliases })
    .from(teamMembers)
    .where(sql`lower(${teamMembers.email}) = ${normaliseEmail(ownerEmail)}`)
    .limit(1)
  return Array.isArray(row?.aliases) ? row.aliases.filter((a): a is string => typeof a === "string") : []
}
