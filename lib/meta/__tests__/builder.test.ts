import assert from "node:assert/strict"
import { test } from "node:test"

import {
  ASSEMBLED_DEFAULTS,
  buildNames,
  bulkSheetCsv,
  checkBuild,
  fyQuarter,
  parseBuildSpec,
  parseMetaSettings,
  planDrift,
  seedSpec,
  type BuildSpec,
  type PlanMetaLine,
} from "../builder"

const globals = { client: "krusty_krab", campaign: "patty_launch" }
const lines: PlanMetaLine[] = [
  { lineItemId: "krusty012sm1", platformCode: "fbig", targeting: "prospecting", netMediaCents: 1_200_000, start: "2027-01-01", end: "2027-01-31" },
  { lineItemId: "krusty012sm2", platformCode: "fbig", targeting: "retargeting", netMediaCents: 400_000, start: "2027-01-01", end: "2027-01-31" },
]
const ad = {
  key: "a1", adType: "image", content: "hero", date: "161226", primaryText: "Try the Krabby Patty", headline: "New patty",
  description: "", cta: "LEARN_MORE", url: "https://krusty.example/", adSetKeys: [] as string[],
}

function built(): BuildSpec {
  const spec = seedSpec(lines)
  spec.ads.push({ ...ad, adSetKeys: spec.adSets.map((s) => s.key) })
  return spec
}

test("fyQuarter follows the July financial year", () => {
  assert.equal(fyQuarter("2027-01-15"), "fy27q3")
  assert.equal(fyQuarter("2026-07-01"), "fy27q1")
  assert.equal(fyQuarter("2026-06-30"), "fy26q4")
})

test("seed makes one campaign per platform code and one ad set per line, at the line's media", () => {
  const spec = seedSpec(lines)
  assert.equal(spec.campaigns.length, 1)
  assert.deepEqual(spec.adSets.map((s) => [s.lineItemId, s.budgetCents]), [["krusty012sm1", 1_200_000], ["krusty012sm2", 400_000]])
})

test("names come from the naming rules and ad sets end in their line id", () => {
  const spec = built()
  const names = buildNames(spec, globals, lines)
  assert.deepEqual(names.errors, {})
  assert.match(names.campaigns[spec.campaigns[0]!.key]!, /^fbig-krusty_krab-patty_launch-fy27q3-awareness$/)
  assert.match(names.adSets[spec.adSets[0]!.key]!, /-au-prospecting-krusty012sm1$/)
  assert.equal(names.ads.a1, "image-hero-161226")
})

test("a clean build has no errors; one line split across two campaigns is fine within budget (Q305)", () => {
  const spec = built()
  const second = { key: "c2", platformCode: "fbig", objective: "traffic", timing: "fy27q3", custom: "" }
  spec.campaigns.push(second)
  spec.adSets[0]!.budgetCents = 800_000
  spec.adSets.push({ ...spec.adSets[0]!, key: "s9", campaignKey: "c2", budgetCents: 400_000 })
  spec.ads[0]!.adSetKeys.push("s9")
  const issues = checkBuild(spec, lines, buildNames(spec, globals, lines))
  assert.deepEqual(issues, [])
})

