/**
 * New business store against a real Postgres with migration 0162: create,
 * stage moves with their history, Lost needs a reason, closed_at, and one
 * opportunity per channel. Also runs Luke's SQL run file twice.
 *
 * Skips unless NEW_BUSINESS_TEST_DATABASE_URL names a LOCAL database whose
 * name ends in `_test`. It drops and rebuilds that database's public schema.
 */
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { after, before, describe, it } from "node:test"

import { drizzle } from "drizzle-orm/postgres-js"
import postgres from "postgres"

import * as schema from "@/db/schema"
import type { Db } from "@/db"
import { isUniqueViolation } from "@/lib/db/pgError"
import { classifyTestDatabaseUrl } from "../../testing/testDatabaseGuard"
import { claimTeamsRun, createOpportunity, finishTeamsRun, getOpportunity, linkedChannelIds, listOpportunities, updateOpportunity } from "../store.server"

const RAW = process.env.NEW_BUSINESS_TEST_DATABASE_URL?.trim() ?? ""
const URL_ = RAW && classifyTestDatabaseUrl(RAW).ok && /_test$/.test(new URL(RAW).pathname) ? RAW : null
const skip = URL_ ? false : "set NEW_BUSINESS_TEST_DATABASE_URL to a local database named *_test"

const BASE_SQL = `
DROP SCHEMA IF EXISTS public CASCADE;
CREATE SCHEMA public;
DO $$ BEGIN CREATE ROLE ava_readonly; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE TABLE public.migration_markers (key text primary key, applied_at timestamptz not null default now(), note text);
CREATE TABLE public.clients (id bigint primary key, mp_client_name text);
CREATE TABLE public.codex_projects (id bigint primary key);
INSERT INTO public.clients VALUES (4, 'Krusty Krab');
`

describe("new business store (0162)", { skip }, () => {
  let sqlc: ReturnType<typeof postgres>
  let db: Db
  before(async () => {
    sqlc = postgres(URL_!, { max: 2, onnotice: () => {} })
    await sqlc.unsafe(BASE_SQL)
    const runFile = fs.readFileSync(path.join(process.cwd(), "sql/supabase/2026-12-14_0162_opportunities_SUPABASE.sql"), "utf8")
    await sqlc.unsafe(runFile)
    const [checks] = await sqlc.unsafe(runFile) // a second run is a no-op and still all true
    assert.ok(Object.values(checks).every((v) => v === true), JSON.stringify(checks))
    db = drizzle(sqlc, { schema }) as unknown as Db
  })
  after(async () => {
    await sqlc?.end()
  })

  it("makes an opportunity as a Lead with its first stage event and the client's name", async () => {
    const r = await createOpportunity(db, { name: "Chum Bucket", clientId: 4, valueCents: 24000050 }, "sandy@assembledmedia.com.au")
    assert.ok(r.ok)
    const got = await getOpportunity(db, r.id)
    assert.equal(got?.row.stage, "lead")
    assert.equal(got?.row.ownerEmail, "sandy@assembledmedia.com.au")
    assert.equal(got?.row.clientName, "Krusty Krab")
    assert.equal(got?.row.valueCents, 24000050)
    assert.deepEqual(got?.events.map((e) => [e.fromStage, e.toStage]), [[null, "lead"]])
  })

  it("keeps each stage move, refuses Lost without a reason, and sets closed_at on Won or Lost only", async () => {
    const [{ id }] = await listOpportunities(db)
    assert.deepEqual(await updateOpportunity(db, id, { stage: "lost" }, "a@assembledmedia.com.au"), { ok: false, status: 400, error: "Say why it was lost." })
    assert.ok((await updateOpportunity(db, id, { stage: "pitch" }, "a@assembledmedia.com.au")).ok)
    assert.ok((await updateOpportunity(db, id, { stage: "pitch", nextStep: "Rehearse" }, "a@assembledmedia.com.au")).ok)
    let got = await getOpportunity(db, id)
    assert.equal(got?.events.length, 2, "no event when the stage did not move")
    assert.equal(got?.row.closedAt, null)
    assert.ok((await updateOpportunity(db, id, { stage: "lost", lostReason: "Price" }, "a@assembledmedia.com.au")).ok)
    assert.equal((await updateOpportunity(db, id, { lostReason: null }, "a@assembledmedia.com.au")).ok, false, "clearing the reason while Lost is refused")
    assert.ok((await updateOpportunity(db, id, { stage: "won" }, "a@assembledmedia.com.au")).ok)
    got = await getOpportunity(db, id)
    assert.ok(got?.row.closedAt)
    assert.ok((await updateOpportunity(db, id, { stage: "rfp" }, "a@assembledmedia.com.au")).ok)
    assert.equal((await getOpportunity(db, id))?.row.closedAt, null, "reopening clears closed_at")
    assert.deepEqual((await updateOpportunity(db, 9999, { stage: "rfp" }, "a@x.au")).ok, false)
  })

  it("lets one Teams run at a time, and a late failure never overwrites a finished run", async () => {
    const r = await createOpportunity(db, { name: "Claim me" }, "a@assembledmedia.com.au")
    assert.ok(r.ok)
    assert.equal(await claimTeamsRun(db, r.id), true)
    assert.equal(await claimTeamsRun(db, r.id), false, "a second run is refused while pending")
    await finishTeamsRun(db, r.id, { teamsStatus: "ready" })
    await finishTeamsRun(db, r.id, { teamsStatus: "failed" })
    assert.equal((await getOpportunity(db, r.id))?.row.teamsStatus, "ready")
    assert.equal(await claimTeamsRun(db, r.id), false)
    await sqlc`UPDATE opportunities SET teams_status = 'pending', updated_at = now() - interval '5 minutes' WHERE id = ${r.id}`
    assert.equal(await claimTeamsRun(db, r.id), true, "a run that stopped over 2 minutes ago can be taken over")
  })

  it("links one opportunity per channel", async () => {
    const extra = { teamsStatus: "linked", channelId: "19:abc@thread.tacv2" }
    assert.ok((await createOpportunity(db, { name: "From Teams" }, "a@assembledmedia.com.au", extra)).ok)
    await assert.rejects(createOpportunity(db, { name: "Again" }, "a@assembledmedia.com.au", extra), (e) => isUniqueViolation(e, "opportunities_channel_uq"))
    assert.deepEqual([...(await linkedChannelIds(db))], ["19:abc@thread.tacv2"])
  })
})
