import assert from "node:assert/strict"
import test from "node:test"

import { mapClientRowFromPostgres } from "../readClients"

test("client phones come back as text, leading 0 and + kept (0188)", () => {
  const row = mapClientRowFromPostgres({
    id: 58,
    keyphone: "0416154429",
    billingphone: "+61 477 011 082",
    monthlyretainer: "0",
  })
  assert.equal(row.keyphone, "0416154429")
  assert.equal(row.billingphone, "+61 477 011 082")
  // Other numeric strings still coerce as before.
  assert.equal(row.monthlyretainer, 0)
})
