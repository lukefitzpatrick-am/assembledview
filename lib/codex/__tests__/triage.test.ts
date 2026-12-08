import assert from "node:assert/strict"
import test from "node:test"

import {
  bulkBatches,
  groupTriage,
  isStale,
  livePlansOn,
  meetingDay,
  parseStaleDays,
  staleIds,
  type TriageNote,
  type TriagePlan,
  type TriageTask,
} from "../triage"

const now = new Date("2026-11-29T00:00:00Z")

function task(id: number, over: Partial<TriageTask> = {}): TriageTask {
  return {
    id,
    title: `Task ${id}`,
    status: "todo",
    assignee_email: "a@x.com",
    assignee_name: "A",
    client_id: 1,
    mba_number: null,
    created_at: "2026-10-01T00:00:00Z",
    last_activity_at: "2026-10-01T00:00:00Z",
    note_id: 10,
    ...over,
  }
}

const plan = (mba: string, start: string | null, end: string | null): TriagePlan => ({
  mba_number: mba,
  campaign_name: null,
  client_id: 1,
  start_date: start,
  end_date: end,
})

test("parseStaleDays keeps 1 to 365 and falls back to 30", () => {
  assert.equal(parseStaleDays("14"), 14)
  assert.equal(parseStaleDays(90), 90)
  for (const bad of ["0", "366", "-1", "abc", "", null, undefined, 3.5]) assert.equal(parseStaleDays(bad), 30)
})

test("isStale and staleIds use last activity against now", () => {
  assert.equal(isStale(task(1, { last_activity_at: "2026-10-29T23:59:00Z" }), 30, now), true)
  assert.equal(isStale(task(1, { last_activity_at: "2026-10-30T00:00:01Z" }), 30, now), false)
  assert.equal(isStale(task(1, { last_activity_at: "nope" }), 30, now), false)
  assert.deepEqual(staleIds([task(1), task(2, { last_activity_at: "2026-11-28T00:00:00Z" }), task(3)], 30, now), [1, 3])
})

test("meetingDay is the Sydney date", () => {
  assert.equal(meetingDay("2026-11-28T22:00:00Z"), "2026-11-29")
  assert.equal(meetingDay(null), null)
  assert.equal(meetingDay("bad"), null)
})

test("livePlansOn: inclusive dates, open end, latest start first, at most 3", () => {
  const plans = [
    plan("old", "2026-01-01", "2026-03-01"),
    plan("p1", "2026-11-01", "2026-11-29"),
    plan("p2", "2026-10-01", null),
    plan("p3", "2026-11-29", "2026-12-31"),
    plan("p4", "2026-09-01", "2026-12-01"),
    plan("nostart", null, null),
  ]
  assert.deepEqual(livePlansOn(plans, "2026-11-29").map((p) => p.mba_number), ["p3", "p1", "p2"])
  assert.deepEqual(livePlansOn(plans, null), [])
})

test("groupTriage: assignees by count, unassigned last, meetings newest first, suggestions per meeting", () => {
  const notes = new Map<number, TriageNote>([
    [10, { id: 10, title: "Old meeting", meeting_date: "2026-10-01T00:00:00Z", client_id: 1 }],
    [11, { id: 11, title: "New meeting", meeting_date: "2026-11-20T00:00:00Z", client_id: 1 }],
  ])
  const plans = new Map([[1, [plan("live", "2026-11-01", "2026-11-30")]]])
  const groups = groupTriage(
    [
      task(1, { assignee_email: null, assignee_name: null }),
      task(2, { assignee_email: "b@x.com", assignee_name: "B" }),
      task(3, { note_id: 11, created_at: "2026-11-21T00:00:00Z" }),
      task(4, { assignee_email: "A@X.com " }),
      task(5, { note_id: null }),
    ],
    notes,
    plans,
  )
  assert.deepEqual(groups.map((g) => [g.assignee_email, g.count]), [["a@x.com", 3], ["b@x.com", 1], [null, 1]])
  const a = groups[0]
  assert.deepEqual(a.meetings.map((m) => m.note_id), [11, 10, null])
  assert.deepEqual(a.meetings[0].suggested.map((p) => p.mba_number), ["live"])
  assert.deepEqual(a.meetings[1].suggested, [])
  assert.deepEqual(a.meetings[1].tasks.map((t) => t.id), [4])
})

test("bulkBatches splits into the bulk route's 200", () => {
  const ids = Array.from({ length: 450 }, (_, i) => i + 1)
  assert.deepEqual(bulkBatches(ids).map((b) => b.length), [200, 200, 50])
  assert.deepEqual(bulkBatches([]), [])
})
