import assert from "node:assert/strict"
import test from "node:test"

import type { MbaMaster } from "../../../xero/matchMba.js"
import {
  matchXeroInvoicesToAppRecords,
  staleAutoLinks,
  type AppBillingMatchRecord,
  type XeroBillingMatchInvoice,
} from "../xeroBillingMatch.js"

const masters: MbaMaster[] = [{ id: 1, mba_number: "PENFOLD018" }]

function record(partial: Partial<AppBillingMatchRecord> & Pick<AppBillingMatchRecord, "invoiceKey">): AppBillingMatchRecord {
  return {
    clientsId: 7,
    billingType: "media",
    mbaNumber: "PENFOLD018",
    scopeId: null,
    billingMonth: "2026-07",
    approvedAmountCents: 10_000,
    scheduleMonthCents: null,
    legacyBilledCents: null,
    ...partial,
  }
}

function invoice(partial: Partial<XeroBillingMatchInvoice> & Pick<XeroBillingMatchInvoice, "xeroInvoiceId">): XeroBillingMatchInvoice {
  return {
    status: "AUTHORISED",
    issueDate: "2026-07-15",
    referenceRaw: "(PENFOLD018)",
    firstLineDescription: null,
    subTotalCents: 10_000,
    linkedClientId: 7,
    ...partial,
  }
}

test("Q871: a reference token matches the invoice's own issue month only", () => {
  const adjacentOnly = matchXeroInvoicesToAppRecords({
    masters,
    invoices: [invoice({ xeroInvoiceId: "inv-adj" })],
    records: [record({ invoiceKey: "media:PENFOLD018:2026-06", billingMonth: "2026-06" })],
  })
  assert.deepEqual(adjacentOnly[0], { kind: "suggestion", xeroInvoiceId: "inv-adj", reason: "token_no_record_in_window" })

  const both = matchXeroInvoicesToAppRecords({
    masters,
    invoices: [invoice({ xeroInvoiceId: "inv-exact" })],
    records: [
      record({ invoiceKey: "media:PENFOLD018:2026-06", billingMonth: "2026-06" }),
      record({ invoiceKey: "media:PENFOLD018:2026-07", billingMonth: "2026-07" }),
    ],
  })
  assert.equal(both[0]?.kind, "stamp")
  if (both[0]?.kind === "stamp") {
    assert.deepEqual(both[0].invoiceKeys, ["media:PENFOLD018:2026-07"])
  }
})

test("N app records stamp one Xero invoice when their expected totals sum to sub_total within $1", () => {
  const decisions = matchXeroInvoicesToAppRecords({
    masters,
    invoices: [
      invoice({
        xeroInvoiceId: "inv-sum",
        referenceRaw: "July media",
        subTotalCents: 10_050,
      }),
    ],
    records: [
      record({
        invoiceKey: "media:PENFOLD018:2026-07:a",
        approvedAmountCents: 4_000,
      }),
      record({
        invoiceKey: "media:PENFOLD018:2026-07:b",
        mbaNumber: "OTHER001",
        approvedAmountCents: 6_000,
      }),
    ],
  })
  assert.equal(decisions[0]?.kind, "stamp")
  if (decisions[0]?.kind === "stamp") {
    assert.deepEqual(decisions[0].invoiceKeys, [
      "media:PENFOLD018:2026-07:a",
      "media:PENFOLD018:2026-07:b",
    ])
    assert.equal(decisions[0].drift, "auto_adopted")
    assert.equal(decisions[0].adoptCents, null)
  }
})

test("auto-adopts at $0.99 and leaves Differs at $1.01", () => {
  const row = record({ invoiceKey: "media:PENFOLD018:2026-07" })
  const adoptRun = matchXeroInvoicesToAppRecords({
    masters,
    invoices: [invoice({ xeroInvoiceId: "inv-adopt", subTotalCents: 10_099 })],
    records: [row],
  })
  const differsRun = matchXeroInvoicesToAppRecords({
    masters,
    invoices: [invoice({ xeroInvoiceId: "inv-differs", subTotalCents: 10_101 })],
    records: [row],
  })
  const adopt = adoptRun[0]
  const differs = differsRun[0]
  assert.equal(adopt?.kind, "stamp")
  assert.equal(differs?.kind, "stamp")
  if (adopt?.kind === "stamp") {
    assert.equal(adopt.drift, "auto_adopted")
    assert.equal(adopt.adoptCents, 10_099)
    assert.equal(adopt.expected[0]?.source, "approved_snapshot")
  }
  if (differs?.kind === "stamp") {
    assert.equal(differs.drift, "differs")
    assert.equal(differs.adoptCents, null)
  }
})

test("DELETED unlinks and does not stamp", () => {
  const decisions = matchXeroInvoicesToAppRecords({
    masters,
    invoices: [invoice({ xeroInvoiceId: "inv-dead", status: "DELETED" })],
    records: [record({ invoiceKey: "media:PENFOLD018:2026-07" })],
  })
  assert.equal(decisions.length, 1)
  assert.deepEqual(decisions[0], { kind: "unlink", xeroInvoiceId: "inv-dead", status: "DELETED" })
})