test("checks catch the problems that matter", () => {
  const spec = built()
  spec.adSets[0]!.budgetCents = 1_300_000 // over the line
  spec.adSets[1]!.settings = { advantageAudience: true } // no reason
  spec.adSets[1]!.end = "2027-02-10" // outside the line
  spec.ads[0]!.url = "krusty.example"
  spec.ads[0]!.headline = "x".repeat(41)
  spec.ads.push({ ...ad, key: "a2", primaryText: "", adSetKeys: [] })
  const issues = checkBuild(spec, lines, buildNames(spec, globals, lines))
  const has = (level: string, re: RegExp) => issues.some((i) => i.level === level && re.test(i.message))
  assert.ok(has("warning", /more than the line's planned media/))
  assert.ok(has("error", /reason for changing Assembled defaults/))
  assert.ok(has("warning", /outside the plan line/))
  assert.ok(has("error", /full https/))
  assert.ok(has("warning", /Headline is over 40/))
  assert.ok(has("error", /Primary text is empty/))
  assert.ok(has("error", /Tick at least one ad set/))
})

test("plan drift flags ad sets whose line moved or went, never changes them", () => {
  const spec = built()
  const moved = [{ ...lines[0]!, end: "2027-01-20" }]
  const drift = planDrift(spec, moved)
  assert.equal(drift.length, 2)
  assert.match(drift[0]!.message, /now runs 2027-01-01 to 2027-01-20/)
  assert.match(drift[1]!.message, /no longer on the published plan/)
  assert.equal(spec.adSets[0]!.end, "2027-01-31")
})

test("bulk sheet: one paused row per ad per ad set, cells escaped, ad set settings win over the profile", () => {
  const spec = built()
  spec.ads[0]!.primaryText = 'Say "hi", then eat'
  spec.adSets[1]!.settings = { urlTags: "utm_source=meta" }
  const csv = bulkSheetCsv(spec, buildNames(spec, globals, lines), ASSEMBLED_DEFAULTS)
  const rows = csv.trim().split("\r\n")
  assert.equal(rows.length, 3)
  assert.match(rows[0]!, /^Campaign Name,Campaign Status/)
  assert.match(rows[1]!, /,PAUSED,/)
  assert.match(rows[1]!, /"Say ""hi"", then eat"/)
  assert.match(rows[1]!, /,12000\.00,/)
  assert.match(rows[2]!, /utm_source=meta$/)
})

test("parse refuses wrong shapes, unknown settings and bad values at the trust boundary", () => {
  const spec = built()
  assert.ok(parseBuildSpec(JSON.parse(JSON.stringify(spec))))
  assert.equal(parseBuildSpec({ campaigns: [] }), null)
  assert.equal(parseBuildSpec({ ...spec, adSets: [{ ...spec.adSets[0]!, budgetCents: -1 }] }), null)
  assert.equal(parseBuildSpec({ ...spec, adSets: [{ ...spec.adSets[0]!, settings: { hack: 1 } }] }), null)
  assert.equal(parseBuildSpec({ ...spec, adSets: [{ ...spec.adSets[0]!, settings: { attribution: "28d" } }] }), null)
  assert.deepEqual(parseMetaSettings(ASSEMBLED_DEFAULTS), ASSEMBLED_DEFAULTS)
  assert.equal(parseMetaSettings({ ...ASSEMBLED_DEFAULTS, placements: ["everywhere"] }), null)
})

test("formula-looking text is an error, and a republished plan is flagged", () => {
  const spec = built()
  spec.ads[0]!.headline = "=HYPERLINK(1)"
  const issues = checkBuild(spec, lines, buildNames(spec, globals, lines))
  assert.ok(issues.some((i) => i.level === "error" && /formula/.test(i.message)))
  assert.match(planDrift(built(), lines, 2, 3)[0]!.message, /saved against version 2; version 3 is now published/)
  assert.equal(parseMetaSettings({ ...ASSEMBLED_DEFAULTS, urlTags: "=cmd" }), null)
})

test("parse stores known fields only and refuses duplicates, bad dates, CTAs and null rows", () => {
  const spec = built()
  const withJunk = JSON.parse(JSON.stringify(spec))
  withJunk.ads[0].evil = "x"
  withJunk.adSets[0].settings = { advantageAudience: true }
  const parsed = parseBuildSpec(withJunk)!
  assert.equal("evil" in parsed.ads[0]!, false)
  assert.deepEqual(parsed.adSets[0]!.settings, { advantageAudience: true })
  assert.equal(parseBuildSpec({ ...spec, ads: [spec.ads[0], spec.ads[0]] }), null)
  assert.equal(parseBuildSpec({ ...spec, adSets: [{ ...spec.adSets[0]!, start: "tomorrow" }] }), null)
  assert.equal(parseBuildSpec({ ...spec, ads: [{ ...spec.ads[0]!, cta: "=X" }] }), null)
  assert.equal(parseBuildSpec({ ...spec, ads: [null] }), null)
  assert.equal(parseBuildSpec({ ...spec, adSets: [{ ...spec.adSets[0]!, settings: { constructor: 1 } }] }), null)
})
