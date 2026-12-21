/**
 * finance_billing_records / finance_billing_line_items mutate path (T0-1).
 * Postgres only. Natural key is invoice_key. Never writes xero: rows —
 * those belong to lib/xero/stages/importBillingRecords.ts.
 * Xero match stamps (`setFinanceBillingRecordXeroMatch`) never touch approved_*.
 * An unchanged `matched_xero_invoice_id` does not rewrite `matched_at`.
 * An auto stamp that hits a manual match (or a different invoice) returns
 * skipped rather than NOT_FOUND, so persistAutoStamps can keep going.
 * Unmark-exported (`clearFinanceBillingRecordExported`) never touches approved_*.
 * PATCH-by-id is field-allowlisted (notes, po_number, payment_days, payment_terms,
 * status, invoice_date, campaign_name). Money and lifecycle stamps are refused.
 * Line-item amount / received_amount / delete freeze once the parent is approved.
 * Re-approve refuses once exported_at is set (same as unapprove).
 * setFinanceBillingRecordBilled is the 410 route's documented counterpart
 * (tests only; no production caller).
 */

import "server-only"

import { sql } from "drizzle-orm"

import { getDb, schema } from "@/db"
import { fieldChanges, writeMoneyChangeEdits } from "@/lib/finance/writeFinanceAuditEdits"
import {
  mapFinanceBillingLineItemFromPostgres,
  mapFinanceBillingRecordFromPostgres,
  mapFinanceEditFromPostgres,
} from "@/lib/data/readFinance"

export class FinanceBillingWriteError extends Error {
  constructor(
    public readonly code:
      | "XERO_KEY_REFUSED"
      | "NOT_FOUND"
      | "BAD_REQUEST"
      | "ALREADY_APPROVED"
      | "ALREADY_EXPORTED"
      | "NOT_APPROVED"
      | "NOT_EXPORTED"
      | "FIELD_NOT_ALLOWED"
      | "APPROVED_FROZEN",
    message: string,
    public readonly field?: string
  ) {
    super(message)
    this.name = "FinanceBillingWriteError"
  }
}

export type FinanceExecutor = { execute: ReturnType<typeof getDb>["execute"] }

export type ClearFinanceBillingApprovalResult = {
  record: Record<string, unknown>
  priorApprovedAt: string | null
}

export type SetFinanceBillingApprovalResult = {
  record: Record<string, unknown>
  priorApprovedAt: string | null
  priorApprovedAmountCents: number | null
}

/** Audit `old_value` for a re-approve. Captures the stamp that was overwritten. */
export function reapproveAuditOldValue(prior: {
  priorApprovedAt: string | null
  priorApprovedAmountCents: number | null
}): string {
  return JSON.stringify({
    approved_at: prior.priorApprovedAt,
    approved_amount_cents: prior.priorApprovedAmountCents,
  })
}

export type ClearFinanceBillingExportedResult = {
  record: Record<string, unknown>
  priorExportedAt: string | null
}

export type FinanceBillingKeyStamp = {
  approved_at: string | null
  approved_amount_cents: number | null
  exported_at: string | null
}

export type FinanceBillingKeyError = {
  invoice_key: string
  error: "not_found" | "already_exported" | "already_approved" | "not_approved"
}

export type StampExportedSkip = {
  invoiceKey: string
  reason: "not_approved" | "not_found"
}

export type StampExportedResult = {
  stamped: Array<{ invoiceKey: string; record: Record<string, unknown> }>
  skipped: StampExportedSkip[]
}

/** Classify unapprove keys before the transaction so one miss cannot roll the rest back. */
export function classifyUnapproveKeys(
  invoiceKeys: string[],
  stamps: Map<string, FinanceBillingKeyStamp>
): { actionable: string[]; errors: FinanceBillingKeyError[] } {
  const actionable: string[] = []
  const errors: FinanceBillingKeyError[] = []
  for (const invoice_key of invoiceKeys) {
    const stamp = stamps.get(invoice_key)
    if (!stamp) {
      errors.push({ invoice_key, error: "not_found" })
      continue
    }
    if (stamp.exported_at) {
      errors.push({ invoice_key, error: "already_exported" })
      continue
    }
    actionable.push(invoice_key)
  }
  return { actionable, errors }
}

/**
 * Classify mark-sent keys. Unapproved is a skip (not a batch failure).
 * Missing is a per-key error — same honesty as unapprove.
 */
export function classifyMarkExportedKeys(
  invoiceKeys: string[],
  stamps: Map<string, FinanceBillingKeyStamp>
): {
  actionable: string[]
  skipped: FinanceBillingKeyError[]
  errors: FinanceBillingKeyError[]
} {
  const actionable: string[] = []
  const skipped: FinanceBillingKeyError[] = []
  const errors: FinanceBillingKeyError[] = []
  for (const invoice_key of invoiceKeys) {
    const stamp = stamps.get(invoice_key)
    if (!stamp) {
      errors.push({ invoice_key, error: "not_found" })
      continue
    }
    if (!stamp.approved_at) {
      skipped.push({ invoice_key, error: "not_approved" })
      continue
    }
    actionable.push(invoice_key)
  }
  return { actionable, skipped, errors }
}

/** Honest batch flag: ok is false when any per-key error is present. */
export function billingBatchOk(errors: readonly unknown[]): boolean {
  return errors.length === 0
}

/**
 * After compose has resolved grains, drop persisted rows that cannot be
 * approved in this request. Missing stamps are first-approves (materialise).
 * ALREADY_APPROVED is per-key so one already-approved key does not 409 the
 * ready ones — same honesty as not_found.
 */
export function classifyApprovePersistedKeys(
  invoiceKeys: string[],
  stamps: Map<string, FinanceBillingKeyStamp>,
  reapprove: boolean
): { actionable: string[]; errors: FinanceBillingKeyError[] } {
  const actionable: string[] = []
  const errors: FinanceBillingKeyError[] = []
  for (const invoice_key of invoiceKeys) {
    const stamp = stamps.get(invoice_key)
    if (stamp?.exported_at) {
      errors.push({ invoice_key, error: "already_exported" })
      continue
    }
    if (!reapprove && stamp?.approved_at) {
      errors.push({ invoice_key, error: "already_approved" })
      continue
    }
    actionable.push(invoice_key)
  }
  return { actionable, errors }
}

function financeDb(executor?: FinanceExecutor): FinanceExecutor {
  return executor ?? getDb()
}

