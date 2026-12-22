import assert from "node:assert/strict"
import { test } from "node:test"

import { planEditRows } from "../../../../app/mediaplans/_form/planEdits.js"
import { compactPlanLines, planEditFingerprint } from "../../lineItems/planEditOps.js"
import { avaToolDefinitionsForPage, type AvaToolFlags } from "../pageToolOffer.js"
import { matchPlatformsForTest, proposePlanEditsTool } from "../proposePlanEdits.js"
import { isReadTool } from "../toolAccess.js"
import type { AvaToolContext } from "../types.js"

const DEFS = [{ name: "propose_plan_edits" }, { name: "get_media_plan_summary" }]
const offered = (flags: AvaToolFlags, pathname: string, scope = {}) =>
  avaToolDefinitionsForPage(DEFS, { route: { pathname } } as never, flags, scope).map((t) => t.name)
const ON: AvaToolFlags = { billingRevisions: false, trueUp: false, planEdits: true }

test("propose_plan_edits: create and edit pages with the switch on only, a write tag, never tainted", () => {
  assert.equal(isReadTool("propose_plan_edits"), false)
  assert.ok(offered(ON, "/mediaplans/create").includes("propose_plan_edits"))
  assert.ok(offered(ON, "/mediaplans/mba/abc01/edit").includes("propose_plan_edits"))
  assert.ok(!offered({ ...ON, planEdits: false }, "/mediaplans/create").includes("propose_plan_edits"))
  assert.ok(!offered(ON, "/mediaplans/mba/abc01").includes("propose_plan_edits"))
  assert.ok(!offered(ON, "/mediaplans/create", { tainted: true }).includes("propose_plan_edits"))
  assert.ok(!offered(ON, "/mediaplans/create", { routeUnknown: true }).includes("propose_plan_edits"))
  assert.ok(!offered(ON, "/mediaplans/create", { clientRoute: "/tasks" }).includes("propose_plan_edits"))
})

const rows = () => [
  {
    platform: "Google",
    buy_type: "cpc",
    bursts: [
      { startDate: new Date(2026, 2, 1), endDate: new Date(2026, 2, 31), budget: "10000", buyAmount: "1.2" },
      { startDate: new Date(2026, 3, 1), endDate: new Date(2026, 3, 30), budget: "10000", buyAmount: "1.2" },
    ],
  },
]

function ctx(extra: Partial<AvaToolContext> = {}): AvaToolContext {
  return {
    roles: ["admin"],
    pageContext: { route: { pathname: "/mediaplans/create" } },
    planLines: JSON.parse(JSON.stringify(compactPlanLines("search", rows()))),
    ...extra,
  } as unknown as AvaToolContext
}

test("propose_plan_edits: no ops lists the lines; ops in dollars become a card in cents; nothing else changes", async () => {
  const list = await proposePlanEditsTool.execute({}, ctx())
  assert.ok(!list.isError)
  assert.match(String(list.content), /Search line 1 \(Google\)/)

  const c = ctx()
  const r = await proposePlanEditsTool.execute(
    { ops: [{ type: "set_month_budget", channel: "search", line: 1, month: "2026-03", amount: 12000 }] },
    c,
  )
  assert.ok(!r.isError, String(r.content))
  const card = c.capturedPlanEdits!
  assert.equal(card.changes[0].after.bursts[0].cents, 1_200_000)
  assert.equal(card.fingerprints.search, planEditFingerprint(compactPlanLines("search", rows())))
})

test("propose_plan_edits: no card when every op is refused, and no lines means no tool", async () => {
  const c = ctx()
  const r = await proposePlanEditsTool.execute({ ops: [{ type: "set_month_budget", channel: "search", line: 4, month: "2026-03", amount: 1 }] }, c)
  assert.equal(r.isError, true)
  assert.equal(c.capturedPlanEdits, undefined)
  const none = await proposePlanEditsTool.execute({ ops: [] }, ctx({ planLines: null }))
  assert.equal(none.isError, true)
  const staff = await proposePlanEditsTool.execute({}, ctx({ roles: ["client"] }))
  assert.equal(staff.isError, true)
})

test("Apply: merges the card onto the rows; refuses an old card, a switched-off channel or changed lines", async () => {
  const c = ctx()
  await proposePlanEditsTool.execute({ ops: [{ type: "set_line_end", channel: "search", line: 1, end: "2026-05-31" }] }, c)
  const edits = c.capturedPlanEdits!
  const now = edits.createdAt + 1000
  const out = planEditRows(edits, () => rows(), () => true, now)
  const bursts = out.rows.get("search")![0].bursts as Record<string, unknown>[]
  assert.equal(bursts.length, 3)
  assert.equal((bursts[2].startDate as Date).getMonth(), 4)
  assert.equal(bursts[2].budget, "10000")

  assert.throws(() => planEditRows(edits, () => rows(), () => true, edits.createdAt + 31 * 60 * 1000), /30 minutes/)
  assert.throws(() => planEditRows(edits, () => rows(), () => false, now), /switched off/)
  const changed = rows()
  changed[0].bursts[0].budget = "9000"
  assert.throws(() => planEditRows(edits, () => changed, () => true, now), /changed after/)
})

