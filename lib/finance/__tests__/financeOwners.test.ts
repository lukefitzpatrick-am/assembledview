import assert from "node:assert/strict"
import test from "node:test"

import {
  financeOwnerNameByClient,
  mergeFinanceOwnerRows,
  parseFinanceOwnerUpdate,
  parsePurchaseOrderInput,
  purchaseOrderFlag,
  type PurchaseOrderRow,
} from "../financeOwners.js"
import { splitClientDetailsMissing } from "../resolveApproveGrains.js"
import { isMissingFinanceOwnersTable } from "../financeOwnersStore.js"

const PROFILE = {
  backupTeamMemberId: null,
  backupName: null,
  poRequired: false,
  invoiceGrouping: "campaign" as const,
  billingTiming: null,
  missingDetails: [],
  purchaseOrders: [],
}

test("parse: sets an owner from numbers or numeric strings", () => {
  assert.deepEqual(parseFinanceOwnerUpdate({ client_id: 25, team_member_id: 3 }), {
    ok: true,
    value: { clientId: 25, teamMemberId: 3 },
  })
  assert.deepEqual(parseFinanceOwnerUpdate({ client_id: "25", team_member_id: "3" }), {
    ok: true,
    value: { clientId: 25, teamMemberId: 3 },
  })
})

test("parse: null or empty team member clears the owner", () => {
  assert.deepEqual(parseFinanceOwnerUpdate({ client_id: 25, team_member_id: null }), {
    ok: true,
    value: { clientId: 25, teamMemberId: null },
  })
  assert.deepEqual(parseFinanceOwnerUpdate({ client_id: 25, team_member_id: "" }), {
    ok: true,
    value: { clientId: 25, teamMemberId: null },
  })
})

test("parse: refuses bad bodies", () => {
  for (const body of [
    null,
    [],
    "x",
    {},
    { client_id: 0, team_member_id: 1 },
    { client_id: -2, team_member_id: 1 },
    { client_id: 1.5, team_member_id: 1 },
    { client_id: 1 },
    { client_id: 1, team_member_id: "abc" },
    { client_id: 1, team_member_id: 0 },
  ]) {
    assert.equal(parseFinanceOwnerUpdate(body).ok, false, JSON.stringify(body))
  }
})

test("merge: every client once, sorted, owner fields only where a row exists", () => {
  const rows = mergeFinanceOwnerRows({
    clients: [
      { id: 2, name: "Penfolds" },
      { id: 1, name: "bic" },
      { id: 3, name: "  " },
    ],
    owners: [
      { clientId: 2, teamMemberId: 7, ownerName: "Sam", updatedAt: "2026-10-22T01:00:00Z", updatedByName: "Luke" },
      { clientId: 1, teamMemberId: null, ownerName: null, updatedAt: "2026-10-22T01:00:00Z", updatedByName: "Luke" },
    ],
  })
  assert.deepEqual(rows.map((r) => r.clientName), ["bic", "Client 3", "Penfolds"])
  assert.equal(rows[2].ownerName, "Sam")
  assert.equal(rows[0].teamMemberId, null)
  assert.equal(rows[0].ownerName, null)
  assert.equal(rows[1].updatedAt, null)
})

test("owner name map skips unowned and blank names", () => {
  const map = financeOwnerNameByClient([
    { clientId: 1, clientName: "A", teamMemberId: 7, ownerName: "Sam", updatedAt: null, updatedByName: null, ...PROFILE },
    { clientId: 2, clientName: "B", teamMemberId: null, ownerName: null, updatedAt: null, updatedByName: null, ...PROFILE },
    { clientId: 3, clientName: "C", teamMemberId: 8, ownerName: " ", updatedAt: null, updatedByName: null, ...PROFILE },
  ])
  assert.deepEqual([...map.entries()], [[1, "Sam"]])
})

test("missing table detection reads the code and nested causes", () => {
  assert.equal(isMissingFinanceOwnersTable({ code: "42P01", message: "relation does not exist" }), true)
  assert.equal(
    isMissingFinanceOwnersTable(
      new Error("query failed", { cause: { message: 'relation "client_finance_owners" does not exist' } }),
    ),
    true,
  )
  assert.equal(isMissingFinanceOwnersTable(new Error("connection reset")), false)
})

