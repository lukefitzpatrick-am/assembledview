import { describe, expect, it } from "vitest"

import { buildScreenSnapshot } from "@/lib/screen/buildSnapshot"
import { pickResults, resultWindows, resultsAreDue } from "@/lib/screen/results"
import { findMoney } from "@/lib/screen/types"

const Y = "2026-12-10"

describe("resultWindows", () => {
  it("is the 7 days to yesterday and the 7 before", () => {
    expect(resultWindows(Y, "2026-11-01", "2026-12-31")).toEqual({
      last: { from: "2026-12-04", to: "2026-12-10" },
      prior: { from: "2026-11-27", to: "2026-12-03" },
    })
  })

  it("is null unless the campaign ran through both whole weeks", () => {
    expect(resultWindows(Y, "2026-11-28", "2026-12-31")).toBeNull()
    expect(resultWindows(Y, "2026-11-27", "2026-12-31")).not.toBeNull()
    expect(resultWindows(Y, "2026-11-01", "2026-12-09")).toBeNull()
    expect(resultWindows(Y, null, "2026-12-31")).toBeNull()
  })
})

describe("pickResults", () => {
  it("keeps real lifts only, biggest first, at most three, rounded", () => {
    const out = pickResults([
      { client: "A", campaign: "a", roas: 4.256, roasBefore: 3.5 },
      { client: "B", campaign: "b", roas: 2, roasBefore: 1 },
      { client: "C", campaign: "c", roas: 3, roasBefore: 3.2 },
      { client: "D", campaign: "d", roas: 1.005, roasBefore: 1 },
      { client: "E", campaign: "e", roas: null, roasBefore: 2 },
      { client: "F", campaign: "f", roas: 5, roasBefore: 0 },
      { client: "G", campaign: "g", roas: 1.5, roasBefore: 1 },
      { client: "H", campaign: "h", roas: 1.2, roasBefore: 1 },
      { client: "I", campaign: "i", roas: 2.4, roasBefore: 0.1 },
    ])
    expect(out).toEqual([
      { client: "B", campaign: "b", roas: 2, roasBefore: 1, changePct: 100 },
      { client: "G", campaign: "g", roas: 1.5, roasBefore: 1, changePct: 50 },
      { client: "A", campaign: "a", roas: 4.26, roasBefore: 3.5, changePct: 22 },
    ])
  })
})

describe("results in the snapshot", () => {
  it("works out once a day", () => {
    expect(resultsAreDue(null, Y)).toBe(true)
    expect(resultsAreDue({ asOfDate: Y }, Y)).toBe(false)
    expect(resultsAreDue({ asOfDate: "2026-12-09" }, Y)).toBe(true)
  })

  it("carries ratios only, and blanks a name with a dollar figure (D1)", () => {
    const snap = buildScreenSnapshot({
      today: "2026-12-11",
      builtAt: "2026-12-11T00:00:00Z",
      campaigns: [],
      livePublishers: [],
      pacing: null,
      results: {
        asOfDate: Y,
        items: [
          { client: "Acme", campaign: "Summer $50k push", roas: 4.2, roasBefore: 3, changePct: 40 },
          { client: "$1m Co", campaign: "x", roas: 2, roasBefore: 1, changePct: 100 },
        ],
      },
    })
    expect(snap.results?.items).toEqual([{ client: "Acme", campaign: "Campaign", roas: 4.2, roasBefore: 3, changePct: 40 }])
    expect(findMoney(snap)).toEqual([])
  })
})
