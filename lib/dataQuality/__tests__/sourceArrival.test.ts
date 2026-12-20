import assert from "node:assert/strict"
import test from "node:test"

import { arrivalState, dayCell, SOURCES, sourceKeyOf } from "../sourceArrival"
import { DAILY_SQL, foldArrival, SYNC_SQL } from "../sourceArrival.server"

const fivetran = SOURCES.find((s) => s.key === "reddit")!
const file = SOURCES.find((s) => s.key === "channel_factory")!
// Tuesday 15 Dec 2026, Melbourne.
const at = (hour: number, minute = 0, weekday = 2) => ({ ymd: "2026-12-15", hour, minute, weekday })

test("quiet source: synced with nothing live is never missing (Luke: Reddit quiet for 13 days)", () => {
  assert.equal(arrivalState(fivetran, { syncedAt: "2026-12-15 06:10", liveLines: 0 }, 0, 12, at(9)), "quiet")
  // No sync seen either, but nothing live: still quiet, so no notice and no email.
  assert.equal(arrivalState(fivetran, { syncedAt: "2026-12-02 06:10", liveLines: 0 }, 0, 12, at(11)), "quiet")
})

test("missing only past the deadline (expected + 1 hour, Q457) with live lines", () => {
  const read = { syncedAt: "2026-12-14 06:10", liveLines: 3 }
  assert.equal(arrivalState(fivetran, read, 0, 12, at(7, 0)), "waiting")
  assert.equal(arrivalState(fivetran, read, 0, 12, at(7, 1)), "missing")
})

test("synced today: on time, late, partial, no delivery", () => {
  assert.equal(arrivalState(fivetran, { syncedAt: "2026-12-15 06:40", liveLines: 3 }, 12, 12, at(9)), "on_time")
  // A schema stamp is the newest change, so a later second sync is not late (until the daily record, phase 2).
  assert.equal(arrivalState(fivetran, { syncedAt: "2026-12-15 12:30", liveLines: 3 }, 12, 12, at(13)), "on_time")
  // The daily record's first sync decides late for Fivetran.
  assert.equal(arrivalState(fivetran, { syncedAt: "2026-12-15 12:30", firstSyncedAt: "2026-12-15 07:20", liveLines: 3 }, 12, 12, at(13)), "late")
  assert.equal(arrivalState(fivetran, { syncedAt: "2026-12-15 12:30", firstSyncedAt: "2026-12-15 06:20", liveLines: 3 }, 12, 12, at(13)), "on_time")
  // A file's stamp is the first loaded file today: after 11:00 is late.
  assert.equal(arrivalState(file, { syncedAt: "2026-12-15 11:30", liveLines: 3 }, 3, 3, at(12)), "late")
  assert.equal(arrivalState(fivetran, { syncedAt: "2026-12-15 06:40", liveLines: 3 }, 5, 12, at(9)), "partial")
  assert.equal(arrivalState(fivetran, { syncedAt: "2026-12-15 06:40", liveLines: 3 }, 0, 12, at(9)), "no_rows")
})

test("Vistar files are not expected at the weekend; Channel Factory's are (they land daily); both due at 10am", () => {
  const read = { syncedAt: null, liveLines: 2 }
  assert.equal(arrivalState(SOURCES.find((s) => s.key === "vistar")!, read, 0, 3, at(12, 0, 6)), "not_expected")
  assert.equal(arrivalState(file, read, 0, 3, at(12, 0, 6)), "missing")
  assert.equal(arrivalState(file, read, 0, 3, at(10, 59)), "waiting")
  assert.equal(arrivalState(file, read, 0, 3, at(11, 1)), "missing")
})

