import assert from "node:assert/strict"
import test from "node:test"

import {
  behindSummary,
  hubTabHref,
  hubTabsFor,
  paceByMba,
  parseHubTab,
  rowMatchesCounter,
  type CampaignPace,
  type HubCampaignRow,
} from "@/lib/clients/hubTabs"
import type { PacingLine } from "@/lib/pacing/lines/types"

test("parseHubTab opens Overview for a missing or unknown tab", () => {
  assert.equal(parseHubTab(undefined), "overview")
  assert.equal(parseHubTab("nope"), "overview")
  assert.equal(parseHubTab("web"), "web")
  assert.equal(parseHubTab(["setup", "web"]), "setup")
})

test("hubTabHref keeps the date range and drops other params", () => {
  const sp = new URLSearchParams("fy=2026&tab=web&status=live&startDate=2026-07-01")
  assert.equal(hubTabHref("krusty krab", "campaigns", sp), "/client/krusty%20krab?fy=2026&startDate=2026-07-01&tab=campaigns")
  assert.equal(hubTabHref("krusty-krab", "overview", sp), "/client/krusty-krab?fy=2026&startDate=2026-07-01")
  assert.equal(hubTabHref("krusty-krab", "overview"), "/client/krusty-krab")
})

test("while setting up, Onboarding comes first, opens by default and Overview keeps its ?tab=", () => {
  assert.equal(hubTabsFor(true)[0].id, "onboarding")
  assert.equal(hubTabsFor(false).some((t) => t.id === "onboarding"), false)
  assert.equal(parseHubTab(undefined, true), "onboarding")
  assert.equal(parseHubTab("overview", true), "overview")
  assert.equal(hubTabHref("krusty-krab", "overview", null, true), "/client/krusty-krab?tab=overview")
})

function line(mba: string, budget: number, spend: number, expectedToDate: number, extra: Partial<PacingLine> = {}): PacingLine {
  return {
    mba,
    budget,
    spend,
    expectedToDate,
    linePct: expectedToDate > 0 ? (spend / expectedToDate) * 100 : Number.NaN,
    verificationOnly: false,
    sourceState: "reporting",
    kpis: [],
    ...extra,
  } as unknown as PacingLine
}

test("paceByMba rolls lines up per campaign like the Pacing campaign overview", () => {
  const pace = paceByMba(
    [line("KK014", 1000, 400, 500), line("kk014", 1000, 400, 500), line("KK015", 500, 250, 250), line("KK016", 0, 0, 0, { verificationOnly: true })],
    "2026-12-13",
  )
  assert.equal(pace.get("kk014")?.band, "behind")
  assert.equal(Math.round(pace.get("kk014")!.pct), 80)
  assert.equal(pace.get("kk014")?.booked, 2000)
  assert.equal(pace.get("kk015")?.band, "on-track")
  assert.equal(pace.has("kk016"), false, "counts-only campaigns have no dollar pace")
})

test("paceByMba keeps only the given MBAs", () => {
  const pace = paceByMba([line("KK014", 1000, 400, 500), line("OTHER1", 1000, 400, 500)], "2026-12-13", new Set(["kk014"]))
  assert.deepEqual([...pace.keys()], ["kk014"])
})

test("counters filter rows; Behind sums the dollars short", () => {
  const pace = new Map<string, CampaignPace>([
    ["kk014", { pct: 84, band: "behind", atStake: -4100, booked: 0, spent: 0, expected: 0 }],
    ["kk015", { pct: 98, band: "on-track", atStake: 0, booked: 0, spent: 0, expected: 0 }],
  ])
  const rows: HubCampaignRow[] = [
    { mbaNumber: "KK014", status: "live", isDueToStart: false },
    { mbaNumber: "KK015", status: "live", isDueToStart: false },
    { mbaNumber: "KK016", status: "planned", isDueToStart: true },
  ]
  assert.deepEqual(rows.filter((r) => rowMatchesCounter(r, "behind", pace)).map((r) => r.mbaNumber), ["KK014"])
  assert.deepEqual(rows.filter((r) => rowMatchesCounter(r, "starting", pace)).map((r) => r.mbaNumber), ["KK016"])
  assert.equal(rows.filter((r) => rowMatchesCounter(r, "live", pace)).length, 2)
  assert.equal(rows.filter((r) => rowMatchesCounter(r, "all", pace)).length, 3)
  assert.deepEqual(behindSummary(rows, pace), { count: 1, short: 4100 })
})
