/** Data quality > Connected clients (Luke 16 Dec): plan line sources, the shaping and the SQL basics. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  ASSIGN_PLATFORM,
  connectedReadsFromRows,
  freshFrom,
  entityIdsBySource,
  shapeConnected,
  sourceForPlanLine,
  type ConnectedRead,
  type LivePlanLine,
} from "../connectedClients"
import { CONNECTED_SQL, ENTITY_LOOKUP_SQL, readAssignedAccounts, readEntityAccounts } from "../connectedClients.server"
import { SOURCES } from "../sourceArrival"

test("sourceForPlanLine maps the live platform values, and leaves the rest out", () => {
  assert.equal(sourceForPlanLine("search", "Google Ads - AM", null), "google_ads")
  assert.equal(sourceForPlanLine("search", "Bing - AM", null), "microsoft_ads")
  assert.equal(sourceForPlanLine("search", "Microsoft Advertising", null), "microsoft_ads")
  assert.equal(sourceForPlanLine("social", "Meta", null), "meta")
  assert.equal(sourceForPlanLine("social", "Instagram", null), "meta")
  assert.equal(sourceForPlanLine("social", "TikTok", null), "tiktok")
  assert.equal(sourceForPlanLine("social", "pinterest", null), "pinterest")
  assert.equal(sourceForPlanLine("social", "Reddit", null), "reddit")
  assert.equal(sourceForPlanLine("social", "LinkedIn", null), null)
  assert.equal(sourceForPlanLine("social", "Double Verify", null), null)
  assert.equal(sourceForPlanLine("prog_display", "DV360", null), "dv360")
  assert.equal(sourceForPlanLine("prog_display", "Taboola", null), "taboola")
  assert.equal(sourceForPlanLine("prog_video", "YouTube - DV360", null), "dv360")
  assert.equal(sourceForPlanLine("prog_video", "Channel Factory", null), "channel_factory")
  assert.equal(sourceForPlanLine("prog_ooh", "Vistar", null), "vistar")
  assert.equal(sourceForPlanLine("prog_ooh", "Broadsign", null), null)
  assert.equal(sourceForPlanLine("digi_video", "CM360", "Channel Factory"), "channel_factory")
  assert.equal(sourceForPlanLine("digi_display", "CM360", "News Corp"), null)
  assert.equal(sourceForPlanLine("television", "Google", null), null)
  assert.equal(sourceForPlanLine(null, null, null), null)
})

test("freshFrom: yesterday, or the last weekday for weekday-only sources", () => {
  const vistar = SOURCES.find((s) => s.key === "vistar")!
  const meta = SOURCES.find((s) => s.key === "meta")!
  // Monday 14 Dec 2026: yesterday is Sunday.
  assert.equal(freshFrom(meta, "2026-12-14"), "2026-12-13")
  assert.equal(freshFrom(vistar, "2026-12-14"), "2026-12-11")
  assert.equal(freshFrom(vistar, "2026-12-16"), "2026-12-15")
})

const read = (r: Partial<ConnectedRead>): ConnectedRead => ({ src: "google_ads", accountId: null, accountName: null, mba: null, lastDay: "2026-12-15", rows: 1, spend: 1, ...r })

test("shapeConnected groups by client, names accounts and puts delivery on no plan last", () => {
  const out = shapeConnected({
    reads: [
      read({ accountId: "2503623959", mba: "boss007", rows: 10, spend: 5.5 }),
      read({ accountId: "2503623959", mba: "boss008", lastDay: "2026-12-10", rows: 2, spend: 1.25 }),
      read({ accountId: "111", mba: null, rows: 3 }),
      read({ accountId: "222", mba: "they001", lastDay: "2026-12-12" }),
      read({ src: "vistar", mba: null, lastDay: "2026-12-11", rows: 4 }),
      read({ src: "vistar", mba: null, lastDay: "2026-12-09", rows: 1 }),
    ],
    liveLines: [],
    clientNames: { boss007: "Boss Engineering", boss008: "Boss Engineering", they001: "The Y" },
    accountNames: { google_ads: { "2503623959": "Boss AU" } },
    todayYmd: "2026-12-16",
  })
  assert.deepEqual(out.map((s) => s.key), SOURCES.map((s) => s.key))
  const google = out.find((s) => s.key === "google_ads")!
  assert.equal(google.via, "Fivetran")
  assert.deepEqual(google.rows.map((r) => r.clientName), ["Boss Engineering", "The Y", null])
  assert.deepEqual(google.rows[0], {
    clientName: "Boss Engineering", mbas: ["boss007", "boss008"], accounts: [{ id: "2503623959", name: "Boss AU" }],
    lastDay: "2026-12-15", rows: 12, spend: 6.75, fresh: true,
  })
  assert.equal(google.rows[1]!.fresh, false)
  assert.deepEqual(google.rows[2]!.mbas, [])
  assert.deepEqual(google.rows[2]!.accounts, [{ id: "111", name: null }])
  // No account: one row for the source. Wednesday 16 Dec: Vistar is due through Tuesday, so 11 Dec is late.
  const vistar = out.find((s) => s.key === "vistar")!
  assert.equal(vistar.via, "Email file")
  assert.equal(vistar.rows.length, 1)
  assert.equal(vistar.rows[0]!.rows, 5)
  assert.equal(vistar.rows[0]!.lastDay, "2026-12-11")
  assert.equal(vistar.rows[0]!.fresh, false)
})

test("a client with a live line and no delivery from that source is listed, once, with its line count", () => {
  const live = (source: LivePlanLine["source"], mba: string, clientName: string | null, lineItemId: string): LivePlanLine => ({ source, mba, clientName, lineItemId })
  const out = shapeConnected({
    reads: [read({ src: "meta", accountId: "act1", mba: "they002" })],
    liveLines: [
      live("meta", "they001", "The Y", "they001sm1"),
      live("meta", "boss007", "Boss Engineering", "boss007sm1"),
      live("meta", "boss007", "Boss Engineering", "boss007sm2"),
      live("meta", "boss009", "Boss Engineering", "boss009sm1"),
      live("tiktok", "nobody1", null, "nobody1st1"),
    ],
    clientNames: { they002: "The Y" },
    accountNames: { meta: { act1: "The Y AU" } },
    todayYmd: "2026-12-16",
  })
  const meta = out.find((s) => s.key === "meta")!
  // The Y has delivery on another of its plans: not listed.
  assert.deepEqual(meta.notComing, [{ clientName: "Boss Engineering", mbas: ["boss007", "boss009"], lines: 3, arriving: [] }])
  assert.deepEqual(meta.rows[0]!.accounts, [{ id: "act1", name: "The Y AU" }])
  assert.deepEqual(out.find((s) => s.key === "tiktok")!.notComing, [{ clientName: null, mbas: ["nobody1"], lines: 1, arriving: [] }])
})

test("an assigned account's unmatched rows carry its client, and that client's gap says its data is arriving", () => {
  const out = shapeConnected({
    reads: [
      read({ src: "google_ads", accountId: "3390941707", mba: null }),
      read({ src: "google_ads", accountId: "9579185242", mba: null }),
      read({ src: "dv360", accountId: null, accountName: "PGA Australia AU", mba: null }),
    ],
    liveLines: [{ source: "google_ads", mba: "pgaaus014", clientName: "PGA Australia", lineItemId: "pgaaus014sg1" }],
    clientNames: {},
    accountNames: { google_ads: { "3390941707": "PGA Australia" } },
    assigned: {
      google_ads: { "3390941707": { id: 7, clientId: 41, clientName: "PGA Australia" } },
      dv360: { "pga australia au": { id: 8, clientId: 41, clientName: "PGA Australia" } },
    },
    todayYmd: "2026-12-21",
  })
  const google = out.find((s) => s.key === "google_ads")!
  const pga = google.rows.find((r) => r.accounts[0]!.id === "3390941707")!
  assert.equal(pga.clientName, "PGA Australia")
  assert.deepEqual(pga.assigned, { id: 7, clientId: 41, clientName: "PGA Australia" })
  assert.deepEqual(pga.mbas, [])
  const other = google.rows.find((r) => r.accounts[0]!.id === "9579185242")!
  assert.equal(other.clientName, null)
  assert.equal(other.assigned, undefined)
  // Still a gap: nothing is on the plan line yet, but the note names the account.
  assert.deepEqual(google.notComing, [{ clientName: "PGA Australia", mbas: ["pgaaus014"], lines: 1, arriving: ["PGA Australia"] }])
  // DV360 matches its advertiser name in any case.
  assert.equal(out.find((s) => s.key === "dv360")!.rows[0]!.assigned?.id, 8)
  // A source with no Platform accounts platform is never assigned.
  assert.equal(ASSIGN_PLATFORM.taboola, undefined)
})

test("shapeConnected: every source's account by name beside its id; advertisers by name only; no name keeps the id", () => {
  const out = shapeConnected({
    reads: [
      read({ src: "microsoft_ads", accountId: "180001", mba: "boss007" }),
      read({ src: "tiktok", accountId: "7001", mba: "boss007" }),
      read({ src: "tiktok", accountId: "7002", mba: "boss007" }),
      read({ src: "pinterest", accountId: "549", mba: null }),
      read({ src: "reddit", accountId: "t2_abc", mba: "boss007" }),
      read({ src: "dv360", accountName: "Boss Engineering AU", mba: "boss007" }),
      read({ src: "dv360", accountName: "boss engineering au", mba: "boss007" }),
      read({ src: "cm360", accountName: "Boss (CM)", mba: null }),
      read({ src: "cm360", accountName: "Other (CM)", mba: null }),
    ],
    liveLines: [],
    clientNames: { boss007: "Boss Engineering" },
    accountNames: { microsoft_ads: { "180001": "Boss Bing" }, tiktok: { "7001": "Boss TT" }, pinterest: { "549": "Boss Pins" }, reddit: { t2_abc: "Boss Reddit" } },
    todayYmd: "2026-12-16",
  })
  const accounts = (key: string) => out.find((s) => s.key === key)!.rows.map((r) => r.accounts)
  assert.deepEqual(accounts("microsoft_ads"), [[{ id: "180001", name: "Boss Bing" }]])
  // Sorted by name, then id when there is no name.
  assert.deepEqual(accounts("tiktok"), [[{ id: "7002", name: null }, { id: "7001", name: "Boss TT" }]])
  assert.deepEqual(accounts("pinterest"), [[{ id: "549", name: "Boss Pins" }]])
  assert.deepEqual(accounts("reddit"), [[{ id: "t2_abc", name: "Boss Reddit" }]])
  // DV360 advertiser by name, once whatever its case.
  assert.deepEqual(accounts("dv360"), [[{ id: null, name: "Boss Engineering AU" }]])
  // Not matched to a plan: one row per advertiser.
  assert.deepEqual(accounts("cm360"), [[{ id: null, name: "Boss (CM)" }], [{ id: null, name: "Other (CM)" }]])
})

test("connectedReadsFromRows: search by customer id, social by ad set or ad group, DV360 by campaign name, CM360 by placement", () => {
  const rows = [
    { SRC: "meta", ACCT: null, EID: "9001", MBA: "THEY001", LAST_DAY: "2026-12-15", N: 3, SP: 2 },
    { SRC: "google_ads", ACCT: "2503623959", EID: null, MBA: null, LAST_DAY: "2026-12-14", N: 1, SP: 0 },
    { SRC: "microsoft_ads", ACCT: "180001", EID: null, MBA: null, LAST_DAY: "2026-12-14", N: 1, SP: 0 },
    { SRC: "tiktok", ACCT: null, EID: "1700", MBA: null, LAST_DAY: "2026-12-14", N: 1, SP: 0 },
    { SRC: "pinterest", ACCT: null, EID: "2680", MBA: null, LAST_DAY: "2026-12-14", N: 1, SP: 0 },
    { SRC: "reddit", ACCT: null, EID: "T2_AG", MBA: null, LAST_DAY: "2026-12-14", N: 1, SP: 0 },
    { SRC: "dv360", ACCT: "Boss Engineering AU", EID: null, MBA: null, LAST_DAY: "2026-12-14", N: 1, SP: 0 },
    { SRC: "cm360", ACCT: null, EID: "boss007dd1_300x250", MBA: null, LAST_DAY: "2026-12-14", N: 1, SP: 0 },
    { SRC: "cm360", ACCT: null, EID: "manual placement", MBA: null, LAST_DAY: "2026-12-14", N: 1, SP: 0 },
    { SRC: "vistar", ACCT: null, EID: null, MBA: null, LAST_DAY: "2026-12-14", N: 1, SP: 0 },
    { SRC: null, LAST_DAY: "2026-12-14" },
  ]
  assert.deepEqual(entityIdsBySource(rows), {
    meta: ["9001"], tiktok: ["1700"], pinterest: ["2680"], reddit: ["t2_ag"], cm360: ["boss007dd1_300x250", "manual placement"],
  })
  const ok = connectedReadsFromRows(rows, {
    meta: new Map([["9001", "555"]]),
    tiktok: new Map([["1700", "7001"]]),
    pinterest: new Map([["2680", "549"]]),
    reddit: new Map([["t2_ag", "t2_acct"]]),
    cm360: new Map([["boss007dd1_300x250", "Boss (CM)"]]),
  })
  assert.deepEqual(ok[0], { src: "meta", accountId: "555", accountName: null, mba: "they001", lastDay: "2026-12-15", rows: 3, spend: 2 })
  assert.deepEqual(
    ok.map((r) => [r.src, r.accountId, r.accountName]),
    [
      ["meta", "555", null],
      ["google_ads", "2503623959", null],
      ["microsoft_ads", "180001", null],
      ["tiktok", "7001", null],
      ["pinterest", "549", null],
      ["reddit", "t2_acct", null],
      // DV360's campaign name is the advertiser name: no id, no lookup.
      ["dv360", null, "Boss Engineering AU"],
      ["cm360", null, "Boss (CM)"],
      // A manual CM360 row has no advertiser.
      ["cm360", null, null],
      ["vistar", null, null],
    ],
  )
  // A failed lookup (left out) only loses that source's accounts.
  const noMeta = connectedReadsFromRows(rows, { tiktok: new Map([["1700", "7001"]]) })
  assert.equal(noMeta[0]!.accountId, null)
  assert.equal(noMeta[3]!.accountId, "7001")
  assert.equal(noMeta[1]!.accountId, "2503623959")
})

test("the connected read: SELECT only, one bind, ignored names out, no new raw schema", () => {
  for (const q of [CONNECTED_SQL, ...Object.values(ENTITY_LOOKUP_SQL)]) assert.doesNotMatch(q, /\b(INSERT|UPDATE|DELETE|MERGE|CREATE|DROP|ALTER)\b/i)
  assert.equal(CONNECTED_SQL.split("?").length - 1, 1)
  assert.match(CONNECTED_SQL, /WHERE NOT a\.IGN/)
  assert.match(CONNECTED_SQL, /CUSTOMER_ID/)
  assert.match(CONNECTED_SQL, /IFF\(a\.SRC = 'dv360', a\.CN, a\.ACCT\) AS ACCT/)
  assert.match(CONNECTED_SQL, /f\.ENTITY_ID/)
  // The accounts come from their own queries, so a Fivetran schema change never takes the page down.
  assert.doesNotMatch(CONNECTED_SQL, /FACEBOOK_ADS|GOOGLE_ADS\.|AD_SET_HISTORY|TIKTOK_ADS|PINTEREST_ADS|REDDIT_ADS|CM_360_PACING/)
})

test("each account lookup: one bind of the ids through FLATTEN, its own table", () => {
  const tables = {
    meta: /ASSEMBLEDVIEW\.FACEBOOK_ADS\.AD_SET_HISTORY/,
    tiktok: /ASSEMBLEDVIEW\.TIKTOK_ADS\.ADGROUP_HISTORY/,
    pinterest: /ASSEMBLEDVIEW\.PINTEREST_ADS\.AD_GROUP_HISTORY/,
    reddit: /ASSEMBLEDVIEW\.REDDIT_ADS\.AD_GROUP\b/,
    cm360: /ASSEMBLEDVIEW\.DOUBLE_CLICK_CAMPAIGN_MANAGER\.CM_360_PACING/,
  } as const
  for (const [src, table] of Object.entries(tables) as [keyof typeof tables, RegExp][]) {
    const q = ENTITY_LOOKUP_SQL[src]
    assert.equal(q.split("?").length - 1, 1, src)
    assert.match(q, /FLATTEN\(input => PARSE_JSON\(\?\)\)/, src)
    assert.match(q, table, src)
    assert.match(q, /GROUP BY 1/, src)
  }
  for (const src of ["meta", "tiktok", "pinterest", "reddit"] as const) assert.match(ENTITY_LOOKUP_SQL[src], /MAX_BY\(\w+, _FIVETRAN_SYNCED\)/)
  assert.match(ENTITY_LOOKUP_SQL.meta, /MAX_BY\(ACCOUNT_ID,/)
  assert.match(ENTITY_LOOKUP_SQL.tiktok, /LOWER\(TRIM\(CAST\(ADGROUP_ID AS VARCHAR\)\)\)/)
  assert.match(ENTITY_LOOKUP_SQL.tiktok, /MAX_BY\(ADVERTISER_ID,/)
  assert.match(ENTITY_LOOKUP_SQL.pinterest, /MAX_BY\(AD_ACCOUNT_ID,/)
  assert.match(ENTITY_LOOKUP_SQL.cm360, /MAX_BY\(TRIM\(ADVERTISER\), DATE\)/)
  assert.match(ENTITY_LOOKUP_SQL.cm360, /DATEADD\(day, -60, CURRENT_DATE\(\)\)/)
})

test("readEntityAccounts: one read per source with ids, 10 s each; a failed one only loses that source", async () => {
  const calls: { sql: string; binds: unknown[]; timeoutMs: number }[] = []
  const errors: unknown[] = []
  const origError = console.error
  console.error = (...args: unknown[]) => void errors.push(args)
  try {
    const out = await readEntityAccounts({ meta: ["9001"], tiktok: ["1700"], pinterest: [], reddit: [], cm360: ["boss007dd1_300x250"] }, async (sql, binds, options) => {
      calls.push({ sql, binds, timeoutMs: options.timeoutMs })
      if (sql === ENTITY_LOOKUP_SQL.tiktok) throw new Error("not granted")
      if (sql === ENTITY_LOOKUP_SQL.cm360) return [{ EID: "BOSS007DD1_300x250", V: " Boss (CM) " }, { EID: "x", V: null }]
      return [{ EID: "9001", V: "555" }]
    })
    assert.equal(calls.length, 3)
    assert.ok(calls.every((c) => c.timeoutMs === 10_000))
    assert.deepEqual(calls[0]!.binds, [JSON.stringify(["9001"])])
    assert.deepEqual(out.meta, new Map([["9001", "555"]]))
    assert.equal(out.tiktok, undefined)
    assert.deepEqual(out.cm360, new Map([["boss007dd1_300x250", "Boss (CM)"]]))
    assert.equal(errors.length, 1)
  } finally {
    console.error = origError
  }
})

test("readAssignedAccounts: active rows by platform and lower case ref, with the client's name", async () => {
  let text = ""
  const out = await readAssignedAccounts({
    execute: (async (q: { queryChunks?: unknown[] }) => {
      text = JSON.stringify(q)
      return [
        { id: "7", client_id: "41", platform: "google_ads", account_ref: "3390941707", client_name: "PGA Australia" },
        { id: 8, client_id: 41, platform: "dv360", account_ref: " PGA Australia AU ", client_name: "PGA Australia" },
        { id: 9, client_id: 2, platform: "meta_ads", account_ref: "  ", client_name: "Blank" },
      ]
    }) as never,
  })
  assert.match(text, /WHERE a\.active/)
  assert.deepEqual(out, {
    google_ads: { "3390941707": { id: 7, clientId: 41, clientName: "PGA Australia" } },
    dv360: { "pga australia au": { id: 8, clientId: 41, clientName: "PGA Australia" } },
  })
})
