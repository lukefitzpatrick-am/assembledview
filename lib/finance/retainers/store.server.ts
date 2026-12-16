/**
 * Read media retainers (R1) for the client readers. Until marker 0178_media_retainers exists this
 * returns null and every reader keeps the client record's figure (clients.monthlyretainer).
 */
import "server-only"

import { asc } from "drizzle-orm"

import { getDb, schema } from "@/db"
import { isMarkerApplied } from "@/lib/db/markers"

import type { RetainerFrequency, RetainerRecord } from "./schedule"

export const RETAINERS_MARKER = "0178_media_retainers"

const ym = (d: string | null) => (d ? d.slice(0, 7) : null)

/** Every retainer, archived included, by client id; null before 0178 is applied. */
export async function loadRetainersByClient(): Promise<Map<number, RetainerRecord[]> | null> {
  if (!(await isMarkerApplied(RETAINERS_MARKER))) return null
  const db = getDb()
  const [retainers, amounts] = await Promise.all([
    db.select().from(schema.clientRetainers).orderBy(asc(schema.clientRetainers.id)),
    db.select().from(schema.clientRetainerAmounts).orderBy(asc(schema.clientRetainerAmounts.id)),
  ])
  const byClient = new Map<number, RetainerRecord[]>()
  const byId = new Map<number, RetainerRecord>()
  for (const r of retainers) {
    const rec: RetainerRecord = {
      id: r.id,
      clientId: r.clientId,
      label: r.label,
      startMonth: ym(r.startMonth)!,
      endMonth: ym(r.endMonth),
      billingFrequency: r.billingFrequency as RetainerFrequency,
      archived: r.archivedAt != null,
      amounts: [],
    }
    byId.set(r.id, rec)
    byClient.set(r.clientId, [...(byClient.get(r.clientId) ?? []), rec])
  }
  for (const a of amounts) {
    byId.get(a.retainerId)?.amounts.push({ id: a.id, fromMonth: ym(a.fromMonth)!, amountCents: a.amountCents, atRiskCents: a.atRiskCents })
  }
  return byClient
}

/** Adds `retainers` (possibly empty) to each client row once 0178 is applied; rows unchanged before. */
export async function attachRetainers<T extends Record<string, unknown>>(rows: T[]): Promise<T[]> {
  const byClient = await loadRetainersByClient()
  if (!byClient) return rows
  return rows.map((row) => ({ ...row, retainers: byClient.get(Number(row.id)) ?? [] }))
}
