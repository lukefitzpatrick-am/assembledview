/**
 * C-384: get_client_details reads dated fee rates as ava_readonly only with
 * the switch on, migration 0125 run and the Ava connection set. 0125 grants
 * exactly SELECT on client_fee_rates.
 */
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { test } from "node:test"

import { setAvaDbForTests } from "../../../../db/avaClient"
import { setMarkerReaderForTests } from "../../../db/markers"
import { setFeatureRowReaderForTests } from "../../../features/server"
import { AVA_CLIENT_FEE_RATES_MARKER, avaClientFeeRateChanges } from "../getClientDetails"

const ROOT = process.cwd()

test("allowlist: 0125 grants ava_readonly SELECT plus an ava_read policy on client_fee_rates only", () => {
  for (const file of [
    "db/migrations/0125_ava_client_fee_rates_read.sql",
    "sql/supabase/2026-11-29_0125_ava_client_fee_rates_read_SUPABASE.sql",
  ]) {
    const sql = fs.readFileSync(path.join(ROOT, file), "utf8")
    const grants = [...sql.matchAll(/GRANT\s+(\w+)\s+ON TABLE public\.(\w+)\s+TO ava_readonly/gi)].map((m) => `${m[1]!.toUpperCase()} ${m[2]}`)
    assert.deepEqual(grants, ["SELECT client_fee_rates"], file)
    const policies = [...sql.matchAll(/CREATE POLICY ava_read ON public\.(\w+) FOR SELECT TO ava_readonly USING \(true\)/g)].map((m) => m[1])
    assert.deepEqual(policies, ["client_fee_rates"], file)
    assert.doesNotMatch(sql, /GRANT\s+(INSERT|UPDATE|DELETE|ALL)/i, file)
    assert.match(sql, new RegExp(AVA_CLIENT_FEE_RATES_MARKER), file)
  }
})

test("gate: dated rates only with the switch on, the 0125 marker and the Ava connection; else null (the columns)", async () => {
  const rows = [{ id: 1, clientId: 7, feeField: "feesearch", ratePct: "15", effectiveFrom: "2026-11-01" }]
  let reads = 0
  const fakeDb = {
    select: () => ({ from: () => ({ where: () => ({ orderBy: async () => { reads++; return rows } }) }) }),
  }
  const beforeUrl = process.env.AVA_DATABASE_URL
  const run = async (opts: { url: boolean; on: boolean; marker: boolean }) => {
    if (opts.url) process.env.AVA_DATABASE_URL = "postgres://ava@localhost/x"
    else delete process.env.AVA_DATABASE_URL
    setFeatureRowReaderForTests(async () =>
      new Map(opts.on ? [["client_fee_rate_history", { key: "client_fee_rate_history", enabled: true, updatedAt: null, updatedBy: null, updatedByName: null, note: null }]] : []),
    )
    setMarkerReaderForTests(async (key) => opts.marker && key === AVA_CLIENT_FEE_RATES_MARKER)
    return avaClientFeeRateChanges(7)
  }
  setAvaDbForTests(fakeDb as never)
  try {
    assert.equal(await run({ url: true, on: false, marker: true }), null)
    assert.equal(await run({ url: true, on: true, marker: false }), null)
    assert.equal(await run({ url: false, on: true, marker: true }), null)
    assert.equal(reads, 0)
    const changes = await run({ url: true, on: true, marker: true })
    assert.equal(reads, 1)
    assert.deepEqual(changes, [{ id: 1, clientId: 7, field: "feesearch", ratePct: 15, effectiveFrom: "2026-11-01" }])
  } finally {
    setAvaDbForTests(null)
    setFeatureRowReaderForTests(null)
    setMarkerReaderForTests(null)
    if (beforeUrl === undefined) delete process.env.AVA_DATABASE_URL
    else process.env.AVA_DATABASE_URL = beforeUrl
  }
})
