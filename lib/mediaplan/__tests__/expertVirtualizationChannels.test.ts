/**
 * F-28 Phase 2: Expert row virtualization smoke for every channel except OOH
 * (OOH keeps its own fuller file). One table, one row per channel; the same
 * checks the per-channel files ran (Prompt A items 1, 3, 5, 7, 8).
 * Items 5 and 8 never depended on the channel, so they run once.
 */
import "@/lib/testing/bothZones"
import assert from "node:assert/strict"
import test from "node:test"
import { format, startOfDay } from "date-fns"

import {
  mapBvodExpertRowsToStandardLineItems,
  mapCinemaExpertRowsToStandardLineItems,
  mapDigiVideoExpertRowsToStandardLineItems,
  mapDigitalAudioExpertRowsToStandardLineItems,
  mapDigitalDisplayExpertRowsToStandardLineItems,
  mapInfluencersExpertRowsToStandardLineItems,
  mapIntegrationExpertRowsToStandardLineItems,
  mapMagazineExpertRowsToStandardLineItems,
  mapNewspaperExpertRowsToStandardLineItems,
  mapProductionExpertRowsToStandardLineItems,
  mapProgAudioExpertRowsToStandardLineItems,
  mapProgBvodExpertRowsToStandardLineItems,
  mapProgDisplayExpertRowsToStandardLineItems,
  mapProgOohExpertRowsToStandardLineItems,
  mapProgVideoExpertRowsToStandardLineItems,
  mapRadioExpertRowsToStandardLineItems,
  mapSearchExpertRowsToStandardLineItems,
  mapSocialMediaExpertRowsToStandardLineItems,
  mapTvExpertRowsToStandardLineItems,
} from "@/lib/mediaplan/expertChannelMappings"
import {
  reorderExpertRows,
  mergedSpanWidthPx,
} from "@/lib/mediaplan/expertGridInteractions"
import { updateRowAtIndex } from "@/lib/mediaplan/expertGridRowPerf"
import { expertGridParseNum, WEEK_COL_WIDTH_PX } from "@/lib/mediaplan/expertGridShared"
import {
  expertRowCostSplit,
  expertRowGrossCost,
  type ExpertRowCostFields,
} from "@/lib/mediaplan/expertRowCost"
import type {
  BvodExpertScheduleRow,
  CinemaExpertScheduleRow,
  DigiVideoExpertScheduleRow,
  DigitalAudioExpertScheduleRow,
  DigitalDisplayExpertScheduleRow,
  InfluencersExpertScheduleRow,
  IntegrationExpertScheduleRow,
  MagazinesExpertScheduleRow,
  NewspaperExpertScheduleRow,
  ProductionExpertScheduleRow,
  ProgAudioExpertScheduleRow,
  ProgBvodExpertScheduleRow,
  ProgDisplayExpertScheduleRow,
  ProgOohExpertScheduleRow,
  ProgVideoExpertScheduleRow,
  RadioExpertScheduleRow,
  SearchExpertScheduleRow,
  SocialMediaExpertScheduleRow,
  TelevisionExpertScheduleRow,
  ExpertWeeklyValues,
} from "@/lib/mediaplan/expertModeWeeklySchedule"
import {
  OOH_EXPERT_ROW_HEIGHT_PX,
  EXPERT_GRID_ROW_OVERSCAN_DEFAULT,
  expectedMountedRowRange,
  mountedRowCount,
  virtualRowIndexFromOffsetY,
} from "@/lib/mediaplan/oohExpertVirtualization"
import { buildWeeklyGanttColumnsFromCampaign } from "@/lib/utils/weeklyGanttColumns"

const ROW_HEIGHT_PX = OOH_EXPERT_ROW_HEIGHT_PX
const ROW_OVERSCAN = EXPERT_GRID_ROW_OVERSCAN_DEFAULT

