import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { describe, it } from "node:test"
import { fileURLToPath } from "node:url"

import { groupLineItemsByMbaGetKey } from "@/lib/data/readMbaPlanDetail"
import { mapPlanVersionFromPostgres } from "@/lib/data/readMediaPlans"
import { computeBurstAmounts } from "@/lib/mediaplan/burstAmounts"
import { generateMediaPlan } from "@/lib/generateMediaPlan"
import { parseMoneyInput } from "@/lib/format/money"
import { PersistedDocError } from "@/lib/docs/buildMbaFromPersisted"
import {
  adServingDollarsFromApprovedSlice,
  buildMediaItemsFromPlanDetail,
} from "@/lib/docs/buildMediaItemsFromPersisted"
import { centsToDollars } from "@/lib/finance/scheduleMonthsSource"

const here = dirname(fileURLToPath(import.meta.url))
const dump = JSON.parse(
  readFileSync(join(here, "fixtures/glenda008-v6.plan.json"), "utf8"),
) as {
  master: { mbaNumber: string; mpClientName: string; publishedVersionId: number }
  version: Record<string, unknown>
  feeSnapshot: Record<string, unknown>
  lineItems: Record<string, unknown>[]
}
const expected = JSON.parse(
  readFileSync(join(here, "fixtures/glenda008-v6.expected.json"), "utf8"),
) as {
  source: string
  channelLineCounts: Record<string, number>
  excelBurstRowCounts: Record<string, number>
  expectedWorkbookSheetNames: string[]
}

const LOGO = readFileSync(
  join(process.cwd(), "public/brand/logo-full-colour.png"),
).toString("base64")

function versionMapped(overrides: Record<string, unknown> = {}) {
  return mapPlanVersionFromPostgres({
    ...dump.version,
    mbaNumber: dump.master.mbaNumber,
    masterId: 260,
    ...overrides,
  })
}

function groupedLines() {
  return groupLineItemsByMbaGetKey(dump.lineItems, {
    versionId: Number(dump.version.id),
    versionNumber: Number(dump.version.versionNumber),
    mbaNumber: dump.master.mbaNumber,
    mpClientName: dump.master.mpClientName,
  })
}

function money(value: unknown): number {
  return parseMoneyInput(value as string | number) ?? 0
}

