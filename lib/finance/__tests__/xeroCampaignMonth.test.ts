import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { buildCampaignMonths, needsAction, type CmInvoice, type CmRecord } from "../xeroCampaignMonth"

const TODAY = "2026-12-21"

function rec(p: Partial<CmRecord> & Pick<CmRecord, "invoiceKey" | "billingMonth">): CmRecord {
  return {
    clientId: 7,
    mbaNumber: "PENFOLD020",
    approvedAmountCents: null,
    scheduleMonthCents: null,
    legacyBilledCents: null,
    resolution: null,
    matchedBy: null,
    matchedXeroInvoiceId: null,
    ...p,
  }
}

function inv(p: Partial<CmInvoice> & Pick<CmInvoice, "xeroInvoiceId" | "issueDate" | "subTotalCents">): CmInvoice {
  return { invoiceNumber: p.xeroInvoiceId.toUpperCase(), status: "AUTHORISED", campaign: "PENFOLD020", clientId: 7, contactName: "Penfolds", ...p }
}

const find = (months: ReturnType<typeof buildCampaignMonths>, key: string) => {
  const hit = months.find((m) => m.key === key)
  assert.ok(hit, `no group ${key}`)
  return hit
}

describe("buildCampaignMonths", () => {
  it("adds up many invoices for one campaign month (PENFOLD020 Nov, 10 invoices, +$178.80)", () => {
    const invoices = Array.from({ length: 10 }, (_, i) =>
      inv({ xeroInvoiceId: `inv-${i}`, issueDate: "2026-11-30", subTotalCents: 1_000_000 + i }),
    )
    const total = invoices.reduce((n, i) => n + i.subTotalCents, 0)
    const months = buildCampaignMonths({
      todayYmd: TODAY,
      records: [rec({ invoiceKey: "media:PENFOLD020:2026-11", billingMonth: "2026-11", approvedAmountCents: total - 17_880 })],
      invoices,
    })
    const nov = find(months, "c:penfold020|2026-11")
    assert.equal(nov.kind, "differs")
    assert.equal(nov.gapCents, 17_880)
    assert.equal(nov.invoices.length, 10)
    assert.match(nov.reason, /10 invoices: INV-0, INV-1 … INV-9, \$178\.80 over in total\./)
  })

  it("compares each invoice with its own month, matching case-insensitively (BICAU002 shape)", () => {
    const months = buildCampaignMonths({
      todayYmd: TODAY,
      records: [
        rec({ invoiceKey: "media:BICAU002:2026-09", mbaNumber: "BICAU002", billingMonth: "2026-09", approvedAmountCents: 3_027_021 }),
        rec({ invoiceKey: "media:BICAU002:2026-10", mbaNumber: "BICAU002", billingMonth: "2026-10", approvedAmountCents: 3_009_577 }),
      ],
      invoices: [
        inv({ xeroInvoiceId: "inv-1429", issueDate: "2026-09-30", subTotalCents: 3_027_021, campaign: "bicau002" }),
        inv({ xeroInvoiceId: "inv-1517", issueDate: "2026-10-31", subTotalCents: 3_009_577, campaign: "BICAU002" }),
      ],
    })
    assert.deepEqual(months.map((m) => m.kind), ["agrees", "agrees"])
    assert.equal(months.some(needsAction), false)
  })

  it("labels neighbouring months that cancel out as billed early or late (BICAU006 Oct and Nov)", () => {
    const months = buildCampaignMonths({
      todayYmd: TODAY,
      records: [
        rec({ invoiceKey: "media:BICAU006:2026-10", mbaNumber: "BICAU006", billingMonth: "2026-10", approvedAmountCents: 10_000_000 }),
        rec({ invoiceKey: "media:BICAU006:2026-11", mbaNumber: "BICAU006", billingMonth: "2026-11", approvedAmountCents: 8_241_761 }),
      ],
      invoices: [inv({ xeroInvoiceId: "inv-1519", issueDate: "2026-10-31", subTotalCents: 18_345_784, campaign: "BICAU006" })],
    })
    const oct = find(months, "c:bicau006|2026-10")
    const nov = find(months, "c:bicau006|2026-11")
    assert.equal(oct.pairedMonth, "2026-11")
    assert.equal(nov.pairedMonth, "2026-10")
    assert.equal(nov.kind, "not_in_xero")
    assert.match(oct.reason, /Oct 2026 and Nov 2026 were billed together\. Gap across both months: \+\$1,040\.23\./)
  })

  it("lists app billing with no invoice only once its month has ended (Q875)", () => {
    const months = buildCampaignMonths({
      todayYmd: TODAY,
      records: [
        rec({ invoiceKey: "media:JAYCO017:2026-09", mbaNumber: "JAYCO017", billingMonth: "2026-09", approvedAmountCents: 9_924_200 }),
        rec({ invoiceKey: "media:JAYCO017:2026-12", mbaNumber: "JAYCO017", billingMonth: "2026-12", approvedAmountCents: 9_924_200 }),
      ],
      invoices: [],
    })
    assert.deepEqual(months.map((m) => m.key), ["c:jayco017|2026-09"])
    assert.equal(months[0]!.kind, "not_in_xero")
  })

  it("groups no-MBA invoices and records by client and month, and an unknown contact on its own", () => {
    const months = buildCampaignMonths({
      todayYmd: TODAY,
      records: [rec({ invoiceKey: "retainer:7:2026-11", mbaNumber: null, billingMonth: "2026-11", approvedAmountCents: 1_208_300 })],
      invoices: [
        inv({ xeroInvoiceId: "inv-r", issueDate: "2026-11-30", subTotalCents: 1_208_300, campaign: null }),
        inv({ xeroInvoiceId: "inv-1618", issueDate: "2026-11-30", subTotalCents: 1_359_000, campaign: null, clientId: null, contactName: "Paul Hartmann" }),
      ],
    })
    assert.equal(find(months, "k:7|2026-11").kind, "agrees")
    const orphan = find(months, "x:paul hartmann|2026-11")
    assert.equal(orphan.kind, "no_campaign")
    assert.equal(orphan.nextStep, "Add the MBA in Xero or assign it in AV.")
  })

  it("an MBA invoice in a month with no AV billing says so", () => {
    const months = buildCampaignMonths({
      todayYmd: TODAY,
      records: [],
      invoices: [inv({ xeroInvoiceId: "inv-x", issueDate: "2026-10-15", subTotalCents: 500_000, campaign: "STRMEA001" })],
    })
    assert.equal(months[0]!.kind, "no_av_billing")
    assert.match(months[0]!.reason, /no AV billing in Oct 2026/)
  })

  it("a hand link pulls its invoice (even one dated before Sep 2026) into the record's group; explained holds while the gap holds", () => {
    const months = buildCampaignMonths({
      todayYmd: TODAY,
      records: [
        rec({
          invoiceKey: "media:PENFOLD020:2026-10",
          billingMonth: "2026-10",
          approvedAmountCents: 500_000,
          matchedBy: "manual",
          matchedXeroInvoiceId: "inv-m",
          resolution: "explained",
          explainedGapCents: -50_000,
        }),
      ],
      invoices: [inv({ xeroInvoiceId: "inv-m", issueDate: "2026-08-20", subTotalCents: 450_000, campaign: null })],
    })
    assert.equal(months.length, 1)
    assert.equal(months[0]!.kind, "differs")
    assert.equal(months[0]!.resolved, true)
    assert.equal(needsAction(months[0]!), false)
  })

  it("an explained month opens again when its gap moves by more than $1", () => {
    const months = buildCampaignMonths({
      todayYmd: TODAY,
      records: [rec({ invoiceKey: "k", billingMonth: "2026-10", approvedAmountCents: 500_000, resolution: "explained", explainedGapCents: -50_000 })],
      invoices: [inv({ xeroInvoiceId: "a", issueDate: "2026-10-31", subTotalCents: 400_000 })],
    })
    assert.equal(months[0]!.resolved, false)
    assert.equal(needsAction(months[0]!), true)
  })

  it("leaves out months before September 2026, voided invoices and $0 invoices", () => {
    const months = buildCampaignMonths({
      todayYmd: TODAY,
      records: [rec({ invoiceKey: "media:PENFOLD020:2026-08", billingMonth: "2026-08", approvedAmountCents: 100 })],
      invoices: [
        inv({ xeroInvoiceId: "aug", issueDate: "2026-08-31", subTotalCents: 100 }),
        inv({ xeroInvoiceId: "void", issueDate: "2026-10-31", subTotalCents: 100, status: "VOIDED" }),
        inv({ xeroInvoiceId: "zero", issueDate: "2026-10-31", subTotalCents: 0 }),
      ],
    })
    assert.deepEqual(months, [])
  })
})
