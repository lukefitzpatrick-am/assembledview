import assert from "node:assert/strict"
import test from "node:test"

import type { GraphTransport, GraphTransportRequest } from "../../graphTransport"
import { createGraphReader, GraphReadError } from "../graph"

function fake(responses: Record<string, { status?: number; body?: unknown; headers?: Record<string, string> }>) {
  const calls: GraphTransportRequest[] = []
  const transport: GraphTransport = async (req) => {
    calls.push(req)
    const r = responses[req.url]
    if (!r) return { status: 404, headers: {}, bodyText: "{}" }
    return { status: r.status ?? 200, headers: r.headers ?? {}, bodyText: JSON.stringify(r.body ?? {}) }
  }
  return { calls, transport }
}

const base = "https://graph.test/v1.0"
const reader = (transport: GraphTransport) =>
  createGraphReader({ transport, token: async () => "tok", sharepointHost: "x.sharepoint.com", baseUrl: base })

test("listTeams follows nextLink and only ever sends GET with the token", async () => {
  const { calls, transport } = fake({
    [`${base}/teams?$select=id,displayName`]: { body: { value: [{ id: "a", displayName: "A-aa" }], "@odata.nextLink": `${base}/teams?page=2` } },
    [`${base}/teams?page=2`]: { body: { value: [{ id: "b" }] } },
  })
  const teams = await reader(transport).listTeams()
  assert.deepEqual(teams, [
    { id: "a", displayName: "A-aa" },
    { id: "b", displayName: "" },
  ])
  assert.ok(calls.every((c) => c.method === "GET" && c.headers?.Authorization === "Bearer tok"))
})

test("listRootFolders keeps folders only and refuses anything but a site path", async () => {
  const url = `${base}/sites/x.sharepoint.com:/sites/cli-krusty:/drive/root/children?$select=id,name,webUrl,folder,parentReference&$top=999`
  const { transport } = fake({
    [url]: {
      body: {
        value: [
          { id: "f1", name: "Summer - krusty012", webUrl: "https://x/f1", folder: {}, parentReference: { driveId: "d1" } },
          { id: "file", name: "notes.docx", webUrl: "https://x/file" },
        ],
      },
    },
  })
  const r = await reader(transport).listRootFolders("/sites/cli-krusty")
  assert.equal(r.siteUrl, "https://x.sharepoint.com/sites/cli-krusty")
  assert.deepEqual(r.folders, [{ id: "f1", name: "Summer - krusty012", webUrl: "https://x/f1", driveId: "d1" }])
  await assert.rejects(reader(transport).listRootFolders("/sites/../evil"), GraphReadError)
  await assert.rejects(reader(transport).listRootFolders("https://evil/sites/x"), GraphReadError)
})

test("429 and 403 become plain messages", async () => {
  const busy = fake({ [`${base}/teams?$select=id,displayName`]: { status: 429, headers: { "retry-after": "30" } } })
  await assert.rejects(reader(busy.transport).listTeams(), (e: unknown) => e instanceof GraphReadError && e.status === 429 && /30 seconds/.test(e.message))
  const denied = fake({ [`${base}/teams/t1/channels?$select=id,displayName,webUrl`]: { status: 403 } })
  await assert.rejects(reader(denied.transport).listChannels("t1"), (e: unknown) => e instanceof GraphReadError && e.status === 403)
})

test("a next page off Graph is refused, so the token never leaves Graph", async () => {
  const { calls, transport } = fake({
    [`${base}/teams?$select=id,displayName`]: { body: { value: [], "@odata.nextLink": "https://evil.example/teams?page=2" } },
  })
  await assert.rejects(reader(transport).listTeams(), GraphReadError)
  assert.equal(calls.length, 1)
})