export type FinanceBillingRecordSeed = {
  billing_type: string
  clients_id: number
  client_name: string
  mba_number?: string | null
  campaign_name?: string | null
  billing_month: string
  initial_total?: number
  initial_status?: string
  initial_payment_days?: number
  initial_payment_terms?: string
}

export type SetFinanceBillingRecordBilledInput = {
  invoiceKey: string
  billed: boolean
  billedBy: number | null
  billedAt: string | number | null
  billedAmountCents: number | null
  billedLinesHash: string | null
}

export type SetFinanceBillingRecordNotesInput = {
  invoiceKey: string
  notes: string
}

export type SetFinanceBillingRecordApprovedInput = {
  invoiceKey: string
  approvedBy: number
  approvedByName: string
  approvedAmountCents: number
  approvedLinesHash: string
  /**
   * C-403: the line set the hash is computed from. Pass it only once the
   * marker 0126_finance_billing_approved_lines exists; omitted, the column is
   * not touched (before 0126 it does not exist).
   */
  approvedLines?: unknown[]
  reapprove?: boolean
}

export type SetFinanceBillingRecordExportedInput = {
  invoiceKey: string
  exportedBy: number
}

export type SetFinanceBillingRecordXeroMatchInput = {
  invoiceKey: string
  xeroInvoiceId: string
  matchedBy: "auto" | "manual"
}

/** Fields a record PATCH can change; each change is one finance_edits row (L4). */
const PATCH_RECORD_AUDIT_FIELDS = [
  "campaign_name",
  "po_number",
  "invoice_date",
  "payment_days",
  "payment_terms",
  "status",
  "notes",
] as const

/** Line item fields recorded on edit (L4). */
const LINE_AUDIT_FIELDS = [
  "item_code",
  "line_type",
  "media_type",
  "description",
  "publisher_name",
  "amount",
  "client_pays_media",
  "sort_order",
  "line_item_id",
  "line_status",
  "received_at",
  "received_amount",
  "note",
  "orphaned",
  "media_plan_version_number",
] as const

/** A line's money and identity, as the old or new value of an add or remove. */
function lineAuditText(row: Record<string, unknown>): string {
  return JSON.stringify({
    item_code: row.item_code ?? null,
    line_item_id: row.line_item_id ?? null,
    media_type: row.media_type ?? null,
    description: row.description ?? null,
    publisher_name: row.publisher_name ?? null,
    amount: row.amount ?? null,
    received_amount: row.received_amount ?? null,
  })
}

function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[]
  if (
    result &&
    typeof result === "object" &&
    Array.isArray((result as { rows?: unknown }).rows)
  ) {
    return (result as { rows: T[] }).rows
  }
  return []
}

function asApiRecord(row: Record<string, unknown>): Record<string, unknown> {
  return mapFinanceBillingRecordFromPostgres(row)
}

function asApiLineItem(row: Record<string, unknown>): Record<string, unknown> {
  return mapFinanceBillingLineItemFromPostgres(row)
}

export function isXeroInvoiceKey(invoiceKey: string): boolean {
  return invoiceKey.startsWith("xero:")
}

function assertAppInvoiceKey(invoiceKey: string): void {
  if (!invoiceKey || isXeroInvoiceKey(invoiceKey)) {
    throw new FinanceBillingWriteError(
      "XERO_KEY_REFUSED",
      "App writes must not touch finance_billing_records rows whose invoice_key starts with xero:."
    )
  }
}

function toTimestamptz(value: string | number | null | undefined): string | null {
  if (value == null || value === "") return null
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Date(value).toISOString()
  }
  const s = String(value).trim()
  return s || null
}

function numOrNull(value: unknown): number | null {
  if (value == null || value === "") return null
  const n = typeof value === "number" ? value : Number(value)
  return Number.isFinite(n) ? n : null
}

type ParentStamp = {
  invoice_key: string
  approved_at: string | null
}

async function loadInvoiceKeyByRecordId(id: number): Promise<string | null> {
  const parent = await loadParentStampByRecordId(id)
  return parent?.invoice_key ?? null
}

async function loadParentStampByRecordId(id: number): Promise<ParentStamp | null> {
  const db = getDb()
  const rows = rowsOf<{ invoice_key: string | null; approved_at: string | null }>(
    await db.execute(sql`
      SELECT invoice_key, approved_at
      FROM finance_billing_records
      WHERE id = ${id}
      LIMIT 1
    `)
  )
  const key = rows[0]?.invoice_key
  if (typeof key !== "string") return null
  return { invoice_key: key, approved_at: rows[0]?.approved_at ?? null }
}

async function loadInvoiceKeyByLineItemId(id: number): Promise<string | null> {
  const parent = await loadParentStampByLineItemId(id)
  return parent?.invoice_key ?? null
}

async function loadParentStampByLineItemId(id: number): Promise<ParentStamp | null> {
  const db = getDb()
  const rows = rowsOf<{ invoice_key: string | null; approved_at: string | null }>(
    await db.execute(sql`
      SELECT r.invoice_key, r.approved_at
      FROM finance_billing_line_items li
      JOIN finance_billing_records r ON r.id = li.finance_billing_records_id
      WHERE li.id = ${id}
      LIMIT 1
    `)
  )
  const key = rows[0]?.invoice_key
  if (typeof key !== "string") return null
  return { invoice_key: key, approved_at: rows[0]?.approved_at ?? null }
}

const PATCH_RECORD_ALLOWED_FIELDS = new Set([
  "notes",
  "po_number",
  "payment_days",
  "payment_terms",
  "status",
  "invoice_date",
  "campaign_name",
])

function assertPatchRecordAllowlist(body: Record<string, unknown>): void {
  const rejected = Object.keys(body).find((key) => !PATCH_RECORD_ALLOWED_FIELDS.has(key))
  if (rejected) {
    throw new FinanceBillingWriteError(
      "FIELD_NOT_ALLOWED",
      `PATCH does not accept field '${rejected}'`,
      rejected
    )
  }
}

function throwApprovedMoneyFrozen(field: string): never {
  throw new FinanceBillingWriteError(
    "APPROVED_FROZEN",
    `Cannot write '${field}' after the parent invoice is approved. Unapprove to amend.`,
    field
  )
}

/**
 * Insert-or-return by invoice_key. Conflict does not overwrite billed/notes
 * (ensure semantics). xero: keys are refused by assertAppInvoiceKey before
 * the INSERT — the no-op DO UPDATE exists so RETURNING still yields the row.
 */
