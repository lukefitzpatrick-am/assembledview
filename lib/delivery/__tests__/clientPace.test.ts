import { describe, expect, it } from "vitest"

import type { ChannelCoverageEntry } from "@/lib/delivery/channelCoverage"
import {
  cardsPace,
  channelPace,
  glanceChildLabel,
  glanceFamily,
  groupGlanceFamilies,
  spendRollup,
  stripTotalsFromCoverage,
  worstBand,
} from "@/lib/delivery/clientPace"
import { chartMeasures, plannedDaily } from "@/components/dashboard/delivery/common/ChannelDailyChart"

function entry(partial: Partial<ChannelCoverageEntry> & Pick<ChannelCoverageEntry, "key">): ChannelCoverageEntry {
  return {
    label: partial.key,
    colour: "#000",
    plannedSpend: 1_000,
    plannedImpressions: 10_000,
    deliveredSpend: 100,
    deliveredImpressions: 1_000,
    status: "reporting",
    spendModelled: false,
    startsOn: null,
    deliveryStatus: null,
    impressionsStatus: null,
    deliverableLabel: "Impressions",
    expectedToDate: 100,
    ...partial,
  }
}

describe("channelPace", () => {
  it("judges reported spend on spend with Pacing's bands", () => {
    expect(channelPace(entry({ key: "search", deliveredSpend: 89 })).band).toBe("behind")
    expect(channelPace(entry({ key: "search", deliveredSpend: 109 })).band).toBe("on-track")
    expect(channelPace(entry({ key: "search", deliveredSpend: 114 })).band).toBe("ahead")
    expect(channelPace(entry({ key: "search", deliveredSpend: 115 })).band).toBe("over-pacing")
  })

  it("judges estimated and modelled spend on delivery when delivery has an expected figure (Q487)", () => {
    const pace = channelPace(entry({ key: "digital-display", deliveredSpend: 102, spendEstimated: true, deliveredImpressions: 76, expectedImpressions: 100 }))
    expect(pace).toMatchObject({ basis: "delivery", band: "behind", source: "estimated" })
    expect(channelPace(entry({ key: "programmatic-audio:listnr", spendModelled: true, expectedImpressions: null })).basis).toBe("spend")
  })

  it("judges a partner file with no spend on views (Q484)", () => {
    const pace = channelPace(entry({ key: "programmatic-video:channel factory", deliveredSpend: null, spendNotReported: true, deliveredImpressions: 702_770, expectedImpressions: 300_000 }))
    expect(pace.source).toBe("not-reported")
    expect(pace.band).toBe("over-pacing")
    expect(Math.round(pace.pct!)).toBe(234)
  })

  it("keeps as booked spend on spend", () => {
    expect(channelPace(entry({ key: "radio", spendAssumed: true, deliveredSpend: 100 })).source).toBe("as-booked")
  })
})

describe("cardsPace", () => {
  const card = (title: string, pct: number) => ({ title, pct, progress: pct / 100, expected: 100 })
  it("reads the spend card, or the deliverable card when spend is estimated", () => {
    expect(cardsPace([card("Spend delivery", 99), card("Impressions delivery", 168)])).toMatchObject({ statusIndex: 0, band: "on-track", source: null })
    expect(cardsPace([card("Estimated spend", 102), card("Impressions delivery", 311)])).toMatchObject({ statusIndex: 1, band: "over-pacing", source: "estimated" })
    expect(cardsPace([card("Assumed spend", 100), card("Impressions", 0)]).source).toBe("as-booked")
    expect(cardsPace([card("Spend delivery", 0), card("Views delivery", 234)], { partnerFile: true }).source).toBe("not-reported")
    expect(cardsPace([card("Spend delivery", 0), card("Views delivery", 234)]).band).toBe("behind")
  })
})

describe("worstBand and families", () => {
  it("picks the worst band and counts it", () => {
    expect(worstBand(["on-track", "behind", "over-pacing", "over-pacing"])).toEqual({ band: "over-pacing", count: 2 })
    expect(worstBand([])).toEqual({ band: "no-data", count: 0 })
  })

  it("maps coverage keys to Pacing's families and orders them", () => {
    expect(glanceFamily("social-meta")).toBe("social")
    expect(glanceFamily("programmatic-video:channel factory")).toBe("programmatic")
    expect(glanceFamily("bvod")).toBe("direct")
    expect(glanceFamily("radio")).toBe("traditional")
    expect(glanceFamily("no-source")).toBe("other")
    const groups = groupGlanceFamilies([entry({ key: "radio" }), entry({ key: "search" }), entry({ key: "social-meta" })])
    expect(groups.map((g) => g.family)).toEqual(["search", "social", "traditional"])
    expect(glanceChildLabel({ key: "social-meta", label: "Social · Meta" })).toBe("Meta")
    expect(glanceChildLabel({ key: "programmatic-video:dv360", label: "Prog Video · DV360" })).toBe("Video · DV360")
  })
})

describe("strip totals (Q483)", () => {
  it("sums delivered and expected over the same channels, leaving out channels with no spend figure", () => {
    const rows = [
      entry({ key: "search", deliveredSpend: 100, expectedToDate: 100 }),
      entry({ key: "programmatic-display:quantcast", deliveredSpend: 63, expectedToDate: 45, spendModelled: true }),
      entry({ key: "digital-display", deliveredSpend: null, expectedToDate: 50 }),
    ]
    expect(spendRollup(rows)).toEqual({ delivered: 163, expected: 145, planned: 3_000 })
    expect(stripTotalsFromCoverage(rows)).toMatchObject({ deliveredSpend: 163, expectedSpend: 145 })
  })

  it("leaves views out of strip impressions", () => {
    const rows = [
      entry({ key: "social-meta", deliveredImpressions: 6_000 }),
      entry({ key: "programmatic-video:channel factory", deliveredImpressions: 702_770, deliverableLabel: "Views" }),
    ]
    expect(stripTotalsFromCoverage(rows).deliveredImpressions).toBe(6_000)
  })

  it("is null when no channel has a spend figure", () => {
    expect(stripTotalsFromCoverage([entry({ key: "bvod", deliveredSpend: null })])).toMatchObject({ deliveredSpend: null, expectedSpend: null })
  })
})

describe("daily chart measures (Q489)", () => {
  it("offers spend, then the deliverable, then clicks, only when the rows carry them", () => {
    const rows = [{ date: "2026-03-01", amount_spent: 10, impressions: 100, clicks: 3 }]
    expect(chartMeasures(rows, { spend: 310, deliverable: 31_000 }).map((m) => [m.id, m.label, m.planned])).toEqual([
      ["spend", "Spend", 310],
      ["deliverable", "Impressions", 31_000],
      ["clicks", "Clicks", undefined],
    ])
    expect(chartMeasures([{ date: "2026-03-01", cost: 5, clicks: 2 }]).map((m) => m.key)).toEqual(["cost", "clicks"])
    expect(chartMeasures([{ date: "2026-03-01", amount_spent: 5, video_3s_views: 9 }])[1]!.label).toBe("Views")
  })

  it("spreads the planned total evenly over the flight", () => {
    expect(plannedDaily(310, "2026-03-01", "2026-03-31")).toBe(10)
    expect(plannedDaily(undefined, "2026-03-01", "2026-03-31")).toBeNull()
    expect(plannedDaily(310, "2026-03-31", "2026-03-01")).toBeNull()
  })
})
