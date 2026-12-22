/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"

import { ChannelSection } from "../ChannelSection"
import { DeliveryContainer } from "../DeliveryContainer"
import type { ChannelSectionData } from "../channels/types"
import type { LineItemBlockProps } from "../shared/LineItemBlock"
import type { ProgressCardProps } from "../shared/ProgressCard"

const PROGRESS: ProgressCardProps = {
  title: "Spend",
  value: "$1",
  detail: "detail",
  progress: 0.5,
  variance: 0,
  status: "on-track",
}

function lineBlock(name: string): LineItemBlockProps {
  return {
    name,
    fullName: `tooltip-${name.replace(/^LI-/, "")}`,
    progressCards: [PROGRESS, { ...PROGRESS, title: "Impressions" }],
    kpiBand: { tiles: [] },
    chart: {
      kind: "daily-delivery",
      daily: [],
      series: [{ key: "spend", label: "Spend" }],
      asAtDate: null,
    },
  }
}

function emptyAggregate(): ChannelSectionData["aggregate"] {
  return {
    summaryChips: [],
    progressCards: [PROGRESS, PROGRESS],
    kpiBand: { tiles: [] },
    chart: { daily: [], series: [], asAtDate: null },
  }
}

function programmaticChannel(names: string[]): ChannelSectionData {
  return {
    key: "programmatic-display",
    title: "Programmatic Display",
    dateRange: { startISO: "2026-01-01", endISO: "2026-01-31" },
    lastSyncedAt: null,
    connections: [],
    mediaTypeColour: "#000000",
    aggregate: emptyAggregate(),
    lineItems: names.map((name) => ({
      id: name,
      block: lineBlock(name),
    })),
  }
}

function count(html: string, needle: string): number {
  return html.split(needle).length - 1
}

describe.skip("ChannelSection line items (parked until FX2b pack)", () => {
  it("renders three LineItemBlocks expanded with each name appearing once", () => {
    const names = ["LI-Alpha-Unique", "LI-Bravo-Unique", "LI-Charlie-Unique"]
    const html = renderToStaticMarkup(
      <ChannelSection data={programmaticChannel(names)} defaultOpen />,
    )

    expect(html).toContain("Line items (3)")
    for (const name of names) {
      expect(count(html, name), `${name} should appear exactly once`).toBe(1)
      expect(html).toMatch(new RegExp(`<h4[^>]*>${name}</h4>`))
    }
  })
})

describe("ChannelSection programmatic summary", () => {
  it("shows chips and the daily chart above the line list, without mixed deliverable cards", () => {
    const data = programmaticChannel(["LI-Alpha-Unique", "LI-Bravo-Unique"])
    data.aggregate = {
      ...emptyAggregate(),
      summaryChips: [
        { label: "Total spend", value: "$50.00" },
        { label: "Total impressions", value: "10,000" },
        { label: "Avg CPM", value: "$5.00" },
        { label: "Avg delivery", value: "5.0%", caption: "includes modelled spend" },
      ],
      progressCards: [
        { ...PROGRESS, title: "AGGREGATE-SPEND-CARD" },
        { ...PROGRESS, title: "AGGREGATE-DELIVERABLE-CARD" },
      ],
      kpiBand: { title: "AGGREGATE-KPI-BAND", tiles: [] },
      chart: {
        daily: [{ date: "2026-03-01", amount_spent: 10, impressions: 100 }],
        series: [
          { key: "amount_spent", label: "Spend" },
          { key: "impressions", label: "Impressions" },
        ],
        asAtDate: "2026-03-15",
      },
    }

    const html = renderToStaticMarkup(<ChannelSection data={data} defaultOpen />)

    expect(html).toContain("Total spend")
    expect(html).toContain("$50.00")
    expect(html).toContain("includes modelled spend")
    expect(html).toContain("Daily delivery")
    expect(html).toContain('data-chart-measure="spend"')
    expect(html).toContain('data-chart-line="impressions"')
    expect(html).toContain("Line items (2)")
    expect(html).toContain("LI-Alpha-Unique")
    expect(html).toContain("LI-Bravo-Unique")
    expect(html).not.toContain("AGGREGATE-SPEND-CARD")
    expect(html).not.toContain("AGGREGATE-DELIVERABLE-CARD")
    expect(html).not.toContain("AGGREGATE-KPI-BAND")
  })
})