export async function upsertFinanceBillingRecordByInvoiceKey(
  invoiceKey: string,
  values: FinanceBillingRecordSeed,
  executor?: FinanceExecutor
): Promise<Record<string, unknown>> {
  assertAppInvoiceKey(invoiceKey)
  const db = financeDb(executor)
  const total =
    typeof values.initial_total === "number" && Number.isFinite(values.initial_total)
      ? values.initial_total
      : 0
  const rows = rowsOf<Record<string, unknown>>(
    await db.execute(sql`
      INSERT INTO finance_billing_records (
        invoice_key, clients_id, client_name, billing_type, mba_number,
        campaign_name, po_number, billing_month, invoice_date, payment_days,
        payment_terms, status, total, billed, billed_at, billed_by,
        has_pending_edits, source_billing_schedule_id, notes, updated_at,
        billed_amount_cents, billed_lines_hash
      ) VALUES (
        ${invoiceKey},
        ${values.clients_id},
        ${values.client_name},
        ${values.billing_type},
        ${values.mba_number ?? ""},
        ${values.campaign_name ?? ""},
        ${""},
        ${values.billing_month},
        ${null}::date,
        ${values.initial_payment_days ?? 30},
        ${values.initial_payment_terms ?? "Net 30 days"},
        ${values.initial_status ?? "draft"},
        ${total.toFixed(2)},
        false,
        ${null}::timestamptz,
        ${null}::bigint,
        false,
        0,
        ${""},
        now(),
        ${null}::bigint,
        ${null}
      )
      ON CONFLICT (invoice_key) DO UPDATE SET
        updated_at = finance_billing_records.updated_at
      RETURNING *
    `)
  )
  const row = rows[0]
  if (!row) {
    throw new FinanceBillingWriteError(
      "XERO_KEY_REFUSED",
      "Upsert did not return a row (xero: guard or missing invoice_key)."
    )
  }
  return asApiRecord(row)
}

/**
 * Postgres writer for billed-era columns. No production caller. The retired
 * mark-billed route was deleted in B9 (3 Nov 2026). Kept so billed-column
 * echo tests still have a mutate path.
 */
export async function setFinanceBillingRecordBilled(
  input: SetFinanceBillingRecordBilledInput,
  executor?: FinanceExecutor
): Promise<Record<string, unknown>> {
  assertAppInvoiceKey(input.invoiceKey)
  const db = financeDb(executor)
  const billedAt = input.billed ? toTimestamptz(input.billedAt) : null
  const billedBy = input.billed ? input.billedBy : null
  const cents = input.billed ? input.billedAmountCents : null
  const hash = input.billed ? input.billedLinesHash : null
  const rows = rowsOf<Record<string, unknown>>(
    await db.execute(sql`
      UPDATE finance_billing_records SET
        billed = ${input.billed},
        billed_at = ${billedAt}::timestamptz,
        billed_by = ${billedBy},
        billed_amount_cents = ${cents},
        billed_lines_hash = ${hash},
        updated_at = now()
      WHERE invoice_key = ${input.invoiceKey}
        AND invoice_key NOT LIKE 'xero:%'
      RETURNING *
    `)
  )
  const row = rows[0]
  if (!row) {
    throw new FinanceBillingWriteError(
      "NOT_FOUND",
      `finance_billing_records invoice_key=${input.invoiceKey} not found`
    )
  }
  return asApiRecord(row)
}

export async function setFinanceBillingRecordNotes(
  input: SetFinanceBillingRecordNotesInput,
  executor?: FinanceExecutor
): Promise<Record<string, unknown>> {
  assertAppInvoiceKey(input.invoiceKey)
  const db = financeDb(executor)
  const rows = rowsOf<Record<string, unknown>>(
    await db.execute(sql`
      UPDATE finance_billing_records SET
        notes = ${input.notes},
        updated_at = now()
      WHERE invoice_key = ${input.invoiceKey}
        AND invoice_key NOT LIKE 'xero:%'
      RETURNING *
    `)
  )
  const row = rows[0]
  if (!row) {
    throw new FinanceBillingWriteError(
      "NOT_FOUND",
      `finance_billing_records invoice_key=${input.invoiceKey} not found`
    )
  }
  return asApiRecord(row)
}

function stampFromRow(row: {
  approved_at: string | null
  approved_amount_cents: unknown
  exported_at: string | null
}): FinanceBillingKeyStamp {
  const centsRaw = row.approved_amount_cents
  const cents =
    centsRaw == null || centsRaw === "" ? null : Number(centsRaw)
  return {
    approved_at: row.approved_at,
    approved_amount_cents: cents != null && Number.isFinite(cents) ? cents : null,
    exported_at: row.exported_at,
  }
}

async function loadApprovalExportStamps(
  invoiceKey: string,
  executor?: FinanceExecutor
): Promise<FinanceBillingKeyStamp | null> {
  const db = financeDb(executor)
  const rows = rowsOf<{
    approved_at: string | null
    approved_amount_cents: unknown
    exported_at: string | null
  }>(
    await db.execute(sql`
      SELECT approved_at, approved_amount_cents, exported_at
      FROM finance_billing_records
      WHERE invoice_key = ${invoiceKey}
        AND invoice_key NOT LIKE 'xero:%'
      LIMIT 1
    `)
  )
  const row = rows[0]
  return row ? stampFromRow(row) : null
}

export async function loadFinanceBillingKeyStamps(
  invoiceKeys: string[],
  executor?: FinanceExecutor
): Promise<Map<string, FinanceBillingKeyStamp>> {
  const out = new Map<string, FinanceBillingKeyStamp>()
  if (invoiceKeys.length === 0) return out
  const db = financeDb(executor)
  const rows = rowsOf<{
    invoice_key: string
    approved_at: string | null
    approved_amount_cents: unknown
    exported_at: string | null
  }>(
    await db.execute(sql`
      SELECT invoice_key, approved_at, approved_amount_cents, exported_at
      FROM finance_billing_records
      WHERE invoice_key = ANY(ARRAY[${sql.join(
        invoiceKeys.map((k) => sql`${k}`),
        sql`, `
      )}])
        AND invoice_key NOT LIKE 'xero:%'
    `)
  )
  for (const row of rows) {
    out.set(String(row.invoice_key), stampFromRow(row))
  }
  return out
}

