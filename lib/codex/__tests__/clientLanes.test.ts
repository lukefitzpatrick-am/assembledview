import assert from "node:assert/strict"
import test from "node:test"

import { clientLanes } from "../clientLanes.js"
import type { CodexTask, TaskStatus } from "../types.js"

const task = (id: number, client_id: number | null, status: TaskStatus, due_date: string | null = null) =>
  ({ id, client_id, status, due_date, title: `t${id}` }) as unknown as CodexTask

test("one lane per client, most overdue first, no client last", () => {
  const lanes = clientLanes(
    {
      backlog: [],
      todo: [task(1, 53, "todo"), task(2, null, "todo"), task(3, 7, "todo", "2020-01-01")],
      in_progress: [task(4, 53, "in_progress")],
      waiting: [],
      done: [task(5, 53, "done", "2020-01-01")],
    },
    (id) => ({ 53: "Krusty Krab", 7: "Internal" })[id],
  )
  assert.deepEqual(lanes.map((l) => [l.label, l.open, l.overdue]), [
    ["Internal", 1, 1],
    ["Krusty Krab", 2, 0],
    ["No client", 1, 0],
  ])
  assert.deepEqual(lanes[1].columns.todo.map((t) => t.id), [1])
  assert.deepEqual(lanes[1].columns.done.map((t) => t.id), [5])
})
