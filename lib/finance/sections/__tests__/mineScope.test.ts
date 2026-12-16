import assert from "node:assert/strict"
import test from "node:test"

import type { FinanceOwnersPayload } from "../../financeOwners.js"
import { isMineScope, myFinanceClientIds, shouldApplyMineDefault } from "../mineScope.js"

const PROFILE = {
  backupTeamMemberId: null,
  backupName: null,
  poRequired: false,
  invoiceGrouping: "campaign" as const,
  billingTiming: null,
  missingDetails: [],
  purchaseOrders: [],
}

const payload: FinanceOwnersPayload = {
  ready: true,
  profileReady: true,
  candidates: [
    { id: 1, name: "Owner A", email: "Owner.A@example.com" },
    { id: 2, name: "Owner B", email: "b@example.com" },
  ],
  rows: [
    { clientId: 30, clientName: "C30", teamMemberId: 1, ownerName: "Owner A", updatedAt: null, updatedByName: null, ...PROFILE },
    { clientId: 10, clientName: "C10", teamMemberId: 1, ownerName: "Owner A", updatedAt: null, updatedByName: null, ...PROFILE },
    { clientId: 20, clientName: "C20", teamMemberId: 2, ownerName: "Owner B", updatedAt: null, updatedByName: null, ...PROFILE },
    { clientId: 40, clientName: "C40", teamMemberId: null, ownerName: null, updatedAt: null, updatedByName: null, ...PROFILE },
  ],
}

test("my clients match the owner's email, any case, sorted", () => {
  assert.deepEqual(myFinanceClientIds(payload, " owner.a@EXAMPLE.com "), [10, 30])
  assert.deepEqual(myFinanceClientIds(payload, "b@example.com"), [20])
})

test("no email, unknown email or owners not ready gives no clients", () => {
  assert.deepEqual(myFinanceClientIds(payload, ""), [])
  assert.deepEqual(myFinanceClientIds(payload, null), [])
  assert.deepEqual(myFinanceClientIds(payload, "nobody@example.com"), [])
  assert.deepEqual(
    myFinanceClientIds({ ready: false, reason: "migration_not_applied", message: "", rows: [], candidates: [] }, "b@example.com"),
    []
  )
  assert.deepEqual(myFinanceClientIds(null, "b@example.com"), [])
})

test("Mine is pressed only when the scope is exactly my clients", () => {
  assert.equal(isMineScope([30, 10], [10, 30]), true)
  assert.equal(isMineScope([10], [10, 30]), false)
  assert.equal(isMineScope([], [10, 30]), false)
  assert.equal(isMineScope([], []), false)
  assert.equal(isMineScope([10, 20], [10, 30]), false)
})

test("Mine default: once, only for an owner, never over URL or applied clients", () => {
  const base = { alreadyDone: false, urlHasClients: false, appliedClients: [] as number[], mine: [10, 30] }
  assert.equal(shouldApplyMineDefault(base), true)
  assert.equal(shouldApplyMineDefault({ ...base, alreadyDone: true }), false, "the person's later pick stands")
  assert.equal(shouldApplyMineDefault({ ...base, urlHasClients: true }), false)
  assert.equal(shouldApplyMineDefault({ ...base, appliedClients: [20] }), false)
  assert.equal(shouldApplyMineDefault({ ...base, mine: [] }), false, "owns no client: no change")
})

test("a backup finance owner sees the client in Mine too", () => {
  const withBackup: FinanceOwnersPayload = {
    ...payload,
    rows: [{ ...payload.rows[3]!, backupTeamMemberId: 2, backupName: "Owner B" }],
  }
  assert.deepEqual(myFinanceClientIds(withBackup, "b@example.com"), [40])
})
