import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { pacingPageFromPath } from "../pacingPages.js"

describe("pacingPageFromPath", () => {
  it("names the counted Pacing pages", () => {
    assert.equal(pacingPageFromPath("/pacing/today"), "today")
    assert.equal(pacingPageFromPath("/pacing/lines"), "lines")
    assert.equal(pacingPageFromPath("/pacing/line/krusty003sm1"), "line")
    assert.equal(pacingPageFromPath("/pacing/campaigns"), "campaigns")
    assert.equal(pacingPageFromPath("/pacing/data-issues"), "data-issues")
    assert.equal(pacingPageFromPath("/pacing/admin/relabels"), "relabels")
  })
  it("ignores redirects and other pages", () => {
    assert.equal(pacingPageFromPath("/pacing/portfolio"), null)
    assert.equal(pacingPageFromPath("/pacing"), null)
    // Not counted until the page CHECK on pacing_page_opens allows them (needs SQL).
    assert.equal(pacingPageFromPath("/pacing/channels"), null)
    assert.equal(pacingPageFromPath("/pacing/campaign/krusty005"), null)
    assert.equal(pacingPageFromPath("/dashboard/krusty-krab"), null)
  })
})
