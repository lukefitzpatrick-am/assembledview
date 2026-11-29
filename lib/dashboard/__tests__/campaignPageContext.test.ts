import assert from "node:assert/strict"
import test from "node:test"

import { buildCampaignPageContext, type CampaignPageContextInput } from "../campaignPageContext.js"

const BASE: CampaignPageContextInput = {
  pathname: "/dashboard/acme/MBA1",
  clientSlug: "acme",
  clientName: "Acme",
  mbaNumber: "MBA1",
  campaignName: "Spring",
  currentVersion: 2,
  actualSpend: 1000,
  expectedSpend: 3000,
  flightStart: "2026-01-01",
  flightEnd: "2026-03-31",
  timeMetrics: { timeElapsedPct: 40, daysElapsed: 36, daysRemaining: 54 },
  isUnfiltered: true,
  selectedStartYmd: "",
  selectedEndYmd: "",
  spendByChannel: [],
  savedCampaignKPIs: [],
}

test("pacePct is delivered ÷ expected, rounded to one decimal", () => {
  const spend = buildCampaignPageContext(BASE).state!.spend
  // 1000 / 3000 = 33.333...%; swapped arguments would give 300.
  assert.equal(spend.pacePct, 33.3)
  assert.equal(spend.delivered, 1000)
  assert.equal(spend.plannedToDate, 3000)
})

test("pacePct rounds, not truncates", () => {
  const spend = buildCampaignPageContext({ ...BASE, actualSpend: 2000 }).state!.spend
  assert.equal(spend.pacePct, 66.7)
})

test("no delivered spend leaves pacePct and delivered unset", () => {
  const spend = buildCampaignPageContext({ ...BASE, actualSpend: undefined }).state!.spend
  assert.equal("pacePct" in spend, false)
  assert.equal("delivered" in spend, false)
})

test("zero expected leaves pacePct unset", () => {
  const spend = buildCampaignPageContext({ ...BASE, expectedSpend: 0 }).state!.spend
  assert.equal("pacePct" in spend, false)
})

test("selected range only when filtered", () => {
  assert.equal(buildCampaignPageContext(BASE).state!.selectedDateRange, undefined)
  const filtered = buildCampaignPageContext({
    ...BASE,
    isUnfiltered: false,
    selectedStartYmd: "2026-02-01",
    selectedEndYmd: "",
  })
  assert.deepEqual(filtered.state!.selectedDateRange, { start: "2026-02-01", end: null })
})