export async function setFinanceBillingRecordApproved(
  input: SetFinanceBillingRecordApprovedInput,
  executor?: FinanceExecutor
): Promise<SetFinanceBillingApprovalResult> {
  assertAppInvoiceKey(input.invoiceKey)
  const prior = await loadApprovalExportStamps(input.invoiceKey, executor)
  const db = financeDb(executor)
  const reapprove = input.reapprove === true
  const rows = rowsOf<Record<string, unknown>>(
    await db.execute(sql`
      UPDATE finance_billing_records SET
        approved_at = now(),
        approved_by = ${input.approvedBy},
        approved_by_name = ${input.approvedByName},
        approved_amount_cents = ${input.approvedAmountCents},
        approved_lines_hash = ${input.approvedLinesHash},
        ${input.approvedLines ? sql`approved_lines = ${JSON.stringify(input.approvedLines)}::jsonb,` : sql``}
        updated_at = now()
      WHERE invoice_key = ${input.invoiceKey}
        AND invoice_key NOT LIKE 'xero:%'
        AND exported_at IS NULL
        AND (${reapprove} OR approved_at IS NULL)
      RETURNING *
    `)
  )
  const row = rows[0]
  if (!row) {
    if (!prior) {
      throw new FinanceBillingWriteError(
        "NOT_FOUND",
        `finance_billing_records invoice_key=${input.invoiceKey} not found`
      )
    }
    if (prior.exported_at) {
      throw new FinanceBillingWriteError(
        "ALREADY_EXPORTED",
        "This invoice has been sent to finance. Un-mark sent before re-approving."
      )
    }
    throw new FinanceBillingWriteError(
      "ALREADY_APPROVED",
      "Already approved. Pass reapprove: true to overwrite the snapshot."
    )
  }
  return {
    record: asApiRecord(row),
    priorApprovedAt: prior?.approved_at != null ? String(prior.approved_at) : null,
    priorApprovedAmountCents: prior?.approved_amount_cents ?? null,
  }
}

export async function clearFinanceBillingRecordApproval(
  invoiceKey: string,
  executor?: FinanceExecutor
): Promise<ClearFinanceBillingApprovalResult> {
  assertAppInvoiceKey(invoiceKey)
  const prior = await loadApprovalExportStamps(invoiceKey, executor)
  const db = financeDb(executor)
  const rows = rowsOf<Record<string, unknown>>(
    await db.execute(sql`
      UPDATE finance_billing_records SET
        approved_at = NULL,
        approved_by = NULL,
        approved_by_name = NULL,
        approved_amount_cents = NULL,
        approved_lines_hash = NULL,
        updated_at = now()
      WHERE invoice_key = ${invoiceKey}
        AND invoice_key NOT LIKE 'xero:%'
        AND exported_at IS NULL
      RETURNING *
    `)
  )
  const row = rows[0]
  if (!row) {
    if (!prior) {
      throw new FinanceBillingWriteError(
        "NOT_FOUND",
        `finance_billing_records invoice_key=${invoiceKey} not found`
      )
    }
    if (prior.exported_at) {
      throw new FinanceBillingWriteError(
        "ALREADY_EXPORTED",
        "This invoice has been exported. Amend the schedule and re-approve instead of unapproving."
      )
    }
    throw new FinanceBillingWriteError(
      "NOT_FOUND",
      `finance_billing_records invoice_key=${invoiceKey} not found`
    )
  }
  return {
    record: asApiRecord(row),
    priorApprovedAt: prior?.approved_at != null ? String(prior.approved_at) : null,
  }
}

export async function setFinanceBillingRecordExported(
  input: SetFinanceBillingRecordExportedInput,
  executor?: FinanceExecutor
): Promise<Record<string, unknown>> {
  assertAppInvoiceKey(input.invoiceKey)
  const db = financeDb(executor)
  const rows = rowsOf<Record<string, unknown>>(
    await db.execute(sql`
      UPDATE finance_billing_records SET
        exported_at = now(),
        exported_by = ${input.exportedBy},
        updated_at = now()
      WHERE invoice_key = ${input.invoiceKey}
        AND invoice_key NOT LIKE 'xero:%'
        AND approved_at IS NOT NULL
      RETURNING *
    `)
  )
  const row = rows[0]
  if (!row) {
    const existing = await loadApprovalExportStamps(input.invoiceKey, executor)
    if (!existing) {
      throw new FinanceBillingWriteError(
        "NOT_FOUND",
        `finance_billing_records invoice_key=${input.invoiceKey} not found`
      )
    }
    if (!existing.approved_at) {
      throw new FinanceBillingWriteError(
        "NOT_APPROVED",
        `finance_billing_records invoice_key=${input.invoiceKey} is not approved`
      )
    }
    throw new FinanceBillingWriteError(
      "NOT_FOUND",
      `finance_billing_records invoice_key=${input.invoiceKey} not found`
    )
  }
  return asApiRecord(row)
}

/**
 * Stamp exported_at, exported_by, and export_blob_path together.
 * Already-exported rows are left alone (zero rows, not an error).
 */
export async function stampFinanceBillingRecordSentToAccounts(
  input: { invoiceKey: string; exportedBy: number; exportBlobPath: string },
  executor?: FinanceExecutor
): Promise<{ id: number; exportedAt: string } | null> {
  assertAppInvoiceKey(input.invoiceKey)
  const db = financeDb(executor)
  const rows = rowsOf<{ id: number; exported_at: string }>(
    await db.execute(sql`
      UPDATE finance_billing_records SET
        exported_at = now(),
        exported_by = ${input.exportedBy},
        export_blob_path = ${input.exportBlobPath},
        updated_at = now()
      WHERE invoice_key = ${input.invoiceKey}
        AND invoice_key NOT LIKE 'xero:%'
        AND approved_at IS NOT NULL
        AND exported_at IS NULL
      RETURNING id, exported_at
    `)
  )
  const row = rows[0]
  if (!row) return null
  return { id: Number(row.id), exportedAt: String(row.exported_at) }
}

/**
 * Stamp exported_at on approved keys only. Unapproved and missing keys are
 * skipped (counted), not a batch failure. Genuine write failures still throw.
 */
