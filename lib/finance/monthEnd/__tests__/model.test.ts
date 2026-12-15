import assert from "node:assert/strict"
import test from "node:test"

import type { TrueUpMbaRow, TrueUpStatus } from "@/lib/finance/trueUp/compute"
import { buildMonthEndView, checkSignoff, isMonthEndMonth, type MonthEndInput } from "@/lib/finance/monthEnd/model"

function comp(scheduled: number, invoiced: number, status: TrueUpStatus = "matches", suggestion = "") {
  return {
    component: "media" as const,
    scheduledToDate: scheduled,
    invoicedToDate: invoiced,
    provisionalToDate: 0,
    gap: scheduled - invoiced,
    status,
    remainingScheduled: 0,
    remainingMonths: [],
    coveredMonths: [],
    uncoveredGap: scheduled - invoiced,
    suggestion,
    underlyingStatus: status,
    coveredBy: null,
  }
}

function plan(mba: string, clientsId: number, status: TrueUpStatus, media: [number, number], decScheduled = 100): TrueUpMbaRow {
  const cell = (s: number) => ({ scheduled: s, invoiced: 0, provisional: 0, gap: 0, runningGap: 0 })
  return {
    mbaNumber: mba,
    clientName: `Client ${clientsId}`,
    clientsId,
    campaignName: `Campaign ${mba}`,
    campaignStatus: "Booked",
    campaignEndMonth: null,
    versionId: Number(mba.replace(/\D/g, "")),
    versionNumber: 1,
    status,
    components: {
      fee: comp(0, 0),
      adserving: comp(0, 0),
      production: comp(0, 0),
      media: comp(media[0], media[1], status, status === "gap" ? "Raise the missing invoice." : ""),
    },
    months: [
      { month: "2026-12", invoiceNumbers: [], provisionalInvoiceNumbers: [], components: { fee: cell(0), adserving: cell(0), production: cell(0), media: cell(decScheduled) } },
    ],
    hasProvisional: false,
    notes: [],
    actions: [],
  }
}

function input(over: Partial<MonthEndInput> = {}): MonthEndInput {
  return {
    month: "2026-12",
    report: {
      fromMonth: "2026-07",
      asOfMonth: "2026-12",
      rows: [plan("a001", 1, "matches", [500, 500]), plan("a002", 1, "gap", [900, 400]), plan("b003", 2, "matches", [300, 300], 0)],
    },
    owners: [{ clientId: 2, ownerName: "Owner B", ownerEmail: "Me@Example.com" }],
    versionHasPo: new Map([[1, true]]),
    openFlags: new Map([[1, 3]]),
    billing: new Map([[3, { total: 1, approved: 1, sent: 0, inXero: 0 }]]),
    clientNames: new Map([[3, "Billing only"]]),
    supplierCents: new Map([["a001", 450]]),
    signoffs: [],
    pack: null,
    accountsEmailSet: true,
    viewerEmail: "me@example.com",
    ...over,
  }
}

test("one row per client with steps and reconciliation to date", () => {
  const view = buildMonthEndView(input())
  assert.deepEqual(view.rows.map((r) => r.clientId), [2, 1, 3], "mine first, then most to fix")
  const a = view.rows.find((r) => r.clientId === 1)!
  assert.equal(a.plansInMonth, 2)
  assert.equal(a.plansWithPo, 1)
  assert.equal(a.openFlags, 3)
  assert.equal(a.bookedCents, 1400)
  assert.equal(a.billedCents, 900)
  assert.equal(a.campaignsToFix, 1)
  assert.equal(a.reconciled, false)
  assert.equal(a.campaigns[0].mbaNumber, "a002", "campaigns to fix come first")
  assert.equal(a.campaigns[0].cause, "Raise the missing invoice.")
  assert.equal(a.campaigns[1].supplierCents, 450)
  const b = view.rows.find((r) => r.clientId === 2)!
  assert.equal(b.mine, true)
  assert.equal(b.plansInMonth, 0, "no schedule in the month")
  assert.equal(b.reconciled, true)
  assert.equal(view.rows.find((r) => r.clientId === 3)!.clientName, "Billing only")
  assert.equal(view.rows.find((r) => r.clientId === 3)!.reconciled, false, "billing with no plan is never reconciled")
  assert.deepEqual(view.totals, { clients: 3, reconciled: 1, signedByBoth: 0, campaignsToFix: 1 })
})

test("an explained note is the written cause", () => {
  const p = plan("a002", 1, "explained", [900, 400])
  p.actions = [{ id: 1, component: "media", action: "explained", gapCents: 500, amountCents: 0, asOfMonth: "2026-12", billingRevisionId: null, reasonCode: null, note: "Rebate agreed", xeroInvoiceId: null, createdAt: "", createdByName: null, months: [], strategy: null }]
  const view = buildMonthEndView(input({ report: { fromMonth: "2026-07", asOfMonth: "2026-12", rows: [p] } }))
  const a = view.rows.find((r) => r.clientId === 1)!
  assert.equal(a.campaigns[0].cause, "Rebate agreed")
  assert.equal(a.reconciled, true)
})

test("sign-off rules: reconciled only, owner first, lead is someone else, newest wins", () => {
  const signed = { clientId: 2, throughMonth: "2026-12", role: "owner" as const, signedByEmail: "me@example.com", signedByName: "Me", signedAt: "2027-01-14T01:00:00Z" }
  const older = { ...signed, signedByEmail: "old@example.com", signedAt: "2027-01-13T01:00:00Z" }
  const view = buildMonthEndView(input({ signoffs: [signed, older, { ...signed, throughMonth: "2026-11" }] }))
  const b = view.rows.find((r) => r.clientId === 2)!
  assert.equal(b.signoffs.owner?.signedByEmail, "me@example.com")
  assert.deepEqual(checkSignoff(b, "finance_lead", "ME@example.com").ok, false)
  assert.deepEqual(checkSignoff(b, "finance_lead", "lead@example.com"), { ok: true })
  assert.equal(checkSignoff(b, "owner", "lead@example.com").ok, false, "a role signs once a month")
  const a = view.rows.find((r) => r.clientId === 1)!
  assert.equal(checkSignoff(a, "owner", "x@example.com").ok, false)
  const c = view.rows.find((r) => r.clientId === 3)!
  assert.equal(checkSignoff(c, "owner", "x@example.com").ok, false, "no plan, nothing to sign")
  const signedOnce = buildMonthEndView(input({ signoffs: [{ ...signed, clientId: 1 }] })).rows.find((r) => r.clientId === 1)!
  assert.equal(checkSignoff({ ...signedOnce, reconciled: true }, "finance_lead", "x@example.com").ok, true)
  assert.equal(checkSignoff(undefined, "owner", "x@example.com").ok, false)
})

test("months start at July 2026", () => {
  assert.equal(isMonthEndMonth("2026-07"), true)
  assert.equal(isMonthEndMonth("2026-06"), false)
  assert.equal(isMonthEndMonth("2026-13"), false)
  assert.equal(isMonthEndMonth(7), false)
})