const CS = new Date(2026, 0, 1)
const CE = new Date(2026, 11, 31)
const weekColumns = buildWeeklyGanttColumnsFromCampaign(CS, CE)
const weekKeys = weekColumns.map((c) => c.weekKey)
const ymd = (d: Date) => format(startOfDay(d), "yyyy-MM-dd")

type RowBase = ExpertRowCostFields & { id: string }
type Fixed = "id" | "startDate" | "endDate" | "weeklyValues" | "mergedWeekSpans"

type Channel<R extends RowBase> = {
  name: string
  /** Every field of an empty row except the shared ones in `Fixed`. */
  blank: Omit<R, Fixed>
  /** Apply: the channel's expert-to-standard mapper, fee 0. */
  apply: (rows: R[]) => ReadonlyArray<object>
  /** The row's label column (item 1 mark and item 3 reorder key). */
  label: keyof R & string
  /** A second text column item 1 also marks, where the old file did. */
  mark2?: keyof R & string
  buyType: string
  /** Production has no fee: totals use gross cost, not the net/fee split. */
  grossOnly?: boolean
}

const field = (row: object | undefined, key: string): unknown =>
  (row as Record<string, unknown> | undefined)?.[key]

function emptyRow<R extends RowBase>(c: Channel<R>, id: string): R {
  const weeklyValues = {} as ExpertWeeklyValues
  for (const k of weekKeys) weeklyValues[k] = ""
  return {
    id,
    startDate: ymd(CS),
    endDate: ymd(CE),
    ...c.blank,
    weeklyValues,
    mergedWeekSpans: [],
  } as unknown as R
}

const buildRows = <R extends RowBase>(c: Channel<R>, n: number): R[] =>
  Array.from({ length: n }, (_, i) => emptyRow(c, `${c.name}-v-${i}`))

/** Mirrors the grid's containerTotals over the FULL logical array. */
function weeklyTotals<R extends RowBase>(c: Channel<R>, rows: readonly R[]) {
  let sumCost = 0
  let sumQty = 0
  const perWeek: Record<string, number> = {}
  for (const k of weekKeys) perWeek[k] = 0

  for (const row of rows) {
    if (c.grossOnly) {
      sumCost += expertRowGrossCost(row, weekKeys)
    } else {
      const { net, fee } = expertRowCostSplit(row, weekKeys, 0)
      sumCost += net + fee
    }
    for (const k of weekKeys) {
      const q = expertGridParseNum(row.weeklyValues[k])
      perWeek[k] += q
      sumQty += q
    }
    for (const span of row.mergedWeekSpans ?? []) {
      const q = span.totalQty ?? 0
      if (!Number.isFinite(q) || q === 0) continue
      if (span.startWeekKey in perWeek) {
        perWeek[span.startWeekKey] += q
      }
      sumQty += q
    }
  }

  return { sumCost, sumQty, perWeek }
}

