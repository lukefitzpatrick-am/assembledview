/**
 * FIN3 (R4, Q442): Xero sales invoice import file, sent with Send to accounts.
 * Pure. One CSV row per invoice line in Xero's own import template, so the
 * accounts team imports drafts instead of keying them. AV never writes to Xero:
 * a person imports the file, and the drafts still wait for the clearance email.
 *
 * Lines are the same grouped lines as the pack CSV (`line` and `service` rows,
 * never subtotals). Amounts are ex GST: import with "tax exclusive".
 * Left out (keyed by hand, listed in the email): credit notes, negative or zero
 * invoices, and invoices whose client has no known Xero contact (a new contact
 * name would make a duplicate contact in Xero).
 */

import { billingRecordsToFinanceCampaigns } from "@/lib/finance/billingRecordToCampaignData"
import { groupInvoiceMediaRows, type GroupInvoiceMediaRowsOptions } from "@/lib/finance/groupInvoiceMediaRows"
import { toCents } from "@/lib/money"
import { csvFormulaSafe } from "@/lib/utils/csvFormulaSafe"
import type { BillingRecord } from "@/lib/types/financeBilling"

/** Xero's sales invoice import template, in its own column order. */
export const XERO_IMPORT_HEADER = [
  "*ContactName", "EmailAddress", "POAddressLine1", "POAddressLine2", "POAddressLine3", "POAddressLine4",
  "POCity", "PORegion", "POPostalCode", "POCountry", "*InvoiceNumber", "Reference", "*InvoiceDate", "*DueDate",
  "InventoryItemCode", "*Description", "*Quantity", "*UnitAmount", "Discount", "*AccountCode", "*TaxType",
  "TrackingName1", "TrackingOption1", "TrackingName2", "TrackingOption2", "Currency", "BrandingTheme",
] as const

/** The tax rate name Xero's import expects for GST on sales (code OUTPUT). */
export const XERO_IMPORT_TAX_TYPE = "GST on Income"
const TRACKING_CAMPAIGN = "Client/Campaign"
const TRACKING_MEDIA = "Media"
const DEFAULT_PAYMENT_DAYS = 30

export type XeroImportContext = {
  /** clients.id -> the exact Xero contact name (linked contact, else the one on its latest invoice). */
  contactByClientId: ReadonlyMap<number, string>
  /** Item code -> the account code on the last Xero sales invoice line with that item code (12 months). */
  accountByItemCode: ReadonlyMap<string, string>
  /** lower(MBA) -> the Client/Campaign tracking option already used for it in Xero. */
  campaignTrackingByMba: ReadonlyMap<string, string>
  /** Media tracking options that already exist in Xero (they are item codes). */
  mediaOptions: ReadonlySet<string>
  /** Highest INV-number Xero has, from the last sync. Numbering continues after it. */
  lastInvoiceNumber: number
  /** FIN4: clients whose invoices group as one per client per month (default one per campaign). */
  clientMonthGrouping?: ReadonlySet<number>
}

export type XeroImportLeftOut = { clientName: string; mbaNumber: string; reason: string }

export type XeroImportResult = {
  csv: string
  invoices: number
  firstNumber: string | null
  lastNumber: string | null
  leftOut: XeroImportLeftOut[]
  /** Item codes with no account code in Xero's history: those lines go in with a blank account to fill. */
  itemCodesWithoutAccount: string[]
}

function cell(value: string): string {
  return /[",\n\r]/.test(value) || value !== csvFormulaSafe(value)
    ? `"${csvFormulaSafe(value).replace(/"/g, '""')}"`
    : value
}

/** YYYY-MM-DD -> DD/MM/YYYY (Australian Xero organisations). */
export function xeroDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-")
  return `${d}/${m}/${y}`
}

function addDays(iso: string, days: number): string {
  const t = new Date(`${iso.slice(0, 10)}T00:00:00Z`)
  t.setUTCDate(t.getUTCDate() + days)
  return t.toISOString().slice(0, 10)
}

