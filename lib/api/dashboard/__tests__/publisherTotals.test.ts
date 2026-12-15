import assert from "node:assert/strict"
import test from "node:test"

import { publisherTotalsFromVersions } from "@/lib/api/dashboard/publisherTotals"
import type { Publisher } from "@/lib/types/publisher"

const pub = (over: Partial<Publisher>): Publisher =>
  ({ id: 1, publisher_name: "Nine", publisherid: "nine", publishertype: "direct", billingagency: "advertising associates", financecode: "", pub_television: true, ...over }) as Publisher

const version = (over: Record<string, unknown>) => ({
  mba_number: "kk014",
  mp_client_name: "Krusty Krab",
  campaign_start_date: "2026-11-01",
  campaign_end_date: "2027-01-31",
  delivery_schedule: [
    { monthYear: "December 2026", mediaTypes: [{ mediaType: "Television", lineItems: [{ header1: "Nine", amount: "1000" }, { header1: "Ten", amount: "50" }] }] },
    { monthYear: "December 2025", mediaTypes: [{ mediaType: "Television", lineItems: [{ header1: "Nine", amount: "999" }] }] },
    { monthYear: "January 2027", mediaTypes: [{ mediaType: "Radio", lineItems: [{ header1: "Nine", amount: "70" }] }] },
  ],
  ...over,
})

test("sums FY spend on the publisher's media types, with clients, live campaigns and latest start", () => {
  const totals = publisherTotalsFromVersions(
    [pub({}), pub({ id: 2, publisher_name: "Seven West Media", publisherid: "seven" })],
    {
      kk014: version({}),
      bbb1: version({ mba_number: "bbb1", mp_client_name: "Bikini Bottom Bank", campaign_start_date: "2027-01-06", campaign_end_date: "2027-03-01" }),
    },
    new Date(2026, 11, 15),
    "2026-12-15",
  )
  // Radio is not ticked for Nine, the December 2025 month is outside the FY, "Ten" is neither publisher's name or id.
  assert.deepEqual(totals.get(1), { bookedFy: 2000, clients: 2, live: 1, latestStart: "2027-01-06" })
  assert.equal(totals.has(2), false)
})

test("a line carrying the catalogue id matches by id, whatever its name", () => {
  const totals = publisherTotalsFromVersions(
    [pub({})],
    { kk014: version({ delivery_schedule: [{ monthYear: "December 2026", mediaTypes: [{ mediaType: "Television", lineItems: [{ header1: "Nine Network", publisher_id: 1, amount: "10" }] }] }] }) },
    new Date(2026, 11, 15),
    "2026-12-15",
  )
  assert.equal(totals.get(1)?.bookedFy, 10)
})

test("newer plans: lines under lineItems{channel} count their month from monthlyAmounts, never fees or production", () => {
  const line = { header1: "Nine", monthlyAmounts: { "November 2026": 300, "December 2026": 700 }, feeMonthlyAmounts: { "December 2026": 99 } }
  const months = ["November 2026", "December 2026"].map((monthYear) => ({
    monthYear,
    mediaCosts: { television: "1000" },
    lineItems: { television: [line], production: [{ header1: "Nine", monthlyAmounts: { [monthYear]: 5000 } }] },
  }))
  const totals = publisherTotalsFromVersions([pub({})], { kk014: version({ delivery_schedule: months }) }, new Date(2026, 11, 15), "2026-12-15")
  assert.equal(totals.get(1)?.bookedFy, 1000)
})