function channelSuite<R extends RowBase>(c: Channel<R>) {
  test(`${c.name} 1. APPLY CORRECTNESS: edit on off-window row survives Apply (full state, not DOM)`, () => {
    let rows = buildRows(c, 300)
    const offWindowIndex = 250
    const labelMark = `OFF-WINDOW-${c.label}-MARK`
    const secondMark = `OFF-WINDOW-${c.mark2 ?? ""}`
    const patch = {
      [c.label]: labelMark,
      ...(c.mark2 ? { [c.mark2]: secondMark } : {}),
      buyType: c.buyType,
      unitRate: 100,
      weeklyValues: {
        ...rows[offWindowIndex]!.weeklyValues,
        [weekKeys[0]!]: 7,
      },
    } as Partial<R>
    const patched = updateRowAtIndex(rows, offWindowIndex, patch)
    assert.ok(patched)
    rows = patched!

    const standard = c.apply(rows)

    assert.equal(standard.length, 300, "Apply must emit all 300 logical rows")
    assert.equal(field(standard[offWindowIndex], c.label), labelMark)
    if (c.mark2) assert.equal(field(standard[offWindowIndex], c.mark2), secondMark)
    assert.equal(field(standard[0], c.label), "")
    assert.notEqual(field(standard[0], c.label), labelMark)
  })

  test(`${c.name} 3. DRAG REORDER across virtual boundary lands on correct logical index`, () => {
    const rows = buildRows(c, 300).map((r, i) => ({ ...r, [c.label]: `P${i}` }))
    const dropIndex = virtualRowIndexFromOffsetY(
      280 * ROW_HEIGHT_PX + 1,
      ROW_HEIGHT_PX,
      300
    )
    assert.equal(dropIndex, 280)

    const next = reorderExpertRows(rows, 2, dropIndex)
    assert.ok(next)
    assert.equal(field(next![280], c.label), "P2")
    assert.equal(field(next![2], c.label), "P3")

    const standard = c.apply(next!)
    assert.equal(field(standard[280], c.label), "P2")
    const lineNo = (row: object | undefined) =>
      Number(field(row, "line_item") ?? field(row, "lineItem"))
    assert.equal(lineNo(standard[280]), 281)
    assert.equal(lineNo(standard[0]), 1)
  })

  test(`${c.name} 7. WEEKLY TOTALS derived from full 300-row state`, () => {
    const rows = buildRows(c, 300).map((r, i) => ({
      ...r,
      buyType: c.buyType,
      unitRate: 10,
      weeklyValues: {
        ...r.weeklyValues,
        [weekKeys[0]!]: i === 0 || i === 299 ? 5 : ("" as const),
      },
    }))
    const totals = weeklyTotals(c, rows)
    assert.equal(totals.sumQty, 10)
    assert.equal(totals.perWeek[weekKeys[0]!], 10)

    const edited = updateRowAtIndex(rows, 150, {
      weeklyValues: {
        ...rows[150]!.weeklyValues,
        [weekKeys[0]!]: 100,
      },
    } as Partial<R>)!
    const after = weeklyTotals(c, edited)
    assert.equal(after.sumQty, 110)
    assert.equal(after.perWeek[weekKeys[0]!], 110)
  })
}

const ch = <R extends RowBase>(c: Channel<R>) => channelSuite(c)

ch<BvodExpertScheduleRow>({
  name: "bvod",
  blank: {
    platform: "",
    publisher: "",
    site: "",
    bidStrategy: "",
    buyType: "",
    creativeTargeting: "",
    creative: "",
    buyingDemo: "",
    market: "",
    fixedCostMedia: false,
    clientPaysForMedia: false,
    budgetIncludesFees: false,
    unitRate: "",
    grossCost: 0,
  },
  apply: (rows) => mapBvodExpertRowsToStandardLineItems(rows, weekColumns, CS, CE, { feePctBvod: 0 }),
  label: "site",
  mark2: "publisher",
  buyType: "cpm",
})

ch<CinemaExpertScheduleRow>({
  name: "cinema",
  blank: {
    network: "",
    station: "",
    market: "",
    placement: "",
    duration: "",
    format: "",
    buyingDemo: "",
    buyType: "",
    fixedCostMedia: false,
    clientPaysForMedia: false,
    budgetIncludesFees: false,
    unitRate: "",
    grossCost: 0,
  },
  apply: (rows) => mapCinemaExpertRowsToStandardLineItems(rows, weekColumns, CS, CE, { feePctCinema: 0 }),
  label: "placement",
  mark2: "network",
  buyType: "spots",
})

ch<DigitalAudioExpertScheduleRow>({
  name: "digiaudio",
  blank: {
    platform: "",
    publisher: "",
    site: "",
    bidStrategy: "",
    buyType: "",
    creativeTargeting: "",
    creative: "",
    buyingDemo: "",
    market: "",
    fixedCostMedia: false,
    clientPaysForMedia: false,
    budgetIncludesFees: false,
    unitRate: "",
    grossCost: 0,
  },
  apply: (rows) => mapDigitalAudioExpertRowsToStandardLineItems(rows, weekColumns, CS, CE, { feePctDigiAudio: 0 }),
  label: "site",
  mark2: "publisher",
  buyType: "cpm",
})

