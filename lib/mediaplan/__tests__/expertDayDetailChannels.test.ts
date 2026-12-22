/**
 * Expert day-detail import and round trip, one table row per channel.
 * OOH, radio and production keep their own files (they hold extra cases).
 */
import "@/lib/testing/bothZones"
import { test } from "node:test"
import assert from "node:assert/strict"
import { buildWeeklyGanttColumnsFromCampaign } from "@/lib/utils/weeklyGanttColumns"
import {
  mapStandardBvodLineItemsToExpertRows,
  mapBvodExpertRowsToStandardLineItems,
  type StandardBvodFormLineItem,
  mapStandardCinemaLineItemsToExpertRows,
  mapCinemaExpertRowsToStandardLineItems,
  type StandardCinemaFormLineItem,
  mapStandardDigiDisplayLineItemsToExpertRows,
  mapDigitalDisplayExpertRowsToStandardLineItems,
  type StandardDigiDisplayFormLineItem,
  mapStandardDigiVideoLineItemsToExpertRows,
  mapDigiVideoExpertRowsToStandardLineItems,
  type StandardDigiVideoFormLineItem,
  mapStandardDigiAudioLineItemsToExpertRows,
  mapDigitalAudioExpertRowsToStandardLineItems,
  type StandardDigiAudioFormLineItem,
  mapStandardInfluencersLineItemsToExpertRows,
  mapInfluencersExpertRowsToStandardLineItems,
  type StandardInfluencersFormLineItem,
  mapStandardIntegrationLineItemsToExpertRows,
  mapIntegrationExpertRowsToStandardLineItems,
  type StandardIntegrationFormLineItem,
  mapStandardMagazineLineItemsToExpertRows,
  mapMagazineExpertRowsToStandardLineItems,
  type StandardMagazineFormLineItem,
  mapStandardNewspaperLineItemsToExpertRows,
  mapNewspaperExpertRowsToStandardLineItems,
  type StandardNewspaperFormLineItem,
  mapStandardProgAudioLineItemsToExpertRows,
  mapProgAudioExpertRowsToStandardLineItems,
  type StandardProgAudioFormLineItem,
  mapStandardProgBvodLineItemsToExpertRows,
  mapProgBvodExpertRowsToStandardLineItems,
  type StandardProgBvodFormLineItem,
  mapStandardProgDisplayLineItemsToExpertRows,
  mapProgDisplayExpertRowsToStandardLineItems,
  type StandardProgDisplayFormLineItem,
  mapStandardProgOohLineItemsToExpertRows,
  mapProgOohExpertRowsToStandardLineItems,
  type StandardProgOohFormLineItem,
  mapStandardProgVideoLineItemsToExpertRows,
  mapProgVideoExpertRowsToStandardLineItems,
  type StandardProgVideoFormLineItem,
  mapStandardSearchLineItemsToExpertRows,
  mapSearchExpertRowsToStandardLineItems,
  type StandardSearchFormLineItem,
  mapStandardSocialMediaLineItemsToExpertRows,
  mapSocialMediaExpertRowsToStandardLineItems,
  type StandardSocialMediaFormLineItem,
  mapStandardTvLineItemsToExpertRows,
  mapTvExpertRowsToStandardLineItems,
  type StandardTelevisionFormLineItem,
} from "@/lib/mediaplan/expertChannelMappings"
import {
  weekDayKeys,
  weekHasDailyValues,
  type ExpertDailyValues,
} from "@/lib/mediaplan/expertDayModel"

const CS = new Date(2026, 0, 4)
const CE = new Date(2026, 0, 31)
const cols = buildWeeklyGanttColumnsFromCampaign(CS, CE)

type Std = { bursts: ReadonlyArray<object> }
type Burst<S extends Std> = S["bursts"][number]
type RoundTripBurst = { startDate: unknown; endDate: unknown; calculatedValue?: unknown }

type DayDetailChannel<S extends Std> = {
  name: string
  line: (bursts: Array<Burst<S>>) => S
  /** Wed 7 to Fri 9 Jan, inside week 1, 6 units. */
  subWeek: Burst<S>
  /** Full interior week Sun 11 to Sat 17 Jan, 10 units. */
  fullWeek: Burst<S>
  toExpert: (std: S[]) => ReadonlyArray<{ dailyValues?: ExpertDailyValues }>
  toStandard: (
    rows: ReturnType<DayDetailChannel<S>["toExpert"]>
  ) => ReadonlyArray<{ bursts: ReadonlyArray<RoundTripBurst> }>
}