describe("buildMediaItemsFromPlanDetail", () => {
  it("throws PersistedDocError NOT_APPROVED when the version is unpublished", () => {
    assert.throws(
      () =>
        buildMediaItemsFromPlanDetail({
          versionData: versionMapped({ publishedAt: null }),
          clientName: dump.master.mpClientName,
          lineItems: groupedLines(),
          feeSnapshot: dump.feeSnapshot,
          publishers: [],
          logoBase64: LOGO,
        }),
      (err: unknown) =>
        err instanceof PersistedDocError && err.code === "NOT_APPROVED",
    )
  })

  it("maps glenda008 v6 channels, burstAmounts, and mbaData from the Postgres dump", () => {
    const result = buildMediaItemsFromPlanDetail({
      versionData: versionMapped(),
      clientName: dump.master.mpClientName,
      lineItems: groupedLines(),
      feeSnapshot: dump.feeSnapshot,
      publishers: [],
      logoBase64: LOGO,
    })

    assert.equal(result.header.mbaNumber, "glenda008")
    assert.equal(result.header.planVersion, "6")
    assert.equal(result.header.client, "Glendale Community College")
    assert.equal(result.header.campaignStart, "02/07/2026")
    assert.equal(result.header.campaignEnd, "30/09/2026")

    for (const [key, count] of Object.entries(expected.excelBurstRowCounts)) {
      const rows = result.mediaItems[key as keyof typeof result.mediaItems]
      assert.equal(rows.length, count, `${key} excel burst rows`)
    }

    for (const item of [
      ...result.mediaItems.radio,
      ...result.mediaItems.socialMedia,
      ...result.mediaItems.bvod,
    ]) {
      const amounts = computeBurstAmounts({
        rawBudget: money(item.deliverablesAmount),
        budgetIncludesFees: Boolean(item.budgetIncludesFees),
        clientPaysForMedia: Boolean(item.clientPaysForMedia),
        feePct:
          item.buyType === "cpm"
            ? Number(dump.feeSnapshot.feesocial) || 0
            : 0,
        buyType: item.buyType,
      })
      assert.equal(Number(item.grossMedia), amounts.mediaAmount)
    }

    const production = result.mediaItems.production[0]
    assert.ok(production)
    const prodAmounts = computeBurstAmounts({
      rawBudget: 12_000,
      budgetIncludesFees: false,
      clientPaysForMedia: false,
      feePct: Number(dump.feeSnapshot.feecontentcreator) || 0,
      buyType: "production",
    })
    assert.equal(Number(production.grossMedia), 12_000)
    assert.equal(prodAmounts.mediaAmount, 12_000)
    assert.equal(prodAmounts.feeAmount, 3_000)

    // mbaScopeTotals.grossMedia uses deliveryMediaAmount (client-pays social
    // 20000 is in). Production is excluded from gross and listed separately.
    // Snapshot has no feeradio/feebvod → those channels fee 0.
    // Production fee is always 0 in computeCampaignFinancials.
    assert.equal(result.mbaData.totals.gross_media, 75_500)
    assert.equal(result.mbaData.totals.service_fee, 5_000)
    assert.equal(result.mbaData.totals.production, 12_000)
    void expected.source
  })

  it("generateMediaPlan resolves with the same sheet names; totals cells match mbaData", async () => {
    const result = buildMediaItemsFromPlanDetail({
      versionData: versionMapped(),
      clientName: dump.master.mpClientName,
      lineItems: groupedLines(),
      feeSnapshot: dump.feeSnapshot,
      publishers: [],
      logoBase64: LOGO,
    })
    const workbook = await generateMediaPlan(
      result.header,
      result.mediaItems,
      result.mbaData,
    )
    const names = workbook.worksheets.map((ws) => ws.name)
    assert.deepEqual(names, expected.expectedWorkbookSheetNames)

    const sheet = workbook.getWorksheet("Media Plan")
    assert.ok(sheet)
    assert.ok((sheet.rowCount ?? 0) > 0)

    let foundGross = false
    sheet.eachRow((row) => {
      const label = String(row.getCell(13).value ?? "")
      if (label === "Total Gross Media:") {
        foundGross = true
        assert.equal(Number(row.getCell(14).value), result.mbaData.totals.gross_media)
      }
      if (label === "Service Fee:") {
        assert.equal(Number(row.getCell(14).value), result.mbaData.totals.service_fee)
      }
      if (label === "Production:") {
        assert.equal(Number(row.getCell(14).value), result.mbaData.totals.production)
      }
    })
    assert.equal(foundGross, true)
  })

  it("keeps snapshot fees when a billing blob is also present (glenda008 v6)", () => {
    const result = buildMediaItemsFromPlanDetail({
      versionData: versionMapped({
        legacySchedules: {
          billingSchedule: [{ monthYear: "July 2026", feeTotal: "$99,999.00" }],
        },
      }),
      clientName: dump.master.mpClientName,
      lineItems: groupedLines(),
      feeSnapshot: dump.feeSnapshot,
      publishers: [],
      logoBase64: LOGO,
    })
    assert.equal(result.mbaData.totals.service_fee, 5_000)
  })

  function storedFeeMonths(feeMonthsFollowBilling: boolean | undefined) {
    return buildMediaItemsFromPlanDetail({
      versionData: versionMapped({
        legacySchedules: {
          billingSchedule: [{ monthYear: "July 2026", feeTotal: "$1,000.00" }],
          deliverySchedule: [{ monthYear: "August 2026", feeTotal: "$1,000.00" }],
        },
      }),
      clientName: dump.master.mpClientName,
      lineItems: groupedLines(),
      feeSnapshot: {},
      publishers: [],
      logoBase64: LOGO,
      feeMonthsFollowBilling,
    })
  }

  it("S4 switch on: with no snapshot rates the Service Fee months are the stored billing months", () => {
    const result = storedFeeMonths(true)
    assert.ok(result.mbaData.totals.service_fee > 0)
    assert.deepEqual(result.serviceMonthWeights.fee, { "July 2026": 1000 })
  })

  it("S4 switch off (or absent): the stored delivery months, as before S4", () => {
    assert.deepEqual(storedFeeMonths(false).serviceMonthWeights.fee, { "August 2026": 1000 })
    assert.deepEqual(storedFeeMonths(undefined).serviceMonthWeights.fee, { "August 2026": 1000 })
  })

  it("C-386: with no billing rows the Ad Serving months follow the stored billing blob when the switch is on, delivery when off", () => {
    const build = (feeMonthsFollowBilling: boolean) =>
      buildMediaItemsFromPlanDetail({
        versionData: versionMapped({
          legacySchedules: {
            billingSchedule: [{ monthYear: "July 2026", adservingTechFees: "$235.00" }],
            deliverySchedule: [{ monthYear: "August 2026", adservingTechFees: "$235.00" }],
          },
        }),
        clientName: dump.master.mpClientName,
        lineItems: groupedLines(),
        feeSnapshot: dump.feeSnapshot,
        publishers: [],
        logoBase64: LOGO,
        // Ad serving total from the slice; its line is not on the plan, so no slice shape.
        approvedSlice: { lines: [{ lineItemId: "not-on-plan", adservingCents: 23_500 }] },
        feeMonthsFollowBilling,
      })
    const on = build(true)
    assert.equal(on.mbaData.totals.adserving, 235)
    assert.deepEqual(on.serviceMonthWeights.adServing, { "July 2026": 235 })
    assert.deepEqual(build(false).serviceMonthWeights.adServing, { "August 2026": 235 })
  })

  it("S4 switch on: with snapshot rates, a fee override billed in September puts the Service Fee in September only", () => {
    const build = (feeMonthsFollowBilling: boolean) =>
      buildMediaItemsFromPlanDetail({
        versionData: versionMapped(),
        clientName: dump.master.mpClientName,
        lineItems: groupedLines(),
        feeSnapshot: dump.feeSnapshot,
        publishers: [],
        logoBase64: LOGO,
        billingOverrideRows: [
          {
            line_item_id: "glenda008SM1",
            component: "fee",
            mode: "manual",
            months: [
              { month: "2026-07", amount: 0 },
              { month: "2026-08", amount: 0 },
              { month: "2026-09", amount: 5000 },
            ],
            date_basis: "billing",
          },
        ],
        feeMonthsFollowBilling,
      })
    const on = build(true)
    assert.equal(on.mbaData.totals.service_fee, 5_000)
    assert.deepEqual(Object.keys(on.serviceMonthWeights.fee ?? {}).filter((m) => (on.serviceMonthWeights.fee ?? {})[m] > 0), ["September 2026"])
    // Off: delivery months, so July and August carry fee too.
    const off = build(false)
    assert.ok(Object.values(off.serviceMonthWeights.fee ?? {}).filter((v) => v > 0).length > 1)
  })

  it("mba_scope.partial drops excluded social rows; totals equal the slice; note is present", () => {
    const result = buildMediaItemsFromPlanDetail({
      versionData: {
        ...versionMapped(),
        mba_scope: {
          lineItemIds: ["glenda008RA1", "glenda008BV1", "glenda008PROD1"],
          monthYears: null,
          partial: true,
        },
      },
      clientName: dump.master.mpClientName,
      lineItems: groupedLines(),
      feeSnapshot: dump.feeSnapshot,
      publishers: [],
      logoBase64: LOGO,
    })
    assert.equal(result.mediaItems.socialMedia.length, 0)
    assert.ok(result.mediaItems.radio.length > 0)
    assert.ok(result.mediaItems.bvod.length > 0)
    assert.notEqual(result.mbaData.totals.gross_media, 75_500)
    assert.match(
      String(result.mbaData.totals.excluded_from_mba_scope_note ?? ""),
      /^Not in this MBA: /,
    )
  })
})

