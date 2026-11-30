import type { BillingRecord } from "@/lib/types/financeBilling"
import { filterApprovedReceivablesForExport } from "@/lib/finance/approvedReceivablesExport"
import { billingRecordsToFinanceCampaigns, invoiceIsoForRecord } from "@/lib/finance/billingRecordToCampaignData"
import {
  retainerRecordDescription,
  writeMediaFinanceWorksheet,
  writeRetainerFinanceWorksheet,
  writeSowFinanceWorksheet,
  workbookToXlsxBuffer,
  type FinanceExcelClientMeta,
} from "@/lib/finance/excelFinanceExport"
import { BILLING_STATE } from "@/lib/design/status"

function sanitizeExcelSheetName(name: string): string {
  const t = name.replace(/[*?:/\\[\]]/g, " ").trim().slice(0, 31)
  return t.length > 0 ? t : "Sheet"
}

function usedSheetNamesTracker() {
  const used = new Map<string, number>()
  return (base: string) => {
    const s = sanitizeExcelSheetName(base)
    const n = (used.get(s) ?? 0) + 1
    used.set(s, n)
    return n === 1 ? s : sanitizeExcelSheetName(`${s} (${n})`)
  }
}

export type ReceivablesWorkbookOptions = {
  /**
   * Review download (Clients billing "Download Excel"): every row passed in,
   * approved or not, with a Status row per invoice. The accounts pack leaves
   * this off and keeps approved rows only, with no Status row.
   */
  review?: boolean
  /** C-446: switch `invoice_lines_by_targeting`. */
  splitByTargeting?: boolean
}

/** Status shown on the invoicing page pill (BillingStateBadge default label). */
export function receivableReviewStatusLabel(record: BillingRecord): string {
  if (record.held_above_plan) return "Held above plan"
  const state = record.state ?? "ready"
  return BILLING_STATE[state]?.label ?? String(state)
}

/**
 * Invoice-style workbook bytes: Media + Scopes + one sheet per retainer + Credit notes (S11).
 * Shared by the accounts pack (server) and the review download (browser).
 * Caller supplies legal name + ABN (empty legal already fallen back to display name).
 * Does not download, does not fetch and does not stamp `exported_at`.
 */
export async function buildReceivablesWorkbookBytes(
  records: BillingRecord[],
  metaByClientId: Map<number, FinanceExcelClientMeta>,
  options: ReceivablesWorkbookOptions = {}
): Promise<ArrayBuffer> {
  const ExcelJS = (await import("exceljs")).default
  const workbook = new ExcelJS.Workbook()
  const review = options.review === true
  const rows = review ? records : filterApprovedReceivablesForExport(records)
  const campaignOptions = review ? { statusLabel: receivableReviewStatusLabel } : undefined
  const media = rows.filter((r) => r.billing_type === "media")
  const sow = rows.filter((r) => r.billing_type === "sow")
  const retainer = rows.filter((r) => r.billing_type === "retainer")
  const credit = rows.filter((r) => r.billing_type === "credit")

  if (media.length > 0) {
    await writeMediaFinanceWorksheet(
      workbook,
      "Media",
      billingRecordsToFinanceCampaigns(media, metaByClientId, campaignOptions),
      null,
      { splitByTargeting: options.splitByTargeting === true }
    )
  }
  if (sow.length > 0) {
    await writeSowFinanceWorksheet(
      workbook,
      "Scopes",
      billingRecordsToFinanceCampaigns(sow, metaByClientId, campaignOptions)
    )
  }
  if (retainer.length > 0) {
    const nextName = usedSheetNamesTracker()
    for (const r of retainer) {
      const invoiceIso = invoiceIsoForRecord(r)
      const clientLabel = (r.client_name || "Client").trim() || "Client"
      const meta = metaByClientId.get(r.clients_id)
      await writeRetainerFinanceWorksheet(workbook, nextName(clientLabel), {
        clientName: r.client_name,
        mbaIdentifier: r.mba_number || String(r.id),
        paymentDays: r.payment_days,
        paymentTerms: r.payment_terms,
        invoiceDateIso: invoiceIso,
        monthlyRetainer: Number(r.total || 0),
        description: retainerRecordDescription(r),
        legalBusinessName: meta?.legalBusinessName ?? "",
        abn: meta?.abn ?? "",
        ...(review ? { status: receivableReviewStatusLabel(r) } : {}),
      })
    }
  }

  // S11: credit notes for accounts to key in Xero, negative lines, linked to the invoices they correct.
  if (credit.length > 0) {
    await writeSowFinanceWorksheet(
      workbook,
      "Credit notes",
      billingRecordsToFinanceCampaigns(credit, metaByClientId, campaignOptions)
    )
  }

  if (workbook.worksheets.length === 0) {
    const ws = workbook.addWorksheet("No data")
    ws.getCell(1, 1).value = "No receivables to export for the current filters."
  }

  return workbookToXlsxBuffer(workbook)
}

/**
 * Accounts pack workbook (Send to accounts). Approved rows only.
 * Same builder as the review download; Node Buffer for the blob store and email.
 */
export async function buildReceivablesWorkbookBuffer(
  records: BillingRecord[],
  metaByClientId: Map<number, FinanceExcelClientMeta>,
  options: ReceivablesWorkbookOptions = {}
): Promise<Buffer> {
  const buffer = await buildReceivablesWorkbookBytes(records, metaByClientId, options)
  return Buffer.from(buffer)
}
