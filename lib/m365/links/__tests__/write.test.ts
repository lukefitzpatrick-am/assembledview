import assert from "node:assert/strict"
import test from "node:test"

import type { GraphTransport, GraphTransportRequest } from "../../graphTransport"
import { campaignChannelName, createGraphWriter, isStaffEmail } from "../write"

test("campaignChannelName keeps the MBA, strips what Teams refuses, and fits 50 characters", () => {
  assert.equal(campaignChannelName("Patty Launch", "krusty012"), "Patty Launch - krusty012")
  assert.equal(campaignChannelName("Krabby: Patty #1 / Summer & Winter?", "krusty012"), "Krabby Patty 1 Summer Winter - krusty012")
  const long = campaignChannelName("A very long campaign name that keeps going and going and going", "krusty012")
  assert.ok(long.length <= 50)
  assert.ok(long.endsWith(" - krusty012"))
  assert.equal(campaignChannelName("", "krusty012"), "krusty012")
  assert.equal(campaignChannelName("_hidden.", "krusty012"), "hidden. - krusty012")
})

test("isStaffEmail allows Assembled Media addresses only", () => {
  assert.equal(isStaffEmail("Sam@AssembledMedia.com.au"), true)
  assert.equal(isStaffEmail("someone@client.com"), false)
  assert.equal(isStaffEmail("x@assembledmedia.com.au.evil.com"), false)
  assert.equal(isStaffEmail("@assembledmedia.com.au"), false)
  assert.equal(isStaffEmail("o'brien@assembledmedia.com.au"), false)
})

function fake(handler: (req: GraphTransportRequest) => { status: number; body?: unknown }) {
  const calls: GraphTransportRequest[] = []
  const transport: GraphTransport = async (req) => {
    calls.push(req)
    const r = handler(req)
    return { status: r.status, headers: {}, bodyText: r.body === undefined ? "" : JSON.stringify(r.body) }
  }
  return { calls, writer: createGraphWriter({ transport, token: async () => "tok", sharepointHost: "x.sharepoint.com", baseUrl: "https://g/v1.0" }) }
}

test("the writer only ever sends GET or POST", async () => {
  const { calls, writer } = fake((req) => {
    if (req.url.endsWith("/channels")) return { status: 201, body: { id: "c1", webUrl: "https://teams.microsoft.com/l/channel/c1" } }
    if (req.url.includes("/children")) return { status: 201, body: { id: "f1", name: "x", webUrl: "https://x/f1", parentReference: { driveId: "d" } } }
    if (req.url.includes("/members")) return { status: 201, body: {} }
    return { status: 200, body: { id: "site-1" } }
  })
  await writer.createChannel("t1", "Patty Launch - krusty012", "d")
  await writer.siteId("/sites/cli-krusty")
  await writer.ensureFolder("site-1", "root", "Patty Launch - krusty012")
  await writer.addMember("t1", "sam@assembledmedia.com.au")
  assert.ok(calls.every((c) => c.method === "GET" || c.method === "POST"))
  const channel = JSON.parse(calls[0].body ?? "{}")
  assert.equal(channel.membershipType, "standard")
})

test("ensureFolder reuses a folder that is already there instead of failing or replacing it", async () => {
  const { calls, writer } = fake((req) => {
    if (req.method === "POST") return { status: 409, body: { error: { code: "nameAlreadyExists" } } }
    return { status: 200, body: { id: "existing", name: "01. Brief", webUrl: "https://x/existing", parentReference: { driveId: "d" } } }
  })
  const f = await writer.ensureFolder("site-1", "parent-1", "01. Brief")
  assert.equal(f.id, "existing")
  assert.equal(f.made, false)
  assert.equal(JSON.parse(calls[0].body ?? "{}")["@microsoft.graph.conflictBehavior"], "fail")
  assert.match(calls[1].url, /items\/parent-1:\/01\.%20Brief\?/)
})
