import assert from "node:assert/strict"
import test from "node:test"

import { shapeMyDay } from "../myDay"

test("shapeMyDay: tasks, data quality and month end from get_my_priorities", () => {
  const day = shapeMyDay({
    tasks: { dueWithin7Days: 2, tasks: [{ id: 4, title: "Call Golf", due: "2026-11-29", overdue: true }, { id: 5, due: "2026-12-02", overdue: false }] },
    dataQuality: { open: 3, items: [] },
    monthEndThisMonthAllClients: { monthLabel: "November 2026", ready: { invoices: 12 }, held: [{}, {}], moreHeld: 1 },
  })
  assert.deepEqual(day.tasks, {
    ok: true,
    value: {
      total: 2,
      rows: [
        { id: 4, title: "Call Golf", due: "2026-11-29", overdue: true, href: "/tasks/4" },
        { id: 5, title: "Task 5", due: "2026-12-02", overdue: false, href: "/tasks/5" },
      ],
    },
  })
  assert.deepEqual(day.dataQuality, { ok: true, value: { open: 3 } })
  assert.deepEqual(day.monthEnd, { ok: true, value: { monthLabel: "November 2026", ready: 12, held: 3 } })
})

test("shapeMyDay: an unavailable or odd part says so, never zero", () => {
  const day = shapeMyDay({ tasks: { unavailable: "Tasks are for staff only." }, dataQuality: { open: "3" } })
  assert.deepEqual(day.tasks, { ok: false, note: "Tasks are for staff only." })
  assert.equal(day.dataQuality.ok, false)
  assert.equal(day.monthEnd.ok, false)
  assert.equal(shapeMyDay(null).tasks.ok, false)
})
