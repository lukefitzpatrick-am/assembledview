/** The civil helpers that replaced hand-built `T00:00:00` keys outside lib/dates (CI green pack). */
import "@/lib/testing/bothZones"
import assert from "node:assert/strict"
import test from "node:test"

import { formatCivilDate, isCivilDateISO, monthEndISO, weekdayISO } from "@/lib/dates/civil"

test("isCivilDateISO accepts real days only", () => {
  assert.equal(isCivilDateISO("2026-02-28"), true)
  assert.equal(isCivilDateISO("2028-02-29"), true)
  assert.equal(isCivilDateISO("2026-02-29"), false)
  assert.equal(isCivilDateISO("2026-02-31"), false)
  assert.equal(isCivilDateISO("2026-13-01"), false)
  assert.equal(isCivilDateISO("2026-1-01"), false)
  assert.equal(isCivilDateISO(""), false)
})

test("weekdayISO is the calendar weekday", () => {
  assert.equal(weekdayISO("2026-12-20"), 0)
  assert.equal(weekdayISO("2026-12-21"), 1)
  assert.equal(weekdayISO("2026-12-26"), 6)
  assert.throws(() => weekdayISO("nope"), RangeError)
})

test("monthEndISO is the last day of the month", () => {
  assert.equal(monthEndISO("2026-02"), "2026-02-28")
  assert.equal(monthEndISO("2028-02"), "2028-02-29")
  assert.equal(monthEndISO("2026-12"), "2026-12-31")
})

test("formatCivilDate shows the calendar day in any zone", () => {
  assert.equal(formatCivilDate("2026-07-01", { month: "long" }), "July")
  assert.equal(formatCivilDate("2026-07", { month: "long", year: "numeric" }), "July 2026")
  assert.equal(formatCivilDate("2026-03-01T09:30:00", { day: "numeric", month: "short" }), "1 Mar")
  assert.throws(() => formatCivilDate("bad", { month: "long" }), RangeError)
})
