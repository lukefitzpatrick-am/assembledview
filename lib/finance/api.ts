import { apiFailureFromBody, failureText } from "@/lib/http/readApiError"
import { parseXanoListPayload } from "@/lib/api/xano"
import { expandMonthRange } from "@/lib/finance/monthRange"
import type { ApproveKeyError } from "@/lib/finance/resolveApproveGrains"
import type {
  BillingLineItem,
  BillingRecord,
  BillingType,
  FinanceFilters,
} from "@/lib/types/financeBilling"

export type FinanceBillingQuery = {
  billing_month: string
  clients_id?: string
  publishers_id?: string
  /** When `false`, request sets `include_drafts=0`. Omit or `true` leaves drafts inclusion to API default. */
  include_drafts?: boolean
  billing_type?: string
  status?: string
  search?: string
}

function filtersToReceivableBillingParams(
  filters: FinanceFilters,
  allowedTypes: BillingType[]
): Omit<FinanceBillingQuery, "billing_month"> {
  const params: Omit<FinanceBillingQuery, "billing_month"> = {}
  if (filters.selectedClients.length) params.clients_id = filters.selectedClients.join(",")
  if (filters.selectedPublishers.length) params.publishers_id = filters.selectedPublishers.join(",")
  if (filters.includeDrafts === false) params.include_drafts = false
  if (filters.billingTypes.length) {
    const allowed = new Set(allowedTypes)
    const intersection = filters.billingTypes.filter((t) => allowed.has(t))
    if (intersection.length) params.billing_type = intersection.join(",")
  }
  if (filters.statuses.length) params.status = filters.statuses.join(",")
  const q = filters.searchQuery.trim()
  if (q) params.search = q
  return params
}

function recordsFromPayload(payload: { records?: BillingRecord[] } | BillingRecord[]): BillingRecord[] {
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload.records)) return payload.records
  return parseXanoListPayload(payload) as BillingRecord[]
}

/**
 * Thrown for non-OK fetch responses. `message` is the server's plain words with its reference
 * (Q858-869), never a bare status; `status` holds the status.
 */
export class FinanceHttpError extends Error {
  readonly status: number
  readonly requestUrl: string
  readonly field?: string

  constructor(status: number, detail: string, requestUrl: string, field?: string) {
    super(detail)
    this.name = "FinanceHttpError"
    this.status = status
    this.requestUrl = requestUrl
    this.field = field
  }
}

function absoluteRequestUrl(pathOrUrl: string): string {
  if (typeof window === "undefined") return pathOrUrl
  try {
    return new URL(pathOrUrl, window.location.href).href
  } catch {
    return pathOrUrl
  }
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === "AbortError") ||
    (err instanceof Error && err.name === "AbortError")
  )
}

function monthLabelFromIso(monthIso: string): string {
  const monthDate = new Date(`${monthIso}-01T00:00:00`)
  return monthDate.toLocaleString("en-AU", { month: "long", year: "numeric" })
}

/**
 * True when `months` is exactly the inclusive ascending expansion of its own
 * first..last — the only shape the server's `from`/`to` multi-month path can
 * represent. Non-contiguous lists fall back to per-month requests.
 */
function isContiguousAscendingMonths(months: string[]): boolean {
  if (months.length < 2) return false
  const expanded = expandMonthRange({ from: months[0]!, to: months[months.length - 1]! })
  if (expanded.length !== months.length) return false
  return expanded.every((m, i) => m === months[i])
}

type MultiMonthPayload = {
  records?: BillingRecord[]
  failed_months?: Array<{ month: string; error: string }>
}

function multiMonthQuery(
  months: string[],
  params: Omit<FinanceBillingQuery, "billing_month">
): string {
  const sp = new URLSearchParams()
  sp.set("from", months[0]!)
  sp.set("to", months[months.length - 1]!)
  if (params.clients_id) sp.set("clients_id", params.clients_id)
  if (params.publishers_id) sp.set("publishers_id", params.publishers_id)
  if (params.include_drafts === false) sp.set("include_drafts", "0")
  if (params.billing_type) sp.set("billing_type", params.billing_type)
  if (params.status) sp.set("status", params.status)
  if (params.search) sp.set("search", params.search)
  return sp.toString()
}

/**
 * Multi-month responses are resilient per month on the server: months that failed
 * to derive arrive in `failed_months` instead of failing the request. All months
 * failing still throws (nothing usable came back); a partial failure only warns so
 * one bad plan cannot blank the hub.
 */
function handleFailedMonths(
  payload: MultiMonthPayload,
  requestedMonthCount: number,
  endpoint: string
): void {
  const failed = payload.failed_months ?? []
  if (failed.length === 0) return
  if (failed.length >= requestedMonthCount) {
    const first = failed[0]!
    throw new Error(`Failed to load ${monthLabelFromIso(first.month)} finance data`, {
      cause: new Error(first.error),
    })
  }
  console.warn(`[finance-api] ${endpoint}: some months failed to derive`, failed)
}