export async function stampExportedKeysSkippingUnapproved(
  invoiceKeys: string[],
  exportedBy: number,
  executor?: FinanceExecutor
): Promise<StampExportedResult> {
  const stamped: Array<{ invoiceKey: string; record: Record<string, unknown> }> = []
  const skipped: StampExportedSkip[] = []
  for (const invoiceKey of invoiceKeys) {
    try {
      const record = await setFinanceBillingRecordExported(
        { invoiceKey, exportedBy },
        executor
      )
      stamped.push({ invoiceKey, record })
    } catch (error: unknown) {
      if (error instanceof FinanceBillingWriteError && error.code === "NOT_APPROVED") {
        skipped.push({ invoiceKey, reason: "not_approved" })
        continue
      }
      if (error instanceof FinanceBillingWriteError && error.code === "NOT_FOUND") {
        skipped.push({ invoiceKey, reason: "not_found" })
        continue
      }
      throw error
    }
  }
  return { stamped, skipped }
}

/**
 * Clear exported_at / exported_by only. Never touches approved_*.
 */
export async function clearFinanceBillingRecordExported(
  invoiceKey: string,
  executor?: FinanceExecutor
): Promise<ClearFinanceBillingExportedResult> {
  assertAppInvoiceKey(invoiceKey)
  const prior = await loadApprovalExportStamps(invoiceKey, executor)
  const db = financeDb(executor)
  const rows = rowsOf<Record<string, unknown>>(
    await db.execute(sql`
      UPDATE finance_billing_records SET
        exported_at = NULL,
        exported_by = NULL,
        updated_at = now()
      WHERE invoice_key = ${invoiceKey}
        AND invoice_key NOT LIKE 'xero:%'
        AND exported_at IS NOT NULL
      RETURNING *
    `)
  )
  const row = rows[0]
  if (!row) {
    if (!prior) {
      throw new FinanceBillingWriteError(
        "NOT_FOUND",
        `finance_billing_records invoice_key=${invoiceKey} not found`
      )
    }
    throw new FinanceBillingWriteError(
      "NOT_EXPORTED",
      `finance_billing_records invoice_key=${invoiceKey} is not marked sent to finance`
    )
  }
  return {
    record: asApiRecord(row),
    priorExportedAt: prior?.exported_at != null ? String(prior.exported_at) : null,
  }
}

/**
 * Stamp `matched_xero_invoice_id` on an app billing record.
 * Never writes `xero:` keys. Never touches the approval snapshot.
 */
export type XeroMatchWriteResult = {
  record: Record<string, unknown>
  unchanged: boolean
  skipped: boolean
}

export async function setFinanceBillingRecordXeroMatch(
  input: SetFinanceBillingRecordXeroMatchInput,
  executor?: FinanceExecutor
): Promise<XeroMatchWriteResult> {
  assertAppInvoiceKey(input.invoiceKey)
  const xeroInvoiceId = input.xeroInvoiceId.trim()
  if (!xeroInvoiceId) {
    throw new FinanceBillingWriteError("BAD_REQUEST", "xero_invoice_id is required.")
  }
  if (input.matchedBy !== "auto" && input.matchedBy !== "manual") {
    throw new FinanceBillingWriteError("BAD_REQUEST", "matched_by must be auto or manual.")
  }
  const db = financeDb(executor)
  const skipManual = input.matchedBy === "auto"
  const rows = rowsOf<Record<string, unknown>>(
    await db.execute(sql`
      UPDATE finance_billing_records SET
        matched_xero_invoice_id = ${xeroInvoiceId},
        matched_at = now(),
        matched_by = ${input.matchedBy},
        updated_at = now()
      WHERE invoice_key = ${input.invoiceKey}
        AND invoice_key NOT LIKE 'xero:%'
        AND matched_xero_invoice_id IS DISTINCT FROM ${xeroInvoiceId}
        AND (
          ${skipManual} = false
          OR matched_by IS NULL
          OR btrim(matched_by) = ''
          OR matched_by = 'auto'
        )
      RETURNING *
    `)
  )
  const row = rows[0]
  if (row) return { record: asApiRecord(row), unchanged: false, skipped: false }

  const existing = rowsOf<Record<string, unknown>>(
    await db.execute(sql`
      SELECT *
      FROM finance_billing_records
      WHERE invoice_key = ${input.invoiceKey}
        AND invoice_key NOT LIKE 'xero:%'
    `)
  )[0]
  if (!existing) {
    throw new FinanceBillingWriteError(
      "NOT_FOUND",
      `finance_billing_records invoice_key=${input.invoiceKey} not found`
    )
  }
  const existingId = String(existing.matched_xero_invoice_id ?? "").trim()
  if (existingId === xeroInvoiceId) {
    return { record: asApiRecord(existing), unchanged: true, skipped: false }
  }
  // Auto cannot overwrite a manual match (or a different invoice the
  // skipManual predicate left in place). That is a skip, not a missing row.
  if (skipManual) {
    return { record: asApiRecord(existing), unchanged: false, skipped: true }
  }
  throw new FinanceBillingWriteError(
    "BAD_REQUEST",
    `finance_billing_records invoice_key=${input.invoiceKey} did not update`
  )
}

