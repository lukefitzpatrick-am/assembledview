import assert from "node:assert/strict"
import test from "node:test"

import { assembleMbaGetCombinedData, createEmptyMbaGetLineItems } from "../mbaGetAssemble.js"

// bicau011 v2 (live, 22 Dec 2026): one December month, campaign 3 to 31 Dec.
const DECEMBER = [{ monthYear: "December 2026", mediaCosts: { socialMedia: "$5,000.00" }, mediaTotal: "$5,000.00" }]

function assemble(start: string, end: string, schedule: unknown[]) {
  return assembleMbaGetCombinedData({
    mbaNumber: "bicau011",
    masterData: {},
    versionData: {
      campaign_start_date: start,
      campaign_end_date: end,
      deliverySchedule: schedule,
      billingSchedule: schedule,
    },
    versionsMetadata: [],
    latestVersionNumber: 2,
    nextVersionNumber: 3,
    targetVersionNumber: 2,
    lineItemsData: createEmptyMbaGetLineItems(),
  }) as Record<string, any>
}

test("a campaign that starts after the 1st keeps its first schedule month", () => {
  const out = assemble("2026-12-03", "2026-12-31", DECEMBER)
  assert.equal(out.deliverySchedule.length, 1)
  assert.equal(out.billingSchedule.length, 1)
})

test("months outside the campaign are still dropped", () => {
  const schedule = [
    { monthYear: "November 2026", mediaTotal: "$1.00" },
    ...DECEMBER,
    { monthYear: "January 2027", mediaTotal: "$1.00" },
  ]
  const out = assemble("2026-12-03", "2026-12-31", schedule)
  assert.deepEqual(
    out.deliverySchedule.map((row: { monthYear: string }) => row.monthYear),
    ["December 2026"],
  )
})
