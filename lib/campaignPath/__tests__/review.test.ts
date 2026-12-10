import assert from "node:assert/strict"
import test from "node:test"

import { approvalFileName, approvalFileProblem, bookingBeforeApproval, changesForAva, cleanNote, plainPublishNote } from "../review"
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

test("approval files: pdf, email or picture, not empty, at most 25 MB", () => {
  assert.equal(approvalFileProblem("mba.pdf", 10), null)
  assert.equal(approvalFileProblem("mail.msg", 10), null)
  assert.match(approvalFileProblem("plan.xlsx", 10) ?? "", /PDF/)
  assert.match(approvalFileProblem("mba.pdf", 0) ?? "", /empty/)
  assert.match(approvalFileProblem("mba.pdf", 26 * 1024 * 1024) ?? "", /25 MB/)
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