type Doc3Dump = {
  master: { mbaNumber: string; mpClientName: string }
  version: Record<string, unknown>
  feeSnapshot: Record<string, unknown>
  lineItems: Record<string, unknown>[]
  expectedBlobTotals: { fee: number; adserving: number }
}

function loadDoc3Dump(name: string): Doc3Dump {
  return JSON.parse(readFileSync(join(here, "fixtures", name), "utf8")) as Doc3Dump
}

function detailFromDump(plan: Doc3Dump) {
  return buildMediaItemsFromPlanDetail({
    versionData: mapPlanVersionFromPostgres({
      ...plan.version,
      mbaNumber: plan.master.mbaNumber,
      masterId: 0,
    }),
    clientName: plan.master.mpClientName,
    lineItems: groupLineItemsByMbaGetKey(plan.lineItems, {
      versionId: Number(plan.version.id),
      versionNumber: Number(plan.version.versionNumber),
      mbaNumber: plan.master.mbaNumber,
      mpClientName: plan.master.mpClientName,
    }),
    feeSnapshot: plan.feeSnapshot,
    publishers: [],
    logoBase64: LOGO,
  })
}

describe("buildMediaItemsFromPlanDetail DOC-3 dumps (empty snapshot)", () => {
  it("PENFOLD001 v16 newspaper / ooh / bvod: blob $15 fee, channel rows present", () => {
    const plan = loadDoc3Dump("penfold001-v16.plan.json")
    const result = detailFromDump(plan)
    assert.ok(result.mediaItems.newspaper.length > 0)
    assert.ok(result.mediaItems.ooh.length > 0)
    assert.ok(result.mediaItems.bvod.length > 0)
    assert.equal(result.mbaData.totals.service_fee, plan.expectedBlobTotals.fee)
    assert.equal(result.mbaData.totals.service_fee, 15)
    // December 2025 ($5) sits before campaign start 2026-01-04; full blob still counts it.

  })

  it("golf002 v28 social / prog_video: blob $15,028 fee", () => {
    const plan = loadDoc3Dump("golf002-v28.plan.json")
    const result = detailFromDump(plan)
    assert.ok(result.mediaItems.socialMedia.length > 0)
    assert.ok(result.mediaItems.progVideo.length > 0)
    assert.equal(result.mbaData.totals.service_fee, 15_028)
    assert.equal(result.mbaData.totals.adserving, 0)
  })

  it("hema003 v20 search / social: blob $15,000 fee", () => {
    const plan = loadDoc3Dump("hema003-v20.plan.json")
    const result = detailFromDump(plan)
    assert.ok(result.mediaItems.search.length > 0)
    assert.ok(result.mediaItems.socialMedia.length > 0)
    assert.equal(result.mbaData.totals.service_fee, 15_000)
  })

  it("BICAU001 v14 television / influencers: blob fee and adserving", () => {
    const plan = loadDoc3Dump("bicau001-v14.plan.json")
    const result = detailFromDump(plan)
    assert.ok(result.mediaItems.television.length > 0)
    // Influencers line is a $0 placeholder (empty budget) — correctly dropped
    // from Excel burst rows; the totals block still lists the channel from flags.
    assert.equal(result.mediaItems.influencers.length, 0)
    assert.ok(
      result.mbaData.gross_media.some((row) => row.media_type === "Influencers"),
    )
    assert.equal(result.mbaData.totals.service_fee, 9_852.55)
    assert.equal(result.mbaData.totals.adserving, 3_180.66)
  })
})

