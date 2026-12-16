import assert from "node:assert/strict"
import test from "node:test"
import { retainerBilledCents, retainerEnding, retainerMonthlyDollars, type RetainerRecord } from "../schedule.js"

const base: RetainerRecord = {
  id: 1, clientId: 25, label: "Media retainer", startMonth: "2026-01", endMonth: null,
  billingFrequency: "quarterly", archived: false,
  amounts: [{ id: 1, fromMonth: "2026-01", amountCents: 3_625_000, atRiskCents: 0 }],
}

test("quarterly bills in the start month and every 3 months after, nothing before", () => {
  assert.equal(retainerBilledCents(base, "2025-12"), 0)
  assert.equal(retainerBilledCents(base, "2026-01"), 3_625_000)
  assert.equal(retainerBilledCents(base, "2026-02"), 0)
  assert.equal(retainerBilledCents(base, "2026-04"), 3_625_000)
  assert.equal(retainerBilledCents(base, "2026-10-01"), 3_625_000)
})

test("end month bills, the month after does not; archived with no end bills nothing", () => {
  const sinch: RetainerRecord = { ...base, billingFrequency: "monthly", startMonth: "2026-08", endMonth: "2026-11",
    amounts: [{ id: 2, fromMonth: "2026-08", amountCents: 750_000, atRiskCents: 0 }] }
  assert.equal(retainerBilledCents(sinch, "2026-11"), 750_000)
  assert.equal(retainerBilledCents(sinch, "2026-12"), 0)
  assert.equal(retainerBilledCents({ ...sinch, archived: true, endMonth: null }, "2026-09"), 0)
})

test("a dated change applies from its month; the paid part leaves the amount at risk out", () => {
  const h: RetainerRecord = { ...base, billingFrequency: "monthly", amounts: [
    { id: 1, fromMonth: "2026-01", amountCents: 1_510_000, atRiskCents: 151_000 },
    { id: 2, fromMonth: "2026-07", amountCents: 1_600_000, atRiskCents: 160_000 },
    { id: 3, fromMonth: "2026-07", amountCents: 1_700_000, atRiskCents: 170_000 },
  ] }
  assert.equal(retainerBilledCents(h, "2026-06"), 1_359_000)
  assert.equal(retainerBilledCents(h, "2026-07"), 1_530_000)
  assert.equal(retainerMonthlyDollars(base, "2026-05"), 12083.33)
})

test("archived: bills through its end month (set at archive), nothing after; with no end, nothing", () => {
  const archived = { ...base, billingFrequency: "monthly" as const, archived: true, endMonth: "2026-03" }
  assert.equal(retainerBilledCents(archived, "2026-03"), 3_625_000)
  assert.equal(retainerBilledCents(archived, "2026-04"), 0)
  assert.equal(retainerBilledCents({ ...archived, endMonth: null }, "2026-01"), 0)
})

test("end alert dates: last day of the end month, notice date when there is one", () => {
  assert.equal(retainerEnding(null, 30), null)
  assert.deepEqual(retainerEnding("2026-11", null), { endDate: "2026-11-30", decideBy: null })
  assert.deepEqual(retainerEnding("2027-02", 30), { endDate: "2027-02-28", decideBy: "2027-01-29" })
})
