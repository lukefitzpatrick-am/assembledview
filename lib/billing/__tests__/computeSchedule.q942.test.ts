import assert from "node:assert/strict"
import { test } from "node:test"

import { computeBillingAndDeliveryMonths } from "../computeSchedule.js"
import type { BillingBurst } from "../types.js"

const burst = (start: string, end: string, media: number) =>
  ({
    startDate: new Date(`${start}T00:00:00`),
    endDate: new Date(`${end}T00:00:00`),
    mediaAmount: media,
    feeAmount: 0,
    totalAmount: media,
  }) as unknown as BillingBurst

test("Q942: a burst running past the campaign end is billed whole, in its own months", () => {
  const { billingMonths } = computeBillingAndDeliveryMonths({
    campaignStart: new Date("2026-12-01T00:00:00"),
    campaignEnd: new Date("2026-12-31T00:00:00"),
    // 31 days in December, 31 in January: half each.
    burstsByMediaType: { search: [burst("2026-12-01", "2027-01-31", 6200)] },
    getRateForMediaType: () => 0,
    adservaudio: 0,
    isManualBilling: false,
  })
  assert.deepEqual(billingMonths.map((m) => m.monthYear), ["December 2026", "January 2027"])
  const total = billingMonths.reduce((n, m) => n + Number(String(m.mediaTotal).replace(/[^0-9.-]/g, "")), 0)
  assert.equal(Math.round(total), 6200)
})
