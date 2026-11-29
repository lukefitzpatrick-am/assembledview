/**
 * FC10: the blended fixed cost rule for delivery buy types, run from the repo
 * procedure file (blendedDeliverySpends and the helpers it calls).
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { describe, it } from "node:test"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const sql = readFileSync(join(here, "../../../sql/snowflake/mart/procedures/sp_refresh_fixed_cost_reported_daily.sql"), "utf8")
  .replace(/''/g, "'")
  .replace(/\\\\/g, "\\")

const slice = (from: string, to: string) => {
  const a = sql.indexOf(from)
  const b = sql.indexOf(to, a)
  assert.ok(a > 0 && b > a, `no ${from}`)
  return sql.slice(a, b)
}

type Day = { reportedSpend: number; capApplied: string; isSquareup: boolean }
type Rule = (
  burst: { startDate: string; endDate: string; budget: number; calculatedValue: number; durationDays: number },
  delivery: Record<string, { actualSpend: number; actualDeliverables: number }>,
  evenDailyRate: number,
) => Record<string, Day>

function rule(now: string): Rule {
  const code = [
    slice("function safeDiv", "function isFixedCostBuyType"),
    slice("function dateRange", "function daysBetween"),
    slice("const BLEND_DAMPING", "\nfunction isLockedDay"),
    "return blendedDeliverySpends;",
  ].join("\n")
  const fixed = new Date(now).getTime()
  class FakeDate extends Date {
    constructor(...a: unknown[]) {
      if (a.length === 0) super(fixed)
      else super(...(a as [string]))
    }
  }
  return new Function("Date", code)(FakeDate) as Rule
}

// 10 days, $1,000, 10,000 units: R = $100 a day, E = 1,000 units a day, r = $0.10.
const BURST = { startDate: "2026-11-01", endDate: "2026-11-10", budget: 1000, calculatedValue: 10000, durationDays: 10 }
const DAYS = Array.from({ length: 10 }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`)
const LIVE = "2026-11-20T00:00:00Z" // after the flight
const MID = "2026-11-05T12:00:00Z"

const steady = (units: number, n = 10) =>
  Object.fromEntries(DAYS.slice(0, n).map((d) => [d, { actualSpend: 0, actualDeliverables: units }]))
const total = (out: Record<string, Day>) => Object.values(out).reduce((s, d) => s + d.reportedSpend, 0)
const near = (a: number, b: number, msg?: string) => assert.ok(Math.abs(a - b) < 1e-6, `${msg ?? ""} ${a} vs ${b}`)

describe("FC10 blended rule", () => {
  it("on pace: the even daily budget every day, the full budget at the end", () => {
    const out = rule(LIVE)(BURST, steady(1000), 100)
    for (const d of DAYS.slice(0, 9)) near(out[d]!.reportedSpend, 100, d)
    near(total(out), 1000)
  })

  it("steady 80% delivery: 90% of the daily budget, the rate up 12.5%", () => {
    const out = rule(MID)(BURST, steady(800, 5), 100)
    for (const d of DAYS.slice(0, 5)) near(out[d]!.reportedSpend, 90, d)
  })

  it("steady 60% delivery: the +20% flex binds at 72% of the daily budget", () => {
    const out = rule(MID)(BURST, steady(600, 5), 100)
    for (const d of DAYS.slice(0, 5)) {
      near(out[d]!.reportedSpend, 72, d)
      assert.equal(out[d]!.capApplied, "flex_up")
    }
  })

  it("a day with no delivery is $0; the next delivering day catches up within 1.2 x its delivery value", () => {
    const delivery = steady(1000, 5)
    delete delivery["2026-11-03"]
    const out = rule(MID)(BURST, delivery, 100)
    assert.equal(out["2026-11-03"]!.reportedSpend, 0)
    // Day 4: target 4 x 100 x (1 + 0.5 x (0.75 - 1)) = 350, cumulative 200, cap 1.2 x 100 = 120.
    near(out["2026-11-04"]!.reportedSpend, 120)
  })

  it("130% on day 1: the damped target is 115%, but the guard holds it to the even spread", () => {
    const out = rule(MID)(BURST, { "2026-11-01": { actualSpend: 0, actualDeliverables: 1300 } }, 100)
    near(out["2026-11-01"]!.reportedSpend, 100)
    assert.equal(out["2026-11-01"]!.capApplied, "guard")
  })

  it("never ahead of the even spread to date, even on big over-delivery", () => {
    const out = rule(MID)(BURST, steady(3000, 5), 100)
    let c = 0
    DAYS.slice(0, 5).forEach((d, i) => {
      c += out[d]!.reportedSpend
      assert.ok(c <= 100 * (i + 1) + 1e-9, d)
    })
  })

  it("end of flight at 80% delivery squares up to 90% of the budget; 100%+ to the budget", () => {
    near(total(rule(LIVE)(BURST, steady(800), 100)), 900)
    near(total(rule(LIVE)(BURST, steady(1500), 100)), 1000)
    const last = rule(LIVE)(BURST, steady(800), 100)["2026-11-10"]!
    assert.equal(last.capApplied, "squareup")
  })

  it("no plan units: the even daily budget on delivering days, no square-up", () => {
    const out = rule(LIVE)({ ...BURST, calculatedValue: 0 }, steady(500, 4), 100)
    near(total(out), 400)
    assert.equal(Object.values(out).some((d) => d.isSquareup), false)
  })

  it("no delivery at all: nothing reported", () => {
    near(total(rule(LIVE)(BURST, {}, 100)), 0)
  })
})
