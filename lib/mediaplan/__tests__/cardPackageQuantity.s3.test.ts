/**
 * S3 batch 8 (switch `card_package_quantity`, default off): a package line's
 * card takes a typed quantity into bursts[].calculatedValue, and Cinema and
 * OOH stop working package out from budget and rate.
 */
import assert from "node:assert/strict"
import { afterEach, test } from "node:test"

import { setClientFeatureSnapshot } from "@/lib/features/client"
import { featureDefinition } from "@/lib/features/registry"
import { cinemaCardDeliverables } from "@/lib/mediaplan/cinemaLine"
import { cardTypesPackageQuantity } from "@/lib/mediaplan/deliverableBudget"
import { mapStandardOohLineItemsToExpertRows } from "@/lib/mediaplan/expertChannelMappings"
import { buildWeeklyGanttColumnsFromCampaign } from "@/lib/utils/weeklyGanttColumns"

afterEach(() => setClientFeatureSnapshot(null))

const burst = { budget: "$5,000.00", buyAmount: "$250.00", calculatedValue: 8 }

test("the switch is off by default, needs nothing, and the browser reads it", () => {
  const def = featureDefinition("card_package_quantity")!
  assert.equal(def.defaultOn, false)
  assert.equal(def.requires, undefined)
  setClientFeatureSnapshot(null)
  assert.equal(cardTypesPackageQuantity(), false)
  setClientFeatureSnapshot({ card_package_quantity: true })
  assert.equal(cardTypesPackageQuantity(), true)
})

test("off: Cinema's card works package out from budget and rate, as before", () => {
  setClientFeatureSnapshot({ card_package_quantity: false })
  assert.equal(cinemaCardDeliverables(burst, "package", false, 0), 20)
})

test("on: Cinema's card keeps the typed package quantity; other buy types still derive", () => {
  setClientFeatureSnapshot({ card_package_quantity: true })
  assert.equal(cinemaCardDeliverables(burst, "package", false, 0), 8)
  assert.equal(cinemaCardDeliverables(burst, "spots", false, 0), 20)
})

test("a typed quantity (a number) opens in the expert grid as that quantity, not budget over rate", () => {
  const start = new Date("2026-01-05")
  const end = new Date("2026-02-01")
  const cols = buildWeeklyGanttColumnsFromCampaign(start, end) as any
  const rows = mapStandardOohLineItemsToExpertRows(
    [{ buyType: "package", market: "x", bursts: [{ budget: "5000", buyAmount: "250", startDate: "2026-01-05", endDate: "2026-01-25", calculatedValue: 12 }] } as any],
    cols,
    start,
    end,
  )
  const text = JSON.stringify(rows[0])
  assert.match(text, /"totalQty":12\b/)
  assert.doesNotMatch(text, /:20\b/)
})

test("a change of buy type to package clears the old deliverables only with the switch on, never on Television", async () => {
  const { readFileSync } = await import("node:fs")
  const src = readFileSync(new URL("../useMediaChannelContainer.ts", import.meta.url), "utf8")
  assert.match(
    src,
    /if \(value === "package" && !tv && cardTypesPackageQuantity\(\)\) \{[\s\S]{0,300}calculatedValue: 0/,
  )
})
