/** FIN3: Xero sales invoice import file from the Send to accounts records. */
import assert from "node:assert/strict"
import test from "node:test"

import type { BillingLineItem, BillingRecord } from "@/lib/types/financeBilling"
import {
  XERO_IMPORT_HEADER,
  buildXeroImportCsv,
  monthEndIso,
  xeroDate,
  xeroImportEmailNote,
  type XeroImportContext,
} from "@/lib/finance/xeroImportCsv"

let id = 0
function line(over: Partial<BillingLineItem>): BillingLineItem {
  id += 1
  return {
    id, finance_billing_records_id: 1, item_code: "D.Social", line_type: "media", media_type: "Social",
    description: "Meta - Social", publisher_name: "Meta", amount: 100, client_pays_media: false, sort_order: id,
    ...over,
  }
}

function record(over: Partial<BillingRecord>): BillingRecord {
  id += 1
  return {
    id, clients_id: 1, client_name: "Hema", mba_number: "hema007", campaign_name: "Always On", po_number: null,
    billing_month: "2026-12", invoice_date: null, payment_days: 30, payment_terms: "", status: "approved",
    line_items: [], total: 0, has_pending_edits: false, source_billing_schedule_id: null, billing_type: "media",
    ...over,
  } as BillingRecord
}

const ctx: XeroImportContext = {
  contactByClientId: new Map([[1, "Hema Maps"], [2, "Jayco Corporation Pty Ltd"]]),
  accountByItemCode: new Map([["D.Social", "214"], ["Service", "21403"], ["G.Radio", "212"]]),
  campaignTrackingByMba: new Map([["hema007", "Hema - Always On (hema007)"]]),
  mediaOptions: new Set(["D.Social", "G.Radio"]),
  lastInvoiceNumber: 1677,
}

