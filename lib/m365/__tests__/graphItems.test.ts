import assert from "node:assert/strict"
import test from "node:test"

import {
  classifyFileUrl,
  driveItemWebUrl,
  fileRef,
  mailLabel,
  mailQuery,
  parseFileRef,
  parseTeamsMessageLink,
  readMail,
  resolveFileUrl,
  searchDriveItems,
  searchMail,
  shareIdFor,
} from "../graphItems"
import { M365AuthError } from "../delegatedAuth"
import type { GraphTransport, GraphTransportRequest } from "../graphTransport"

const MAIL_ID = "AAkALgAAAAAAHYQDEapmEc2byACqAC-EWg0A3Bz9Ffv7kEacXx5"
const HOST = "assembledmedia.sharepoint.com"

function routes(table: Array<[RegExp, number, unknown]>, seen: GraphTransportRequest[] = []): GraphTransport {
  return async (req) => {
    seen.push(req)
    for (const [re, status, body] of table) if (re.test(req.url)) return { status, headers: {}, bodyText: JSON.stringify(body) }
    return { status: 404, headers: {}, bodyText: JSON.stringify({ error: { code: "itemNotFound" } }) }
  }
}

test("mail query: one line, no quotes or backslashes, capped, empty is null", () => {
  assert.equal(mailQuery('  golf "IO"  \\ signed '), "golf IO signed")
  assert.equal(mailQuery("   "), null)
  assert.equal(mailQuery(42), null)
  assert.equal(mailQuery("x".repeat(500))!.length, 120)
})

test("mail search asks for immutable ids and only subject, sender and date (no body)", async () => {
  const seen: GraphTransportRequest[] = []
  const items = await searchMail(
    routes([[/\/me\/messages\?/, 200, { value: [{ id: MAIL_ID, subject: "Signed IO", from: { emailAddress: { name: "Ana", address: "Ana@Client.example" } }, receivedDateTime: "2026-11-20T01:00:00Z", body: { content: "secret" } }, { id: "bad id" }] }]], seen),
    "at",
    "signed io",
  )
  assert.deepEqual(items, [{ id: MAIL_ID, subject: "Signed IO", from_name: "Ana", from_address: "ana@client.example", received_at: "2026-11-20T01:00:00Z" }])
  const url = new URL(seen[0].url)
  assert.equal(url.pathname, "/v1.0/me/messages")
  assert.equal(url.searchParams.get("$search"), '"signed io"')
  assert.equal(url.searchParams.get("$select"), "id,subject,from,receivedDateTime")
  assert.equal(seen[0].headers?.Prefer, 'IdType="ImmutableId"')
  assert.equal(seen[0].headers?.Authorization, "Bearer at")
  await assert.rejects(searchMail(routes([[/messages/, 403, { error: { code: "ErrorAccessDenied" } }]]), "at", "x"), (e: unknown) => e instanceof M365AuthError && e.code === "ErrorAccessDenied")
})

