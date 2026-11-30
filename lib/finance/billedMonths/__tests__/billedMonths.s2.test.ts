/**
 * S2 A (B56): which months are invoiced, what a new version changes in them,
 * the one decision every publish path calls, and the `keep` carry (V48 A).
 */
import assert from "node:assert/strict"
import test from "node:test"

import { applyRevisionToBillingBlob } from "@/lib/finance/revisions/applyRevisionToBillingBlob"
import { planBillingRevision } from "@/lib/finance/revisions/planBillingRevision"
import type { LockFinanceRecord } from "@/lib/finance/revisions/resolveMonthLocks"
import { penfold022V3Blob } from "@/lib/finance/revisions/__tests__/blobFixtures"
import { DEFAULT_OPTIONS, PENFOLD022_CAMPAIGN, PENFOLD022_V3, linesFromRows } from "@/lib/finance/revisions/__tests__/fixtures"
import type { BillingMonth } from "@/lib/billing/types"

import {
  billingCellsOf,
  checkBilledMonths,
  invoicedMonths,
  invoicedMonthsFromLocks,
  carryHolds,
  carryKeptMonths,
  type BillingCell,
} from "../billedMonths"
import { billedMonthSummary, CREDIT_UNAVAILABLE_REASON, decideBilledMonths, type BilledMonthsCheck } from "../choice"

const rec = (over: Partial<LockFinanceRecord>): LockFinanceRecord => ({
  invoiceKey: null,
  mbaNumber: null,
  billingMonth: null,
  approvedAt: null,
  exportedAt: null,
  matchedXeroInvoiceId: null,
  billed: null,
  billedAt: null,
  xeroStatus: null,
  ...over,
})

const inv = (records: LockFinanceRecord[], periods: Array<{ month: string; status: string }> = [], enforced = false) =>
  invoicedMonths({ mbaNumber: "Test001", records, periods, financePeriodsLockEnforced: enforced })

test("invoiced: sent, matched, billed and a Xero row count; approved and not sent does not", () => {
  const got = inv([
    rec({ invoiceKey: "media:TEST001:2026-07", exportedAt: "2026-08-01" }),
    rec({ invoiceKey: "media:test001:2026-08", matchedXeroInvoiceId: "x1", approvedAt: "2026-08-30" }),
    rec({ invoiceKey: "media:test001:2026-09", billed: true }),
    rec({ invoiceKey: "media:test001:2026-10", billedAt: "2026-10-31" }),
    rec({ invoiceKey: "xero:abc", mbaNumber: "TEST001", billingMonth: "2026-11" }),
    rec({ invoiceKey: "media:test001:2026-12", approvedAt: "2026-12-01" }),
  ])
  assert.deepEqual(
    got.map((m) => [m.month, m.reasons]),
    [
      ["2026-07", ["sent_to_accounts"]],
      ["2026-08", ["xero_matched"]],
      ["2026-09", ["legacy_billed"]],
      ["2026-10", ["legacy_billed"]],
      ["2026-11", ["xero_outside_av"]],
    ],
  )
})

test("invoiced: a voided or deleted Xero invoice does not count, as in the S2 SELECT (B56fix R6)", () => {
  assert.deepEqual(
    inv([
      rec({ invoiceKey: "xero:v1", mbaNumber: "TEST001", billingMonth: "2026-07", xeroStatus: "VOIDED" }),
      rec({ invoiceKey: "xero:d1", mbaNumber: "TEST001", billingMonth: "2026-08", xeroStatus: "deleted" }),
      rec({ invoiceKey: "xero:p1", mbaNumber: "TEST001", billingMonth: "2026-09", xeroStatus: "PAID" }),
      rec({ invoiceKey: "media:test001:2026-10", matchedXeroInvoiceId: "v2", xeroStatus: "VOIDED" }),
      rec({ invoiceKey: "media:test001:2026-11", matchedXeroInvoiceId: "v3", exportedAt: "2026-11-30", xeroStatus: "VOIDED" }),
      rec({ invoiceKey: "media:test001:2026-12", matchedXeroInvoiceId: "a1", xeroStatus: "AUTHORISED" }),
      rec({ invoiceKey: "xero:n1", mbaNumber: "TEST001", billingMonth: "2027-01", xeroStatus: null }),
    ]).map((m) => [m.month, m.reasons]),
    [
      ["2026-09", ["xero_outside_av"]],
      ["2026-11", ["sent_to_accounts"]],
      ["2026-12", ["xero_matched"]],
      ["2027-01", ["xero_outside_av"]],
    ],
  )
})