ch<DigitalDisplayExpertScheduleRow>({
  name: "digitaldisplay",
  blank: {
    platform: "",
    publisher: "",
    site: "",
    buyType: "",
    creativeTargeting: "",
    creative: "",
    buyingDemo: "",
    market: "",
    fixedCostMedia: false,
    clientPaysForMedia: false,
    budgetIncludesFees: false,
    unitRate: "",
    grossCost: 0,
  },
  apply: (rows) => mapDigitalDisplayExpertRowsToStandardLineItems(rows, weekColumns, CS, CE, { feePctDigiDisplay: 0 }),
  label: "site",
  mark2: "publisher",
  buyType: "cpm",
})

ch<DigiVideoExpertScheduleRow>({
  name: "digivideo",
  blank: {
    platform: "",
    publisher: "",
    site: "",
    bidStrategy: "",
    buyType: "",
    creativeTargeting: "",
    creative: "",
    buyingDemo: "",
    market: "",
    fixedCostMedia: false,
    clientPaysForMedia: false,
    budgetIncludesFees: false,
    noadserving: false,
    unitRate: "",
    grossCost: 0,
  },
  apply: (rows) => mapDigiVideoExpertRowsToStandardLineItems(rows, weekColumns, CS, CE, { feePctDigiVideo: 0 }),
  label: "site",
  mark2: "publisher",
  buyType: "cpm",
})

ch<InfluencersExpertScheduleRow>({
  name: "influencers",
  blank: {
    platform: "",
    objective: "",
    campaign: "",
    bidStrategy: "",
    buyType: "",
    targetingAttribute: "",
    creativeTargeting: "",
    creative: "",
    buyingDemo: "",
    market: "",
    fixedCostMedia: false,
    clientPaysForMedia: false,
    budgetIncludesFees: false,
    unitRate: "",
    grossCost: 0,
  },
  apply: (rows) => mapInfluencersExpertRowsToStandardLineItems(rows, weekColumns, CS, CE, { feePctInfluencers: 0 }),
  label: "platform",
  mark2: "campaign",
  buyType: "cpm",
})

ch<IntegrationExpertScheduleRow>({
  name: "integration",
  blank: {
    platform: "",
    objective: "",
    campaign: "",
    bidStrategy: "",
    buyType: "",
    targetingAttribute: "",
    creativeTargeting: "",
    creative: "",
    buyingDemo: "",
    market: "",
    fixedCostMedia: false,
    clientPaysForMedia: false,
    budgetIncludesFees: false,
    unitRate: "",
    grossCost: 0,
  },
  apply: (rows) => mapIntegrationExpertRowsToStandardLineItems(rows, weekColumns, CS, CE, { feePctIntegration: 0 }),
  label: "platform",
  mark2: "campaign",
  buyType: "cpc",
})

ch<MagazinesExpertScheduleRow>({
  name: "magazines",
  blank: {
    network: "",
    title: "",
    buyType: "",
    size: "",
    publisher: "",
    placement: "",
    buyingDemo: "",
    market: "",
    fixedCostMedia: false,
    clientPaysForMedia: false,
    budgetIncludesFees: false,
    unitRate: "",
    grossCost: 0,
  },
  apply: (rows) => mapMagazineExpertRowsToStandardLineItems(rows, weekColumns, CS, CE, { feePctMagazines: 0 }),
  label: "placement",
  mark2: "network",
  buyType: "insertions",
})

ch<NewspaperExpertScheduleRow>({
  name: "newspaper",
  blank: {
    network: "",
    publisher: "",
    title: "",
    buyType: "",
    size: "",
    format: "",
    placement: "",
    buyingDemo: "",
    market: "",
    fixedCostMedia: false,
    clientPaysForMedia: false,
    budgetIncludesFees: false,
    unitRate: "",
    grossCost: 0,
  },
  apply: (rows) => mapNewspaperExpertRowsToStandardLineItems(rows, weekColumns, CS, CE, { feePctNewspaper: 0 }),
  label: "publisher",
  mark2: "network",
  buyType: "column_cm",
})

