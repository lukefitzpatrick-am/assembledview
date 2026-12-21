import "server-only"

import { eq } from "drizzle-orm"
import { getDb, schema } from "@/db"
import { coerceNumericStringsToNumbers, toApiRow } from "@/lib/data/toApiRow"
import { attachRetainers } from "@/lib/finance/retainers/store.server"

/** Kept as typed: an all-digit phone ("0416154429", 0188) must keep its leading 0. */
const CLIENT_TEXT_FIELDS = new Set(["abn", "keyphone", "billingphone"])

export function mapClientRowFromPostgres(
  row: Record<string, unknown>
): Record<string, unknown> {
  const api = toApiRow(row)
  return coerceNumericStringsToNumbers(api, { keepAsText: CLIENT_TEXT_FIELDS })
}

export async function fetchClientsFromPostgres(): Promise<Record<string, unknown>[]> {
  const db = getDb()
  const rows = await db.select().from(schema.clients)
  // R1: each row carries its media retainers once 0178 is applied (clientRetainerForMonth reads them).
  return attachRetainers(rows.map((row) => mapClientRowFromPostgres(row as Record<string, unknown>)))
}

/** Clients list. Postgres. Callers apply slug / omitClientBrain. */
export async function readClientsList(): Promise<{
  status: number
  body: unknown
  contentType: string
}> {
  const rows = await fetchClientsFromPostgres()
  return { status: 200, body: rows, contentType: "application/json" }
}

/**
 * Single client by id. Postgres.
 * Includes `client_brain` (text) when present — required for AVA brain tools.
 */
export async function readClientById(id: string | number): Promise<{
  status: number
  body: unknown
  contentType: string
}> {
  const rawId = String(id ?? "").trim()
  if (!rawId) {
    return { status: 404, body: { error: "not found" }, contentType: "application/json" }
  }

  const numericId = Number(rawId)
  if (!Number.isFinite(numericId)) {
    return { status: 404, body: { error: "not found" }, contentType: "application/json" }
  }
  const db = getDb()
  const rows = await db
    .select()
    .from(schema.clients)
    .where(eq(schema.clients.id, numericId))
    .limit(1)
  const row = rows[0]
  if (!row) {
    return { status: 404, body: { error: "not found" }, contentType: "application/json" }
  }
  return {
    status: 200,
    body: (await attachRetainers([mapClientRowFromPostgres(row as Record<string, unknown>)]))[0],
    contentType: "application/json",
  }
}
