import assert from "node:assert/strict"
import test from "node:test"

import { taskColumnVisibility, taskPanelStyle } from "../phoneLayout.js"

const IDS = ["select", "title", "client", "category", "status", "assignee", "priority", "due_date", "estimate", "updated_at", "actions"]

test("a phone keeps title, status, due date and the menu; a wider screen keeps the main columns (with the estimate, Q673) plus picks", () => {
  const wide = taskColumnVisibility(false, IDS)
  assert.deepEqual(
    IDS.filter((id) => wide[id]),
    ["select", "title", "client", "status", "assignee", "due_date", "estimate", "actions"],
  )
  const withPriority = taskColumnVisibility(false, IDS, ["priority"])
  assert.equal(withPriority.priority, true)
  assert.equal(withPriority.category, false)
  const phone = taskColumnVisibility(true, IDS)
  assert.deepEqual(
    IDS.filter((id) => phone[id]),
    ["title", "status", "due_date", "actions"],
  )
})

test("the task panel fills a phone, else the chosen width up to 80%", () => {
  assert.deepEqual(taskPanelStyle(true, 520), { width: "100vw", maxWidth: "100vw" })
  assert.deepEqual(taskPanelStyle(false, 520), { width: "520px", maxWidth: "80vw" })
})
