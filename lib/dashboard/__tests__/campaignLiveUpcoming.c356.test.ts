import { describe, expect, it } from "vitest"

import { isCampaignDueToStart, isCampaignLiveOn, isCampaignUpcoming } from "@/lib/dashboard/homeBrief"

// C-356: civil date compare against the Melbourne day, never UTC midnight vs local bounds.
describe("C-356 live and upcoming on civil dates", () => {
  const today = "2026-11-30"

  it("a plan starting today is live, not upcoming", () => {
    expect(isCampaignLiveOn("2026-11-30", "2026-12-20", today)).toBe(true)
    expect(isCampaignUpcoming("2026-11-30", today, 10)).toBe(false)
    expect(isCampaignUpcoming("2026-11-30", today)).toBe(false)
  })

  it("a plan ending today is still live; one ending yesterday is not", () => {
    expect(isCampaignLiveOn("2026-11-01", "2026-11-30", today)).toBe(true)
    expect(isCampaignLiveOn("2026-11-01", "2026-11-29", today)).toBe(false)
  })

  it("the 10-day window includes day 10 and excludes day 11, across a month end", () => {
    expect(isCampaignUpcoming("2026-12-01", today, 10)).toBe(true)
    expect(isCampaignUpcoming("2026-12-10", today, 10)).toBe(true)
    expect(isCampaignUpcoming("2026-12-11", today, 10)).toBe(false)
    expect(isCampaignUpcoming("2026-12-11", today)).toBe(true)
  })

  it("reads timestamped values by their date part and rejects junk", () => {
    expect(isCampaignLiveOn("2026-11-30T00:00:00.000Z", "2026-12-01T00:00:00Z", today)).toBe(true)
    expect(isCampaignLiveOn("", "2026-12-01", today)).toBe(false)
    expect(isCampaignUpcoming("not a date", today, 10)).toBe(false)
  })
})

describe("C-356 review: due to start keeps a plan starting today that is not live", () => {
  const today = "2026-11-30"
  it("a live plan starting today is not due to start; a draft one is", () => {
    expect(isCampaignDueToStart("2026-11-30", today, 10, true)).toBe(false)
    expect(isCampaignDueToStart("2026-11-30", today, 10, false)).toBe(true)
  })
  it("the window is unchanged otherwise", () => {
    expect(isCampaignDueToStart("2026-12-10", today, 10, false)).toBe(true)
    expect(isCampaignDueToStart("2026-12-11", today, 10, false)).toBe(false)
    expect(isCampaignDueToStart("2026-11-29", today, 10, false)).toBe(false)
    expect(isCampaignDueToStart("2027-06-01", today, undefined, false)).toBe(true)
  })
})
