/**
 * FP-6 finance owner per client (D6), and the FIN4 billing profile. Pure helpers
 * shared by the API, the Billing profiles tab and the To bill client cards. No I/O.
 */

/** What a client still needs before its invoices can be approved (Q438): legal name and ABN. */
export function missingClientDetails(client: { legalName?: string | null; abn?: string | null } | undefined): string[] {
  const missing: string[] = []
  if (!String(client?.legalName ?? "").trim()) missing.push("legal name")
  if (!String(client?.abn ?? "").trim()) missing.push("ABN")
  return missing
}

export type InvoiceGrouping = "campaign" | "client_month"
export type BillingTiming = "same_month" | "month_ahead" | "in_arrears"

export const INVOICE_GROUPING_LABEL: Record<InvoiceGrouping, string> = {
  campaign: "One per campaign",
  client_month: "One per client per month",
}
export const BILLING_TIMING_LABEL: Record<BillingTiming, string> = {
  same_month: "Same month",
  month_ahead: "Month ahead",
  in_arrears: "In arrears",
}

/** FIN4 (0183): one client purchase order. Amounts ex GST, integer cents. */
export type PurchaseOrderRow = {
  id: number
  poNumber: string
  amountCents: number | null
  /** Approved invoices that carry this PO number (ex GST cents). */
  usedCents: number
  publisher: string | null
  mbaNumber: string | null
  startsOn: string | null
  expiresOn: string | null
  notes: string | null
  createdAt: string | null
  createdByName: string | null
}

export type FinanceOwnerRow = {
  clientId: number
  clientName: string
  teamMemberId: number | null
  ownerName: string | null
  updatedAt: string | null
  updatedByName: string | null
  /** FIN4 fields: defaults until 0183 has run (profileReady false). */
  backupTeamMemberId: number | null
  backupName: string | null
  poRequired: boolean
  invoiceGrouping: InvoiceGrouping
  billingTiming: BillingTiming | null
  missingDetails: string[]
  purchaseOrders: PurchaseOrderRow[]
}

export type FinanceOwnerCandidate = {
  id: number
  name: string
  email: string
}

export type FinanceOwnersPayload =
  | {
      ready: true
      /** False until 0183 (client billing profile) has run: owner only, as before. */
      profileReady: boolean
      rows: FinanceOwnerRow[]
      candidates: FinanceOwnerCandidate[]
    }
  | {
      ready: false
      reason: "migration_not_applied"
      message: string
      rows: []
      candidates: []
    }

export const FINANCE_OWNERS_NOT_READY_MESSAGE =
  "Finance owners are not switched on yet. Migration 0105 (client_finance_owners) needs to be applied."

/** A partial update: only the fields sent change. */
export type FinanceOwnerUpdate = {
  clientId: number
  teamMemberId?: number | null
  backupTeamMemberId?: number | null
  poRequired?: boolean
  invoiceGrouping?: InvoiceGrouping
  billingTiming?: BillingTiming | null
}

/** True when the update touches a FIN4 (0183) field. */
export function touchesBillingProfile(update: FinanceOwnerUpdate): boolean {
  return (
    update.backupTeamMemberId !== undefined ||
    update.poRequired !== undefined ||
    update.invoiceGrouping !== undefined ||
    update.billingTiming !== undefined
  )
}

function positiveInt(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const n = Number(value.trim())
    return Number.isSafeInteger(n) && n > 0 ? n : null
  }
  return null
}

/**
 * PUT body: `{ client_id }` plus any of `team_member_id`, `backup_team_member_id`
 * (null clears), `po_required`, `invoice_grouping`, `billing_timing` (null clears).
 * Only the fields sent change. Returns a problem string when the body is not usable.
 */