async function jsonOrThrow<T>(response: Response, pathForUrl: string): Promise<T> {
  const requestUrl = absoluteRequestUrl(pathForUrl)
  if (!response.ok) {
    const status = response.status
    const raw = await response.text()
    let body: unknown = null
    try {
      body = JSON.parse(raw)
    } catch {
      body = null
    }
    const record = body && typeof body === "object" ? (body as { field?: unknown }) : {}
    const field = typeof record.field === "string" ? record.field : undefined
    // Q858-869: the server's plain words and reference; a bare code or no body gets plain fallback words.
    const failure = apiFailureFromBody(status, body, "Finance couldn't finish this. Try again.")
    const detail = failureText(failure)
    throw new FinanceHttpError(status, detail, requestUrl, field)
  }
  return (await response.json()) as T
}

export async function fetchFinanceBilling(
  q: FinanceBillingQuery,
  init?: { signal?: AbortSignal }
): Promise<BillingRecord[]> {
  const params = new URLSearchParams()
  params.set("billing_month", q.billing_month)
  if (q.clients_id) params.set("clients_id", q.clients_id)
  if (q.publishers_id) params.set("publishers_id", q.publishers_id)
  if (q.include_drafts === false) params.set("include_drafts", "0")
  if (q.billing_type) params.set("billing_type", q.billing_type)
  if (q.status) params.set("status", q.status)
  if (q.search) params.set("search", q.search)
  const path = `/api/finance/billing?${params.toString()}`
  const response = await fetch(path, { signal: init?.signal })
  const payload = await jsonOrThrow<{ records?: BillingRecord[] } | BillingRecord[]>(response, path)
  return recordsFromPayload(payload)
}

export async function fetchFinanceBillingForMonths(
  months: string[],
  params: Omit<FinanceBillingQuery, "billing_month"> = {},
  signal?: AbortSignal
): Promise<BillingRecord[]> {
  let flat: BillingRecord[]
  if (isContiguousAscendingMonths(months)) {
    // Full ranges go as ONE from/to request: the server fetches shared inputs once
    // and derives every month in a loop (no 12-request stampede for a FY view).
    const path = `/api/finance/billing?${multiMonthQuery(months, params)}`
    let payload: MultiMonthPayload
    try {
      const response = await fetch(path, { signal })
      payload = await jsonOrThrow<MultiMonthPayload>(response, path)
    } catch (err) {
      if (isAbortError(err)) throw err
      throw new Error(`Failed to load ${monthLabelFromIso(months[0]!)} finance data`, { cause: err })
    }
    handleFailedMonths(payload, months.length, "billing")
    flat = recordsFromPayload(payload as { records?: BillingRecord[] })
  } else {
    const results = await Promise.all(
      months.map(async (m) => {
        try {
          return await fetchFinanceBilling({ ...params, billing_month: m }, { signal })
        } catch (err) {
          if (isAbortError(err)) throw err
          throw new Error(`Failed to load ${monthLabelFromIso(m)} finance data`, { cause: err })
        }
      })
    )
    flat = results.flat()
  }
  const seen = new Set<string>()
  const out: BillingRecord[] = []
  for (const rec of flat) {
    const key = rec.id
      ? `id:${rec.id}`
      : `${rec.clients_id}|${rec.mba_number ?? ""}|${rec.billing_type}|${rec.billing_month}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(rec)
  }
  return out
}

export async function fetchFinancePayable(q: FinanceBillingQuery): Promise<BillingRecord[]> {
  const params = new URLSearchParams()
  params.set("billing_month", q.billing_month)
  if (q.clients_id) params.set("clients_id", q.clients_id)
  if (q.publishers_id) params.set("publishers_id", q.publishers_id)
  if (q.include_drafts === false) params.set("include_drafts", "0")
  if (q.billing_type) params.set("billing_type", q.billing_type)
  if (q.status) params.set("status", q.status)
  if (q.search) params.set("search", q.search)
  const path = `/api/finance/payables?${params.toString()}`
  const response = await fetch(path)
  const payload = await jsonOrThrow<{ records?: BillingRecord[] } | BillingRecord[]>(response, path)
  return recordsFromPayload(payload)
}

export async function fetchFinancePayablesForMonths(
  months: string[],
  params: Omit<FinanceBillingQuery, "billing_month"> = {}
): Promise<BillingRecord[]> {
  let flat: BillingRecord[]
  if (isContiguousAscendingMonths(months)) {
    const path = `/api/finance/payables?${multiMonthQuery(months, params)}`
    let payload: MultiMonthPayload
    try {
      const response = await fetch(path)
      payload = await jsonOrThrow<MultiMonthPayload>(response, path)
    } catch (err) {
      if (isAbortError(err)) throw err
      throw new Error(`Failed to load ${monthLabelFromIso(months[0]!)} finance data`, { cause: err })
    }
    handleFailedMonths(payload, months.length, "payables")
    flat = recordsFromPayload(payload as { records?: BillingRecord[] })
  } else {
    const results = await Promise.all(
      months.map(async (m) => {
        try {
          return await fetchFinancePayable({ ...params, billing_month: m })
        } catch (err) {
          if (isAbortError(err)) throw err
          throw new Error(`Failed to load ${monthLabelFromIso(m)} finance data`, { cause: err })
        }
      })
    )
    flat = results.flat()
  }
  const seen = new Set<string>()
  const out: BillingRecord[] = []
  for (const rec of flat) {
    const key = rec.id
      ? `id:${rec.id}`
      : `${rec.clients_id}|${rec.mba_number ?? ""}|${rec.billing_type}|${rec.billing_month}|${rec.line_items?.[0]?.publisher_name ?? ""}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(rec)
  }
  return out
}