test("invoiced: other plans' records and keys are ignored", () => {
  assert.deepEqual(
    inv([
      rec({ invoiceKey: "media:test0010:2026-07", exportedAt: "2026-08-01" }),
      rec({ invoiceKey: "xero:abc", mbaNumber: "other001", billingMonth: "2026-07" }),
      rec({ invoiceKey: "sow:test001:2026-07", exportedAt: "2026-08-01" }),
    ]),
    [],
  )
})

test("invoiced: a closed finance period counts only with FINANCE_PERIODS on", () => {
  const periods = [{ month: "2026-06-01", status: "invoiced" }, { month: "2026-05-01", status: "open" }]
  assert.deepEqual(inv([], periods, false), [])
  assert.deepEqual(inv([], periods, true), [{ month: "2026-06", reasons: ["finance_period_locked"] }])
})

test("invoiced from locks keeps only the invoiced reasons", () => {
  assert.deepEqual(
    invoicedMonthsFromLocks([
      { month: "2026-09", reasons: ["past_month", "approved"] },
      { month: "2026-08", reasons: ["past_month", "aa_pack_sent", "xero_matched"] },
      { month: "2027-01", reasons: ["after_campaign"] },
    ]),
    [{ month: "2026-08", reasons: ["xero_matched"] }],
  )
})

const cell = (lineItemId: string, month: string, amountCents: number, component = "media"): BillingCell => ({
  lineItemId,
  component,
  month,
  amountCents,
})
const SEP = [{ month: "2026-09", reasons: ["xero_matched" as const] }]

test("check: the same cells are not a change", () => {
  const base = [cell("t1SM1", "2026-09-01", 1000), cell("t1SM1", "2026-10-01", 500)]
  const r = checkBilledMonths({ invoiced: SEP, base, candidate: [cell("t1SM1", "2026-09", 1000), cell("t1SM1", "2026-10", 999)] })
  assert.deepEqual(r.changedMonths, [])
  assert.equal(r.months[0]!.changed, false)
  assert.equal(r.months[0]!.deltaCents, 0)
})

test("check: a changed amount in an invoiced month is a change with the delta", () => {
  const r = checkBilledMonths({ invoiced: SEP, base: [cell("t1SM1", "2026-09", 1000)], candidate: [cell("t1SM1", "2026-09", 800)] })
  assert.deepEqual(r.changedMonths, ["2026-09"])
  assert.deepEqual(r.months[0], {
    month: "2026-09",
    reasons: ["xero_matched"],
    baseCents: 1000,
    candidateCents: 800,
    deltaCents: -200,
    changed: true,
    lines: [{ lineItemId: "t1SM1", component: "media", baseCents: 1000, candidateCents: 800 }],
  })
  assert.equal(billedMonthSummary(r.months[0]!), "Sep 2026: $10.00 billed, this version $8.00")
})

test("check: money moved between lines with the same total is still a change", () => {
  const r = checkBilledMonths({
    invoiced: SEP,
    base: [cell("t1SM1", "2026-09", 1000), cell("t1SM2", "2026-09", 0)],
    candidate: [cell("t1SM1", "2026-09", 400), cell("t1SM2", "2026-09", 600)],
  })
  assert.deepEqual(r.changedMonths, ["2026-09"])
  assert.equal(r.months[0]!.deltaCents, 0)
  assert.equal(billedMonthSummary(r.months[0]!), "Sep 2026: same total, lines differ")
})

