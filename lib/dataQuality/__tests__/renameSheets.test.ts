/** Phase 4 rename sheets (Q471-479): new names, the four formats, and the warehouse rows to items. */
import assert from "node:assert/strict"
import test from "node:test"

import { googleCustomerId, nameWithLineId, renameSheet, renameSheetCsv, unsafeNewName, type RenameItem } from "../renameSheets"
import { readAccountNames } from "../accountNames.server"
import { planChannelsFor } from "../planLines.server"
import { buildRenameSql, readRenameItems, renameItemsFromRows } from "../renameSheets.server"

test("the line id becomes the last part; a stale id is replaced; a done name gives null", () => {
  assert.equal(nameWithLineId("they-social-awareness-socia", "they001sm1"), "they-social-awareness-socia-they001sm1")
  assert.equal(nameWithLineId("they-social-awareness-they001sm2", "they001sm1"), "they-social-awareness-they001sm1")
  assert.equal(nameWithLineId("Brand - 300x250", "abc001pd1"), "Brand - 300x250-abc001pd1")
  assert.equal(nameWithLineId("socia", "they001sm1"), "socia-they001sm1")
  assert.equal(nameWithLineId("they-social-THEY001SM1", "they001sm1"), null)
  assert.equal(nameWithLineId("foo-", "abc001pd1"), "foo--abc001pd1")
})

test("a new name with another line id left in it, or shaped like a formula, goes to rename by hand", () => {
  // DV360 reads an id anywhere: two ids leave the delivery unmatched.
  assert.equal(unsafeNewName("brand-abc001pd2-display-abc001pd1", "abc001pd1"), "it holds another line id")
  assert.equal(unsafeNewName("=cmd-abc001pd1", "abc001pd1"), "it starts with = + - or @")
  assert.equal(unsafeNewName("brand-display-abc001pd1", "abc001pd1"), null)
})

test("Google customer ids are written 123-456-7890", () => {
  assert.equal(googleCustomerId("1234567890"), "123-456-7890")
  assert.equal(googleCustomerId(null), "")
})

const item = (over: Partial<RenameItem> = {}): RenameItem => ({
  platformEntityId: "111",
  name: "socia",
  lineItemId: "they001sm1",
  account: "1234567890",
  lastDate: "2026-12-14",
  spend: 10,
  targets: [{ id: "111", name: "Socia", newName: "Socia-they001sm1", campaignId: "77", campaignName: "The Y FY27", siteId: "5", siteName: "Site", group: "77", groupName: "The Y FY27" }],
  byHand: false,
  ...over,
})

test("each source writes Luke's template columns, one row per platform item", () => {
  const now = new Date("2026-12-15T00:00:00Z")
  const g = renameSheet("google_ads", [item()], null, now)
  assert.deepEqual(g.headers, ["Action", "Customer ID", "Campaign ID", "Ad group ID", "Ad group"])
  assert.deepEqual(g.rows, [["Edit", "123-456-7890", "77", "111", "Socia-they001sm1"]])
  assert.equal(g.filename, "rename-google-ads-ad-groups-20261215.xlsx")
  assert.deepEqual(renameSheet("meta", [item()]).rows, [["77", "The Y FY27", "111", "Socia-they001sm1"]])
  const cm = renameSheet("cm360", [item(), item({ targets: [{ ...item().targets[0]!, id: "222", group: "88" }] })], "88")
  assert.deepEqual(cm.rows, [["5", "Site", "222", "Socia-they001sm1"]])
  const dv = renameSheet("dv360", [item(), item({ targets: [] })])
  assert.equal(renameSheetCsv(dv), "Line Item Id,Name\r\n111,Socia-they001sm1\r\n")
})

test("rows fold to items; a name already renamed drops out; no platform item is kept to rename by hand", () => {
  const items = renameItemsFromRows([
    { PID: "a", NM: "x", LID: "abc001sm1", ACCT: "1234567890", SPEND: 5, LAST_DATE: "2026-12-14", TARGET_ID: "1", TARGET_NAME: "X", CAMPAIGN_ID: "9" },
    { PID: "a", NM: "x", LID: "abc001sm1", SPEND: 5, LAST_DATE: "2026-12-14", TARGET_ID: "2", TARGET_NAME: "X-abc001sm1" },
    { PID: "b", NM: "y-abc001sm2", LID: "abc001sm2", SPEND: 1, LAST_DATE: "2026-12-14", TARGET_ID: "3", TARGET_NAME: "y-abc001sm2" },
    { PID: "c", NM: "z", LID: "abc001sm3", SPEND: 1, LAST_DATE: "2026-12-14", TARGET_ID: null },
  ])
  assert.deepEqual(items.map((i) => [i.platformEntityId, i.targets.map((t) => t.newName), i.byHand]), [["a", ["X-abc001sm1"], false], ["c", [], true]])
  // Google has no group column: the customer id is the account.
  assert.deepEqual([items[0]!.targets[0]!.group, items[0]!.targets[0]!.groupName], ["1234567890", "Account 123-456-7890"])
  const twoIds = renameItemsFromRows([{ PID: "d", NM: "n", LID: "abc001pd1", SPEND: 1, LAST_DATE: "2026-12-14", TARGET_ID: "4", TARGET_NAME: "abc001pd2-n" }])
  assert.deepEqual(twoIds.map((i) => [i.targets.length, i.byHand]), [[0, true]])
})