test("FIN4 parse: profile fields change only when sent", () => {
  assert.deepEqual(parseFinanceOwnerUpdate({ client_id: 4, po_required: true, invoice_grouping: "client_month" }), {
    ok: true,
    value: { clientId: 4, poRequired: true, invoiceGrouping: "client_month" },
  })
  assert.deepEqual(parseFinanceOwnerUpdate({ client_id: 4, backup_team_member_id: null, billing_timing: "" }), {
    ok: true,
    value: { clientId: 4, backupTeamMemberId: null, billingTiming: null },
  })
  for (const body of [
    { client_id: 4, po_required: "yes" },
    { client_id: 4, invoice_grouping: "weekly" },
    { client_id: 4, billing_timing: "later" },
    { client_id: 4, backup_team_member_id: -1 },
  ]) {
    assert.equal(parseFinanceOwnerUpdate(body).ok, false, JSON.stringify(body))
  }
})

test("FIN4 PO input: amount in dollars to cents, dates checked", () => {
  const ok = parsePurchaseOrderInput({ client_id: 4, po_number: " PO-1 ", amount: "1234.56", expires_on: "2027-06-30" })
  assert.deepEqual(ok, {
    ok: true,
    value: { clientId: 4, poNumber: "PO-1", amountCents: 123456, publisher: null, mbaNumber: null, startsOn: null, expiresOn: "2027-06-30", notes: null },
  })
  for (const body of [
    { client_id: 4, po_number: "" },
    { client_id: 4, po_number: "P", amount: -1 },
    { client_id: 4, po_number: "P", expires_on: "30/06/2027" },
    { client_id: 4, po_number: "P", starts_on: "2027-02-01", expires_on: "2027-01-01" },
  ]) {
    assert.equal(parsePurchaseOrderInput(body).ok, false, JSON.stringify(body))
  }
})

test("FIN4 PO flag: only when a PO is needed, never for a current PO with room", () => {
  const po = (over: Partial<PurchaseOrderRow>): PurchaseOrderRow => ({
    id: 1, poNumber: "P", amountCents: null, usedCents: 0, publisher: null, mbaNumber: null,
    startsOn: null, expiresOn: null, notes: null, createdAt: null, createdByName: null, ...over,
  })
  const today = "2026-12-16"
  assert.equal(purchaseOrderFlag({ poRequired: false, purchaseOrders: [] }, today), null)
  assert.equal(purchaseOrderFlag({ poRequired: true, purchaseOrders: [] }, today), "No PO on file")
  assert.equal(purchaseOrderFlag({ poRequired: true, purchaseOrders: [po({ expiresOn: "2026-12-15" })] }, today), "PO expired")
  assert.equal(purchaseOrderFlag({ poRequired: true, purchaseOrders: [po({ amountCents: 100, usedCents: 100 })] }, today), "PO used up")
  assert.equal(purchaseOrderFlag({ poRequired: true, purchaseOrders: [po({ startsOn: "2027-01-01" })] }, today), "PO not started yet")
  assert.equal(purchaseOrderFlag({ poRequired: true, purchaseOrders: [po({ expiresOn: today, amountCents: 100, usedCents: 99 })] }, today), null)
})

test("FIN4 approve: grains for a client with no legal name or ABN are held back with a reason", () => {
  const grains = [
    { invoice_key: "a", clients_id: 1, client_name: "Hema" },
    { invoice_key: "b", clients_id: 2, client_name: "Simmone Logue" },
  ]
  const out = splitClientDetailsMissing(
    grains,
    new Map([
      [1, { legalName: "Hema Maps Pty Ltd", abn: "12 345 678 901" }],
      [2, { legalName: " ", abn: null }],
    ]),
  )
  assert.deepEqual(out.grains.map((g) => g.invoice_key), ["a"])
  assert.equal(out.errors.length, 1)
  assert.equal(out.errors[0]!.error, "client_details_missing")
  assert.match("message" in out.errors[0]! ? out.errors[0]!.message : "", /Simmone Logue has no legal name or ABN/)
})