test("check: a decorated line id is the same line; a fee or a new line is a change", () => {
  const base = [cell("billing-socialMedia::t1SM1", "2026-09", 1000)]
  assert.deepEqual(checkBilledMonths({ invoiced: SEP, base, candidate: [cell("t1SM1", "2026-09", 1000)] }).changedMonths, [])
  assert.deepEqual(
    checkBilledMonths({ invoiced: SEP, base, candidate: [cell("t1SM1", "2026-09", 1000), cell("t1SM1", "2026-09", 50, "fee")] })
      .changedMonths,
    ["2026-09"],
  )
  assert.deepEqual(
    checkBilledMonths({ invoiced: SEP, base, candidate: [cell("t1SM1", "2026-09", 1000), cell("t1SM9", "2026-09", 1)] })
      .changedMonths,
    ["2026-09"],
  )
})

test("check: a version that drops an invoiced month's billing changes it", () => {
  const r = checkBilledMonths({ invoiced: SEP, base: [cell("t1SM1", "2026-09", 1000)], candidate: [cell("t1SM1", "2026-10", 1000)] })
  assert.deepEqual(r.changedMonths, ["2026-09"])
  assert.equal(r.months[0]!.candidateCents, 0)
})

const changed: BilledMonthsCheck = checkBilledMonths({
  invoiced: SEP,
  base: [cell("t1SM1", "2026-09", 1000)],
  candidate: [cell("t1SM1", "2026-09", 800)],
})
const unchanged: BilledMonthsCheck = checkBilledMonths({ invoiced: SEP, base: [], candidate: [] })

test("decide: off, or nothing invoiced changes, goes on whatever the choice", () => {
  for (const choice of [null, "keep", "credit"] as const) {
    assert.deepEqual(decideBilledMonths({ on: false, check: changed, choice, choiceAllowed: true }), { kind: "go" })
    assert.deepEqual(decideBilledMonths({ on: true, check: unchanged, choice, choiceAllowed: true }), { kind: "go" })
  }
})

test("decide: on with a change and no choice asks for one", () => {
  const d = decideBilledMonths({ on: true, check: changed, choice: undefined, choiceAllowed: true })
  assert.equal(d.kind, "refuse")
  assert.ok(d.kind === "refuse" && d.code === "BILLED_MONTHS_CHOICE_REQUIRED")
  assert.ok(d.kind === "refuse" && /Sep 2026/.test(d.message) && /keep the billed rows/.test(d.message))
  assert.ok(d.kind === "refuse" && d.billedMonths.length === 1)
})

test("decide: a line-only change with the same month total still asks (B56fix R8, N7)", () => {
  const lineOnly = checkBilledMonths({
    invoiced: SEP,
    base: [cell("t1SM1", "2026-09", 1000), cell("t1SM2", "2026-09", 0)],
    candidate: [cell("t1SM1", "2026-09", 400), cell("t1SM2", "2026-09", 600)],
  })
  assert.equal(lineOnly.months[0]!.deltaCents, 0)
  const d = decideBilledMonths({ on: true, check: lineOnly, choice: null, choiceAllowed: true })
  assert.ok(d.kind === "refuse" && d.code === "BILLED_MONTHS_CHOICE_REQUIRED")
  assert.ok(d.kind === "refuse" && d.billedMonths.map((m) => m.month).join() === "2026-09")
  const stamp = decideBilledMonths({ on: true, check: lineOnly, choice: null, choiceAllowed: false })
  assert.ok(stamp.kind === "refuse" && stamp.code === "BILLED_MONTHS_CHANGED")
})