describe("published workbook ad serving from the approved slice", () => {
  const slice = {
    totalCents: 23_500,
    lines: [
      {
        lineItemId: "line-a",
        months: ["2026-01"],
        mediaCents: 10_000,
        feeCents: 0,
        adservingCents: 15_000,
        productionCents: 0,
      },
      {
        lineItemId: "line-b",
        months: ["2026-01"],
        mediaCents: 10_000,
        feeCents: 0,
        adservingCents: 8_500,
        productionCents: 0,
      },
    ],
  }

  it("sums per-line cents the same way the persisted MBA does", () => {
    assert.equal(adServingDollarsFromApprovedSlice(null), null)
    assert.equal(adServingDollarsFromApprovedSlice({ lines: [{ mediaCents: 1 }] }), null)
    const expected = centsToDollars(15_000 + 8_500)
    assert.equal(adServingDollarsFromApprovedSlice(slice), expected)
  })

  it("puts that sum on the workbook MBA block and moves ex GST by the same amount", () => {
    const base = {
      versionData: versionMapped(),
      clientName: dump.master.mpClientName,
      lineItems: groupedLines(),
      feeSnapshot: dump.feeSnapshot,
      publishers: [],
      logoBase64: LOGO,
    }
    const without = buildMediaItemsFromPlanDetail(base)
    const withSlice = buildMediaItemsFromPlanDetail({ ...base, approvedSlice: slice })
    const expected = centsToDollars(15_000 + 8_500)
    assert.equal(withSlice.mbaData.totals.adserving, expected)
    assert.equal(
      Math.round((withSlice.mbaData.totals.totals_ex_gst - without.mbaData.totals.totals_ex_gst) * 100),
      Math.round(expected * 100),
    )
  })
})

describe("DOC-1: published workbook fee and ad serving months come from the billing schedule", () => {
  it("passes the billing-basis schedule_months fee months through as exact amounts", () => {
    const base = {
      versionData: versionMapped(),
      clientName: dump.master.mpClientName,
      lineItems: groupedLines(),
      feeSnapshot: dump.feeSnapshot,
      publishers: [],
      logoBase64: LOGO,
    }
    const without = buildMediaItemsFromPlanDetail(base)
    assert.deepEqual(without.serviceMonthAmounts, {})
    assert.ok(without.mbaData.totals.service_fee > 0, "fixture has a fee")
    const withRows = buildMediaItemsFromPlanDetail({
      ...base,
      billingScheduleServiceRows: [
        { lineItemId: "__service__fees", component: "fee", month: "2026-07-01", amountCents: 12_345 },
        { lineItemId: "x1", component: "fee", month: "2026-08-01", amountCents: 1 },
        { lineItemId: "x1", component: "media", month: "2026-08-01", amountCents: 999 },
      ],
    })
    assert.deepEqual(withRows.serviceMonthAmounts.fee, { "July 2026": 123.45, "August 2026": 0.01 })
    // Totals do not move.
    assert.equal(withRows.mbaData.totals.service_fee, without.mbaData.totals.service_fee)
  })
})