ch<ProductionExpertScheduleRow>({
  name: "production",
  blank: {
    mediaType: "",
    publisher: "",
    description: "",
    market: "",
    buyType: "production",
    unitRate: "",
    grossCost: 0,
  },
  apply: (rows) => mapProductionExpertRowsToStandardLineItems(rows, weekColumns, CS, CE),
  label: "description",
  mark2: "publisher",
  grossOnly: true,
  buyType: "production",
})

ch<ProgAudioExpertScheduleRow>({
  name: "progaudio",
  blank: {
    platform: "",
    bidStrategy: "",
    buyType: "",
    creativeTargeting: "",
    creative: "",
    buyingDemo: "",
    market: "",
    fixedCostMedia: false,
    clientPaysForMedia: false,
    budgetIncludesFees: false,
    noadserving: false,
    unitRate: "",
    grossCost: 0,
  },
  apply: (rows) => mapProgAudioExpertRowsToStandardLineItems(rows, weekColumns, CS, CE, { feePctProgAudio: 0 }),
  label: "platform",
  mark2: "creative",
  buyType: "cpm",
})

ch<ProgBvodExpertScheduleRow>({
  name: "progbvod",
  blank: {
    platform: "",
    bidStrategy: "",
    buyType: "",
    creativeTargeting: "",
    creative: "",
    buyingDemo: "",
    market: "",
    fixedCostMedia: false,
    clientPaysForMedia: false,
    budgetIncludesFees: false,
    noadserving: false,
    unitRate: "",
    grossCost: 0,
  },
  apply: (rows) => mapProgBvodExpertRowsToStandardLineItems(rows, weekColumns, CS, CE, { feePctProgBvod: 0 }),
  label: "platform",
  mark2: "creative",
  buyType: "cpm",
})

ch<ProgDisplayExpertScheduleRow>({
  name: "progdisplay",
  blank: {
    platform: "",
    bidStrategy: "",
    buyType: "",
    creativeTargeting: "",
    creative: "",
    buyingDemo: "",
    market: "",
    fixedCostMedia: false,
    clientPaysForMedia: false,
    budgetIncludesFees: false,
    noadserving: false,
    unitRate: "",
    grossCost: 0,
  },
  apply: (rows) => mapProgDisplayExpertRowsToStandardLineItems(rows, weekColumns, CS, CE, { feePctProgDisplay: 0 }),
  label: "platform",
  mark2: "creative",
  buyType: "cpm",
})

ch<ProgOohExpertScheduleRow>({
  name: "progooh",
  blank: {
    platform: "",
    bidStrategy: "",
    buyType: "",
    creativeTargeting: "",
    creative: "",
    buyingDemo: "",
    market: "",
    fixedCostMedia: false,
    clientPaysForMedia: false,
    budgetIncludesFees: false,
    noadserving: false,
    unitRate: "",
    grossCost: 0,
  },
  apply: (rows) => mapProgOohExpertRowsToStandardLineItems(rows, weekColumns, CS, CE, { feePctProgOoh: 0 }),
  label: "creative",
  buyType: "cpm",
})

ch<ProgVideoExpertScheduleRow>({
  name: "progvideo",
  blank: {
    platform: "",
    bidStrategy: "",
    buyType: "",
    creativeTargeting: "",
    creative: "",
    buyingDemo: "",
    market: "",
    fixedCostMedia: false,
    clientPaysForMedia: false,
    budgetIncludesFees: false,
    noadserving: false,
    unitRate: "",
    grossCost: 0,
  },
  apply: (rows) => mapProgVideoExpertRowsToStandardLineItems(rows, weekColumns, CS, CE, { feePctProgVideo: 0 }),
  label: "creative",
  buyType: "cpm",
})

