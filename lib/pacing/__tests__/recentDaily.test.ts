import assert from "node:assert/strict"
import { test } from "node:test"

import { RECENT_DAYS, recentDaily } from "../recentDaily"

const fact = (DATE_DAY: string, AMOUNT_SPENT: number | null) => ({ DATE_DAY, AMOUNT_SPENT })

test("recentDaily: 14 days ending on the counted day, oldest first, summed per day", () => {
  const out = recentDaily(
    [
      fact("2026-12-07", 50),
      fact("2026-12-07", 25),
      fact("2026-11-24", 10), // first of the 14 days
      fact("2026-11-23", 999), // one day too early
      fact("2026-12-08", 999), // after the counted day
      fact("2026-12-01", null),
    ],
    "2026-12-07",
    (f) => f.AMOUNT_SPENT,
  )
  assert.equal(out.length, RECENT_DAYS)
  assert.equal(out[0], 10)
  assert.equal(out[13], 75)
  assert.equal(out.reduce((a, b) => a + b, 0), 85)
})

test("recentDaily: no facts is fourteen zeros across a month end", () => {
  assert.deepEqual(recentDaily([], "2026-03-02", () => 1), Array(14).fill(0))
})

test("recentDaily: days before the line's own start are 0", () => {
  const out = recentDaily([fact("2026-12-01", 5), fact("2026-12-05", 7)], "2026-12-07", (f) => f.AMOUNT_SPENT, "2026-12-03")
  assert.equal(out.reduce((a, b) => a + b, 0), 7)
})
