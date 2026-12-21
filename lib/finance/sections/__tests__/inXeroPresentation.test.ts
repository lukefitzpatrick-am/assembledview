import assert from "node:assert/strict"
import test from "node:test"
import type { InXeroRow } from "../../xeroCampaignMonth.js"
import { INVOICING_CLIENT_GRID_CLASS } from "../invoicingRowPresentation.js"
import { IN_XERO_CLIENT_GRID_CLASS, IN_XERO_SECTIONS, groupInXeroRowsByClient, inXeroActions, rowsInSection } from "../inXeroPresentation.js"

function row(partial: Partial<InXeroRow> & Pick<InXeroRow, "key" | "status">): InXeroRow {
  return {
    campaign: "BIC001",
    clientId: 1,
    clientName: "BIC",
    month: "2026-10",
    avCents: 100,
    xeroCents: 100,
    gapCents: 0,
    reason: "",
    nextStep: "",
    canAdopt: false,
    recordKeys: ["k"],
    invoices: [],
    ...partial,
  }
}

test("every status has exactly one section", () => {
  const statuses = IN_XERO_SECTIONS.flatMap((s) => s.statuses)
  assert.equal(new Set(statuses).size, statuses.length)
  assert.deepEqual(
    [...statuses].sort(),
    ["agrees", "differs", "early_late", "no_av_billing", "no_campaign", "not_in_xero", "resolved", "small_gap"],
  )
})

test("actions: Adopt and Dispute only one to one, Mark explained when AV billing exists, Assign for invoices with no billing", () => {
  assert.deepEqual(inXeroActions(row({ key: "a", status: "differs", canAdopt: true })), { adopt: true, dispute: true, explain: true, assign: false })
  assert.deepEqual(inXeroActions(row({ key: "b", status: "differs" })), { adopt: false, dispute: false, explain: true, assign: false })
  assert.deepEqual(inXeroActions(row({ key: "c", status: "no_campaign", recordKeys: [] })), { adopt: false, dispute: false, explain: false, assign: true })
  assert.deepEqual(inXeroActions(row({ key: "d", status: "resolved", canAdopt: true })), { adopt: false, dispute: false, explain: false, assign: false })
})

test("client cards keep first-seen order by biggest gap; same grid as invoicing", () => {
  assert.equal(IN_XERO_CLIENT_GRID_CLASS, INVOICING_CLIENT_GRID_CLASS)
  const cards = groupInXeroRowsByClient([
    row({ key: "1", status: "differs", gapCents: -500 }),
    row({ key: "2", status: "differs", clientId: 2, clientName: "Golf", gapCents: 9_000 }),
    row({ key: "3", status: "differs", gapCents: 700 }),
  ])
  assert.deepEqual(cards.map((c) => c.clientName), ["Golf", "BIC"])
  assert.deepEqual(cards[1]!.rows.map((r) => r.key), ["3", "1"])
  assert.equal(rowsInSection([row({ key: "x", status: "no_av_billing" })], IN_XERO_SECTIONS[0]!).length, 1)
})