test("decide: keep keeps the changed months; credit is refused with the S11 reason while billing_credits is off", () => {
  assert.deepEqual(decideBilledMonths({ on: true, check: changed, choice: "keep", choiceAllowed: true }), {
    kind: "keep",
    months: ["2026-09"],
    credit: false,
  })
  const c = decideBilledMonths({ on: true, check: changed, choice: "credit", choiceAllowed: true })
  assert.ok(c.kind === "refuse" && c.code === "BILLED_MONTHS_CREDIT_UNAVAILABLE")
  assert.ok(c.kind === "refuse" && c.message.includes(CREDIT_UNAVAILABLE_REASON))
})

test("decide (S11): with billing_credits on, credit keeps with credit; keep stays keep; a stored version still refuses", () => {
  assert.deepEqual(decideBilledMonths({ on: true, check: changed, choice: "credit", choiceAllowed: true, creditsOn: true }), {
    kind: "keep",
    months: ["2026-09"],
    credit: true,
  })
  assert.deepEqual(decideBilledMonths({ on: true, check: changed, choice: "keep", choiceAllowed: true, creditsOn: true }), {
    kind: "keep",
    months: ["2026-09"],
    credit: false,
  })
  const stamp = decideBilledMonths({ on: true, check: changed, choice: "credit", choiceAllowed: false, creditsOn: true })
  assert.ok(stamp.kind === "refuse" && stamp.code === "BILLED_MONTHS_CHANGED")
})

test("decide: a path that cannot keep refuses a change even with keep", () => {
  const d = decideBilledMonths({ on: true, check: changed, choice: "keep", choiceAllowed: false })
  assert.ok(d.kind === "refuse" && d.code === "BILLED_MONTHS_CHANGED")
})

// Carry (V48 A): penfold022 v3 as the published tip; the new version pulls Dec into Nov.
function candidateBlob(): BillingMonth[] {
  const plan = planBillingRevision({
    lines: linesFromRows(PENFOLD022_V3),
    locks: [],
    currentMonth: "2026-10",
    campaignMonths: PENFOLD022_CAMPAIGN,
    request: { mode: "pull_month", fromMonth: "2026-12", intoMonth: "2026-11" },
    options: DEFAULT_OPTIONS,
  })
  assert.ok(plan.ok)
  const res = applyRevisionToBillingBlob(penfold022V3Blob(), plan.afterCells)
  assert.ok(res.ok)
  return res.blob as BillingMonth[]
}

const dollarCell = (lineItemId: string, month: string, dollars: number, component = "media"): BillingCell =>
  cell(lineItemId, month, Math.round(dollars * 100), component)

/** Carry one plan: Sep invoiced (or `invoiced`), Oct and Nov open. */
function carry(
  base: BillingCell[],
  candidate: BillingCell[],
  openMonths = ["2026-10", "2026-11"],
  opts: { credit?: boolean; invoiced?: string[] } = {},
) {
  const invoiced = opts.invoiced ?? ["2026-09"]
  const check = checkBilledMonths({ invoiced: invoiced.map((month) => ({ month, reasons: ["sent_to_accounts" as const] })), base, candidate })
  return carryKeptMonths({
    invoiced,
    changed: check.months.filter((m) => m.changed),
    base,
    candidate,
    openMonths,
    scopeMonths: null,
    credit: opts.credit,
    creditsOn: opts.credit,
  })
}

const billed = (months: Array<{ month: string; amount: number }>) => months.reduce((s, m) => s + m.amount, 0)

test("carry (C-322 probe): a $6,100 line moved out of an invoiced month bills $6,100, not $9,100", () => {
  // Tip: Sep $3,000 (invoiced), Oct $3,100. New version: Sep $0, Oct $6,100.
  const out = carry([dollarCell("L1", "2026-09", 3000), dollarCell("L1", "2026-10", 3100)], [dollarCell("L1", "2026-10", 6100)])
  assert.ok(out.ok)
  assert.deepEqual(out.overrides, [
    {
      lineItemId: "L1",
      component: "media",
      months: [
        { month: "2026-09", amount: 3000 },
        { month: "2026-10", amount: 3100 },
      ],
      reason: "V48 carry from Sep 2026",
    },
  ])
  assert.equal(billed(out.overrides[0]!.months), 6100)
})