test("propose_plan_edits (Q777-781): adds lines on a plan with none yet, one card, campaign dates on it; a copy needs the client", async () => {
  const c = ctx({ planLines: [], planCampaign: null })
  const r = await proposePlanEditsTool.execute(
    {
      ops: [
        { type: "add_line", channel: "socialMedia", startMonth: "2027-02", endMonth: "2027-02", amount: 10000, includesFees: true },
        { type: "add_line", channel: "search", startMonth: "2027-02", endMonth: "2027-02", amount: 10000, includesFees: true },
      ],
    },
    c,
  )
  assert.ok(!r.isError, String(r.content))
  const card = c.capturedPlanEdits!
  assert.equal(card.changes.length, 2)
  assert.equal(card.changes[0].after.bursts[0].cents, 1_000_000)
  assert.deepEqual(card.campaign, { start: "2027-02-01", end: "2027-02-28", was: null })
  assert.match(String(r.content), /New Social line 1/)

  const copy = ctx({ planLines: [] })
  const refused = await proposePlanEditsTool.execute(
    { ops: [{ type: "add_line", channel: "socialMedia", startMonth: "2027-02", endMonth: "2027-02", amount: 10000, includesFees: true, copyFrom: { mba: "abc012", line: 1 } }] },
    copy,
  )
  assert.equal(refused.isError, true)
  assert.match(String(refused.content), /Pick the client/)
  const usual = await proposePlanEditsTool.execute({ usual: ["socialMedia"] }, ctx({ planLines: [] }))
  assert.equal(usual.isError, true)
  assert.match(String(usual.content), /Pick the client/)
})

test("propose_plan_edits: a money flag or set-up source typed by the model is dropped", async () => {
  const c = ctx({ planLines: [] })
  const r = await proposePlanEditsTool.execute(
    { ops: [{ type: "add_line", channel: "search", startMonth: "2027-02", endMonth: "2027-02", amount: 100, includesFees: false, setup: { client_pays_for_media: true, budget_includes_fees: true, no_adserving: true }, setupFrom: "abc012" }] },
    c,
  )
  assert.ok(!r.isError, String(r.content))
  assert.deepEqual(c.capturedPlanEdits!.changes[0].after.added, { includesFees: false, setup: {}, setupFrom: null })
})

test("propose_plan_edits: a platform the person named takes the list's spelling, or is left blank with a note", async () => {
  const ops = [
    { type: "add_line", channel: "socialMedia", setup: { platform: "meta", market: "Perth" } },
    { type: "add_line", channel: "socialMedia", setup: { platform: "Snapchatty" } },
    { type: "add_line", channel: "search", setup: { platform: "Meta" } },
    { type: "add_line", channel: "socialMedia", setup: { platform: " Instagram " } },
    { type: "add_line", channel: "digiDisplay", setup: { publisher: "nine" } },
    { type: "add_line", channel: "socialMedia", setup: { platform: "" } },
  ] as never[]
  const notes = await matchPlatformsForTest(ops, async () => [
    { publisher_name: "Meta", pub_socialmedia: true, pub_search: false },
    { publisher_name: "Google", pub_socialmedia: false, pub_search: true },
    { publisher_name: "Nine", pub_digidisplay: true },
  ])
  const setups = (ops as { setup: Record<string, unknown> }[]).map((o) => o.setup)
  assert.deepEqual(setups[0], { platform: "Meta", market: "Perth" })
  // Not on the list: left blank (an empty string also wins over a copied platform).
  assert.deepEqual(setups[1], { platform: "" })
  assert.deepEqual(setups[2], { platform: "" })
  assert.deepEqual(setups[3], { platform: "Meta" })
  // Digital display is picked by publisher.
  assert.deepEqual(setups[4], { publisher: "Nine" })
  assert.deepEqual(setups[5], { platform: "" })
  assert.equal(notes.length, 2)
  assert.match(notes[0], /Snapchatty.*Social platform list/)
})

test("propose_plan_edits: month amounts become cents; the person's set-up keeps text fields of that channel only", async () => {
  const c = ctx()
  const r = await proposePlanEditsTool.execute(
    {
      ops: [
        {
          type: "add_line",
          channel: "search",
          months: [{ month: "2027-02", amount: 1352 }, { month: "2027-03", amount: 1815.5 }],
          setup: { market: "Sydney", creative_targeting: "Ticket holders", site: "nope" },
        },
      ],
    },
    c,
  )
  assert.ok(!r.isError, String(r.content))
  const added = c.capturedPlanEdits!.changes.find((x) => x.after.added)!.after
  assert.deepEqual(added.bursts.map((b) => b.cents), [135_200, 181_550])
  assert.equal(added.added!.includesFees, false)
  assert.deepEqual(added.added!.setup, { market: "Sydney", creative_targeting: "Ticket holders" })
  const list = await proposePlanEditsTool.execute({}, ctx())
  assert.match(String(list.content), /market \(Market\)/)
})
