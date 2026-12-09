import { describe, expect, it } from "vitest"

import { formatHomeStartDay, plannedBarsFromClientMonths } from "@/lib/dashboard/homeBrief"

describe("home start day", () => {
  it("formats the day", () => {
    expect(formatHomeStartDay("2026-10-12")).toBe("12 Oct")
    expect(formatHomeStartDay("not a date")).toBe("")
  })
})

describe("planned spend by month", () => {
  it("sums client rows into financial year months and marks the month in progress", () => {
    const bars = plannedBarsFromClientMonths(
      [{ month: "Sep", data: [{ amount: 420000 }, { amount: 11000 }] }],
      "2026-10-10",
    )
    expect(bars.find((bar) => bar.month === "Oct")?.inProgress).toBe(true)
    expect(bars.find((bar) => bar.month === "Sep")?.planned).toBe(431000)
  })
})