export async function fetchBillingRecords(filters: FinanceFilters): Promise<BillingRecord[]> {
  const months = expandMonthRange(filters.monthRange)
  if (months.length === 0) return []
  const billingAllowed: BillingType[] = ["media", "sow", "retainer"]
  const baseParams = filtersToReceivableBillingParams(filters, billingAllowed)
  return fetchFinanceBillingForMonths(months, baseParams)
}

function filtersToPayablesParams(filters: FinanceFilters): Omit<FinanceBillingQuery, "billing_month"> {
  return filtersToReceivableBillingParams(filters, ["payable"])
}

/** Payables rebuild/merge from plan delivery schedules; one request per month (single `billing_month`), same filter fields as billing. */
export async function fetchPayablesRecords(filters: FinanceFilters): Promise<BillingRecord[]> {
  const months = expandMonthRange(filters.monthRange)
  if (months.length === 0) return []
  const params = filtersToPayablesParams(filters)
  return fetchFinancePayablesForMonths(months, params)
}

export async function fetchFinanceEditsList(): Promise<unknown[]> {
  const response = await fetch("/api/finance/edits", { cache: "no-store" })
  if (!response.ok) return []
  const data = (await response.json()) as unknown
  return Array.isArray(data) ? data : []
}

/** Persist accrual reconciliation via `finance_edits` (`record_type: accrual_reconcile`). */
export async function postAccrualReconcileEdit(params: {
  clients_id: number
  month: string
  reconciled: boolean
}): Promise<void> {
  const response = await fetch("/api/finance/edits", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      record_type: "accrual_reconcile",
      edit_type: "field_change",
      field_name: `accrual:${params.clients_id}:${params.month}`,
      new_value: params.reconciled ? "1" : "0",
      old_value: null,
      edit_status: "published",
      finance_billing_records_id: null,
      finance_billing_line_items_id: null,
    }),
  })
  if (!response.ok) {
    throw new Error(await response.text())
  }
}

export async function updateBillingRecord(
  id: number,
  data: Partial<BillingRecord>
): Promise<BillingRecord> {
  const response = await fetch(`/api/finance/billing/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  })
  return jsonOrThrow<BillingRecord>(response, `/api/finance/billing/${id}`)
}

export async function saveBillingNotes(params: {
  billing_type: BillingType
  clients_id: number
  client_name: string
  mba_number: string | null
  campaign_name: string | null
  billing_month: string
  notes: string
  total?: number
}): Promise<{
  persisted_record_id: number
  invoice_key: string
  notes: string
}> {
  const path = "/api/finance/billing/notes"
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  })
  return jsonOrThrow(response, path)
}

export async function approveBillingRecords(params: {
  invoice_keys: string[]
  billing_month: string
  reapprove?: boolean
}): Promise<{
  ok: true
  records: Array<{
    invoice_key: string
    persisted_record_id: number
    approved_at: string | null
    approved_by: number | null
    approved_by_name: string | null
    approved_amount: number | null
    approved_lines_hash: string | null
  }>
  errors: ApproveKeyError[]
}> {
  const path = "/api/finance/billing/approve"
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  })
  const body = await jsonOrThrow<{ ok: true; records: ApprovedRecordEcho[]; errors: ApproveKeyError[] }>(response, path)
  // FIN4 (Q438): nothing approved because the client has no legal name or ABN. Say so.
  const held = [
    ...new Set((body.errors ?? []).flatMap((e) => (e.error === "client_details_missing" ? [e.message] : []))),
  ]
  if (body.records.length === 0 && held.length > 0) throw new Error(held.join(" "))
  return body
}

type ApprovedRecordEcho = {
  invoice_key: string
  persisted_record_id: number
  approved_at: string | null
  approved_by: number | null
  approved_by_name: string | null
  approved_amount: number | null
  approved_lines_hash: string | null
}

export async function unapproveBillingRecords(params: { invoice_keys: string[] }): Promise<{
  ok: boolean
  records: Array<{ invoice_key: string; persisted_record_id: number }>
  errors: Array<{
    invoice_key: string
    error: "not_found" | "already_exported"
    status: 404 | 409
  }>
}> {
  const path = "/api/finance/billing/unapprove"
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  })
  return jsonOrThrow(response, path)
}

export async function updateLineItem(
  id: number,
  data: Partial<BillingLineItem>
): Promise<BillingLineItem> {
  const response = await fetch(`/api/finance/billing/line-items/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  })
  return jsonOrThrow<BillingLineItem>(response, `/api/finance/billing/line-items/${id}`)
}
