import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import type { BillingLineItem, BillingRecord } from "@/lib/types/financeBilling"
import type { FinanceExcelClientMeta } from "@/lib/finance/excelFinanceExport"
import type { FinanceCampaignData, FinanceLineItem, FinanceServiceRow } from "@/lib/finance/utils"

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100
}

/**
 * One invoice block per client, MBA, billing month and billing type (FB-2).
 * Months never share a block, so a multi-month review download cannot sum
 * October and November lines into one row.
 */
function groupKey(r: BillingRecord): string {
  const mba = (r.mba_number ?? "").trim()
  return `${r.clients_id}\u001f${mba}\u001f${r.billing_month ?? ""}\u001f${r.billing_type}`
}

/** A row's invoice date: its own, else the 1st of its billing month, else the Melbourne day (C-277). */
export function invoiceIsoForRecord(r: Pick<BillingRecord, "invoice_date" | "billing_month">): string {
  const trimmed = r.invoice_date?.trim()
  if (trimmed) return trimmed
  if (r.billing_month) return `${r.billing_month}-01`
  return getMelbourneTodayISO()
}

function lineItemsFromBillingLineItems(items: BillingLineItem[]): {
  lineItems: FinanceLineItem[]
  serviceRows: FinanceServiceRow[]
} {
  const lineItems: FinanceLineItem[] = []
  const serviceRows: FinanceServiceRow[] = []
  for (const li of items) {
    if (li.line_type === "media") {
      lineItems.push({
        itemCode: li.item_code,
        mediaType: li.media_type || "media",
        description: li.description || "",
        amount: li.amount,
        publisherName: li.publisher_name ?? null,
        planLineItemId: li.schedule_line_item_id ?? null,
        ...(li.invoice_supplier != null ? { supplier: li.invoice_supplier } : {}),
        ...(li.invoice_detail != null ? { detail: li.invoice_detail } : {}),
        ...(li.invoice_targeting ? { targeting: li.invoice_targeting } : {}),
      })
    } else if (li.line_type === "service" || li.line_type === "fee") {
      serviceRows.push({
        itemCode: li.item_code,
        service: li.description || li.media_type || li.line_type,
        amount: li.amount,
      })
    } else {
      serviceRows.push({
        itemCode: li.item_code,
        service: li.description || li.media_type || li.line_type,
        amount: li.amount,
      })
    }
  }
  return { lineItems, serviceRows }
}

export type FinanceCampaignOptions = {
  /** Review download: label per record. Unique labels in a group join with " / ". */
  statusLabel?: (record: BillingRecord) => string
}

function groupStatusLabel(sorted: BillingRecord[], statusLabel: (r: BillingRecord) => string): string {
  const labels: string[] = []
  for (const r of sorted) {
    const label = statusLabel(r).trim()
    if (label && !labels.includes(label)) labels.push(label)
  }
  return labels.join(" / ")
}

function mergeGroupToFinanceCampaignData(
  group: BillingRecord[],
  clientMetaByClientId?: Map<number, FinanceExcelClientMeta>,
  options?: FinanceCampaignOptions
): FinanceCampaignData {
  const sorted = [...group].sort((a, b) => a.id - b.id)
  const first = sorted[0]!
  const allLines = sorted.flatMap((r) => r.line_items || [])
  const { lineItems, serviceRows } = lineItemsFromBillingLineItems(allLines)
  const total = roundMoney(allLines.reduce((s, li) => s + Number(li.amount || 0), 0))

  const po = sorted.map((r) => r.po_number?.trim()).find(Boolean)
  const meta = clientMetaByClientId?.get(first.clients_id)
  const legalBlock =
    clientMetaByClientId != null
      ? {
          legalBusinessName: meta?.legalBusinessName ?? "",
          abn: meta?.abn ?? "",
        }
      : {}

  return {
    clientName: first.client_name,
    mbaNumber: first.mba_number || "",
    poNumber: po || undefined,
    campaignName: first.campaign_name || "",
    paymentDays: first.payment_days,
    paymentTerms: first.payment_terms,
    invoiceDate: invoiceIsoForRecord(first),
    lineItems,
    serviceRows,
    total,
    ...legalBlock,
    billingMonth: first.billing_month ?? "",
    billingType: first.billing_type,
    ...(options?.statusLabel ? { status: groupStatusLabel(sorted, options.statusLabel) } : {}),
  }
}

/**
 * Group receivable-style billing rows by `(clients_id, mba_number)` and map each group to
 * {@link FinanceCampaignData} for media / scopes Excel writers.
 * When `clientMetaByClientId` is provided, stamps Legal business name / ABN onto each campaign.
 */
export function billingRecordsToFinanceCampaigns(
  records: BillingRecord[],
  clientMetaByClientId?: Map<number, FinanceExcelClientMeta>,
  options?: FinanceCampaignOptions
): FinanceCampaignData[] {
  const groups = new Map<string, BillingRecord[]>()
  for (const r of records) {
    const k = groupKey(r)
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k)!.push(r)
  }
  const out = [...groups.values()].map((g) =>
    mergeGroupToFinanceCampaignData(g, clientMetaByClientId, options)
  )
  out.sort((a, b) => {
    const c = a.clientName.localeCompare(b.clientName, undefined, { sensitivity: "base" })
    if (c !== 0) return c
    const m = a.mbaNumber.localeCompare(b.mbaNumber, undefined, { sensitivity: "base" })
    if (m !== 0) return m
    return a.invoiceDate.localeCompare(b.invoiceDate)
  })
  return out
}
