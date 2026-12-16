/**
 * Archived clients (0175, Q705-714). Pure, shared by pickers, the Clients list and the server.
 * An archived client keeps all its history; it only leaves pickers, the sidebar and the list
 * counters, and gets no new plans or campaigns.
 */

/** True for a client row from `/api/clients` or `readClientsList` (snake case) or a Drizzle row. */
export function isClientArchived(row: unknown): boolean {
  if (!row || typeof row !== "object") return false
  const r = row as { archived_at?: unknown; archivedAt?: unknown }
  return Boolean(r.archived_at ?? r.archivedAt)
}

/** Clients a person can pick: archived ones left out. */
export function activeClients<T>(rows: T[]): T[] {
  return rows.filter((row) => !isClientArchived(row))
}

export function clientArchivedMessage(name: string): string {
  return `${name.trim() || "This client"} is archived. Restore it on the client page first.`
}

export type ArchiveCheck = {
  /** Campaigns live now or still to come (drafts left out). */
  openCampaigns: { mba: string; name: string }[]
  /** Unpaid Xero invoices (FY26 on). Null when the finance read failed. */
  unpaidInvoices: number | null
}

/** Q705 (Luke): anything live, upcoming or unpaid blocks archiving. Null when it may go ahead. */
export function archiveRefusal(check: ArchiveCheck): string | null {
  if (check.openCampaigns.length > 0) {
    return `Finish or cancel ${check.openCampaigns.map((c) => c.mba).join(", ")} first.`
  }
  if (check.unpaidInvoices == null) return "Invoices could not be checked. Try again in a minute."
  if (check.unpaidInvoices > 0) {
    return `This client has ${check.unpaidInvoices} unpaid invoice${check.unpaidInvoices === 1 ? "" : "s"}. Archive once they are paid.`
  }
  return null
}