test("sourceKeyOf splits programmatic channels by platform key shape", () => {
  assert.equal(sourceKeyOf("Programmatic - Display", "0123456789abcdef0123456789abcdef"), "dv360")
  assert.equal(sourceKeyOf("Programmatic - Video", "0123456789ABCDEF0123456789ABCDEF"), "dv360")
  assert.equal(sourceKeyOf("Programmatic - Display", "45678123"), "taboola")
  assert.equal(sourceKeyOf("Programmatic - Video", "trwico002_anything goes_rwico002pv1"), "channel_factory")
  assert.equal(sourceKeyOf("PMax - Google Ads", "1"), "google_ads")
  assert.equal(sourceKeyOf("Ad Serving - CM360", "1"), "cm360")
  assert.equal(sourceKeyOf("Something else", "1"), null)
})

test("dayCell", () => {
  assert.equal(dayCell(0, 10), "none")
  assert.equal(dayCell(4, 10), "partial")
  assert.equal(dayCell(9, 10), "delivered")
})

test("foldArrival takes the newest stamp from rows, schema and files", () => {
  const out = foldArrival(
    [
      { KIND: "day", SRC: "reddit", D: "2026-12-14", N: 3, MATCHED: 2, IM: 10, SP: 1.5 },
      { KIND: "day", SRC: "reddit", D: "2026-12-13", N: 4, MATCHED: 4, IM: 10, SP: 1.5 },
      { KIND: "live", SRC: "reddit", D: null, N: 2 },
      { KIND: "day", SRC: "nope", D: "2026-12-14", N: 1 },
    ],
    [
      { KIND: "row", SRC: "reddit", T: "2026-12-02 06:30" },
      { KIND: "schema", SRC: "REDDIT_ADS", T: "2026-12-15 06:05" },
      { KIND: "file", SRC: "channel-factory", T: "2026-12-15 09:31", NAME: "Report.xlsx", STATUS: "loaded" },
    ],
  )
  assert.equal(out.length, SOURCES.length)
  const reddit = out.find((s) => s.key === "reddit")!
  assert.deepEqual(reddit.days.map((d) => d.date), ["2026-12-13", "2026-12-14"])
  assert.equal(reddit.liveLines, 2)
  assert.equal(reddit.syncedAt, "2026-12-15 06:05")
  const cf = out.find((s) => s.key === "channel_factory")!
  assert.deepEqual(cf.lastFile, { name: "Report.xlsx", status: "loaded" })
  assert.equal(cf.syncedAt, "2026-12-15 09:31")
})

test("the reads are SELECT only", () => {
  for (const q of [DAILY_SQL, SYNC_SQL]) assert.doesNotMatch(q, /\b(INSERT|UPDATE|DELETE|MERGE|CREATE|DROP|ALTER)\b/i)
})

test("Pinterest is due 07:00 (Q470: it syncs about 07:07), other Fivetran sources 06:00", () => {
  assert.equal(SOURCES.find((s) => s.key === "pinterest")!.expectedMinutes, 7 * 60)
  assert.equal(SOURCES.find((s) => s.key === "meta")!.expectedMinutes, 6 * 60)
})

test("the daily read takes the ignored names as its one bind and counts them, and rows with no delivery, as matched (C-690)", () => {
  assert.equal(DAILY_SQL.split("?").length - 1, 1)
  // Connected clients' account columns stay out of the Sources read.
  assert.doesNotMatch(DAILY_SQL, /\b(ACCT|EID|CN)\b|ENTITY_ID|CAMPAIGN_NAME/)
  assert.match(DAILY_SQL, /LEFT JOIN ignored i ON i\.K = f\.CHANNEL \|\| '\|' \|\| TRIM\(CAST\(f\.PLATFORM_LINE_ITEM_ID AS VARCHAR\)\)/)
  assert.match(DAILY_SQL, /COUNT_IF\(p\.id IS NOT NULL OR a\.IGN OR \(a\.IM = 0 AND a\.SP = 0\)\) AS MATCHED/)
})

test("the zone name is filled in, never sent as a placeholder", () => {
  for (const q of [DAILY_SQL, SYNC_SQL]) assert.doesNotMatch(q, /\$\{/)
  assert.match(SYNC_SQL, /CONVERT_TIMEZONE\('Australia\/Melbourne', MAX\(LAST_ALTERED\)\)/)
})
