/**
 * `deliveryScheduleByMBA` (client.ts) must use the SAME booked/approved/completed filter as the
 * spend-by-media-type / spend-by-campaign charts, so a cancelled campaign can't feed `totalSpend`
 * while being correctly excluded from the charts.
 */
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, it, vi } from "vitest"

import { buildClientDashboardDataFromVersions } from "../client"
import { slugifyClientName } from "../shared"
import { australianFyStartYearForDate } from "@/lib/finance/months"
import { CLIENT_ALL_TIME_END, CLIENT_ALL_TIME_START } from "@/lib/dashboard/clientDateRange"

const CLIENT_TS = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../client.ts"), "utf8")

function getClientDashboardDataSource(): string {
  const start = CLIENT_TS.indexOf("export async function getClientDashboardData")
  expect(start).toBeGreaterThanOrEqual(0)
  const next = CLIENT_TS.indexOf("\nexport async function", start + 1)
  return CLIENT_TS.slice(start, next === -1 ? undefined : next)
}

const CLIENT_NAME = "Acme Co"

function version(overrides: Record<string, any>): Record<string, any> {
  return {
    mp_client_name: CLIENT_NAME,
    version_number: 1,
    campaign_name: "Campaign",
    campaign_start_date: "2025-08-01",
    campaign_end_date: "2025-08-31",
    mp_campaignbudget: "0",
    published_at: "2025-08-01T00:00:00.000Z",
    ...overrides,
  }
}

function typesShapeEntry(amount: string): any {
  return {
    monthYear: "August 2025",
    mediaTypes: [{ mediaType: "Television", lineItems: [{ amount }] }],
  }
}

