import assert from "node:assert/strict"
import test from "node:test"

import {
  applyPlanEditOps,
  coercePlanEditLines,
  compactPlanLines,
  mergePlanEditLine,
  planEditFingerprint,
  type PlanEditLine,
} from "../planEditOps.js"

const month = (ym: string, cents: number, src: number) => ({ start: `${ym}-01`, end: `${ym}-${ym.endsWith("02") ? "28" : ym.endsWith("04") || ym.endsWith("06") ? "30" : "31"}`, cents, src })
const lines = (): PlanEditLine[] => [
  { channel: "search", n: 1, label: "Google", buyType: "cpc", rate: "1.2", bursts: [month("2026-03", 1_000_000, 0), month("2026-04", 1_000_000, 1)] },
  { channel: "socialMedia", n: 1, label: "Meta", buyType: "cpm", rate: "", bursts: [month("2026-03", 500_000, 0), month("2026-05", 500_000, 1)] },
]

test("plan edits: set a month's budget", () => {
  const r = applyPlanEditOps(lines(), [{ type: "set_month_budget", channel: "search", line: 1, month: "2026-03", cents: 1_200_000 }])
  assert.deepEqual(r.refusals, [])
  assert.equal(r.changes.length, 1)
  assert.equal(r.changes[0].after.bursts[0].cents, 1_200_000)
  assert.equal(r.changes[0].before.bursts[0].cents, 1_000_000)
})

test("plan edits: a move keeps the total and refuses a negative burst", () => {
  const ok = applyPlanEditOps(lines(), [
    { type: "move_budget", from: { channel: "search", line: 1, month: "2026-03" }, to: { channel: "socialMedia", line: 1, month: "2026-05" }, cents: 200_000 },
  ])
  assert.deepEqual(ok.refusals, [])
  const sum = (ls: PlanEditLine[]) => ls.flatMap((l) => l.bursts).reduce((n, b) => n + b.cents, 0)
  assert.equal(sum(ok.changes.map((c) => c.after)), sum(ok.changes.map((c) => c.before)))
  const neg = applyPlanEditOps(lines(), [
    { type: "move_budget", from: { channel: "socialMedia", line: 1, month: "2026-03" }, to: { channel: "search", line: 1, month: "2026-03" }, cents: 600_000 },
  ])
  assert.equal(neg.changes.length, 0)
  assert.match(neg.refusals[0], /negative/)
})

test("plan edits: extend by whole months at the last month's budget, shorten by whole bursts", () => {
  const ext = applyPlanEditOps(lines(), [{ type: "set_line_end", channel: "socialMedia", line: 1, end: "2026-08-31" }])
  assert.deepEqual(ext.refusals, [])
  const after = ext.changes[0].after.bursts
  assert.deepEqual(after.map((b) => b.start), ["2026-03-01", "2026-05-01", "2026-06-01", "2026-07-01", "2026-08-01"])
  assert.ok(after.slice(2).every((b) => b.cents === 500_000 && b.src === 1))
  const mid = applyPlanEditOps(lines(), [{ type: "set_line_end", channel: "socialMedia", line: 1, end: "2026-08-15" }])
  assert.equal(mid.changes.length, 0)
  const short = applyPlanEditOps(lines(), [{ type: "set_line_end", channel: "search", line: 1, end: "2026-03-31" }])
  assert.equal(short.changes[0].after.bursts.length, 1)
  const straddle = applyPlanEditOps(lines(), [{ type: "set_line_end", channel: "search", line: 1, end: "2026-04-15" }])
  assert.match(straddle.refusals[0], /whole bursts/)
})

test("plan edits: invoiced months are refused (Q87), other ops still apply", () => {
  const r = applyPlanEditOps(
    lines(),
    [
      { type: "set_month_budget", channel: "search", line: 1, month: "2026-03", cents: 1 },
      { type: "set_month_budget", channel: "search", line: 1, month: "2026-04", cents: 2 },
      { type: "set_buy_type", channel: "search", line: 1, buyType: "cpm", rate: 8.5 },
    ],
    new Set(["2026-03"]),
  )
  assert.equal(r.refusals.length, 2)
  assert.match(r.refusals[0], /March 2026 is already invoiced/)
  assert.equal(r.changes[0].after.bursts[1].cents, 2)
  assert.equal(r.changes[0].after.buyType, "cpc")
})

