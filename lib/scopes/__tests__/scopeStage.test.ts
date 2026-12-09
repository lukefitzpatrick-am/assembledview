import assert from "node:assert/strict"
import test from "node:test"
import { isLiveScopeStage, planScopeStageMove, resolveScopeStage, scopeMonthBilling } from "../scopeStage.js"

test("old statuses read as the new stages", () => {
  assert.equal(resolveScopeStage("Submitted"), "With client")
  assert.equal(resolveScopeStage("approved"), "Signed")
  assert.equal(resolveScopeStage("In Progress"), "Live")
  assert.equal(resolveScopeStage(" in-progress "), "Live")
  assert.equal(resolveScopeStage("with client"), "With client")
  assert.equal(resolveScopeStage("On Hold"), null)
  assert.equal(resolveScopeStage(""), null)
})

test("signed and live bill, drafts do not", () => {
  assert.equal(scopeMonthBilling({ project_status: "Approved" }, 2027, 1), "booked")
  assert.equal(scopeMonthBilling({ project_status: "Live" }, 2027, 1), "booked")
  assert.equal(scopeMonthBilling({ project_status: "With client" }, 2027, 1), "draft")
  assert.equal(scopeMonthBilling({ project_status: "" }, 2027, 1), "draft")
  assert.ok(isLiveScopeStage("In-Progress"))
  assert.ok(!isLiveScopeStage("Completed"))
})

test("closing keeps months up to and including the close month", () => {
  const s = { project_status: "Cancelled", closed_on: "2027-03-01" }
  assert.equal(scopeMonthBilling(s, 2027, 2), "booked")
  assert.equal(scopeMonthBilling(s, 2027, 3), "booked")
  assert.equal(scopeMonthBilling(s, 2027, 4), "none")
  assert.equal(scopeMonthBilling({ project_status: "Completed", closed_on: "2026-12-01" }, 2027, 1), "none")
})

test("old closed scopes with no close month: Completed keeps its months, Cancelled stays out", () => {
  // Live data 9 Dec: a Completed scope's Feb 2026 month was missing from booked finance.
  assert.equal(scopeMonthBilling({ project_status: "Completed" }, 2026, 2), "booked")
  assert.equal(scopeMonthBilling({ project_status: "Cancelled" }, 2026, 2), "draft")
})

test("signing needs name, date and an https link, and keeps who marked it", () => {
  const bad = planScopeStageMove("With client", { to: "Signed", signed_by_name: "Sam" }, "a@b.co")
  assert.equal(bad.ok, false)
  const ok = planScopeStageMove(
    "Submitted",
    { to: "Signed", signed_by_name: " Sam ", signed_on: "2026-12-09", signed_file_url: "https://x.sharepoint.com/f.pdf" },
    "admin@am.com",
  )
  assert.ok(ok.ok)
  if (ok.ok) {
    assert.equal(ok.patch.project_status, "Signed")
    assert.equal(ok.patch.signed_by_name, "Sam")
    assert.equal(ok.patch.signed_marked_by, "admin@am.com")
  }
  assert.equal(
    planScopeStageMove("Draft", { to: "Signed", signed_by_name: "S", signed_on: "2026-12-09", signed_file_url: "javascript:alert(1)" }, null).ok,
    false,
  )
})

test("closing needs a month, cancelling also a reason", () => {
  assert.equal(planScopeStageMove("Live", { to: "Completed" }, null).ok, false)
  const done = planScopeStageMove("Live", { to: "Completed", closed_month: "2027-02" }, null)
  assert.ok(done.ok && done.patch.closed_on === "2027-02-01" && done.patch.closed_reason === null)
  assert.equal(planScopeStageMove("Signed", { to: "Cancelled", closed_month: "2027-02" }, null).ok, false)
  assert.ok(planScopeStageMove("Signed", { to: "Cancelled", closed_month: "2027-02", closed_reason: "Budget cut" }, null).ok)
})

test("moves follow the stage order", () => {
  assert.equal(planScopeStageMove("Completed", { to: "Live" }, null).ok, false)
  assert.equal(planScopeStageMove("With client", { to: "Draft" }, null).ok, false)
  assert.equal(planScopeStageMove("Draft", { to: "Live" }, null).ok, false)
  assert.ok(planScopeStageMove(null, { to: "With client" }, null).ok)
  assert.ok(planScopeStageMove("Signed", { to: "Live" }, null).ok)
})

test("cancelling before signing books nothing", () => {
  const move = planScopeStageMove("With client", { to: "Cancelled", closed_month: "2027-02", closed_reason: "Lost" }, null)
  assert.ok(move.ok && move.patch.closed_on === undefined)
  assert.equal(planScopeStageMove("Draft", { to: "Cancelled" }, null).ok, false, "still needs a reason")
  // Stored with no close month, a Cancelled scope stays out of booked.
  assert.equal(scopeMonthBilling({ project_status: "Cancelled", closed_on: null }, 2027, 1), "draft")
})

test("impossible signed dates are refused", () => {
  assert.equal(
    planScopeStageMove("Draft", { to: "Signed", signed_by_name: "S", signed_on: "2026-02-31", signed_file_url: "https://x/y" }, null).ok,
    false,
  )
})

test("a complimentary scope never bills", () => {
  assert.equal(scopeMonthBilling({ project_status: "Live", bill_shape: "complimentary" }, 2027, 1), "none")
  assert.equal(scopeMonthBilling({ project_status: "Live", bill_shape: "retainer" }, 2027, 1), "booked")
})
