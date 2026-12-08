/**
 * The AVA action log (0131, R4). A confirm claims the proposal's hash first
 * (unique), so a double click or a replayed token applies once, then records
 * the result. Server connection only; AVA never reads this table.
 */
import "server-only"

import { eq, sql } from "drizzle-orm"

import { getDb, schema } from "@/db"

import type { AvaActionName } from "./proposalToken"

export type ClaimInput = {
  action: AvaActionName
  hash: string
  ask: string | null
  proposal: unknown
  proposedByEmail: string
  confirmedByEmail: string
  /** R5: a finance proposal at or over the threshold waits for a second admin. */
  status?: "applying" | "awaiting_second"
}

/** The new row's id, or null when this proposal was already confirmed. */
export async function claimProposal(input: ClaimInput): Promise<number | null> {
  const rows = await getDb()
    .insert(schema.avaActionLog)
    .values({
      action: input.action,
      proposalHash: input.hash,
      ask: input.ask?.slice(0, 4000) ?? null,
      proposal: input.proposal,
      proposedByEmail: input.proposedByEmail,
      confirmedByEmail: input.confirmedByEmail,
      status: input.status ?? "applying",
    })
    .onConflictDoNothing({ target: schema.avaActionLog.proposalHash })
    .returning({ id: schema.avaActionLog.id })
  return rows[0]?.id ?? null
}

/** The status of the row already holding this proposal's hash, or null when none. */
export async function claimedStatus(hash: string): Promise<string | null> {
  const rows = await getDb()
    .select({ status: schema.avaActionLog.status })
    .from(schema.avaActionLog)
    .where(eq(schema.avaActionLog.proposalHash, hash))
    .limit(1)
  return rows[0]?.status ?? null
}

export async function finishAction(
  id: number,
  result: { status: "applied"; resultRef: string } | { status: "failed" | "refused"; error: string },
): Promise<void> {
  await getDb()
    .update(schema.avaActionLog)
    .set({
      status: result.status,
      resultRef: result.status === "applied" ? result.resultRef : null,
      error: result.status === "applied" ? null : result.error.slice(0, 2000),
      updatedAt: sql`now()`,
    })
    .where(eq(schema.avaActionLog.id, id))
}
