/**
 * Mark as actioned (Q158, migration 0140). The only reader and writer of
 * pacing_line_actions. Staff only. Every call returns null while the table
 * is missing (before 0140), and the screen shows no marks and no button.
 */
import "server-only"

import { and, desc, eq, gte, isNull, lte } from "drizzle-orm"

import { getDb } from "@/db"
import { pacingLineActions } from "@/db/schema"
import { canonicalMba } from "@/lib/campaignFollows/store.server"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { isMissingRelation } from "@/lib/db/pgError"
import { normaliseEmail } from "@/lib/email/address"
import type { LineIssueKind } from "@/lib/pacing/lines/lineIssues"

import { hiddenUntilFor, type LineActionMark } from "./lineActions"

const COLUMNS = {
  id: pacingLineActions.id,
  mbaNumber: pacingLineActions.mbaNumber,
  lineItemId: pacingLineActions.lineItemId,
  issueKind: pacingLineActions.issueKind,
  actionedBy: pacingLineActions.actionedBy,
  actionedByName: pacingLineActions.actionedByName,
  note: pacingLineActions.note,
  actionedOn: pacingLineActions.actionedOn,
  hiddenUntil: pacingLineActions.hiddenUntil,
}

/** Marks not undone whose window covers `viewDay`. null before 0140. */
export async function listActiveLineActions(viewDay: string): Promise<LineActionMark[] | null> {
  try {
    const rows = await getDb()
      .select(COLUMNS)
      .from(pacingLineActions)
      .where(
        and(
          isNull(pacingLineActions.undoneAt),
          lte(pacingLineActions.actionedOn, viewDay),
          gte(pacingLineActions.hiddenUntil, viewDay),
        ),
      )
      .orderBy(desc(pacingLineActions.id))
    return rows.map((r) => ({ ...r, issueKind: r.issueKind as LineIssueKind }))
  } catch (err) {
    if (isMissingRelation(err)) return null
    throw err
  }
}

export type CreateLineActionResult =
  | { status: "ok"; mark: LineActionMark }
  | { status: "not_found" }
  | { status: "missing_table" }

/** Marks one line's issue as actioned today (Melbourne). The window is 3 working days. */
export async function createLineAction(input: {
  mbaNumber: string
  lineItemId: string
  issueKind: LineIssueKind
  email: string
  name: string | null
  note: string | null
  today?: string
}): Promise<CreateLineActionResult> {
  try {
    const db = getDb()
    const mba = await canonicalMba(db, input.mbaNumber)
    if (!mba) return { status: "not_found" }
    const actionedOn = input.today ?? getMelbourneTodayISO()
    const [row] = await db
      .insert(pacingLineActions)
      .values({
        mbaNumber: mba,
        lineItemId: input.lineItemId.trim().toLowerCase(),
        issueKind: input.issueKind,
        actionedBy: normaliseEmail(input.email),
        actionedByName: input.name?.trim().slice(0, 200) || null,
        note: input.note?.trim().slice(0, 500) || null,
        actionedOn,
        hiddenUntil: hiddenUntilFor(actionedOn),
      })
      .returning(COLUMNS)
    return { status: "ok", mark: { ...row!, issueKind: row!.issueKind as LineIssueKind } }
  } catch (err) {
    if (isMissingRelation(err)) return { status: "missing_table" }
    throw err
  }
}

/** Undo: stamps undone_at and undone_by. The row is kept. Any staff member may undo. */
export async function undoLineAction(id: number, email: string): Promise<"ok" | "not_found" | "missing_table"> {
  try {
    const rows = await getDb()
      .update(pacingLineActions)
      .set({ undoneAt: new Date().toISOString(), undoneBy: normaliseEmail(email) })
      .where(and(eq(pacingLineActions.id, id), isNull(pacingLineActions.undoneAt)))
      .returning({ id: pacingLineActions.id })
    return rows.length > 0 ? "ok" : "not_found"
  } catch (err) {
    if (isMissingRelation(err)) return "missing_table"
    throw err
  }
}
