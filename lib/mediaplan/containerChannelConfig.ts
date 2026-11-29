/**
 * Per-channel container descriptors (§4).
 *
 * Containers still render as today, but READ defaults / hydration / API field
 * lists from these descriptors instead of inline literals.
 *
 * Generated from scripts/tmp-container-fieldset-diffs.json — re-run
 * `node scripts/generate-container-channel-config.mjs` after regenerating diffs.
 *
 * Helpers:
 * - buildDefaultLineItem — only fields with inDefaults
 * - mapHydrationToForm — only inHydration; uses || "" / || false (NOT fieldMap.default)
 * - mapFormToApi — only inApi; uses || "" / || false
 */

import type { z } from "zod"
import {
  getPublishersForBvod,
  getPublishersForCinema,
  getPublishersForDigiAudio,
  getPublishersForDigiDisplay,
  getPublishersForDigiVideo,
  getPublishersForInfluencers,
  getPublishersForIntegration,
  getPublishersForMagazines,
  getPublishersForNewspapers,
  getPublishersForOoh,
  getPublishersForProduction,
  getPublishersForProgAudio,
  getPublishersForProgBvod,
  getPublishersForProgDisplay,
  getPublishersForProgOoh,
  getPublishersForProgVideo,
  getPublishersForRadio,
  getPublishersForSearch,
  getPublishersForSocialMedia,
  getPublishersForTelevision,
  createAudioSite,
  createBVODSite,
  createDisplaySite,
  createVideoSite,
  getAudioSites,
  getBVODSites,
  getDisplaySites,
  getVideoSites,
  createRadioStation,
  getRadioStations,
  getTVStations,
  createTVStation,
  getNewspapers,
  createNewspaper,
  getNewspapersAdSizes,
  createNewspaperAdSize,
  getMagazines,
  createMagazine,
  getMagazinesAdSizes,
  createMagazineAdSize,
} from "@/lib/api"
import {
  BVOD_EXPERT_CHANNEL_CONFIG,
  CINEMA_EXPERT_CHANNEL_CONFIG,
  DIGIAUDIO_EXPERT_CHANNEL_CONFIG,
  DIGITALDISPLAY_EXPERT_CHANNEL_CONFIG,
  DIGIVIDEO_EXPERT_CHANNEL_CONFIG,
  INFLUENCERS_EXPERT_CHANNEL_CONFIG,
  INTEGRATION_EXPERT_CHANNEL_CONFIG,
  MAGAZINES_EXPERT_CHANNEL_CONFIG,
  NEWSPAPER_EXPERT_CHANNEL_CONFIG,
  createEmptyNewspaperExpertRow,
  createEmptyMagazinesExpertRow,
  OOH_EXPERT_CHANNEL_CONFIG,
  createEmptyOohExpertRow,
  PRODUCTION_EXPERT_CHANNEL_CONFIG,
  createEmptyProductionExpertRow,
  PROGAUDIO_EXPERT_CHANNEL_CONFIG,
  PROGBVOD_EXPERT_CHANNEL_CONFIG,
  PROGDISPLAY_EXPERT_CHANNEL_CONFIG,
  PROGOOH_EXPERT_CHANNEL_CONFIG,
  PROGVIDEO_EXPERT_CHANNEL_CONFIG,
  RADIO_EXPERT_CHANNEL_CONFIG,
  SEARCH_EXPERT_CHANNEL_CONFIG,
  SOCIALMEDIA_EXPERT_CHANNEL_CONFIG,
  TELEVISION_EXPERT_CHANNEL_CONFIG,
  createEmptyTelevisionExpertRow,
  createEmptyProgAudioExpertRow,
  createEmptyProgBvodExpertRow,
  createEmptyProgDisplayExpertRow,
  createEmptyProgOohExpertRow,
  createEmptyProgVideoExpertRow,
  createEmptySearchExpertRow,
  createEmptySocialMediaExpertRow,
  createEmptyIntegrationExpertRow,
  createEmptyInfluencersExpertRow,
  createEmptyDigiVideoExpertRow,
  createEmptyDigitalAudioExpertRow,
  createEmptyDigitalDisplayExpertRow,
  createEmptyBvodExpertRow,
  createEmptyCinemaExpertRow,
  createEmptyRadioExpertRow,
  type ExpertGridChannelConfig,
} from "@/lib/mediaplan/expertGridChannelConfig"
import {
  mapProgAudioExpertRowsToStandardLineItems,
  mapProgBvodExpertRowsToStandardLineItems,
  mapProgDisplayExpertRowsToStandardLineItems,
  mapProgOohExpertRowsToStandardLineItems,
  mapProgVideoExpertRowsToStandardLineItems,
  mapSearchExpertRowsToStandardLineItems,
  mapSocialMediaExpertRowsToStandardLineItems,
  mapIntegrationExpertRowsToStandardLineItems,
  mapInfluencersExpertRowsToStandardLineItems,
  mapStandardBvodLineItemsToExpertRows,
  mapStandardCinemaLineItemsToExpertRows,
  mapStandardDigiAudioLineItemsToExpertRows,
  mapStandardDigiDisplayLineItemsToExpertRows,
  mapStandardDigiVideoLineItemsToExpertRows,
  mapDigiVideoExpertRowsToStandardLineItems,
  mapDigitalAudioExpertRowsToStandardLineItems,
  mapDigitalDisplayExpertRowsToStandardLineItems,
  mapBvodExpertRowsToStandardLineItems,
  mapCinemaExpertRowsToStandardLineItems,
  mapStandardInfluencersLineItemsToExpertRows,
  mapStandardIntegrationLineItemsToExpertRows,
  mapStandardMagazineLineItemsToExpertRows,
  mapStandardNewspaperLineItemsToExpertRows,
  mapNewspaperExpertRowsToStandardLineItems,
  mapMagazineExpertRowsToStandardLineItems,
  mapStandardOohLineItemsToExpertRows,
  mapOohExpertRowsToStandardLineItems,
  mapStandardProductionLineItemsToExpertRows,
  mapProductionExpertRowsToStandardLineItems,
  mapStandardProgAudioLineItemsToExpertRows,
  mapStandardProgBvodLineItemsToExpertRows,
  mapStandardProgDisplayLineItemsToExpertRows,
  mapStandardProgOohLineItemsToExpertRows,
  mapStandardProgVideoLineItemsToExpertRows,
  mapStandardRadioLineItemsToExpertRows,
  mapStandardSearchLineItemsToExpertRows,
  mapStandardSocialMediaLineItemsToExpertRows,
  mapStandardTvLineItemsToExpertRows,
  mapTvExpertRowsToStandardLineItems,
  mapRadioExpertRowsToStandardLineItems,
} from "@/lib/mediaplan/expertChannelMappings"
import {
  mergeProgAudioStandardFromExpertWithPrevious,
  mergeProgBvodStandardFromExpertWithPrevious,
  mergeProgDisplayStandardFromExpertWithPrevious,
  mergeProgOohStandardFromExpertWithPrevious,
  mergeProgVideoStandardFromExpertWithPrevious,
  mergeSearchStandardFromExpertWithPrevious,
  mergeSocialMediaStandardFromExpertWithPrevious,
  mergeIntegrationStandardFromExpertWithPrevious,
  mergeInfluencersStandardFromExpertWithPrevious,
  mergeDigiVideoStandardFromExpertWithPrevious,
  mergeDigiAudioStandardFromExpertWithPrevious,
  mergeDigiDisplayStandardFromExpertWithPrevious,
  mergeBvodStandardFromExpertWithPrevious,
  mergeCinemaStandardFromExpertWithPrevious,
  mergeRadioStandardFromExpertWithPrevious,
  serializeRadioExpertRowsBaseline,
  serializeRadioStandardLineItemsBaseline,
  serializeBvodExpertRowsBaseline,
  serializeBvodStandardLineItemsBaseline,
  serializeCinemaExpertRowsBaseline,
  serializeCinemaStandardLineItemsBaseline,
  serializeDigiDisplayExpertRowsBaseline,
  serializeDigiDisplayStandardLineItemsBaseline,
  serializeDigiAudioExpertRowsBaseline,
  serializeDigiAudioStandardLineItemsBaseline,
  serializeDigiVideoExpertRowsBaseline,
  serializeDigiVideoStandardLineItemsBaseline,
  serializeInfluencersExpertRowsBaseline,
  serializeInfluencersStandardLineItemsBaseline,
  serializeIntegrationExpertRowsBaseline,
  serializeIntegrationStandardLineItemsBaseline,
  serializeProgAudioExpertRowsBaseline,
  serializeProgAudioStandardLineItemsBaseline,
  serializeProgBvodExpertRowsBaseline,
  serializeProgBvodStandardLineItemsBaseline,
  serializeProgDisplayExpertRowsBaseline,
  serializeProgDisplayStandardLineItemsBaseline,
  serializeProgOohExpertRowsBaseline,
  serializeProgOohStandardLineItemsBaseline,
  serializeProgVideoExpertRowsBaseline,
  serializeProgVideoStandardLineItemsBaseline,
  serializeSearchExpertRowsBaseline,
  serializeSearchStandardLineItemsBaseline,
  serializeSocialMediaExpertRowsBaseline,
  serializeSocialMediaStandardLineItemsBaseline,
  mergeTelevisionStandardFromExpertWithPrevious,
  serializeTelevisionExpertRowsBaseline,
  serializeTelevisionStandardLineItemsBaseline,
  mergeNewspaperStandardFromExpertWithPrevious,
  serializeNewspaperExpertRowsBaseline,
  serializeNewspaperStandardLineItemsBaseline,
  mergeMagazineStandardFromExpertWithPrevious,
  mergeOohStandardFromExpertWithPrevious,
  mergeProductionStandardFromExpertWithPrevious,
  serializeProductionExpertRowsBaseline,
  serializeOohExpertRowsBaseline,
  serializeOohStandardLineItemsBaseline,
  serializeMagazinesExpertRowsBaseline,
  serializeMagazineStandardLineItemsBaseline,
} from "@/lib/mediaplan/expertModeSwitch"
import type { MediaTypeThemeKey } from "@/lib/mediaplan/mediaTypeAccents"
import {
  asStandardDigiDisplayItems,
  getBvodBursts,
  getCinemaBursts,
  getDigiAudioBursts,
  getDigiDisplayBursts,
  getDigiVideoBursts,
  getInfluencersBursts,
  getIntegrationBursts,
  getMagazinesBursts,
  getNewspapersBursts,
  getRadioBursts,
  getSocialMediaBursts,
} from "@/lib/mediaplan/legacyBillingBursts"
import { INTEGRATION_LOAD_DEDUPE, RADIO_LOAD_DEDUPE, TELEVISION_LOAD_KEY, type LoadDedupeKeys } from "@/lib/mediaplan/dedupeInitialLineItems"
import { getTelevisionBursts, televisionExcelRow, televisionHydrateLine } from "@/lib/mediaplan/televisionLine"
import { newBurstReactKey, productionBurstDefaults, televisionBurstDefaults, type BurstFactory } from "@/lib/mediaplan/burstOperations"
import { newspaperExcelRow } from "@/lib/mediaplan/newspaperLine"
import { radioExcelRow } from "@/lib/mediaplan/radioLine"
import { getOohBursts, oohExcelRow, oohHydrateLine } from "@/lib/mediaplan/oohLine"
import {
  productionBillingBursts,
  productionExcelRow,
  productionHydrateLine,
  productionSaveLine,
} from "@/lib/mediaplan/productionLine"
import type { BillingBurst } from "@/lib/billing/types"
import type { UseFormReturn } from "react-hook-form"
import { MEDIA_TYPE_ID_CODES, buildLineItemId, pickLineItemNumber } from "@/lib/mediaplan/lineItemIds"
import { resolveLineItemBursts } from "@/lib/mediaplan/deriveBursts"
import { coerceBurstDateLocal } from "@/lib/mediaplan/burstDate"
import { computeLoadedDeliverables } from "@/lib/mediaplan/deliverableBudget"
import { defaultMediaBurstEndDate, defaultMediaBurstStartDate } from "@/lib/date-picker-anchor"
import { cinemaCardDeliverables, cinemaExcelRow } from "@/lib/mediaplan/cinemaLine"
import {
  bvodFormSchema,
  cinemaFormSchema,
  digiAudioFormSchema,
  digidisplayFormSchema,
  digivideoFormSchema,
  influencersFormSchema,
  integrationFormSchema,
  magazinesFormSchema,
  newspapersFormSchema,
  oohFormSchema,
  productionFormSchema,
  progAudioFormSchema,
  progBvodFormSchema,
  progDisplayFormSchema,
  progOOHFormSchema,
  progVideoFormSchema,
  radioFormSchema,
  searchFormSchema,
  socialMediaFormSchema,
  televisionFormSchema,
} from "@/lib/mediaplan/schemas"