function rows(csv: string): string[][] {
  return csv.split("\n").slice(1).map((r) => r.match(/("([^"]|"")*"|[^,]*)(,|$)/g)!.slice(0, XERO_IMPORT_HEADER.length).map((c) => c.replace(/,$/, "").replace(/^"|"$/g, "").replace(/""/g, '"')))
}
const col = (name: (typeof XERO_IMPORT_HEADER)[number]) => XERO_IMPORT_HEADER.indexOf(name)

test("one row per line in Xero's template, numbered on from the last invoice, dated month end", () => {
  const records = [
    record({
      po_number: "PO-55",
      line_items: [
        line({ amount: 1234.56 }),
        line({ amount: 0.44, description: "Meta - Social" }),
        line({ line_type: "fee", item_code: "Service", description: "Assembled Fee", amount: 150 }),
        line({ item_code: "D.NewThing", description: "New", amount: 10 }),
      ],
    }),
    record({ clients_id: 2, client_name: "Jayco", mba_number: "jayco023", campaign_name: "Tents", payment_days: 14, invoice_date: "2026-12-20",
      line_items: [line({ item_code: "G.Radio", media_type: "Radio", description: "Nova - Radio", amount: 500 })] }),
  ]
  const out = buildXeroImportCsv(records, ctx)
  assert.equal(out.csv.split("\n")[0], XERO_IMPORT_HEADER.join(","))
  const r = rows(out.csv)
  assert.equal(out.invoices, 2)
  assert.equal(out.firstNumber, "INV-1678")
  assert.equal(out.lastNumber, "INV-1679")
  const hema = r.filter((x) => x[col("*ContactName")] === "Hema Maps")
  assert.deepEqual(hema.map((x) => x[col("*InvoiceNumber")]), ["INV-1678", "INV-1678", "INV-1678"])
  assert.equal(hema[0]![col("Reference")], "Hema - Always On (hema007) PO PO-55")
  assert.equal(hema[0]![col("*InvoiceDate")], "31/12/2026")
  assert.equal(hema[0]![col("*DueDate")], "30/01/2027")
  assert.deepEqual(
    hema.map((x) => [x[col("InventoryItemCode")], x[col("*UnitAmount")], x[col("*AccountCode")], x[col("TrackingOption2")]]),
    [["D.NewThing", "10.00", "", ""], ["D.Social", "1235.00", "214", "D.Social"], ["Service", "150.00", "21403", ""]],
    "same media lines group like the pack CSV; unknown item code keeps a blank account and no Media tracking",
  )
  assert.equal(hema[0]![col("TrackingName1")], "Client/Campaign")
  assert.equal(hema[0]![col("*TaxType")], "GST on Income")
  assert.equal(hema[0]![col("*Quantity")], "1")
  const jayco = r.find((x) => x[col("*ContactName")] === "Jayco Corporation Pty Ltd")!
  assert.equal(jayco[col("*InvoiceDate")], "20/12/2026", "the record's own invoice date wins")
  assert.equal(jayco[col("*DueDate")], "03/01/2027")
  assert.equal(jayco[col("TrackingOption1")], "", "no tracking option is made up")
  assert.deepEqual(out.itemCodesWithoutAccount, ["D.NewThing"])
})

test("credit notes, negative invoices and clients with no Xero contact are left out and listed", () => {
  const out = buildXeroImportCsv(
    [
      record({ billing_type: "credit", line_items: [line({ amount: -50 })] }),
      record({ mba_number: "hema008", line_items: [line({ amount: -20 })] }),
      record({ clients_id: 9, client_name: "New Co", mba_number: "new001", line_items: [line({ amount: 10 })] }),
    ],
    ctx,
  )
  assert.equal(out.invoices, 0)
  assert.equal(out.firstNumber, null)
  assert.deepEqual(out.leftOut.map((l) => [l.mbaNumber, l.reason.split(",")[0]]), [
    ["hema007", "credit note"],
    ["hema008", "negative total"],
    ["new001", "no Xero contact known for this client yet"],
  ])
  const note = xeroImportEmailNote(out)
  assert.match(note, /key these by hand/)
  assert.match(note, /New Co \(new001\)/)
})

test("cells that look like formulas or hold commas are quoted safely", () => {
  const out = buildXeroImportCsv(
    [record({ campaign_name: "=SUM(A1), big", line_items: [line({ description: 'Say "hi", now' })] })],
    ctx,
  )
  const r = rows(out.csv)[0]!
  assert.ok(!r[col("Reference")]!.startsWith("="))
  assert.match(r[col("*Description")]!, /Say "hi", now/)
})

test("dates", () => {
  assert.equal(xeroDate("2026-02-05"), "05/02/2026")
  assert.equal(monthEndIso("2026-02"), "2026-02-28")
  assert.equal(monthEndIso("2028-02"), "2028-02-29")
})

test("FIN4: a client on one invoice per month gets one number across its campaigns", () => {
  const records = [
    record({ line_items: [line({ amount: 100 })] }),
    record({ mba_number: "hema008", campaign_name: "Summer", po_number: "PO-9", line_items: [line({ amount: 50 })] }),
    record({ clients_id: 2, client_name: "Jayco", mba_number: "jayco023", line_items: [line({ amount: 20 })] }),
  ]
  const out = buildXeroImportCsv(records, { ...ctx, clientMonthGrouping: new Set([1]) })
  const r = rows(out.csv)
  assert.equal(out.invoices, 2)
  const hema = r.filter((x) => x[col("*ContactName")] === "Hema Maps")
  assert.deepEqual(hema.map((x) => x[col("*InvoiceNumber")]), ["INV-1678", "INV-1678"])
  assert.deepEqual(new Set(hema.map((x) => x[col("Reference")])), new Set(["Hema - December 2026 invoice PO PO-9"]))
  assert.deepEqual(hema.map((x) => x[col("*Description")]), ["Always On: Meta - Social", "Summer: Meta - Social"])
  assert.equal(r.find((x) => x[col("*ContactName")] === "Jayco Corporation Pty Ltd")![col("*InvoiceNumber")], "INV-1679")
})
