/**
 * Client stars (migration 0176, Luke 16 Dec 2026). A staff member stars a
 * client they work on from the Clients list; starred clients join their
 * Following counter and sidebar Clients (`listMyClientIds`). Same identity as
 * campaign follows (`followIdentity`). Staff only: no client route may call
 * these. Before 0176 every read returns null and every write "missing_table".
 */
import "server-only"

import { and, asc, eq } from "drizzle-orm"

import { getDb } from "@/db"
import { clientFollows, clients } from "@/db/schema"
import { followIdentity } from "@/lib/campaignFollows/store.server"
import { isMissingRelation } from "@/lib/db/pgError"

/** Client ids this person starred, oldest first. Pass the login email. null before 0176. */
export async function listStarredClientIds(login: string): Promise<number[] | null> {
  const who = await followIdentity(login)
  if (!who) return []
  try {
    const rows = await getDb()
      .select({ id: clientFollows.clientId })
      .from(clientFollows)
      .where(eq(clientFollows.email, who))
      .orderBy(asc(clientFollows.createdAt))
    return rows.map((r) => Number(r.id))
  } catch (err) {
    if (isMissingRelation(err)) return null
    throw err
  }
}

export type SetClientStarResult = { status: "ok" } | { status: "not_found" } | { status: "missing_table" }

/** Star (on) or unstar a client. Both are idempotent. Unstar deletes the row. `email` is the follow identity. */
export async function setClientStar(clientId: number, email: string, on: boolean): Promise<SetClientStarResult> {
  try {
    const db = getDb()
    const found = await db.select({ id: clients.id }).from(clients).where(eq(clients.id, clientId)).limit(1)
    if (found.length === 0) return { status: "not_found" }
    if (on) {
      await db.insert(clientFollows).values({ clientId, email }).onConflictDoNothing()
    } else {
      await db.delete(clientFollows).where(and(eq(clientFollows.clientId, clientId), eq(clientFollows.email, email)))
    }
    return { status: "ok" }
  } catch (err) {
    if (isMissingRelation(err)) return { status: "missing_table" }
    throw err
  }
}
