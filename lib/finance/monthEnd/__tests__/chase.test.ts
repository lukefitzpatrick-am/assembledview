import assert from "node:assert/strict"
import test from "node:test"

import { buildChaseList, chaseEmail, isMine, type ChaseInput } from "../chase.js"

function input(over: Partial<ChaseInput> = {}): ChaseInput {
  return {
    month: "2027-01",
    todayIso: "2027-01-26",
    clients: [
      { id: 1, name: "Zeta", ownerName: "Owner A", ownerEmail: "a@x.au", backupEmail: "b@x.au" },
      { id: 2, name: "alpha", ownerName: null, ownerEmail: null, backupEmail: null },
      { id: 3, name: "Quiet", ownerName: "Owner A", ownerEmail: "a@x.au", backupEmail: null },
    ],
    poFlags: new Map([[1, "PO expired"]]),
    missingDetails: new Map([
      [2, ["ABN"]],
      [3, []],
    ]),
    startedPlanned: [{ clientId: 1, mbaNumber: "zet001", campaignName: "Summer" }],
    notApproved: [{ clientId: 1, mbaNumber: "zet002", campaignName: null, total: 1234.5 }],
    abovePlan: [{ clientId: 2, mbaNumber: "alp001", aboveCents: 5000 }],
    notSignedLastMonth: new Set([1]),
    recipients: new Map([
      [1, ["lead@x.au", "a@x.au"]],
      [2, []],
    ]),
    ...over,
  }
}

test("lists clients with items only, sorted by name, items in a fixed order", () => {
  const list = buildChaseList(input())
  assert.deepEqual(list.map((c) => c.clientName), ["alpha", "Zeta"])
  assert.deepEqual(list[1]!.items.map((i) => i.kind), ["po", "started_planned", "not_approved", "not_signed"])
  assert.match(list[1]!.items[2]!.text, /zet002: January 2027 invoice of \$1,234\.50 ex GST not yet approved/)
  assert.match(list[1]!.items[1]!.text, /Summer \(zet001\) has started/)
})

test("to = account leads and publishers, owner and backup on cc, never twice", () => {
  const zeta = buildChaseList(input()).find((c) => c.clientId === 1)!
  assert.deepEqual(zeta.to, ["lead@x.au"])
  assert.deepEqual(zeta.cc, ["a@x.au", "b@x.au"])
})

test("no lead or publisher: the owner moves to To; no owner either: nobody", () => {
  const list = buildChaseList(input({ recipients: new Map() }))
  const zeta = list.find((c) => c.clientId === 1)!
  assert.deepEqual(zeta.to, ["a@x.au"])
  assert.deepEqual(zeta.cc, ["b@x.au"])
  assert.deepEqual(list.find((c) => c.clientId === 2)!.to, [])
})

test("before the 10th only last month's sign-off shows; approve items wait for the 25th", () => {
  const early = buildChaseList(input({ todayIso: "2027-01-09" }))
  assert.deepEqual(early.map((c) => [c.clientName, c.items.map((i) => i.kind)]), [["Zeta", ["not_signed"]]])
  const mid = buildChaseList(input({ todayIso: "2027-01-24" }))
  const kinds = mid.flatMap((c) => c.items.map((i) => i.kind))
  assert.ok(!kinds.includes("not_approved") && !kinds.includes("above_plan"))
  assert.ok(kinds.includes("details") && kinds.includes("po"))
})

test("Mine is owner or backup, case-insensitive", () => {
  const zeta = buildChaseList(input()).find((c) => c.clientId === 1)!
  assert.equal(isMine(zeta, "B@X.au "), true)
  assert.equal(isMine(zeta, "c@x.au"), false)
  assert.equal(isMine(zeta, null), false)
})

test("the email lists every item and never names a person", () => {
  const zeta = buildChaseList(input()).find((c) => c.clientId === 1)!
  const email = chaseEmail(zeta, "2027-01")
  assert.equal(email.subject, "Zeta: January 2027 month-end, a few things to sort")
  for (const i of zeta.items) assert.ok(email.body.includes(i.text))
  assert.ok(!email.body.includes("Owner A"))
  assert.match(email.body, /Approve day is 25 January 2027/)
})
