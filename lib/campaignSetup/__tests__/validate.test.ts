import assert from "node:assert/strict"
import test from "node:test"

import { briefFileProblem, campaignNameProblem, parseSetupInput } from "../validate"
import { END_BEFORE_START_MESSAGE } from "@/lib/mediaplan/dateOrder"

const base = {
  requestId: "3f2b1c9e-8a7d-4c6b-9e5f-1a2b3c4d5e6f",
  clientId: 7,
  campaignName: "  Patty   Launch ",
  start: "2027-02-01",
  end: "2027-03-31",
  accountLead: "Sam@AssembledMedia.com.au",
  team: ["sam@assembledmedia.com.au", "jo@assembledmedia.com.au"],
  responseDue: "2027-01-10",
  approvalDue: "",
  budget: "50000",
  howBriefed: "Email",
  setUpTeams: true,
  makeTasks: true,
}
const today = "2026-12-10"

test("a good body is cleaned", () => {
  const r = parseSetupInput(base, today)
  assert.ok(r.ok)
  if (!r.ok) return
  assert.equal(r.value.campaignName, "Patty Launch")
  assert.equal(r.value.accountLead, "sam@assembledmedia.com.au")
  assert.deepEqual(r.value.team, ["sam@assembledmedia.com.au", "jo@assembledmedia.com.au"])
  assert.equal(r.value.budget, 50000)
  assert.equal(r.value.howBriefed, "email")
  assert.equal(r.value.approvalDue, null)
  assert.equal(r.value.teamsSkippedReason, null)
})

test("name characters Teams and SharePoint refuse are stopped", () => {
  for (const bad of ['Patty: Launch', "Patty/Launch", "Launch.", ".Launch", 'A "b"', "x|y", "a?b", "a*b", "a<b>"]) {
    const r = parseSetupInput({ ...base, campaignName: bad }, today)
    assert.equal(r.ok, false, bad)
  }
  assert.match(campaignNameProblem("x".repeat(101)) ?? "", /longer than 100/)
  assert.equal(campaignNameProblem("Patty Launch 2027"), null)
})

test("date order uses the plan form's message, and response due can't be past", () => {
  const r = parseSetupInput({ ...base, start: "2027-03-01", end: "2027-02-01" }, today)
  assert.deepEqual(r, { ok: false, error: END_BEFORE_START_MESSAGE })
  assert.equal(parseSetupInput({ ...base, responseDue: "2026-12-09" }, today).ok, false)
  assert.equal(parseSetupInput({ ...base, start: "2027-02-30" }, today).ok, false)
})

test("staff only, at most 10, a reason when Teams is unticked", () => {
  assert.equal(parseSetupInput({ ...base, team: ["x@client.com"] }, today).ok, false)
  assert.equal(parseSetupInput({ ...base, accountLead: "x@client.com" }, today).ok, false)
  const eleven = Array.from({ length: 11 }, (_, i) => `p${i}@assembledmedia.com.au`)
  assert.equal(parseSetupInput({ ...base, team: eleven }, today).ok, false)
  assert.equal(parseSetupInput({ ...base, setUpTeams: false, teamsSkippedReason: " " }, today).ok, false)
  const r = parseSetupInput({ ...base, setUpTeams: false, teamsSkippedReason: "Client keeps files in their own drive" }, today)
  assert.ok(r.ok && r.value.teamsSkippedReason === "Client keeps files in their own drive")
})

test("a missing request id or client is refused", () => {
  assert.equal(parseSetupInput({ ...base, requestId: "abc" }, today).ok, false)
  assert.equal(parseSetupInput({ ...base, clientId: 0 }, today).ok, false)
})

test("brief files: allowed types, 25 MB, names SharePoint takes", () => {
  assert.equal(briefFileProblem("Brief.PDF", 1000), null)
  assert.equal(briefFileProblem("brief.msg", 1000), null)
  assert.match(briefFileProblem("brief.zip", 1000) ?? "", /PDF, Word/)
  assert.match(briefFileProblem("brief.pdf", 26 * 1024 * 1024) ?? "", /25 MB/)
  assert.match(briefFileProblem("a:b.pdf", 10) ?? "", /characters/)
})

test("response due is optional; response type defaults to full and must be known", () => {
  const none = parseSetupInput({ ...base, responseDue: "" }, today)
  assert.ok(none.ok && none.value.responseDue === null && none.value.responseType === "full")
  const simple = parseSetupInput({ ...base, responseType: "Simple" }, today)
  assert.ok(simple.ok && simple.value.responseType === "simple")
  assert.equal(parseSetupInput({ ...base, responseType: "huge" }, today).ok, false)
  assert.equal(parseSetupInput({ ...base, responseDue: "2027-02-30" }, today).ok, false)
})
