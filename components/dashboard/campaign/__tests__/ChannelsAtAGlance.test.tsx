/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"

import {
  channelCoverage,
  type ChannelCoverageBuckets,
  type ChannelCoverageEntry,
} from "@/lib/delivery/channelCoverage"
import { ChannelsAtAGlance } from "../ChannelsAtAGlance"

function entry(partial: Partial<ChannelCoverageEntry> & Pick<ChannelCoverageEntry, "key" | "label" | "status">): ChannelCoverageEntry {
  return {
    colour: "var(--channel-social)",
    plannedSpend: 10_000,
    plannedImpressions: 100_000,
    deliveredSpend: 2_000,
    deliveredImpressions: 20_000,
    spendModelled: false,
    startsOn: null,
    deliveryStatus: "on-track",
    impressionsStatus: "on-track",
    deliverableLabel: "Impressions",
    ...partial,
  }
}

describe("ChannelsAtAGlance (Q480 by family, closed by default)", () => {
  it("groups by family in Pacing's order with every family closed", () => {
    const html = renderToStaticMarkup(
      <ChannelsAtAGlance
        todayISO="2026-10-12"
        entries={[
          entry({ key: "programmatic-display:dv360", label: "Prog Display · DV360", status: "reporting", deliveredSpend: 90, expectedToDate: 100 }),
          entry({ key: "social-meta", label: "Social · Meta", status: "reporting", deliveredSpend: 99, expectedToDate: 100 }),
          entry({ key: "social-tiktok", label: "Social · TikTok", status: "reporting", deliveredSpend: 54, expectedToDate: 100 }),
          entry({ key: "search", label: "Search", status: "reporting", deliveredSpend: 103, expectedToDate: 100 }),
        ]}
      />,
    )
    expect(html).toContain("Channels at a glance")
    expect(html).toContain("4 channels. Delivered vs expected to date.")
    const search = html.indexOf(">Search<")
    const social = html.indexOf('data-glance-family="social"')
    const prog = html.indexOf(">Programmatic<")
    expect(search).toBeGreaterThan(-1)
    expect(social).toBeGreaterThan(search)
    expect(prog).toBeGreaterThan(social)
    // Closed: the family row only, with its worst channel and a count.
    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toContain('data-coverage-key="social-meta"')
    expect(html).toContain("2 channels")
    expect(html).toContain('data-pace-band="behind"')
    expect(html).toContain("1 of 2")
    // Single channel families show their one row.
    expect(html).toContain('data-coverage-key="search"')
    expect(html).toContain('data-coverage-key="programmatic-display:dv360"')
    expect(html).toContain("Display · DV360")
  })

  it("uses Pacing's words and bands: On track at 98%, Behind at 44%, Over pacing at 139%", () => {
    const at = (delivered: number) =>
      renderToStaticMarkup(
        <ChannelsAtAGlance
          todayISO="2026-10-12"
          entries={[entry({ key: "social-meta", label: "Social · Meta", status: "reporting", deliveredSpend: delivered, expectedToDate: 100, plannedSpend: 300 })]}
        />,
      )
    expect(at(98)).toContain('data-pace-band="on-track"')
    expect(at(98)).toContain("98%")
    expect(at(44)).toContain('data-pace-band="behind"')
    expect(at(112)).toContain('data-pace-band="ahead"')
    expect(at(139)).toContain('data-pace-band="over-pacing"')
    expect(at(139)).toContain("Over pacing")
    expect(at(44)).not.toContain("Off pace")
  })

  it("colours the bar with the channel's media type colour (Q481)", () => {
    const html = renderToStaticMarkup(
      <ChannelsAtAGlance
        entries={[entry({ key: "search", label: "Search", status: "reporting", colour: "rgb(181, 211, 55)", deliveredSpend: 50, expectedToDate: 100 })]}
      />,
    )
    expect(html).toContain("fill:rgb(181, 211, 55)")
  })

  it("judges estimated spend on delivery and labels it Estimated (Q485, Q487)", () => {
    const html = renderToStaticMarkup(
      <ChannelsAtAGlance
        todayISO="2026-10-12"
        entries={[
          entry({
            key: "digital-display",
            label: "Digital Display",
            status: "reporting",
            deliveredSpend: 102,
            expectedToDate: 100,
            spendEstimated: true,
            deliveredImpressions: 311,
            expectedImpressions: 100,
          }),
        ]}
      />,
    )
    expect(html).toContain('data-spend-source="estimated"')
    expect(html).toContain("Estimated")
    expect(html).toContain('data-pace-band="over-pacing"')
    expect(html).toContain("311%")
    expect(html).not.toContain("modelled")
  })

  it("shows Spend not reported for a partner file and judges it on views (Q484)", () => {
    const html = renderToStaticMarkup(
      <ChannelsAtAGlance
        todayISO="2026-10-12"
        entries={[
          entry({
            key: "programmatic-video:channel factory",
            label: "Prog Video · Channel Factory",
            status: "reporting",
            deliveredSpend: null,
            spendNotReported: true,
            expectedToDate: 30_000,
            deliveredImpressions: 702_770,
            expectedImpressions: 300_000,
            deliverableLabel: "Views",
          }),
        ]}
      />,
    )
    expect(html).toContain("Spend not reported")
    expect(html).toContain("234%")
    expect(html).toContain("702,770 views")
    expect(html).not.toContain('data-pace-band="behind"')
  })

  it("shows Connecting and Awaiting first report without a bar", () => {
    const html = renderToStaticMarkup(
      <ChannelsAtAGlance
        entries={[entry({ key: "social-reddit", label: "Social · Reddit", status: "connecting", deliveredSpend: 0, deliveredImpressions: 0 })]}
      />,
    )
    expect(html).toContain("Connecting")
    expect(html).toContain("Awaiting first report")
    expect(html).not.toContain('data-progress="true"')
  })

  it("shows Newspaper with no source and no pace pill", () => {
    const html = renderToStaticMarkup(
      <ChannelsAtAGlance
        todayISO="2026-10-12"
        entries={[
          entry({ key: "newspaper", label: "Newspaper", status: "no_source", deliveredSpend: null, expectedToDate: 12_952, plannedSpend: 30_000, spendAssumed: false }),
        ]}
      />,
    )
    expect(html).toContain("Newspaper")
    expect(html).toContain("No source")
    expect(html).not.toContain("data-pace-band")
  })

  it("says in period when a date filter narrows the window", () => {
    const html = renderToStaticMarkup(
      <ChannelsAtAGlance
        periodLabel="in period"
        entries={[entry({ key: "social-meta", label: "Social · Meta", status: "reporting", deliveredSpend: 50, expectedToDate: 100 })]}
      />,
    )
    expect(html).toContain("Delivered vs expected in period")
    expect(html).not.toContain("expected to date")
  })

  it("a delivered spend that is not a number is no data, never Behind", () => {
    const html = renderToStaticMarkup(
      <ChannelsAtAGlance
        todayISO="2026-10-12"
        entries={[entry({ key: "social-meta", label: "Social · Meta", status: "reporting", deliveredSpend: Number.NaN, expectedToDate: 100 })]}
      />,
    )
    expect(html).toContain('data-pace-band="no-data"')
    expect(html).not.toContain('data-pace-band="behind"')
  })

  const golfToday = "2026-10-14"

  function emptyBuckets(): ChannelCoverageBuckets {
    return {
      socialLineItems: [],
      searchLineItems: [],
      progDisplayLineItems: [],
      progVideoLineItems: [],
      progOohLineItems: [],
      digitalDisplayLineItems: [],
      digitalVideoLineItems: [],
      digitalAudioLineItems: [],
      bvodLineItems: [],
    }
  }

  function zeroBurstLine(id: string, start: string) {
    return {
      line_item_id: id,
      budget: 0,
      buy_type: "package_inclusions",
      bursts: [{ startDate: start, endDate: "2026-12-31T13:00:00.000Z", budget: 0 }],
    }
  }

  function paidBurstLine(id: string, start: string, budget: number, buyType: string) {
    return {
      line_item_id: id,
      budget,
      buy_type: buyType,
      bursts: [{ startDate: start, endDate: "2026-12-31T13:00:00.000Z", budget }],
    }
  }

  it("shows Not started for golf025 radio instead of On track at $0 of $0", () => {
    const buckets = emptyBuckets()
    buckets.offlineLineItems = [
      ...Array.from({ length: 36 }, (_, index) =>
        zeroBurstLine(`golf025RA${index + 1}`, "2026-10-04T13:00:00.000Z"),
      ),
      paidBurstLine("golf025RA37", "2026-11-15T13:00:00.000Z", 8_000, "spots"),
    ]
    const radio = channelCoverage({
      buckets,
      sections: [],
      todayISO: golfToday,
      channelExpected: [{ key: "radio", expected: 0, planned: 8_000 }],
    }).find((row) => row.key === "radio")
    expect(radio).toBeTruthy()
    const html = renderToStaticMarkup(
      <ChannelsAtAGlance todayISO={golfToday} entries={[radio!]} />,
    )
    expect(html).toContain("Not started")
    expect(html).toContain("Starts 16 Nov 2026")
    expect(html).toContain("As booked")
    expect(html).not.toContain("On track")
  })

  it("shows the paid OOH package start, not the $0 inclusion", () => {
    const buckets = emptyBuckets()
    buckets.offlineLineItems = [
      zeroBurstLine("golf025OH1", "2026-10-31T13:00:00.000Z"),
      paidBurstLine("golf025OH2", "2026-11-21T13:00:00.000Z", 22_000, "package"),
    ]
    const ooh = channelCoverage({
      buckets,
      sections: [],
      todayISO: golfToday,
      channelExpected: [{ key: "ooh", expected: 0, planned: 22_000 }],
    }).find((row) => row.key === "ooh")
    expect(ooh).toBeTruthy()
    const html = renderToStaticMarkup(
      <ChannelsAtAGlance todayISO={golfToday} entries={[ooh!]} />,
    )
    expect(html).toContain("Not started")
    expect(html).toContain("Starts 22 Nov 2026")
    expect(html).not.toContain("Starts 1 Nov 2026")
    expect(html).not.toContain("On track")
  })

  it("shows Not started for a digital group whose paid flight is still ahead", () => {
    const buckets = emptyBuckets()
    buckets.socialLineItems = [
      { ...zeroBurstLine("golf025SM1", "2026-10-04T13:00:00.000Z"), platform: "Meta" },
      { ...paidBurstLine("golf025SM2", "2026-11-15T13:00:00.000Z", 4_000, "cpm"), platform: "Meta" },
    ]
    const meta = channelCoverage({
      buckets,
      sections: [],
      todayISO: golfToday,
    }).find((row) => row.key === "social-meta")
    expect(meta?.status).toBe("connecting")
    const html = renderToStaticMarkup(
      <ChannelsAtAGlance todayISO={golfToday} entries={[meta!]} />,
    )
    expect(html).toContain("Not started")
    expect(html).toContain("Starts 16 Nov 2026")
    expect(html).not.toContain("Awaiting first report")
    expect(html).not.toContain("On track")
  })

  it("keeps On track for an assumed channel that has started and expected above 0", () => {
    const buckets = emptyBuckets()
    buckets.offlineLineItems = [paidBurstLine("golf025RA1", "2026-10-01", 1_000, "spots")]
    const radio = channelCoverage({
      buckets,
      sections: [],
      todayISO: golfToday,
      channelExpected: [{ key: "radio", expected: 400, planned: 1_000 }],
      assumedLines: [
        {
          id: "golf025RA1",
          scheduleKey: "radio",
          plannedMedia: 400,
          buyType: "spots",
          bursts: [
            {
              rawBudget: 400,
              budgetIncludesFees: false,
              clientPaysForMedia: true,
              feePct: 0,
              buyType: "spots",
              startDate: "2026-10-01",
              endDate: "2026-10-01",
            },
          ],
        },
      ],
    }).find((row) => row.key === "radio")
    expect(radio).toBeTruthy()
    const html = renderToStaticMarkup(
      <ChannelsAtAGlance todayISO={golfToday} entries={[radio!]} />,
    )
    expect(html).toContain("On track")
    expect(html).not.toContain("Not started")
  })

})
