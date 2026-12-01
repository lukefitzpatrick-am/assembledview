import assert from "node:assert/strict"
import test from "node:test"

import type { UnmappedDeliveryRow } from "@/lib/pacing/admin/unmappedDelivery"

import { unmatchedDeliveryFindings } from "../unmatchedFindings"

function row(id: string, suggestion: UnmappedDeliveryRow["suggestion"], campaignName = "Tour"): UnmappedDeliveryRow {
  return {
    channel: "Social - Meta",
    platformEntityId: id,
    name: `Ad set ${id}`,
    campaignName,
    account: null,
    firstDate: "2026-11-01",
    lastDate: "2026-11-20",
    spend: 100,
    impressions: 1000,
    currentLineItemId: null,
    suggestion,
  }
}

const relabel = (line: string) => ({ kind: "relabel" as const, mba: "pgaa001", lineItemId: line, action: "Relabel it." })
const NONE = new Set<string>()

test("UX2 D4 A: a one-entity relabel item opens Relabels > New with everything filled in", () => {
  const [f] = unmatchedDeliveryFindings([row("1", relabel("pgaa001sm1"))], null, NONE)
  assert.equal(f!.fixLabel, "Relabel to this line")
  assert.equal(
    f!.fixHref,
    "/pacing/admin/relabels?mba=pgaa001&line=pgaa001sm1&channel=Social+-+Meta&entity=1",
  )
})

test("UX2 D4 A: two entities on one line share an item that opens the plan's queue", () => {
  const found = unmatchedDeliveryFindings([row("1", relabel("pgaa001sm1")), row("2", relabel("pgaa001sm1"))], null, NONE)
  assert.equal(found.length, 1)
  assert.equal(found[0]!.fixLabel, "Open the unmatched queue")
  assert.equal(found[0]!.fixHref, "/pacing/admin/relabels?tab=unmapped&mba=pgaa001")
  assert.match(found[0]!.message, /Ad set 1.*Ad set 2/)
})

test("UX2 D4 A: other suggestions keep the queue link; no plan goes to the ops owner; test clients are skipped", () => {
  const found = unmatchedDeliveryFindings(
    [
      row("3", { kind: "add_line", mba: "pgaa001", lineItemId: "pgaa001sm9", action: "Add the line." }),
      row("4", { kind: "rename", mba: null, lineItemId: null, action: "Rename it." }, "bic-generic"),
      row("5", relabel("krus001sm1")),
    ],
    "ops@am.test",
    new Set(["pgaa001x"]),
  )
  const byPlan = Object.fromEntries(found.map((f) => [`${f.mbaNumber}|${f.lineItemId}`, f]))
  assert.equal(byPlan["pgaa001|pgaa001sm9"]!.fixHref, "/pacing/admin/relabels?tab=unmapped&mba=pgaa001")
  assert.equal(byPlan["No plan|Campaign: bic-generic"]!.ownerEmail, "ops@am.test")
  assert.equal(byPlan["No plan|Campaign: bic-generic"]!.fixHref, "/pacing/admin/relabels?tab=unmapped")

  const skipped = unmatchedDeliveryFindings([row("6", relabel("pgaa001sm1"))], null, new Set(["pgaa001"]))
  assert.deepEqual(skipped, [])
})