export type FieldMapEntry = {
  camel: string
  snake: string
  excel: string | null
  /** Form default when inDefaults; null = hydration/API-only (no form default). */
  default: string | boolean | number | null
  inDefaults: boolean
  inHydration: boolean
  inApi: boolean
}

type CalculatedVariant =
  | "cpcCpvCpm"
  | "television"
  | "radio"
  | "ooh"
  | "cinema"
  | "newspaper"
  | "magazine"

/** Local publisher shape — matches container-local Publisher interfaces. */
type ContainerPublisher = {
  id: number
  publisher_name: string
}

/** One row of a channel's site catalogue (`video_site` and the like). */
export type ContainerSite = {
  id: number
  platform: string
  site: string
}

/** A channel's site catalogue: read it, add to it, and the noun its dialog uses. */
type ContainerSites = {
  /** "Video" gives "Add New Video Site". */
  noun: string
  /** Add Site lets the planner pick another publisher (Digital Audio). Unset: the line's, read-only. */
  pickPublisher?: boolean
  fetch: () => Promise<ContainerSite[]>
  create: (site: { platform: string; site: string }) => Promise<ContainerSite>
}

/** One row of a channel's station catalogue (`radio_stations`), or title catalogue (`newspapers`). */
export type ContainerStation = {
  id: number
  network: string
  station?: string
  title?: string
}

/** A channel's station (or title) catalogue: read it and add to it. */
type ContainerStations = {
  /** The line field a row fills and names: "title" (Newspaper's titles, W5i). Unset: "station". */
  key?: "title"
  fetch: () => Promise<ContainerStation[]>
  /** `station` is the typed name, whatever `key` is. */
  create: (station: { station: string; network: string }) => Promise<ContainerStation>
}

/** One row of a channel's ad size catalogue (`newspaper_adsizes`). */
export type ContainerAdSize = { id: number; adsize: string }

/** A channel's ad size catalogue: read it and add to it (W5i, Newspaper). */
type ContainerAdSizes = {
  fetch: () => Promise<ContainerAdSize[]>
  create: (adSize: { adsize: string }) => Promise<ContainerAdSize>
}

/** A form line or save row as a channel's transforms see it (W5d). */
type ContainerLine = Record<string, unknown>
type ContainerFormLine = ContainerLine & { bursts: ContainerLine[] }

/** What a channel's line load and save transforms see (W5d). */
type ContainerLineContext = {
  feePct: number
  mbaNumber: string
  campaignStartDate: Date
  campaignEndDate: Date
  /** The line's index in the form. */
  index: number
}

/** UI chrome for MediaChannelContainer (titles, theme, timeline key, exit attr). */
type ContainerChannelShell = {
  title: string
  themeKey: MediaTypeThemeKey
  timelineMediaTypeKey: string
  /** The channel's plain name ("Radio"): Add Station's noun. */
  loadLabel: string
  /** data-* attribute on the exit-confirm "Yes" button */
  exitConfirmYesAttr: string
  entryModeAriaLabel?: string
  expertDialogTitle?: string
}

export type ContainerChannelConfig = {
  mediaTypeString: string
  mediaTypeIdCode: string
  schema: z.ZodTypeAny
  fetchPublishers: (() => Promise<ContainerPublisher[]>) | null
  toExpert: (...args: any[]) => any
  fromExpert: ((...args: any[]) => any) | null
  mergeFromExpert: ((...args: any[]) => any) | null
  serializeStandardBaseline: ((...args: any[]) => string) | null
  serializeExpertBaseline: ((...args: any[]) => string) | null
  createEmptyExpertRow: ((...args: any[]) => any) | null
  billingMediaTypeLabel: string
  expertFromFeeKey: string | null
  summaryDimensions: Record<string, string>
  deliverableRoundingPolicy: "raw" | "rounded"
  gridConfig: ExpertGridChannelConfig<any>
  calculatedVariant: CalculatedVariant
  hasBursts: boolean
  fieldMap: FieldMapEntry[]
  /** Required for MediaChannelContainer; optional until a channel is converted. */
  shell?: ContainerChannelShell
  /**
   * Billing bursts when the channel keeps its own legacy shape (W5a, Social).
   * Unset: the shared `getChannelBursts` (line id, line No Ad Serving).
   */
  billingBursts?: (form: UseFormReturn, feePct: number, mbaNumber?: string) => BillingBurst[]
  /**
   * Hydrate date for a saved burst with no valid date. "campaign" (unset) is
   * the campaign date as given; "campaignDay" is the start of that day
   * (`defaultMediaBurstStartDate` / `defaultMediaBurstEndDate`); "now" is the
   * moment of hydrate (Influencers).
   * shortcut: "now" keeps Influencers' old fallback (live: 0 bursts without a
   * date); upgrade to "campaignDay" when Luke rules it (W5b question).
   */
  burstDateFallback?: "campaign" | "campaignDay" | "now"
  /**
   * Hydrated bursts carry only budget, buy amount, dates and deliverables (no
   * saved `fee`, no ad serving overrides); a line saved with no bursts gets
   * one with no deliverables or fee (Influencers). Unset: the full shape.
   */
  bareHydratedBursts?: boolean
  /**
   * false: Excel rows carry no line ids and no buy amount (Influencers).
   * Unset: each row carries the line's stored id (as save and billing do)
   * and its display number, so a row keeps its id after a line above it is
   * removed; the naming workbook names lines by it (C-340).
   */
  excelLineIds?: false
  /** "after" puts a duplicated line straight after its source. Unset: at the end. */
  duplicatePlacement?: "after"
  /**
   * Drop repeated initial lines and skip a reload with the same lines, by
   * these keys (`dedupeInitialLineItems`: Integration's, Radio's). Unset:
   * every new array hydrates.
   */
  dedupeOnLoad?: LoadDedupeKeys
  /**
   * An `initialLineItems` array that is the channel's own save rows echoed
   * back (create does this for Radio) is not loaded, so the form keeps its
   * cards (W5g, moved from Radio). Unset: every new array hydrates.
   */
  ownPublishEcho?: true
  /** Excel rows keep a package line's saved quantity (Integration, C-168). Unset: budget ÷ rate. */
  excelPackageKeepsQuantity?: boolean
  /**
   * The channel's site catalogue (Digital Video, W5c). The card's Site field
   * lists the line publisher's sites; a publisher change sets the line's
   * platform and clears its site; Add Site creates a site and writes it to
   * the line; the grid gets the list; the card summary shows Publisher and
   * Site; Excel rows carry `site`. Unset: none of these.
   */
  sites?: ContainerSites
  /**
   * Expert Apply leaves each card expanded or collapsed as it was (Digital
   * Audio and BVOD, W5d). When the grid closes, an expanded card's
   * deliverables field mounts and writes its raw value over the applied one
   * (C-333), as the old containers did. Unset: Apply collapses every card.
   */
  expertApplyKeepsExpanded?: boolean
  /**
   * The channel's own load transform (W5d, V62 A): takes the form line the
   * hook built and the saved line (after `prepareEditorLines`) and returns
   * the line the form holds. Unset: the hook's line as built.
   */
  hydrateLine?: (line: ContainerFormLine, saved: ContainerLine, ctx: ContainerLineContext) => ContainerFormLine
  /**
   * The channel's own save transform (W5d, V62 A): takes the save row the
   * hook built and the form line (after `assignStableLineItemNumbers`) and
   * returns the row the plan page saves. Unset: the hook's row as built.
   */
  saveLine?: (row: ContainerLine, line: ContainerFormLine, ctx: ContainerLineContext) => ContainerLine
  /**
   * The channel's own Excel row (W5f, Cinema): takes the row the hook built
   * for one burst (dates, gross media, line id and number), the form line and
   * the burst, and returns the row the plan page gets. Unset: the hook's row.
   */
  excelRow?: (
    row: ContainerLine,
    line: ContainerFormLine,
    burst: ContainerLine,
    ctx: ContainerLineContext,
  ) => ContainerLine
  /**
   * The card's deliverables for one burst (W5f, Cinema), used when a budget,
   * rate or Budget Includes Fees changes and for the summary's per-line
   * deliverables. Unset: the hook's rule (skips bonus, package inclusions and
   * package, reads a blank rate as 1, rounds by `deliverableRoundingPolicy`,
   * leaves the burst on a NaN; the summary adds the saved deliverables).
   */
  cardDeliverables?: (
    burst: ContainerLine,
    buyType: string,
    budgetIncludesFees: boolean,
    feePct: number,
  ) => number
  /**
   * Add Station beside the card's Station field (W5f, Cinema; station stub
   * option A): it needs the line's network, and its dialog writes the network and
   * the typed station to the line. Nothing is stored or listed (no station
   * catalogue). The card summary shows Network. Unset: none of these.
   */
  addStation?: true
  /**
   * The channel's station catalogue (W5g, Radio), with `addStation`: the
   * card's Station field lists the stations of the line's network, the grid
   * gets the list, and Add Station creates the station, reads the list again
   * and writes the created network and station to the line. Unset: no list,
   * and Add Station only writes to the line (the stub).
   */
  stations?: ContainerStations
  /**
   * The channel's ad size catalogue (W5i, Newspaper): the card's Ad Size
   * field lists every ad size, the grid gets them, and Add Ad Size beside the
   * field creates one, reads the list again and sets it on the line. Unset:
   * none of these.
   */
  adSizes?: ContainerAdSizes
  /**
   * A new line (Add, and the placeholder's Add when `footer` is false), given
   * its id fields. Unset: the field map's defaults, one burst in the campaign
   * window, the ids last.
   */
  newLine?: (ids: Record<string, unknown>, footer: boolean) => Record<string, unknown>
  /** A burst added by Add burst. Unset: `standardBurstDefaults`. */
  newBurst?: BurstFactory
  /** Line fields a card edit copies to every burst of the line (Television's Ad Size). */
  copyToBursts?: readonly string[]
  /** The card works package deliverables out from budget and rate, as cpm (OOH, the 4 Aug 2026 decision, C-168 (a)). Unset: package keeps its quantity. */
  cardDerivesPackage?: true
  /**
   * OOH's large-format gate (W5k, moved from its container): over 30
   * panel-granularity lines the cards are hidden behind a summary with
   * "Open expert view", and the grid opens once on load (also after a
   * large-format ingest accept). Unset: none of these.
   */
  largeFormatGate?: true
  /** The card summary's first and third cells, as [label, line field] (OOH: Network, Format). Unset: by `addStation`, `sites` and `stations`. */
  cardCells?: readonly [readonly [string, string], readonly [string, string]]
  /**
   * The card summary's second cell, for a channel with no buy types
   * (Production, W5l: its Publisher). Unset: the line's buy type.
   */
  cardBuyTypeCell?: readonly [string, string]
  /**
   * The channel's bursts are a unit cost and a quantity, not a budget
   * (Production, W5l, moved from its container). The card draws Cost,
   * Quantity, the dates and the line's burst total instead of the shared
   * budget rows; a burst's money is cost x quantity, written to the standard
   * `budget`, `buyAmount` and `calculatedValue` keys exactly as save persists
   * them, so the totals, the summary, the investment chart, the card title
   * and the expert carry read it with no rule of their own; the card's Unit
   * Cost field writes every burst's cost; and a new line starts with one cost
   * and quantity burst. Unset: the shared budget and rate bursts.
   */
  costQuantityBursts?: true
  /**
   * The container's `mediaTypes` prop fills the `mediaType` combobox on the
   * card and in the grid (Production's production types, W5l), and a new line
   * takes the first of them. Unset: the grid config's own options.
   */
  mediaTypeOptions?: true
  /**
   * Card combobox keys whose saved value is flagged "Not in Publishers, pick
   * one" when it matches no publisher name (Production's free-text
   * publishers). The value still shows and saves unchanged. Unset: no flag.
   */
  flagUnknownPublisherKeys?: readonly string[]
}

