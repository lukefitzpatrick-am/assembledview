import assert from "node:assert/strict"
import test from "node:test"

import { clientListStatus, rowMatchesClientCounter, startsSoon, type ClientListRow } from "@/lib/clients/hubList"

const base = { id: 1, slug: "krusty-krab", clientName: "Krusty Krab", liveCampaigns: 0, totalSpend: 0, nextStart: null }

test("status: setting up wins, then live, then between, else quiet", () => {
  assert.equal(clientListStatus({ ...base, liveCampaigns: 2 }, true), "setting_up")
  assert.equal(clientListStatus({ ...base, liveCampaigns: 2 }, false), "live")
  assert.equal(clientListStatus({ ...base, nextStart: "2027-01-20" }, false), "between")
  assert.equal(clientListStatus({ ...base, totalSpend: 54000 }, false), "between")
  assert.equal(clientListStatus(base, false), "quiet")
})

test("starting soon is after today and within 14 days", () => {
  assert.equal(startsSoon({ nextStart: "2026-12-29" }, "2026-12-15"), true)
  assert.equal(startsSoon({ nextStart: "2026-12-30" }, "2026-12-15"), false)
  assert.equal(startsSoon({ nextStart: "2026-12-15" }, "2026-12-15"), false)
  assert.equal(startsSoon({ nextStart: null }, "2026-12-15"), false)
})

test("counters filter rows; an unknown Team link or overdue count never matches", () => {
  const row = (over: Partial<ClientListRow>): ClientListRow => ({ ...base, status: "quiet", overdue: null, teamLinked: null, following: false, ...over })
  assert.equal(rowMatchesClientCounter(row({ teamLinked: false }), "no_team", "2026-12-15"), true)
  assert.equal(rowMatchesClientCounter(row({ teamLinked: null }), "no_team", "2026-12-15"), false)
  assert.equal(rowMatchesClientCounter(row({ overdue: 1 }), "overdue", "2026-12-15"), true)
  assert.equal(rowMatchesClientCounter(row({ overdue: null }), "overdue", "2026-12-15"), false)
  assert.equal(rowMatchesClientCounter(row({ following: true }), "following", "2026-12-15"), true)
  assert.equal(rowMatchesClientCounter(row({ status: "setting_up" }), "setting_up", "2026-12-15"), true)
  assert.equal(rowMatchesClientCounter(row({}), "all", "2026-12-15"), true)
})

test("archived wins and shows only under the Archived counter (Q710)", () => {
  assert.equal(clientListStatus({ ...base, liveCampaigns: 2, archivedAt: "2026-12-16T00:00:00Z" }, true), "archived")
  const row: ClientListRow = { ...base, status: "archived", overdue: 2, teamLinked: false, following: true }
  for (const c of ["all", "following", "overdue", "no_team", "live"] as const) {
    assert.equal(rowMatchesClientCounter(row, c, "2026-12-15"), false, c)
  }
  assert.equal(rowMatchesClientCounter(row, "archived", "2026-12-15"), true)
})