function dayDetailSuite<S extends Std>(c: DayDetailChannel<S>) {
  test(`${c.name}: sub-week interior burst imports as day-detail and round-trips`, () => {
    const rows = c.toExpert([c.line([c.subWeek])])
    const wk0 = cols[0]!
    assert.equal(weekHasDailyValues(rows[0]!.dailyValues ?? {}, weekDayKeys(wk0, CS, CE)), true)
    const b = c.toStandard(rows)[0]!.bursts
    const total = b.reduce((s, x) => s + Number(x.calculatedValue ?? 0), 0)
    assert.equal(total, 6)
    assert.equal(b.some((x) => Number(new Date(x.startDate as Date).getDate()) === 7), true)
    assert.equal(b.some((x) => Number(new Date(x.endDate as Date).getDate()) === 9), true)
  })

  test(`${c.name}: full-week burst stays weekly (no dailyValues)`, () => {
    const rows = c.toExpert([c.line([c.fullWeek])])
    assert.equal(rows[0]!.dailyValues === undefined || Object.keys(rows[0]!.dailyValues).length === 0, true)
  })
}

dayDetailSuite<StandardBvodFormLineItem>({
  name: "bvod",
  line: (bursts) => ({
    platform: "P", publisher: "Pub", site: "S", bidStrategy: "", buyType: "cpm",
    creativeTargeting: "", creative: "", buyingDemo: "", market: "",
    fixedCostMedia: false, clientPaysForMedia: false, budgetIncludesFees: false,
    noadserving: false,
    lineItemId: "a", line_item_id: "a", line_item: 1, lineItem: 1, bursts,
  }),
  subWeek: { budget: "600", buyAmount: "100", startDate: new Date(2026,0,7), endDate: new Date(2026,0,9), calculatedValue: 6 },
  fullWeek: { budget: "1000", buyAmount: "100", startDate: new Date(2026,0,11), endDate: new Date(2026,0,17), calculatedValue: 10 },
  toExpert: (std) => mapStandardBvodLineItemsToExpertRows(std, cols, CS, CE),
  toStandard: (rows) =>
    mapBvodExpertRowsToStandardLineItems(rows as ReturnType<typeof mapStandardBvodLineItemsToExpertRows>, cols, CS, CE, { feePctBvod: 0 }),
})

dayDetailSuite<StandardCinemaFormLineItem>({
  name: "cinema",
  line: (bursts) => ({
    network: "N", station: "", buyType: "spots", placement: "", format: "", duration: "",
    buyingDemo: "", market: "", fixedCostMedia: false, clientPaysForMedia: false,
    budgetIncludesFees: false, noadserving: false,
    lineItemId: "a", line_item_id: "a", line_item: 1, lineItem: 1, bursts,
  }),
  subWeek: { budget: "600", buyAmount: "100", startDate: new Date(2026,0,7), endDate: new Date(2026,0,9), calculatedValue: 6 },
  fullWeek: { budget: "1000", buyAmount: "100", startDate: new Date(2026,0,11), endDate: new Date(2026,0,17), calculatedValue: 10 },
  toExpert: (std) => mapStandardCinemaLineItemsToExpertRows(std, cols, CS, CE),
  toStandard: (rows) =>
    mapCinemaExpertRowsToStandardLineItems(rows as ReturnType<typeof mapStandardCinemaLineItemsToExpertRows>, cols, CS, CE, { feePctCinema: 0 }),
})

dayDetailSuite<StandardDigiDisplayFormLineItem>({
  name: "digiDisplay",
  line: (bursts) => ({
    platform: "P", site: "S", buyType: "bonus", publisher: "Pub", creativeTargeting: "", creative: "", buyingDemo: "", market: "",
    fixedCostMedia: false, clientPaysForMedia: false, budgetIncludesFees: false, noadserving: false,
    lineItemId: "a", line_item_id: "a", line_item: 1, lineItem: 1, bursts,
  }),
  subWeek: { budget: "0", buyAmount: "0", startDate: new Date(2026,0,7), endDate: new Date(2026,0,9), calculatedValue: 6 },
  fullWeek: { budget: "0", buyAmount: "0", startDate: new Date(2026,0,11), endDate: new Date(2026,0,17), calculatedValue: 10 },
  toExpert: (std) => mapStandardDigiDisplayLineItemsToExpertRows(std, cols, CS, CE),
  toStandard: (rows) =>
    mapDigitalDisplayExpertRowsToStandardLineItems(rows as ReturnType<typeof mapStandardDigiDisplayLineItemsToExpertRows>, cols, CS, CE, { feePctDigiDisplay: 0 }),
})

