import { describe, expect, it } from "vitest"

import type { ChannelCoverageEntry } from "@/lib/delivery/channelCoverage"
import {
  bandFromPct,
  cardsPace,
  channelPace,
  glanceChildLabel,
  glanceFamily,
  groupGlanceFamilies,
  groupMetrics,
  plannedFromCards,
  spendRollup,
  stripTotalsFromCoverage,
  worstBand,
} from "@/lib/delivery/clientPace"
import { chartMeasures, chartPair, plannedDaily, rowMeasures } from "@/components/dashboard/delivery/common/ChannelDailyChart"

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

  it("pairs spend bars with the delivered unit as the line", () => {
    const pair = (row: Record<string, string | number>) => {
      const { bar, line } = chartPair(chartMeasures([{ date: "2026-03-01", ...row }]))
      return [bar?.key, line?.key]
    }
    expect(pair({ amount_spent: 5, impressions: 9, clicks: 1 })).toEqual(["amount_spent", "impressions"])
    expect(pair({ cost: 5, clicks: 2 })).toEqual(["cost", "clicks"])
    expect(pair({ impressions: 9, clicks: 1 })).toEqual(["impressions", "clicks"])
    expect(pair({ impressions: 9 })).toEqual(["impressions", undefined])
    // The panel's buy-type line wins over the next measure; one that repeats the bars does not.
    const rows = [{ date: "2026-03-01", amount_spent: 5, impressions: 9, clicks: 1, video_3s_views: 3 }]
    const views = rowMeasures(rows).find((m) => m.key === "video_3s_views")
    expect(chartPair(chartMeasures(rows), views).line?.key).toBe("video_3s_views")
    const impressionsOnly = [{ date: "2026-03-01", impressions: 9, clicks: 1 }]
    const imp = rowMeasures(impressionsOnly).find((m) => m.key === "impressions")
    expect(chartPair(chartMeasures(impressionsOnly), imp).line?.key).toBe("clicks")
  })

  it("spreads the planned total evenly over the flight", () => {
    expect(plannedDaily(310, "2026-03-01", "2026-03-31")).toBe(10)
    expect(plannedDaily(undefined, "2026-03-01", "2026-03-31")).toBeNull()
    expect(plannedDaily(310, "2026-03-31", "2026-03-01")).toBeNull()
  })
})

describe("review fixes", () => {
  const card = (title: string, pct: number, extra: Record<string, unknown> = {}) => ({ title, pct, progress: pct / 100, expected: 100, ...extra })

  it("judges delivery-only cards on the first card, with no spend", () => {
    const pace = cardsPace([card("Impressions delivery", 80), card("Clicks delivery", 120)])
    expect(pace).toMatchObject({ spendIndex: -1, statusIndex: 0, band: "behind", source: null })
    expect(plannedFromCards([{ ...card("Impressions delivery", 80), plannedTotal: 5 }])).toEqual({ spend: undefined, deliverable: 5 })
  })

  it("reads a mixed Spend card with the plan rate tip as estimated (Q487)", () => {
    const pace = cardsPace([
      card("Spend", 60, { titleTooltip: "Estimated from the plan rate (planned media ÷ planned deliverables), capped at planned media." }),
      card("Impressions delivery", 100),
    ])
    expect(pace).toMatchObject({ source: "estimated", statusIndex: 1, band: "on-track" })
    expect(cardsPace([card("Spend", 100, { titleTooltip: "Includes assumed spend for lines with no delivery" })]).source).toBe("as-booked")
  })

  it("bands the whole percent it prints", () => {
    expect(bandFromPct(89.6)).toBe("on-track")
    expect(bandFromPct(114.6)).toBe("over-pacing")
    expect(bandFromPct(89.4)).toBe("behind")
  })

  it("leaves connecting and no source channels out of the strip, as the glance does", () => {
    const totals = stripTotalsFromCoverage(
      [
        entry({ key: "search", deliveredSpend: 100, expectedToDate: 100 }),
        entry({ key: "social-meta", status: "connecting", deliveredSpend: 0, expectedToDate: 500, deliveredImpressions: 0 }),
        entry({ key: "radio", status: "no_source", deliveredSpend: 0, expectedToDate: 300 }),
      ],
      "2026-12-15",
    )
    expect(totals).toMatchObject({ deliveredSpend: 100, expectedSpend: 100 })
  })
})

describe("like figures sit together (Luke 15 Dec)", () => {
  const order = (labels: string[]) => groupMetrics(labels, (l) => l).map((set) => `${set.group}: ${set.items.join(", ")}`)

  it("groups Meta's row into spend, impressions, clicks and conversions", () => {
    expect(order(["Spend", "Impressions", "CPM", "CTR", "CPC", "Conversions", "CVR", "CPA"])).toEqual([
      "spend: Spend",
      "impressions: Impressions, CPM",
      "clicks: CTR, CPC",
      "conversions: Conversions, CVR, CPA",
    ])
  })

  it("puts Search's scattered figures back with their sets", () => {
    expect(order(["Spend", "Clicks", "CPC", "CTR", "Conversions", "CVR", "CPA", "Top Impression Share", "Impressions"])).toEqual([
      "spend: Spend",
      "impressions: Impressions, Top Impression Share",
      "clicks: Clicks, CTR, CPC",
      "conversions: Conversions, CVR, CPA",
    ])
  })

  it("keeps views, revenue and plays with their own sets", () => {
    expect(order(["Views", "CPV", "View rate", "Revenue", "ROAS", "Results", "Cost per result", "Plays", "Cost per play", "Avg delivery"])).toEqual([
      "views: Views, View rate, CPV",
      "conversions: Results, Cost per result, Revenue, ROAS",
      "plays: Plays, Cost per play",
      "other: Avg delivery",
    ])
  })
})
