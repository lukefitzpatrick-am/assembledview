import assert from "node:assert/strict"
import { describe, it } from "node:test"

import {
  normalizeClientWritePayload,
  resolveClientIdForMaster,
} from "../writeClients"

describe("normalizeClientWritePayload", () => {
  it("maps name aliases to mp_client_name and drops empties", () => {
    const out = normalizeClientWritePayload({
      clientname_input: "Acme Co",
      mbaidentifier: "acme",
      abn: "",
      website: "https://acme.test",
      unknown_junk: "x",
    })
    assert.equal(out.mp_client_name, "Acme Co")
    assert.equal(out.mbaidentifier, "acme")
    assert.equal(out.website, "https://acme.test")
    assert.equal(out.abn, undefined)
    assert.equal((out as Record<string, unknown>).unknown_junk, undefined)
  })

  it("requires mp_client_name and mbaidentifier", () => {
    assert.throws(
      () => normalizeClientWritePayload({ mbaidentifier: "x" }),
      /mp_client_name/
    )
    assert.throws(
      () => normalizeClientWritePayload({ mp_client_name: "Acme" }),
      /mbaidentifier/
    )
  })
})

describe("resolveClientIdForMaster", () => {
  it("prefers explicit positive clientId when present in PG", async () => {
    const id = await resolveClientIdForMaster(
      { clientId: 7, mpClientName: "Other" },
      {
        findById: async (n) => (n === 7 ? { id: 7 } : null),
        findByName: async () => ({ id: 99 }),
      }
    )
    assert.equal(id, 7)
  })

  it("falls back to mp_client_name lookup when clientId missing/invalid", async () => {
    const id = await resolveClientIdForMaster(
      { clientId: null, mpClientName: "Acme Co" },
      {
        findById: async () => null,
        findByName: async (name) =>
          name === "Acme Co" ? { id: 12 } : null,
      }
    )
    assert.equal(id, 12)
  })

  it("returns null when neither resolves", async () => {
    const id = await resolveClientIdForMaster(
      { clientId: 999, mpClientName: "Nope" },
      {
        findById: async () => null,
        findByName: async () => null,
      }
    )
    assert.equal(id, null)
  })
})

describe("retainer_end_month write (R0)", () => {
  it("saves a month as the first of the month, and null or blank clears it", () => {
    const base = { mp_client_name: "Acme", mbaidentifier: "acme" }
    assert.equal(normalizeClientWritePayload({ ...base, retainer_end_month: "2027-03" }).retainer_end_month, "2027-03-01")
    assert.equal(normalizeClientWritePayload({ ...base, retainer_end_month: null }).retainer_end_month, null)
    assert.equal(normalizeClientWritePayload({ ...base, retainer_end_month: "" }).retainer_end_month, null)
    assert.equal("retainer_end_month" in normalizeClientWritePayload(base), false)
    assert.equal(normalizeClientWritePayload({ ...base, retainer_end_month: "2027-03-31" }).retainer_end_month, "2027-03-01")
    assert.throws(() => normalizeClientWritePayload({ ...base, retainer_end_month: "2027-13" }), /^Error: Invalid retainer end month/)
  })
})