export async function applyXeroAmountResolution(
  input: {
    invoiceKey: string
    xeroInvoiceId: string
    resolution: "adopted" | "disputed"
    subTotalCents: number
    expectedSource: string | null
    editedByName: string
  },
  executor?: FinanceExecutor,
): Promise<Record<string, unknown>> {
  assertAppInvoiceKey(input.invoiceKey)
  const xeroInvoiceId = input.xeroInvoiceId.trim()
  if (!xeroInvoiceId) {
    throw new FinanceBillingWriteError("BAD_REQUEST", "xero_invoice_id is required.")
  }
  if (input.resolution !== "adopted" && input.resolution !== "disputed") {
    throw new FinanceBillingWriteError("BAD_REQUEST", "resolution must be adopted or disputed.")
  }
  const db = financeDb(executor)
  const prior = rowsOf<Record<string, unknown>>(
    await db.execute(sql`
      SELECT id, approved_amount_cents, xero_match_resolution
      FROM finance_billing_records
      WHERE invoice_key = ${input.invoiceKey}
        AND invoice_key NOT LIKE 'xero:%'
    `),
  )[0]
  if (!prior) {
    throw new FinanceBillingWriteError(
      "NOT_FOUND",
      `finance_billing_records invoice_key=${input.invoiceKey} not found`,
    )
  }
  const adopt = input.resolution === "adopted"
  const rows = rowsOf<Record<string, unknown>>(
    await db.execute(sql`
      UPDATE finance_billing_records SET
        matched_xero_invoice_id = ${xeroInvoiceId},
        matched_at = now(),
        matched_by = 'manual',
        xero_match_resolution = ${input.resolution},
        xero_expected_source = COALESCE(${input.expectedSource}, xero_expected_source),
        approved_amount_cents = CASE
          WHEN ${adopt} THEN ${input.subTotalCents}
          ELSE approved_amount_cents
        END,
        updated_at = now()
      WHERE invoice_key = ${input.invoiceKey}
        AND invoice_key NOT LIKE 'xero:%'
      RETURNING *
    `),
  )
  const row = rows[0]
  if (!row) {
    throw new FinanceBillingWriteError(
      "BAD_REQUEST",
      `finance_billing_records invoice_key=${input.invoiceKey} did not update`,
    )
  }
  const recordId = Number(prior.id)
  if (adopt) {
    await db.execute(sql`
      INSERT INTO finance_edits (
        finance_billing_records_id, edit_type, field_name, old_value, new_value,
        edit_status, record_type, edited_by_name
      ) VALUES (
        ${recordId}, 'xero_match', 'approved_amount_cents',
        ${prior.approved_amount_cents == null ? null : String(prior.approved_amount_cents)},
        ${String(input.subTotalCents)},
        'published', 'billing_record', ${input.editedByName}
      )
    `)
  } else {
    await db.execute(sql`
      INSERT INTO finance_edits (
        finance_billing_records_id, edit_type, field_name, old_value, new_value,
        edit_status, record_type, edited_by_name
      ) VALUES (
        ${recordId}, 'xero_match', 'xero_match_resolution',
        ${prior.xero_match_resolution == null ? null : String(prior.xero_match_resolution)},
        'disputed',
        'published', 'billing_record', ${input.editedByName}
      )
    `)
  }
  return asApiRecord(row)
}

/** The `finance_edits.new_value` of a Mark explained: the gap it covered, then the note. */
export function explainedEditValue(gapCents: number, note: string): string {
  return `explained at gap ${gapCents}: ${note}`
}

/** The gap a Mark explained covered, or null for any other edit text. */
export function explainedGapOf(newValue: string | null | undefined): number | null {
  const hit = /^explained at gap (-?\d+):/.exec(newValue ?? "")
  return hit ? Number(hit[1]) : null
}

/**
 * Mark explained (Q878): a person says why a campaign month's gap is fine. Each
 * record gets resolution `explained` (its invoice link and `matched_by` are
 * kept; the nightly run leaves an explained record alone), plus a
 * `finance_edits` row holding the gap at that moment and the note
 * (`explained at gap <cents>: <note>`). The month counts as explained only
 * while its gap stays within $1 of that figure. Amounts never change.
 */
export async function markXeroCheckExplained(
  input: { invoiceKeys: string[]; note: string; gapCents: number; editedByName: string },
  executor?: FinanceExecutor,
): Promise<number> {
  const note = input.note.trim()
  if (!note) throw new FinanceBillingWriteError("BAD_REQUEST", "Write a short note on why the gap is fine.")
  if (note.length > 500) throw new FinanceBillingWriteError("BAD_REQUEST", "Keep the note under 500 characters.")
  const keys = [...new Set(input.invoiceKeys.map((k) => k.trim()).filter(Boolean))]
  if (keys.length === 0) throw new FinanceBillingWriteError("BAD_REQUEST", "invoice_keys is required.")
  if (!Number.isSafeInteger(input.gapCents)) throw new FinanceBillingWriteError("BAD_REQUEST", "gap_cents must be whole cents.")
  for (const key of keys) assertAppInvoiceKey(key)
  const db = financeDb(executor)
  const list = sql.join(keys.map((k) => sql`${k}`), sql`, `)
  const found = rowsOf<{ n: number | string }>(
    await db.execute(sql`
      SELECT count(*) AS n FROM finance_billing_records
      WHERE invoice_key IN (${list}) AND invoice_key NOT LIKE 'xero:%'
    `),
  )[0]
  if (Number(found?.n ?? 0) !== keys.length) {
    throw new FinanceBillingWriteError("NOT_FOUND", "One or more billing records were not found. Reload the page and try again.")
  }
  // One statement, so every record and its audit row change together or not at all.
  const rows = rowsOf<{ id: unknown }>(
    await db.execute(sql`
      WITH prior AS (
        SELECT id, xero_match_resolution FROM finance_billing_records
        WHERE invoice_key IN (${list}) AND invoice_key NOT LIKE 'xero:%'
      ), upd AS (
        UPDATE finance_billing_records r SET
          xero_match_resolution = 'explained',
          updated_at = now()
        FROM prior WHERE r.id = prior.id
        RETURNING r.id
      )
      INSERT INTO finance_edits (
        finance_billing_records_id, edit_type, field_name, old_value, new_value,
        edit_status, record_type, edited_by_name
      )
      SELECT prior.id, 'xero_match', 'xero_match_resolution', prior.xero_match_resolution,
             ${explainedEditValue(input.gapCents, note)}, 'published', 'billing_record', ${input.editedByName}
      FROM prior JOIN upd ON upd.id = prior.id
      RETURNING finance_billing_records_id AS id
    `),
  )
  return rows.length
}

export async function materialiseAndApproveFinanceBillingRecord(
  input: {
    invoiceKey: string
    seed: FinanceBillingRecordSeed
    approvedBy: number
    approvedByName: string
    approvedAmountCents: number
    approvedLinesHash: string
    approvedLines?: unknown[]
    reapprove?: boolean
  },
  executor?: FinanceExecutor
): Promise<SetFinanceBillingApprovalResult> {
  const run = async (tx: FinanceExecutor) => {
    await upsertFinanceBillingRecordByInvoiceKey(input.invoiceKey, input.seed, tx)
    return setFinanceBillingRecordApproved(
      {
        invoiceKey: input.invoiceKey,
        approvedBy: input.approvedBy,
        approvedByName: input.approvedByName,
        approvedAmountCents: input.approvedAmountCents,
        approvedLinesHash: input.approvedLinesHash,
        approvedLines: input.approvedLines,
        reapprove: input.reapprove,
      },
      tx
    )
  }
  if (executor) return run(executor)
  return getDb().transaction(async (tx) => run(tx))
}