test("readMail: the person's own message with its Outlook link; another's or a bad id is null", async () => {
  const m = await readMail(routes([[/\/me\/messages\//, 200, { id: MAIL_ID, subject: "", webLink: "https://outlook.office365.com/owa/?ItemID=x" }]]), "at", MAIL_ID)
  assert.equal(m?.subject, "(no subject)")
  assert.equal(m?.web_link, "https://outlook.office365.com/owa/?ItemID=x")
  assert.equal(await readMail(routes([]), "at", MAIL_ID), null)
  assert.equal(await readMail(routes([]), "at", "../me"), null)
})

test("mail label: subject, sender, day; no angle brackets; up to 300", () => {
  assert.equal(mailLabel({ id: MAIL_ID, subject: "Re: <IO>", from_name: null, from_address: "a@b.c", received_at: "2026-11-20T01:00:00Z" }), "Re: IO · a@b.c · 2026-11-20")
  assert.equal(mailLabel({ id: MAIL_ID, subject: "x".repeat(400), from_name: null, from_address: null, received_at: null }).length, 300)
})

test("Teams: a Copy link message address is kept with only its ids; anything else is refused", () => {
  const raw =
    "https://teams.microsoft.com/l/message/19%3Aabc123%40thread.tacv2/1732851234567?tenantId=11111111-2222-3333-4444-555555555555&groupId=aaaa-bbbb&parentMessageId=1732851234000&teamName=Ops&channelName=General&createdTime=1"
  assert.equal(
    parseTeamsMessageLink(raw),
    "https://teams.microsoft.com/l/message/19%3Aabc123%40thread.tacv2/1732851234567?tenantId=11111111-2222-3333-4444-555555555555&groupId=aaaa-bbbb&parentMessageId=1732851234000",
  )
  assert.equal(parseTeamsMessageLink("https://evil.example/l/message/19%3Aa%40thread.v2/1"), null)
  assert.equal(parseTeamsMessageLink("http://teams.microsoft.com/l/message/19%3Aa%40thread.v2/1"), null)
  assert.equal(parseTeamsMessageLink("https://teams.microsoft.com/l/channel/19%3Aa%40thread.v2/General"), null)
  assert.equal(parseTeamsMessageLink("https://teams.microsoft.com/l/message/notathread/1"), null)
})

test("files: tenant SharePoint and personal OneDrive only", () => {
  assert.deepEqual(classifyFileUrl(`https://${HOST}/sites/cli-golf/Shared%20Documents/IO.pdf`, HOST), {
    kind: "site",
    url: `https://${HOST}/sites/cli-golf/Shared%20Documents/IO.pdf`,
    sitePath: "/sites/cli-golf",
  })
  assert.equal(classifyFileUrl(`https://${HOST}/:b:/s/cli-golf/EabcXYZ`, HOST)?.sitePath, "/sites/cli-golf")
  assert.equal(classifyFileUrl("https://assembledmedia-my.sharepoint.com/:w:/p/luke/Eabc", HOST)?.kind, "onedrive")
  assert.equal(classifyFileUrl("https://other.sharepoint.com/sites/x/a.pdf", HOST), null)
  assert.equal(classifyFileUrl(`http://${HOST}/sites/x/a.pdf`, HOST), null)
  assert.equal(classifyFileUrl("not a url", HOST), null)
})

test("share id is u! and unpadded base64url", () => {
  assert.equal(shareIdFor("https://a/b?c=d"), `u!${Buffer.from("https://a/b?c=d").toString("base64url")}`)
  assert.ok(!shareIdFor("https://a/bb").includes("="))
})

test("resolve: a share first, then site, library and path for a plain site address; folders refused", async () => {
  const item = { id: "01ITEM", name: "IO.pdf", webUrl: "https://x/IO.pdf", parentReference: { driveId: "b!DRIVE" } }
  const place = classifyFileUrl(`https://${HOST}/sites/cli-golf/Shared%20Documents/Deals/IO.pdf`, HOST)!
  assert.deepEqual(await resolveFileUrl(routes([[/\/shares\/u!/, 200, item]]), "t", place), { driveId: "b!DRIVE", itemId: "01ITEM", name: "IO.pdf", webUrl: "https://x/IO.pdf", siteUrl: null })

  const seen: GraphTransportRequest[] = []
  const viaPath = await resolveFileUrl(
    routes(
      [
        [/\/sites\/assembledmedia\.sharepoint\.com:\/sites\/cli-golf/, 200, { id: "site-1" }],
        [/\/sites\/site-1\/drives/, 200, { value: [{ id: "b!DRIVE", webUrl: `https://${HOST}/sites/cli-golf/Shared%20Documents` }] }],
        [/\/drives\/b!DRIVE\/root:\/Deals\/IO\.pdf/, 200, item],
      ],
      seen,
    ),
    "t",
    place,
  )
  assert.equal(viaPath?.itemId, "01ITEM")
  assert.ok(seen.every((r) => r.headers?.Authorization === "Bearer t"))
  assert.equal(await resolveFileUrl(routes([[/\/shares\//, 200, { ...item, folder: {} }]]), "t", place), null)
})

test("file refs round-trip and say whose they are; web URL read by drive and item", async () => {
  assert.equal(fileRef("site", { driveId: "b!D", itemId: "01I" }), "site:b!D/01I")
  assert.equal(fileRef("onedrive", { driveId: "b!D", itemId: "01I" }), "me:b!D/01I")
  assert.deepEqual(parseFileRef("me:b!D/01I"), { kind: "onedrive", driveId: "b!D", itemId: "01I" })
  assert.equal(parseFileRef("site:../x"), null)
  assert.equal(await driveItemWebUrl(routes([[/\/drives\/b!D\/items\/01I/, 200, { webUrl: "https://x/new-name.pdf" }]]), "t", "b!D", "01I"), "https://x/new-name.pdf")
  assert.equal(await driveItemWebUrl(routes([]), "t", "b!D", "01I"), null)
})

test("a malformed percent sequence is refused, not thrown", async () => {
  assert.equal(parseTeamsMessageLink("https://teams.microsoft.com/l/message/%E0%A4%A/1"), null)
  const place = { kind: "site" as const, url: `https://${HOST}/sites/cli-golf/Shared%20Documents/%E0%A4%A.pdf`, sitePath: "/sites/cli-golf" }
  const r = await resolveFileUrl(
    routes([
      [/\/sites\/assembledmedia/, 200, { id: "site-1" }],
      [/\/sites\/site-1\/drives/, 200, { value: [{ id: "b!D", webUrl: `https://${HOST}/sites/cli-golf/Shared%20Documents` }] }],
    ]),
    "t",
    place,
  )
  assert.equal(r, null)
})

test("searchDriveItems: posts one driveItem query with the person's token, keeps https hits, strips highlight tags, reads more", async () => {
  const seen: GraphTransportRequest[] = []
  const transport: GraphTransport = async (req) => {
    seen.push(req)
    return {
      status: 200,
      headers: {},
      bodyText: JSON.stringify({
        value: [{ hitsContainers: [{ moreResultsAvailable: true, hits: [
          { summary: "the <c0>golf</c0> brief<ddd/>", resource: { name: "Golf brief.docx", webUrl: "https://t.sharepoint.com/sites/cli-1/a.docx", lastModifiedDateTime: "2026-11-01T00:00:00Z" } },
          { resource: { name: "bad", webUrl: "javascript:alert(1)" } },
        ] }] }],
      }),
    }
  }
  const out = await searchDriveItems(transport, "tok", "golf", 9)
  assert.equal(seen.length, 1)
  assert.equal(seen[0]!.method, "POST")
  assert.match(seen[0]!.url, /\/search\/query$/)
  assert.equal(seen[0]!.headers?.Authorization, "Bearer tok")
  const body = JSON.parse(seen[0]!.body!) as { requests: Array<{ entityTypes: string[]; size: number; query: { queryString: string } }> }
  assert.deepEqual(body.requests[0]!.entityTypes, ["driveItem"])
  assert.equal(body.requests[0]!.size, 9)
  assert.equal(body.requests[0]!.query.queryString, "golf")
  assert.deepEqual(out, {
    items: [{ name: "Golf brief.docx", web_url: "https://t.sharepoint.com/sites/cli-1/a.docx", modified_at: "2026-11-01T00:00:00Z", snippet: "the golf brief" }],
    more: true,
  })
})

test("searchDriveItems: a Graph error throws only its code", async () => {
  const transport: GraphTransport = async () => ({ status: 403, headers: {}, bodyText: JSON.stringify({ error: { code: "accessDenied", message: "secret" } }) })
  await assert.rejects(searchDriveItems(transport, "tok", "golf", 5), (e: unknown) => e instanceof M365AuthError && !String((e as Error).message).includes("secret"))
})

