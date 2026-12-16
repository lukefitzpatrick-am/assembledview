/**
 * FIN4 client billing profile (0183). Server only. Reads and writes the PO
 * register (client_purchase_orders) and reads what approve and the Xero import
 * file need. Before 0183 has run the PO calls answer not-ready and grouping is
 * "one per campaign" for every client.
 */

import "server-only"

import { sql } from "drizzle-orm"

import { getDb } from "@/db"
import { isMarkerApplied } from "@/lib/db/markers"
import type { PurchaseOrderInput, PurchaseOrderRow } from "@/lib/finance/financeOwners"
import { rowsOf } from "@/lib/xero/dbRows"

export const BILLING_PROFILE_MARKER = "0183_client_billing_profile"

export function billingProfileReady(): Promise<boolean> {
  return isMarkerApplied(BILLING_PROFILE_MARKER)
}

/** Legal name and ABN per client, for the approve check (Q438). Needs no migration. */
export async function loadClientBillingDetails(
  clientIds: readonly number[],
): Promise<Map<number, { legalName: string | null; abn: string | null }>> {
  const ids = [...new Set(clientIds.filter((id) => Number.isFinite(id)))]
  if (ids.length === 0) return new Map()
  const rows = rowsOf<{ id: unknown; legalbusinessname: string | null; abn: string | null }>(
    await getDb().execute(sql`
      SELECT id, legalbusinessname, abn FROM clients
      WHERE id IN (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})
    `),
  )
  return new Map(rows.map((r) => [Number(r.id), { legalName: r.legalbusinessname, abn: r.abn }]))
}

/** Clients whose invoices group as one per client per month (the Xero import file). */
export async function loadClientMonthGroupingIds(): Promise<Set<number>> {
  if (!(await billingProfileReady())) return new Set()
  const rows = rowsOf<{ client_id: unknown }>(
    await getDb().execute(sql`SELECT client_id FROM client_finance_owners WHERE invoice_grouping = 'client_month'`),
  )
  return new Set(rows.map((r) => Number(r.client_id)))
}

type PoSql = {
  id: unknown
  client_id: unknown
  po_number: string
  amount_cents: unknown
  used_cents: unknown
  publisher: string | null
  mba_number: string | null
  starts_on: string | null
  expires_on: string | null
  notes: string | null
  created_at: string | null
  created_by_name: string | null
}

const numOrNull = (v: unknown): number | null => (v == null ? null : Number(v))

/** Live (not archived) POs per client, with the approved amount billed against each. */
export async function readPurchaseOrders(): Promise<Map<number, PurchaseOrderRow[]>> {
  const rows = rowsOf<PoSql>(
    await getDb().execute(sql`
      SELECT p.id, p.client_id, p.po_number, p.amount_cents, p.publisher, p.mba_number,
             p.starts_on::text AS starts_on, p.expires_on::text AS expires_on, p.notes,
             p.created_at::text AS created_at, p.created_by_name,
             coalesce((
               SELECT sum(coalesce(r.approved_amount_cents, round(r.total * 100)))
               FROM finance_billing_records r
               WHERE r.clients_id = p.client_id AND r.approved_at IS NOT NULL
                 AND lower(btrim(r.po_number)) = lower(btrim(p.po_number))
             ), 0) AS used_cents
      FROM client_purchase_orders p
      WHERE p.archived_at IS NULL
      ORDER BY p.client_id, p.expires_on DESC NULLS FIRST, p.id DESC
    `),
  )
  const out = new Map<number, PurchaseOrderRow[]>()
  for (const r of rows) {
    const clientId = Number(r.client_id)
    out.set(clientId, [
      ...(out.get(clientId) ?? []),
      {
        id: Number(r.id),
        poNumber: r.po_number,
        amountCents: numOrNull(r.amount_cents),
        usedCents: Number(r.used_cents ?? 0),
        publisher: r.publisher,
        mbaNumber: r.mba_number,
        startsOn: r.starts_on,
        expiresOn: r.expires_on,
        notes: r.notes,
        createdAt: r.created_at,
        createdByName: r.created_by_name,
      },
    ])
  }
  return out
}

export type PurchaseOrderWriteResult =
  | { ok: true; id: number }
  | { ok: false; status: 404 | 409; error: "not_ready" | "client_not_found" | "duplicate" | "po_not_found"; message: string }

const NOT_READY = {
  ok: false as const,
  status: 409 as const,
  error: "not_ready" as const,
  message: "Purchase orders need migration 0183 (client billing profile) to be run first.",
}

export async function addPurchaseOrder(
  input: PurchaseOrderInput,
  actor: { id: number | null; name: string | null },
): Promise<PurchaseOrderWriteResult> {
  if (!(await billingProfileReady())) return NOT_READY
  const db = getDb()
  const client = rowsOf(await db.execute(sql`SELECT id FROM clients WHERE id = ${input.clientId} LIMIT 1`))
  if (client.length === 0) return { ok: false, status: 404, error: "client_not_found", message: "No client with that id." }
  const inserted = rowsOf<{ id: unknown }>(
    await db.execute(sql`
      INSERT INTO client_purchase_orders
        (client_id, po_number, amount_cents, publisher, mba_number, starts_on, expires_on, notes, created_by, created_by_name)
      VALUES (${input.clientId}, ${input.poNumber}, ${input.amountCents}, ${input.publisher}, ${input.mbaNumber},
              ${input.startsOn}, ${input.expiresOn}, ${input.notes}, ${actor.id}, ${actor.name})
      ON CONFLICT DO NOTHING
      RETURNING id
    `),
  )
  if (inserted.length === 0) {
    return { ok: false, status: 409, error: "duplicate", message: `PO ${input.poNumber} is already on file for this client.` }
  }
  return { ok: true, id: Number(inserted[0]!.id) }
}

/** Archive, never delete: the PO drops off the list and the flag rules. */
export async function archivePurchaseOrder(
  id: number,
  actor: { name: string | null },
): Promise<PurchaseOrderWriteResult> {
  if (!(await billingProfileReady())) return NOT_READY
  const rows = rowsOf<{ id: unknown }>(
    await getDb().execute(sql`
      UPDATE client_purchase_orders SET archived_at = now(), archived_by_name = ${actor.name}
      WHERE id = ${id} AND archived_at IS NULL
      RETURNING id
    `),
  )
  if (rows.length === 0) return { ok: false, status: 404, error: "po_not_found", message: "No current PO with that id." }
  return { ok: true, id }
}
