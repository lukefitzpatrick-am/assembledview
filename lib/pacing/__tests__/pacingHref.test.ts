import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { buildPacingSearchParams, pacingHref } from "../pacingHref.js"

const filters = { client_ids: ["7"], media_types: [], statuses: [], as_of_date: "2026-12-09", search: " patty " }

describe("pacingHref", () => {
  it("carries the filters onto a link", () => {
    assert.equal(pacingHref("/pacing/channels", filters), "/pacing/channels?clients=7&asOf=2026-12-09&q=patty")
  })
  it("keeps the page's own params", () => {
    assert.equal(
      pacingHref("/pacing/line/krusty003sm1?mba=krusty003", filters),
      "/pacing/line/krusty003sm1?mba=krusty003&clients=7&asOf=2026-12-09&q=patty",
    )
    assert.equal(
      pacingHref("/pacing/campaign/krusty003", filters, { line: "krusty003sm1" }),
      "/pacing/campaign/krusty003?line=krusty003sm1&clients=7&asOf=2026-12-09&q=patty",
    )
  })
  it("replaces old filter params and keeps the rest", () => {
    const keep = new URLSearchParams("mba=krusty003&clients=1,2&status=behind")
    assert.equal(buildPacingSearchParams(filters, keep).toString(), "mba=krusty003&clients=7&asOf=2026-12-09&q=patty")
  })
})