describe("ChannelSection flat panel (Q481 to Q488)", () => {
  function socialChannel(): ChannelSectionData {
    return {
      key: "social-meta",
      title: "Social · Meta",
      dateRange: { startISO: "2026-03-01", endISO: "2026-03-31" },
      lastSyncedAt: null,
      connections: [{ label: "Meta", tone: "meta" }],
      mediaTypeColour: "#49C7EB",
      aggregate: {
        summaryChips: [],
        progressCards: [
          { ...PROGRESS, title: "Spend delivery", value: "$29,046", pct: 99.7, expected: 29_143, plannedTotal: 93_689 },
          { ...PROGRESS, title: "Impressions delivery", value: "6,085,722", pct: 168, expected: 3_620_000, plannedTotal: 11_600_000 },
        ],
        kpiBand: {
          tiles: [
            { label: "CPM", value: "$4.77" },
            { label: "CVR", value: "0.00%" },
            { label: "CPA", value: null, emptyHint: "not-tracked" },
          ],
        },
        chart: { daily: [{ date: "2026-03-01", amount_spent: 10, impressions: 100 }], series: [], asAtDate: "2026-03-15" },
      },
      lineItems: ["LI-A", "LI-B"].map((name) => ({ id: name, block: lineBlock(name) })),
    }
  }

  it("shows a large percent of expected, Pacing words and no dead buttons", () => {
    const html = renderToStaticMarkup(<ChannelSection data={socialChannel()} defaultOpen />)
    expect(html).toContain("100%")
    expect(html).toContain("of expected to date")
    expect(html).toContain('data-pace-band="on-track"')
    expect(html).toContain("On track")
    expect(html).not.toContain("Off pace")
    expect(html).not.toContain("Export image")
    expect(html).not.toContain("Copy link")
    expect(html).toContain("Meta, not yet synced")
    // Bars take the media type colour.
    expect(html).toContain("fill:#49C7EB")
  })

  it("sets like figures together: CPM sits with impressions, CTR and CPC with clicks", () => {
    const data = socialChannel()
    data.aggregate.kpiBand.tiles = [
      { label: "CPM", value: "$4.77" },
      { label: "CTR", value: "1.1%" },
      { label: "CPC", value: "$0.40" },
      { label: "Conversions", value: "851" },
      { label: "CVR", value: "1.66%" },
      { label: "CPA", value: "$19.84" },
    ]
    const html = renderToStaticMarkup(<ChannelSection data={data} defaultOpen />)
    const at = (needle: string) => html.indexOf(needle)
    expect(at('data-metric-group="spend"')).toBeGreaterThan(-1)
    expect(at('data-metric-group="impressions"')).toBeGreaterThan(at('data-metric-group="spend"'))
    expect(at('data-kpi-cell="CPM"')).toBeGreaterThan(at('data-metric-group="impressions"'))
    expect(at('data-metric-group="clicks"')).toBeGreaterThan(at('data-kpi-cell="CPM"'))
    expect(at('data-kpi-cell="CPC"')).toBeGreaterThan(at('data-kpi-cell="CTR"'))
    expect(at('data-metric-group="conversions"')).toBeGreaterThan(at('data-kpi-cell="CPC"'))
    expect(at('data-kpi-cell="CPA"')).toBeGreaterThan(at('data-kpi-cell="CVR"'))
  })

  it("hides KPI tiles with nothing to show (Q488)", () => {
    const html = renderToStaticMarkup(<ChannelSection data={socialChannel()} defaultOpen />)
    expect(html).toContain('data-kpi-cell="CPM"')
    expect(html).not.toContain('data-kpi-cell="CVR"')
    expect(html).not.toContain('data-kpi-cell="CPA"')
  })

  it("reads a partner file with views and $0 as Spend not reported, judged on views (Q484)", () => {
    const data = socialChannel()
    data.key = "programmatic-video"
    data.connections = [{ label: "Channel Factory (partner file)", tone: "partner-file" }]
    data.aggregate.progressCards = [
      { ...PROGRESS, title: "Spend delivery", value: "$0", pct: 0, expected: 30_000 },
      { ...PROGRESS, title: "Views delivery", value: "702,770", pct: 234, expected: 300_000 },
    ]
    data.lineItems = []
    const html = renderToStaticMarkup(<ChannelSection data={data} defaultOpen />)
    expect(html).toContain("Spend not reported")
    expect(html).toContain('data-pace-band="over-pacing"')
    expect(html).not.toContain('data-pace-band="behind"')
  })

  it("judges estimated spend on delivery and labels it Estimated (Q485, Q487)", () => {
    const data = socialChannel()
    data.key = "digital-display"
    data.aggregate.progressCards = [
      { ...PROGRESS, title: "Estimated spend", value: "$50,300", pct: 102, expected: 49_400 },
      { ...PROGRESS, title: "Impressions delivery", value: "3,110,000", pct: 311, expected: 1_000_000 },
    ]
    const html = renderToStaticMarkup(<ChannelSection data={data} defaultOpen />)
    expect(html).toContain('data-spend-source="estimated"')
    expect(html).toContain('data-pace-band="over-pacing"')
  })
})

describe.skip("DeliveryContainer (parked until FX2b pack)", () => {
  it("opens every channel section by default", () => {
    const a = programmaticChannel(["LI-One-Unique"])
    const b: ChannelSectionData = {
      ...programmaticChannel(["LI-Two-Unique"]),
      key: "digital-display",
      title: "Digital Display",
    }
    const html = renderToStaticMarkup(<DeliveryContainer channels={[a, b]} />)
    expect(html).toMatch(/<h4[^>]*>LI-One-Unique<\/h4>/)
    expect(html).toMatch(/<h4[^>]*>LI-Two-Unique<\/h4>/)
  })
})