test("carry (C-322 probe): a $6,100 line moved into an invoiced month bills $6,100, not $3,100", () => {
  // Tip: Sep $3,000 (invoiced), Oct $3,100. New version: Sep $6,100, Oct $0.
  const out = carry([dollarCell("L1", "2026-09", 3000), dollarCell("L1", "2026-10", 3100)], [dollarCell("L1", "2026-09", 6100)])
  assert.ok(out.ok)
  assert.deepEqual(out.overrides[0]!.months, [
    { month: "2026-09", amount: 3000 },
    { month: "2026-10", amount: 3100 },
  ])
})

test("carry: a new line with a burst in an invoiced month bills it in the first open month", () => {
  const out = carry([dollarCell("L1", "2026-09", 1000)], [dollarCell("L1", "2026-09", 1000), dollarCell("L2", "2026-09", 500)])
  assert.ok(out.ok)
  assert.deepEqual(out.overrides, [
    { lineItemId: "L2", component: "media", months: [{ month: "2026-09", amount: 0 }, { month: "2026-10", amount: 500 }], reason: "V48 carry from Sep 2026" },
  ])
})

test("carry: a reduction comes off the open months in order, down to $0", () => {
  // Tip Sep $3,000. New version: Sep $1,000, Oct $500, Nov $700 (total $2,200, $800 less than invoiced).
  const out = carry(
    [dollarCell("L1", "2026-09", 3000)],
    [dollarCell("L1", "2026-09", 1000), dollarCell("L1", "2026-10", 500), dollarCell("L1", "2026-11", 700)],
  )
  assert.ok(!out.ok)
  // $2,200 total, $3,000 invoiced: $800 can't be placed (only credits could).
  assert.ok(!out.ok && out.code === "BILLED_MONTHS_KEEP_FAILED" && /\$800\.00/.test(out.message) && /S11/.test(out.message))

  const ok = carry([dollarCell("L1", "2026-09", 3000)], [dollarCell("L1", "2026-09", 1000), dollarCell("L1", "2026-10", 1500), dollarCell("L1", "2026-11", 1000)])
  assert.ok(ok.ok)
  assert.deepEqual(ok.overrides[0]!.months, [
    { month: "2026-09", amount: 3000 },
    { month: "2026-10", amount: 0 },
    { month: "2026-11", amount: 500 },
  ])
})

test("carry: fee carries by its own cells; an ad serving change in an invoiced month refuses (C-444)", () => {
  const fee = carry([dollarCell("L1", "2026-09", 100, "fee")], [dollarCell("L1", "2026-10", 100, "fee")])
  assert.ok(fee.ok)
  assert.deepEqual(
    fee.overrides.map((o) => [o.component, o.months]),
    [["fee", [{ month: "2026-09", amount: 100 }, { month: "2026-10", amount: 0 }]]],
  )
  const adServing = carry(
    [dollarCell("L1", "2026-09", 100, "fee"), dollarCell("L1", "2026-09", 20, "adserving")],
    [dollarCell("L1", "2026-10", 100, "fee"), dollarCell("L1", "2026-10", 20, "adserving")],
  )
  assert.ok(!adServing.ok && adServing.code === "BILLED_MONTHS_KEEP_FAILED" && /ad serving/.test(adServing.message) && /L1/.test(adServing.message))
})

