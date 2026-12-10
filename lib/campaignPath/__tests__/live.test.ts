import assert from "node:assert/strict"
import test from "node:test"

import { billingSummary, checkOptimisation, lineLabel, monthEndMonths, proformaFound } from "../live"

test("checkOptimisation trims, needs a past or today date, a change and a why", () => {
  const today = "2027-02-10"
  assert.deepEqual(checkOptimisation({ loggedOn: "2027-02-09", change: " Paused ad set ", why: " CPM high ", lineItemId: "" }, today), {
    ok: true,
    value: { loggedOn: "2027-02-09", lineItemId: null, change: "Paused ad set", why: "CPM high" },
  })
  assert.equal(checkOptimisation({ loggedOn: "2027-02-11", change: "a", why: "b" }, today).ok, false)
  assert.equal(checkOptimisation({ loggedOn: "10/02/2027", change: "a", why: "b" }, today).ok, false)
  assert.equal(checkOptimisation({ loggedOn: today, change: "  ", why: "b" }, today).ok, false)
  assert.equal(checkOptimisation({ loggedOn: today, change: "a", why: "x".repeat(501) }, today).ok, false)
  assert.equal(checkOptimisation(null, today).ok, false)
})

test("lineLabel joins the parts it has and caps at 200", () => {
  assert.equal(lineLabel({ channel: "Social", publisher: "Meta", platform: null, buyType: "CPM", market: " " }), "Social · Meta · CPM")
  assert.equal(lineLabel({ channel: "x".repeat(300) }).length, 200)
})

test("monthEndMonths: latest three months run up to today, newest first", () => {
  assert.deepEqual(monthEndMonths("2026-11-20", "2027-06-30", "2027-02-10"), ["2027-02", "2027-01", "2026-12"])
  assert.deepEqual(monthEndMonths("2027-01-15", "2027-01-31", "2027-03-02"), ["2027-01"])
  assert.deepEqual(monthEndMonths("2026-12-01", "2027-01-20", "2027-03-02"), ["2027-01", "2026-12"])
  assert.deepEqual(monthEndMonths("2027-04-01", null, "2027-03-02"), [])
  assert.deepEqual(monthEndMonths(null, null, "2027-03-02"), [])
})

test("proformaFound: a file changed in the month or by the 15th of the next (Melbourne days)", () => {
  const f = (name: string, modified: string | null, isFolder = false) => ({ name, modified, isFolder })
  const files = [f("feb.pdf", "2027-01-31T13:00:00Z"), f("sub", "2027-02-03T00:00:00Z", true), f("jan.pdf", "2027-01-31T12:00:00Z")]
  // 31 Jan 13:00 UTC is 1 Feb in Melbourne; 12:00 UTC is still 31 Jan.
  assert.equal(proformaFound(files, "2027-02")?.name, "feb.pdf")
  // The windows overlap (1 to 15 Feb is in both): a hint, so the newest file wins.
  assert.equal(proformaFound(files, "2027-01")?.name, "feb.pdf")
  assert.equal(proformaFound([files[2]], "2027-01")?.name, "jan.pdf")
  assert.equal(proformaFound([f("a.pdf", "2027-02-02T00:00:00Z"), f("b.pdf", "2027-03-01T00:00:00Z")], "2027-02")?.name, "b.pdf")
  assert.equal(proformaFound(files, "2026-12"), null)
  assert.equal(proformaFound([f("late.pdf", "2027-03-15T10:00:00Z")], "2027-02")?.name, "late.pdf")
  assert.equal(proformaFound([f("tooLate.pdf", "2027-03-16T10:00:00Z")], "2027-02"), null)
})

test("billingSummary reads finance's state and never makes up an amount", () => {
  assert.deepEqual(billingSummary([]), { state: "not_approved", totalDollars: 0 })
  assert.deepEqual(billingSummary([{ total: 100.1, state: "issued" }, { total: 50.2, state: "paid" }]), { state: "invoiced", totalDollars: 150.3 })
  assert.equal(billingSummary([{ total: 1, state: "issued" }, { total: 1, state: "approved" }]).state, "approved")
  assert.equal(billingSummary([{ total: 1, state: "ready" }]).state, "not_approved")
})

test("checkOptimisation refuses a day that is not on the calendar", () => {
  assert.equal(checkOptimisation({ loggedOn: "2027-02-31", change: "a", why: "b" }, "2027-03-10").ok, false)
  assert.equal(checkOptimisation({ loggedOn: "2028-02-29", change: "a", why: "b" }, "2028-03-10").ok, true)
})