export async function patchFinanceBillingRecordById(
  id: number,
  body: Record<string, unknown>,
  editor: string
): Promise<Record<string, unknown>> {
  if (!Number.isFinite(id) || id <= 0) {
    throw new FinanceBillingWriteError("BAD_REQUEST", "id must be a positive number")
  }
  assertPatchRecordAllowlist(body)
  const existingKey = await loadInvoiceKeyByRecordId(id)
  if (existingKey == null) {
    throw new FinanceBillingWriteError("NOT_FOUND", `finance_billing_records id=${id} not found`)
  }
  assertAppInvoiceKey(existingKey)

  // L4: the change and its finance_edits rows commit together or not at all.
  const row = await getDb().transaction(async (tx) => {
    const before = rowsOf<Record<string, unknown>>(
      await tx.execute(sql`SELECT * FROM finance_billing_records WHERE id = ${id} FOR UPDATE`)
    )[0]
    const rows = rowsOf<Record<string, unknown>>(
    await tx.execute(sql`
      UPDATE finance_billing_records SET
        campaign_name = COALESCE(${"campaign_name" in body ? String(body.campaign_name ?? "") : null}, campaign_name),
        po_number = COALESCE(${"po_number" in body ? String(body.po_number ?? "") : null}, po_number),
        invoice_date = COALESCE(${"invoice_date" in body ? (body.invoice_date as string | null) : null}::date, invoice_date),
        payment_days = COALESCE(${"payment_days" in body ? numOrNull(body.payment_days) : null}::bigint, payment_days),
        payment_terms = COALESCE(${"payment_terms" in body ? String(body.payment_terms ?? "") : null}, payment_terms),
        status = COALESCE(${"status" in body ? String(body.status ?? "") : null}, status),
        notes = COALESCE(${"notes" in body ? String(body.notes ?? "") : null}, notes),
        updated_at = now()
      WHERE id = ${id}
        AND invoice_key NOT LIKE 'xero:%'
      RETURNING *
    `)
    )
    const after = rows[0]
    if (after && before) {
      await writeMoneyChangeEdits(
        fieldChanges(before, after, PATCH_RECORD_AUDIT_FIELDS, { finance_billing_records_id: id }),
        editor,
        "billing_record",
        tx
      )
    }
    return after
  })
  if (!row) {
    throw new FinanceBillingWriteError(
      "XERO_KEY_REFUSED",
      `Refused to patch finance_billing_records id=${id}`
    )
  }
  return asApiRecord(row)
}

export async function createFinanceBillingLineItem(
  body: Record<string, unknown>,
  editor: string
): Promise<Record<string, unknown>> {
  const parentId = numOrNull(body.finance_billing_records_id)
  if (parentId == null || parentId <= 0) {
    throw new FinanceBillingWriteError(
      "BAD_REQUEST",
      "finance_billing_records_id is required"
    )
  }
  const parent = await loadParentStampByRecordId(parentId)
  if (parent == null) {
    throw new FinanceBillingWriteError(
      "NOT_FOUND",
      `finance_billing_records id=${parentId} not found`
    )
  }
  assertAppInvoiceKey(parent.invoice_key)
  if (parent.approved_at) {
    throwApprovedMoneyFrozen("amount" in body ? "amount" : "received_amount")
  }

  const row = await getDb().transaction(async (tx) => {
    const rows = rowsOf<Record<string, unknown>>(
    await tx.execute(sql`
      INSERT INTO finance_billing_line_items (
        finance_billing_records_id, item_code, line_type, media_type,
        description, publisher_name, amount, client_pays_media, sort_order,
        updated_at, line_item_id, line_status, received_at, received_amount,
        note, orphaned, media_plan_version_number
      )
      SELECT
        ${parentId},
        ${String(body.item_code ?? "")},
        ${String(body.line_type ?? "media")},
        ${body.media_type == null ? null : String(body.media_type)},
        ${body.description == null ? null : String(body.description)},
        ${body.publisher_name == null ? null : String(body.publisher_name)},
        ${numOrNull(body.amount) ?? 0},
        ${Boolean(body.client_pays_media)},
        ${numOrNull(body.sort_order) ?? 0},
        now(),
        ${body.line_item_id == null ? null : String(body.line_item_id)},
        ${body.line_status == null ? null : String(body.line_status)},
        ${toTimestamptz(body.received_at as string | number | null)}::timestamptz,
        ${numOrNull(body.received_amount)},
        ${body.note == null ? null : String(body.note)},
        ${body.orphaned == null ? null : Boolean(body.orphaned)},
        ${numOrNull(body.media_plan_version_number)}
      FROM finance_billing_records
      WHERE id = ${parentId}
        AND invoice_key NOT LIKE 'xero:%'
        AND approved_at IS NULL
      RETURNING *
    `)
    )
    const inserted = rows[0]
    if (inserted) {
      await writeMoneyChangeEdits(
        [
          {
            finance_billing_records_id: parentId,
            finance_billing_line_items_id: Number(inserted.id),
            edit_type: "line_add",
            field_name: "line_item",
            old_value: null,
            new_value: lineAuditText(inserted),
          },
        ],
        editor,
        "billing_line",
        tx
      )
    }
    return inserted
  })
  if (!row) {
    const retry = await loadParentStampByRecordId(parentId)
    if (retry?.approved_at) throwApprovedMoneyFrozen("amount")
    throw new FinanceBillingWriteError("BAD_REQUEST", "line item insert returned no row")
  }
  return asApiLineItem(row)
}

