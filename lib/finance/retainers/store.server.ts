/**
 * Read media retainers (R1) for the client readers. Until marker 0178_media_retainers exists this
 * returns null and every reader keeps the client record's figure (clients.monthlyretainer).
 */
import "server-only"

import { and, asc, desc, eq, isNull, sql } from "drizzle-orm"

import { getDb, schema } from "@/db"
import { invalidateClientsCache } from "@/lib/cache/clientsCache"
import type { EndingItem } from "@/lib/clientOnboarding/contracts.server"
import { endingDue } from "@/lib/clientOnboarding/contracts/ending"
import { isMarkerApplied } from "@/lib/db/markers"

import { retainerEnding, type RetainerFrequency, type RetainerRecord } from "./schedule"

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

/** Live retainers with a last month, in their 90-day alert window on `today` (Melbourne ISO day). Feeds the client end alerts. */
export async function retainerEndings(today: string): Promise<EndingItem[]> {
  if (!(await isMarkerApplied(RETAINERS_MARKER))) return []
  const rows = await getDb()
    .select({ clientId: schema.clientRetainers.clientId, endMonth: schema.clientRetainers.endMonth, noticeDays: schema.clientRetainers.noticeDays })
    .from(schema.clientRetainers)
    .where(isNull(schema.clientRetainers.archivedAt))
  const out: EndingItem[] = []
  for (const r of rows) {
    const term = retainerEnding(ym(r.endMonth), r.noticeDays)
    if (term && endingDue(term, today)) out.push({ clientId: r.clientId, what: "retainer", ...term })
  }
  return out
}

// ── Writes (R2, admins only through /api/retainers) ─────────────────────────

type Fail = { ok: false; status: number; error: string }
const fail = (status: number, error: string): Fail => ({ ok: false, status, error })
const NOT_READY = fail(503, "Run SQL 0178 first.")
const firstOf = (month: string) => `${month}-01`

/** The latest month a stored retainer invoice for this client stands (approved, sent, matched or billed); null if none. */
export async function lastInvoicedRetainerMonth(clientId: number): Promise<string | null> {
  const result = await getDb().execute(sql`
    SELECT max(billing_month) AS month FROM finance_billing_records
     WHERE billing_type = 'retainer' AND clients_id = ${clientId} AND billing_month ~ '^\\d{4}-\\d{2}$'
       AND (approved_at IS NOT NULL OR exported_at IS NOT NULL OR matched_xero_invoice_id IS NOT NULL OR billed = true)
  `)
  const rows = (Array.isArray(result) ? result : (result as { rows?: unknown[] }).rows ?? []) as { month: string | null }[]
  return rows[0]?.month ?? null
}

export type NewRetainer = {
  clientId: number
  label: string
  startMonth: string
  endMonth: string | null
  billingFrequency: RetainerFrequency
  amountCents: number
  atRiskCents: number
  noticeDays: number | null
  rollsOver: boolean
  reviewEveryMonths: number | null
  note: string | null
  reason: string
}

export async function createRetainer(input: NewRetainer, actor: string): Promise<{ ok: true; id: number } | Fail> {
  if (!(await isMarkerApplied(RETAINERS_MARKER))) return NOT_READY
  const db = getDb()
  const [client] = await db.select({ id: schema.clients.id }).from(schema.clients).where(eq(schema.clients.id, input.clientId)).limit(1)
  if (!client) return fail(404, "Client not found.")
  const invoiced = await lastInvoicedRetainerMonth(input.clientId)
  if (invoiced && input.startMonth <= invoiced) {
    return fail(409, `${invoiced} is already invoiced for this client, so a new retainer starts after it.`)
  }
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(schema.clientRetainers)
      .values({
        clientId: input.clientId,
        label: input.label,
        startMonth: firstOf(input.startMonth),
        endMonth: input.endMonth ? firstOf(input.endMonth) : null,
        billingFrequency: input.billingFrequency,
        noticeDays: input.noticeDays,
        rollsOver: input.rollsOver,
        reviewEveryMonths: input.reviewEveryMonths,
        note: input.note,
        createdBy: actor,
      })
      .returning({ id: schema.clientRetainers.id })
    await tx.insert(schema.clientRetainerAmounts).values({
      retainerId: row.id,
      fromMonth: firstOf(input.startMonth),
      amountCents: input.amountCents,
      atRiskCents: input.atRiskCents,
      reason: input.reason,
      createdBy: actor,
    })
    return { ok: true as const, id: row.id }
  }).then((out) => (invalidateClientsCache(), out))
}

