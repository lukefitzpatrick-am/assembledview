/**
 * Q652: "Mine" on the finance scope bar = the clients whose finance owner, or
 * backup finance owner (FIN4), is the signed-in person (matched on the team
 * member's email). Pure, no I/O.
 */

import type { FinanceOwnersPayload } from "@/lib/finance/financeOwners"

/** Client ids the person owns as client finance owner, sorted. Empty when none or not ready. */
export function myFinanceClientIds(payload: FinanceOwnersPayload | null | undefined, email: string | null | undefined): number[] {
  const me = (email ?? "").trim().toLowerCase()
  if (!payload || !payload.ready || !me) return []
  const myMemberIds = new Set(
    payload.candidates.filter((c) => (c.email ?? "").trim().toLowerCase() === me).map((c) => c.id)
  )
  if (myMemberIds.size === 0) return []
  const out = new Set<number>()
  for (const row of payload.rows) {
    if (row.teamMemberId != null && myMemberIds.has(row.teamMemberId)) out.add(row.clientId)
    if (row.backupTeamMemberId != null && myMemberIds.has(row.backupTeamMemberId)) out.add(row.clientId)
  }
  return [...out].sort((a, b) => a - b)
}

/** True when the clients in scope are exactly my clients. */
export function isMineScope(clients: readonly number[], mine: readonly number[]): boolean {
  if (mine.length === 0 || clients.length !== mine.length) return false
  const set = new Set(clients)
  return mine.every((id) => set.has(id))
}

/**
 * Q652: apply Mine by default only once per page load, only for someone who owns
 * clients, and never over clients that came from the URL or were already applied.
 */
export function shouldApplyMineDefault(input: {
  alreadyDone: boolean
  urlHasClients: boolean
  appliedClients: readonly number[]
  mine: readonly number[]
}): boolean {
  return !input.alreadyDone && !input.urlHasClients && input.appliedClients.length === 0 && input.mine.length > 0
}
