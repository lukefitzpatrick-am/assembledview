import assert from "node:assert/strict"
import test from "node:test"

import { planEditRows } from "../../../../app/mediaplans/_form/planEdits.js"
import { applyPlanEditOps, compactPlanLines, planEditFingerprint, setupFromRow, type PlanEditLine } from "../planEditOps.js"
import { usualLine } from "../usualSetup.server.js"

const searchLine = (): PlanEditLine => ({
  channel: "search",
  n: 1,
  label: "Google",
  buyType: "cpc",
  rate: "1.2",
  bursts: [{ start: "2026-01-01", end: "2026-01-31", cents: 1_000_000, src: 0 }],
})
const add = (extra: Record<string, unknown> = {}) =>
  ({ type: "add_line", channel: "socialMedia", startMonth: "2026-02", endMonth: "2026-02", cents: 1_000_000, includesFees: true, ...extra }) as never

test("add_line: a new line after the ones there, one whole-month burst a month, fees flag and set-up kept", () => {
  const r = applyPlanEditOps(
    [searchLine()],
    [
      add({ setup: { platform: "Meta", bid_strategy: "Reach" }, setupFrom: "abc012", buyType: "cpm", rate: 9.5 }),
      { type: "add_line", channel: "search", startMonth: "2026-02", endMonth: "2026-03", cents: 1_000_000, includesFees: true } as never,
    ],
  )
  assert.deepEqual(r.refusals, [])
  const social = r.changes.find((c) => c.channel === "socialMedia")!
  assert.equal(social.n, 1)
  assert.deepEqual(social.before.bursts, [])
  assert.deepEqual(social.after.bursts, [{ start: "2026-02-01", end: "2026-02-28", cents: 1_000_000, src: null }])
  // The bid strategy is stored as the form's own option value.
  assert.deepEqual(social.after.added, { includesFees: true, setup: { platform: "Meta", bid_strategy: "reach" }, setupFrom: "abc012" })
  assert.equal(social.after.buyType, "cpm")
  assert.equal(social.after.rate, "9.5")
  const search = r.changes.find((c) => c.channel === "search")!
  assert.equal(search.n, 2)
  assert.equal(search.after.bursts.length, 2)
  assert.equal(search.after.bursts[1].end, "2026-03-31")
})

