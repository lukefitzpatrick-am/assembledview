import assert from "node:assert/strict"
import test from "node:test"

import { teamArchiveAction, teamArchiveDueOn } from "@/lib/clients/teamArchive"

test("due 60 days after the Melbourne date of archiving", () => {
  assert.equal(teamArchiveDueOn("2026-12-16T00:10:00Z"), "2027-02-14")
  // 11pm UTC on 15 Dec is 16 Dec in Melbourne.
  assert.equal(teamArchiveDueOn("2026-12-15T23:00:00Z"), "2027-02-14")
})

test("Q708: archive when every client on the code is archived 60 days, once", () => {
  const at = "2026-12-16T00:10:00Z"
  assert.equal(teamArchiveAction({ archivedAts: [at], last: null }, "2027-02-13"), null)
  assert.equal(teamArchiveAction({ archivedAts: [at], last: null }, "2027-02-14"), "archive")
  assert.equal(teamArchiveAction({ archivedAts: [at], last: { action: "team_archived", outcome: "success" } }, "2027-03-01"), null)
  assert.equal(teamArchiveAction({ archivedAts: [at, null], last: null }, "2027-03-01"), null, "a sister client is still active")
  assert.equal(teamArchiveAction({ archivedAts: [], last: null }, "2027-03-01"), null)
  assert.equal(
    teamArchiveAction({ archivedAts: [at], last: { action: "team_unarchived", outcome: "success" } }, "2027-03-01"),
    "archive",
    "archived again after a restore",
  )
})

test("restore unarchives only after AV archived the Team", () => {
  assert.equal(teamArchiveAction({ archivedAts: [null], last: { action: "team_archived", outcome: "success" } }, "2027-03-01"), "unarchive")
  assert.equal(teamArchiveAction({ archivedAts: [null], last: null }, "2027-03-01"), null)
  assert.equal(teamArchiveAction({ archivedAts: [null], last: { action: "team_unarchived", outcome: "success" } }, "2027-03-01"), null)
})