/** Last day of a YYYY-MM month: invoices are issued dated month end. */
export function monthEndIso(month: string): string {
  const [y, m] = month.split("-").map(Number)
  return new Date(Date.UTC(y!, m!, 0)).toISOString().slice(0, 10)
}

function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number)
  return new Date(Date.UTC(y!, m! - 1, 1)).toLocaleString("en-AU", { month: "long", year: "numeric", timeZone: "UTC" })
}

export function invoiceNumber(n: number): string {
  return `INV-${String(n).padStart(4, "0")}`
}

export function xeroImportReference(clientName: string, campaignName: string, mba: string, po?: string): string {
  const base = [clientName.trim(), campaignName.trim()].filter(Boolean).join(" - ")
  const ref = `${base}${mba ? ` (${mba})` : ""}${po ? ` PO ${po}` : ""}`
  return ref.slice(0, 255)
}

type Line = { itemCode: string; description: string; cents: number }

export function buildXeroImportCsv(
  records: BillingRecord[],
  ctx: XeroImportContext,
  groupOptions: GroupInvoiceMediaRowsOptions = {},
): XeroImportResult {
  const byClient = new Map<number, BillingRecord[]>()
  for (const r of records) byClient.set(r.clients_id, [...(byClient.get(r.clients_id) ?? []), r])

  const out: string[] = [XERO_IMPORT_HEADER.join(",")]
  const leftOut: XeroImportLeftOut[] = []
  const noAccount = new Set<string>()
  let next = ctx.lastInvoiceNumber
  let first: string | null = null
  let invoices = 0
  const groupHeads = new Map<string, { number: string; reference: string; date: string; due: string }>()

  for (const [clientId, clientRecords] of byClient) {
    const campaigns = billingRecordsToFinanceCampaigns(clientRecords)
    const grouped = ctx.clientMonthGrouping?.has(clientId) === true
    // A grouped invoice's reference carries every PO of that month's campaigns.
    const posByMonth = new Map<string, Set<string>>()
    if (grouped) {
      for (const c of campaigns) {
        const po = c.poNumber?.trim()
        const m = (c.billingMonth ?? "").slice(0, 7)
        if (po && m) posByMonth.set(m, (posByMonth.get(m) ?? new Set()).add(po))
      }
    }
    for (const c of campaigns) {
      const who = { clientName: c.clientName.trim(), mbaNumber: c.mbaNumber.trim() }
      const contact = ctx.contactByClientId.get(clientId)?.trim()
      if (c.billingType === "credit") {
        leftOut.push({ ...who, reason: "credit note, key it against its invoice" })
        continue
      }
      const media: Line[] =
        c.billingType === "media"
          ? groupInvoiceMediaRows(c.lineItems, groupOptions)
              .filter((r) => r.rowType === "line")
              .map((r) => ({ itemCode: r.itemCode, description: r.description || r.mediaType, cents: r.amountCents }))
          : c.lineItems.map((li) => ({ itemCode: li.itemCode, description: li.description || li.mediaType, cents: toCents(li.amount) }))
      const lines = [
        ...media,
        ...c.serviceRows.map((s) => ({ itemCode: s.itemCode, description: s.service, cents: toCents(s.amount) })),
      ].filter((l) => l.cents !== 0)
      const totalCents = lines.reduce((t, l) => t + l.cents, 0)
      if (totalCents <= 0) {
        leftOut.push({ ...who, reason: totalCents < 0 ? "negative total, key it as a credit note" : "nothing to invoice" })
        continue
      }
      if (!contact) {
        leftOut.push({ ...who, reason: "no Xero contact known for this client yet" })
        continue
      }
      const source = clientRecords.find(
        (r) =>
          (r.mba_number ?? "").trim() === who.mbaNumber &&
          r.billing_month === c.billingMonth &&
          r.billing_type === c.billingType,
      )
      const month = c.billingMonth ?? source?.billing_month ?? ""
      const issued = source?.invoice_date?.trim() || (/^\d{4}-\d{2}/.test(month) ? monthEndIso(month) : "")
      if (!issued) {
        leftOut.push({ ...who, reason: "no billing month or invoice date" })
        continue
      }

      const days = Number(c.paymentDays) > 0 ? Number(c.paymentDays) : DEFAULT_PAYMENT_DAYS
      // FIN4: a client on "one per client per month" gets one invoice number for the month;
      // every row of it repeats the first campaign's header so Xero reads one invoice.
      const groupKey = grouped && /^\d{4}-\d{2}/.test(month) ? `${clientId}|${month.slice(0, 7)}` : null
      let invoiceHead = groupKey ? groupHeads.get(groupKey) : undefined
      if (!invoiceHead) {
        next += 1
        invoices += 1
        invoiceHead = {
          number: invoiceNumber(next),
          reference: groupKey
            ? xeroImportReference(
                who.clientName,
                `${monthLabel(month)} invoice`,
                "",
                [...(posByMonth.get(month.slice(0, 7)) ?? [])].join(", ") || undefined,
              )
            : xeroImportReference(who.clientName, c.campaignName, who.mbaNumber, c.poNumber),
          date: xeroDate(issued),
          due: xeroDate(addDays(issued, days)),
        }
        if (groupKey) groupHeads.set(groupKey, invoiceHead)
      }
      first ??= invoiceHead.number
      const head = {
        contact,
        ...invoiceHead,
        campaignOption: ctx.campaignTrackingByMba.get(who.mbaNumber.toLowerCase()) ?? "",
      }
      for (const l of lines) {
        const code = l.itemCode?.trim() ?? ""
        const account = ctx.accountByItemCode.get(code) ?? ""
        if (!account) noAccount.add(code || "(no item code)")
        const media = ctx.mediaOptions.has(code)
        const row = [
          head.contact, "", "", "", "", "", "", "", "", "",
          head.number, head.reference, head.date, head.due,
          code, groupKey ? `${c.campaignName.trim() || who.mbaNumber}: ${l.description || code || "Media"}` : l.description || code || "Media", "1", (l.cents / 100).toFixed(2), "", account, XERO_IMPORT_TAX_TYPE,
          head.campaignOption ? TRACKING_CAMPAIGN : "", head.campaignOption,
          media ? TRACKING_MEDIA : "", media ? code : "",
          "", "",
        ]
        out.push(row.map((v) => cell(String(v))).join(","))
      }
    }
  }

  return {
    csv: out.join("\n"),
    invoices,
    firstNumber: first,
    lastNumber: invoices ? invoiceNumber(next) : null,
    leftOut,
    itemCodesWithoutAccount: [...noAccount].sort(),
  }
}

/** The lines added to the Send to accounts email when the import file is attached. */
export function xeroImportEmailNote(result: XeroImportResult): string {
  const lines = [
    "",
    result.invoices === 0
      ? "No Xero import file this time: no invoice could go in it."
      : `Xero import file attached (${result.invoices} draft invoice${result.invoices === 1 ? "" : "s"}): in Xero, Sales > Invoices > Import, choose the file, and pick "tax exclusive".`,
  ]
  if (result.firstNumber) {
    lines.push(
      `It numbers the invoices ${result.firstNumber} to ${result.lastNumber}. Check Xero's next invoice number is still ${result.firstNumber} before importing.`,
    )
  }
  if (result.itemCodesWithoutAccount.length) {
    lines.push(`Item code ${result.itemCodesWithoutAccount.join(", ")} has not been used in Xero in the last year: check it is set up as an item in Xero and fill its account code.`)
  }
  if (result.leftOut.length) {
    lines.push("Not in the import file, key these by hand:")
    for (const l of result.leftOut) lines.push(`- ${l.clientName || "Client"}${l.mbaNumber ? ` (${l.mbaNumber})` : ""}: ${l.reason}`)
  }
  return lines.join("\n")
}