async function liveRetainer(id: number) {
  const [row] = await getDb().select().from(schema.clientRetainers).where(eq(schema.clientRetainers.id, id)).limit(1)
  return row && row.archivedAt == null ? row : null
}

/** Q245: a new amount from a month; never a month already invoiced. The old amount stays. */
export async function addRetainerAmount(
  id: number,
  input: { fromMonth: string; amountCents: number; atRiskCents: number; reason: string },
  actor: string,
): Promise<{ ok: true } | Fail> {
  if (!(await isMarkerApplied(RETAINERS_MARKER))) return NOT_READY
  const r = await liveRetainer(id)
  if (!r) return fail(404, "Retainer not found, or archived.")
  if (input.fromMonth < r.startMonth.slice(0, 7)) return fail(400, "The new amount can't start before the retainer does.")
  const invoiced = await lastInvoicedRetainerMonth(r.clientId)
  if (invoiced && input.fromMonth <= invoiced) {
    return fail(409, `${invoiced} is already invoiced. A change starts after it; bill a backdated rise as a one-off invoice.`)
  }
  await getDb().insert(schema.clientRetainerAmounts).values({ ...input, retainerId: id, fromMonth: firstOf(input.fromMonth), createdBy: actor })
  invalidateClientsCache()
  return { ok: true }
}

/** End month (inclusive) or null to reopen; frequency, notice, rollover, review and note. */
export async function updateRetainerTerms(
  id: number,
  input: {
    endMonth: string | null
    billingFrequency: RetainerFrequency
    noticeDays: number | null
    rollsOver: boolean
    reviewEveryMonths: number | null
    note: string | null
  },
): Promise<{ ok: true } | Fail> {
  if (!(await isMarkerApplied(RETAINERS_MARKER))) return NOT_READY
  const r = await liveRetainer(id)
  if (!r) return fail(404, "Retainer not found, or archived.")
  if (input.endMonth && input.endMonth < r.startMonth.slice(0, 7)) return fail(400, "The last month can't be before the first.")
  const invoiced = await lastInvoicedRetainerMonth(r.clientId)
  if (input.endMonth && invoiced && input.endMonth < invoiced) return fail(409, `${invoiced} is already invoiced, so the last month can't be before it.`)
  // Amounts are per billing period and the cadence counts from the start, so a new frequency would rewrite invoiced months.
  if (input.billingFrequency !== r.billingFrequency && invoiced && invoiced >= r.startMonth.slice(0, 7)) {
    return fail(409, "This retainer has invoices, so its billing frequency can't change. Archive it and add a new retainer from the next month.")
  }
  await getDb()
    .update(schema.clientRetainers)
    .set({ ...input, endMonth: input.endMonth ? firstOf(input.endMonth) : null })
    .where(eq(schema.clientRetainers.id, id))
  invalidateClientsCache()
  return { ok: true }
}

/**
 * Archive, never delete: it bills nothing after its last invoiced month (that becomes its end month, so the forecast
 * and history keep what was billed); never invoiced, it bills nothing at all. Amounts and stored invoices stay.
 */
export async function archiveRetainer(id: number, actor: string): Promise<{ ok: true } | Fail> {
  if (!(await isMarkerApplied(RETAINERS_MARKER))) return NOT_READY
  const r = await liveRetainer(id)
  if (!r) return fail(404, "Retainer not found, or already archived.")
  const start = r.startMonth.slice(0, 7)
  const invoiced = await lastInvoicedRetainerMonth(r.clientId)
  const oldEnd = r.endMonth ? r.endMonth.slice(0, 7) : null
  const endMonth = invoiced && invoiced >= start ? (oldEnd && oldEnd < invoiced ? oldEnd : invoiced) : null
  await getDb()
    .update(schema.clientRetainers)
    .set({ archivedAt: new Date().toISOString(), archivedBy: actor, endMonth: endMonth ? firstOf(endMonth) : null })
    .where(eq(schema.clientRetainers.id, id))
  invalidateClientsCache()
  return { ok: true }
}

export type RetainerListRow = RetainerRecord & {
  clientName: string
  noticeDays: number | null
  rollsOver: boolean
  reviewEveryMonths: number | null
  note: string | null
  createdBy: string
  amountHistory: (RetainerRecord["amounts"][number] & { reason: string; createdBy: string; createdAt: string })[]
  lastInvoicedMonth: string | null
}