test("carry: no open month refuses with the line named; a campaign row refuses; a month outside a partial MBA refuses", () => {
  const none = carry([dollarCell("L1", "2026-09", 3000)], [dollarCell("L1", "2026-10", 3000)], [])
  assert.ok(!none.ok && none.code === "BILLED_MONTHS_NO_OPEN_MONTH" && /L1/.test(none.message))

  const header = carry([dollarCell("__service__fees", "2026-09", 100, "fee")], [dollarCell("L1", "2026-09", 100, "fee")])
  assert.ok(!header.ok && header.code === "BILLED_MONTHS_KEEP_FAILED")

  const base = [dollarCell("L1", "2026-09", 3000)]
  const candidate = [dollarCell("L1", "2026-10", 3000)]
  const check = checkBilledMonths({ invoiced: [{ month: "2026-09", reasons: ["sent_to_accounts"] }], base, candidate })
  const scoped = carryKeptMonths({
    invoiced: ["2026-09"],
    changed: check.months.filter((m) => m.changed),
    base,
    candidate,
    openMonths: ["2026-10"],
    scopeMonths: ["2026-10"],
  })
  assert.ok(!scoped.ok && /outside this MBA/.test(scoped.message))
})

test("carry: penfold022 pulling Dec into an invoiced Nov carries the pulled money back to Dec; every line total holds", () => {
  const base = billingCellsOf(penfold022V3Blob())!
  const candidate = billingCellsOf(candidateBlob())!
  const check = checkBilledMonths({ invoiced: [{ month: "2026-11", reasons: ["sent_to_accounts"] }], base, candidate })
  assert.deepEqual(check.changedMonths, ["2026-11"])
  const out = carryKeptMonths({
    invoiced: ["2026-11"],
    changed: check.months.filter((m) => m.changed),
    base,
    candidate,
    openMonths: ["2026-12"],
    scopeMonths: null,
  })
  assert.ok(out.ok)
  assert.ok(out.overrides.length > 0)
  for (const o of out.overrides) {
    const key = (c: BillingCell) => c.lineItemId === o.lineItemId && c.component === o.component
    const total = (cells: BillingCell[]) => cells.filter(key).reduce((s, c) => s + c.amountCents, 0)
    assert.equal(Math.round(billed(o.months) * 100), total(candidate), `${o.lineItemId} ${o.component} total`)
    const nov = o.months.find((m) => m.month === "2026-11")?.amount ?? 0
    assert.equal(Math.round(nov * 100), base.filter((c) => key(c) && String(c.month).startsWith("2026-11")).reduce((s, c) => s + c.amountCents, 0))
  }
  // The read-back passes on cells that bill the overrides, and fails on the candidate as it was.
  const after: BillingCell[] = out.overrides.flatMap((o) => o.months.map((m) => dollarCell(o.lineItemId, m.month, m.amount, o.component)))
  assert.ok(carryHolds({ overrides: out.overrides, invoiced: ["2026-11"], base, after }))
  assert.ok(!carryHolds({ overrides: out.overrides, invoiced: ["2026-11"], base, after: candidate }))
})

/** The billing cells the carried overrides bill. */
const candidateFrom = (overrides: Array<{ lineItemId: string; component: string; months: Array<{ month: string; amount: number }> }>) =>
  overrides.flatMap((o) => o.months.map((m) => dollarCell(o.lineItemId, m.month, m.amount, o.component)))