test("add_line: refusals are plain and never half-applied", () => {
  const refuse = (extra: Record<string, unknown>, invoiced = new Set<string>()) => applyPlanEditOps([searchLine()], [add(extra)], invoiced)
  assert.match(refuse({ channel: "television" }).refusals[0], /only adds digital lines/)
  assert.match(refuse({ startMonth: "2026-03", endMonth: "2026-02" }).refusals[0], /first and last month/)
  assert.match(refuse({ endMonth: "2028-06" }).refusals[0], /at most 24 months/)
  assert.match(refuse({ cents: 0 }).refusals[0], /above zero/)
  assert.match(refuse({ includesFees: "yes" }).refusals[0], /includes fees/)
  assert.match(refuse({ buyType: "spots" }).refusals[0], /isn't a Social buy type/)
  assert.match(refuse({}, new Set(["2026-02"])).refusals[0], /already invoiced/)
  assert.equal(refuse({ cents: 0 }).changes.length, 0)
})

test("campaign dates (Q778): widened to the new months, untouched when they already hold them, set when the form had none", () => {
  const was = { start: "2026-01-01", end: "2026-01-31" }
  const r = applyPlanEditOps([searchLine()], [add()], new Set(), was)
  assert.deepEqual(r.campaign, { start: "2026-01-01", end: "2026-02-28", was })
  const inside = applyPlanEditOps([searchLine()], [add({ startMonth: "2026-01", endMonth: "2026-01" })], new Set(), was)
  assert.equal(inside.campaign, null)
  const none = applyPlanEditOps([], [add()], new Set(), null)
  assert.deepEqual(none.campaign, { start: "2026-02-01", end: "2026-02-28", was: null })
  const extend = applyPlanEditOps([searchLine()], [{ type: "set_line_end", channel: "search", line: 1, end: "2026-02-28" }], new Set(), was)
  assert.equal(extend.campaign?.end, "2026-02-28")
})

test("Apply (Q777): a switched-off empty channel is switched on and gets the new row; one with lines still refuses", () => {
  const r = applyPlanEditOps([], [add({ setup: { platform: "Meta" }, buyType: "cpm" })], new Set(), null)
  const edits = { createdAt: 1000, fingerprints: { socialMedia: planEditFingerprint([]) }, changes: r.changes, refusals: [], campaign: r.campaign }
  const out = planEditRows(edits, () => [], () => false, 2000)
  assert.deepEqual(out.switchOn, ["socialMedia"])
  const row = out.rows.get("socialMedia")![0]
  assert.equal(row.platform, "Meta")
  assert.equal(row.buy_type, "cpm")
  assert.equal(row.budget_includes_fees, true)
  const bursts = row.bursts as Record<string, unknown>[]
  assert.equal(bursts[0].budget, "10000")
  assert.equal((bursts[0].startDate as Date).getMonth(), 1)
  // The new row reads back as the line on the card.
  assert.deepEqual(compactPlanLines("socialMedia", [row])[0].bursts, [{ start: "2026-02-01", end: "2026-02-28", cents: 1_000_000, src: 0 }])
  assert.throws(() => planEditRows(edits, () => [{ bursts: [] }], () => false, 2000), /switched off/)
})

test("usual set-up: copies who and how a line runs, never money", () => {
  const row = {
    platform: "Meta",
    bid_strategy: "Reach",
    creative_targeting: "18-34 metro",
    market: "National",
    buying_demo: "P18-34",
    budget_includes_fees: true,
    client_pays_for_media: true,
    fixed_cost_media: true,
    buy_type: "CPM",
    line_item_id: "abc012SM1",
    bursts_json: JSON.stringify([
      { startDate: "2025-11-01", endDate: "2025-11-30", budget: "5000", buyAmount: "8" },
      { startDate: "2025-12-01", endDate: "2025-12-31", budget: "$6,000.50", buyAmount: "9.5" },
    ]),
  }
  assert.deepEqual(setupFromRow(row), { platform: "Meta", bid_strategy: "Reach", creative_targeting: "18-34 metro", market: "National", buying_demo: "P18-34" })
  const u = usualLine(row, 0)
  assert.equal(u.line, 1)
  assert.equal(u.buyType, "cpm")
  assert.equal(u.rate, 9.5)
  assert.equal(u.months, 2)
  assert.equal(u.totalCents, 1_100_050)
})

test("add_line: a set-up from anywhere but a published line keeps only set-up keys", () => {
  const r = applyPlanEditOps([], [add({ setup: { platform: "Meta", client_pays_for_media: true, fixed_cost_media: true, line_item_id: "x", creative: { a: 1 } } })])
  assert.deepEqual(r.changes[0].after.added?.setup, { platform: "Meta" })
})

test("add_line: month-by-month budgets, one line per city, fees excluded unless said (22 Dec, Revel)", () => {
  const r = applyPlanEditOps(
    [],
    [
      {
        type: "add_line",
        channel: "socialMedia",
        months: [
          { month: "2027-03", cents: 78_100 },
          { month: "2027-02", cents: 135_200 },
          { month: "2027-05", cents: 22_500 },
        ],
        setup: { platform: "Meta", market: "Brisbane", creative_targeting: "Food & drink, live events", bid_strategy: "Maximize Conversions", site: "x.com" },
      } as never,
    ],
  )
  assert.deepEqual(r.refusals, [])
  const l = r.changes[0].after
  // Months sorted, each its own amount; a gap month (April) has no burst.
  assert.deepEqual(
    l.bursts.map((b) => [b.start, b.cents]),
    [["2027-02-01", 135_200], ["2027-03-01", 78_100], ["2027-05-01", 22_500]],
  )
  assert.equal(l.added!.includesFees, false)
  // Social lines have no site: it is dropped. The objective becomes the form's option value.
  assert.deepEqual(l.added!.setup, { platform: "Meta", market: "Brisbane", creative_targeting: "Food & drink, live events", bid_strategy: "maximize_conversions" })
  assert.equal(l.label, "Meta, Brisbane")
  assert.deepEqual(r.campaign, { start: "2027-02-01", end: "2027-05-31", was: null })
})

test("add_line: either spelling of a bid strategy label matches; a blank from the person clears a copied field", () => {
  const r = applyPlanEditOps([], [{ type: "add_line", channel: "socialMedia", months: [{ month: "2027-02", cents: 100 }], setup: { bid_strategy: "Maximise conversions", platform: "", market: "Perth" } } as never])
  assert.deepEqual(r.changes[0].after.added!.setup, { bid_strategy: "maximize_conversions", market: "Perth" })
})

test("add_line: a bid strategy the channel doesn't have is left blank with a note; bad month lists are refused", () => {
  const r = applyPlanEditOps([], [{ type: "add_line", channel: "socialMedia", months: [{ month: "2027-02", cents: 100 }], setup: { bid_strategy: "Brand lift" } } as never])
  assert.equal(r.changes.length, 1)
  assert.equal(r.changes[0].after.added!.setup.bid_strategy, undefined)
  assert.match(r.refusals[0], /isn't a Social bid strategy/)
  const bad = (months: unknown) => applyPlanEditOps([], [{ type: "add_line", channel: "search", months } as never]).refusals[0]
  assert.match(bad([]), /at least one month/)
  assert.match(bad([{ month: "2027-2", cents: 100 }]), /YYYY-MM/)
  assert.match(bad([{ month: "2027-02", cents: 0 }]), /above zero/)
  assert.match(bad([{ month: "2027-02", cents: 100 }, { month: "2027-02", cents: 5 }]), /twice/)
  assert.match(bad([{ month: "2027-01", cents: 1 }, { month: "2029-02", cents: 1 }]), /at most 24/)
  assert.match(applyPlanEditOps([], [{ type: "add_line", channel: "search", months: [{ month: "2027-02", cents: 1 }], includesFees: "yes" } as never]).refusals[0], /includes fees/)
})
