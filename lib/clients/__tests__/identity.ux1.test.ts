import assert from "node:assert/strict"
import test from "node:test"

import { buildIdentityRows, type ClientIdentityReads } from "../identity"

function reads(over: Partial<ClientIdentityReads> = {}): ClientIdentityReads {
  return {
    slug: "krusty-krab",
    record: {
      name: "Krusty Krab",
      mbaIdentifier: "KRU",
      aliases: [],
      sharepointSiteUrl: null,
      teamsGroupId: null,
      oldPlatformIds: [],
    },
    xeroContacts: [],
    platformAccounts: [],
    webReport: [],
    myHours: [],
    financeOwner: [],
    ...over,
  }
}

const bySystem = (rows: ReturnType<typeof buildIdentityRows>) => Object.fromEntries(rows.map((r) => [r.system, r]))

test("UX1 item 8: one row per system, missing first, linked last, order kept within a state", () => {
  const rows = buildIdentityRows(reads({ xeroContacts: null }))
  assert.equal(rows.length, 8)
  assert.deepEqual(
    rows.map((r) => [r.system, r.state]),
    [
      ["Ad platforms", "missing"],
      ["Web report", "missing"],
      ["MyHours", "missing"],
      ["Microsoft 365", "missing"],
      ["Finance owner", "missing"],
      ["Xero", "not_ready"],
      ["App record", "linked"],
      ["Fireflies", "linked"],
    ],
  )
})

test("UX1 item 8: a table that is not there gives not ready with a note, never missing", () => {
  const rows = bySystem(
    buildIdentityRows(reads({ xeroContacts: null, webReport: null, myHours: null, financeOwner: null, platformAccounts: null })),
  )
  for (const s of ["Xero", "Web report", "MyHours", "Finance owner", "Ad platforms"]) {
    assert.equal(rows[s].state, "not_ready", s)
    assert.ok(rows[s].note)
  }
})

test("UX1 item 8: old platform id columns count as linked and are marked old field", () => {
  const rows = bySystem(
    buildIdentityRows(
      reads({
        platformAccounts: null,
        record: { ...reads().record, oldPlatformIds: [{ label: "Meta", value: "act_123" }] },
      }),
    ),
  )
  assert.equal(rows["Ad platforms"].state, "linked")
  assert.deepEqual(rows["Ad platforms"].items, [
    "Meta: act_123 (old field)",
    "Platform accounts table not set up yet, so only old fields show",
  ])
})

test("UX1 item 8: new accounts list before old fields, with their label", () => {
  const rows = bySystem(
    buildIdentityRows(
      reads({
        platformAccounts: [{ platform: "google_ads", accountRef: "123-456", label: "Main" }],
        record: { ...reads().record, oldPlatformIds: [{ label: "Meta", value: "act_1" }] },
      }),
    ),
  )
  assert.deepEqual(rows["Ad platforms"].items, ["google_ads: Main (123-456)", "Meta: act_1 (old field)"])
})

test("UX1 item 8: linked rows list their names, falling back to ids", () => {
  const rows = bySystem(
    buildIdentityRows(
      reads({
        xeroContacts: [{ name: null, contactId: "abc" }, { name: "Krusty Krab Pty Ltd", contactId: "def" }],
        myHours: [{ kind: "Client", name: null, id: "42" }],
        financeOwner: [{ name: null, email: "owner@example.com" }],
        webReport: [{ ga4: "properties/1", gsc: null, status: "active" }],
        record: { ...reads().record, aliases: ["KK"], sharepointSiteUrl: "https://x/sites/kk", teamsGroupId: null },
      }),
    ),
  )
  assert.deepEqual(rows.Xero.items, ["abc", "Krusty Krab Pty Ltd"])
  assert.deepEqual(rows.MyHours.items, ["Client: 42"])
  assert.deepEqual(rows["Finance owner"].items, ["owner@example.com"])
  assert.deepEqual(rows["Web report"].items, ["GA4 properties/1, status active"])
  assert.deepEqual(rows["Microsoft 365"].items, ["SharePoint https://x/sites/kk"])
  assert.deepEqual(rows.Fireflies.items, ["Krusty Krab", "KK"])
  assert.ok(rows["App record"].items.includes("Also known as: KK"))
})

test("UX1 item 8: fix links point at the screen that changes each link", () => {
  const rows = bySystem(buildIdentityRows(reads({ slug: "a b" })))
  assert.equal(rows["Web report"].fixHref, "/admin/web-reports/a%20b")
  assert.equal(rows["Ad platforms"].fixHref, "/client/a%20b#platform-accounts")
  assert.equal(rows.Xero.fixHref, "/finance/xero")
  assert.equal(rows["Finance owner"].fixHref, "/finance/owners")
})

test("UX1 item 8: a web report with no GA4 and no Search Console is missing", () => {
  const rows = bySystem(buildIdentityRows(reads({ webReport: [{ ga4: null, gsc: null, status: "draft" }] })))
  assert.equal(rows["Web report"].state, "missing")
})
