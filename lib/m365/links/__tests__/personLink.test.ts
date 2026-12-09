import assert from "node:assert/strict"
import test from "node:test"

import { parsePersonLink } from "../personLink"

const host = "x.sharepoint.com"
const ok = {
  recordType: "campaign",
  recordKey: "krusty012",
  clientCode: "KRUSTY",
  name: "Summer - krusty012",
  webUrl: "https://x.sharepoint.com/sites/cli-krusty/Shared Documents/Summer",
  channelWebUrl: "https://teams.microsoft.com/l/channel/c1",
  itemId: "f1",
}

test("a valid campaign link is accepted and the client code lower-cased", () => {
  const r = parsePersonLink(ok, host)
  assert.ok("link" in r)
  assert.equal(r.link.clientCode, "krusty")
  assert.equal(r.link.recordKey, "krusty012")
})

test("addresses off the tenant's SharePoint or Teams are refused", () => {
  assert.ok("error" in parsePersonLink({ ...ok, webUrl: "https://evil.example/sites/cli-krusty" }, host))
  assert.ok("error" in parsePersonLink({ ...ok, webUrl: "http://x.sharepoint.com/sites/cli-krusty" }, host))
  assert.ok("error" in parsePersonLink({ ...ok, channelWebUrl: "https://evil.example/l/channel" }, host))
  assert.ok("error" in parsePersonLink({ ...ok, recordType: "team" }, host))
  assert.ok("error" in parsePersonLink({ ...ok, name: "" }, host))
})

test("not_a_campaign is keyed by the folder id; client links by the lower code", () => {
  const nac = parsePersonLink({ ...ok, recordType: "not_a_campaign", recordKey: "ignored" }, host)
  assert.ok("link" in nac)
  assert.equal(nac.link.recordKey, "f1")
  assert.ok("error" in parsePersonLink({ ...ok, recordType: "not_a_campaign", itemId: undefined }, host))
  const client = parsePersonLink({ ...ok, recordType: "client", recordKey: "KRUSTY" }, host)
  assert.ok("link" in client)
  assert.equal(client.link.recordKey, "krusty")
})
