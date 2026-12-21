import { saveAs } from "file-saver"

import { IN_XERO_SECTIONS, rowsInSection } from "@/lib/finance/sections/inXeroPresentation"
import { XERO_CHECK_STATUS } from "@/lib/design/status"
import { fromCents } from "@/lib/money"
import type { InXeroPayload } from "@/lib/finance/xeroCampaignMonth"

/**
 * Excel of the Xero check (Q876): one row per campaign and month, in the
 * page's section order. Amounts as dollars at the edge. No Xero write.
 */
export async function exportDraftMatchExcel(payload: InXeroPayload, filename: string): Promise<void> {
  const ExcelJS = (await import("exceljs")).default
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet("Xero check")

  sheet.columns = [
    { header: "Section", key: "section", width: 22 },
    { header: "Status", key: "status", width: 22 },
    { header: "Client", key: "client", width: 28 },
    { header: "Campaign", key: "campaign", width: 16 },
    { header: "Month", key: "month", width: 10 },
    { header: "AV (ex-GST)", key: "av", width: 16 },
    { header: "Xero (ex-GST)", key: "xero", width: 16 },
    { header: "Gap (Xero minus AV)", key: "gap", width: 18 },
    { header: "Reason", key: "reason", width: 60 },
    { header: "Next step", key: "next", width: 50 },
    { header: "Xero invoices", key: "invoices", width: 36 },
    { header: "AV billing keys", key: "keys", width: 36 },
  ]

  for (const section of IN_XERO_SECTIONS) {
    for (const row of rowsInSection(payload.rows, section)) {
      sheet.addRow({
        section: section.title,
        status: XERO_CHECK_STATUS[row.status].label,
        client: row.clientName,
        campaign: row.campaign ?? "",
        month: row.month,
        av: fromCents(row.avCents),
        xero: fromCents(row.xeroCents),
        gap: fromCents(row.gapCents),
        reason: row.reason,
        next: row.nextStep,
        invoices: row.invoices.map((i) => `${i.invoiceNumber ?? i.xeroInvoiceId} (${i.status})`).join("; "),
        keys: row.recordKeys.join("; "),
      })
    }
  }

  for (const key of ["av", "xero", "gap"] as const) {
    sheet.getColumn(key).numFmt = "$#,##0.00"
  }

  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  })
  saveAs(blob, filename)
}