/**
 * The load rule Cinema, Radio and Newspaper share (W5f, W5g, W5i, moved from
 * their containers): `fields` over the hook's line, the line number and id
 * fallback from index + 1, each burst's saved `fee ?? 0`, and a line saved
 * with no bursts gets one burst with `emptyDeliverables` and fee 0.
 */
function savedLine(
  line: ContainerFormLine,
  saved: ContainerLine,
  { mbaNumber, index }: ContainerLineContext,
  code: string,
  fields: ContainerLine,
  emptyDeliverables: number,
): ContainerFormLine {
  const savedBursts = resolveLineItemBursts(saved)
  const lineNumber = Number(saved.line_item ?? saved.lineItem ?? index + 1) || index + 1
  const lineItemId = saved.line_item_id || saved.lineItemId || buildLineItemId(mbaNumber, code, lineNumber)
  return {
    ...line,
    ...fields,
    lineItemId,
    line_item_id: lineItemId,
    line_item: saved.line_item ?? saved.lineItem ?? index + 1,
    lineItem: saved.lineItem ?? saved.line_item ?? index + 1,
    bursts:
      savedBursts.length > 0
        ? line.bursts.map((burst, i) => ({ ...burst, fee: savedBursts[i]?.fee ?? 0 }))
        : [{ ...line.bursts[0], calculatedValue: emptyDeliverables, fee: 0 }],
  }
}

/** A saved line's deliverables for its one empty burst at the load rule (Radio, Newspaper). */
const loadedEmptyDeliverables = (saved: ContainerLine, feePct: number) =>
  computeLoadedDeliverables(
    String(saved.buy_type || saved.buyType || ""),
    {},
    Boolean(saved.budget_includes_fees || saved.budgetIncludesFees),
    feePct,
  )

/**
 * Build a fresh line-item defaults object from fieldMap (inDefaults only).
 * Returns `any` so RHF `append` / `defaultValues` accept the spread without
 * narrowing away required schema keys.
 */
export function buildDefaultLineItem(fieldMap: FieldMapEntry[]): any {
  const out: Record<string, any> = {}
  for (const entry of fieldMap) {
    if (!entry.inDefaults) continue
    out[entry.camel] = entry.default
  }
  return out
}

/**
 * Form default for a channel's line-item field array.
 * Empty on purpose: Add (and ContainerEmptyLinesPlaceholder) create the first
 * line. `buildDefaultLineItem` is for append only. Edit hydrate still replaces
 * this seed via useStableHydration — do not change that path.
 */
export function emptyChannelLineItemsDefault<T = any>(): T[] {
  return []
}

/**
 * Map an API/persisted line item → form camelCase fields (inHydration only).
 * Mirrors current transforms: string fields || "", booleans || false.
 * Does NOT fall back to fieldMap.default (preserves Television buy_type → "").
 */
export function mapHydrationToForm(
  fieldMap: FieldMapEntry[],
  apiItem: Record<string, unknown> | null | undefined,
): any {
  const src = apiItem ?? {}
  const out: Record<string, any> = {}
  for (const entry of fieldMap) {
    if (!entry.inHydration) continue
    const raw = src[entry.snake] ?? src[entry.camel]
    if (typeof entry.default === "boolean") {
      out[entry.camel] = Boolean(raw) || false
    } else {
      out[entry.camel] = (raw as string | undefined) || ""
    }
  }
  return out
}

/**
 * Map a form line item → API snake_case fields (inApi only).
 * Mirrors current transforms: string fields || "", booleans || false.
 */
export function mapFormToApi(
  fieldMap: FieldMapEntry[],
  formItem: Record<string, unknown> | null | undefined,
): any {
  const src = formItem ?? {}
  const out: Record<string, any> = {}
  for (const entry of fieldMap) {
    if (!entry.inApi) continue
    const raw = src[entry.camel]
    if (typeof entry.default === "boolean") {
      out[entry.snake] = Boolean(raw) || false
    } else {
      out[entry.snake] = (raw as string | undefined) || ""
    }
  }
  return out
}


