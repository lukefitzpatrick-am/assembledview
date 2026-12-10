import assert from "node:assert/strict"
import test from "node:test"
import { needsYou, scheduleMonthKey, scopeHomeFacts } from "../scopeHome.js"

const sched = (months: string[], amount = 1000) => months.map((month) => ({ month, cost: amount }))

test("month keys from both stored shapes", () => {
  assert.equal(scheduleMonthKey("2027-01"), "2027-01")
  assert.equal(scheduleMonthKey("January 2026"), "2026-01")
  assert.equal(scheduleMonthKey("2026/1"), "2026-01")
  assert.equal(scheduleMonthKey("11/2026"), "2026-11")
  assert.equal(scheduleMonthKey("2026-11-01"), "2026-11")
  assert.equal(scheduleMonthKey("junk"), null)
})

test("billed to date counts booked months up to now; next bill is the next month with money", () => {
  const f = scopeHomeFacts(
    { project_status: "Live", cost: [{ cost: 3000 }], billing_schedule: sched(["2026-11", "2026-12", "2027-01"]) },
    "2026-12",
  )
  assert.equal(f.billedToDate, 2000)
  assert.equal(f.nextBill, "2027-01")
  assert.equal(f.endingSoon, true)
  assert.match(f.action!.text, /Ends January 2027/)
})

test("drafts bill nothing to date; a schedule short of the value needs you", () => {
  const f = scopeHomeFacts({ project_status: "Draft", cost: [{ cost: 3000 }], billing_schedule: sched(["2026-11", "2026-12"]) }, "2026-12")
  assert.equal(f.billedToDate, 0)
  assert.equal(f.action!.text, "Schedule is $1,000.00 short of the value.")
  assert.ok(needsYou(f))
})

test("no schedule, with client, signed", () => {
  assert.equal(scopeHomeFacts({ project_status: "Draft", cost: [] }, "2026-12").action!.text, "Add a billing schedule.")
  const wc = scopeHomeFacts({ project_status: "Submitted", cost: [{ cost: 1000 }], billing_schedule: sched(["2027-01"]) }, "2026-12")
  assert.equal(wc.stage, "With client")
  assert.ok(needsYou(wc))
  const signed = scopeHomeFacts({ project_status: "Signed", signed_by_name: "Eugene", cost: [{ cost: 1000 }], billing_schedule: sched(["2027-03"]) }, "2026-12")
  assert.equal(needsYou(signed), false)
})

test("closed and complimentary scopes ask for nothing about money", () => {
  assert.equal(scopeHomeFacts({ project_status: "Completed", cost: [{ cost: 5 }] }, "2026-12").action, null)
  assert.equal(scopeHomeFacts({ project_status: "Draft", bill_shape: "complimentary", cost: [] }, "2026-12").action, null)
})

test("an Other scope repeating the media retainer is flagged", () => {
  const f = scopeHomeFacts({ project_status: "Live", scope_type: "other", cost: [{ cost: 5000 }], billing_schedule: sched(["2027-01"], 5000) }, "2026-12", 5000)
  assert.match(f.action!.text, /media retainer/)
})

test("an unrecognised status reads as Draft and is flagged", () => {
  const f = scopeHomeFacts({ project_status: "On hold", cost: [{ cost: 100 }], billing_schedule: [{ month: "2027-01", cost: 100 }] }, "2026-12")
  assert.equal(f.stage, "Draft")
  assert.equal(f.action?.tone, "danger")
  assert.match(f.action?.text ?? "", /On hold/)
})
