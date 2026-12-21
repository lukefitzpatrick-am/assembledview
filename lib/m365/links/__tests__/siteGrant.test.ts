import assert from "node:assert/strict"
import test from "node:test"

import type { GraphTransportRequest } from "@/lib/m365/graphTransport"

import { grantSiteWriteWith } from "../siteGrant"

const APP = "prov-app"
function fake(perms: { id: string; app: string; roles: string[] }[]) {
  const calls: GraphTransportRequest[] = []
  const transport = async (req: GraphTransportRequest) => {
    calls.push(req)
    const ok = (body: unknown) => ({ status: 200, headers: {}, bodyText: JSON.stringify(body) })
    if (req.method === "GET" && req.url.includes(":/sites/")) return ok({ id: "site,1" })
    const one = /permissions\/([^/?]+)$/.exec(req.url)
    if (req.method === "GET" && one) {
      const p = perms.find((x) => x.id === decodeURIComponent(one[1]))!
      return ok({ id: p.id, roles: p.roles, grantedToIdentitiesV2: [{ application: { id: p.app } }] })
    }
    // The list leaves roles out, as Microsoft's can.
    if (req.method === "GET") return ok({ value: perms.map((p) => ({ id: p.id, grantedToIdentitiesV2: [{ application: { id: p.app } }] })) })
    return { status: 201, headers: {}, bodyText: "{}" }
  }
  const d = { transport, token: async () => "t", graphBase: "https://g/v1.0", sharepointHost: "x.sharepoint.com", appId: APP }
  return { calls, d }
}

test("adds a write grant for the provisioning app on a client site that has none", async () => {
  const { calls, d } = fake([{ id: "p-other", app: "someone-else", roles: ["read"] }])
  assert.equal(await grantSiteWriteWith(d, "/sites/cli-revel"), "granted")
  const post = calls.find((c) => c.method === "POST")!
  assert.match(post.url, /\/sites\/site%2C1\/permissions$/)
  assert.deepEqual(JSON.parse(post.body ?? "{}"), { roles: ["write"], grantedToIdentities: [{ application: { id: APP, displayName: "AssembledView Provisioning" } }] })
  assert.ok(!calls.some((c) => c.url.includes("p-other") && c.method !== "GET"), "never changes another app's grant")
})

test("upgrades an existing read grant instead of adding a second one", async () => {
  const { calls, d } = fake([{ id: "p1", app: APP, roles: ["read"] }])
  assert.equal(await grantSiteWriteWith(d, "/sites/cli-revel"), "upgraded")
  const patch = calls.find((c) => c.method === "PATCH")!
  assert.match(patch.url, /permissions\/p1$/)
  assert.deepEqual(JSON.parse(patch.body ?? "{}"), { roles: ["write"] })
  assert.ok(!calls.some((c) => c.method === "POST"))
})

test("does nothing when the app already has write", async () => {
  const { calls, d } = fake([{ id: "p1", app: APP, roles: ["write"] }])
  assert.equal(await grantSiteWriteWith(d, "/sites/cli-revel"), "already")
  assert.ok(calls.every((c) => c.method === "GET"))
})

test("refuses any site that isn't a client site, before calling Microsoft", async () => {
  for (const path of ["/sites/Agency", "/sites/NewBusiness", "/sites/cli-revel/sub", "/sites/cli-"]) {
    const { calls, d } = fake([])
    await assert.rejects(grantSiteWriteWith(d, path), /only grants itself access to client sites/)
    assert.equal(calls.length, 0)
  }
})

test("an existing manage or FullControl grant is never lowered to write", async () => {
  for (const role of ["manage", "FullControl", "Owner"]) {
    const { calls, d } = fake([{ id: "p1", app: APP, roles: [role] }])
    assert.equal(await grantSiteWriteWith(d, "/sites/cli-revel"), "already")
    assert.ok(calls.every((c) => c.method === "GET"))
  }
})

test("clientSitePath only gives the client's own site, in lower case", async () => {
  const { clientSitePath } = await import("../siteGrant")
  assert.equal(clientSitePath("/sites/CLI-Revel/", "revel"), "/sites/cli-revel")
  assert.equal(clientSitePath("/sites/cli-revel", "boss"), null)
  assert.equal(clientSitePath("/sites/cli-revel-au", "revel"), null)
  assert.equal(clientSitePath(null, "revel"), null)
})
