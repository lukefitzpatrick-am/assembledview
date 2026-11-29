import assert from "node:assert/strict"
import { describe, it } from "node:test"

import {
  lineIdShapeInName,
  lineIdTokensInName,
  mbaTokensInText,
  parseLineId,
  publishedLineIdInName,
} from "../lineIdInName"

// Every live clients.mbaidentifier shape (Supabase, read only, 29 Nov 2026), test rows aside.
const LIVE_IDENTIFIERS = [
  "dor", "sml", "boss", "golf", "hema", "rmit", "they", "bicau", "bowel", "eands", "hartm", "jayco",
  "legal", "malay", "myhab", "noelj", "qatar", "sinch", "buxton", "candel", "cuheal", "glenda", "gogolf",
  "humfor", "letsgo", "m1traf", "oligrv", "pgaaus", "sthaus", "strmea", "trwico", "challen", "curatif",
  "iwd2026", "locshed", "penfold", "mitchwin", "000", "assembled", "supabase",
]

describe("parseLineId reads every live MBA shape whole", () => {
  for (const ident of LIVE_IDENTIFIERS) {
    if (!/^[a-z]/.test(ident)) continue // "000" cannot start an id (the MBA starts with a letter)
    for (const [code, num] of [["pv", 1], ["sm", 12], ["prod", 3], ["ml", 2]] as const) {
      const id = `${ident}020${code}${num}`
      it(id, () => assert.deepEqual(parseLineId(id.toUpperCase()), { mba: `${ident}020`, code, num }))
    }
  }

  it("keeps old-style ids", () => {
    assert.deepEqual(parseLineId("BICAU002PV1"), { mba: "bicau002", code: "pv", num: 1 })
  })
  it("reads a no-code legacy id", () => {
    assert.deepEqual(parseLineId("hartm0011"), { mba: "hartm001", code: null, num: 1 })
  })
  it("does not read a bare MBA with digits as a no-code id", () => {
    assert.equal(parseLineId("iwd2026001"), null)
    assert.equal(parseLineId("pgaaus015"), null)
  })
  it("rejects ids that start with a digit, and empty input", () => {
    assert.equal(parseLineId("001001se1"), null)
    assert.equal(parseLineId(""), null)
    assert.equal(parseLineId(null), null)
  })
})

describe("publishedLineIdInName finds the id wherever it sits", () => {
  const published = new Set([
    "penfold020pv1", "challen005pv1", "curatif004sm3", "locshed001ra1", "mitchwin001pd2",
    "m1traf001ra4", "iwd2026001pd1", "boss010dd1", "golf001pd1", "gogolf001pd1",
  ])
  const cases: Array<[string, string | null]> = [
    // end, the house style
    ["penfold-vintage_release-video-wine_lovers-penfold020pv1", "penfold020pv1"],
    // start and middle
    ["PENFOLD020PV1 - vintage release", "penfold020pv1"],
    ["challen-spring-CHALLEN005PV1-ctv_metro", "challen005pv1"],
    // Meta duplicate suffix and other edits after the id
    ["fbig-curatif-launch-fy27q2-leads-nsw-lal-curatif004sm3 - Copy", "curatif004sm3"],
    ["mitchwin-display-mitchwin001pd2-v2", "mitchwin001pd2"],
    // digits in the identifier
    ["m1traf_radio_m1traf001ra4", "m1traf001ra4"],
    ["iwd2026-display-iwd2026001pd1", "iwd2026001pd1"],
    // case
    ["Boss_Engineering-Summer-BOSS010DD1", "boss010dd1"],
    // near miss: golf001pd1 sits inside gogolf001pd1, which must not match golf
    ["gogolf-search-gogolf001pd1", "gogolf001pd1"],
    ["xgolf001pd1-display", null],
    // letters glued on after the id, no separator (the old rule read these)
    ["display-boss010dd1v2", "boss010dd1"],
    ["boss010dd1copy", "boss010dd1"],
    // glued on before the id is a different token, and more digits is a different id
    ["jan26boss010dd1", null],
    ["boss010dd12", null],
    // two different published ids: ambiguous, stays unmatched
    ["golf001pd1-and-gogolf001pd1", null],
    // the same id twice is one hit
    ["boss010dd1-boss010dd1", "boss010dd1"],
    // the old misread form is not published
    ["enfold020pv1", null],
    // no id at all
    ["molicare-annual_plan-display-men_inco", null],
    ["", null],
  ]
  for (const [name, want] of cases) {
    it(JSON.stringify(name), () => assert.equal(publishedLineIdInName(name, published), want))
  }
})

describe("shape helpers", () => {
  it("lists every coded token and picks the last for the shape", () => {
    assert.deepEqual(lineIdTokensInName("penfold020pv1-boss010dd1 - copy"), ["penfold020pv1", "boss010dd1"])
    assert.equal(lineIdShapeInName("penfold020pv1-boss010dd1"), "boss010dd1")
    assert.equal(lineIdShapeInName("molicare-annual_performance-skin-display-jan26-hartm001PD2"), "hartm001pd2")
    assert.equal(lineIdShapeInName("molicare-display"), null)
  })
  it("never cuts the first letters off a long MBA", () => {
    assert.equal(lineIdShapeInName("penfold-video-penfold020pv1"), "penfold020pv1")
  })
  it("finds MBA tokens of any length", () => {
    assert.deepEqual(mbaTokensInText("PENFOLD020 vintage | penfold020pv1 and mitchwin001"), ["penfold020", "mitchwin001"])
    assert.deepEqual(mbaTokensInText("iwd2026001-display"), ["iwd2026001"])
    assert.deepEqual(mbaTokensInText("PGAAUS015_Players | pgaaus015 and HARTM001x"), ["pgaaus015", "hartm001"])
  })
})
