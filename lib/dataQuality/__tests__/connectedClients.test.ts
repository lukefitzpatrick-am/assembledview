/** Data quality > Connected clients (Luke 16 Dec): plan line sources, the shaping and the SQL basics. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  connectedReadsFromRows,
  freshFrom,
  metaAdSetIds,
  shapeConnected,
  sourceForPlanLine,
  type ConnectedRead,
  type LivePlanLine,
} from "../connectedClients"
import { CONNECTED_SQL, META_ACCOUNTS_SQL } from "../connectedClients.server"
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

const read = (r: Partial<ConnectedRead>): ConnectedRead => ({ src: "google_ads", account: null, mba: null, lastDay: "2026-12-15", rows: 1, spend: 1, ...r })

test("shapeConnected groups by client, names accounts and puts delivery on no plan last", () => {
  const out = shapeConnected({
    reads: [
      read({ account: "2503623959", mba: "boss007", rows: 10, spend: 5.5 }),
      read({ account: "2503623959", mba: "boss008", lastDay: "2026-12-10", rows: 2, spend: 1.25 }),
      read({ account: "111", mba: null, rows: 3 }),
      read({ account: "222", mba: "they001", lastDay: "2026-12-12" }),
      read({ src: "vistar", mba: null, lastDay: "2026-12-11", rows: 4 }),
      read({ src: "vistar", mba: null, lastDay: "2026-12-09", rows: 1 }),
    ],
    liveLines: [],
    clientNames: { boss007: "Boss Engineering", boss008: "Boss Engineering", they001: "The Y" },
    accountNames: { google_ads: { "2503623959": "Boss AU" }, meta: {} },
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
    reads: [read({ src: "meta", account: "act1", mba: "they002" })],
    liveLines: [
      live("meta", "they001", "The Y", "they001sm1"),
      live("meta", "boss007", "Boss Engineering", "boss007sm1"),
      live("meta", "boss007", "Boss Engineering", "boss007sm2"),
      live("meta", "boss009", "Boss Engineering", "boss009sm1"),
      live("tiktok", "nobody1", null, "nobody1st1"),
    ],
    clientNames: { they002: "The Y" },
    accountNames: { google_ads: {}, meta: { act1: "The Y AU" } },
    todayYmd: "2026-12-16",
  })
  const meta = out.find((s) => s.key === "meta")!
  // The Y has delivery on another of its plans: not listed.
  assert.deepEqual(meta.notComing, [{ clientName: "Boss Engineering", mbas: ["boss007", "boss009"], lines: 3 }])
  assert.deepEqual(meta.rows[0]!.accounts, [{ id: "act1", name: "The Y AU" }])
  assert.deepEqual(out.find((s) => s.key === "tiktok")!.notComing, [{ clientName: null, mbas: ["nobody1"], lines: 1 }])
})

test("connectedReadsFromRows turns Meta ad sets into ad accounts, none when the lookup failed", () => {
  const rows = [
    { SRC: "meta", ACCT: null, PID: "9001", MBA: "THEY001", LAST_DAY: "2026-12-15", N: 3, SP: 2 },
    { SRC: "google_ads", ACCT: "2503623959", PID: null, MBA: null, LAST_DAY: "2026-12-14", N: 1, SP: 0 },
    { SRC: null, LAST_DAY: "2026-12-14" },
  ]
  assert.deepEqual(metaAdSetIds(rows), ["9001"])
  const ok = connectedReadsFromRows(rows, new Map([["9001", "555"]]))
  assert.deepEqual(ok, [
    { src: "meta", account: "555", mba: "they001", lastDay: "2026-12-15", rows: 3, spend: 2 },
    { src: "google_ads", account: "2503623959", mba: null, lastDay: "2026-12-14", rows: 1, spend: 0 },
  ])
  assert.equal(connectedReadsFromRows(rows, null)[0]!.account, null)
})

test("the connected read: SELECT only, one bind, ignored names out, no new raw schema", () => {
  for (const q of [CONNECTED_SQL, META_ACCOUNTS_SQL]) assert.doesNotMatch(q, /\b(INSERT|UPDATE|DELETE|MERGE|CREATE|DROP|ALTER)\b/i)
  assert.equal(CONNECTED_SQL.split("?").length - 1, 1)
  assert.equal(META_ACCOUNTS_SQL.split("?").length - 1, 1)
  assert.match(CONNECTED_SQL, /WHERE NOT a\.IGN/)
  assert.match(CONNECTED_SQL, /CUSTOMER_ID/)
  // Meta's ad account comes from its own query, so a Fivetran schema change never takes the page down.
  assert.doesNotMatch(CONNECTED_SQL, /FACEBOOK_ADS|GOOGLE_ADS\.|AD_SET_HISTORY/)
  assert.match(META_ACCOUNTS_SQL, /FACEBOOK_ADS\.AD_SET_HISTORY/)
})