dayDetailSuite<StandardDigiVideoFormLineItem>({
  name: "digiVideo",
  line: (bursts) => ({
    platform: "P", publisher: "Pub", site: "S", bidStrategy: "", buyType: "bonus",
    targetingAttribute: "", creativeTargeting: "", creative: "",
    buyingDemo: "", market: "", fixedCostMedia: false, clientPaysForMedia: false,
    budgetIncludesFees: false, noadserving: false,
    lineItemId: "a", line_item_id: "a", line_item: 1, lineItem: 1, bursts,
  }),
  subWeek: { budget: "0", buyAmount: "0", startDate: new Date(2026,0,7), endDate: new Date(2026,0,9), calculatedValue: 6 },
  fullWeek: { budget: "0", buyAmount: "0", startDate: new Date(2026,0,11), endDate: new Date(2026,0,17), calculatedValue: 10 },
  toExpert: (std) => mapStandardDigiVideoLineItemsToExpertRows(std, cols, CS, CE),
  toStandard: (rows) =>
    mapDigiVideoExpertRowsToStandardLineItems(rows as ReturnType<typeof mapStandardDigiVideoLineItemsToExpertRows>, cols, CS, CE, { feePctDigiVideo: 0 }),
})

dayDetailSuite<StandardDigiAudioFormLineItem>({
  name: "digiaudio",
  line: (bursts) => ({
    platform: "P", publisher: "Pub", site: "S", bidStrategy: "", buyType: "cpm",
    creativeTargeting: "", creative: "", buyingDemo: "", market: "",
    fixedCostMedia: false, clientPaysForMedia: false, budgetIncludesFees: false,
    noadserving: false,
    lineItemId: "a", line_item_id: "a", line_item: 1, lineItem: 1, bursts,
  }),
  subWeek: { budget: "600", buyAmount: "100", startDate: new Date(2026,0,7), endDate: new Date(2026,0,9), calculatedValue: 6 },
  fullWeek: { budget: "1000", buyAmount: "100", startDate: new Date(2026,0,11), endDate: new Date(2026,0,17), calculatedValue: 10 },
  toExpert: (std) => mapStandardDigiAudioLineItemsToExpertRows(std, cols, CS, CE),
  toStandard: (rows) =>
    mapDigitalAudioExpertRowsToStandardLineItems(rows as ReturnType<typeof mapStandardDigiAudioLineItemsToExpertRows>, cols, CS, CE, { feePctDigiAudio: 0 }),
})

dayDetailSuite<StandardInfluencersFormLineItem>({
  name: "influencers",
  line: (bursts) => ({
    platform: "P", objective: "", campaign: "", bidStrategy: "", buyType: "bonus", targetingAttribute: "", creativeTargeting: "", creative: "", buyingDemo: "", market: "",
    fixedCostMedia: false, clientPaysForMedia: false, budgetIncludesFees: false, noadserving: false,
    lineItemId: "a", line_item_id: "a", line_item: 1, lineItem: 1, bursts,
  }),
  subWeek: { budget: "0", buyAmount: "0", startDate: new Date(2026,0,7), endDate: new Date(2026,0,9), calculatedValue: 6 },
  fullWeek: { budget: "0", buyAmount: "0", startDate: new Date(2026,0,11), endDate: new Date(2026,0,17), calculatedValue: 10 },
  toExpert: (std) => mapStandardInfluencersLineItemsToExpertRows(std, cols, CS, CE),
  toStandard: (rows) =>
    mapInfluencersExpertRowsToStandardLineItems(rows as ReturnType<typeof mapStandardInfluencersLineItemsToExpertRows>, cols, CS, CE, { feePctInfluencers: 0 }),
})

