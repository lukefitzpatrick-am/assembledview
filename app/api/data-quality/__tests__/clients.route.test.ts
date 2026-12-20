/** Data quality > Connected clients route: admin only, soft reads stay soft, a failed delivery read is a 500. */
import assert from "node:assert/strict"
import { mock, test } from "node:test"
import { NextRequest, NextResponse } from "next/server"

import { mockModuleSkip } from "@/lib/test/mockModuleHarness"

const skip = mockModuleSkip()

type Gate = { session: { user: { email?: string } }; roles: string[] } | { response: NextResponse }
const requireRoleMock = mock.fn(async (_req: unknown, _roles: unknown): Promise<Gate> => ({ session: { user: {} }, roles: ["admin"] }))
const deliveryMock = mock.fn(async (): Promise<Record<string, unknown>[]> => [
  { SRC: "meta", ACCT: null, EID: "9001", MBA: "they001", LAST_DAY: "2026-12-15", N: 3, SP: 2 },
  { SRC: "dv360", ACCT: "The Y AU", EID: null, MBA: "they001", LAST_DAY: "2026-12-15", N: 1, SP: 1 },
])
const liveMock = mock.fn(async (_yesterday: string): Promise<unknown[]> => [
  { source: "tiktok", mba: "boss007", clientName: "Boss Engineering", lineItemId: "boss007st1" },
])
const lookupMock = mock.fn(async (_ids: Record<string, readonly string[]>): Promise<Record<string, Map<string, string>>> => ({ meta: new Map([["9001", "555"]]) }))

const assignedMock = mock.fn(async (): Promise<Record<string, Record<string, unknown>>> => ({ dv360: { "the y au": { id: 3, clientId: 9, clientName: "The Y" } } }))

const namesMock = mock.fn(async (): Promise<Record<string, string>> => ({ they001: "The Y" }))

if (typeof mock.module === "function") {
  await mock.module("@/lib/requireRole", { namedExports: { requireRole: requireRoleMock } })
  await mock.module("@/lib/dataQuality/connectedClients.server", {
    namedExports: { readConnectedDelivery: deliveryMock, readLivePlanLines: liveMock, readEntityAccounts: lookupMock, readAssignedAccounts: assignedMock },
  })
  await mock.module("@/lib/dataQuality/accountNames.server", { namedExports: { readAccountNames: async () => ({ google_ads: {}, meta: { "555": "The Y AU" } }) } })
  await mock.module("@/lib/dataQuality/clientNames.server", { namedExports: { clientNamesFor: namesMock } })
  await mock.module("@/lib/snowflake/query", { namedExports: { querySnowflake: async () => [] } })
}

const { GET } = await import("../clients/route")
const get = () => new NextRequest("http://localhost/api/data-quality/clients")

type Body = {
  sources: { key: string; rows: { clientName: string | null; accounts: { id: string | null; name: string | null }[] }[]; notComing: { clientName: string }[] }[]
  liveLinesError: boolean
}

test("a client gets 403 and nothing is read", { skip }, async () => {
  requireRoleMock.mock.mockImplementationOnce(async () => ({ response: NextResponse.json({}, { status: 403 }) }))
  assert.equal((await GET(get())).status, 403)
  assert.equal(deliveryMock.mock.callCount(), 0)
  assert.deepEqual(requireRoleMock.mock.calls[0]!.arguments[1], ["admin"])
})

test("delivery by client with Meta's ad account by name, DV360's advertiser, and live clients with nothing coming through", { skip }, async () => {
  const res = await GET(get())
  assert.equal(res.status, 200)
  const body = (await res.json()) as Body
  const meta = body.sources.find((s) => s.key === "meta")!
  assert.equal(meta.rows[0]!.clientName, "The Y")
  assert.deepEqual(meta.rows[0]!.accounts, [{ id: "555", name: "The Y AU" }])
  assert.deepEqual(lookupMock.mock.calls.at(-1)!.arguments[0], { meta: ["9001"], tiktok: [], pinterest: [], reddit: [], cm360: [] })
  assert.deepEqual(body.sources.find((s) => s.key === "dv360")!.rows[0]!.accounts, [{ id: null, name: "The Y AU" }])
  assert.deepEqual(body.sources.find((s) => s.key === "tiktok")!.notComing.map((g) => g.clientName), ["Boss Engineering"])
  assert.match(String(liveMock.mock.calls.at(-1)!.arguments[0]), /^\d{4}-\d{2}-\d{2}$/)
  assert.equal(body.liveLinesError, false)
})

test("a failed live lines or account lookup read still returns the tables", { skip }, async () => {
  liveMock.mock.mockImplementationOnce(async () => {
    throw new Error("db down")
  })
  lookupMock.mock.mockImplementationOnce(async () => {
    throw new Error("not authorised")
  })
  const res = await GET(get())
  assert.equal(res.status, 200)
  const body = (await res.json()) as Body
  assert.equal(body.liveLinesError, true)
  assert.deepEqual(body.sources.find((s) => s.key === "tiktok")!.notComing, [])
  assert.deepEqual(body.sources.find((s) => s.key === "meta")!.rows[0]!.accounts, [])
})

test("a failed assigned accounts read only drops the assignments", { skip }, async () => {
  assignedMock.mock.mockImplementationOnce(async () => {
    throw new Error("relation does not exist")
  })
  const res = await GET(get())
  assert.equal(res.status, 200)
  const body = (await res.json()) as Body
  assert.equal(body.sources.find((s) => s.key === "meta")!.rows[0]!.clientName, "The Y")
})

test("a failed delivery read is a 500", { skip }, async () => {
  deliveryMock.mock.mockImplementationOnce(async () => {
    throw new Error("snowflake down")
  })
  const res = await GET(get())
  assert.equal(res.status, 500)
  assert.deepEqual(await res.json(), { error: "internal_error" })
})

test("a failed client names read hides the gap lists (no false gaps)", { skip }, async () => {
  namesMock.mock.mockImplementationOnce(async () => {
    throw new Error("db down")
  })
  const res = await GET(get())
  assert.equal(res.status, 200)
  const body = (await res.json()) as Body
  assert.equal(body.liveLinesError, true)
  assert.ok(body.sources.every((s) => s.notComing.length === 0))
})
