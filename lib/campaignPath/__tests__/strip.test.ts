import assert from "node:assert/strict"
import test from "node:test"

import { campaignPath, markRefusal, type PathFacts } from "../strip"

const base: PathFacts = {
  today: "2027-01-05",
  status: "planned",
  start: "2027-02-01",
  end: "2027-03-31",
  hasSetup: true,
  teams: "none",
  teamsSkipped: false,
  latestVersion: null,
  marks: [],
}
const states = (f: PathFacts) => campaignPath(f).steps.map((s) => s.state).join(",")
const m = (step: "brief_confirmed" | "response_presented" | "peer_reviewed" | "closed", versionNumber: number | null = null) =>
  ({ step, versionNumber, markedBy: "mia.wong@assembledmedia.com.au", markedAt: "2027-01-04T01:00:00Z" })

test("new shell: Brief is now, the rest to do; Not in Teams", () => {
  const p = campaignPath(base)
  assert.equal(p.now, 1)
  assert.equal(states(base), "now,todo,todo,todo,todo,todo,todo")
  assert.equal(p.steps[1].detail, "Not in Teams")
  assert.deepEqual(p.steps[0].actions, [{ mark: "brief_confirmed", on: true, label: "Brief confirmed" }])
})

test("brief confirmed and in Teams: Plan is now; untick offered", () => {
  const f = { ...base, teams: "ready" as const, marks: [m("brief_confirmed")] }
  const p = campaignPath(f)
  assert.equal(p.now, 3)
  assert.match(p.steps[0].detail ?? "", /^Confirmed: Mia Wong, 4 Jan 2027$/)
  assert.equal(p.steps[0].actions[0].on, false)
})

test("plan built without the brief tick: Brief shows not ticked, Review is now; peer review optional", () => {
  const f = { ...base, latestVersion: 2 }
  assert.equal(states(f), "not_ticked,not_ticked,not_ticked,done,now,todo,todo")
  const p = campaignPath(f)
  assert.equal(p.steps[4].actions[0].label, "Peer reviewed v2")
  assert.equal(p.steps[4].actions[0].versionNumber, 2)
})

test("made before Create campaign: steps 1 to 3 say Before AV", () => {
  const f = { ...base, hasSetup: false, latestVersion: 1, status: "booked", today: "2027-02-10" }
  const p = campaignPath(f)
  assert.equal(states(f), "before_av,before_av,before_av,done,done,now,todo")
  assert.equal(p.steps[0].detail, "Before AV")
  assert.match(p.steps[5].detail ?? "", /^Live to 31 Mar 2027/)
})

test("peer review is per version: a newer version needs its own tick", () => {
  const f = { ...base, latestVersion: 3, marks: [m("peer_reviewed", 2)] }
  const p = campaignPath(f)
  assert.equal(p.steps[4].actions[0].on, true)
  assert.equal(markRefusal(p, { mark: "peer_reviewed", on: true, versionNumber: 2 }, 3), "A newer plan version exists. Reload the page.")
  assert.equal(markRefusal(p, { mark: "peer_reviewed", on: true, versionNumber: 3 }, 3), null)
})

test("approved, ended: Report is now with the PCA window 4 to 6 weeks on; Close offered", () => {
  const f = { ...base, status: "approved", latestVersion: 4, today: "2027-04-02" }
  const p = campaignPath(f)
  assert.equal(p.now, 7)
  assert.equal(p.steps[5].state, "done")
  assert.equal(p.steps[6].detail, "PCA due 28 Apr 2027 to 12 May 2027")
  assert.deepEqual(p.steps[6].actions, [{ mark: "closed", on: true, label: "Close campaign" }])
  assert.equal(markRefusal(p, { mark: "closed", on: true }, 4), null)
})

test("Close is refused before the end date", () => {
  const p = campaignPath({ ...base, status: "approved", latestVersion: 4, today: "2027-03-31" })
  assert.equal(p.steps[6].actions.length, 0)
  assert.equal(markRefusal(p, { mark: "closed", on: true }, 4), "Close the campaign once it has ended. A campaign that never ran is cancelled instead.")
})

test("closed: no step is now, Reopen offered", () => {
  const p = campaignPath({ ...base, status: "approved", latestVersion: 4, today: "2027-06-01", marks: [m("closed")] })
  assert.equal(p.now, null)
  assert.equal(p.closed, true)
  assert.equal(p.steps[6].actions[0].label, "Reopen")
})

test("cancelled: no now, no ticks, any tick refused", () => {
  const p = campaignPath({ ...base, status: "cancelled", latestVersion: 1 })
  assert.equal(p.cancelled, true)
  assert.equal(p.now, null)
  assert.ok(p.steps.every((s) => s.actions.length === 0))
  assert.equal(markRefusal(p, { mark: "brief_confirmed", on: true }, 1), "This campaign is cancelled.")
})

test("Teams skipped counts as set up", () => {
  assert.equal(campaignPath({ ...base, teamsSkipped: true }).steps[1].state, "done")
})

test("a Planned campaign with no plan past its end date is not offered Close (it is cancelled instead)", () => {
  const p = campaignPath({ ...base, today: "2027-04-02" })
  assert.equal(p.steps[6].actions.length, 0)
  assert.match(markRefusal(p, { mark: "closed", on: true }, null) ?? "", /cancelled instead/)
})

test("a legacy Completed campaign with no end date can be closed; booked reads Booked", () => {
  const p = campaignPath({ ...base, status: "completed", end: null, latestVersion: 2 })
  assert.equal(p.steps[6].actions[0].label, "Close campaign")
  const b = campaignPath({ ...base, status: "booked", latestVersion: 2, today: "2027-02-10" })
  assert.equal(b.steps[4].detail, "Booked")
})
