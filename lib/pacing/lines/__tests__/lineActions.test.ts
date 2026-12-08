import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { addWorkingDays, hiddenUntilFor, markFor, type LineActionMark } from "../lineActions.js"

describe("addWorkingDays", () => {
  it("skips weekends", () => {
    assert.equal(addWorkingDays("2026-12-07", 3), "2026-12-10") // Mon -> Thu
    assert.equal(addWorkingDays("2026-12-11", 3), "2026-12-16") // Fri -> Wed
    assert.equal(addWorkingDays("2026-12-12", 1), "2026-12-14") // Sat -> Mon
  })
  it("hides for 3 working days after the mark", () => {
    assert.equal(hiddenUntilFor("2026-12-08"), "2026-12-11")
  })
})

describe("markFor", () => {
  const mark: LineActionMark = {
    id: 1,
    mbaNumber: "KRUSTY003",
    lineItemId: "krusty003sm1",
    issueKind: "behind",
    actionedBy: "sam@example.com",
    actionedByName: "Sam",
    note: null,
    actionedOn: "2026-12-08",
    hiddenUntil: "2026-12-11",
  }
  const line = { mba: "krusty003", lineItemId: "KRUSTY003SM1" }
  it("hides the same issue on the same line within the window, any case", () => {
    assert.equal(markFor([mark], line, "behind", "2026-12-11")?.id, 1)
  })
  it("shows it again after the window, before the mark, or for another issue", () => {
    assert.equal(markFor([mark], line, "behind", "2026-12-12"), null)
    assert.equal(markFor([mark], line, "behind", "2026-12-07"), null)
    assert.equal(markFor([mark], line, "over_pacing", "2026-12-09"), null)
  })
  it("takes the newest of two marks", () => {
    assert.equal(markFor([mark, { ...mark, id: 7, actionedByName: "Chelsea" }], line, "behind", "2026-12-09")?.id, 7)
  })
})
