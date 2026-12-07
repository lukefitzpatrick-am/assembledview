/**
 * AVA phase 1 helpers (switch ava_helpers): offered only with the switch,
 * never on /tasks, read only (so a tainted chat keeps them and no write
 * appears), and shaped from the app's own lists.
 */
import assert from "node:assert/strict"
import { test } from "node:test"

import { AVA_TOOL_NAMES } from "../summaries.js"
import { HELPER_TOOLS, avaToolDefinitionsForPage, type AvaToolFlags } from "../pageToolOffer.js"
import { isReadTool } from "../toolAccess.js"
import { shapePacingAttention } from "../getPacingAttention.js"
import { shapeDataQualityItems } from "../getMyDataQualityItems.js"
import type { DataQualityItem } from "@/lib/dataQuality/rules"
import type { OverviewAttentionItem, OverviewPayload } from "@/lib/pacing/overview/types"

const REGISTRY = AVA_TOOL_NAMES.map((name) => ({ name }))
const page = (pathname: string) => ({ route: { pathname } }) as never
const names = (flags: AvaToolFlags, pathname: string, scope = {}) =>
  avaToolDefinitionsForPage(REGISTRY, page(pathname), flags, scope).map((t): string => t.name)
const OFF: AvaToolFlags = { billingRevisions: false, trueUp: false }
const ON: AvaToolFlags = { ...OFF, helpers: true }

test("helpers: offered only with ava_helpers on, and read only", () => {
  for (const name of HELPER_TOOLS) {
    assert.ok(isReadTool(name), name)
    assert.ok(!names(OFF, "/pacing").includes(name), `${name} off`)
    assert.ok(names(ON, "/pacing").includes(name), `${name} on`)
    assert.ok(!names(ON, "/tasks").includes(name), `${name} never on /tasks`)
  }
})

test("helpers: a tainted chat or unknown route keeps them and gains no write tool (Q82: a tainted chat keeps the brain-save proposal)", () => {
  for (const scope of [{ tainted: true }, { routeUnknown: true }]) {
    const offered = names(ON, "/finance", scope)
    for (const name of HELPER_TOOLS) assert.ok(offered.includes(name), name)
    assert.deepEqual(offered.filter((n) => !isReadTool(n)), "tainted" in scope ? ["save_client_brain"] : [])
  }
})

const item = (status: OverviewAttentionItem["status"], n: number): OverviewAttentionItem => ({
  id: `search:m${n}:l${n}`,
  channel: "search",
  clientName: "Jayco",
  campaignName: "Summer",
  mbaNumber: `jayco0${n}`,
  lineItemLabel: `Line ${n}`,
  status,
  budget: 1000 * n,
  spendToDate: 100 * n,
  href: "/pacing/search",
})

test("shapePacingAttention keeps the Overview's order, cuts to the limit and names its source", () => {
  const payload = {
    asOfDate: "2026-11-29",
    countToDate: "2026-11-28",
    counts: { behind: 3, onTrack: 5, ahead: 0, overPacing: 1, noData: 0, kpiPending: 0 },
    underperforming: [item("behind", 3), item("behind", 1), item("behind", 2)],
    overPacing: [item("over-pacing", 4)],
    aheadOnDelivery: [],
    availableSources: ["search"],
    unavailableSources: ["direct"],
    scope: { page: 1, pageSize: 40, totalClients: 1, clientSlugs: ["jayco"], hasMore: false },
  } as OverviewPayload
  const out = shapePacingAttention(payload, 2)
  assert.deepEqual(out.behind.map((l) => l.line), ["Line 3", "Line 1"])
  assert.equal(out.moreBehind, 1)
  assert.equal(out.overPacing[0].mba, "jayco04")
  assert.deepEqual(out.unavailableSources, ["direct"])
  assert.equal(out.countedTo, "2026-11-28")
  assert.deepEqual(out.evidence.map((e) => [e.label, e.value, e.asAt]), [
    ["Lines behind", 3, "2026-11-28"],
    ["Lines over-pacing", 1, "2026-11-28"],
  ])
})

const row = (id: number, firstSeen: string, rule = "publish.no_publisher", ownerEmail: string | null = null): DataQualityItem => ({
  id,
  ruleKey: rule,
  mbaNumber: `golf0${id}`,
  lineItemId: null,
  clientId: 1,
  clientName: "Golf",
  message: "m",
  fixLabel: "Open plan",
  fixHref: `/mediaplans/mba/golf0${id}/edit`,
  ownerEmail,
  ownerName: null,
  firstSeenAt: firstSeen,
  lastSeenAt: firstSeen,
})

test("shapeDataQualityItems: overdue first, oldest first, labels and evidence", () => {
  const now = new Date("2026-11-29T01:00:00Z")
  const rows = [row(1, "2026-11-28T00:00:00Z"), row(2, "2026-11-20T00:00:00Z", "relabel.drift"), row(3, "2026-11-24T00:00:00Z")]
  const out = shapeDataQualityItems(rows, { owner: "all", overdueOnly: false }, now)
  assert.deepEqual(out.items.map((i) => [i.id, i.overdue]), [[2, true], [3, true], [1, false]])
  assert.equal(out.items[0].rule, "Relabel drift")
  assert.equal(out.items[2].owner, "unassigned")
  assert.deepEqual(out.evidence.map((e) => e.value), [3, 2])
  assert.deepEqual(shapeDataQualityItems(rows, { owner: "all", overdueOnly: true }, now).items.map((i) => i.id), [2, 3])
  const mine = [row(4, "2026-11-28T00:00:00Z", "publish.no_publisher", "Sam@X"), ...rows]
  assert.deepEqual(shapeDataQualityItems(mine, { owner: "sam@x", overdueOnly: false }, now).items.map((i) => i.id), [4])
  assert.deepEqual(shapeDataQualityItems(mine, { owner: "unassigned", mba: "golf02", overdueOnly: false }, now).items.map((i) => i.id), [2])
})
