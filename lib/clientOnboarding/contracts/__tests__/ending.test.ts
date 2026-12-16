import assert from "node:assert/strict"
import test from "node:test"

import { endingSoonText, targetPath } from "@/lib/codex/notifications"

import { contractTerm, endingDue, endingRef } from "../ending"

test("a draft's term: last day of the term, notice date from the rollover days", () => {
  assert.deepEqual(contractTerm({ startDate: "2025-01-01", termYears: 3, rollover: true, rolloverDays: 90 }, "2026-12-16"), {
    endDate: "2027-12-31",
    decideBy: "2027-10-02",
    rolledOver: false,
  })
  // Older drafts with no rollover fields roll over with 90 days, as the form's default.
  assert.equal(contractTerm({ startDate: "2025-01-01", termYears: 3 }, "2026-12-16")?.decideBy, "2027-10-02")
})

test("no rollover: the contract just ends, nothing to give notice for", () => {
  assert.deepEqual(contractTerm({ startDate: "2024-01-01", termYears: 1, rollover: false, rolloverDays: 90 }, "2026-12-16"), {
    endDate: "2024-12-31",
    decideBy: null,
    rolledOver: false,
  })
})

test("past the end, a rollover contract moves on by the same term (Q749)", () => {
  const t = contractTerm({ startDate: "2020-03-01", termYears: 2, rollover: true, rolloverDays: 60 }, "2026-12-16")
  assert.deepEqual(t, { endDate: "2028-02-29", decideBy: "2027-12-31", rolledOver: true })
  // The end day itself is still the current term.
  assert.equal(contractTerm({ startDate: "2025-01-01", termYears: 1 }, "2025-12-31")?.endDate, "2025-12-31")
  assert.equal(contractTerm({ startDate: "2025-01-01", termYears: 1 }, "2026-01-01")?.endDate, "2026-12-31")
})

test("an older contract's typed end date and notice days (Q747), never rolled forward", () => {
  assert.deepEqual(contractTerm({ endDate: "2026-06-30", noticeDays: 30 }, "2026-12-16"), { endDate: "2026-06-30", decideBy: "2026-05-31", rolledOver: false })
  assert.deepEqual(contractTerm({ endDate: "2027-06-30" }, "2026-12-16"), { endDate: "2027-06-30", decideBy: null, rolledOver: false })
})

test("no dates, bad dates: no term", () => {
  assert.equal(contractTerm(null, "2026-12-16"), null)
  assert.equal(contractTerm({ startDate: "2025-02-30", termYears: 3 }, "2026-12-16"), null)
  assert.equal(contractTerm({ startDate: "2025-01-01", termYears: 0 }, "2026-12-16"), null)
  assert.equal(contractTerm({ endDate: "soon" }, "2026-12-16"), null)
})

test("the alert runs from 90 days before the act-by date to the end (Q746)", () => {
  const term = { endDate: "2027-12-31", decideBy: "2027-10-02" }
  assert.equal(endingDue(term, "2027-07-03"), false)
  assert.equal(endingDue(term, "2027-07-04"), true)
  assert.equal(endingDue(term, "2027-12-31"), true)
  assert.equal(endingDue(term, "2028-01-01"), false)
  assert.equal(endingDue({ endDate: "2027-03-31", decideBy: null }, "2027-01-01"), true)
  assert.equal(endingDue({ endDate: "2027-03-31", decideBy: null }, "2026-12-30"), false)
})

test("the bell notice: ref, line and where it opens", () => {
  const ref = endingRef({ clientId: 12, what: "contract", endDate: "2027-12-31", decideBy: "2027-10-02" })
  assert.equal(ref, "client:12:contract:2027-12-31:2027-10-02")
  assert.equal(endingSoonText("Revel", ref), "Revel: contract ends 31 Dec 2027, give notice by 2 Oct 2027")
  assert.equal(endingSoonText("Revel", "client:12:retainer:2027-06-30"), "Revel: media retainer ends 30 Jun 2027")
  assert.equal(endingSoonText("", "client:12:contract"), "A client: contract ending soon")
  assert.equal(targetPath("client", ref, null, "revel"), "/client/revel?tab=onboarding")
  assert.equal(targetPath("client", ref, null, null), null)
})
