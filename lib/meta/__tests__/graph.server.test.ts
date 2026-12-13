import assert from "node:assert/strict"
import { afterEach, mock, test } from "node:test"

import { mockModuleSkip } from "@/lib/test/mockModuleHarness"

const skip = mockModuleSkip()
const graph = skip ? null : await import("../graph.server")
const realFetch = globalThis.fetch
const calls: { url: URL; init: RequestInit }[] = []

function respond(bodies: Record<string, unknown>[], status = 200) {
  globalThis.fetch = mock.fn(async (url: URL, init: RequestInit) => {
    calls.push({ url: new URL(url), init })
    return new Response(JSON.stringify(bodies.shift() ?? {}), { status })
  }) as unknown as typeof fetch
}

afterEach(() => {
  globalThis.fetch = realFetch
  calls.length = 0
  delete process.env.META_APP_SECRET
})

test("GET with the token in the header only; appsecret_proof only with META_APP_SECRET", { skip }, async () => {
  respond([{ id: "act_1" }, { id: "act_1" }])
  await graph!.metaGetObject("tok123", "act_1", { fields: "id" })
  process.env.META_APP_SECRET = "s"
  await graph!.metaGetObject("tok123", "act_1", { fields: "id" })
  const [a, b] = calls
  assert.equal(a!.init.method ?? "GET", "GET")
  assert.equal((a!.init.headers as Record<string, string>).Authorization, "Bearer tok123")
  assert.equal(a!.url.toString().includes("tok123"), false)
  assert.equal(a!.url.searchParams.has("appsecret_proof"), false)
  assert.match(b!.url.searchParams.get("appsecret_proof") ?? "", /^[0-9a-f]{64}$/)
})

test("pages follow next on the Graph host, refuse another host, and flag truncation", { skip }, async () => {
  respond([{ data: [{ id: "1" }], paging: { next: "https://graph.facebook.com/v27.0/act_1/ads?after=x" } }, { data: [{ id: "2" }] }])
  assert.deepEqual(await graph!.metaGetList("tok", "act_1/ads", {}), { items: [{ id: "1" }, { id: "2" }], truncated: false })
  respond([{ data: [], paging: { next: "https://evil.example/steal" } }])
  await assert.rejects(graph!.metaGetList("tok", "act_1/ads", {}), /Unexpected paging host/)
  assert.equal(calls.some((c) => c.url.host === "evil.example"), false)
  respond(Array.from({ length: 10 }, () => ({ data: [{ id: "x" }], paging: { next: "https://graph.facebook.com/v27.0/n" } })))
  assert.equal((await graph!.metaGetList("tok", "act_1/ads", {})).truncated, true)
})

test("a Meta error keeps Meta's message and code, never the token", { skip }, async () => {
  respond([{ error: { message: "Unsupported get request", code: 100 } }], 400)
  await assert.rejects(graph!.metaGetObject("tok-secret", "act_1", {}), (e: Error & { code?: number }) => {
    assert.equal(e.message, "Unsupported get request")
    assert.equal(e.code, 100)
    assert.equal(e.message.includes("tok-secret"), false)
    return true
  })
})