test("Q871: no month borrowing, with or without a PO (PENFOLD016 and client-linked shapes)", () => {
  const pf16: MbaMaster[] = [{ id: 3, mba_number: "PENFOLD016" }]
  const bare = matchXeroInvoicesToAppRecords({
    masters: pf16,
    invoices: [
      invoice({ xeroInvoiceId: "inv-1422", issueDate: "2026-08-26", referenceRaw: "Penfolds - Father's Day 2027 (PENFOLD016) | 1010438", subTotalCents: 457_143 }),
    ],
    records: [record({ invoiceKey: "media:PENFOLD016:2026-09", mbaNumber: "PENFOLD016", billingMonth: "2026-09", approvedAmountCents: 1_424_572 })],
  })
  assert.equal(bare[0]?.kind, "suggestion")

  const po = matchXeroInvoicesToAppRecords({
    masters: pf16,
    invoices: [invoice({ xeroInvoiceId: "inv-aug", issueDate: "2026-08-26", referenceRaw: "(PENFOLD016) | PO 1010438", subTotalCents: 457_143 })],
    records: [
      record({ invoiceKey: "media:PENFOLD016:2026-08", mbaNumber: "PENFOLD016", billingMonth: "2026-08", approvedAmountCents: 457_143 }),
      record({ invoiceKey: "media:PENFOLD016:2026-09", mbaNumber: "PENFOLD016", billingMonth: "2026-09", approvedAmountCents: 457_143 }),
    ],
  })
  assert.equal(po[0]?.kind, "stamp")
  if (po[0]?.kind === "stamp") assert.deepEqual(po[0].invoiceKeys, ["media:PENFOLD016:2026-08"])

  const clientLinked = matchXeroInvoicesToAppRecords({
    masters,
    invoices: [invoice({ xeroInvoiceId: "inv-d", issueDate: "2026-08-31", referenceRaw: "Media Buy 1" })],
    records: [record({ invoiceKey: "media:PENFOLD018:2026-09", billingMonth: "2026-09" })],
  })
  assert.equal(clientLinked[0]?.kind, "suggestion")
})

test("Q871: in-arrears billing (hartm001 shape) links each invoice to its own month only", () => {
  const h: MbaMaster[] = [{ id: 3, mba_number: "hartm001" }]
  const invoices = [
    invoice({ xeroInvoiceId: "inv-1447", issueDate: "2026-08-31", referenceRaw: "MoliCare - Annual Performance | hartm001", subTotalCents: 6_226_755 }),
    invoice({ xeroInvoiceId: "inv-1484", issueDate: "2026-09-30", referenceRaw: "MoliCare - Annual Performance | hartm001", subTotalCents: 5_805_773 }),
  ]
  const sep = record({ invoiceKey: "media:hartm001:2026-09", mbaNumber: "hartm001", billingMonth: "2026-09", approvedAmountCents: 5_805_773, matchedBy: "auto" })
  const oct = record({ invoiceKey: "media:hartm001:2026-10", mbaNumber: "hartm001", billingMonth: "2026-10", approvedAmountCents: 5_329_205, matchedBy: null })

  const out = matchXeroInvoicesToAppRecords({ masters: h, invoices, records: [sep, oct] })
  assert.equal(out.find((d) => d.xeroInvoiceId === "inv-1447")?.kind, "suggestion")
  const inv1484 = out.find((d) => d.xeroInvoiceId === "inv-1484")
  assert.equal(inv1484?.kind, "stamp")
  if (inv1484?.kind === "stamp") assert.deepEqual(inv1484.invoiceKeys, ["media:hartm001:2026-09"])

  // An explained row is never a candidate either (Q878).
  const explained = matchXeroInvoicesToAppRecords({ masters: h, invoices, records: [{ ...sep, resolution: "explained" }, oct] })
  assert.equal(explained.find((d) => d.xeroInvoiceId === "inv-1484")?.kind, "suggestion")

  // A manual row is never a candidate.
  const held = matchXeroInvoicesToAppRecords({ masters: h, invoices, records: [{ ...sep, matchedBy: "manual" }, oct] })
  assert.equal(held.find((d) => d.xeroInvoiceId === "inv-1484")?.kind, "suggestion")
})

test("Q871: staleAutoLinks returns only automatic links this run did not choose", () => {
  const decisions = matchXeroInvoicesToAppRecords({
    masters,
    invoices: [invoice({ xeroInvoiceId: "inv-jul" })],
    records: [record({ invoiceKey: "media:PENFOLD018:2026-07" }), record({ invoiceKey: "media:PENFOLD018:2026-08", billingMonth: "2026-08" })],
  })
  const current = [
    { invoiceKey: "media:PENFOLD018:2026-07", matchedBy: "auto", matchedXeroInvoiceId: "inv-jul" },
    { invoiceKey: "media:PENFOLD018:2026-08", matchedBy: "auto", matchedXeroInvoiceId: "inv-jun" },
    { invoiceKey: "media:PENFOLD018:2026-09", matchedBy: "manual", matchedXeroInvoiceId: "inv-x" },
    { invoiceKey: "media:PENFOLD018:2026-10", matchedBy: null, matchedXeroInvoiceId: null },
    { invoiceKey: "media:PENFOLD018:2026-11", matchedBy: "auto", matchedXeroInvoiceId: "inv-y", resolution: "explained" },
  ]
  assert.deepEqual(
    staleAutoLinks(decisions, current).map((c) => c.invoiceKey),
    ["media:PENFOLD018:2026-08"],
  )
})