export function parseFinanceOwnerUpdate(
  body: unknown,
): { ok: true; value: FinanceOwnerUpdate } | { ok: false; message: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, message: "Send { client_id, team_member_id }." }
  }
  const row = body as Record<string, unknown>
  const clientId = positiveInt(row.client_id)
  if (clientId == null) return { ok: false, message: "client_id must be a positive whole number." }
  const value: FinanceOwnerUpdate = { clientId }
  for (const [key, field] of [
    ["team_member_id", "teamMemberId"],
    ["backup_team_member_id", "backupTeamMemberId"],
  ] as const) {
    if (!(key in row)) continue
    if (row[key] === null || row[key] === "") {
      value[field] = null
      continue
    }
    const id = positiveInt(row[key])
    if (id == null) return { ok: false, message: `${key} must be a positive whole number or null.` }
    value[field] = id
  }
  if ("po_required" in row) {
    if (typeof row.po_required !== "boolean") return { ok: false, message: "po_required must be true or false." }
    value.poRequired = row.po_required
  }
  if ("invoice_grouping" in row) {
    if (row.invoice_grouping !== "campaign" && row.invoice_grouping !== "client_month") {
      return { ok: false, message: "invoice_grouping must be campaign or client_month." }
    }
    value.invoiceGrouping = row.invoice_grouping
  }
  if ("billing_timing" in row) {
    const t = row.billing_timing
    if (t === null || t === "") value.billingTiming = null
    else if (t === "same_month" || t === "month_ahead" || t === "in_arrears") value.billingTiming = t
    else return { ok: false, message: "billing_timing must be same_month, month_ahead, in_arrears or null." }
  }
  if (Object.keys(value).length === 1) {
    return { ok: false, message: "team_member_id is required (null clears the owner), or send a billing profile field." }
  }
  return { ok: true, value }
}

export type PurchaseOrderInput = {
  clientId: number
  poNumber: string
  amountCents: number | null
  publisher: string | null
  mbaNumber: string | null
  startsOn: string | null
  expiresOn: string | null
  notes: string | null
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

function optText(value: unknown, max: number): string | null | undefined {
  if (value == null) return null
  if (typeof value !== "string") return undefined
  const t = value.trim()
  return t ? (t.length > max ? undefined : t) : null
}

/** POST body for a new PO. Amount is dollars ex GST (optional). */
export function parsePurchaseOrderInput(
  body: unknown,
): { ok: true; value: PurchaseOrderInput } | { ok: false; message: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, message: "Send the PO details." }
  const row = body as Record<string, unknown>
  const clientId = positiveInt(row.client_id)
  if (clientId == null) return { ok: false, message: "client_id must be a positive whole number." }
  const poNumber = optText(row.po_number, 100)
  if (!poNumber) return { ok: false, message: "Enter the PO number (up to 100 characters)." }
  let amountCents: number | null = null
  if (row.amount != null && row.amount !== "") {
    const n = Number(row.amount)
    if (!Number.isFinite(n) || n < 0) return { ok: false, message: "The PO amount must be a dollar figure of 0 or more." }
    amountCents = Math.round(n * 100)
  }
  const publisher = optText(row.publisher, 200)
  const mbaNumber = optText(row.mba_number, 100)
  const notes = optText(row.notes, 1000)
  if (publisher === undefined || mbaNumber === undefined || notes === undefined) {
    return { ok: false, message: "Publisher, MBA and notes must be short text." }
  }
  const startsOn = optText(row.starts_on, 10)
  const expiresOn = optText(row.expires_on, 10)
  if ((startsOn && !ISO_DATE.test(startsOn)) || (expiresOn && !ISO_DATE.test(expiresOn)) || startsOn === undefined || expiresOn === undefined) {
    return { ok: false, message: "Dates must be YYYY-MM-DD." }
  }
  if (startsOn && expiresOn && expiresOn < startsOn) return { ok: false, message: "The PO can't expire before it starts." }
  return {
    ok: true,
    value: { clientId, poNumber, amountCents, publisher, mbaNumber, startsOn: startsOn ?? null, expiresOn: expiresOn ?? null, notes },
  }
}

/** A PO is current on a day when it has started and not yet expired (dates inclusive). */
export function isPurchaseOrderCurrent(po: Pick<PurchaseOrderRow, "startsOn" | "expiresOn">, todayIso: string): boolean {
  return (!po.startsOn || po.startsOn <= todayIso) && (!po.expiresOn || po.expiresOn >= todayIso)
}

/**
 * FIN4 PO flag (Q438: a flag, never a block). Null when the client does not need a PO
 * or has a current PO with room left.
 */
