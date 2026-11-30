import assert from "node:assert/strict"
import test from "node:test"

import { taskColumnVisibility, taskPanelStyle } from "../phoneLayout.js"

const IDS = ["select", "title", "client", "category", "status", "assignee", "priority", "due_date", "estimate", "mba_number", "updated_at", "actions"]

test("a phone keeps title, status, due date and the menu; a wider screen keeps every column", () => {
  assert.deepEqual(taskColumnVisibility(false, IDS), {})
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