dayDetailSuite<StandardIntegrationFormLineItem>({
  name: "integration",
  line: (bursts) => ({
    platform: "P", objective: "", campaign: "", bidStrategy: "", buyType: "bonus", targetingAttribute: "", creativeTargeting: "", creative: "", buyingDemo: "", market: "",
    fixedCostMedia: false, clientPaysForMedia: false, budgetIncludesFees: false, noAdserving: false,
    lineItemId: "a", line_item_id: "a", line_item: 1, lineItem: 1, bursts,
  }),
  subWeek: { budget: "0", buyAmount: "0", startDate: new Date(2026,0,7), endDate: new Date(2026,0,9), calculatedValue: 6 },
  fullWeek: { budget: "0", buyAmount: "0", startDate: new Date(2026,0,11), endDate: new Date(2026,0,17), calculatedValue: 10 },
  toExpert: (std) => mapStandardIntegrationLineItemsToExpertRows(std, cols, CS, CE),
  toStandard: (rows) =>
    mapIntegrationExpertRowsToStandardLineItems(rows as ReturnType<typeof mapStandardIntegrationLineItemsToExpertRows>, cols, CS, CE, { feePctIntegration: 0 }),
})

dayDetailSuite<StandardMagazineFormLineItem>({
  name: "magazine",
  line: (bursts) => ({
    network: "N", title: "T", buyType: "bonus", size: "", publisher: "Pub", placement: "", buyingDemo: "", market: "",
    fixedCostMedia: false, clientPaysForMedia: false, budgetIncludesFees: false, noadserving: false,
    lineItemId: "a", line_item_id: "a", line_item: 1, lineItem: 1, bursts,
  }),
  subWeek: { budget: "0", buyAmount: "0", startDate: new Date(2026,0,7), endDate: new Date(2026,0,9), calculatedValue: 6 },
  fullWeek: { budget: "0", buyAmount: "0", startDate: new Date(2026,0,11), endDate: new Date(2026,0,17), calculatedValue: 10 },
  toExpert: (std) => mapStandardMagazineLineItemsToExpertRows(std, cols, CS, CE),
  toStandard: (rows) =>
    mapMagazineExpertRowsToStandardLineItems(rows as ReturnType<typeof mapStandardMagazineLineItemsToExpertRows>, cols, CS, CE, { feePctMagazines: 0 }),
})

dayDetailSuite<StandardNewspaperFormLineItem>({
  name: "newspaper",
  line: (bursts) => ({
    network: "N", publisher: "Pub", title: "T", buyType: "bonus", size: "", format: "", placement: "", buyingDemo: "", market: "",
    fixedCostMedia: false, clientPaysForMedia: false, budgetIncludesFees: false, noadserving: false,
    lineItemId: "a", line_item_id: "a", line_item: 1, lineItem: 1, bursts,
  }),
  subWeek: { budget: "0", buyAmount: "0", startDate: new Date(2026,0,7), endDate: new Date(2026,0,9), calculatedValue: 6 },
  fullWeek: { budget: "0", buyAmount: "0", startDate: new Date(2026,0,11), endDate: new Date(2026,0,17), calculatedValue: 10 },
  toExpert: (std) => mapStandardNewspaperLineItemsToExpertRows(std, cols, CS, CE),
  toStandard: (rows) =>
    mapNewspaperExpertRowsToStandardLineItems(rows as ReturnType<typeof mapStandardNewspaperLineItemsToExpertRows>, cols, CS, CE, { feePctNewspaper: 0 }),
})

dayDetailSuite<StandardProgAudioFormLineItem>({
  name: "progAudio",
  line: (bursts) => ({
    platform: "P", bidStrategy: "", buyType: "bonus", site: "", placement: "", targetingAttribute: "", creativeTargeting: "", creative: "", buyingDemo: "", market: "",
    fixedCostMedia: false, clientPaysForMedia: false, budgetIncludesFees: false, noadserving: false,
    lineItemId: "a", line_item_id: "a", line_item: 1, lineItem: 1, bursts,
  }),
  subWeek: { budget: "0", buyAmount: "0", startDate: new Date(2026,0,7), endDate: new Date(2026,0,9), calculatedValue: 6 },
  fullWeek: { budget: "0", buyAmount: "0", startDate: new Date(2026,0,11), endDate: new Date(2026,0,17), calculatedValue: 10 },
  toExpert: (std) => mapStandardProgAudioLineItemsToExpertRows(std, cols, CS, CE),
  toStandard: (rows) =>
    mapProgAudioExpertRowsToStandardLineItems(rows as ReturnType<typeof mapStandardProgAudioLineItemsToExpertRows>, cols, CS, CE, { feePctProgAudio: 0 }),
})