test("plan edits: unknown lines, channels, bad buy types and half-formed ops are refused", () => {
  const r = applyPlanEditOps(lines(), [
    { type: "set_month_budget", channel: "search", line: 9, month: "2026-03", cents: 1 },
    { type: "set_month_budget", channel: "television", line: 1, month: "2026-03", cents: 1 },
    { type: "set_buy_type", channel: "search", line: 1, buyType: "spots" },
    { type: "move_budget", cents: 5 } as never,
    { type: "set_month_budget", channel: "search", line: 1, cents: 5 } as never,
  ])
  assert.equal(r.changes.length, 0)
  assert.equal(r.refusals.length, 5)
})

test("plan edits: buy type and rate set together", () => {
  const r = applyPlanEditOps(lines(), [{ type: "set_buy_type", channel: "socialMedia", line: 1, buyType: "CPM", rate: 8.5 }])
  assert.deepEqual(r.refusals, [])
  assert.equal(r.changes[0].after.rate, "8.5")
})

test("plan edits: compact, merge and fingerprint round trip on form rows", () => {
  const rows = [
    {
      platform: "Meta",
      buy_type: "cpm",
      line_item_id: "abc",
      bursts: [
        { startDate: new Date(2026, 4, 1), endDate: new Date(2026, 4, 31), budget: "5,000", buyAmount: "8", fee: 3 },
      ],
    },
  ]
  const [before] = compactPlanLines("socialMedia", rows)
  assert.deepEqual(before.bursts, [{ start: "2026-05-01", end: "2026-05-31", cents: 500_000, src: 0 }])
  assert.equal(before.label, "Meta")
  // The server's copy (through JSON) hashes the same as the page's.
  assert.equal(planEditFingerprint(coercePlanEditLines(JSON.parse(JSON.stringify([before])))!), planEditFingerprint([before]))
  const { changes } = applyPlanEditOps([before], [{ type: "set_line_end", channel: "socialMedia", line: 1, end: "2026-06-30" }])
  const merged = mergePlanEditLine(rows[0], before, changes[0].after)
  const bursts = merged.bursts as Record<string, unknown>[]
  assert.equal(bursts.length, 2)
  assert.equal(bursts[1].budget, "5000")
  assert.equal(bursts[1].buyAmount, "8")
  assert.equal((bursts[1].startDate as Date).getDate(), 1)
  assert.equal((bursts[1].startDate as Date).getMonth(), 5)
  assert.equal(merged.line_item_id, "abc")
})

test("plan edits review fixes: extension capped, unreadable lines left out, untouched budgets kept as typed", () => {
  const far = applyPlanEditOps(lines(), [{ type: "set_line_end", channel: "socialMedia", line: 1, end: "2299-12-31" }])
  assert.equal(far.changes.length, 0)
  assert.match(far.refusals[0], /at most 24 months/)

  const rows = [
    { bursts: [{ startDate: new Date(2026, 4, 1), endDate: null, budget: "100" }] },
    { bursts: [{ startDate: new Date(2026, 4, 1), endDate: new Date(2026, 4, 31), budget: "-5" }] },
    { bursts: [{ startDate: new Date(2026, 4, 1), endDate: new Date(2026, 4, 31), budget: "3333.3333" }] },
  ]
  const compact = compactPlanLines("search", rows)
  assert.deepEqual(compact.map((l) => l.n), [3])
  const { changes } = applyPlanEditOps(compact, [{ type: "set_line_end", channel: "search", line: 3, end: "2026-06-30" }])
  const merged = mergePlanEditLine(rows[2], compact[0], changes[0].after).bursts as Record<string, unknown>[]
  assert.equal(merged[0].budget, "3333.3333")
  assert.equal(merged[1].budget, "3333.33")
})