/** Every retainer with its client name, terms and full amount history, for the Retainers page. Null before 0178. */
export async function listRetainers(): Promise<RetainerListRow[] | null> {
  if (!(await isMarkerApplied(RETAINERS_MARKER))) return null
  const db = getDb()
  const [rows, amounts, clientRows, invoiced] = await Promise.all([
    db.select().from(schema.clientRetainers).orderBy(asc(schema.clientRetainers.id)),
    db.select().from(schema.clientRetainerAmounts).orderBy(asc(schema.clientRetainerAmounts.id)),
    db.select({ id: schema.clients.id, name: schema.clients.mpClientName }).from(schema.clients),
    db.execute(sql`
      SELECT clients_id, max(billing_month) AS month FROM finance_billing_records
       WHERE billing_type = 'retainer' AND billing_month ~ '^\\d{4}-\\d{2}$'
         AND (approved_at IS NOT NULL OR exported_at IS NOT NULL OR matched_xero_invoice_id IS NOT NULL OR billed = true)
       GROUP BY clients_id
    `),
  ])
  const names = new Map(clientRows.map((c) => [c.id, c.name ?? `Client ${c.id}`]))
  const invoicedRows = (Array.isArray(invoiced) ? invoiced : (invoiced as { rows?: unknown[] }).rows ?? []) as { clients_id: number; month: string }[]
  const lastByClient = new Map(invoicedRows.map((r) => [Number(r.clients_id), r.month]))
  return rows.map((r) => {
    const history = amounts
      .filter((a) => a.retainerId === r.id)
      .map((a) => ({ id: a.id, fromMonth: ym(a.fromMonth)!, amountCents: a.amountCents, atRiskCents: a.atRiskCents, reason: a.reason, createdBy: a.createdBy, createdAt: a.createdAt }))
    return {
      id: r.id,
      clientId: r.clientId,
      clientName: names.get(r.clientId) ?? `Client ${r.clientId}`,
      label: r.label,
      startMonth: ym(r.startMonth)!,
      endMonth: ym(r.endMonth),
      billingFrequency: r.billingFrequency as RetainerFrequency,
      archived: r.archivedAt != null,
      amounts: history,
      amountHistory: history,
      noticeDays: r.noticeDays,
      rollsOver: r.rollsOver,
      reviewEveryMonths: r.reviewEveryMonths,
      note: r.note,
      createdBy: r.createdBy,
      lastInvoicedMonth: lastByClient.get(r.clientId) ?? null,
    }
  })
}

/**
 * Q738: "Start from the signed contract" fills the new retainer form from the client's newest
 * agreement draft (the terms the signed copy was made from). A person checks and saves. Null if none.
 */
export async function retainerTermsFromContract(clientId: number): Promise<{
  monthlyFee: number
  atRiskPct: number | null
  startMonth: string | null
  endMonth: string | null
  noticeDays: number | null
  rollsOver: boolean
  signed: boolean
} | null> {
  if (!(await isMarkerApplied("0169_client_contracts"))) return null
  const db = getDb()
  const files = await db
    .select({ kind: schema.clientContractFiles.kind, filled: schema.clientContractFiles.filled })
    .from(schema.clientContractFiles)
    .where(and(eq(schema.clientContractFiles.clientId, clientId), eq(schema.clientContractFiles.document, "agreement"), isNull(schema.clientContractFiles.archivedAt)))
    .orderBy(desc(schema.clientContractFiles.createdAt), desc(schema.clientContractFiles.id))
  const draft = files.find((f) => f.kind === "draft")?.filled as Record<string, unknown> | undefined
  const retainer = draft?.retainer as { monthlyFee?: unknown; atRiskPct?: unknown } | null | undefined
  if (!draft || !retainer || typeof retainer.monthlyFee !== "number") return null
  const start = typeof draft.startDate === "string" && /^\d{4}-\d{2}/.test(draft.startDate) ? draft.startDate.slice(0, 7) : null
  const years = typeof draft.termYears === "number" ? draft.termYears : null
  // The term ends the day before the same date `years` later, so its last whole month is the month before.
  const end = start && years ? (() => {
    const [y, m] = start.split("-").map(Number)
    const idx = (y + years) * 12 + (m - 1) - 1
    return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`
  })() : null
  return {
    monthlyFee: retainer.monthlyFee,
    atRiskPct: typeof retainer.atRiskPct === "number" ? retainer.atRiskPct : null,
    startMonth: start,
    endMonth: draft.rollover === false ? end : null,
    noticeDays: typeof draft.noticeDays === "number" ? draft.noticeDays : null,
    rollsOver: draft.rollover !== false,
    signed: files.some((f) => f.kind === "signed" || f.kind === "override"),
  }
}
