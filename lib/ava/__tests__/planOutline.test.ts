/**
 * R7: the outline from a person's instruction. Money in cents, no guessed
 * rates, no fee maths, the campaign budget only when budgets include fees;
 * the tool only on the create page with its switch, never tainted.
 */
import assert from "node:assert/strict"
import { test } from "node:test"

import { checkPlanOutline } from "../planOutline.js"
import { planOutlineFill, planOutlineFillRefusal } from "../../../app/mediaplans/_form/planOutlineFill.js"
import { AVA_TOOL_NAMES } from "../tools/summaries.js"
import { avaToolDefinitionsForPage, type AvaToolFlags } from "../tools/pageToolOffer.js"
import { isReadTool } from "../tools/toolAccess.js"

// Luke's example: $10k a month search and social inc fees, Jan to July, plus an attached radio schedule.
const CURATIF = {
  startDate: "2027-01-01",
  endDate: "2027-07-31",
  budgetsIncludeFees: true,
  lines: [
    { channel: "mp_search", monthlyBudget: 10000 },
    { channel: "mp_socialmedia", monthlyBudget: 10000, rates: { cpm: 8.5 }, ratesFrom: "CUR001" },
    { channel: "mp_radio", fromFile: true },
  ],
}

test("outline: monthly budgets become line totals in cents; the file line waits for the schedule", () => {
  const r = checkPlanOutline(CURATIF, "Curatif")
  assert.ok(r.ok)
  const o = r.ok ? r.outline : null!
  assert.deepEqual(o.lines.map((l) => [l.mpKey, l.months, l.totalCents]), [
    ["mp_search", 7, 7_000_000],
    ["mp_socialmedia", 7, 7_000_000],
    ["mp_radio", 7, null],
  ])
  assert.deepEqual(o.lines[0].youFill, ["platform", "buy type", "rates"])
  assert.equal(o.lines[1].ratesFrom, "CUR001")
  assert.deepEqual(o.lines[2].youFill, ["budget (from the schedule)", "buy type", "rates"])
  // A line from the file has no total yet, so no campaign budget is set.
  assert.equal(o.campaignBudgetCents, null)
  assert.equal(o.partMonths, false)
})

test("outline: campaign budget only when budgets include fees and every total is known", () => {
  const two = { ...CURATIF, lines: CURATIF.lines.slice(0, 2) }
  const inc = checkPlanOutline(two, "Curatif")
  assert.equal(inc.ok && inc.outline.campaignBudgetCents, 14_000_000)
  const ex = checkPlanOutline({ ...two, budgetsIncludeFees: false }, "Curatif")
  assert.equal(ex.ok && ex.outline.campaignBudgetCents, null)
})

test("outline: refuses guessed rates, missing budgets, bad dates and unknown channels", () => {
  const bad = (patch: object) => checkPlanOutline({ ...CURATIF, ...patch }, "Curatif")
  assert.equal(bad({ lines: [{ channel: "mp_search", monthlyBudget: 1, rates: { cpc: 2 } }] }).ok, false)
  assert.equal(bad({ lines: [{ channel: "mp_search" }] }).ok, false)
  assert.equal(bad({ lines: [{ channel: "mp_search", monthlyBudget: -5 }] }).ok, false)
  assert.equal(bad({ lines: [{ channel: "mp_search", monthlyBudget: 5, totalBudget: 9 }] }).ok, false)
  assert.equal(bad({ lines: [{ channel: "tiktok", monthlyBudget: 5 }] }).ok, false)
  assert.equal(bad({ endDate: "2026-12-31" }).ok, false)
  assert.equal(bad({ startDate: "2027-02-30" }).ok, false)
  assert.equal(bad({ budgetsIncludeFees: "yes" }).ok, false)
  // Not said: the budgets exclude fees, with no question (22 Dec).
  const unsaid = bad({ budgetsIncludeFees: undefined })
  assert.ok(unsaid.ok && unsaid.outline.budgetsIncludeFees === false && unsaid.outline.campaignBudgetCents === null)
  assert.equal(bad({ lines: [{ channel: "mp_search", monthlyBudget: 5, startDate: "2026-12-01" }] }).ok, false)
})

test("outline: a mid-month date is flagged, and a total is kept as given", () => {
  const r = checkPlanOutline({ ...CURATIF, startDate: "2027-01-15", lines: [{ channel: "mp_search", totalBudget: 1234.56 }] }, "Curatif")
  assert.ok(r.ok && r.outline.partMonths)
  assert.equal(r.ok && r.outline.lines[0].totalCents, 123_456)
})