describe("buildClientDashboardDataFromVersions — deliveryScheduleByMBA campaign filter", () => {
  it("excludes a cancelled campaign's delivery schedule from totalSpend (same set as charts)", () => {
    const targetSlugs = new Set([slugifyClientName(CLIENT_NAME)])

    const bookedVersion = version({
      mba_number: "MBA-100",
      campaign_status: "booked",
      campaign_name: "Booked Campaign",
      deliverySchedule: [typesShapeEntry("$1,000.00")],
    })
    const cancelledVersion = version({
      mba_number: "MBA-200",
      campaign_status: "cancelled",
      campaign_name: "Cancelled Campaign",
      deliverySchedule: [typesShapeEntry("$5,000.00")],
    })

    const dashboard = buildClientDashboardDataFromVersions(
      targetSlugs,
      [bookedVersion, cancelledVersion],
      {
        fallbackClient: null,
        totalCampaignsYTDFromMaster: null,
        urlSlug: "acme-co",
        financialYearStartYear: 2025,
      },
    )

    expect(dashboard).not.toBeNull()
    const chartTotal = (dashboard!.spendByMediaType ?? []).reduce((sum, row) => sum + row.amount, 0)

    // Chart was already correctly scoped to booked/approved/completed campaigns.
    expect(chartTotal).toBeCloseTo(1000, 2)

    // totalSpend must reflect the SAME campaign set as the charts (booked only) — not the
    // cancelled campaign's $5,000 on top.
    expect(dashboard!.totalSpend).toBeCloseTo(1000, 2)
    expect(dashboard!.totalSpend).toBeCloseTo(chartTotal, 2)
  })

  it("still counts a 'costs'-shape booked campaign's media (regression check alongside the filter fix)", () => {
    const targetSlugs = new Set([slugifyClientName(CLIENT_NAME)])

    const bookedCostsVersion = version({
      mba_number: "MBA-300",
      campaign_status: "approved",
      campaign_name: "Costs Shape Campaign",
      deliverySchedule: [
        {
          monthYear: "August 2025",
          mediaCosts: { television: "$2,000.00", bvod: "$500.00" },
          mediaTotal: "$2,500.00",
          feeTotal: "$300.00",
          totalAmount: "$2,800.00",
        },
      ],
    })

    const dashboard = buildClientDashboardDataFromVersions(
      targetSlugs,
      [bookedCostsVersion],
      {
        fallbackClient: null,
        totalCampaignsYTDFromMaster: null,
        urlSlug: "acme-co",
        financialYearStartYear: 2025,
      },
    )

    expect(dashboard).not.toBeNull()
    const chartTotal = (dashboard!.spendByMediaType ?? []).reduce((sum, row) => sum + row.amount, 0)

    // Media (2,500) must appear in the chart, not just the 300 fee.
    expect(chartTotal).toBeCloseTo(2500, 2)
    expect(dashboard!.totalSpend).toBeCloseTo(2500, 2) // media only (Q943)
  })

  it("lists only campaigns whose flight overlaps the requested range (live/planning/completed still vs today)", () => {
    const targetSlugs = new Set([slugifyClientName(CLIENT_NAME)])
    const overlapping = version({
      mba_number: "MBA-OVER",
      campaign_status: "booked",
      campaign_name: "Overlaps FY",
      campaign_start_date: "2026-01-01",
      campaign_end_date: "2026-12-31",
    })
    const outside = version({
      mba_number: "MBA-OUT",
      campaign_status: "booked",
      campaign_name: "Outside FY",
      campaign_start_date: "2025-01-01",
      campaign_end_date: "2025-06-30",
    })

    const dashboard = buildClientDashboardDataFromVersions(targetSlugs, [overlapping, outside], {
      fallbackClient: null,
      totalCampaignsYTDFromMaster: null,
      urlSlug: "acme-co",
      rangeStartISO: "2026-07-01",
      rangeEndISO: "2027-06-30",
    })

    expect(dashboard).not.toBeNull()
    const names = [
      ...dashboard!.liveCampaignsList,
      ...dashboard!.planningCampaignsList,
      ...dashboard!.completedCampaignsList,
    ].map((c) => c.campaignName)
    expect(names).toContain("Overlaps FY")
    expect(names).not.toContain("Outside FY")
  })

  it("keeps a planned (not booked) campaign that has started in the planned list, never dropping it", () => {
    const today = new Date()
    const ymd = (d: Date) => d.toISOString().slice(0, 10)
    const started = version({
      mba_number: "MBA-PLANNED",
      campaign_status: "planned",
      campaign_name: "Planned, started",
      campaign_start_date: ymd(new Date(today.getTime() - 10 * 86_400_000)),
      campaign_end_date: ymd(new Date(today.getTime() + 30 * 86_400_000)),
    })
    const dashboard = buildClientDashboardDataFromVersions(new Set([slugifyClientName(CLIENT_NAME)]), [started], {
      fallbackClient: null,
      totalCampaignsYTDFromMaster: null,
      urlSlug: "acme-co",
      rangeStartISO: CLIENT_ALL_TIME_START,
      rangeEndISO: CLIENT_ALL_TIME_END,
    })
    expect(dashboard!.planningCampaignsList.map((c) => c.campaignName)).toEqual(["Planned, started"])
    expect(dashboard!.liveCampaignsList).toEqual([])
  })

  it("omitted range pins totalSpend to current AU FY, not all-time", () => {
    const year = australianFyStartYearForDate(new Date())
    const targetSlugs = new Set([slugifyClientName(CLIENT_NAME)])
    const inFy = version({
      mba_number: "MBA-INFY",
      campaign_status: "booked",
      campaign_name: "In current FY",
      campaign_start_date: `${year}-07-01`,
      campaign_end_date: `${year}-07-31`,
      deliverySchedule: [
        {
          monthYear: `July ${year}`,
          mediaTypes: [{ mediaType: "Television", lineItems: [{ amount: "$400.00" }] }],
        },
      ],
    })
    const priorFy = version({
      mba_number: "MBA-PRIOR",
      campaign_status: "booked",
      campaign_name: "Prior FY",
      campaign_start_date: `${year - 1}-08-01`,
      campaign_end_date: `${year - 1}-08-31`,
      deliverySchedule: [
        {
          monthYear: `August ${year - 1}`,
          mediaTypes: [{ mediaType: "Television", lineItems: [{ amount: "$1,000.00" }] }],
        },
      ],
    })

    const implicit = buildClientDashboardDataFromVersions(targetSlugs, [inFy, priorFy], {
      fallbackClient: null,
      totalCampaignsYTDFromMaster: null,
      urlSlug: "acme-co",
    })
    const explicitCurrentFy = buildClientDashboardDataFromVersions(targetSlugs, [inFy, priorFy], {
      fallbackClient: null,
      totalCampaignsYTDFromMaster: null,
      urlSlug: "acme-co",
      financialYearStartYear: year,
    })
    const allTime = buildClientDashboardDataFromVersions(targetSlugs, [inFy, priorFy], {
      fallbackClient: null,
      totalCampaignsYTDFromMaster: null,
      urlSlug: "acme-co",
      rangeStartISO: CLIENT_ALL_TIME_START,
      rangeEndISO: CLIENT_ALL_TIME_END,
    })

    expect(implicit).not.toBeNull()
    expect(explicitCurrentFy).not.toBeNull()
    expect(allTime).not.toBeNull()
    expect(implicit!.totalSpend).toBeCloseTo(400, 2)
    expect(implicit!.totalSpend).toBeCloseTo(explicitCurrentFy!.totalSpend, 2)
    expect(allTime!.totalSpend).toBeCloseTo(1400, 2)
    expect(implicit!.totalSpend).not.toBeCloseTo(allTime!.totalSpend, 2)
  })

  it("counts the post-cutover published version, not the older frozen row", () => {
    const targetSlugs = new Set([slugifyClientName("The Y")])
    const frozen = version({
      id: 13,
      mba_number: "TheY001",
      version_number: 13,
      campaign_status: "planned",
      published_at: "2025-01-01T00:00:00.000Z",
      mp_client_name: "The Y",
      client_id: 7,
      campaign_name: "The Y frozen",
      deliverySchedule: [typesShapeEntry("$9,000.00")],
    })
    const postCutover = version({
      id: 15,
      mba_number: "TheY001",
      version_number: 15,
      campaign_status: "approved",
      published_at: "2026-08-01T00:00:00.000Z",
      mp_client_name: "The Y",
      client_id: 7,
      campaign_name: "The Y campaign",
      deliverySchedule: [typesShapeEntry("$2,000.00")],
    })

    const dashboard = buildClientDashboardDataFromVersions(targetSlugs, [frozen, postCutover], {
      fallbackClient: null,
      totalCampaignsYTDFromMaster: null,
      urlSlug: "the-y",
      publishedByMba: new Map([["they001", 15]]),
      publishedVersionIdByMba: new Map([["they001", 15]]),
      financialYearStartYear: 2025,
      targetClientId: 7,
    })

    expect(dashboard).not.toBeNull()
    expect(dashboard!.allCampaigns).toHaveLength(1)
    expect(dashboard!.allCampaigns[0]?.version_number).toBe(15)
    expect(dashboard!.allCampaigns[0]?.status).toBe("approved")
    expect(dashboard!.allCampaigns[0]?.mbaNumber).toBe("TheY001")
    const media = (dashboard!.spendByMediaType ?? []).reduce((sum, row) => sum + row.amount, 0)
    expect(media).toBeCloseTo(2000, 2)
  })
})

