/**
 * Pacing page opens (Q161, migration 0141). The only writer of
 * pacing_page_opens: one row per person, page and Melbourne day, each open
 * adds 1. Our own count, no outside tracker. Staff only. Before 0141 a call
 * does nothing.
 */
import "server-only"

import { sql } from "drizzle-orm"

import { getDb } from "@/db"
import { pacingPageOpens } from "@/db/schema"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { isMissingRelation } from "@/lib/db/pgError"
import { normaliseEmail } from "@/lib/email/address"
import type { PacingPage } from "@/lib/pacing/pacingPages"

/** Adds one open. Returns false before 0141 (nothing written). */
export async function recordPacingPageOpen(email: string, page: PacingPage): Promise<boolean> {
  const who = normaliseEmail(email)
  if (!who) return false
  try {
    await getDb()
      .insert(pacingPageOpens)
      .values({ email: who, page, day: getMelbourneTodayISO() })
      .onConflictDoUpdate({
        target: [pacingPageOpens.email, pacingPageOpens.page, pacingPageOpens.day],
        set: { opens: sql`${pacingPageOpens.opens} + 1`, lastOpenedAt: sql`now()` },
      })
    return true
  } catch (err) {
    if (isMissingRelation(err)) return false
    throw err
  }
}