test("fill: dates, toggles, one target per channel, budget in dollars", () => {
  const r = checkPlanOutline({ ...CURATIF, lines: [...CURATIF.lines, { channel: "mp_search", totalBudget: 5000 }] }, "Curatif")
  assert.ok(r.ok)
  const known = new Set(["mp_search", "mp_socialmedia", "mp_radio"])
  const fill = planOutlineFill({ ...r.outline, clientId: 12 }, known)
  assert.equal(fill.clientId, "12")
  assert.equal(fill.start.getFullYear(), 2027)
  assert.equal(fill.end.getMonth(), 6)
  assert.deepEqual(fill.toggles, ["mp_search", "mp_socialmedia", "mp_radio"])
  assert.deepEqual(fill.targets.map((t) => [t.mp_key, t.dollars]), [["mp_search", 75000], ["mp_socialmedia", 70000]])
  assert.equal(fill.budgetDollars, null)
  const withBudget = planOutlineFill({ ...r.outline, campaignBudgetCents: 14_500_000, clientId: 12 }, known)
  assert.equal(withBudget.budgetDollars, 145000)
})

test("fill: a channel the form lacks drops its line and the campaign budget", () => {
  const r = checkPlanOutline({ ...CURATIF, lines: CURATIF.lines.slice(0, 2) }, "Curatif")
  assert.ok(r.ok && r.outline.campaignBudgetCents === 14_000_000)
  const fill = planOutlineFill({ ...r.outline, clientId: 12 }, new Set(["mp_search"]))
  assert.deepEqual(fill.toggles, ["mp_search"])
  assert.deepEqual(fill.targets.map((t) => [t.mp_key, t.pct]), [["mp_search", 100]])
  assert.equal(fill.budgetDollars, null)
})

const REGISTRY = AVA_TOOL_NAMES.map((name) => ({ name }))
const offered = (flags: AvaToolFlags, pathname: string, scope = {}) =>
  avaToolDefinitionsForPage(REGISTRY, { route: { pathname } } as never, flags, scope).map((t): string => t.name)
const ON: AvaToolFlags = { billingRevisions: false, trueUp: false, planDrafts: true }

test("draft_plan_outline: create page and switch only, a write tag, never tainted", () => {
  assert.equal(isReadTool("draft_plan_outline"), false)
  assert.ok(offered(ON, "/mediaplans/create").includes("draft_plan_outline"))
  assert.ok(!offered({ ...ON, planDrafts: false }, "/mediaplans/create").includes("draft_plan_outline"))
  assert.ok(!offered(ON, "/mediaplans/mba/abc01/edit").includes("draft_plan_outline"))
  assert.ok(!offered(ON, "/pacing").includes("draft_plan_outline"))
  assert.ok(!offered(ON, "/mediaplans/create", { tainted: true }).includes("draft_plan_outline"))
  assert.ok(!offered(ON, "/mediaplans/create", { routeUnknown: true }).includes("draft_plan_outline"))
  assert.ok(!offered(ON, "/mediaplans/create", { clientRoute: "/tasks" }).includes("draft_plan_outline"))
})

