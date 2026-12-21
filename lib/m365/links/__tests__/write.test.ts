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

test("making things only ever sends GET or POST", async () => {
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
  assert.equal(channel.members, undefined)
  assert.equal(channel.isFavoriteByDefault, true, "a standard channel shows for every member (Q916)")
  await writer.createChannel("t1", "Chum Bucket", "d", { privateMembers: ["sandy@assembledmedia.com.au", "sam@assembledmedia.com.au"] })
  const priv = JSON.parse(calls[calls.length - 1].body ?? "{}")
  assert.equal(priv.membershipType, "private")
  assert.deepEqual(priv.members.map((m: { roles: string[] }) => m.roles), [["owner"], []], "the first person owns the private channel")
  assert.match(priv.members[0]["user@odata.bind"], /users\('sandy@assembledmedia\.com\.au'\)$/)
  assert.equal(priv.isFavoriteByDefault, undefined)
})

test("createChannel still makes the channel when Microsoft refuses isFavoriteByDefault, and hidden leaves it out", async () => {
  const { calls, writer } = fake((req) => {
    const body = JSON.parse(req.body ?? "{}")
    if (body.isFavoriteByDefault) return { status: 400, body: { error: { code: "BadRequest", message: "isFavoriteByDefault not allowed" } } }
    return { status: 201, body: { id: "ch-1", webUrl: "https://teams/ch-1" } }
  })
  const made = await writer.createChannel("t1", "Patty Launch - krusty012", "d")
  assert.equal(made.id, "ch-1")
  assert.equal(calls.length, 2)
  assert.equal(JSON.parse(calls[1].body ?? "{}").isFavoriteByDefault, undefined)
  await writer.createChannel("t1", "zz Previous Campaigns", "d", { hidden: true })
  assert.equal(calls.length, 3)
  assert.equal(JSON.parse(calls[2].body ?? "{}").isFavoriteByDefault, undefined)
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

test("numberedName adds (n) before the extension", async () => {
  const { numberedName } = await import("../write")
  assert.equal(numberedName("brief.pdf", 1), "brief.pdf")
  assert.equal(numberedName("brief.pdf", 2), "brief (2).pdf")
  assert.equal(numberedName("brief", 3), "brief (3)")
})

test("uploadNewFile never overwrites: a taken name gets (2); small files go in one PUT with conflictBehavior fail", async () => {
  const { createGraphWriter } = await import("../write")
  const seen: string[] = []
  const writer = createGraphWriter({
    sharepointHost: "x.sharepoint.com",
    token: async () => "t",
    transport: async (req) => {
      seen.push(`${req.method} ${req.url}`)
      if (req.method === "GET" && req.url.includes(encodeURIComponent("brief.pdf"))) return { status: 200, headers: {}, bodyText: "{\"id\":\"1\"}" }
      return { status: 404, headers: {}, bodyText: "{}" }
    },
    bytesTransport: async (req) => {
      seen.push(`${req.method} ${req.url}`)
      assert.equal(req.headers.Authorization, "Bearer t")
      return { status: 201, headers: {}, bodyText: "{\"webUrl\":\"https://x/brief (2).pdf\"}" }
    },
  })
  const r = await writer.uploadNewFile("s", "p", "brief.pdf", new Uint8Array([1, 2]))
  assert.equal(r.name, "brief (2).pdf")
  const put = seen.find((s) => s.startsWith("PUT")) ?? ""
  assert.match(put, /brief%20\(2\)\.pdf:\/content\?@microsoft\.graph\.conflictBehavior=fail/)
})

test("big files use an upload session; the session URL gets no token", async () => {
  const { createGraphWriter, SIMPLE_UPLOAD_MAX } = await import("../write")
  const puts: { url: string; auth?: string; range?: string }[] = []
  const writer = createGraphWriter({
    sharepointHost: "x.sharepoint.com",
    token: async () => "t",
    transport: async (req) =>
      req.method === "GET"
        ? { status: 404, headers: {}, bodyText: "{}" }
        : { status: 200, headers: {}, bodyText: "{\"uploadUrl\":\"https://x.sharepoint.com/upload/abc\"}" },
    bytesTransport: async (req) => {
      puts.push({ url: req.url, auth: req.headers.Authorization, range: req.headers["Content-Range"] })
      return { status: 202, headers: {}, bodyText: "{\"webUrl\":\"https://x/big.pdf\"}" }
    },
  })
  const size = SIMPLE_UPLOAD_MAX + 10
  await writer.uploadNewFile("s", "p", "big.pdf", new Uint8Array(size))
  assert.ok(puts.length >= 2)
  assert.ok(puts.every((p) => p.url === "https://x.sharepoint.com/upload/abc" && p.auth === undefined))
  assert.equal(puts.at(-1)?.range?.endsWith(`/${size}`), true)
})

test("a retry adopts a same-name, same-size file instead of uploading it again; never without the flag", async () => {
  const { createGraphWriter } = await import("../write")
  let puts = 0
  const writer = createGraphWriter({
    sharepointHost: "x.sharepoint.com",
    token: async () => "t",
    transport: async (req) =>
      req.method === "GET" && req.url.includes(":/brief.pdf?")
        ? { status: 200, headers: {}, bodyText: "{\"id\":\"1\",\"size\":2,\"file\":{},\"webUrl\":\"https://x/brief.pdf\"}" }
        : { status: 404, headers: {}, bodyText: "{}" },
    bytesTransport: async () => {
      puts++
      return { status: 201, headers: {}, bodyText: "{}" }
    },
  })
  const adopted = await writer.uploadNewFile("s", "p", "brief.pdf", new Uint8Array([1, 2]), { adoptSameSize: true })
  assert.deepEqual(adopted, { name: "brief.pdf", webUrl: "https://x/brief.pdf", id: "1", adopted: true })
  assert.equal(puts, 0)
  const sizeDiffers = await writer.uploadNewFile("s", "p", "brief.pdf", new Uint8Array([1, 2, 3]), { adoptSameSize: true })
  assert.equal(sizeDiffers.name, "brief (2).pdf")
  const noFlag = await writer.uploadNewFile("s", "p", "brief.pdf", new Uint8Array([1, 2]))
  assert.equal(noFlag.name, "brief (2).pdf")
  assert.equal(puts, 2)
})

test("isSharePointUrl checks the real host", async () => {
  const { isSharePointUrl } = await import("../write")
  assert.equal(isSharePointUrl("https://x.sharepoint.com/upload/abc"), true)
  assert.equal(isSharePointUrl("https://evil.com?.sharepoint.com/"), false)
  assert.equal(isSharePointUrl("http://x.sharepoint.com/a"), false)
  assert.equal(isSharePointUrl(undefined), false)
})

test("downloadFile reads through the download address without the token, and refuses big files before reading", async () => {
  const reads: string[] = []
  const transport: GraphTransport = async (req) => {
    const big = req.url.includes("big")
    return { status: 200, headers: {}, bodyText: JSON.stringify({ name: big ? "big.xlsx" : "Sched.xlsx", size: big ? 9_000_000 : 3, file: {}, "@microsoft.graph.downloadUrl": "https://x.sharepoint.com/dl?tempauth=1" }) }
  }
  const writer = createGraphWriter({
    transport,
    token: async () => "tok",
    sharepointHost: "x.sharepoint.com",
    baseUrl: "https://g/v1.0",
    downloadTransport: async (url) => {
      reads.push(url)
      return { status: 200, bytes: new Uint8Array([1, 2, 3]) }
    },
  })
  const f = await writer.downloadFile("site-1", "item-1", 4 * 1024 * 1024)
  assert.equal(f.name, "Sched.xlsx")
  assert.equal(f.bytes.byteLength, 3)
  assert.deepEqual(reads, ["https://x.sharepoint.com/dl?tempauth=1"])
  await assert.rejects(writer.downloadFile("site-1", "big-1", 4 * 1024 * 1024), /over 4 MB/)
  assert.equal(reads.length, 1)
})

test("downloadFile refuses a download address that isn't SharePoint", async () => {
  const transport: GraphTransport = async () => ({ status: 200, headers: {}, bodyText: JSON.stringify({ name: "a.xlsx", size: 1, file: {}, "@microsoft.graph.downloadUrl": "https://evil.example/dl" }) })
  const writer = createGraphWriter({ transport, token: async () => "tok", sharepointHost: "x.sharepoint.com", baseUrl: "https://g/v1.0", downloadTransport: async () => ({ status: 200, bytes: new Uint8Array() }) })
  await assert.rejects(writer.downloadFile("s", "i", 100), /no download address/)
})

test("renames are a PATCH of the name only, and a taken name fails rather than replacing", async () => {
  const { calls, writer } = fake((req) => {
    if (req.url.includes("/channels/")) return { status: 204 }
    if (req.method === "PATCH") return { status: 200, body: { name: "04. Media Responses", webUrl: "https://x/04" } }
    return { status: 200, body: { name: "Patty Launch - krusty012", webUrl: "https://x/root" } }
  })
  await writer.renameChannel("t1", "c1", "Patty Launch - krusty012")
  assert.equal(calls[0].method, "PATCH")
  assert.match(calls[0].url, /\/teams\/t1\/channels\/c1$/)
  assert.deepEqual(JSON.parse(calls[0].body ?? "{}"), { displayName: "Patty Launch - krusty012" })
  const r = await writer.renameItem("site-1", "i1", "04. Media Responses")
  assert.deepEqual(r, { name: "04. Media Responses", webUrl: "https://x/04" })
  assert.match(calls[1].url, /\/drive\/items\/i1\?@microsoft\.graph\.conflictBehavior=fail$/)
  assert.deepEqual(JSON.parse(calls[1].body ?? "{}"), { name: "04. Media Responses" })
  assert.equal((await writer.getItem("site-1", "i1")).name, "Patty Launch - krusty012")

  const taken = fake(() => ({ status: 409, body: { error: { code: "nameAlreadyExists" } } }))
  await assert.rejects(taken.writer.renameItem("site-1", "i1", "01. Brief"))
})

test("a move is a PATCH of the parent only, never a rename or replace; archive keeps the library's permissions", async () => {
  const { calls, writer } = fake((req) => {
    if (req.url.endsWith("/archive") || req.url.endsWith("/unarchive")) return { status: 202 }
    if (req.method === "PATCH") return { status: 200, body: { webUrl: "https://x/zz/FY27/c" } }
    if (req.url.includes("/channels/")) return { status: 200, body: { displayName: "C - boss009", membershipType: "standard", isArchived: false } }
    return { status: 200, body: { name: "C - boss009", webUrl: "https://x/c", parentReference: { id: "root-id", path: "/drive/root:" } } }
  })
  assert.deepEqual(await writer.moveItem("site-1", "i1", "fy27"), { webUrl: "https://x/zz/FY27/c" })
  assert.equal(calls[0].method, "PATCH")
  assert.match(calls[0].url, /\/drive\/items\/i1\?@microsoft\.graph\.conflictBehavior=fail$/)
  assert.deepEqual(JSON.parse(calls[0].body ?? "{}"), { parentReference: { id: "fy27" } })
  await writer.archiveChannel("t1", "c1")
  assert.equal(calls[1].method, "POST")
  assert.match(calls[1].url, /\/teams\/t1\/channels\/c1\/archive$/)
  assert.deepEqual(JSON.parse(calls[1].body ?? "{}"), { shouldSetSpoSiteReadOnlyForMembers: false })
  await writer.unarchiveChannel("t1", "c1")
  assert.match(calls[2].url, /\/channels\/c1\/unarchive$/)
  assert.deepEqual(await writer.getChannel("t1", "c1"), { displayName: "C - boss009", membershipType: "standard", isArchived: false, description: "" })
  await writer.setChannelDescription("t1", "c1", "Archived to zz Previous Campaigns / FY27")
  assert.equal(calls.at(-1)?.method, "PATCH")
  assert.match(calls.at(-1)?.url ?? "", /\/teams\/t1\/channels\/c1$/)
  assert.deepEqual(JSON.parse(calls.at(-1)?.body ?? "{}"), { description: "Archived to zz Previous Campaigns / FY27" })
  assert.deepEqual(await writer.getItemPlace("site-1", "i1"), { name: "C - boss009", webUrl: "https://x/c", parentId: "root-id", parentPath: "/drive/root:" })
  assert.ok(calls.every((c) => c.method !== "DELETE"))

  const taken = fake(() => ({ status: 409, body: { error: { code: "nameAlreadyExists" } } }))
  await assert.rejects(taken.writer.moveItem("site-1", "i1", "fy27"))
})

test("a whole Team archives and unarchives with no body, and reads isArchived", async () => {
  const { calls, writer } = fake((req) => (req.method === "POST" ? { status: 202 } : { status: 200, body: { isArchived: true } }))
  await writer.archiveTeam("t1")
  assert.equal(calls[0].method, "POST")
  assert.match(calls[0].url, /\/teams\/t1\/archive$/)
  assert.ok(!calls[0].body)
  await writer.unarchiveTeam("t1")
  assert.match(calls[1].url, /\/teams\/t1\/unarchive$/)
  assert.equal(await writer.teamIsArchived("t1"), true)
  assert.match(calls[2].url, /\/teams\/t1\?\$select=isArchived$/)
})