test("carry (S11): a cut below what is invoiced is credited only with credit; open months absorb first", () => {
  // Tip Sep $3,000 invoiced. New version: Sep $1,000, Oct $500, Nov $700 ($2,200 total).
  const base = [dollarCell("L1", "2026-09", 3000)]
  const candidate = [dollarCell("L1", "2026-09", 1000), dollarCell("L1", "2026-10", 500), dollarCell("L1", "2026-11", 700)]
  const keep = carry(base, candidate)
  assert.ok(!keep.ok && /not switched on yet \(S11\)/.test(keep.message))
  const out = carry(base, candidate, undefined, { credit: true })
  assert.ok(out.ok)
  // Oct and Nov go to $0 first, then Sep comes down by the $800 left: the credit note.
  assert.deepEqual(out.overrides[0]!.months, [
    { month: "2026-09", amount: 2200 },
    { month: "2026-10", amount: 0 },
    { month: "2026-11", amount: 0 },
  ])
  assert.equal(out.overrides[0]!.reason, "V48 carry from Sep 2026, credit against Sep 2026")
  assert.deepEqual(out.credits, [{ lineItemId: "L1", component: "media", month: "2026-09", cents: 80_000 }])
  // The line bills its total once: $3,000 invoiced less the $800 credit, plus $0.
  assert.equal(billed(out.overrides[0]!.months), 2200)
  assert.ok(carryHolds({ overrides: out.overrides, invoiced: ["2026-09"], base, after: candidateFrom(out.overrides), credits: out.credits }))
  assert.ok(!carryHolds({ overrides: out.overrides, invoiced: ["2026-09"], base, after: candidateFrom(out.overrides) }))
})

test("carry (S11): a line cut to $0 with no open month is credited in full; nothing credited when keep would do", () => {
  const out = carry([dollarCell("L1", "2026-09", 3000)], [], [], { credit: true })
  assert.ok(out.ok)
  assert.deepEqual(out.credits, [{ lineItemId: "L1", component: "media", month: "2026-09", cents: 300_000 }])
  assert.deepEqual(out.overrides[0]!.months, [{ month: "2026-09", amount: 0 }])
  // Money added with no open month still has nowhere to go.
  const added = carry([dollarCell("L1", "2026-09", 3000)], [dollarCell("L1", "2026-09", 4000)], [], { credit: true })
  assert.ok(!added.ok && added.code === "BILLED_MONTHS_NO_OPEN_MONTH")
  // The C-322 probe needs no credit even when credit is chosen.
  const probe = carry([dollarCell("L1", "2026-09", 3000), dollarCell("L1", "2026-10", 3100)], [dollarCell("L1", "2026-10", 6100)], undefined, { credit: true })
  assert.ok(probe.ok)
  assert.deepEqual(probe.credits, [])
  assert.equal(probe.overrides[0]!.reason, "V48 carry from Sep 2026")
})

test("carry (S11): two invoiced months are credited where the new version cut them, latest first, then down to $0", () => {
  // Tip Aug $3,000 and Sep $3,100 invoiced, no open month. New: Aug $2,000, Sep $2,000 ($4,000).
  const base = [dollarCell("L1", "2026-08", 3000), dollarCell("L1", "2026-09", 3100)]
  const out = carry(base, [dollarCell("L1", "2026-08", 2000), dollarCell("L1", "2026-09", 2000)], [], { credit: true, invoiced: ["2026-08", "2026-09"] })
  assert.ok(out.ok)
  assert.deepEqual(out.credits, [
    { lineItemId: "L1", component: "media", month: "2026-09", cents: 110_000 },
    { lineItemId: "L1", component: "media", month: "2026-08", cents: 100_000 },
  ])
  // New: Aug $0, Sep $1,000: each month comes down to what the new version bills there, $5,100 credited.
  const deeper = carry(base, [dollarCell("L1", "2026-09", 1000)], [], { credit: true, invoiced: ["2026-08", "2026-09"] })
  assert.ok(deeper.ok)
  assert.equal(deeper.credits.reduce((s, c) => s + c.cents, 0), 510_000)
  assert.deepEqual(deeper.overrides[0]!.months, [
    { month: "2026-08", amount: 0 },
    { month: "2026-09", amount: 1000 },
  ])
  // Fee is credited by its own cells.
  const fee = carry([dollarCell("L1", "2026-09", 100, "fee")], [dollarCell("L1", "2026-09", 40, "fee")], [], { credit: true })
  assert.ok(fee.ok)
  assert.deepEqual(fee.credits, [{ lineItemId: "L1", component: "fee", month: "2026-09", cents: 6_000 }])
})