test("fill lines: Search and Social get a burst per month, clipped to the line, fees flag as given", () => {
  const r = checkPlanOutline(
    {
      startDate: "2026-11-15",
      endDate: "2027-02-10",
      budgetsIncludeFees: true,
      lines: [
        { channel: "mp_search", monthlyBudget: 10000, buyType: "CPC", rates: { cpc: 2.5 }, ratesFrom: "instruction" },
        { channel: "mp_socialmedia", totalBudget: 9000, buyType: "cpm", rates: { cpc: 1 }, ratesFrom: "instruction" },
        { channel: "mp_radio", fromFile: true },
        { channel: "mp_digidisplay", monthlyBudget: 500 },
        { channel: "mp_progdisplay", totalBudget: 3000, buyType: "CPM", rates: { cpm: 6 }, ratesFrom: "CUR001" },
      ],
    },
    "Curatif",
  )
  assert.ok(r.ok)
  const fill = planOutlineFill({ ...r.outline, clientId: 1 }, new Set(["mp_search", "mp_socialmedia", "mp_radio", "mp_digidisplay", "mp_progdisplay"]))
  // Every digital channel gets a line; radio (from the file) gets none.
  assert.deepEqual((fill.lines.progDisplay![0] as { bursts: unknown[] }).bursts, [{ startDate: "2026-11-15", endDate: "2027-02-10", budget: "3000", buyAmount: "6" }])
  assert.deepEqual(Object.keys(fill.lines), ["search", "social", "digiDisplay", "progDisplay"])
  assert.equal((fill.lines.digiDisplay![0] as { bursts: unknown[] }).bursts.length, 4)
  const search = fill.lines.search![0] as { buy_type: string; budget_includes_fees: boolean; bursts: Record<string, string>[] }
  assert.equal(search.buy_type, "cpc")
  assert.equal(search.budget_includes_fees, true)
  assert.deepEqual(search.bursts.map((b) => [b.startDate, b.endDate, b.budget, b.buyAmount]), [
    ["2026-11-15", "2026-11-30", "10000", "2.5"],
    ["2026-12-01", "2026-12-31", "10000", "2.5"],
    ["2027-01-01", "2027-01-31", "10000", "2.5"],
    ["2027-02-01", "2027-02-10", "10000", "2.5"],
  ])
  // A rate for another buy type is not used.
  const social = fill.lines.social![0] as { buy_type: string; bursts: Record<string, string>[] }
  assert.deepEqual(social.bursts, [{ startDate: "2026-11-15", endDate: "2027-02-10", budget: "9000", buyAmount: "" }])
  assert.equal(social.buy_type, "cpm")
  // A bonus line has no burst money, so the buy type is left for the person.
  const bonus = checkPlanOutline({ ...CURATIF, lines: [{ channel: "mp_search", monthlyBudget: 10, buyType: "bonus" }] }, "Curatif")
  assert.ok(bonus.ok)
  assert.equal((planOutlineFill({ ...bonus.outline, clientId: 1 }, new Set(["mp_search"])).lines.search![0] as { buy_type: string }).buy_type, "")
})

test("fill refusal: once per form, same client, never over Search or Social work; a loaded schedule is fine", () => {
  const base = { saved: false, earlierFill: false, selectedClientId: "", outlineClientId: "7", typedCampaignFields: false, otherLines: [] }
  assert.equal(planOutlineFillRefusal(base), null)
  // The schedule was loaded first: the client is already this one, radio lines are not checked.
  assert.equal(planOutlineFillRefusal({ ...base, selectedClientId: "7" }), null)
  // A switched-on channel's blank line is not work.
  assert.equal(planOutlineFillRefusal({ ...base, otherLines: [{ buyType: "", bursts: [{ budget: "", buyAmount: "" }] }] }), null)
  assert.match(planOutlineFillRefusal({ ...base, otherLines: [{ buyType: "", platform: "Google", bursts: [] }] }) ?? "", /already has lines/)
  assert.match(planOutlineFillRefusal({ ...base, typedCampaignFields: true }) ?? "", /already typed/)
  assert.match(planOutlineFillRefusal({ ...base, selectedClientId: "8" }) ?? "", /another client/)
  assert.match(planOutlineFillRefusal({ ...base, saved: true }) ?? "", /already saved/)
  assert.match(planOutlineFillRefusal({ ...base, earlierFill: true }) ?? "", /already filled/)
  assert.match(planOutlineFillRefusal({ ...base, otherLines: [{ buyType: "cpc", bursts: [{ budget: "100" }] }] }) ?? "", /already has lines/)
})

test("fill lines: BVOD and prog audio lines; a buy type outside the paid set is left blank", () => {
  const r = checkPlanOutline(
    { ...CURATIF, lines: [{ channel: "mp_bvod", totalBudget: 2000, buyType: "CPM", rates: { cpm: 30 }, ratesFrom: "instruction" }, { channel: "mp_progaudio", totalBudget: 1000, buyType: "completed_listens" }] },
    "Curatif",
  )
  assert.ok(r.ok)
  const fill = planOutlineFill({ ...r.outline, clientId: 1 }, new Set(["mp_bvod", "mp_progaudio"]))
  const bvod = fill.lines.bvod![0] as { buy_type: string; bursts: Record<string, string>[] }
  assert.equal(bvod.buy_type, "cpm")
  assert.deepEqual(bvod.bursts, [{ startDate: "2027-01-01", endDate: "2027-07-31", budget: "2000", buyAmount: "30" }])
  assert.equal((fill.lines.progAudio![0] as { buy_type: string }).buy_type, "")
})
