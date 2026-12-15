import assert from "node:assert/strict"
import test from "node:test"

import { dueGroupFor, withDueHeadings } from "../dueGroups.js"

const TODAY = "2026-12-15"

test("a task sits under overdue, today, next 7 days, later or no due date", () => {
  assert.equal(dueGroupFor("2026-12-14", "todo", TODAY), "overdue")
  assert.equal(dueGroupFor("2026-12-14", "done", TODAY), "later")
  assert.equal(dueGroupFor("2026-12-15", "todo", TODAY), "today")
  assert.equal(dueGroupFor("2026-12-22", "todo", TODAY), "week")
  assert.equal(dueGroupFor("2026-12-23", "waiting", TODAY), "later")
  assert.equal(dueGroupFor(null, "todo", TODAY), "none")
})

test("a heading goes before each new group with its row count", () => {
  const rows = ["a", "b", "c"]
  const groups: Record<string, "overdue" | "today"> = { a: "overdue", b: "today", c: "today" }
  assert.deepEqual(withDueHeadings(rows, (r) => groups[r]), [
    { heading: "overdue", count: 1, minutes: 0 },
    { row: "a" },
    { heading: "today", count: 2, minutes: 0 },
    { row: "b" },
    { row: "c" },
  ])
})
