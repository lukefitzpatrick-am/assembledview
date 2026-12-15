import assert from "node:assert/strict"
import test from "node:test"

import type { MonthEndClientRow, MonthEndView } from "../model.js"
import { buildMonthEndSteps, buildMonthEndTiles, MONTH_END_STEP_DEFS, nthBusinessDay, startsOnMine } from "../steps.js"

function row(over: Partial<MonthEndClientRow>): MonthEndClientRow {
  return {
    clientId: 1,
    clientName: "Krusty Krab",
    ownerName: null,
    mine: false,
    plansInMonth: 0,
    plansWithPo: 0,
    openFlags: 0,
    billing: { total: 0, approved: 0, sent: 0, inXero: 0 },
    bookedCents: 0,
    billedCents: 0,
    campaignsToFix: 0,
    reconciled: false,
    campaigns: [],
    signoffs: {},
    ...over,
  }
}

function view(rows: MonthEndClientRow[], over: Partial<MonthEndView> = {}): MonthEndView {
  return {
    month: "2026-12",
    fromMonth: "2026-07",
    pack: null,
    accountsEmailSet: true,
    rows,
    totals: {
      clients: rows.length,
      reconciled: rows.filter((r) => r.reconciled).length,
      signedByBoth: rows.filter((r) => r.signoffs.owner && r.signoffs.finance_lead).length,
      campaignsToFix: rows.reduce((t, r) => t + r.campaignsToFix, 0),
    },
    ...over,
  }
}

const byId = (steps: ReturnType<typeof buildMonthEndSteps>) => Object.fromEntries(steps.map((s) => [s.id, s]))

test("nine steps in month order, roles only", () => {
  assert.deepEqual(
    MONTH_END_STEP_DEFS.map((d) => d.id),
    ["po", "lock", "pack", "proforma", "approve", "send", "drafts", "issue", "close"],
  )
  for (const d of MONTH_END_STEP_DEFS) assert.ok(d.href.startsWith("/"), d.id)
})

test("5th business day skips weekends", () => {
  // 1 Jan 2027 is a Friday: Fri 1, Mon 4, Tue 5, Wed 6, Thu 7.
  assert.equal(nthBusinessDay("2027-01", 5), "2027-01-07")
  // 1 Feb 2027 is a Monday.
  assert.equal(nthBusinessDay("2027-02", 5), "2027-02-05")
})

test("checked steps read the board; unchecked steps go by date only, never done", () => {
  const v = view(
    [
      row({ clientId: 1, plansInMonth: 2, plansWithPo: 2, billing: { total: 4, approved: 4, sent: 1, inXero: 0 } }),
      row({ clientId: 2, plansInMonth: 1, plansWithPo: 0, billing: { total: 2, approved: 1, sent: 0, inXero: 0 } }),
    ],
    { pack: { status: "sent", sentAt: null } },
  )
  const s = byId(buildMonthEndSteps(v, "2026-12-26"))
  assert.equal(s.po.state, "due")
  assert.equal(s.po.detail, "2 of 3 plans")
  assert.equal(s.pack.state, "done")
  assert.equal(s.approve.state, "due")
  assert.equal(s.approve.detail, "5 of 6 invoices")
  assert.equal(s.send.state, "upcoming", "the 26th has not passed on the 26th")
  assert.equal(s.lock.state, "date_only_past")
  assert.equal(s.issue.state, "date_only")
  assert.equal(s.lock.detail, "")
  assert.equal(s.close.state, "upcoming", "close is due in January")
})

test("empty month: nothing to check is not counted as done", () => {
  const s = byId(buildMonthEndSteps(view([]), "2026-12-01"))
  assert.equal(s.po.state, "date_only")
  assert.equal(s.approve.state, "date_only")
  assert.equal(s.pack.state, "upcoming")
  assert.equal(s.pack.detail, "Not built")
})

test("tiles: steps done, ready to approve, gaps without a cause, clients reconciled", () => {
  const signed = { clientId: 1, throughMonth: "2026-12", role: "owner" as const, signedByEmail: "a@x", signedByName: null, signedAt: "2026-12-30" }
  const v = view(
    [
      row({ clientId: 1, plansInMonth: 1, plansWithPo: 1, billing: { total: 3, approved: 3, sent: 3, inXero: 3 }, reconciled: true, signoffs: { owner: signed, finance_lead: { ...signed, role: "finance_lead" } } }),
      row({ clientId: 2, billing: { total: 2, approved: 0, sent: 0, inXero: 0 }, campaignsToFix: 2 }),
    ],
    { pack: { status: "draft", sentAt: null } },
  )
  const steps = buildMonthEndSteps(v, "2027-01-20")
  const t = buildMonthEndTiles(v, steps)
  assert.deepEqual(t, { stepsDone: 1, stepsChecked: 6, readyToApprove: 2, gapsWithoutCause: 2, clientsReconciled: 1, clients: 2 })
})

test("the Show filter starts on Mine only for a viewer who owns a row", () => {
  assert.equal(startsOnMine(view([row({ mine: false }), row({ clientId: 2, mine: true })])), true)
  assert.equal(startsOnMine(view([row({ mine: false })])), false)
  assert.equal(startsOnMine(view([])), false)
})
