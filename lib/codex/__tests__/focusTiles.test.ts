import assert from "node:assert/strict"
import test from "node:test"

import { activeTile, focusDefaults, hasTaskFilterParams, isOpenStatusSet, tileFilters } from "../focusTiles.js"

const TODAY = "2026-12-15"

test("the page opens on my open tasks unless the URL sets a filter", () => {
  assert.equal(hasTaskFilterParams(new URLSearchParams("")), false)
  assert.equal(hasTaskFilterParams(new URLSearchParams("tab=inbox&view=board")), false)
  assert.equal(hasTaskFilterParams(new URLSearchParams("client=53")), true)
  assert.equal(hasTaskFilterParams(new URLSearchParams("view=12")), true)
  const d = focusDefaults()
  assert.equal(d.myWork, "assigned")
  assert.ok(isOpenStatusSet(d.statuses))
})

test("each tile is a filter, and the list shows which tile is on", () => {
  assert.deepEqual(tileFilters("week", TODAY).dueTo, "2026-12-22")
  assert.equal(tileFilters("overdue", TODAY).overdue, true)
  assert.equal(tileFilters("assigned_by", TODAY).myWork, "assigned_by")
  assert.equal(activeTile(tileFilters("waiting", TODAY), TODAY), "waiting")
  assert.equal(activeTile(focusDefaults(), TODAY), null)
  assert.equal(activeTile({ ...tileFilters("waiting", TODAY), clientId: "53" }, TODAY), null)
})