export function purchaseOrderFlag(
  row: Pick<FinanceOwnerRow, "poRequired" | "purchaseOrders">,
  todayIso: string,
): string | null {
  if (!row.poRequired) return null
  const current = row.purchaseOrders.filter((po) => isPurchaseOrderCurrent(po, todayIso))
  if (current.length === 0) {
    if (row.purchaseOrders.length === 0) return "No PO on file"
    return row.purchaseOrders.some((po) => po.startsOn && po.startsOn > todayIso) ? "PO not started yet" : "PO expired"
  }
  if (current.every((po) => po.amountCents != null && po.usedCents >= po.amountCents)) return "PO used up"
  return null
}

/** Client id → owner display name, for the To bill cards. Unowned clients are absent. */
export function financeOwnerNameByClient(rows: readonly FinanceOwnerRow[]): Map<number, string> {
  const out = new Map<number, string>()
  for (const row of rows) {
    const name = (row.ownerName ?? "").trim()
    if (row.teamMemberId != null && name) out.set(row.clientId, name)
  }
  return out
}

/** Every client once, sorted by name; owner fields null when no row exists. */
export function mergeFinanceOwnerRows(input: {
  clients: ReadonlyArray<{ id: number; name: string }>
  owners: ReadonlyArray<{
    clientId: number
    teamMemberId: number | null
    ownerName: string | null
    updatedAt: string | null
    updatedByName: string | null
    backupTeamMemberId?: number | null
    backupName?: string | null
    poRequired?: boolean
    invoiceGrouping?: InvoiceGrouping
    billingTiming?: BillingTiming | null
  }>
  details?: ReadonlyMap<number, { legalName?: string | null; abn?: string | null }>
  purchaseOrders?: ReadonlyMap<number, PurchaseOrderRow[]>
}): FinanceOwnerRow[] {
  const byClient = new Map(input.owners.map((o) => [o.clientId, o]))
  return input.clients
    .map((client) => {
      const owner = byClient.get(client.id)
      return {
        clientId: client.id,
        clientName: client.name.trim() || `Client ${client.id}`,
        teamMemberId: owner?.teamMemberId ?? null,
        ownerName: owner?.teamMemberId != null ? (owner.ownerName ?? null) : null,
        updatedAt: owner?.updatedAt ?? null,
        updatedByName: owner?.updatedByName ?? null,
        backupTeamMemberId: owner?.backupTeamMemberId ?? null,
        backupName: owner?.backupTeamMemberId != null ? (owner.backupName ?? null) : null,
        poRequired: owner?.poRequired ?? false,
        invoiceGrouping: owner?.invoiceGrouping ?? "campaign",
        billingTiming: owner?.billingTiming ?? null,
        missingDetails: input.details ? missingClientDetails(input.details.get(client.id)) : [],
        purchaseOrders: input.purchaseOrders?.get(client.id) ?? [],
      }
    })
    .sort((a, b) => a.clientName.localeCompare(b.clientName, "en-AU", { sensitivity: "base" }))
}

/** What the To bill client cards show: owner name and the FIN4 PO flag, per client. */
export type FinanceOwnerCardInfo = { names: Map<number, string>; poFlags: Map<number, string> }

/** PO flags (Q438: a flag, never a block) per client, for the To bill cards. */
export function poFlagByClient(rows: readonly FinanceOwnerRow[], todayIso: string): Map<number, string> {
  const out = new Map<number, string>()
  for (const row of rows) {
    const flag = purchaseOrderFlag(row, todayIso)
    if (flag) out.set(row.clientId, flag)
  }
  return out
}

/** Client-side loader for the To bill cards. Never throws; empty maps on any failure. */
export async function loadFinanceOwnerCardInfo(todayIso: string): Promise<FinanceOwnerCardInfo> {
  const empty = { names: new Map<number, string>(), poFlags: new Map<number, string>() }
  if (typeof fetch === "undefined") return empty
  try {
    const res = await fetch("/api/finance/owners")
    if (!res.ok) return empty
    const body = (await res.json()) as FinanceOwnersPayload
    if (!body || body.ready !== true || !Array.isArray(body.rows)) return empty
    return { names: financeOwnerNameByClient(body.rows), poFlags: poFlagByClient(body.rows, todayIso) }
  } catch {
    return empty
  }
}