export async function patchFinanceBillingLineItemById(
  id: number,
  body: Record<string, unknown>,
  editor: string
): Promise<Record<string, unknown>> {
  if (!Number.isFinite(id) || id <= 0) {
    throw new FinanceBillingWriteError("BAD_REQUEST", "id must be a positive number")
  }
  const parent = await loadParentStampByLineItemId(id)
  if (parent == null) {
    throw new FinanceBillingWriteError("NOT_FOUND", `finance_billing_line_items id=${id} not found`)
  }
  assertAppInvoiceKey(parent.invoice_key)
  const moneyField =
    "amount" in body ? "amount" : "received_amount" in body ? "received_amount" : null
  if (moneyField && parent.approved_at) {
    throwApprovedMoneyFrozen(moneyField)
  }

  const freezeMoney = moneyField != null
  const row = await getDb().transaction(async (tx) => {
    const before = rowsOf<Record<string, unknown>>(
      await tx.execute(sql`SELECT * FROM finance_billing_line_items WHERE id = ${id} FOR UPDATE`)
    )[0]
    const rows = rowsOf<Record<string, unknown>>(
    await tx.execute(sql`
      UPDATE finance_billing_line_items AS li SET
        item_code = COALESCE(${"item_code" in body ? String(body.item_code ?? "") : null}, li.item_code),
        line_type = COALESCE(${"line_type" in body ? String(body.line_type ?? "") : null}, li.line_type),
        media_type = COALESCE(${"media_type" in body ? (body.media_type as string | null) : null}, li.media_type),
        description = COALESCE(${"description" in body ? (body.description as string | null) : null}, li.description),
        publisher_name = COALESCE(${"publisher_name" in body ? (body.publisher_name as string | null) : null}, li.publisher_name),
        amount = COALESCE(${"amount" in body ? numOrNull(body.amount) : null}, li.amount),
        client_pays_media = COALESCE(${"client_pays_media" in body ? Boolean(body.client_pays_media) : null}::boolean, li.client_pays_media),
        sort_order = COALESCE(${"sort_order" in body ? numOrNull(body.sort_order) : null}::bigint, li.sort_order),
        line_item_id = COALESCE(${"line_item_id" in body ? (body.line_item_id as string | null) : null}, li.line_item_id),
        line_status = COALESCE(${"line_status" in body ? (body.line_status as string | null) : null}, li.line_status),
        received_at = COALESCE(${"received_at" in body ? toTimestamptz(body.received_at as string | number | null) : null}::timestamptz, li.received_at),
        received_amount = COALESCE(${"received_amount" in body ? numOrNull(body.received_amount) : null}, li.received_amount),
        note = COALESCE(${"note" in body ? (body.note as string | null) : null}, li.note),
        orphaned = COALESCE(${"orphaned" in body ? Boolean(body.orphaned) : null}::boolean, li.orphaned),
        media_plan_version_number = COALESCE(${"media_plan_version_number" in body ? numOrNull(body.media_plan_version_number) : null}::bigint, li.media_plan_version_number),
        updated_at = now()
      FROM finance_billing_records AS r
      WHERE li.id = ${id}
        AND r.id = li.finance_billing_records_id
        AND r.invoice_key NOT LIKE 'xero:%'
        AND (${freezeMoney} = false OR r.approved_at IS NULL)
      RETURNING li.*
    `)
    )
    const after = rows[0]
    if (after && before) {
      await writeMoneyChangeEdits(
        fieldChanges(before, after, LINE_AUDIT_FIELDS, {
          finance_billing_records_id: Number(after.finance_billing_records_id),
          finance_billing_line_items_id: id,
        }),
        editor,
        "billing_line",
        tx
      )
    }
    return after
  })
  if (!row) {
    const retry = await loadParentStampByLineItemId(id)
    if (retry?.approved_at && moneyField) throwApprovedMoneyFrozen(moneyField)
    throw new FinanceBillingWriteError("NOT_FOUND", `finance_billing_line_items id=${id} not found`)
  }
  return asApiLineItem(row)
}

export async function deleteFinanceBillingLineItemById(id: number, editor: string): Promise<void> {
  if (!Number.isFinite(id) || id <= 0) {
    throw new FinanceBillingWriteError("BAD_REQUEST", "id must be a positive number")
  }
  const parentKey = await loadInvoiceKeyByLineItemId(id)
  if (parentKey == null) {
    throw new FinanceBillingWriteError("NOT_FOUND", `finance_billing_line_items id=${id} not found`)
  }
  assertAppInvoiceKey(parentKey)
  const rows = await getDb().transaction(async (tx) => {
    const deleted = rowsOf<Record<string, unknown>>(
    await tx.execute(sql`
      DELETE FROM finance_billing_line_items AS li
      USING finance_billing_records AS r
      WHERE li.id = ${id}
        AND r.id = li.finance_billing_records_id
        AND r.invoice_key NOT LIKE 'xero:%'
        AND r.approved_at IS NULL
      RETURNING li.*
    `)
    )
    const gone = deleted[0]
    if (gone) {
      await writeMoneyChangeEdits(
        [
          {
            finance_billing_records_id: Number(gone.finance_billing_records_id),
            finance_billing_line_items_id: id,
            edit_type: "line_remove",
            field_name: "line_item",
            old_value: lineAuditText(gone),
            new_value: null,
          },
        ],
        editor,
        "billing_line",
        tx
      )
    }
    return deleted
  })
  if (rows.length > 0) return
  const retry = await loadParentStampByLineItemId(id)
  if (retry?.approved_at) throwApprovedMoneyFrozen("amount")
  throw new FinanceBillingWriteError("NOT_FOUND", `finance_billing_line_items id=${id} not found`)
}

function optionalBigint(value: unknown): number | null {
  if (value == null || value === "") return null
  const n = typeof value === "number" ? value : Number(value)
  return Number.isFinite(n) ? n : null
}

function editText(value: unknown): string | null {
  if (value == null) return null
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return JSON.stringify(value)
}

/** Insert one `finance_edits` row. `edited_by` is the bigint column; names stay in `edited_by_name`. */
export async function insertFinanceEdit(
  input: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const db = getDb()
  const [row] = await db
    .insert(schema.financeEdits)
    .values({
      financeBillingRecordsId: optionalBigint(input.finance_billing_records_id),
      financeBillingLineItemsId: optionalBigint(input.finance_billing_line_items_id),
      editType: editText(input.edit_type),
      fieldName: editText(input.field_name),
      oldValue: editText(input.old_value),
      newValue: editText(input.new_value),
      editStatus: editText(input.edit_status),
      editedBy: optionalBigint(input.edited_by),
      editedByName: editText(input.edited_by_name),
      recordType: editText(input.record_type),
    })
    .returning()
  return mapFinanceEditFromPostgres(row as unknown as Record<string, unknown>)
}

/** Insert one `finance_saved_views` row. `name` is stored as `view_name`. */
export async function insertFinanceSavedView(
  input: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const name = editText(input.name) ?? editText(input.view_name)
  const filters =
    input.report != null && input.filters && typeof input.filters === "object" && !Array.isArray(input.filters)
      ? { ...(input.filters as Record<string, unknown>), report: input.report }
      : (input.filters ?? null)
  const db = getDb()
  const [row] = await db
    .insert(schema.financeSavedViews)
    .values({
      viewName: name,
      filters,
      userId: optionalBigint(input.user_id ?? input.user),
      isDefault: input.is_default === true ? true : input.is_default === false ? false : null,
    })
    .returning()
  return {
    id: row.id,
    name: row.viewName,
    filters: row.filters,
    is_default: row.isDefault,
  }
}