dayDetailSuite<StandardProgBvodFormLineItem>({
  name: "progBvod",
  line: (bursts) => ({
    platform: "P", bidStrategy: "", buyType: "bonus", creativeTargeting: "", creative: "", buyingDemo: "", market: "",
    fixedCostMedia: false, clientPaysForMedia: false, budgetIncludesFees: false, noadserving: false,
    lineItemId: "a", line_item_id: "a", line_item: 1, lineItem: 1, bursts,
  }),
  subWeek: { budget: "0", buyAmount: "0", startDate: new Date(2026,0,7), endDate: new Date(2026,0,9), calculatedValue: 6 },
  fullWeek: { budget: "0", buyAmount: "0", startDate: new Date(2026,0,11), endDate: new Date(2026,0,17), calculatedValue: 10 },
  toExpert: (std) => mapStandardProgBvodLineItemsToExpertRows(std, cols, CS, CE),
  toStandard: (rows) =>
    mapProgBvodExpertRowsToStandardLineItems(rows as ReturnType<typeof mapStandardProgBvodLineItemsToExpertRows>, cols, CS, CE, { feePctProgBvod: 0 }),
})

dayDetailSuite<StandardProgDisplayFormLineItem>({
  name: "progDisplay",
  line: (bursts) => ({
    platform: "P", bidStrategy: "", buyType: "bonus", creativeTargeting: "", creative: "", buyingDemo: "", market: "", site: "", placement: "", size: "", targetingAttribute: "",
    fixedCostMedia: false, clientPaysForMedia: false, budgetIncludesFees: false, noadserving: false,
    lineItemId: "a", line_item_id: "a", line_item: 1, lineItem: 1, bursts,
  }),
  subWeek: { budget: "0", buyAmount: "0", startDate: new Date(2026,0,7), endDate: new Date(2026,0,9), calculatedValue: 6 },
  fullWeek: { budget: "0", buyAmount: "0", startDate: new Date(2026,0,11), endDate: new Date(2026,0,17), calculatedValue: 10 },
  toExpert: (std) => mapStandardProgDisplayLineItemsToExpertRows(std, cols, CS, CE),
  toStandard: (rows) =>
    mapProgDisplayExpertRowsToStandardLineItems(rows as ReturnType<typeof mapStandardProgDisplayLineItemsToExpertRows>, cols, CS, CE, { feePctProgDisplay: 0 }),
})

dayDetailSuite<StandardProgOohFormLineItem>({
  name: "progOoh",
  line: (bursts) => ({
    platform: "P", bidStrategy: "", buyType: "bonus", creativeTargeting: "", creative: "", buyingDemo: "", market: "", targetingAttribute: "",
    fixedCostMedia: false, clientPaysForMedia: false, budgetIncludesFees: false, noadserving: false,
    lineItemId: "a", line_item_id: "a", line_item: 1, lineItem: 1, bursts,
  }),
  subWeek: { budget: "0", buyAmount: "0", startDate: new Date(2026,0,7), endDate: new Date(2026,0,9), calculatedValue: 6 },
  fullWeek: { budget: "0", buyAmount: "0", startDate: new Date(2026,0,11), endDate: new Date(2026,0,17), calculatedValue: 10 },
  toExpert: (std) => mapStandardProgOohLineItemsToExpertRows(std, cols, CS, CE),
  toStandard: (rows) =>
    mapProgOohExpertRowsToStandardLineItems(rows as ReturnType<typeof mapStandardProgOohLineItemsToExpertRows>, cols, CS, CE, { feePctProgOoh: 0 }),
})

