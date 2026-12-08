import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { oldPacingRedirect } from "../oldPacingRoutes.js"

describe("oldPacingRedirect", () => {
  it("sends a channel tab to All live lines with its Channel filter", () => {
    assert.equal(oldPacingRedirect("social", {}), "/pacing/lines?media=social")
    assert.equal(
      oldPacingRedirect("programmatic", { asOf: "2026-12-08" }),
      "/pacing/lines?asOf=2026-12-08&media=display%2Cvideo%2Caudio%2Cbvod%2Cooh",
    )
  })

  it("keeps the old link's filters and open campaign", () => {
    assert.equal(
      oldPacingRedirect("search", { media: "social", campaign: "krusty003" }),
      "/pacing/lines?media=social&campaign=krusty003",
    )
    assert.equal(oldPacingRedirect("portfolio", { status: "behind" }), "/pacing/campaigns?status=behind")
  })

  it("moves Orphans to Data issues", () => {
    assert.equal(oldPacingRedirect("orphans", {}), "/pacing/data-issues")
  })
})
