import assert from "node:assert/strict"
import test from "node:test"

import { agencyWeek, buildAgencySummary, loadBand, loadPercent, type AgencyRow } from "../agencySummary"

const row = (r: Partial<AgencyRow>): AgencyRow => ({
  client_id: 1, email: "a@x.au", status: "todo", bucket: "week", n: 1, minutes: 60, no_estimate: 0, ...r,
})

test("the week runs to Sunday, Sydney time", () => {
  // Wed 16 Dec 2026, 9am Sydney
  assert.deepEqual(agencyWeek(new Date("2026-12-15T22:00:00Z")), { today: "2026-12-16", weekEnd: "2026-12-20", nextEnd: "2026-12-27" })
  // Sunday is its own week end
  assert.equal(agencyWeek(new Date("2026-12-20T01:00:00Z")).weekEnd, "2026-12-20")
})

test("totals, clients and people", () => {
  const s = buildAgencySummary(
    [
      row({ bucket: "overdue", n: 2, minutes: 120 }),
      row({ status: "waiting", bucket: "next", minutes: 30, no_estimate: 1 }),
      row({ client_id: 2, email: "B@x.au", bucket: "later", n: 3, minutes: 600 }),
      row({ client_id: null, email: null, bucket: "none", n: 4, minutes: 240 }),
      row({ client_id: 2, email: "gone@x.au", bucket: "week", minutes: 60 }),
    ],
    [{ email: "a@x.au", name: "Ann", hours: 30 }, { email: "b@x.au", name: "Bob", hours: 7.5 }],
    "2026-12-16",
    "2026-12-20"
  )
  assert.deepEqual(s.totals, { open: 11, overdue: 2, unassigned: 4, no_estimate: 1, week_minutes: 180, team_week_minutes: 2250 })
  assert.deepEqual(s.clients.map((c) => c.client_id), [1, 2, null], "most overdue first, no client last")
  assert.deepEqual(s.clients[0], { client_id: 1, open: 3, overdue: 2, waiting: 1, minutes: 150, people: [{ email: "a@x.au", n: 3 }] })
  assert.deepEqual(s.clients[2].people, [{ email: null, n: 4 }])
  const [ann, bob] = s.people
  assert.deepEqual([ann.open, ann.overdue, ann.week_minutes, ann.next_minutes, ann.later_minutes], [3, 2, 120, 30, 0])
  assert.deepEqual([bob.open, bob.later_minutes], [3, 600], "emails match in any case")
})

test("load bands: green under 80%, amber to 100%, red over", () => {
  assert.equal(loadBand(23 * 60, 30), "under")
  assert.equal(loadBand(24 * 60, 30), "near")
  assert.equal(loadBand(30 * 60, 30), "near")
  assert.equal(loadBand(31 * 60, 30), "over")
  assert.equal(loadBand(0, 0), "under")
  assert.equal(loadBand(10, 0), "over")
  assert.equal(loadPercent(15 * 60, 30), 50)
  assert.equal(loadPercent(45 * 60, 30), 100)
})

test("Open in Codex links show everyone's open tasks for a client or a campaign (Q678)", async () => {
  const { codexOpenHref } = await import("../composeLink")
  const { parseTasksFilterParams } = await import("../queryHelpers")
  const client = parseTasksFilterParams(new URLSearchParams(codexOpenHref({ client: 7 }).split("?")[1]))
  assert.equal(client.clientId, "7")
  assert.equal(client.mine, false)
  assert.deepEqual(client.statuses, ["backlog", "todo", "in_progress", "waiting"])
  const campaign = parseTasksFilterParams(new URLSearchParams(codexOpenHref({ mba: "krk001" }).split("?")[1]))
  assert.equal(campaign.mbaNumber, "krk001")
  assert.equal(campaign.mine, false)
})
