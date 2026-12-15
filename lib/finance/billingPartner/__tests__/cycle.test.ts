/**
 * Billing-partner month: up to the 28th Sydney, the current month; from the
 * 29th, the next month. The pack shows that month's 17th, 24th, 26th and 28th.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  aaCycleDates,
  billingMonthLabel,
  defaultBillingMonth,
  monthsChangedLabel,
  packSummaryFileName,
  packZipFileName,
} from "@/lib/finance/billingPartner/cycle"

test("up to the 28th the cycle is the current Sydney month", () => {
  // 16 Oct 2026 23:00 Sydney (AEDT, UTC+11).
  assert.equal(defaultBillingMonth(new Date("2026-10-16T12:00:00.000Z")), "2026-10-01")
  // 17 Oct 2026 00:00 Sydney: the pack day keeps the same month.
  assert.equal(defaultBillingMonth(new Date("2026-10-16T13:00:00.000Z")), "2026-10-01")
  // 28 Oct 2026 23:00 Sydney.
  assert.equal(defaultBillingMonth(new Date("2026-10-28T12:00:00.000Z")), "2026-10-01")
})

test("from the 29th the cycle is the next month, including a year rollover", () => {
  // 29 Oct 2026 00:00 Sydney.
  assert.equal(defaultBillingMonth(new Date("2026-10-28T13:00:00.000Z")), "2026-11-01")
  // 29 Dec 2026 00:00 Sydney (AEDT).
  assert.equal(defaultBillingMonth(new Date("2026-12-28T13:00:00.000Z")), "2027-01-01")
})

test("a month shows the four Advertising Associates dates", () => {
  assert.deepEqual(aaCycleDates("2026-11"), [
    { day: 17, ymd: "2026-11-17" },
    { day: 24, ymd: "2026-11-24" },
    { day: 26, ymd: "2026-11-26" },
    { day: 28, ymd: "2026-11-28" },
  ])
  assert.equal(billingMonthLabel("2026-11-01"), "November 2026")
})

test("months changed names the comparison version", () => {
  assert.equal(monthsChangedLabel(null, null), "Not available")
  assert.equal(monthsChangedLabel([], null), "None")
  assert.equal(
    monthsChangedLabel(["2026-10"], { versionNumber: 5, basis: "previous_published" }),
    "2026-10 vs v5 (pre-pack)",
  )
  assert.equal(
    monthsChangedLabel(null, { versionNumber: 4, basis: "sent_pack" }),
    "Not available vs v4 (sent)",
  )
})

test("pack file names use the month label and the Sydney build date", () => {
  assert.equal(packSummaryFileName("2026-11-01"), "AA pack summary November 2026.xlsx")
  assert.equal(
    packZipFileName("2026-11-01", new Date("2026-10-19T07:00:00.000Z")),
    "AA pack November 2026 2026-10-19.zip",
  )
})
