import assert from "node:assert/strict"
import test from "node:test"

import { approvalFileName, approvalFileProblem, bookingBeforeApproval, changesForAva, cleanNote, olderPlansAtTop, plainPublishNote } from "../review"
import type { VersionChanges } from "@/lib/mediaplan/versionChanges"

const changes: VersionChanges = {
  same: false,
  plan: [{ field: "campaignBudgetCents", label: "Campaign budget", before: "$50,000.00", after: "$56,000.00" }],
  lines: [
    { kind: "added", lineItemId: "a", channel: "socialmedia", summary: "TikTok" },
    { kind: "removed", lineItemId: "b", channel: "radio", summary: "Nova FM" },
    { kind: "changed", lineItemId: "c", channel: "ooh", summary: "Bikini Bottom Outdoor", fields: [{ field: "buyType", label: "Buy type", before: "cpm", after: "fixed_cost" }] },
  ],
}

test("approval file name follows CAM-08 and keeps the uploaded extension", () => {
  assert.equal(approvalFileName("krusty012", 3, "2026-12-10", "Signed MBA.PDF"), "krusty012 - Client approval - v3 - 20261210.pdf")
  assert.equal(approvalFileName("krusty012", 1, "2026-01-05", "re approval.eml"), "krusty012 - Client approval - v1 - 20260105.eml")
})

test("approval files: pdf, email or picture, not empty, at most 4 MB", () => {
  assert.equal(approvalFileProblem("mba.pdf", 10), null)
  assert.equal(approvalFileProblem("mail.msg", 10), null)
  assert.match(approvalFileProblem("plan.xlsx", 10) ?? "", /PDF/)
  assert.match(approvalFileProblem("mba.pdf", 0) ?? "", /empty/)
  assert.match(approvalFileProblem("mba.pdf", 5 * 1024 * 1024) ?? "", /4 MB/)
})

test("the plain note names what changed; first and unchanged versions say so", () => {
  assert.equal(plainPublishNote(null), "First version sent to the client.")
  assert.equal(plainPublishNote({ same: true, plan: [], lines: [] }), "Sent again with no changes to the plan.")
  assert.equal(
    plainPublishNote(changes),
    "Campaign budget $50,000.00 to $56,000.00; added TikTok; removed Nova FM; 1 line changed",
  )
  assert.match(changesForAva(changes), /Line changed \(ooh\): Bikini Bottom Outdoor: Buy type cpm -> fixed_cost/)
})

test("notes are one line, no em dashes, at most 300 characters", () => {
  assert.equal(cleanNote("Radio down — TikTok in\n\nnew line"), "Radio down , TikTok in new line")
  assert.equal(cleanNote("x".repeat(400)).length, 300)
  assert.equal(cleanNote(undefined), "")
})

test("booking warning only when files are in 08 and the campaign isn't approved", () => {
  assert.equal(bookingBeforeApproval({ status: "planned", filesIn08: 0 }), null)
  assert.match(bookingBeforeApproval({ status: "planned", filesIn08: 2 }) ?? "", /^2 files are in 08/)
  assert.match(bookingBeforeApproval({ status: "draft", filesIn08: 1 }) ?? "", /^1 file is in 08/)
  assert.equal(bookingBeforeApproval({ status: "approved", filesIn08: 3 }), null)
  assert.equal(bookingBeforeApproval({ status: "booked", filesIn08: 3 }), null)
})

test("olderPlansAtTop picks older published plans at the top, never the new one, AA, drafts or folders", () => {
  const kids = [
    { id: "1", name: "Boss - Summer - Media Plan - v3.xlsx", isFolder: false },
    { id: "2", name: "Boss - Summer - Media Plan - v4.xlsx", isFolder: false },
    { id: "3", name: "Boss - Old name - Media Plan - v2 (2).xlsx", isFolder: false },
    { id: "4", name: "Boss - Summer - Media Plan (AA) - v3.xlsx", isFolder: false },
    { id: "5", name: "DRAFT - Boss - Summer - Media Plan - not for client.xlsx", isFolder: false },
    { id: "6", name: "06. Media Plan Archive", isFolder: true },
    { id: "7", name: "Boss - Summer - Media Plan - v2 partial.xlsx", isFolder: false },
    { id: "8", name: "notes.xlsx", isFolder: false },
    { id: "9", name: "Boss - Summer - Media Plan - v5.xlsx", isFolder: false },
    { id: "10", name: "Boss - Summer - Media Plan - v4 (2).xlsx", isFolder: false },
  ]
  assert.deepEqual(
    olderPlansAtTop(kids, "Boss - Summer - Media Plan - v4.xlsx").map((c) => c.id),
    ["1", "3", "7"],
  )
  // A name with no version moves nothing.
  assert.deepEqual(olderPlansAtTop(kids, "plan.xlsx"), [])
})

test("olderPlansAtTop keeps AA plans and naming workbooks to their own kind", () => {
  const kids = [
    { id: "p3", name: "Boss - Summer - Media Plan - v3.xlsx", isFolder: false },
    { id: "a3", name: "Boss - Summer - Media Plan (AA) - v3.xlsx", isFolder: false },
    { id: "a5", name: "Boss - Summer - Media Plan (AA) - v5.xlsx", isFolder: false },
    { id: "n3", name: "naming-boss009-v3-20261201.xlsx", isFolder: false },
    { id: "n4", name: "naming-boss009-v4-20261210 (2).xlsx", isFolder: false },
    { id: "n4b", name: "naming-boss009-v4-20261216.xlsx", isFolder: false },
  ]
  assert.deepEqual(olderPlansAtTop(kids, "Boss - Summer - Media Plan (AA) - v4.xlsx").map((c) => c.id), ["a3"])
  assert.deepEqual(olderPlansAtTop(kids, "naming-boss009-v4-20261216.xlsx").map((c) => c.id), ["n3"])
  assert.deepEqual(olderPlansAtTop(kids, "Boss - Summer - Media Plan - v4.xlsx").map((c) => c.id), ["p3"])
})
