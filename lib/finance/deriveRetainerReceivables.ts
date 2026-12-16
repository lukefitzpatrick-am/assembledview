import type { BillingLineItem, BillingRecord } from "@/lib/types/financeBilling"
import { formatInvoiceDate } from "@/lib/finance/utils"
import { retainerInvoiceDescription } from "@/lib/finance/invoiceLineDescription"
import { isRetainerActiveForPeriod } from "@/lib/finance/periods/retainerEligibility"
import { retainerBilledCents, type RetainerRecord } from "@/lib/finance/retainers/schedule"

function num(v: unknown, fallback = 0): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

function str(v: unknown): string {
  return String(v ?? "").trim()
}

/**
 * A client's media retainer billed in one month ("YYYY-MM"), in dollars. From the client's retainers
 * (`retainers`, attached once 0178 is applied: start, end, frequency, dated amounts). Before that from
 * the client record: 0 after `retainer_end_month`, and 0 when the figure rounds below one cent.
 * Every retainer reader goes through this (billing, forecast, agency economics, client page).
 */
export function clientRetainerForMonth(
  client: Record<string, unknown> | null | undefined,
  monthKey: string
): number {
  // R1: once 0178 is applied the client row carries its retainers, and they are the only source (Q739).
  if (Array.isArray(client?.retainers)) {
    const cents = (client.retainers as RetainerRecord[]).reduce((sum, r) => sum + retainerBilledCents(r, monthKey), 0)
    return cents / 100
  }
  const amount = Math.round(Number(client?.monthlyretainer) * 100) / 100
  if (!(amount > 0)) return 0
  const end = client?.retainer_end_month
  const active = isRetainerActiveForPeriod({
    monthlyRetainer: amount,
    retainerEndMonth: end == null ? null : String(end),
    periodMonth: monthKey,
  })
  return active ? amount : 0
}

/**
 * Build synthetic `billing_type: "retainer"` rows from clients for one billing month.
 * One row per client with a retainer for that month (`clientRetainerForMonth`).
 */
export function deriveRetainerBillingRecordsForMonth(
  clients: Record<string, unknown>[],
  year: number,
  month: number
): BillingRecord[] {
  const billingMonth = `${year}-${String(month).padStart(2, "0")}`
  const records: BillingRecord[] = []

  for (const c of clients) {
    const amount = clientRetainerForMonth(c, billingMonth)
    if (amount <= 0) continue

    const clientName = str(c.clientname_input ?? c.mp_client_name ?? c.name)
    if (!clientName) continue

    const clients_id = num(c.id, 0)
    const payment_days = num(c.payment_days, 30) || 30
    const payment_terms = str(c.payment_terms) || "Net 30 days"
    const line_items: BillingLineItem[] = [
      {
        id: 0,
        finance_billing_records_id: 0,
        item_code: "Retainer",
        line_type: "retainer",
        media_type: null,
        description: retainerInvoiceDescription(year, month),
        publisher_name: null,
        amount,
        client_pays_media: false,
        sort_order: 0,
      },
    ]

    records.push({
      id: 0,
      billing_type: "retainer",
      clients_id,
      client_name: clientName,
      mba_number: null,
      campaign_name: null,
      po_number: null,
      billing_month: billingMonth,
      invoice_date: formatInvoiceDate(year, month),
      payment_days,
      payment_terms,
      status: "booked",
      line_items,
      total: amount,
      has_pending_edits: false,
      source_billing_schedule_id: null,
    })
  }

  records.sort((a, b) => a.client_name.localeCompare(b.client_name, "en-AU"))
  return records
}