export const PROGDISPLAY_CONTAINER_CONFIG: ContainerChannelConfig = {
  mediaTypeString: "Programmatic Display",
  mediaTypeIdCode: MEDIA_TYPE_ID_CODES.progDisplay,
  schema: progDisplayFormSchema,
  fetchPublishers: getPublishersForProgDisplay,
  toExpert: mapStandardProgDisplayLineItemsToExpertRows,
  fromExpert: mapProgDisplayExpertRowsToStandardLineItems as any,
  mergeFromExpert: mergeProgDisplayStandardFromExpertWithPrevious as any,
  serializeStandardBaseline: serializeProgDisplayStandardLineItemsBaseline,
  serializeExpertBaseline: serializeProgDisplayExpertRowsBaseline,
  createEmptyExpertRow: createEmptyProgDisplayExpertRow as any,
  billingMediaTypeLabel: "prog display",
  expertFromFeeKey: "feePctProgDisplay",
  summaryDimensions: {
    Platform: "platform",
    "Bid Strategy": "bidStrategy",
    "Buy Type": "buyType",
  },
  deliverableRoundingPolicy: "raw" as const,
  shell: {
    title: "Programmatic Display Media",
    themeKey: "progdisplay",
    timelineMediaTypeKey: "progDisplay",
    loadLabel: "Programmatic Display",
    exitConfirmYesAttr: "data-progdisplayexpert-exit-yes",
    entryModeAriaLabel: "Prog Display Media entry mode",
    expertDialogTitle: "Prog Display Media Expert Mode",
  },

  gridConfig: PROGDISPLAY_EXPERT_CHANNEL_CONFIG,
  calculatedVariant: "cpcCpvCpm",
  hasBursts: true,
  fieldMap: [
    {
      camel: "bidStrategy",
      snake: "bid_strategy",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "budgetIncludesFees",
      snake: "budget_includes_fees",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyType",
      snake: "buy_type",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyingDemo",
      snake: "buying_demo",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "clientPaysForMedia",
      snake: "client_pays_for_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creative",
      snake: "creative",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creativeTargeting",
      snake: "creative_targeting",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "fixedCostMedia",
      snake: "fixed_cost_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      // B23 FC2: hydrated and sent; no default, so new lines carry no key.
      camel: "fixedCostFrom",
      snake: "fixed_cost_from",
      excel: null,
      default: "",
      inDefaults: false,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "market",
      snake: "market",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "noadserving",
      snake: "no_adserving",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "placement",
      snake: "placement",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "platform",
      snake: "platform",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "site",
      snake: "site",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "size",
      snake: "size",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "targetingAttribute",
      snake: "targeting_attribute",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
  ],
}

export const PROGVIDEO_CONTAINER_CONFIG: ContainerChannelConfig = {
  mediaTypeString: "Programmatic Video",
  mediaTypeIdCode: MEDIA_TYPE_ID_CODES.progVideo,
  schema: progVideoFormSchema,
  fetchPublishers: getPublishersForProgVideo,
  toExpert: mapStandardProgVideoLineItemsToExpertRows,
  fromExpert: mapProgVideoExpertRowsToStandardLineItems as any,
  mergeFromExpert: mergeProgVideoStandardFromExpertWithPrevious as any,
  serializeStandardBaseline: serializeProgVideoStandardLineItemsBaseline,
  serializeExpertBaseline: serializeProgVideoExpertRowsBaseline,
  createEmptyExpertRow: createEmptyProgVideoExpertRow as any,
  billingMediaTypeLabel: "Prog Video",
  expertFromFeeKey: "feePctProgVideo",
  summaryDimensions: {
    Platform: "platform",
    "Bid Strategy": "bidStrategy",
    "Buy Type": "buyType",
  },
  deliverableRoundingPolicy: "raw" as const,
  shell: {
    title: "Programmatic Video Media",
    themeKey: "progvideo",
    timelineMediaTypeKey: "progVideo",
    loadLabel: "Programmatic Video",
    exitConfirmYesAttr: "data-progvideoexpert-exit-yes",
    entryModeAriaLabel: "Prog Video Media entry mode",
    expertDialogTitle: "Prog Video Media Expert Mode",
  },
  gridConfig: PROGVIDEO_EXPERT_CHANNEL_CONFIG,
  calculatedVariant: "cpcCpvCpm",
  hasBursts: true,
  fieldMap: [
    {
      camel: "bidStrategy",
      snake: "bid_strategy",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "budgetIncludesFees",
      snake: "budget_includes_fees",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyType",
      snake: "buy_type",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyingDemo",
      snake: "buying_demo",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "clientPaysForMedia",
      snake: "client_pays_for_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creative",
      snake: "creative",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creativeTargeting",
      snake: "creative_targeting",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "fixedCostMedia",
      snake: "fixed_cost_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      // B23 FC2: hydrated and sent; no default, so new lines carry no key.
      camel: "fixedCostFrom",
      snake: "fixed_cost_from",
      excel: null,
      default: "",
      inDefaults: false,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "market",
      snake: "market",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "noadserving",
      snake: "no_adserving",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "platform",
      snake: "platform",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "site",
      snake: "site",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "targetingAttribute",
      snake: "targeting_attribute",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
  ],
}

export const PROGBVOD_CONTAINER_CONFIG: ContainerChannelConfig = {
  mediaTypeString: "Programmatic BVOD",
  mediaTypeIdCode: MEDIA_TYPE_ID_CODES.progBVOD,
  schema: progBvodFormSchema,
  fetchPublishers: getPublishersForProgBvod,
  toExpert: mapStandardProgBvodLineItemsToExpertRows,
  fromExpert: mapProgBvodExpertRowsToStandardLineItems as any,
  mergeFromExpert: mergeProgBvodStandardFromExpertWithPrevious as any,
  serializeStandardBaseline: serializeProgBvodStandardLineItemsBaseline,
  serializeExpertBaseline: serializeProgBvodExpertRowsBaseline,
  createEmptyExpertRow: createEmptyProgBvodExpertRow as any,
  billingMediaTypeLabel: "prog bvod",
  expertFromFeeKey: "feePctProgBvod",
  summaryDimensions: {
    Platform: "platform",
    "Bid Strategy": "bidStrategy",
    "Buy Type": "buyType",
  },
  deliverableRoundingPolicy: "raw" as const,
  shell: {
    title: "Programmatic BVOD Media",
    themeKey: "progbvod",
    timelineMediaTypeKey: "progBvod",
    loadLabel: "Programmatic BVOD",
    exitConfirmYesAttr: "data-progbvodexpert-exit-yes",
    entryModeAriaLabel: "Prog BVOD Media entry mode",
    expertDialogTitle: "Prog BVOD Media Expert Mode",
  },
  gridConfig: PROGBVOD_EXPERT_CHANNEL_CONFIG,
  calculatedVariant: "cpcCpvCpm",
  hasBursts: true,
  fieldMap: [
    {
      camel: "bidStrategy",
      snake: "bid_strategy",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "budgetIncludesFees",
      snake: "budget_includes_fees",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyType",
      snake: "buy_type",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyingDemo",
      snake: "buying_demo",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "clientPaysForMedia",
      snake: "client_pays_for_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creative",
      snake: "creative",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creativeTargeting",
      snake: "creative_targeting",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "fixedCostMedia",
      snake: "fixed_cost_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      // B23 FC2: hydrated and sent; no default, so new lines carry no key.
      camel: "fixedCostFrom",
      snake: "fixed_cost_from",
      excel: null,
      default: "",
      inDefaults: false,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "market",
      snake: "market",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "noadserving",
      snake: "no_adserving",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "platform",
      snake: "platform",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
  ],
}

export const PROGAUDIO_CONTAINER_CONFIG: ContainerChannelConfig = {
  mediaTypeString: "Programmatic Audio",
  mediaTypeIdCode: MEDIA_TYPE_ID_CODES.progAudio,
  schema: progAudioFormSchema,
  fetchPublishers: getPublishersForProgAudio,
  toExpert: mapStandardProgAudioLineItemsToExpertRows,
  fromExpert: mapProgAudioExpertRowsToStandardLineItems as any,
  mergeFromExpert: mergeProgAudioStandardFromExpertWithPrevious as any,
  serializeStandardBaseline: serializeProgAudioStandardLineItemsBaseline,
  serializeExpertBaseline: serializeProgAudioExpertRowsBaseline,
  createEmptyExpertRow: createEmptyProgAudioExpertRow as any,
  billingMediaTypeLabel: "progaudio",
  expertFromFeeKey: "feePctProgAudio",
  summaryDimensions: {
    Platform: "platform",
    "Bid Strategy": "bidStrategy",
    "Buy Type": "buyType",
  },
  deliverableRoundingPolicy: "raw" as const,
  shell: {
    title: "Programmatic Audio Media",
    themeKey: "progaudio",
    timelineMediaTypeKey: "progAudio",
    loadLabel: "Programmatic Audio",
    exitConfirmYesAttr: "data-progaudioexpert-exit-yes",
    entryModeAriaLabel: "Prog Audio Media entry mode",
    expertDialogTitle: "Prog Audio Media Expert Mode",
  },
  gridConfig: PROGAUDIO_EXPERT_CHANNEL_CONFIG,
  calculatedVariant: "cpcCpvCpm",
  hasBursts: true,
  fieldMap: [
    {
      camel: "bidStrategy",
      snake: "bid_strategy",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "budgetIncludesFees",
      snake: "budget_includes_fees",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyType",
      snake: "buy_type",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyingDemo",
      snake: "buying_demo",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "clientPaysForMedia",
      snake: "client_pays_for_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creative",
      snake: "creative",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creativeTargeting",
      snake: "creative_targeting",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "fixedCostMedia",
      snake: "fixed_cost_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      // B23 FC2: hydrated and sent; no default, so new lines carry no key.
      camel: "fixedCostFrom",
      snake: "fixed_cost_from",
      excel: null,
      default: "",
      inDefaults: false,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "market",
      snake: "market",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "noadserving",
      snake: "no_adserving",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "placement",
      snake: "placement",
      excel: null,
      default: null,
      inDefaults: false,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "platform",
      snake: "platform",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "site",
      snake: "site",
      excel: null,
      default: null,
      inDefaults: false,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "targetingAttribute",
      snake: "targeting_attribute",
      excel: null,
      default: null,
      inDefaults: false,
      inHydration: true,
      inApi: true,
    },
  ],
}

export const PROGOOH_CONTAINER_CONFIG: ContainerChannelConfig = {
  mediaTypeString: "Programmatic OOH",
  mediaTypeIdCode: MEDIA_TYPE_ID_CODES.progOOH,
  schema: progOOHFormSchema,
  fetchPublishers: getPublishersForProgOoh,
  toExpert: mapStandardProgOohLineItemsToExpertRows,
  fromExpert: mapProgOohExpertRowsToStandardLineItems as any,
  mergeFromExpert: mergeProgOohStandardFromExpertWithPrevious as any,
  serializeStandardBaseline: serializeProgOohStandardLineItemsBaseline,
  serializeExpertBaseline: serializeProgOohExpertRowsBaseline,
  createEmptyExpertRow: createEmptyProgOohExpertRow as any,
  billingMediaTypeLabel: "prog ooh",
  expertFromFeeKey: "feePctProgOoh",
  summaryDimensions: {
    Platform: "platform",
    "Bid Strategy": "bidStrategy",
    "Buy Type": "buyType",
  },
  deliverableRoundingPolicy: "raw" as const,
  shell: {
    title: "Programmatic OOH Media",
    themeKey: "progooh",
    timelineMediaTypeKey: "progOoh",
    loadLabel: "Programmatic OOH",
    exitConfirmYesAttr: "data-progoohexpert-exit-yes",
    entryModeAriaLabel: "Prog OOH Media entry mode",
    expertDialogTitle: "Prog OOH Media Expert Mode",
  },
  gridConfig: PROGOOH_EXPERT_CHANNEL_CONFIG,
  calculatedVariant: "cpcCpvCpm",
  hasBursts: true,
  fieldMap: [
    {
      camel: "bidStrategy",
      snake: "bid_strategy",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "budgetIncludesFees",
      snake: "budget_includes_fees",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyType",
      snake: "buy_type",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyingDemo",
      snake: "buying_demo",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "clientPaysForMedia",
      snake: "client_pays_for_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creative",
      snake: "creative",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creativeTargeting",
      snake: "creative_targeting",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "fixedCostMedia",
      snake: "fixed_cost_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      // B23 FC2: hydrated and sent; no default, so new lines carry no key.
      camel: "fixedCostFrom",
      snake: "fixed_cost_from",
      excel: null,
      default: "",
      inDefaults: false,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "market",
      snake: "market",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "noadserving",
      snake: "no_adserving",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "platform",
      snake: "platform",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "targetingAttribute",
      snake: "targeting_attribute",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
  ],
}

/** Digital Display's line id: the stored one, else minted from its line number. */
function digiDisplayLineItemId(line: ContainerLine, lineNumber: number, mbaNumber: string): string {
  const stored = String(line?.line_item_id ?? line?.lineItemId ?? "").trim()
  return stored || buildLineItemId(mbaNumber, MEDIA_TYPE_ID_CODES.digitalDisplay, lineNumber)
}

export const DIGITALDISPLAY_CONTAINER_CONFIG: ContainerChannelConfig = {
  mediaTypeString: "Digital Display",
  mediaTypeIdCode: MEDIA_TYPE_ID_CODES.digitalDisplay,
  schema: digidisplayFormSchema,
  fetchPublishers: getPublishersForDigiDisplay,
  toExpert: (items, weekColumns, campaignStart, campaignEnd) =>
    mapStandardDigiDisplayLineItemsToExpertRows(
      asStandardDigiDisplayItems(items),
      weekColumns,
      campaignStart,
      campaignEnd,
    ),
  fromExpert: mapDigitalDisplayExpertRowsToStandardLineItems,
  mergeFromExpert: (standard, previous) =>
    mergeDigiDisplayStandardFromExpertWithPrevious(standard, asStandardDigiDisplayItems(previous)),
  serializeStandardBaseline: (items) =>
    serializeDigiDisplayStandardLineItemsBaseline(asStandardDigiDisplayItems(items)),
  serializeExpertBaseline: serializeDigiDisplayExpertRowsBaseline,
  createEmptyExpertRow: createEmptyDigitalDisplayExpertRow,
  // "digi display" keys the display ad serving rate (C-330).
  billingMediaTypeLabel: "digi display",
  billingBursts: getDigiDisplayBursts,
  // A saved burst with no date takes the campaign day, as the old container did.
  burstDateFallback: "campaignDay",
  sites: { noun: "Display", fetch: getDisplaySites, create: createDisplaySite, pickPublisher: true },
  // Load: platform and publisher both from the publisher first, targeting from
  // `targeting_attribute`, its own line ids, budgets as text and no saved fee.
  hydrateLine: (line, saved, { mbaNumber, index }) => {
    const lineNumber = pickLineItemNumber(saved, index + 1)
    const lineItemId = digiDisplayLineItemId(saved, lineNumber, mbaNumber)
    const savedBursts = resolveLineItemBursts(saved)
    const text = (value: unknown) => (value != null ? String(value) : "")
    return {
      ...line,
      platform: saved.publisher || saved.platform || "",
      publisher: saved.publisher || saved.platform || "",
      creativeTargeting: saved.creative_targeting || saved.targeting_attribute || "",
      bursts: line.bursts.map(({ fee: _fee, ...burst }, i) => ({
        ...burst,
        budget: text(savedBursts[i]?.budget),
        buyAmount: text(savedBursts[i]?.buyAmount),
      })),
      lineItemId,
      line_item_id: lineItemId,
      line_item: lineNumber,
      lineItem: lineNumber,
    }
  },
  // Save: platform and publisher aliases, `bid_strategy` as the buy type and
  // its own line ids.
  saveLine: (row, line, { mbaNumber, index }) => {
    const lineNumber = pickLineItemNumber(line, index + 1)
    return {
      ...row,
      platform: line.platform || line.publisher || "",
      publisher: line.publisher || line.platform || "",
      bid_strategy: line.buyType || "",
      line_item_id: digiDisplayLineItemId(line, lineNumber, mbaNumber),
      line_item: lineNumber,
    }
  },
  expertFromFeeKey: "feePctDigiDisplay",
  summaryDimensions: {
    Publisher: "publisher",
    Platform: "platform",
    "Buy Type": "buyType",
  },
  deliverableRoundingPolicy: "raw" as const,
  shell: {
    title: "Digital Display",
    themeKey: "digidisplay",
    timelineMediaTypeKey: "digitalDisplay",
    loadLabel: "Digital Display",
    exitConfirmYesAttr: "data-digitaldisplay-expert-exit-yes",
    entryModeAriaLabel: "Digital Display entry mode",
    expertDialogTitle: "Digital Display Expert Mode",
  },
  gridConfig: DIGITALDISPLAY_EXPERT_CHANNEL_CONFIG,
  calculatedVariant: "cpcCpvCpm",
  hasBursts: true,
  fieldMap: [
    {
      camel: "budgetIncludesFees",
      snake: "budget_includes_fees",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyType",
      snake: "buy_type",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyingDemo",
      snake: "buying_demo",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "clientPaysForMedia",
      snake: "client_pays_for_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creative",
      snake: "creative",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creativeTargeting",
      snake: "creative_targeting",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "fixedCostMedia",
      snake: "fixed_cost_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      // B23 FC2: hydrated and sent; no default, so new lines carry no key.
      camel: "fixedCostFrom",
      snake: "fixed_cost_from",
      excel: null,
      default: "",
      inDefaults: false,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "market",
      snake: "market",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "noadserving",
      snake: "no_adserving",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "placement",
      snake: "placement",
      excel: null,
      default: null,
      inDefaults: false,
      inHydration: true,
      inApi: false,
    },
    {
      camel: "platform",
      snake: "platform",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "publisher",
      snake: "publisher",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "site",
      snake: "site",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "size",
      snake: "size",
      excel: null,
      default: null,
      inDefaults: false,
      inHydration: true,
      inApi: false,
    },
    {
      camel: "targetingAttribute",
      snake: "targeting_attribute",
      excel: null,
      default: null,
      inDefaults: false,
      inHydration: true,
      inApi: false,
    },
  ],
}

export const DIGITALVIDEO_CONTAINER_CONFIG: ContainerChannelConfig = {
  mediaTypeString: "Digital Video",
  mediaTypeIdCode: MEDIA_TYPE_ID_CODES.digitalVideo,
  schema: digivideoFormSchema,
  fetchPublishers: getPublishersForDigiVideo,
  toExpert: mapStandardDigiVideoLineItemsToExpertRows,
  fromExpert: mapDigiVideoExpertRowsToStandardLineItems,
  mergeFromExpert: mergeDigiVideoStandardFromExpertWithPrevious,
  serializeStandardBaseline: serializeDigiVideoStandardLineItemsBaseline,
  serializeExpertBaseline: serializeDigiVideoExpertRowsBaseline,
  createEmptyExpertRow: createEmptyDigiVideoExpertRow,
  // "Digi Video" keys the video ad serving rate (C-330).
  billingMediaTypeLabel: "Digi Video",
  billingBursts: getDigiVideoBursts,
  burstDateFallback: "now",
  sites: { noun: "Video", fetch: getVideoSites, create: createVideoSite },
  expertFromFeeKey: "feePctDigiVideo",
  summaryDimensions: {
    Publisher: "publisher",
    Platform: "platform",
    "Bid Strategy": "bidStrategy",
    "Buy Type": "buyType",
  },
  deliverableRoundingPolicy: "raw" as const,
  shell: {
    title: "Digital Video Media",
    themeKey: "digivideo",
    timelineMediaTypeKey: "digitalVideo",
    loadLabel: "Digital Video",
    exitConfirmYesAttr: "data-digivideo-expert-exit-yes",
    entryModeAriaLabel: "Digi Video entry mode",
    expertDialogTitle: "Digi Video Expert Mode",
  },
  gridConfig: DIGIVIDEO_EXPERT_CHANNEL_CONFIG,
  calculatedVariant: "cpcCpvCpm",
  hasBursts: true,
  fieldMap: [
    {
      camel: "bidStrategy",
      snake: "bid_strategy",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "budgetIncludesFees",
      snake: "budget_includes_fees",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyType",
      snake: "buy_type",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyingDemo",
      snake: "buying_demo",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "clientPaysForMedia",
      snake: "client_pays_for_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creative",
      snake: "creative",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creativeTargeting",
      snake: "creative_targeting",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "fixedCostMedia",
      snake: "fixed_cost_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      // B23 FC2: hydrated and sent; no default, so new lines carry no key.
      camel: "fixedCostFrom",
      snake: "fixed_cost_from",
      excel: null,
      default: "",
      inDefaults: false,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "market",
      snake: "market",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "noadserving",
      snake: "no_adserving",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "platform",
      snake: "platform",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "publisher",
      snake: "publisher",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "site",
      snake: "site",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "targetingAttribute",
      snake: "targeting_attribute",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
  ],
}

export const DIGITALAUDIO_CONTAINER_CONFIG: ContainerChannelConfig = {
  mediaTypeString: "Digital Audio",
  mediaTypeIdCode: MEDIA_TYPE_ID_CODES.digitalAudio,
  schema: digiAudioFormSchema,
  fetchPublishers: getPublishersForDigiAudio,
  toExpert: mapStandardDigiAudioLineItemsToExpertRows,
  fromExpert: mapDigitalAudioExpertRowsToStandardLineItems,
  mergeFromExpert: mergeDigiAudioStandardFromExpertWithPrevious,
  serializeStandardBaseline: serializeDigiAudioStandardLineItemsBaseline,
  serializeExpertBaseline: serializeDigiAudioExpertRowsBaseline,
  createEmptyExpertRow: createEmptyDigitalAudioExpertRow,
  // "digi audio" keys the audio ad serving rate (C-330).
  billingMediaTypeLabel: "digi audio",
  billingBursts: getDigiAudioBursts,
  expertApplyKeepsExpanded: true,
  burstDateFallback: "now",
  sites: { noun: "Audio", fetch: getAudioSites, create: createAudioSite, pickPublisher: true },
  expertFromFeeKey: "feePctDigiAudio",
  summaryDimensions: {
    Publisher: "publisher",
    Platform: "platform",
    "Bid Strategy": "bidStrategy",
    "Buy Type": "buyType",
  },
  deliverableRoundingPolicy: "rounded" as const,
  shell: {
    title: "Digital Audio",
    themeKey: "digiaudio",
    timelineMediaTypeKey: "digitalAudio",
    loadLabel: "Digital Audio",
    exitConfirmYesAttr: "data-digiaudio-expert-exit-yes",
    entryModeAriaLabel: "Digital Audio entry mode",
    expertDialogTitle: "Digital Audio Expert Mode",
  },
  gridConfig: DIGIAUDIO_EXPERT_CHANNEL_CONFIG,
  calculatedVariant: "cpcCpvCpm",
  hasBursts: true,
  fieldMap: [
    {
      camel: "bidStrategy",
      snake: "bid_strategy",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "budgetIncludesFees",
      snake: "budget_includes_fees",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyType",
      snake: "buy_type",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyingDemo",
      snake: "buying_demo",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "clientPaysForMedia",
      snake: "client_pays_for_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creative",
      snake: "creative",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creativeTargeting",
      snake: "creative_targeting",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "fixedCostMedia",
      snake: "fixed_cost_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      // B23 FC2: hydrated and sent; no default, so new lines carry no key.
      camel: "fixedCostFrom",
      snake: "fixed_cost_from",
      excel: null,
      default: "",
      inDefaults: false,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "market",
      snake: "market",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "noadserving",
      snake: "no_adserving",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "platform",
      snake: "platform",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "publisher",
      snake: "publisher",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "site",
      snake: "site",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
  ],
}

export const BVOD_CONTAINER_CONFIG: ContainerChannelConfig = {
  mediaTypeString: "BVOD",
  mediaTypeIdCode: MEDIA_TYPE_ID_CODES.bvod,
  schema: bvodFormSchema,
  fetchPublishers: getPublishersForBvod,
  toExpert: mapStandardBvodLineItemsToExpertRows,
  fromExpert: mapBvodExpertRowsToStandardLineItems,
  mergeFromExpert: mergeBvodStandardFromExpertWithPrevious,
  serializeStandardBaseline: serializeBvodStandardLineItemsBaseline,
  serializeExpertBaseline: serializeBvodExpertRowsBaseline,
  createEmptyExpertRow: createEmptyBvodExpertRow,
  // "BVOD" keys the video ad serving rate (C-330).
  billingMediaTypeLabel: "BVOD",
  billingBursts: getBvodBursts,
  expertApplyKeepsExpanded: true,
  sites: { noun: "BVOD", fetch: getBVODSites, create: createBVODSite, pickPublisher: true },
  // Load: platform first then publisher, a blank site falls back to the
  // station, then the publisher; targeting from `targeting`; burst keys in
  // camel or snake case (`rate`, `buy_amount`, `start_date`, `end_date`);
  // Budget Includes Fees from the snake key, as the old container read it.
  hydrateLine: (line, saved, { feePct, campaignStartDate, campaignEndDate }) => {
    const savedBursts = resolveLineItemBursts(saved)
    const platform = saved.platform || saved.publisher || ""
    return {
      ...line,
      platform,
      publisher: saved.publisher || platform,
      site: saved.site || saved.station || saved.publisher || platform,
      creativeTargeting: saved.creative_targeting || saved.targeting || "",
      bursts:
        savedBursts.length > 0
          ? savedBursts.map((burst) => ({
              budget: burst.budget || "",
              buyAmount: burst.buyAmount || burst.rate || burst.buy_amount || "",
              startDate:
                coerceBurstDateLocal(burst.startDate ?? burst.start_date) ??
                defaultMediaBurstStartDate(campaignStartDate, campaignEndDate),
              endDate:
                coerceBurstDateLocal(burst.endDate ?? burst.end_date) ??
                defaultMediaBurstEndDate(campaignStartDate, campaignEndDate),
              calculatedValue: computeLoadedDeliverables(
                String(saved.buy_type || saved.buyType || ""),
                burst,
                !!saved.budget_includes_fees,
                feePct || 0,
              ),
              fee: burst.fee ?? 0,
              adServingRatePct: burst.adServingRatePct,
              adServingImpressions: burst.adServingImpressions,
            }))
          : line.bursts,
    }
  },
  // Save: the platform alias and `targeting` from the card's targeting.
  saveLine: (row, line) => ({
    ...row,
    platform: line.platform || line.publisher || "",
    publisher: line.publisher || "",
    targeting: line.creativeTargeting || "",
  }),
  expertFromFeeKey: "feePctBvod",
  summaryDimensions: {
    Publisher: "publisher",
    Platform: "platform",
    "Bid Strategy": "bidStrategy",
    "Buy Type": "buyType",
  },
  deliverableRoundingPolicy: "rounded" as const,
  shell: {
    title: "BVOD Media",
    themeKey: "bvod",
    timelineMediaTypeKey: "bvod",
    loadLabel: "BVOD",
    exitConfirmYesAttr: "data-bvod-expert-exit-yes",
    entryModeAriaLabel: "BVOD entry mode",
    expertDialogTitle: "BVOD Expert Mode",
  },
  gridConfig: BVOD_EXPERT_CHANNEL_CONFIG,
  calculatedVariant: "cpcCpvCpm",
  hasBursts: true,
  fieldMap: [
    {
      camel: "bidStrategy",
      snake: "bid_strategy",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "budgetIncludesFees",
      snake: "budget_includes_fees",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyType",
      snake: "buy_type",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyingDemo",
      snake: "buying_demo",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "clientPaysForMedia",
      snake: "client_pays_for_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creative",
      snake: "creative",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creativeTargeting",
      snake: "creative_targeting",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "fixedCostMedia",
      snake: "fixed_cost_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      // B23 FC2: hydrated and sent; no default, so new lines carry no key.
      camel: "fixedCostFrom",
      snake: "fixed_cost_from",
      excel: null,
      default: "",
      inDefaults: false,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "market",
      snake: "market",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "noadserving",
      snake: "no_adserving",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "platform",
      snake: "platform",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "publisher",
      snake: "publisher",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "site",
      snake: "site",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
  ],
}

export const TELEVISION_CONTAINER_CONFIG: ContainerChannelConfig = {
  mediaTypeString: "Television",
  mediaTypeIdCode: MEDIA_TYPE_ID_CODES.television,
  schema: televisionFormSchema,
  fetchPublishers: getPublishersForTelevision,
  toExpert: mapStandardTvLineItemsToExpertRows,
  fromExpert: mapTvExpertRowsToStandardLineItems,
  mergeFromExpert: mergeTelevisionStandardFromExpertWithPrevious,
  serializeStandardBaseline: serializeTelevisionStandardLineItemsBaseline,
  serializeExpertBaseline: serializeTelevisionExpertRowsBaseline,
  createEmptyExpertRow: createEmptyTelevisionExpertRow,
  // "television", no line id, No Ad Serving false, deliverables from TARPs.
  billingMediaTypeLabel: "television",
  billingBursts: getTelevisionBursts,
  expertFromFeeKey: "feePctTelevision",
  dedupeOnLoad: TELEVISION_LOAD_KEY,
  hydrateLine: televisionHydrateLine,
  excelRow: televisionExcelRow,
  // New lines as the old container built them: dated now, 30s, no TARPs; the
  // footer's Add also gives the line its Ad Size and TARPs.
  newLine: (ids, footer) => ({
    ...buildDefaultLineItem(TELEVISION_CONTAINER_CONFIG.fieldMap),
    buyType: "",
    ...(footer ? { size: "30s", tarps: "" } : {}),
    ...ids,
    bursts: [{ ...televisionBurstDefaults({ startDate: new Date(), endDate: new Date() }), _reactKey: newBurstReactKey() }],
  }),
  newBurst: televisionBurstDefaults,
  copyToBursts: ["size"],
  addStation: true,
  stations: { fetch: getTVStations, create: createTVStation },
  shell: {
    title: "Television Media",
    themeKey: "television",
    timelineMediaTypeKey: "television",
    loadLabel: "TV",
    exitConfirmYesAttr: "data-tv-expert-exit-yes",
    entryModeAriaLabel: "Television entry mode",
    expertDialogTitle: "Television Expert Mode",
  },
  summaryDimensions: {
    Network: "network",
    Station: "station",
    Daypart: "daypart",
    "Buy Type": "buyType",
  },
  deliverableRoundingPolicy: "rounded" as const,
  gridConfig: TELEVISION_EXPERT_CHANNEL_CONFIG,
  calculatedVariant: "television",
  hasBursts: true,
  fieldMap: [
    {
      camel: "bidStrategy",
      snake: "bid_strategy",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: false,
    },
    {
      camel: "budgetIncludesFees",
      snake: "budget_includes_fees",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyType",
      snake: "buy_type",
      excel: null,
      default: "cpp",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyingDemo",
      snake: "buying_demo",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "clientPaysForMedia",
      snake: "client_pays_for_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creative",
      snake: "creative",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creativeTargeting",
      snake: "creative_targeting",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: false,
    },
    {
      camel: "daypart",
      snake: "daypart",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "fixedCostMedia",
      snake: "fixed_cost_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      // B23 FC2: hydrated and sent; no default, so new lines carry no key.
      camel: "fixedCostFrom",
      snake: "fixed_cost_from",
      excel: null,
      default: "",
      inDefaults: false,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "market",
      snake: "market",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "network",
      snake: "network",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "noadserving",
      snake: "no_adserving",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: false,
    },
    {
      camel: "placement",
      snake: "placement",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "size",
      snake: "size",
      excel: null,
      default: null,
      inDefaults: false,
      inHydration: true,
      inApi: false,
    },
    {
      camel: "station",
      snake: "station",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "tarps",
      snake: "tarps",
      excel: null,
      default: null,
      inDefaults: false,
      inHydration: true,
      inApi: false,
    },
  ],
}

export const RADIO_CONTAINER_CONFIG: ContainerChannelConfig = {
  mediaTypeString: "Radio",
  mediaTypeIdCode: MEDIA_TYPE_ID_CODES.radio,
  schema: radioFormSchema,
  fetchPublishers: getPublishersForRadio,
  toExpert: mapStandardRadioLineItemsToExpertRows,
  fromExpert: mapRadioExpertRowsToStandardLineItems,
  mergeFromExpert: mergeRadioStandardFromExpertWithPrevious,
  serializeStandardBaseline: serializeRadioStandardLineItemsBaseline,
  serializeExpertBaseline: serializeRadioExpertRowsBaseline,
  createEmptyExpertRow: createEmptyRadioExpertRow,
  // "radio", no line id, the line's No Ad Serving box (FB-6), saved deliverables.
  billingMediaTypeLabel: "radio",
  billingBursts: getRadioBursts,
  expertFromFeeKey: "feePctRadio",
  burstDateFallback: "campaignDay",
  bareHydratedBursts: true,
  dedupeOnLoad: RADIO_LOAD_DEDUPE,
  ownPublishEcho: true,
  // Load (W5g, moved from its container): network from network, platform or
  // publisher (platform takes it too), station from station or site, its own
  // line number and id fallback (index + 1), each burst's saved `fee ?? 0`,
  // and a line saved with no bursts gets one at the load rule.
  hydrateLine: (line, saved, ctx) => {
    const network = saved.network || saved.platform || saved.publisher || ""
    return savedLine(
      line,
      saved,
      ctx,
      MEDIA_TYPE_ID_CODES.radio,
      { network, station: saved.station || saved.site || "", platform: network },
      loadedEmptyDeliverables(saved, ctx.feePct),
    )
  },
  excelRow: radioExcelRow,
  addStation: true,
  stations: { fetch: getRadioStations, create: createRadioStation },
  shell: {
    title: "Radio Media",
    themeKey: "radio",
    timelineMediaTypeKey: "radio",
    loadLabel: "Radio",
    exitConfirmYesAttr: "data-radio-expert-exit-yes",
    entryModeAriaLabel: "Radio entry mode",
    expertDialogTitle: "Radio Expert Mode",
  },
  summaryDimensions: {
    Network: "network",
    Station: "station",
    "Bid Strategy": "bidStrategy",
    "Buy Type": "buyType",
  },
  deliverableRoundingPolicy: "raw" as const,
  gridConfig: RADIO_EXPERT_CHANNEL_CONFIG,
  calculatedVariant: "radio",
  hasBursts: true,
  fieldMap: [
    {
      camel: "bidStrategy",
      snake: "bid_strategy",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "budgetIncludesFees",
      snake: "budget_includes_fees",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyType",
      snake: "buy_type",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyingDemo",
      snake: "buying_demo",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "clientPaysForMedia",
      snake: "client_pays_for_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creative",
      snake: "creative",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: false,
      inApi: true,
    },
    {
      camel: "creativeTargeting",
      snake: "creative_targeting",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: false,
      inApi: true,
    },
    {
      camel: "duration",
      snake: "duration",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "fixedCostMedia",
      snake: "fixed_cost_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      // B23 FC2: hydrated and sent; no default, so new lines carry no key.
      camel: "fixedCostFrom",
      snake: "fixed_cost_from",
      excel: null,
      default: "",
      inDefaults: false,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "format",
      snake: "format",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "market",
      snake: "market",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "network",
      snake: "network",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "noadserving",
      snake: "no_adserving",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "placement",
      snake: "placement",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "platform",
      snake: "platform",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "station",
      snake: "station",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
  ],
}

export const SEARCH_CONTAINER_CONFIG: ContainerChannelConfig = {
  mediaTypeString: "Search",
  mediaTypeIdCode: MEDIA_TYPE_ID_CODES.search,
  schema: searchFormSchema,
  fetchPublishers: getPublishersForSearch,
  toExpert: mapStandardSearchLineItemsToExpertRows,
  fromExpert: mapSearchExpertRowsToStandardLineItems as any,
  mergeFromExpert: mergeSearchStandardFromExpertWithPrevious as any,
  serializeStandardBaseline: serializeSearchStandardLineItemsBaseline,
  serializeExpertBaseline: serializeSearchExpertRowsBaseline,
  createEmptyExpertRow: createEmptySearchExpertRow as any,
  billingMediaTypeLabel: "search",
  expertFromFeeKey: "feePctSearch",
  summaryDimensions: {
    Platform: "platform",
    "Bid Strategy": "bidStrategy",
    "Buy Type": "buyType",
  },
  deliverableRoundingPolicy: "raw" as const,
  shell: {
    title: "Search Media",
    themeKey: "search",
    timelineMediaTypeKey: "search",
    loadLabel: "Search",
    exitConfirmYesAttr: "data-searchexpert-exit-yes",
    entryModeAriaLabel: "Search Media entry mode",
    expertDialogTitle: "Search Media Expert Mode",
  },
  gridConfig: SEARCH_EXPERT_CHANNEL_CONFIG,
  calculatedVariant: "cpcCpvCpm",
  hasBursts: true,
  fieldMap: [
    {
      camel: "bidStrategy",
      snake: "bid_strategy",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "budgetIncludesFees",
      snake: "budget_includes_fees",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyType",
      snake: "buy_type",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyingDemo",
      snake: "buying_demo",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "clientPaysForMedia",
      snake: "client_pays_for_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creative",
      snake: "creative",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creativeTargeting",
      snake: "creative_targeting",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "fixedCostMedia",
      snake: "fixed_cost_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      // B23 FC2: hydrated and sent; no default, so new lines carry no key.
      camel: "fixedCostFrom",
      snake: "fixed_cost_from",
      excel: null,
      default: "",
      inDefaults: false,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "market",
      snake: "market",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "noadserving",
      snake: "no_adserving",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "platform",
      snake: "platform",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
  ],
}

export const SOCIALMEDIA_CONTAINER_CONFIG: ContainerChannelConfig = {
  mediaTypeString: "Social Media",
  mediaTypeIdCode: MEDIA_TYPE_ID_CODES.socialMedia,
  schema: socialMediaFormSchema,
  fetchPublishers: getPublishersForSocialMedia,
  toExpert: mapStandardSocialMediaLineItemsToExpertRows,
  fromExpert: mapSocialMediaExpertRowsToStandardLineItems,
  mergeFromExpert: mergeSocialMediaStandardFromExpertWithPrevious,
  serializeStandardBaseline: serializeSocialMediaStandardLineItemsBaseline,
  serializeExpertBaseline: serializeSocialMediaExpertRowsBaseline,
  createEmptyExpertRow: createEmptySocialMediaExpertRow,
  billingMediaTypeLabel: "social",
  billingBursts: getSocialMediaBursts,
  burstDateFallback: "campaignDay",
  expertFromFeeKey: "feePctSocial",
  summaryDimensions: {
    Platform: "platform",
    "Bid Strategy": "bidStrategy",
    "Buy Type": "buyType",
  },
  deliverableRoundingPolicy: "raw" as const,
  shell: {
    title: "Social Media",
    themeKey: "socialmedia",
    timelineMediaTypeKey: "socialMedia",
    loadLabel: "Social Media",
    exitConfirmYesAttr: "data-socialmedia-expert-exit-yes",
    entryModeAriaLabel: "Social Media entry mode",
    expertDialogTitle: "Social Media Expert Mode",
  },
  gridConfig: SOCIALMEDIA_EXPERT_CHANNEL_CONFIG,
  calculatedVariant: "cpcCpvCpm",
  hasBursts: true,
  fieldMap: [
    {
      camel: "bidStrategy",
      snake: "bid_strategy",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "budgetIncludesFees",
      snake: "budget_includes_fees",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyType",
      snake: "buy_type",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyingDemo",
      snake: "buying_demo",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "clientPaysForMedia",
      snake: "client_pays_for_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creative",
      snake: "creative",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creativeTargeting",
      snake: "creative_targeting",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "fixedCostMedia",
      snake: "fixed_cost_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      // B23 FC2: hydrated and sent; no default, so new lines carry no key.
      camel: "fixedCostFrom",
      snake: "fixed_cost_from",
      excel: null,
      default: "",
      inDefaults: false,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "market",
      snake: "market",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "noadserving",
      snake: "no_adserving",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "platform",
      snake: "platform",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
  ],
}

export const INFLUENCERS_CONTAINER_CONFIG: ContainerChannelConfig = {
  mediaTypeString: "Influencers",
  mediaTypeIdCode: MEDIA_TYPE_ID_CODES.influencers,
  schema: influencersFormSchema,
  fetchPublishers: getPublishersForInfluencers,
  toExpert: mapStandardInfluencersLineItemsToExpertRows,
  fromExpert: mapInfluencersExpertRowsToStandardLineItems,
  mergeFromExpert: mergeInfluencersStandardFromExpertWithPrevious,
  serializeStandardBaseline: serializeInfluencersStandardLineItemsBaseline,
  serializeExpertBaseline: serializeInfluencersExpertRowsBaseline,
  createEmptyExpertRow: createEmptyInfluencersExpertRow,
  billingMediaTypeLabel: "influencers",
  billingBursts: getInfluencersBursts,
  burstDateFallback: "now",
  bareHydratedBursts: true,
  duplicatePlacement: "after",
  excelLineIds: false,
  expertFromFeeKey: "feePctInfluencers",
  summaryDimensions: {
    Platform: "platform",
    "Bid Strategy": "bidStrategy",
    "Buy Type": "buyType",
  },
  deliverableRoundingPolicy: "raw" as const,
  shell: {
    title: "Influencers Media",
    themeKey: "influencers",
    timelineMediaTypeKey: "influencers",
    loadLabel: "Influencers",
    exitConfirmYesAttr: "data-influencersexpert-exit-yes",
    entryModeAriaLabel: "Influencers Media entry mode",
    expertDialogTitle: "Influencers Media Expert Mode",
  },
  gridConfig: INFLUENCERS_EXPERT_CHANNEL_CONFIG,
  calculatedVariant: "cpcCpvCpm",
  hasBursts: true,
  fieldMap: [
    {
      camel: "bidStrategy",
      snake: "bid_strategy",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "budgetIncludesFees",
      snake: "budget_includes_fees",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyType",
      snake: "buy_type",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyingDemo",
      snake: "buying_demo",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: false,
    },
    {
      camel: "campaign",
      snake: "campaign",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "clientPaysForMedia",
      snake: "client_pays_for_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creative",
      snake: "creative",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: false,
    },
    {
      camel: "creativeTargeting",
      snake: "creative_targeting",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: false,
    },
    {
      camel: "fixedCostMedia",
      snake: "fixed_cost_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      // B23 FC2: hydrated and sent; no default, so new lines carry no key.
      camel: "fixedCostFrom",
      snake: "fixed_cost_from",
      excel: null,
      default: "",
      inDefaults: false,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "market",
      snake: "market",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: false,
    },
    {
      camel: "noadserving",
      snake: "no_adserving",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "objective",
      snake: "objective",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "platform",
      snake: "platform",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "targetingAttribute",
      snake: "targeting_attribute",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
  ],
}

export const INTEGRATION_CONTAINER_CONFIG: ContainerChannelConfig = {
  mediaTypeString: "Integration",
  mediaTypeIdCode: MEDIA_TYPE_ID_CODES.integration,
  schema: integrationFormSchema,
  fetchPublishers: getPublishersForIntegration,
  toExpert: mapStandardIntegrationLineItemsToExpertRows,
  fromExpert: mapIntegrationExpertRowsToStandardLineItems,
  mergeFromExpert: mergeIntegrationStandardFromExpertWithPrevious,
  serializeStandardBaseline: serializeIntegrationStandardLineItemsBaseline,
  serializeExpertBaseline: serializeIntegrationExpertRowsBaseline,
  createEmptyExpertRow: createEmptyIntegrationExpertRow,
  billingMediaTypeLabel: "integration",
  billingBursts: getIntegrationBursts,
  burstDateFallback: "campaignDay",
  duplicatePlacement: "after",
  dedupeOnLoad: INTEGRATION_LOAD_DEDUPE,
  excelPackageKeepsQuantity: true,
  expertFromFeeKey: "feePctIntegration",
  summaryDimensions: {
    Platform: "platform",
    "Bid Strategy": "bidStrategy",
    "Buy Type": "buyType",
  },
  deliverableRoundingPolicy: "raw" as const,
  shell: {
    title: "Integration Media",
    themeKey: "integration",
    timelineMediaTypeKey: "integration",
    loadLabel: "Integration",
    exitConfirmYesAttr: "data-integrationexpert-exit-yes",
    entryModeAriaLabel: "Integration Media entry mode",
    expertDialogTitle: "Integration Media Expert Mode",
  },
  gridConfig: INTEGRATION_EXPERT_CHANNEL_CONFIG,
  calculatedVariant: "cpcCpvCpm",
  hasBursts: true,
  fieldMap: [
    {
      camel: "bidStrategy",
      snake: "bid_strategy",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "budgetIncludesFees",
      snake: "budget_includes_fees",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyType",
      snake: "buy_type",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyingDemo",
      snake: "buying_demo",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "campaign",
      snake: "campaign",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "clientPaysForMedia",
      snake: "client_pays_for_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creative",
      snake: "creative",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "creativeTargeting",
      snake: "creative_targeting",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "fixedCostMedia",
      snake: "fixed_cost_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      // B23 FC2: hydrated and sent; no default, so new lines carry no key.
      camel: "fixedCostFrom",
      snake: "fixed_cost_from",
      excel: null,
      default: "",
      inDefaults: false,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "market",
      snake: "market",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      // C-36: Integration keeps camel `noAdserving` (all other channels: `noadserving`).
      // Load-bearing for IntegrationContainer + schemas + expert mappings — do not flip alone.
      camel: "noAdserving",
      snake: "no_adserving",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "objective",
      snake: "objective",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "platform",
      snake: "platform",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "targetingAttribute",
      snake: "targeting_attribute",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
  ],
}

export const OOH_CONTAINER_CONFIG: ContainerChannelConfig = {
  mediaTypeString: "OOH",
  mediaTypeIdCode: MEDIA_TYPE_ID_CODES.ooh,
  schema: oohFormSchema,
  fetchPublishers: getPublishersForOoh,
  toExpert: mapStandardOohLineItemsToExpertRows,
  fromExpert: mapOohExpertRowsToStandardLineItems,
  mergeFromExpert: mergeOohStandardFromExpertWithPrevious,
  serializeStandardBaseline: serializeOohStandardLineItemsBaseline,
  serializeExpertBaseline: serializeOohExpertRowsBaseline,
  createEmptyExpertRow: createEmptyOohExpertRow,
  // OOH's own shape (W5k, moved from its container): no line id, camel `noAdserving` (C-36).
  billingMediaTypeLabel: "ooh",
  billingBursts: getOohBursts,
  expertFromFeeKey: "feePctOoh",
  hydrateLine: oohHydrateLine,
  excelRow: oohExcelRow,
  excelPackageKeepsQuantity: true,
  // Create passes OOH's save rows back as its initial lines.
  ownPublishEcho: true,
  cardDerivesPackage: true,
  largeFormatGate: true,
  cardCells: [["Network", "network"], ["Format", "format"]],
  shell: {
    title: "OOH Media",
    themeKey: "ooh",
    timelineMediaTypeKey: "ooh",
    loadLabel: "OOH",
    exitConfirmYesAttr: "data-ooh-expert-exit-yes",
    entryModeAriaLabel: "OOH entry mode",
    expertDialogTitle: "OOH Expert Mode",
  },
  summaryDimensions: {
    Network: "network",
    Placement: "placement",
    Format: "format",
    "Buy Type": "buyType",
  },
  deliverableRoundingPolicy: "rounded" as const,
  gridConfig: OOH_EXPERT_CHANNEL_CONFIG,
  calculatedVariant: "ooh",
  hasBursts: true,
  fieldMap: [
    {
      camel: "budgetIncludesFees",
      snake: "budget_includes_fees",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyType",
      snake: "buy_type",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyingDemo",
      snake: "buying_demo",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "clientPaysForMedia",
      snake: "client_pays_for_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "fixedCostMedia",
      snake: "fixed_cost_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      // B23 FC2: hydrated and sent; no default, so new lines carry no key.
      camel: "fixedCostFrom",
      snake: "fixed_cost_from",
      excel: null,
      default: "",
      inDefaults: false,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "format",
      snake: "format",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "market",
      snake: "market",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "network",
      snake: "network",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      // C-36: OOH keeps camel `noAdserving` (all other channels: `noadserving`).
      // Load-bearing for OOHContainer + schemas + expert mappings — do not flip alone.
      camel: "noAdserving",
      snake: "no_adserving",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "placement",
      snake: "placement",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "size",
      snake: "size",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "type",
      snake: "type",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
  ],
}

export const CINEMA_CONTAINER_CONFIG: ContainerChannelConfig = {
  mediaTypeString: "Cinema",
  mediaTypeIdCode: MEDIA_TYPE_ID_CODES.cinema,
  schema: cinemaFormSchema,
  fetchPublishers: getPublishersForCinema,
  toExpert: mapStandardCinemaLineItemsToExpertRows,
  fromExpert: mapCinemaExpertRowsToStandardLineItems,
  mergeFromExpert: mergeCinemaStandardFromExpertWithPrevious,
  serializeStandardBaseline: serializeCinemaStandardLineItemsBaseline,
  serializeExpertBaseline: serializeCinemaExpertRowsBaseline,
  createEmptyExpertRow: createEmptyCinemaExpertRow,
  // "cinema", no line id, the line's No Ad Serving box (FB-6), saved deliverables.
  billingMediaTypeLabel: "cinema",
  billingBursts: getCinemaBursts,
  expertFromFeeKey: "feePctCinema",
  burstDateFallback: "now",
  bareHydratedBursts: true,
  // Load: its own line number and id fallback (index + 1), each burst's saved
  // `fee ?? 0`, and a line saved with no bursts gets one at the card's rule
  // (fixed cost gives 1).
  hydrateLine: (line, saved, ctx) =>
    savedLine(
      line,
      saved,
      ctx,
      MEDIA_TYPE_ID_CODES.cinema,
      {},
      cinemaCardDeliverables({}, String(saved.buy_type || saved.buyType || ""), false, ctx.feePct),
    ),
  excelRow: cinemaExcelRow,
  cardDeliverables: cinemaCardDeliverables,
  addStation: true,
  shell: {
    title: "Cinema",
    themeKey: "cinema",
    timelineMediaTypeKey: "cinema",
    loadLabel: "Cinema",
    exitConfirmYesAttr: "data-cinemaexpert-exit-yes",
  },
  summaryDimensions: {
    Network: "network",
    Station: "station",
    Placement: "placement",
    "Buy Type": "buyType",
  },
  deliverableRoundingPolicy: "rounded" as const,
  gridConfig: CINEMA_EXPERT_CHANNEL_CONFIG,
  calculatedVariant: "cinema",
  hasBursts: true,
  fieldMap: [
    {
      camel: "bidStrategy",
      snake: "bid_strategy",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "budgetIncludesFees",
      snake: "budget_includes_fees",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyType",
      snake: "buy_type",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyingDemo",
      snake: "buying_demo",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "clientPaysForMedia",
      snake: "client_pays_for_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "duration",
      snake: "duration",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "fixedCostMedia",
      snake: "fixed_cost_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      // B23 FC2: hydrated and sent; no default, so new lines carry no key.
      camel: "fixedCostFrom",
      snake: "fixed_cost_from",
      excel: null,
      default: "",
      inDefaults: false,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "format",
      snake: "format",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "market",
      snake: "market",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "network",
      snake: "network",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "noadserving",
      snake: "no_adserving",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "placement",
      snake: "placement",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "station",
      snake: "station",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
  ],
}

export const NEWSPAPER_CONTAINER_CONFIG: ContainerChannelConfig = {
  mediaTypeString: "Newspaper",
  mediaTypeIdCode: MEDIA_TYPE_ID_CODES.newspaper,
  schema: newspapersFormSchema,
  fetchPublishers: getPublishersForNewspapers,
  toExpert: mapStandardNewspaperLineItemsToExpertRows,
  fromExpert: mapNewspaperExpertRowsToStandardLineItems,
  mergeFromExpert: mergeNewspaperStandardFromExpertWithPrevious,
  serializeStandardBaseline: serializeNewspaperStandardLineItemsBaseline,
  serializeExpertBaseline: serializeNewspaperExpertRowsBaseline,
  createEmptyExpertRow: createEmptyNewspaperExpertRow,
  // "newspapers", no line id, the line's No Ad Serving box (FB-6), saved deliverables.
  billingMediaTypeLabel: "newspapers",
  billingBursts: getNewspapersBursts,
  expertFromFeeKey: "feePctNewspaper",
  burstDateFallback: "now",
  bareHydratedBursts: true,
  // Load (W5i, moved from its container): network from network or publisher,
  // title from title or publication, then the shared load rule.
  hydrateLine: (line, saved, ctx) =>
    savedLine(
      line,
      saved,
      ctx,
      MEDIA_TYPE_ID_CODES.newspaper,
      { network: saved.network || saved.publisher || "", title: saved.title || saved.publication || "" },
      loadedEmptyDeliverables(saved, ctx.feePct),
    ),
  // Save: the publisher falls back to the network, as the old container wrote it.
  saveLine: (row, line) => ({ ...row, publisher: line.publisher || line.network || "" }),
  excelRow: newspaperExcelRow,
  addStation: true,
  stations: {
    key: "title",
    fetch: getNewspapers,
    create: ({ station, network }) => createNewspaper({ title: station, network }),
  },
  adSizes: { fetch: getNewspapersAdSizes, create: createNewspaperAdSize },
  shell: {
    title: "Newspaper Media",
    themeKey: "newspaper",
    timelineMediaTypeKey: "newspaper",
    loadLabel: "Newspaper",
    exitConfirmYesAttr: "data-newspaperexpert-exit-yes",
  },
  summaryDimensions: {
    Network: "network",
    Title: "title",
    "Buy Type": "buyType",
  },
  deliverableRoundingPolicy: "raw" as const,
  gridConfig: NEWSPAPER_EXPERT_CHANNEL_CONFIG,
  calculatedVariant: "newspaper",
  hasBursts: true,
  fieldMap: [
    {
      camel: "budgetIncludesFees",
      snake: "budget_includes_fees",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyType",
      snake: "buy_type",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyingDemo",
      snake: "buying_demo",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "clientPaysForMedia",
      snake: "client_pays_for_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "fixedCostMedia",
      snake: "fixed_cost_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      // B23 FC2: hydrated and sent; no default, so new lines carry no key.
      camel: "fixedCostFrom",
      snake: "fixed_cost_from",
      excel: null,
      default: "",
      inDefaults: false,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "format",
      snake: "format",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "market",
      snake: "market",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "network",
      snake: "network",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "noadserving",
      snake: "no_adserving",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: false,
    },
    {
      camel: "placement",
      snake: "placement",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "publisher",
      snake: "publisher",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      // A new line starts with a blank Ad Size, as the old container's Add did.
      camel: "size",
      snake: "size",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "title",
      snake: "title",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
  ],
}

export const MAGAZINES_CONTAINER_CONFIG: ContainerChannelConfig = {
  mediaTypeString: "Magazines",
  mediaTypeIdCode: MEDIA_TYPE_ID_CODES.magazines,
  schema: magazinesFormSchema,
  fetchPublishers: getPublishersForMagazines,
  toExpert: mapStandardMagazineLineItemsToExpertRows,
  fromExpert: mapMagazineExpertRowsToStandardLineItems,
  mergeFromExpert: mergeMagazineStandardFromExpertWithPrevious,
  serializeStandardBaseline: serializeMagazineStandardLineItemsBaseline,
  serializeExpertBaseline: serializeMagazinesExpertRowsBaseline,
  createEmptyExpertRow: createEmptyMagazinesExpertRow,
  // Newspaper's shape, label "magazines" (W5j, moved from its container).
  billingMediaTypeLabel: "magazines",
  billingBursts: getMagazinesBursts,
  expertFromFeeKey: "feePctMagazines",
  burstDateFallback: "now",
  bareHydratedBursts: true,
  // Load (W5j, moved from its container): Newspaper's rule, and the publisher
  // from publisher or network.
  hydrateLine: (line, saved, ctx) =>
    savedLine(
      line,
      saved,
      ctx,
      MEDIA_TYPE_ID_CODES.magazines,
      {
        network: saved.network || saved.publisher || "",
        title: saved.title || saved.publication || "",
        publisher: saved.publisher || saved.network || "",
      },
      loadedEmptyDeliverables(saved, ctx.feePct),
    ),
  saveLine: (row, line) => ({ ...row, publisher: line.publisher || line.network || "" }),
  excelRow: newspaperExcelRow,
  addStation: true,
  stations: {
    key: "title",
    fetch: getMagazines,
    create: ({ station, network }) => createMagazine({ title: station, network }),
  },
  adSizes: { fetch: getMagazinesAdSizes, create: createMagazineAdSize },
  shell: {
    title: "Magazines Media",
    themeKey: "magazines",
    timelineMediaTypeKey: "magazines",
    loadLabel: "Magazine",
    exitConfirmYesAttr: "data-magazinesexpert-exit-yes",
  },
  summaryDimensions: {
    Network: "network",
    Title: "title",
    "Buy Type": "buyType",
  },
  deliverableRoundingPolicy: "raw" as const,
  gridConfig: MAGAZINES_EXPERT_CHANNEL_CONFIG,
  calculatedVariant: "magazine",
  hasBursts: true,
  fieldMap: [
    {
      camel: "budgetIncludesFees",
      snake: "budget_includes_fees",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyType",
      snake: "buy_type",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyingDemo",
      snake: "buying_demo",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "clientPaysForMedia",
      snake: "client_pays_for_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "fixedCostMedia",
      snake: "fixed_cost_media",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      // B23 FC2: hydrated and sent; no default, so new lines carry no key.
      camel: "fixedCostFrom",
      snake: "fixed_cost_from",
      excel: null,
      default: "",
      inDefaults: false,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "format",
      snake: "format",
      excel: null,
      default: null,
      inDefaults: false,
      inHydration: false,
      inApi: true,
    },
    {
      camel: "market",
      snake: "market",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "network",
      snake: "network",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "noadserving",
      snake: "no_adserving",
      excel: null,
      default: false,
      inDefaults: true,
      inHydration: true,
      inApi: false,
    },
    {
      camel: "placement",
      snake: "placement",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "publisher",
      snake: "publisher",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "size",
      snake: "size",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "title",
      snake: "title",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
  ],
}

export const PRODUCTION_CONTAINER_CONFIG: ContainerChannelConfig = {
  mediaTypeString: "Production",
  mediaTypeIdCode: MEDIA_TYPE_ID_CODES.production,
  schema: productionFormSchema,
  fetchPublishers: getPublishersForProduction,
  toExpert: mapStandardProductionLineItemsToExpertRows,
  fromExpert: mapProductionExpertRowsToStandardLineItems,
  mergeFromExpert: mergeProductionStandardFromExpertWithPrevious,
  // Production tracked no standard-side baseline, so the cards are never dirty
  // on their own; the grid's own baseline still guards the exit confirm.
  serializeStandardBaseline: null,
  serializeExpertBaseline: serializeProductionExpertRowsBaseline,
  createEmptyExpertRow: createEmptyProductionExpertRow,
  // Production's own shape (W5l, moved from its container): a burst is a unit
  // cost and a quantity, there are no buy types and no fee.
  billingMediaTypeLabel: "production",
  billingBursts: productionBillingBursts,
  expertFromFeeKey: null,
  hydrateLine: productionHydrateLine,
  saveLine: productionSaveLine,
  excelRow: productionExcelRow,
  costQuantityBursts: true,
  mediaTypeOptions: true,
  flagUnknownPublisherKeys: ["publisher"],
  newBurst: productionBurstDefaults,
  duplicatePlacement: "after",
  cardCells: [["Production type", "mediaType"], ["Market", "market"]],
  cardBuyTypeCell: ["Publisher", "publisher"],
  shell: {
    title: "Production",
    themeKey: "production",
    timelineMediaTypeKey: "production",
    loadLabel: "Production",
    exitConfirmYesAttr: "data-production-expert-exit-yes",
    entryModeAriaLabel: "Production entry mode",
    expertDialogTitle: "Production Expert Mode",
  },
  summaryDimensions: {
    "Production type": "mediaType",
    Publisher: "publisher",
    Market: "market",
  },
  deliverableRoundingPolicy: "raw" as const,
  gridConfig: PRODUCTION_EXPERT_CHANNEL_CONFIG,
  calculatedVariant: "cpcCpvCpm",
  hasBursts: false,
  fieldMap: [
    {
      camel: "description",
      snake: "description",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "market",
      snake: "market",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      // A new line's production type is the first of the page's list, which
      // only the container knows (`mediaTypeOptions`): the map's default is blank.
      camel: "mediaType",
      snake: "media_type",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "publisher",
      snake: "publisher",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "unitRate",
      snake: "unit_rate",
      excel: null,
      default: "",
      inDefaults: true,
      inHydration: true,
      inApi: true,
    },
    {
      camel: "buyType",
      snake: "buy_type",
      excel: null,
      default: "production",
      inDefaults: true,
      inHydration: false,
      inApi: false,
    },
  ],
}