ch<RadioExpertScheduleRow>({
  name: "radio",
  blank: {
    network: "",
    station: "",
    market: "",
    placement: "",
    duration: "",
    format: "",
    buyingDemo: "",
    buyType: "",
    fixedCostMedia: false,
    clientPaysForMedia: false,
    budgetIncludesFees: false,
    unitRate: "",
    grossCost: 0,
  },
  apply: (rows) => mapRadioExpertRowsToStandardLineItems(rows, weekColumns, CS, CE, { feePctRadio: 0 }),
  label: "placement",
  mark2: "network",
  buyType: "spots",
})

ch<SearchExpertScheduleRow>({
  name: "search",
  blank: {
    platform: "",
    bidStrategy: "",
    buyType: "",
    creativeTargeting: "",
    creative: "",
    buyingDemo: "",
    market: "",
    fixedCostMedia: false,
    clientPaysForMedia: false,
    budgetIncludesFees: false,
    unitRate: "",
    grossCost: 0,
  },
  apply: (rows) => mapSearchExpertRowsToStandardLineItems(rows, weekColumns, CS, CE, { feePctSearch: 0 }),
  label: "platform",
  mark2: "bidStrategy",
  buyType: "cpc",
})

ch<SocialMediaExpertScheduleRow>({
  name: "socialmedia",
  blank: {
    platform: "",
    bidStrategy: "",
    buyType: "",
    creativeTargeting: "",
    creative: "",
    buyingDemo: "",
    market: "",
    fixedCostMedia: false,
    clientPaysForMedia: false,
    budgetIncludesFees: false,
    unitRate: "",
    grossCost: 0,
  },
  apply: (rows) => mapSocialMediaExpertRowsToStandardLineItems(rows, weekColumns, CS, CE, { feePctSocial: 0 }),
  label: "platform",
  mark2: "creative",
  buyType: "cpm",
})

ch<TelevisionExpertScheduleRow>({
  name: "tv",
  blank: {
    market: "",
    network: "",
    station: "",
    daypart: "",
    placement: "",
    buyType: "",
    buyingDemo: "",
    size: "30s",
    tarps: "",
    creative: "",
    fixedCostMedia: false,
    clientPaysForMedia: false,
    budgetIncludesFees: false,
    unitRate: "",
    grossCost: 0,
  },
  apply: (rows) => mapTvExpertRowsToStandardLineItems(rows, weekColumns, CS, CE, { feePctTelevision: 0 }),
  label: "placement",
  mark2: "network",
  buyType: "spots",
})

test("5. WEEK-COLUMN WIDTH respects resize overrides (sticky header/week resize path)", () => {
  const start = weekKeys[0]!
  const end = weekKeys[2]!
  const widths = { [weekKeys[1]!]: 200 }
  assert.equal(
    mergedSpanWidthPx(weekKeys, start, end, widths),
    WEEK_COL_WIDTH_PX + 200 + WEEK_COL_WIDTH_PX
  )
  assert.equal(ROW_HEIGHT_PX, 41)
})

test("8. PERF: mounted DOM window stays bounded while scrolling 300 rows", () => {
  const viewportHeight = 400
  const rowCount = 300
  const at = (y: number) =>
    expectedMountedRowRange(y, viewportHeight, ROW_HEIGHT_PX, rowCount, ROW_OVERSCAN)
  const nearTop = at(0)
  const mid = at(150 * ROW_HEIGHT_PX)
  const nearBottom = at(280 * ROW_HEIGHT_PX)

  const maxWindow =
    Math.ceil(viewportHeight / ROW_HEIGHT_PX) + 2 * ROW_OVERSCAN + 2
  assert.ok(mountedRowCount(nearTop) <= maxWindow)
  assert.ok(mountedRowCount(mid) <= maxWindow)
  assert.ok(mountedRowCount(nearBottom) <= maxWindow)
  assert.ok(mountedRowCount(mid) < 80)
})