dayDetailSuite<StandardProgVideoFormLineItem>({
  name: "progVideo",
  line: (bursts) => ({
    platform: "P", bidStrategy: "", buyType: "bonus", creativeTargeting: "", creative: "", buyingDemo: "", market: "", site: "", targetingAttribute: "",
    fixedCostMedia: false, clientPaysForMedia: false, budgetIncludesFees: false, noadserving: false,
    lineItemId: "a", line_item_id: "a", line_item: 1, lineItem: 1, bursts,
  }),
  subWeek: { budget: "0", buyAmount: "0", startDate: new Date(2026,0,7), endDate: new Date(2026,0,9), calculatedValue: 6 },
  fullWeek: { budget: "0", buyAmount: "0", startDate: new Date(2026,0,11), endDate: new Date(2026,0,17), calculatedValue: 10 },
  toExpert: (std) => mapStandardProgVideoLineItemsToExpertRows(std, cols, CS, CE),
  toStandard: (rows) =>
    mapProgVideoExpertRowsToStandardLineItems(rows as ReturnType<typeof mapStandardProgVideoLineItemsToExpertRows>, cols, CS, CE, { feePctProgVideo: 0 }),
})

dayDetailSuite<StandardSearchFormLineItem>({
  name: "search",
  line: (bursts) => ({
    platform: "P", bidStrategy: "", buyType: "bonus", creativeTargeting: "", creative: "", buyingDemo: "", market: "",
    fixedCostMedia: false, clientPaysForMedia: false, budgetIncludesFees: false, noadserving: false,
    lineItemId: "a", line_item_id: "a", line_item: 1, lineItem: 1, bursts,
  }),
  subWeek: { budget: "0", buyAmount: "0", startDate: new Date(2026,0,7), endDate: new Date(2026,0,9), calculatedValue: 6 },
  fullWeek: { budget: "0", buyAmount: "0", startDate: new Date(2026,0,11), endDate: new Date(2026,0,17), calculatedValue: 10 },
  toExpert: (std) => mapStandardSearchLineItemsToExpertRows(std, cols, CS, CE),
  toStandard: (rows) =>
    mapSearchExpertRowsToStandardLineItems(rows as ReturnType<typeof mapStandardSearchLineItemsToExpertRows>, cols, CS, CE, { feePctSearch: 0 }),
})

dayDetailSuite<StandardSocialMediaFormLineItem>({
  name: "socialMedia",
  line: (bursts) => ({
    platform: "P", bidStrategy: "", buyType: "bonus", creativeTargeting: "", creative: "", buyingDemo: "", market: "",
    fixedCostMedia: false, clientPaysForMedia: false, budgetIncludesFees: false, noadserving: false,
    lineItemId: "a", line_item_id: "a", line_item: 1, lineItem: 1, bursts,
  }),
  subWeek: { budget: "0", buyAmount: "0", startDate: new Date(2026,0,7), endDate: new Date(2026,0,9), calculatedValue: 6 },
  fullWeek: { budget: "0", buyAmount: "0", startDate: new Date(2026,0,11), endDate: new Date(2026,0,17), calculatedValue: 10 },
  toExpert: (std) => mapStandardSocialMediaLineItemsToExpertRows(std, cols, CS, CE),
  toStandard: (rows) =>
    mapSocialMediaExpertRowsToStandardLineItems(rows as ReturnType<typeof mapStandardSocialMediaLineItemsToExpertRows>, cols, CS, CE, { feePctSocial: 0 }),
})

dayDetailSuite<StandardTelevisionFormLineItem>({
  name: "tv",
  line: (bursts) => ({
    market: "M", network: "N", station: "S", daypart: "", placement: "", buyType: "tarps", buyingDemo: "",
    bidStrategy: "", creativeTargeting: "", creative: "",
    fixedCostMedia: false, clientPaysForMedia: false, budgetIncludesFees: false, noadserving: false,
    lineItemId: "a", line_item_id: "a", line_item: 1, lineItem: 1, bursts,
  }),
  subWeek: { budget: "600", buyAmount: "100", startDate: new Date(2026,0,7), endDate: new Date(2026,0,9), calculatedValue: 6, tarps: "6", size: "30s" },
  fullWeek: { budget: "1000", buyAmount: "100", startDate: new Date(2026,0,11), endDate: new Date(2026,0,17), calculatedValue: 10, tarps: "10", size: "30s" },
  toExpert: (std) => mapStandardTvLineItemsToExpertRows(std, cols, CS, CE),
  toStandard: (rows) =>
    mapTvExpertRowsToStandardLineItems(rows as ReturnType<typeof mapStandardTvLineItemsToExpertRows>, cols, CS, CE, { feePctTelevision: 0 }),
})