describe("getClientDashboardData client group lookup", () => {
  it("reads clients via readClientsList and parseXanoListPayload(result.body), not the Xano collection URL", () => {
    const src = getClientDashboardDataSource()
    expect(src).toContain("readClientsList")
    expect(src).toContain("parseXanoListPayload(result.body)")
    expect(src).toContain("loadClientDashboardPlanRows")
    expect(src).toContain("clientIdsFromGroup")
    expect(src).not.toMatch(/readPlanVersions\s*\(/)
    expect(src).not.toMatch(/getXanoClientsCollectionUrl\s*\(/)
    expect(src).not.toMatch(/apiClient\.get\(clientsUrl\)/)
  })

  it('defaults campaignScope to "row"; admin hub must opt into "group"', () => {
    const src = getClientDashboardDataSource()
    expect(src).toMatch(/campaignScope\s*=\s*options\?\.campaignScope\s*\?\?\s*["']row["']/)
    const hubPage = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../../../../app/client/[slug]/page.tsx"),
      "utf8",
    )
    expect(hubPage).toMatch(/campaignScope:\s*["']group["']/)
  })
})

describe("buildClientDashboardDataFromVersions — tenant per-row (not group union)", () => {
  const golfFy = {
    fallbackClient: null,
    totalCampaignsYTDFromMaster: null,
    urlSlug: "golf-australia",
    financialYearStartYear: 2025,
  } as const

  const golf001 = version({
    mba_number: "golf001",
    client_id: 19,
    mp_client_name: "Golf Australia",
    campaign_status: "booked",
    campaign_name: "Golf Australia campaign",
  })
  const golfd001 = version({
    mba_number: "golfd001",
    client_id: 46,
    mp_client_name: "Golf Australia - Self Run Campaigns",
    campaign_status: "booked",
    campaign_name: "Golf Direct campaign",
  })
  const penfoldsMain = version({
    mba_number: "penfold001",
    client_id: 25,
    mp_client_name: "Penfolds",
    campaign_status: "booked",
    campaign_name: "Penfolds campaign",
  })
  const penfoldsPr = version({
    mba_number: "penfold021",
    client_id: 44,
    mp_client_name: "Penfolds - PR Campaigns",
    campaign_status: "booked",
    campaign_name: "Penfolds PR campaign",
  })

  it("row 19 lists golf001 only; row 46 lists golfd001 only", () => {
    const golfName = new Set([slugifyClientName("Golf Australia")])
    const directName = new Set([slugifyClientName("Golf Australia - Self Run Campaigns")])

    const row19 = buildClientDashboardDataFromVersions(golfName, [golf001, golfd001], {
      ...golfFy,
      targetClientId: 19,
    })
    const row46 = buildClientDashboardDataFromVersions(directName, [golf001, golfd001], {
      ...golfFy,
      urlSlug: "golf-australia-self-run-campaigns",
      targetClientId: 46,
    })

    expect(row19).not.toBeNull()
    expect(row46).not.toBeNull()
    expect(row19!.allCampaigns.map((c) => c.mbaNumber)).toEqual(["golf001"])
    expect(row46!.allCampaigns.map((c) => c.mbaNumber)).toEqual(["golfd001"])
  })

  it("penfolds (25) and penfolds-pr-campaigns (44) no longer union", () => {
    const penfoldsName = new Set([slugifyClientName("Penfolds")])
    const prName = new Set([slugifyClientName("Penfolds - PR Campaigns")])
    const versions = [penfoldsMain, penfoldsPr]

    const row25 = buildClientDashboardDataFromVersions(penfoldsName, versions, {
      ...golfFy,
      urlSlug: "penfolds",
      targetClientId: 25,
    })
    const row44 = buildClientDashboardDataFromVersions(prName, versions, {
      ...golfFy,
      urlSlug: "penfolds-pr-campaigns",
      targetClientId: 44,
    })

    expect(row25!.allCampaigns.map((c) => c.mbaNumber)).toEqual(["penfold001"])
    expect(row44!.allCampaigns.map((c) => c.mbaNumber)).toEqual(["penfold021"])
  })
})

describe("buildClientDashboardDataFromVersions — Melbourne days and repeated names", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  const opts = {
    fallbackClient: null,
    totalCampaignsYTDFromMaster: null,
    urlSlug: "acme-co",
    rangeStartISO: CLIENT_ALL_TIME_START,
    rangeEndISO: CLIENT_ALL_TIME_END,
  }

  it("C-821: a campaign stays Live all of its last day and is Live from the start of its first day (Melbourne)", () => {
    const run = (nowUtc: string) => {
      vi.useFakeTimers({ now: new Date(nowUtc), toFake: ["Date"] })
      const ending = version({
        mba_number: "MBA-END",
        campaign_status: "booked",
        campaign_name: "Ends 31 Dec",
        campaign_start_date: "2026-12-01",
        campaign_end_date: "2026-12-31",
      })
      const starting = version({
        mba_number: "MBA-START",
        campaign_status: "booked",
        campaign_name: "Starts 31 Dec",
        campaign_start_date: "2026-12-31",
        campaign_end_date: "2027-01-31",
      })
      const dashboard = buildClientDashboardDataFromVersions(
        new Set([slugifyClientName(CLIENT_NAME)]),
        [ending, starting],
        opts,
      )!
      return {
        live: dashboard.liveCampaignsList.map((c) => c.campaignName).sort(),
        completed: dashboard.completedCampaignsList.map((c) => c.campaignName),
      }
    }
    // 31 Dec 3pm Melbourne (04:00 UTC): both live.
    expect(run("2026-12-31T04:00:00.000Z")).toEqual({ live: ["Ends 31 Dec", "Starts 31 Dec"], completed: [] })
    // 31 Dec 9am Melbourne (30 Dec 22:00 UTC): both live, the new one included.
    expect(run("2026-12-30T22:00:00.000Z")).toEqual({ live: ["Ends 31 Dec", "Starts 31 Dec"], completed: [] })
    // 1 Jan 9am Melbourne: the December campaign has ended.
    expect(run("2026-12-31T22:00:00.000Z")).toEqual({ live: ["Starts 31 Dec"], completed: ["Ends 31 Dec"] })
  })

  it("C-822: two campaigns with one name keep their own months and chart rows", () => {
    vi.useFakeTimers({ now: new Date("2025-09-15T02:00:00.000Z"), toFake: ["Date"] })
    const a = version({
      mba_number: "MBA-A",
      campaign_status: "booked",
      campaign_name: "Same Name",
      deliverySchedule: [typesShapeEntry("$1,000.00")],
    })
    const b = version({
      mba_number: "MBA-B",
      campaign_status: "booked",
      campaign_name: "Same Name",
      deliverySchedule: [typesShapeEntry("$3,000.00")],
    })
    const dashboard = buildClientDashboardDataFromVersions(new Set([slugifyClientName(CLIENT_NAME)]), [a, b], {
      ...opts,
      financialYearStartYear: 2025,
      rangeStartISO: undefined,
      rangeEndISO: undefined,
    })!
    expect(
      dashboard.spendByCampaign.map((row) => [row.campaignName, row.mbaNumber, row.amount]).sort(),
    ).toEqual([
      ["Same Name (MBA-A)", "MBA-A", 1000],
      ["Same Name (MBA-B)", "MBA-B", 3000],
    ])
    const august = dashboard.monthlySpendByCampaign.flatMap((m) => m.data)
    expect(august.map((row) => [row.mbaNumber, row.amount]).sort()).toEqual([
      ["MBA-A", 1000],
      ["MBA-B", 3000],
    ])
  })

  it("C-824: card expected counts to Melbourne yesterday, like the campaign page strip", () => {
    vi.useFakeTimers({ now: new Date("2026-12-22T02:00:00.000Z"), toFake: ["Date"] })
    const dec = version({
      mba_number: "MBA-DEC",
      campaign_status: "booked",
      campaign_name: "December",
      campaign_start_date: "2026-12-01",
      campaign_end_date: "2026-12-31",
      deliverySchedule: [{ monthYear: "December 2026", mediaCosts: { socialMedia: "$3,100.00" }, mediaTotal: "$3,100.00" }],
    })
    const dashboard = buildClientDashboardDataFromVersions(new Set([slugifyClientName(CLIENT_NAME)]), [dec], opts)!
    // 21 of 31 days: $2,100 (to today would be $2,200).
    expect(dashboard.liveCampaignsList[0]?.expectedSpendToDate).toBeCloseTo(2100, 2)
  })
})
