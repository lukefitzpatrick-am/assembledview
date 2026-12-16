/**
 * Archive and restore a client (0175, Q705-714). The only writer of clients.archived_*.
 * Routes do the auth; this file does none.
 */
import "server-only"

import { eq } from "drizzle-orm"

import { getDb } from "@/db"
import { clients } from "@/db/schema"
import { invalidateClientsCache } from "@/lib/cache/clientsCache"
import { type ArchiveCheck, clientArchivedMessage } from "@/lib/clients/archive"
import { loadOverdueDigestSources } from "@/lib/finance/overdueDigest"

/** Thrown when a new plan or campaign is made for an archived client. Routes answer 409. */
export class ClientArchivedError extends Error {
  readonly status = 409
  constructor(name: string) {
    super(clientArchivedMessage(name))
    this.name = "ClientArchivedError"
  }
}

export type ClientArchiveState = {
  id: number
  name: string
  archivedAt: string | null
  archivedBy: string | null
  archivedReason: string | null
}

export async function readClientArchive(clientId: number): Promise<ClientArchiveState | null> {
  const [row] = await getDb()
    .select({
      id: clients.id,
      name: clients.mpClientName,
      archivedAt: clients.archivedAt,
      archivedBy: clients.archivedBy,
      archivedReason: clients.archivedReason,
    })
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1)
  return row ? { ...row, id: Number(row.id), name: (row.name ?? "").trim() } : null
}

/** New plans and campaigns call this; an unknown client is left to the caller's own rules. */
export async function assertClientNotArchived(clientId: number | null): Promise<void> {
  if (clientId == null) return
  const state = await readClientArchive(clientId)
  if (state?.archivedAt) throw new ClientArchivedError(state.name)
}

/** Live or upcoming campaigns (drafts left out, they stay editable) and unpaid invoices. */
export async function loadArchiveCheck(clientId: number, today: string): Promise<ArchiveCheck> {
  // Imported here: the campaign store imports the plan writers, which import this file.
  const { clientOpenCampaigns } = await import("@/lib/campaignSetup/store.server")
  const [open, unpaid] = await Promise.all([
    clientOpenCampaigns(clientId, today),
    // Every unpaid invoice, due or not: the overdue read with no due-date cut-off.
    loadOverdueDigestSources("9999-12-31")
      .then((rows) => rows.filter((r) => r.clientId === clientId).length)
      .catch((err) => {
        console.error("[client archive] unpaid invoices read failed", err)
        return null
      }),
  ])
  return {
    openCampaigns: open.filter((c) => c.status !== "draft").map((c) => ({ mba: c.mba, name: c.name })),
    unpaidInvoices: unpaid,
  }
}

export async function setClientArchived(
  clientId: number,
  next: { archived: true; actor: string; reason: string } | { archived: false },
): Promise<void> {
  await getDb()
    .update(clients)
    .set(
      next.archived
        ? { archivedAt: new Date().toISOString(), archivedBy: next.actor, archivedReason: next.reason }
        : { archivedAt: null, archivedBy: null, archivedReason: null },
    )
    .where(eq(clients.id, clientId))
  invalidateClientsCache()
}