test("each source's read binds the window once and keeps PMax and Taboola out", () => {
  for (const s of ["google_ads", "meta", "cm360", "dv360"] as const) assert.equal(buildRenameSql(s).split("?").length - 1, 1)
  assert.match(buildRenameSql("google_ads"), /IN \('Search - Google Ads', 'Shopping - Google Ads'\)/)
  assert.match(buildRenameSql("dv360"), /\^\[0-9a-fA-F\]\{32\}\$/)
  // CM360 placement names repeat across clients: matched within the fact's campaign.
  assert.match(buildRenameSql("cm360"), /LOWER\(TRIM\(p\.CAMPAIGN_NAME\)\) = LOWER\(TRIM\(h\.CN\)\)/)
})

test("Google and Meta download buttons carry the account name; a failed name read keeps the id", async () => {
  const row = { PID: "a", NM: "x", LID: "abc001se1", ACCT: "1234567890", SPEND: 5, LAST_DATE: "2026-12-14", TARGET_ID: "1", TARGET_NAME: "X" }
  const named = await readRenameItems("google_ads", async (sql) => (sql.includes("ACCOUNT_HISTORY") ? [{ SRC: "google_ads", ID: "1234567890", NAME: "Abc Search" }, { SRC: "meta", ID: "1", NAME: "skip" }] : [row]))
  assert.equal(named[0]!.targets[0]!.groupName, "Abc Search")
  const failed = await readRenameItems("google_ads", async (sql) => {
    if (sql.includes("ACCOUNT_HISTORY")) throw new Error("no table")
    return [row]
  })
  assert.equal(failed[0]!.targets[0]!.groupName, "Account 123-456-7890")
  const cm = await readRenameItems("cm360", async (sql) => {
    assert.ok(!sql.includes("ACCOUNT_HISTORY"))
    return []
  })
  assert.deepEqual(cm, [])
})

test("plan lines offered for a warehouse channel follow the relabel card channel rule", () => {
  assert.deepEqual(planChannelsFor("Search - Google Ads"), ["search"])
  assert.deepEqual(planChannelsFor("Social - Meta"), ["social"])
  assert.deepEqual(planChannelsFor("Ad Serving - CM360"), ["digi_display", "digi_video", "digi_audio", "digi_bvod"])
  assert.deepEqual(planChannelsFor("Programmatic - Display"), ["prog_display", "prog_video", "prog_audio", "prog_bvod", "prog_ooh"])
})

test("account names: one platform's failed read keeps the others' names; blank names drop", async () => {
  const sqls: string[] = []
  const names = await readAccountNames(async (sql) => {
    sqls.push(sql)
    if (sql.includes("FACEBOOK_ADS")) throw new Error("not granted")
    if (sql.includes("BINGADS.ACCOUNT_HISTORY")) return [{ SRC: "microsoft_ads", ID: "180001", NAME: "Abc Bing" }]
    if (sql.includes("TIKTOK_ADS.ADVERTISER")) return [{ SRC: "tiktok", ID: "7001", NAME: "Abc TT" }]
    if (sql.includes("PINTEREST_ADS.ADVERTISER_HISTORY")) return [{ SRC: "pinterest", ID: "549", NAME: "Abc Pins" }]
    if (sql.includes("REDDIT_ADS.BUSINESS_ACCOUNT")) return [{ SRC: "reddit", ID: "a2_abc", NAME: "Abc Reddit" }]
    return [{ SRC: "google_ads", ID: "1234567890", NAME: "Abc Search" }, { SRC: "google_ads", ID: "2", NAME: " " }, { SRC: "bogus", ID: "3", NAME: "x" }]
  })
  assert.equal(sqls.length, 6)
  assert.match(sqls.find((q) => q.includes("PINTEREST_ADS"))!, /MAX_BY\(NAME, UPDATED_TIME\)/)
  for (const q of sqls.filter((q) => !q.includes("GOOGLE_ADS") && !q.includes("PINTEREST_ADS"))) assert.match(q, /MAX_BY\(NAME, _FIVETRAN_SYNCED\)/)
  assert.deepEqual(names, {
    google_ads: { "1234567890": "Abc Search" },
    microsoft_ads: { "180001": "Abc Bing" },
    meta: {},
    tiktok: { "7001": "Abc TT" },
    pinterest: { "549": "Abc Pins" },
    reddit: { a2_abc: "Abc Reddit" },
  })
})

test("account names: a platform list reads only those tables", async () => {
  const sqls: string[] = []
  await readAccountNames(async (sql) => (sqls.push(sql), []), ["google_ads", "microsoft_ads"])
  assert.equal(sqls.length, 2)
  assert.ok(sqls[0].includes("GOOGLE_ADS.ACCOUNT_HISTORY") && sqls[1].includes("BINGADS.ACCOUNT_HISTORY"))
})
