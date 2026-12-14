import type ExcelJS from 'exceljs';
import { prorateAcrossMonths } from '@/lib/billing/prorateAcrossMonths';
import { getMelbourneTodayISO } from '@/lib/dates/melbourne';
import { fromCents, parseMoney } from '@/lib/money';
import {
  allocateLineAcrossMonths,
  billedMonthsTimelineBounds,
  dollarsFromPartCents,
  placeMonthAmountsOnSheet,
} from '@/lib/docs/allocateLineAcrossMonths';
import { BRAND, hexToArgb, readableTextOn } from '@/lib/brand';
import { mediaTypeColour, MEDIA_TYPE_FAMILY, type MediaTypeThemeKey } from '@/lib/design/mediaFamilies';
import { formatBuyTypeForExport } from '@/lib/mediaplan/buyTypeLabels';
import { aaFormatEntry, aaFormatMonths, aaSupplierName, addAaWorkbookSheets } from '@/lib/docs/aaWorkbookSheets';
import type { AaFormatEntry, AaMonthlyBySupplier } from '@/lib/docs/aaWorkbookSheets';
import { OOH_FORMAT_LABEL_BY_VALUE } from '@/lib/mediaplan/expertOohFuzzyMatch';

const ARGB_INK = hexToArgb(BRAND.colour.ink)
const ARGB_SAND = hexToArgb(BRAND.colour.sand)
const ARGB_LINE = hexToArgb(BRAND.colour.line)
const ARGB_WHITE = hexToArgb(BRAND.colour.white)
const ARGB_LIME = hexToArgb(BRAND.colour.lime)
const ARGB_LIME_TEXT = hexToArgb(readableTextOn(BRAND.colour.lime))
const ARGB_FOREST = hexToArgb(BRAND.colour.forest)
const ARGB_MUTED = hexToArgb(BRAND.colour.muted)

type PublisherNameRef = {
  publisherid?: string | null
  publisher_name?: string | null
}

function sentenceCaseStatus(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return trimmed
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase()
}

function planVersionCellValue(planVersion: string): string | number {
  const trimmed = planVersion.trim()
  if (!trimmed) return ""
  const n = Number(trimmed)
  return Number.isFinite(n) ? n : planVersion
}

function publisherDisplayName(raw: string, publishers: readonly PublisherNameRef[] | undefined): string {
  const trimmed = raw.trim()
  if (!trimmed || !publishers?.length) return raw
  const key = trimmed.toLowerCase()
  for (const publisher of publishers) {
    const id = String(publisher.publisherid ?? "").trim().toLowerCase()
    const name = String(publisher.publisher_name ?? "").trim()
    if (id && id === key && name) return name
  }
  return raw
}

function applyWorkbookPrintSetup(ws: ExcelJS.Worksheet, printTitlesRow: string): void {
  ws.pageSetup = {
    ...ws.pageSetup,
    orientation: "landscape",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    printTitlesRow,
  }
}

const GANTT_MEDIA_KEY: Record<string, MediaTypeThemeKey> = {
  television: "television",
  radio: "radio",
  newspaper: "newspaper",
  magazines: "magazines",
  ooh: "ooh",
  cinema: "cinema",
  "digital display": "digidisplay",
  "digital audio": "digiaudio",
  "digital video": "digivideo",
  bvod: "bvod",
  search: "search",
  "social media": "socialmedia",
  "programmatic display": "progdisplay",
  "programmatic video": "progvideo",
  "programmatic bvod": "progbvod",
  "programmatic audio": "progaudio",
  "programmatic ooh": "progooh",
  integration: "integration",
  influencers: "influencers",
  production: "production",
}

function familyHexForLabel(label: string): string {
  const key = GANTT_MEDIA_KEY[label]
  return key ? mediaTypeColour(key) : BRAND.colour.forest
}

function familyHexForKpiKey(mediaType: string): string {
  const key = mediaType.replace(/[^a-zA-Z]/g, "").toLowerCase()
  if (key in MEDIA_TYPE_FAMILY) return mediaTypeColour(key as MediaTypeThemeKey)
  return BRAND.colour.forest
}

const KPI_MEDIA_LABELS: Record<string, string> = {
  television: 'Television', radio: 'Radio', newspaper: 'Newspaper',
  magazines: 'Magazines', ooh: 'OOH', cinema: 'Cinema',
  digiDisplay: 'Digital Display', digiAudio: 'Digital Audio',
  digiVideo: 'Digital Video', bvod: 'BVOD', integration: 'Integration',
  search: 'Search', socialMedia: 'Social Media',
  progDisplay: 'Programmatic Display', progVideo: 'Programmatic Video',
  progBvod: 'Programmatic BVOD', progAudio: 'Programmatic Audio',
  progOoh: 'Programmatic OOH', influencers: 'Influencers',
  production: 'Production',
}

const SUBTOTAL_FILL = ARGB_SAND

export interface MediaPlanHeader {
  logoBase64: string;
  logoWidth: number;
  logoHeight: number;
  client: string;
  brand: string;
  campaignName: string;
  mbaNumber: string;
  clientContact: string;
  planVersion: string;
  poNumber: string;
  campaignBudget: string;
  /** When set, the budget header is this many cents. Otherwise campaignBudget is parsed. */
  campaignBudgetCents?: number;
  campaignStatus: string;
  campaignStart: string; // Expected as dd/MM/yyyy
  campaignEnd: string;   // Expected as dd/MM/yyyy
}

export interface KPISheetRow {
  mediaType: string;
  publisher: string;
  label: string;
  buyType: string;
  spend: number;
  deliverables: number;
  ctr: number | null;
  vtr: number | null;
  cpv: number | null;
  conversion_rate: number | null;
  frequency: number | null;
  calculatedClicks: number | null;
  calculatedViews: number | null;
  calculatedReach: number | null;
  /** The line's client pays the supplier; the Buy Type cell is marked. */
  clientPays?: boolean;
}

interface Burst { // This is a burst *within* a GroupedItem
  startDate: string; // ISO Date string YYYY-MM-DD
  endDate: string;   // ISO Date string YYYY-MM-DD
  deliverablesAmount: number; // Budget of the burst
  deliverables: number; // Deliverables count for the burst
}

// Consolidated LineItem for data from containers
export interface LineItem {
  market: string;
  line_item_id?: string;
  lineItemId?: string;
  line_item?: number | string;
  lineItem?: number | string;
  buyAmount?: string | number;
  platform?: string;      // Primarily for Search, Social, Programmatic
  network?: string;       // For TV, Radio, OOH, Cinema, Print, Digital (Publisher)
  station?: string;       // For TV, Radio
  bidStrategy?: string;
  objective?: string;     // Influencers, Integration
  campaign?: string;      // Influencers, Integration
  targeting?: string;     // Digital, Search, Social, Programmatic
  creative?: string;      // General creative name/ID
  startDate: string;       // Burst start date: YYYY-MM-DD
  endDate: string;         // Burst end date: YYYY-MM-DD
  /** Set when a blank burst date was filled from the campaign. */
  dateFilled?: "start" | "end" | "both"
  deliverables: number | string; // The primary metric (TARPs, Clicks, Impressions, Spots, Panels, Screens, Insertions)
  buyingDemo?: string;
  buyType?: string;
  deliverablesAmount: string; // Raw budget string for the burst (this is often the same as grossMedia for a single burst)
  grossMedia: string;         // Parsed numeric gross media for the burst
  daypart?: string;
  placement?: string;     // Also for OOH, Cinema, Print, Radio
  size?: string;          // Ad Size/Length (TV: "30s", Print: "Full Page", OOH: "Supersite")
  format?: string;        // Format for Radio, Cinema
  duration?: string;      // Duration for Radio, Cinema
  oohFormat?: string;     // e.g., "Billboard", "Street Furniture"
  oohType?: string;       // e.g., "Digital", "Static"
  panels?: number | string;// Specific deliverable for OOH if not covered by 'deliverables'
  cinemaTarget?: string;  // e.g., "Mainstream", "Arthouse"
  screens?: number | string;// Specific deliverable for Cinema
  title?: string;         // Publication title
  insertions?: number | string; // Specific deliverable for Print
  radioDuration?: string; // Distinct from 'size' if 'size' is for creative name
  spots?: number | string;  // Specific deliverable for Radio
  site?: string;          // Specific site or app
  digitalDuration?: string;// e.g., for video/audio ad length if not 'size'
  clientPaysForMedia?: boolean;
  budgetIncludesFees?: boolean;
  /** Net media the client pays the publisher. Set by the server explode. */
  deliveryMediaAmount?: string;
  noAdserving?: boolean;
  fixedCostMedia?: boolean;
  creativeTargeting?: string; // often synonymous with 'targeting'
}

/** Payloads may use camelCase (UI) or snake_case (API). */
function lineItemIsClientPaysForMedia(item: LineItem): boolean {
  const o = item as LineItem & { client_pays_for_media?: boolean }
  return o.clientPaysForMedia === true || o.client_pays_for_media === true
}

/** Net media on a client-pays row. Never the fee-inclusive entered budget. AA shows $0 so section totals match the AA block. */
function clientPaysDisplayMedia(item: LineItem, aaLayout: boolean): number | null {
  if (!lineItemIsClientPaysForMedia(item)) return null
  if (aaLayout) return 0
  if (item.deliveryMediaAmount != null && String(item.deliveryMediaAmount).trim() !== "") {
    return parseFloat(String(item.deliveryMediaAmount).replace(/[^0-9.-]+/g, "")) || 0
  }
  if (item.budgetIncludesFees) return 0
  return parseFloat(String(item.deliverablesAmount).replace(/[^0-9.-]+/g, "")) || 0
}

// Enhanced GroupedItem
interface GroupedItem {
  market: string;
  platform?: string;
  network?: string;
  station?: string;
  bidStrategy?: string;
  targeting?: string;
  creative?: string;
  buyingDemo?: string;
  buyType?: string;
  clientPays: boolean;
  daypart?: string;
  placement?: string;
  size?: string;
  format?: string;
  duration?: string;
  oohFormat?: string;
  oohType?: string;
  panels?: number | string;
  cinemaTarget?: string;
  screens?: number | string;
  title?: string;
  insertions?: number | string;
  radioDuration?: string;
  spots?: number | string;
  site?: string;
  digitalDuration?: string;

  // Aggregated values
  deliverablesAmount: number; // Sum of burst budgets (deliverablesAmount from LineItem) for this group
  grossMedia: number;         // Sum of gross media for this group
  totalCalculatedDeliverables: number; // Sum of deliverables (TARPs, Clicks, etc.)

  // Burst details
  bursts: Burst[];
  groupStartDate: string; // Overall start date for the group (YYYY-MM-DD)
  groupEndDate: string;   // Overall end date for the group (YYYY-MM-DD)
  dateFilled?: boolean
  groupKey?: string;       // Internal key used for grouping
}

export interface MediaItems {
  search:         LineItem[];
  socialMedia:    LineItem[];
  digiAudio:      LineItem[];
  digiDisplay:    LineItem[];
  digiVideo:      LineItem[];
  bvod:           LineItem[];
  progDisplay:    LineItem[];
  progVideo:      LineItem[];
  progBvod:       LineItem[];
  progOoh:        LineItem[];
  progAudio:      LineItem[];
  newspaper:      LineItem[];
  magazines:      LineItem[];
  television:     LineItem[];
  radio:          LineItem[];
  ooh:            LineItem[];
  cinema:         LineItem[];
  integration:    LineItem[];
  influencers:    LineItem[];
  production:     LineItem[];
}

// Helper to parse YYYY-MM-DD to Date (for burst dates from LineItem)
// Ensures UTC parsing for consistency
function parseDateStringYYYYMMDD(dateStr: string, field = "burst date"): Date {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const shown = dateStr ? `"${dateStr}"` : "blank"
    throw new Error(`Invalid ${field}: ${shown}. Expected YYYY-MM-DD.`)
  }
  const parts = dateStr.split("-")
  return new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])))
}

// Helper to parse dd/MM/yyyy to Date
// Ensures UTC parsing for consistency
function parseDateStringDDMMYYYY(dateStr: string, field: string): Date | null {
  if (!dateStr || !/^\d{2}\/\d{2}\/\d{4}$/.test(dateStr)) {
    console.warn(`Invalid ${field}: ${dateStr || "(blank)"}. Leaving the cell blank.`)
    return null
  }
  const parts = dateStr.split("/")
  return new Date(Date.UTC(Number(parts[2]), Number(parts[1]) - 1, Number(parts[0])))
}

// format bid strategy code to human readable
function formatBidStrategy(strategyCode: string | undefined): string {
  if (!strategyCode) return '';
  const words = strategyCode.split('_');
  return words
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function formatBuyType(buyType: string | undefined): string {
  return formatBuyTypeForExport(buyType)
}

/** Buy Type cell: the formatted buy type, then the client-pays marker. */
function buyTypeCell(group: { buyType?: string; clientPays: boolean }): string {
  if (!group.clientPays) return formatBuyType(group.buyType)
  return [formatBuyType(group.buyType), "Client pays"].filter(Boolean).join(" · ")
}

// Section title to mediaCosts key mapping for delivery schedule
const SECTION_TO_MEDIA_KEY: Record<string, string> = {
  'Television': 'television', 'Radio': 'radio', 'Newspaper': 'newspaper', 'Magazines': 'magazines',
  'OOH': 'ooh', 'Cinema': 'cinema', 'Digital Display': 'digiDisplay', 'Digital Audio': 'digiAudio',
  'Digital Video': 'digiVideo', 'BVOD': 'bvod', 'Search': 'search', 'Social Media': 'socialMedia',
  'Programmatic Display': 'progDisplay', 'Programmatic Video': 'progVideo', 'Programmatic BVOD': 'progBvod',
  'Programmatic Audio': 'progAudio', 'Programmatic OOH': 'progOoh',
  'Integration': 'integration', 'Influencers': 'influencers',
  'Production': 'production',
};

export type GenerateMediaPlanOptions = {
  /** 'aa' omits Service Fee and Adserving/Tech rows (caller supplies adjusted totals_ex_gst / total_inc_gst). */
  mbaTotalsLayout?: 'standard' | 'aa'
  /** S15 (switch aa_client_pays_lines): AA layout lists client-pays lines at $0, marked, on Media Plan and Insertions. */
  aaShowClientPays?: boolean
  /** Unpublished dry-run: print header/footer + on-sheet rotated DRAFT. */
  draft?: boolean
  /** Clock for the Plan Date cell. Defaults to now. Sydney civil date. */
  asOf?: Date
  /**
   * Delivery-month weights for the Service Fee and Ad Serving rows (per line
   * delivery, summed by month). The row totals still come from mbaData. Missing
   * or all-zero weights fall back to the plan-wide media share.
   */
  serviceMonthWeights?: {
    fee?: Record<string, number>
    adServing?: Record<string, number>
  }
  /**
   * DOC-1 (Luke, 28 Oct 2026): exact Service Fee and Ad Serving dollars per
   * month label from the version's billing schedule (`schedule_months`, basis
   * billing). When a component has amounts, its month cells are these amounts
   * to the cent and its weights are ignored. The row totals still come from
   * mbaData.
   */
  serviceMonthAmounts?: {
    fee?: Record<string, number>
    adServing?: Record<string, number>
  }
}

const DRAFT_STAMP_TEXT = 'DRAFT - NOT FOR CLIENT'
const DRAFT_HEADER_FOOTER = `&C&"${BRAND.font.excel},Bold"&20${DRAFT_STAMP_TEXT}`

function cellText(cell: ExcelJS.Cell): string {
  const v = cell.value
  return typeof v === 'string' ? v : v == null ? '' : String(v)
}

/** Print + on-screen DRAFT mark. Cover G4 campaign status is left alone. */
export function applyDraftStampToWorksheet(sheet: ExcelJS.Worksheet): void {
  sheet.headerFooter.oddHeader = DRAFT_HEADER_FOOTER
  sheet.headerFooter.oddFooter = DRAFT_HEADER_FOOTER
  const used = sheet.dimensions
  const endRow = Math.max(used?.bottom ?? 16, 16)
  const a1 = sheet.getCell(1, 1)
  const a1Busy = cellText(a1).length > 0 && cellText(a1) !== 'DRAFT'
  // Media Plan: column A is the gutter. Campaign KPIs already merges A1 across
  // the title — stamp the first free column so we do not wipe that title.
  const stampCol = a1Busy ? Math.max((used?.right ?? 14) + 1, 15) : 1
  if (stampCol === 1) {
    try {
      sheet.mergeCells(1, 1, endRow, 1)
    } catch {
      // Already merged — still stamp the master cell.
    }
  }
  const cell = sheet.getCell(1, stampCol)
  cell.value = 'DRAFT'
  cell.font = {
    name: BRAND.font.excel,
    size: 72,
    bold: true,
    color: { argb: ARGB_MUTED },
  }
  cell.alignment = {
    horizontal: 'center',
    vertical: 'middle',
    textRotation: 45,
    wrapText: true,
  }
}

export async function generateMediaPlan(
  header: MediaPlanHeader,
  mediaItems: MediaItems,
  mbaData?: {
    gross_media: { media_type: string; gross_amount: number }[];
    totals: {
      gross_media: number;
      service_fee: number;
      production: number;
      adserving: number;
      totals_ex_gst: number;
      total_inc_gst: number;
      excluded_from_mba_scope_note?: string;
    };
  },
  options?: GenerateMediaPlanOptions
): Promise<ExcelJS.Workbook> {
  const ExcelJS = (await import('exceljs')).default;
  const mbaTotalsLayout = options?.mbaTotalsLayout ?? 'standard'
  const {
    logoBase64,
    client,
    brand,
    campaignName,
    mbaNumber,
    clientContact,
    planVersion,
    poNumber,
    campaignBudget,
    campaignStatus,
    campaignStart, // dd/MM/yyyy
    campaignEnd,   // dd/MM/yyyy
  } = header;

  // Keys for grouping line items for each media type
  const groupingKeysConfig: Record<string, (keyof LineItem)[]> = {
    "Television": ['market', 'network', 'station', 'daypart', 'placement', 'size', 'buyingDemo', 'buyType'],
    "Newspapers": ['market', 'network', 'title', 'placement', 'size', 'buyingDemo', 'buyType'],
    "Magazines": ['market', 'network', 'title', 'placement', 'size', 'buyingDemo', 'buyType'],
    "Search": ['market', 'platform', 'bidStrategy', 'targeting', 'creative', 'buyingDemo', 'buyType', 'line_item_id', 'lineItemId'],
    "Social Media": ['market', 'platform', 'bidStrategy', 'targeting', 'creative', 'buyingDemo', 'buyType'],
    "Programmatic Display": ['market', 'platform', 'bidStrategy', 'targeting', 'creative', 'buyingDemo', 'buyType'],
    "Programmatic BVOD": ['market', 'platform', 'bidStrategy', 'targeting', 'creative', 'buyingDemo', 'buyType'],
    "Programmatic Video": ['market', 'platform', 'bidStrategy', 'targeting', 'creative', 'buyingDemo', 'buyType'],
    "Programmatic Audio": ['market', 'platform', 'bidStrategy', 'targeting', 'creative', 'buyingDemo', 'buyType'],
    "Programmatic OOH": ['market', 'platform', 'bidStrategy', 'targeting', 'creative', 'buyingDemo', 'buyType'],
    "Radio": ['market', 'network', 'station', 'placement', 'size', 'radioDuration', 'buyingDemo', 'buyType'],
    "Cinema": ['market', 'network', 'station', 'placement', 'size', 'buyingDemo', 'buyType'],
    "OOH": ['market', 'network', 'oohFormat', 'oohType', 'placement', 'size', 'buyingDemo', 'buyType', 'startDate', 'endDate'],
    "BVOD": ['market', 'platform', 'site', 'bidStrategy', 'targeting', 'creative', 'buyingDemo', 'buyType'],
    "Digital Display": ['market', 'platform', 'site', 'targeting', 'creative', 'buyingDemo', 'buyType'],
    "Digital Audio": ['market', 'platform', 'site', 'bidStrategy', 'targeting', 'creative', 'buyingDemo', 'buyType'],
    "Digital Video": ['market', 'platform', 'site', 'bidStrategy', 'targeting', 'creative', 'buyingDemo', 'buyType'],
    "Integration": ['platform', 'objective', 'campaign', 'targeting', 'buyType', 'line_item_id', 'lineItemId'],
    "Influencers": ['platform', 'objective', 'campaign', 'targeting', 'buyType', 'line_item_id', 'lineItemId'],
    "Production": ['market', 'platform', 'network', 'creative', 'buyType'],
    // ... (other configs)
  };

    // Configuration for table columns for each media type
  // ... (ensure your tableConfigs are complete and correct for all media types you use)


  function groupLineItems(itemsToGroup: LineItem[], mediaTypeTitle: string): GroupedItem[] {
    const groupedResult: GroupedItem[] = [];
    // AA totals exclude client-pays media: dropped, or (S15) shown at $0 and marked.
    if (mbaTotalsLayout === "aa" && !options?.aaShowClientPays) {
      itemsToGroup = itemsToGroup.filter((item) => !lineItemIsClientPaysForMedia(item))
    }
    if (!itemsToGroup || itemsToGroup.length === 0) {
      return groupedResult;
    }

    // Always include a unique identifier when present so duplicated line items are not merged away
    const idKeys: (keyof LineItem)[] = ['line_item_id', 'lineItemId', 'line_item', 'lineItem'];
    const baseKeys = groupingKeysConfig[mediaTypeTitle] || (itemsToGroup[0] ? Object.keys(itemsToGroup[0]) as (keyof LineItem)[] : []);
    const keysForGrouping: (keyof LineItem)[] = [...baseKeys];

    idKeys.forEach(k => {
      if (!keysForGrouping.includes(k) && itemsToGroup.some(item => (item as any)[k])) {
        keysForGrouping.push(k);
      }
    });

    itemsToGroup.forEach(item => {
      // A client-pays line never merges into an agency line.
      const key = [...keysForGrouping.map(k => (item as any)[k] ?? ''), lineItemIsClientPaysForMedia(item)].join('|');
      let group = groupedResult.find(g => g.groupKey === key);

      const itemStartDate = item.startDate; // YYYY-MM-DD
      const itemEndDate = item.endDate;   // YYYY-MM-DD
      const deliverablesAmtNum = parseFloat(String(item.deliverablesAmount).replace(/[^0-9.-]+/g,"")) || 0;
      let grossMediaNum = parseFloat(String(item.grossMedia).replace(/[^0-9.-]+/g,"")) || 0;
      const clientPaysMedia = clientPaysDisplayMedia(item, mbaTotalsLayout === "aa");
      if (clientPaysMedia != null && grossMediaNum === 0) {
        grossMediaNum = clientPaysMedia;
      }
      const calculatedDeliverablesNum = parseFloat(String(item.deliverables).replace(/[^0-9.-]+/g,"")) || 0;

      if (!group) {
        group = {
          market: item.market, platform: item.platform, network: item.network, station: item.station,
          bidStrategy: item.bidStrategy, targeting: item.targeting, creative: item.creative,
          buyingDemo: item.buyingDemo,
          buyType: item.buyType,
          clientPays: lineItemIsClientPaysForMedia(item),
          daypart: item.daypart,
          placement: item.placement, size: item.size, format: item.format, duration: item.duration,
          oohFormat: item.oohFormat, oohType: item.oohType,
          panels: item.panels, cinemaTarget: item.cinemaTarget, screens: item.screens, title: item.title,
          insertions: item.insertions, radioDuration: item.radioDuration, spots: item.spots,
          site: item.site, digitalDuration: item.digitalDuration,
          deliverablesAmount: 0,
          grossMedia: 0,
          totalCalculatedDeliverables: 0,
          bursts: [],
          groupStartDate: itemStartDate,
          groupEndDate: itemEndDate,
          dateFilled: Boolean(item.dateFilled),
          groupKey: key,
        };
        groupedResult.push(group);
      }

      if (group) { // group will always be defined here due to the !group block
        group.bursts.push({
            startDate: itemStartDate,
            endDate: itemEndDate,
            deliverablesAmount: deliverablesAmtNum,
            deliverables: calculatedDeliverablesNum,
        });
        group.deliverablesAmount += deliverablesAmtNum; // This is sum of burst budgets
        group.grossMedia += grossMediaNum;
        group.totalCalculatedDeliverables += calculatedDeliverablesNum;

        if (item.dateFilled) group.dateFilled = true
        if (parseDateStringYYYYMMDD(itemStartDate, "start date") < parseDateStringYYYYMMDD(group.groupStartDate, "start date")) {
            group.groupStartDate = itemStartDate;
        }
        if (parseDateStringYYYYMMDD(itemEndDate, "end date") > parseDateStringYYYYMMDD(group.groupEndDate, "end date")) {
            group.groupEndDate = itemEndDate;
        }
      }
    });
    return groupedResult;
  }

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Media Plan');
  sheet.views = [{ state: 'normal', showGridLines: false, zoomScale: 60 }];
  sheet.mergeCells('B2:C2');

  const pxToChars = (px: number) => px / 7; // Approximate conversion
  const widths = [78, 189, 268, 238, 488, 357, 175, 175, 175, 175, 213, 175, 214, 214]; // Up to Column N
  widths.forEach((px, i) => {
    if (i + 1 <= sheet.columns.length) { // Check if column exists
        sheet.getColumn(i + 1).width = pxToChars(px);
    } else {

        const col = sheet.getColumn(i + 1); // This might create it
        col.width = pxToChars(px);
    }
  });
  sheet.getRow(2).height = 57;

  if (logoBase64) {
    const logoId = workbook.addImage({ base64: logoBase64, extension: 'png' });
    const logoWidthPx = 457;
    const logoHeightPx = 71;
    sheet.addImage(logoId, {
      tl: { col: 1, row: 1 }, // B2 (0-indexed for lib, 1-based for Excel UI)
      ext: { width: logoWidthPx, height: logoHeightPx }
    });
  }

  const style = (
    cellOrRef: string | ExcelJS.Cell,
    options: Partial<{ value: any; fontSize: number; bold: boolean; align: 'left' | 'right' | 'center'; verticalAlign: 'top' | 'middle' | 'bottom'; indent: number; fill: ExcelJS.Fill; numFmt: string; fontColor: string, textRotation: number | 'vertical', border: Partial<ExcelJS.Borders> }>
  ) => {
    const c = typeof cellOrRef === 'string' ? sheet.getCell(cellOrRef) : cellOrRef;
    if (options.value !== undefined) c.value = options.value;
    c.font = { name: BRAND.font.excel, size: options.fontSize ?? 15, bold: options.bold ?? false, color: options.fontColor ? { argb: options.fontColor } : undefined };
    c.alignment = { horizontal: options.align ?? 'left', vertical: options.verticalAlign ?? 'middle', wrapText: false, textRotation: options.textRotation as any, ...(options.indent != null ? { indent: options.indent } : {}) }; // wrapText false by default
    if (options.fill) c.fill = options.fill;
    if (options.numFmt) c.numFmt = options.numFmt;
  };

  style('D2', { value: 'Media Plan', fontSize: 30, bold: true, align: 'left', verticalAlign: 'middle' });

  const headerFontSize = 15;
  const greyFill: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB_SAND } };
  // Left column
  style('B3', { value: 'Client', bold: true, align: 'right', fontSize: headerFontSize }); style('C3', { value: client, align: 'left', fontSize: headerFontSize, fill: greyFill });
  style('B4', { value: 'Brand', bold: true, align: 'right', fontSize: headerFontSize }); style('C4', { value: brand, align: 'left', fontSize: headerFontSize, fill: greyFill });
  style('B5', { value: 'Campaign', bold: true, align: 'right', fontSize: headerFontSize }); style('C5', { value: campaignName, align: 'left', fontSize: headerFontSize, fill: greyFill });
  style('B6', { value: 'MBA Number', bold: true, align: 'right', fontSize: headerFontSize }); style('C6', { value: mbaNumber, align: 'left', fontSize: headerFontSize, fill: greyFill });
  // Middle column
  style('D3', { value: 'Client Contact', bold: true, align: 'right', fontSize: headerFontSize }); style('E3', { value: clientContact, align: 'left', fontSize: headerFontSize, fill: greyFill });
  style('D4', { value: 'Plan Version', bold: true, align: 'right', fontSize: headerFontSize }); style('E4', { value: planVersionCellValue(planVersion), align: 'left', fontSize: headerFontSize, fill: greyFill });
  const planIso = getMelbourneTodayISO(options?.asOf ?? new Date())
  const [planYear, planMonth, planDay] = planIso.split("-").map(Number)
  const planDate = new Date(Date.UTC(planYear, planMonth - 1, planDay))
  const budgetDollars = typeof header.campaignBudgetCents === "number"
    ? fromCents(header.campaignBudgetCents)
    : (parseMoney(campaignBudget) ?? 0)
  const parsedCampaignStartDate = parseDateStringDDMMYYYY(campaignStart, "campaign start")
  const parsedCampaignEndDate = parseDateStringDDMMYYYY(campaignEnd, "campaign end")

  style('D5', { value: 'Plan Date', bold: true, align: 'right', fontSize: headerFontSize }); style('E5', { value: planDate, align: 'left', fontSize: headerFontSize, fill: greyFill, numFmt: 'dd/mm/yyyy' });
  style('D6', { value: 'PO Number', bold: true, align: 'right', fontSize: headerFontSize }); style('E6', { value: poNumber, align: 'left', fontSize: headerFontSize, fill: greyFill });
  // Right column
  style('F3', { value: 'Campaign Budget', bold: true, align: 'right', fontSize: headerFontSize }); style('G3', { value: budgetDollars, align: 'left', fontSize: headerFontSize, fill: greyFill, numFmt: '$#,##0.00' });
  style('F4', { value: 'Campaign Status', bold: true, align: 'right', fontSize: headerFontSize }); style('G4', { value: sentenceCaseStatus(campaignStatus), align: 'left', fontSize: headerFontSize, fill: greyFill });
  style('F5', { value: 'Campaign Start Date', bold: true, align: 'right', fontSize: headerFontSize }); style('G5', { value: parsedCampaignStartDate, align: 'left', fontSize: headerFontSize, fill: greyFill, numFmt: 'dd/mm/yyyy' });
  style('F6', { value: 'Campaign End Date', bold: true, align: 'right', fontSize: headerFontSize }); style('G6', { value: parsedCampaignEndDate, align: 'left', fontSize: headerFontSize, fill: greyFill, numFmt: 'dd/mm/yyyy' });

  // Columns span every burst, including ones that start before or end after the campaign.
  const axisFallback = planDate
  let timelineStart = parsedCampaignStartDate ?? parsedCampaignEndDate ?? axisFallback
  let timelineEnd = parsedCampaignEndDate ?? parsedCampaignStartDate ?? axisFallback
  for (const list of Object.values(mediaItems)) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const startRaw = String(item?.startDate ?? "");
      const endRaw = String(item?.endDate ?? "");
      if (/^\d{4}-\d{2}-\d{2}$/.test(startRaw)) {
        const start = parseDateStringYYYYMMDD(startRaw);
        if (!isNaN(start.getTime()) && start < timelineStart) timelineStart = start;
      }
      if (/^\d{4}-\d{2}-\d{2}$/.test(endRaw)) {
        const end = parseDateStringYYYYMMDD(endRaw);
        if (!isNaN(end.getTime()) && end > timelineEnd) timelineEnd = end;
      }
    }
  }

  // DOC-1 (Luke, 29 Oct 2026): every billed Service Fee and Ad Serving month
  // gets its own month column, e.g. a prebill month before the campaign starts.
  // Those days carry no Gantt cells.
  const billedBounds = billedMonthsTimelineBounds([
    options?.serviceMonthAmounts?.fee,
    options?.serviceMonthAmounts?.adServing,
  ]);
  if (billedBounds) {
    // Only grow by whole months the sheet does not have yet.
    const monthIndex = (d: Date) => d.getUTCFullYear() * 12 + d.getUTCMonth();
    if (monthIndex(billedBounds.start) < monthIndex(timelineStart)) timelineStart = billedBounds.start;
    if (monthIndex(billedBounds.end) > monthIndex(timelineEnd)) timelineEnd = billedBounds.end;
  }

  const firstSunday = new Date(timelineStart); // Will be UTC
  firstSunday.setUTCDate(timelineStart.getUTCDate() - timelineStart.getUTCDay());

  const lastSunday = new Date(timelineEnd); // Will be UTC
  if (timelineEnd.getUTCDay() !== 0) {
    lastSunday.setUTCDate(timelineEnd.getUTCDate() + (7 - timelineEnd.getUTCDay()));
  }

  const msPerDay = 1000 * 60 * 60 * 24;
  const lightDashedBorder: Partial<ExcelJS.Borders> = {
   top: { style: 'dashed', color: { argb: ARGB_LINE } }, left: { style: 'dashed', color: { argb: ARGB_LINE } },
   bottom: { style: 'dashed', color: { argb: ARGB_LINE } }, right: { style: 'dashed', color: { argb: ARGB_LINE } }
  };

  const blackBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: ARGB_INK } }, 
    left: { style: 'thin', color: { argb: ARGB_INK } },
    bottom: { style: 'thin', color: { argb: ARGB_INK } }, 
    right: { style: 'thin', color: { argb: ARGB_INK } }
  };

  const firstDateCol = 15; // Column O
  // Calculate lastDateCol based on the timeline
  const timelineDays = Math.floor((lastSunday.getTime() - firstSunday.getTime()) / msPerDay);
  const lastDateCol = firstDateCol + timelineDays;

  // Track merged gantt ranges per row to avoid double-merging when line items repeat
  const mergedGanttRanges = new Map<number, { start: number; end: number }[]>();

  function mergeBurstCells(
    itemRow: number,
    ganttStart: number,
    ganttEnd: number,
    deliverables: number | string,
    errorContext: string
  ) {
    const ganttHex = familyHexForLabel(errorContext)
    const ganttFill: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: hexToArgb(ganttHex) } }
    const ganttText = hexToArgb(readableTextOn(ganttHex))
    const existingRanges = mergedGanttRanges.get(itemRow) ?? [];
    const overlap = existingRanges.find(r => ganttStart <= r.end && ganttEnd >= r.start);

    // Consolidate overlapping/duplicate bursts into the same merged cell
    if (overlap) {
      const targetCell = sheet.getCell(itemRow, overlap.start);
      const currentVal = typeof targetCell.value === 'number'
        ? targetCell.value
        : parseFloat(String(targetCell.value).replace(/[^0-9.-]+/g, '')) || 0;
      const incomingVal = typeof deliverables === 'number'
        ? deliverables
        : parseFloat(String(deliverables).replace(/[^0-9.-]+/g, '')) || 0;

      style(targetCell, {
        value: currentVal + incomingVal,
        fontSize: 15,
        align: 'center',
        verticalAlign: 'middle',
        fill: ganttFill,
        fontColor: ganttText,
        numFmt: '#,##0'
      });
      targetCell.border = lightDashedBorder;
      return;
    }

    try {
      sheet.mergeCells(itemRow, ganttStart, itemRow, ganttEnd);
      const cell = sheet.getCell(itemRow, ganttStart);
      style(cell, {
        value: deliverables,
        fontSize: 15,
        align: 'center',
        verticalAlign: 'middle',
        fill: ganttFill,
        fontColor: ganttText,
        numFmt: '#,##0'
      });
      cell.border = lightDashedBorder;

      existingRanges.push({ start: ganttStart, end: ganttEnd });
      mergedGanttRanges.set(itemRow, existingRanges);
    } catch (e) {
      console.error(`Error drawing ${errorContext} burst Gantt:`, e);
    }
  }


  for (
    let d = new Date(firstSunday.getTime()), colIdx = firstDateCol; // Use getTime() to clone
    d.getTime() <= lastSunday.getTime(); // Compare getTime() for safety with UTC dates
    d.setUTCDate(d.getUTCDate() + 1), colIdx++
  ) {
    if (colIdx > sheet.columns.length) { // Dynamically set width if column is new
        sheet.getColumn(colIdx).width = 3.5;
    }

    const dateCell = sheet.getCell(7, colIdx);
    style(dateCell, {
        value: new Date(d.getTime()), // Store as Date object (already UTC)
        numFmt: 'dd/mm/yyyy', align: 'center', verticalAlign: 'bottom', textRotation: 45, fontSize: 10
    });
    dateCell.border = lightDashedBorder; // Added border to date row

    const dayCell = sheet.getCell(8, colIdx);
    const days = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
    style(dayCell, {
        value: days[d.getUTCDay()], // Use getUTCDay for UTC dates
        align: 'center', verticalAlign: 'top', textRotation: 0, fontSize: 6
    });
    dayCell.border = lightDashedBorder;
  }

  // Build month-to-column mapping for date columns (partial months merge)
  type MonthRange = { monthYear: string; startCol: number; endCol: number; outsideCampaign: boolean };
  const startBound = parsedCampaignStartDate ?? timelineStart
  const endBound = parsedCampaignEndDate ?? parsedCampaignStartDate ?? timelineEnd
  const campaignStartMonth = startBound.getUTCFullYear() * 12 + startBound.getUTCMonth()
  const campaignEndMonth = endBound.getUTCFullYear() * 12 + endBound.getUTCMonth()
  const monthIsOutside = (d: Date) => {
    const idx = d.getUTCFullYear() * 12 + d.getUTCMonth();
    return idx < campaignStartMonth || idx > campaignEndMonth;
  };
  const monthRanges: MonthRange[] = [];
  let currentMonth = '';
  let rangeStart = firstDateCol;
  for (
    let d = new Date(firstSunday.getTime()), col = firstDateCol;
    d.getTime() <= lastSunday.getTime();
    d.setUTCDate(d.getUTCDate() + 1), col++
  ) {
    const monthYear = d.toLocaleString('en-AU', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    if (monthYear !== currentMonth && currentMonth) {
      monthRanges.push({
        monthYear: currentMonth,
        startCol: rangeStart,
        endCol: col - 1,
        outsideCampaign: monthIsOutside(new Date(d.getTime() - 86400000)),
      });
      rangeStart = col;
    }
    currentMonth = monthYear;
  }
  if (currentMonth) {
    monthRanges.push({
      monthYear: currentMonth,
      startCol: rangeStart,
      endCol: lastDateCol,
      outsideCampaign: monthIsOutside(timelineEnd),
    });
  }

  // Calculate monthly media by channel from line items (same logic as billing/delivery schedule)
  type MediaKey = 'search' | 'socialMedia' | 'television' | 'radio' | 'newspaper' | 'magazines' | 'ooh' | 'cinema' | 'digiDisplay' | 'digiAudio' | 'digiVideo' | 'bvod' | 'integration' | 'influencers' | 'progDisplay' | 'progVideo' | 'progBvod' | 'progAudio' | 'progOoh' | 'production';
  const MEDIA_ITEMS_KEYS: { key: keyof MediaItems; mediaKey: MediaKey }[] = [
    { key: 'television', mediaKey: 'television' }, { key: 'radio', mediaKey: 'radio' },
    { key: 'newspaper', mediaKey: 'newspaper' }, { key: 'magazines', mediaKey: 'magazines' },
    { key: 'ooh', mediaKey: 'ooh' }, { key: 'cinema', mediaKey: 'cinema' },
    { key: 'digiDisplay', mediaKey: 'digiDisplay' }, { key: 'digiAudio', mediaKey: 'digiAudio' },
    { key: 'digiVideo', mediaKey: 'digiVideo' }, { key: 'bvod', mediaKey: 'bvod' },
    { key: 'search', mediaKey: 'search' }, { key: 'socialMedia', mediaKey: 'socialMedia' },
    { key: 'progDisplay', mediaKey: 'progDisplay' }, { key: 'progVideo', mediaKey: 'progVideo' },
    { key: 'progBvod', mediaKey: 'progBvod' }, { key: 'progAudio', mediaKey: 'progAudio' },
    { key: 'progOoh', mediaKey: 'progOoh' }, { key: 'integration', mediaKey: 'integration' },
    { key: 'influencers', mediaKey: 'influencers' },
    { key: 'production', mediaKey: 'production' },
  ];

  const monthlyByChannel: Record<string, Record<string, number>> = {};
  const monthlyBySupplier: AaMonthlyBySupplier = {};
  const monthKeys = monthRanges.map((range) => range.monthYear);
  function distributeBurstToMonths(
    startDate: string,
    endDate: string,
    mediaAmount: number,
    mediaKey: MediaKey,
    supplier: string,
    format: AaFormatEntry
  ) {
    const s = parseDateStringYYYYMMDD(startDate, "start date");
    const e = parseDateStringYYYYMMDD(endDate, "end date");
    if (isNaN(s.getTime()) || isNaN(e.getTime()) || s > e) return;

    const shares = prorateAcrossMonths({
      amount: mediaAmount,
      burstStart: s,
      burstEnd: e,
      monthKeys,
    });
    for (const monthYear of monthKeys) {
      const share = shares[monthYear] ?? 0;
      if (share === 0) continue;
      if (!monthlyByChannel[mediaKey]) monthlyByChannel[mediaKey] = {};
      monthlyByChannel[mediaKey][monthYear] = (monthlyByChannel[mediaKey][monthYear] || 0) + share;
      const bySupplier = monthlyBySupplier[mediaKey] ?? (monthlyBySupplier[mediaKey] = {});
      const byFormat = bySupplier[supplier] ?? (bySupplier[supplier] = {});
      const months = aaFormatMonths(byFormat, format);
      months[monthYear] = (months[monthYear] || 0) + share;
    }
  }

  for (const { key, mediaKey } of MEDIA_ITEMS_KEYS) {
    const items = mediaItems[key] || [];
    for (const item of items) {
      let amt = parseFloat(String(item.grossMedia).replace(/[^0-9.-]+/g, '')) || 0;
      const clientPaysMedia = clientPaysDisplayMedia(item, mbaTotalsLayout === "aa");
      if (clientPaysMedia != null && amt === 0) amt = clientPaysMedia;
      if (amt > 0 && item.startDate && item.endDate) {
        distributeBurstToMonths(
          item.startDate,
          item.endDate,
          amt,
          mediaKey,
          aaSupplierName(mediaKey, item),
          aaFormatEntry(mediaKey, item),
        );
      }
    }
  }

  // Standard headers for data section (B-N)
  const BIDDABLE_DATA_HEADERS = [
      'Market', 'Platform', 'Bid Strategy', 'Targeting', 'Creative', 'Start Date', 'End Date',
      '', 'Deliverables', 'Buying Demo', 'Buy Type', 'Avg. Rate', 'Net Media'
  ];

  const BIDDABLE_WITH_SITE_HEADERS = [
      'Market', 'Platform', 'Site', 'Targeting', 'Creative', 'Start Date', 'End Date',
      '', 'Deliverables', 'Buying Demo', 'Buy Type', 'Avg. Rate', 'Net Media'
  ];

  const TV_DATA_HEADERS = [
    'Market', 'Network', 'Station', 'Daypart', 'Placement', 'Start Date', 'End Date', 'Length', 'Deliverables', 'Buying Demo', 'Buy Type', 'Avg. Rate', 'Net Media'
  ];

  const PRESS_DATA_HEADERS = [
    'Market', 'Network', 'Title', 'Placement', '', 'Start Date', 'End Date', 'Ad Size', 'Deliverables', 'Buying Demo', 'Buy Type', 'Avg. Rate', 'Net Media'
  ];

  const RADIO_DATA_HEADERS = [
    'Market', 'Network', 'Station', 'Placement', 'Format', 'Start Date', 'End Date', 'Duration', 'Deliverables', 'Buying Demo', 'Buy Type', 'Avg. Rate', 'Net Media'
  ];

  const CINEMA_DATA_HEADERS = [
    'Market', 'Network', 'Station', 'Placement', 'Format', 'Start Date', 'End Date', 'Duration', 'Deliverables', 'Buying Demo', 'Buy Type', 'Avg. Rate', 'Net Media'
  ];

  const OOH_DATA_HEADERS = [
    'Market', 'Network', 'Format', 'Placement', 'Type', 'Start Date', 'End Date', 'Size', 'Deliverables', 'Buying Demo', 'Buy Type', 'Avg. Rate', 'Net Media'
  ];

  // B Market, C Publisher, D blank, E Description, F blank,
  // G Start Date, H End Date, I blank, J Amount, K/L/M blanks, N Media
  const PRODUCTION_HEADERS = [
    'Market', 'Publisher', '', 'Description', '', 'Start Date', 'End Date', '', 'Amount', '', '', '', 'Media'
  ];

  const SUBTOTAL_SECTION_TYPES = new Set<string>(['OOH', 'Press', 'Television', 'Radio', 'Cinema']);
  const SUBTOTAL_KEY_BY_SECTION: Record<string, (it: GroupedItem) => string> = {
    OOH:        (it) => `${it.network ?? ''} ${it.oohFormat ?? ''}`,
    Press:      (it) => `${it.network ?? ''} ${it.title ?? ''}`,
    Television: (it) => `${it.network ?? ''} ${it.station ?? ''}`,
    Radio:      (it) => `${it.network ?? ''} ${it.station ?? ''}`,
    Cinema:     (it) => `${it.network ?? ''} ${it.station ?? ''}`,
  };

  type DrawSectionResult = {
    dataSectionStartRow: number;
    rowByItemIndex: number[];
    subtotalCount: number;
    sectionEndRow: number;
  };

  function drawSection(
    title: string,
    items: GroupedItem[],
    startRow: number,
    sectionType: 'Biddable' | 'Television' | 'Press' | 'Radio' | 'Cinema' | 'OOH' | 'Production'
  ): DrawSectionResult {
    let r = startRow;
    const sectionHasItems = items.length > 0;
  
    // Determine which headers to use based on section type and title
    const useSiteHeader = ['BVOD', 'Digital Display', 'Digital Audio', 'Digital Video'].includes(title);
    const biddableHeaders = useSiteHeader ? BIDDABLE_WITH_SITE_HEADERS : BIDDABLE_DATA_HEADERS;
  
    // This logic correctly selects the headers to use
    const headersToUse =
      sectionType === 'Television' ? TV_DATA_HEADERS :
      sectionType === 'Press' ? PRESS_DATA_HEADERS :
      sectionType === 'Radio' ? RADIO_DATA_HEADERS :
      sectionType === 'Cinema' ? CINEMA_DATA_HEADERS :
      sectionType === 'OOH' ? OOH_DATA_HEADERS :
      sectionType === 'Production' ? PRODUCTION_HEADERS :
      biddableHeaders;
  
    // --- Section Title & Header Rendering ---
    const headerLastColNum = Math.max(14, lastDateCol);
    sheet.mergeCells(r, 2, r, headerLastColNum);
    style(sheet.getCell(r, 2), {
      value: title,
      fontSize: 14,
      bold: true,
      align: 'left',
      fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB_INK } },
      fontColor: ARGB_WHITE
    });
    r++;

    // Grey header row (Buy Type, Avg Rate, Net Media, etc.) - month names in date columns on SAME row
    const headerFill: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB_SAND } };
    headersToUse.forEach((h, i) => {
      style(sheet.getCell(r, 2 + i), {
        value: h, bold: true, align: 'left', fill: headerFill, fontColor: ARGB_INK, fontSize: 14
      });
    });
    for (const { monthYear, startCol, endCol, outsideCampaign } of monthRanges) {
      if (startCol < endCol) {
        try {
          sheet.mergeCells(r, startCol, r, endCol);
        } catch {
          // Cell may already be part of a merge
        }
      }
      const cell = sheet.getCell(r, startCol);
      style(cell, {
        value: outsideCampaign ? `${monthYear}\nOutside campaign dates` : monthYear,
        fontSize: 14,
        align: 'center',
        verticalAlign: 'middle',
        fill: headerFill,
        fontColor: ARGB_INK
      });
      cell.border = lightDashedBorder;
    }
    r++;

    // Blank row with borders on date columns
    for (let cIdx = firstDateCol; cIdx <= lastDateCol; cIdx++) {
      sheet.getCell(r, cIdx).border = lightDashedBorder;
    }
    r++;

    const dataSectionStartRow = r;
    const rowByItemIndex: number[] = [];
    let subtotalCount = 0;

    const subtotalEnabled = SUBTOTAL_SECTION_TYPES.has(sectionType);
    const subtotalKeyFn = subtotalEnabled ? SUBTOTAL_KEY_BY_SECTION[sectionType] : undefined;

    const subtotalFill: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: SUBTOTAL_FILL } };
    const emitSubtotalRow = (runSum: number) => {
      for (let colNum = 2; colNum <= 14; colNum++) {
        style(sheet.getCell(r, colNum), { fill: subtotalFill });
      }
      for (let cIdx = firstDateCol; cIdx <= lastDateCol; cIdx++) {
        sheet.getCell(r, cIdx).border = lightDashedBorder;
      }
      style(sheet.getCell(r, 13), { value: 'Subtotal ', fontSize: 15, align: 'right', bold: true, fill: subtotalFill });
      style(sheet.getCell(r, 14), { value: runSum, numFmt: '$#,##0.00', align: 'right', fontSize: 15, bold: true, fill: subtotalFill });
      r++;
      subtotalCount++;
    };
  
    // --- Data Row Rendering ---
    if (sectionHasItems) {
      let prevSubtotalKey: string | null = null;
      let runSum = 0;

      for (const it of items) {
        if (subtotalKeyFn) {
          const key = subtotalKeyFn(it);
          if (prevSubtotalKey !== null && key !== prevSubtotalKey) {
            emitSubtotalRow(runSum);
            runSum = 0;
          }
          prevSubtotalKey = key;
        }

        rowByItemIndex.push(r);
        // FIX: Declared dataRowValues with `let` to be populated in the if/else blocks.
        let dataRowValues: any[];
        let averageRate: number | null = 0;
  
        // FIX: Correctly structured if/else if/else chain.
        if (sectionType === 'Production') {
          dataRowValues = [
            it.market,
            it.network || it.platform || '',
            '',
            it.creative || '',
            '',
            it.groupStartDate ? parseDateStringYYYYMMDD(it.groupStartDate, "start date") : null,
            it.groupEndDate ? parseDateStringYYYYMMDD(it.groupEndDate, "end date") : null,
            '',
            it.totalCalculatedDeliverables,
            '', it.clientPays ? 'Client pays' : '', '',
            it.grossMedia,
          ];
        } else if (sectionType === 'Television') {
          if (it.totalCalculatedDeliverables && it.totalCalculatedDeliverables !== 0) {
            averageRate = it.grossMedia / it.totalCalculatedDeliverables; // CPP
          }
          dataRowValues = [
            it.market,
            it.network || '',
            it.station || '',
            it.daypart || '',
            it.placement || '',
            it.groupStartDate ? parseDateStringYYYYMMDD(it.groupStartDate, "start date") : null,
            it.groupEndDate ? parseDateStringYYYYMMDD(it.groupEndDate, "end date") : null,
            it.size || '', // Length column
            it.totalCalculatedDeliverables, // TARPs
            it.buyingDemo || '',
            buyTypeCell(it),
            averageRate, // Avg. CPP
            it.grossMedia
          ];
        } else if (sectionType === 'Press') {
          if (it.totalCalculatedDeliverables && it.totalCalculatedDeliverables !== 0) {
            averageRate = it.grossMedia / it.totalCalculatedDeliverables; // Cost Per Insertion
          }
          dataRowValues = [
            it.market,
            it.network || '',
            it.title || '',
            it.placement || '', // Placement column
            '', // Blank column
            it.groupStartDate ? parseDateStringYYYYMMDD(it.groupStartDate, "start date") : null,
            it.groupEndDate ? parseDateStringYYYYMMDD(it.groupEndDate, "end date") : null,
            it.size || '', // Ad Size column
            it.totalCalculatedDeliverables, // Insertions
            it.buyingDemo || '',
            buyTypeCell(it),
            averageRate,
            it.grossMedia
          ];
        } else if (sectionType === 'Radio') {
          if (it.totalCalculatedDeliverables && it.totalCalculatedDeliverables !== 0) {
            averageRate = it.grossMedia / it.totalCalculatedDeliverables; // Cost Per Spot
          }
          dataRowValues = [
            it.market,
            it.network || '',
            it.station || '',
            it.placement || '',
            it.creative || it.format || '', // Format column - RadioContainer maps format to creative
            it.groupStartDate ? parseDateStringYYYYMMDD(it.groupStartDate, "start date") : null,
            it.groupEndDate ? parseDateStringYYYYMMDD(it.groupEndDate, "end date") : null,
            it.radioDuration || it.duration || '', // Duration column
            it.totalCalculatedDeliverables, // Spots
            it.buyingDemo || '',
            buyTypeCell(it),
            averageRate,
            it.grossMedia
          ];
        } else if (sectionType === 'Cinema') {
          const screens = it.totalCalculatedDeliverables
          // Cost per screen: gross divided by screens. Zero or missing screens stay blank.
          if (typeof screens === 'number' && Number.isFinite(screens) && screens !== 0 && Number.isFinite(it.grossMedia)) {
            averageRate = it.grossMedia / screens
          } else {
            averageRate = null
          }
          dataRowValues = [
            it.market,
            it.network || '',
            it.station || '',
            it.placement || '',
            it.format || it.creative || '', // Format column
            it.groupStartDate ? parseDateStringYYYYMMDD(it.groupStartDate, "start date") : null,
            it.groupEndDate ? parseDateStringYYYYMMDD(it.groupEndDate, "end date") : null,
            it.duration || it.radioDuration || '', // Duration column
            it.totalCalculatedDeliverables, // Screens
            it.buyingDemo || '',
            buyTypeCell(it),
            averageRate,
            it.grossMedia
          ];
        } else if (sectionType === 'OOH') {
          if (it.totalCalculatedDeliverables && it.totalCalculatedDeliverables !== 0) {
            averageRate = it.grossMedia / it.totalCalculatedDeliverables; // Cost Per Panel
          }
          dataRowValues = [
            it.market,
            it.network || '',
            (it.oohFormat && OOH_FORMAT_LABEL_BY_VALUE[it.oohFormat]) || it.oohFormat || '',
            it.placement || '',
            it.oohType || '',
            it.groupStartDate ? parseDateStringYYYYMMDD(it.groupStartDate, "start date") : null,
            it.groupEndDate ? parseDateStringYYYYMMDD(it.groupEndDate, "end date") : null,
            it.size || '', // Size column
            it.totalCalculatedDeliverables, // Panels
            it.buyingDemo || '',
            buyTypeCell(it),
            averageRate,
            it.grossMedia
          ];
        } else { // 'Biddable'
          const buyTypeLower = it.buyType?.toLowerCase() || '';
          if (it.totalCalculatedDeliverables && it.totalCalculatedDeliverables !== 0) {
              if (buyTypeLower === 'cpm') {
                  averageRate = (it.grossMedia / it.totalCalculatedDeliverables) * 1000;
              } else {
                  averageRate = it.grossMedia / it.totalCalculatedDeliverables;
              }
          }
          // Use site field for BVOD, Digital Display, Digital Audio, Digital Video
          const useSite = ['BVOD', 'Digital Display', 'Digital Audio', 'Digital Video'].includes(title);
          const thirdColumnValue = useSite ? (it.site || '') : formatBidStrategy(it.bidStrategy);
          
          dataRowValues = [
            it.market || '',
            it.platform || '',
            thirdColumnValue,
            it.targeting || '',
            it.creative || '',
            it.groupStartDate ? parseDateStringYYYYMMDD(it.groupStartDate, "start date") : null,
            it.groupEndDate ? parseDateStringYYYYMMDD(it.groupEndDate, "end date") : null,
            it.size || '', // Length column
            it.totalCalculatedDeliverables,
            it.buyingDemo || '',
            buyTypeCell(it),
            averageRate,
            it.grossMedia
          ];
        }
  
        if (it.dateFilled) {
          const market = String(dataRowValues[0] ?? "")
          dataRowValues[0] = market
            ? `${market}\nDate missing, campaign dates used`
            : "Date missing, campaign dates used"
        }

        // FIX: This loop is now OUTSIDE the if/else chain, so it runs for ALL section types.
        dataRowValues.forEach((val, i) => {
          const cell = sheet.getCell(r, 2 + i);
          const cellStyleOptions: Partial<Parameters<typeof style>[1]> = { value: val, fontSize: 15, verticalAlign: 'middle' };

          if (i === 5 || i === 6) { // Start/End Date
             cellStyleOptions.numFmt = 'dd/mm/yyyy'; cellStyleOptions.align = 'center';
          } else if (i === 8 && sectionType !== 'Production') { // Deliverables (TARPs on Television)
             cellStyleOptions.numFmt = '#,##0'; cellStyleOptions.align = 'left'; cellStyleOptions.indent = 1;
          } else if (i === 8) { // Production Amount
             cellStyleOptions.numFmt = '#,##0'; cellStyleOptions.align = 'right';
          } else if (i === 11) { // Avg Rate - keep higher precision for rates
             cellStyleOptions.numFmt = '$#,##0.00##'; cellStyleOptions.align = 'right';
          } else if (i === 12) { // Net Media - 2 decimals for budgets/media
             cellStyleOptions.numFmt = '$#,##0.00'; cellStyleOptions.align = 'right';
          } else if ((sectionType === 'Television' || sectionType === 'Radio' || sectionType === 'Cinema') && i === 7) { // Length/Duration column
              cellStyleOptions.align = 'center';
          } else if (sectionType === 'Press' && i === 7) { // Ad Size column
              cellStyleOptions.align = 'center';
          } else if (sectionType === 'OOH' && i === 7) { // Size column
              cellStyleOptions.align = 'center';
          } else {
             cellStyleOptions.align = 'left';
          }
          style(cell, cellStyleOptions);
          if (i === 0 && it.dateFilled && cell.alignment) {
            cell.alignment = { ...cell.alignment, wrapText: true }
          }
        });

        for (let cIdx = firstDateCol; cIdx <= lastDateCol; cIdx++) {
          sheet.getCell(r, cIdx).border = lightDashedBorder;
        }
        if (subtotalKeyFn) {
          runSum += it.grossMedia;
        }
        r++;
      }

      if (subtotalKeyFn && prevSubtotalKey !== null) {
        emitSubtotalRow(runSum);
      }
    } else {
      // This logic for empty sections remains correct.
      for (let cIdx = firstDateCol; cIdx <= lastDateCol; cIdx++) {
        sheet.getCell(r, cIdx).border = lightDashedBorder;
      }
      r++;
    }
  
    // --- Blank Row Before Total & Total Row Rendering (No changes needed) ---
    for (let cIdx = firstDateCol; cIdx <= lastDateCol; cIdx++) {
      sheet.getCell(r, cIdx).border = lightDashedBorder;
    }
    r++;
  
    const totalFill: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB_LIME } };
    for (let colNum = 2; colNum <= headerLastColNum; colNum++) {
        style(sheet.getCell(r, colNum), { fill: totalFill });
    }
    sheet.mergeCells(r, 2, r, 12);
    style(sheet.getCell(r, 2), {
      value: `Total ${title}`, bold: true, align: 'right', fill: totalFill, fontColor: ARGB_INK
    });

    const sumGrossMedia = items.reduce((s, x) => s + x.grossMedia, 0);
    style(sheet.getCell(r, 14), {
      value: sumGrossMedia, bold: true, align: 'right', numFmt: '$#,##0.00', fill: totalFill, fontColor: ARGB_INK
    });

    // Monthly costs in date columns (calculated from line items - same as page)
    const mediaKey = SECTION_TO_MEDIA_KEY[title] as MediaKey | undefined;
    if (mediaKey && monthlyByChannel[mediaKey]) {
      for (const { monthYear, startCol, endCol } of monthRanges) {
        const amount = monthlyByChannel[mediaKey][monthYear] ?? 0;
        if (startCol < endCol) {
          try {
            sheet.mergeCells(r, startCol, r, endCol);
          } catch {
            // Cell may already be part of a merge
          }
        }
        const cell = sheet.getCell(r, startCol);
        style(cell, {
          value: amount,
          fontSize: 14,
          bold: true,
          align: 'center',
          verticalAlign: 'middle',
          fill: totalFill,
          fontColor: ARGB_INK,
          numFmt: '$#,##0.00'
        });
        cell.border = lightDashedBorder;
      }
    }

    // Add exterior border around the entire section
    const sectionStartRow = startRow;
    const sectionEndRow = r;
    const sectionStartCol = 2;
    const sectionEndCol = headerLastColNum;
    
    // Top border
    for (let cIdx = sectionStartCol; cIdx <= sectionEndCol; cIdx++) {
      sheet.getCell(sectionStartRow, cIdx).border = { ...sheet.getCell(sectionStartRow, cIdx).border, top: { style: 'thin', color: { argb: ARGB_INK } } };
    }
    
    // Bottom border
    for (let cIdx = sectionStartCol; cIdx <= sectionEndCol; cIdx++) {
      sheet.getCell(sectionEndRow, cIdx).border = { ...sheet.getCell(sectionEndRow, cIdx).border, bottom: { style: 'thin', color: { argb: ARGB_INK } } };
    }
    
    // Left border
    for (let rIdx = sectionStartRow; rIdx <= sectionEndRow; rIdx++) {
      sheet.getCell(rIdx, sectionStartCol).border = { ...sheet.getCell(rIdx, sectionStartCol).border, left: { style: 'thin', color: { argb: ARGB_INK } } };
    }
    
    // Right border
    for (let rIdx = sectionStartRow; rIdx <= sectionEndRow; rIdx++) {
      sheet.getCell(rIdx, sectionEndCol).border = { ...sheet.getCell(rIdx, sectionEndCol).border, right: { style: 'thin', color: { argb: ARGB_INK } } };
    }
  
    return { dataSectionStartRow, rowByItemIndex, subtotalCount, sectionEndRow };
  }

  let currentRow = 9;

  // --- Television ---
  const groupedTelevisionRaw = mediaItems.television || []; // Get raw items for Television
  const groupedTelevision: GroupedItem[] = groupLineItems(groupedTelevisionRaw, "Television"); // Group them

  if (groupedTelevision.length > 0) { // Only proceed if there are search items to display
      const { rowByItemIndex, sectionEndRow } = drawSection('Television', groupedTelevision, currentRow, 'Television'); // Draw the section
      
      const firstSundayUTC = new Date(Date.UTC(firstSunday.getFullYear(), firstSunday.getMonth(), firstSunday.getDate())); //

      groupedTelevision.forEach((it, idx) => {
        const itemRow = rowByItemIndex[idx]; // Data rows start at televisionDataStartActualRow
        const sortedBursts = [...it.bursts].sort((a, b) => parseDateStringYYYYMMDD(a.startDate, "start date").getTime() - parseDateStringYYYYMMDD(b.startDate, "start date").getTime()); //
        
        sortedBursts.forEach(b => {
          const burstStart = parseDateStringYYYYMMDD(b.startDate, "start date"); //
          const burstEnd = parseDateStringYYYYMMDD(b.endDate, "end date"); //
          
          const startOffset = Math.round((burstStart.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          const endOffset = Math.round((burstEnd.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          
          const ganttStart = firstDateCol + startOffset; //
          const ganttEnd = firstDateCol + endOffset; //
          
          // Ensure the burst is within the drawable timeline and worksheet boundaries
          if (ganttStart <= ganttEnd && ganttStart >= firstDateCol && ganttEnd <= lastDateCol) { // Check ganttEnd against lastDateCol
            mergeBurstCells(itemRow, ganttStart, ganttEnd, b.deliverables, 'television');
          } else {
            // Optional: Log if a burst is outside the drawable timeline range for debugging
            // console.warn(`Search burst for item ${idx} (Market: ${it.market}, Creative: ${it.creative}) is outside the drawable timeline: Start ${b.startDate}, End ${b.endDate}. Calculated Gantt: ${ganttStart}-${ganttEnd}`);
          }
        });
      });


      currentRow = sectionEndRow + 1;
  }

  // --- Radio ---
  const groupedRadioRaw = mediaItems.radio || []; // Get raw items for Radio
  const groupedRadio: GroupedItem[] = groupLineItems(groupedRadioRaw, "Radio"); // Group them

  if (groupedRadio.length > 0) { // Only proceed if there are radio items to display
      const { rowByItemIndex, sectionEndRow } = drawSection('Radio', groupedRadio, currentRow, 'Radio'); // Draw the section
      
      const firstSundayUTC = new Date(Date.UTC(firstSunday.getFullYear(), firstSunday.getMonth(), firstSunday.getDate())); //

      groupedRadio.forEach((it, idx) => {
        const itemRow = rowByItemIndex[idx]; // Data rows start at radioDataStartActualRow
        const sortedBursts = [...it.bursts].sort((a, b) => parseDateStringYYYYMMDD(a.startDate, "start date").getTime() - parseDateStringYYYYMMDD(b.startDate, "start date").getTime()); //
        
        sortedBursts.forEach(b => {
          const burstStart = parseDateStringYYYYMMDD(b.startDate, "start date"); //
          const burstEnd = parseDateStringYYYYMMDD(b.endDate, "end date"); //
          
          const startOffset = Math.round((burstStart.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          const endOffset = Math.round((burstEnd.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          
          const ganttStart = firstDateCol + startOffset; //
          const ganttEnd = firstDateCol + endOffset; //
          
          // Ensure the burst is within the drawable timeline and worksheet boundaries
          if (ganttStart <= ganttEnd && ganttStart >= firstDateCol && ganttEnd <= lastDateCol) { // Check ganttEnd against lastDateCol
            mergeBurstCells(itemRow, ganttStart, ganttEnd, b.deliverables, 'radio');
          } else {
            // Optional: Log if a burst is outside the drawable timeline range for debugging
            // console.warn(`Radio burst for item ${idx} (Market: ${it.market}, Creative: ${it.creative}) is outside the drawable timeline: Start ${b.startDate}, End ${b.endDate}. Calculated Gantt: ${ganttStart}-${ganttEnd}`);
          }
        });
      });

      currentRow = sectionEndRow + 1;
  }

  // --- Newspaper ---
  const groupedNewspaperRaw = mediaItems.newspaper || []; // Get raw items for Newspaper
  const groupedNewspaper: GroupedItem[] = groupLineItems(groupedNewspaperRaw, "Newspapers"); // Group them

  if (groupedNewspaper.length > 0) { // Only proceed if there are search items to display
      const { rowByItemIndex, sectionEndRow } = drawSection('Newspaper', groupedNewspaper, currentRow, 'Press'); // Draw the section
      
      const firstSundayUTC = new Date(Date.UTC(firstSunday.getFullYear(), firstSunday.getMonth(), firstSunday.getDate())); //

      groupedNewspaper.forEach((it, idx) => {
        const itemRow = rowByItemIndex[idx]; // Data rows start at newspaperDataStartActualRow
        const sortedBursts = [...it.bursts].sort((a, b) => parseDateStringYYYYMMDD(a.startDate, "start date").getTime() - parseDateStringYYYYMMDD(b.startDate, "start date").getTime()); //
        
        sortedBursts.forEach(b => {
          const burstStart = parseDateStringYYYYMMDD(b.startDate, "start date"); //
          const burstEnd = parseDateStringYYYYMMDD(b.endDate, "end date"); //
          
          const startOffset = Math.round((burstStart.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          const endOffset = Math.round((burstEnd.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          
          const ganttStart = firstDateCol + startOffset; //
          const ganttEnd = firstDateCol + endOffset; //
          
          // Ensure the burst is within the drawable timeline and worksheet boundaries
          if (ganttStart <= ganttEnd && ganttStart >= firstDateCol && ganttEnd <= lastDateCol) { // Check ganttEnd against lastDateCol
            mergeBurstCells(itemRow, ganttStart, ganttEnd, b.deliverables, 'newspaper');
          } else {
            // Optional: Log if a burst is outside the drawable timeline range for debugging
            // console.warn(`Search burst for item ${idx} (Market: ${it.market}, Creative: ${it.creative}) is outside the drawable timeline: Start ${b.startDate}, End ${b.endDate}. Calculated Gantt: ${ganttStart}-${ganttEnd}`);
          }
        });
      });


      currentRow = sectionEndRow + 1;
  }

  // --- Magazines ---
  const groupedMagazinesRaw = mediaItems.magazines || []; // Get raw items for Magazines
  const groupedMagazines: GroupedItem[] = groupLineItems(groupedMagazinesRaw, "Magazines"); // Group them

  if (groupedMagazines.length > 0) { // Only proceed if there are search items to display
      const { rowByItemIndex, sectionEndRow } = drawSection('Magazines', groupedMagazines, currentRow, 'Press'); // Draw the section
      
      const firstSundayUTC = new Date(Date.UTC(firstSunday.getFullYear(), firstSunday.getMonth(), firstSunday.getDate())); //

      groupedMagazines.forEach((it, idx) => {
        const itemRow = rowByItemIndex[idx]; // Data rows start at magazinesDataStartActualRow
        const sortedBursts = [...it.bursts].sort((a, b) => parseDateStringYYYYMMDD(a.startDate, "start date").getTime() - parseDateStringYYYYMMDD(b.startDate, "start date").getTime()); //
        
        sortedBursts.forEach(b => {
          const burstStart = parseDateStringYYYYMMDD(b.startDate, "start date"); //
          const burstEnd = parseDateStringYYYYMMDD(b.endDate, "end date"); //
          
          const startOffset = Math.round((burstStart.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          const endOffset = Math.round((burstEnd.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          
          const ganttStart = firstDateCol + startOffset; //
          const ganttEnd = firstDateCol + endOffset; //
          
          // Ensure the burst is within the drawable timeline and worksheet boundaries
          if (ganttStart <= ganttEnd && ganttStart >= firstDateCol && ganttEnd <= lastDateCol) { // Check ganttEnd against lastDateCol
            mergeBurstCells(itemRow, ganttStart, ganttEnd, b.deliverables, 'magazines');
          } else {
            // Optional: Log if a burst is outside the drawable timeline range for debugging
            // console.warn(`Search burst for item ${idx} (Market: ${it.market}, Creative: ${it.creative}) is outside the drawable timeline: Start ${b.startDate}, End ${b.endDate}. Calculated Gantt: ${ganttStart}-${ganttEnd}`);
          }
        });
      });


      currentRow = sectionEndRow + 1;
  }

  // --- OOH ---
  const groupedOohRaw = mediaItems.ooh || []; // Get raw items for OOH
  const groupedOoh: GroupedItem[] = groupLineItems(groupedOohRaw, "OOH"); // Group them

  if (groupedOoh.length > 0) { // Only proceed if there are OOH items to display
      const { rowByItemIndex, sectionEndRow } = drawSection('OOH', groupedOoh, currentRow, 'OOH'); // Draw the section
      
      const firstSundayUTC = new Date(Date.UTC(firstSunday.getFullYear(), firstSunday.getMonth(), firstSunday.getDate())); //

      groupedOoh.forEach((it, idx) => {
        const itemRow = rowByItemIndex[idx]; // Data rows start at oohDataStartActualRow
        const sortedBursts = [...it.bursts].sort((a, b) => parseDateStringYYYYMMDD(a.startDate, "start date").getTime() - parseDateStringYYYYMMDD(b.startDate, "start date").getTime()); //
        
        sortedBursts.forEach(b => {
          const burstStart = parseDateStringYYYYMMDD(b.startDate, "start date"); //
          const burstEnd = parseDateStringYYYYMMDD(b.endDate, "end date"); //
          
          const startOffset = Math.round((burstStart.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          const endOffset = Math.round((burstEnd.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          
          const ganttStart = firstDateCol + startOffset; //
          const ganttEnd = firstDateCol + endOffset; //
          
          // Ensure the burst is within the drawable timeline and worksheet boundaries
          if (ganttStart <= ganttEnd && ganttStart >= firstDateCol && ganttEnd <= lastDateCol) { // Check ganttEnd against lastDateCol
            mergeBurstCells(itemRow, ganttStart, ganttEnd, b.deliverables, 'ooh');
          } else {
            // Optional: Log if a burst is outside the drawable timeline range for debugging
            // console.warn(`OOH burst for item ${idx} (Market: ${it.market}, Creative: ${it.creative}) is outside the drawable timeline: Start ${b.startDate}, End ${b.endDate}. Calculated Gantt: ${ganttStart}-${ganttEnd}`);
          }
        });
      });

      currentRow = sectionEndRow + 1;
  }

  // --- Cinema ---
  const groupedCinemaRaw = mediaItems.cinema || []; // Get raw items for Cinema
  const groupedCinema: GroupedItem[] = groupLineItems(groupedCinemaRaw, "Cinema"); // Group them

  if (groupedCinema.length > 0) { // Only proceed if there are cinema items to display
      const { rowByItemIndex, sectionEndRow } = drawSection('Cinema', groupedCinema, currentRow, 'Cinema'); // Draw the section
      
      const firstSundayUTC = new Date(Date.UTC(firstSunday.getFullYear(), firstSunday.getMonth(), firstSunday.getDate())); //

      groupedCinema.forEach((it, idx) => {
        const itemRow = rowByItemIndex[idx]; // Data rows start at cinemaDataStartActualRow
        const sortedBursts = [...it.bursts].sort((a, b) => parseDateStringYYYYMMDD(a.startDate, "start date").getTime() - parseDateStringYYYYMMDD(b.startDate, "start date").getTime()); //
        
        sortedBursts.forEach(b => {
          const burstStart = parseDateStringYYYYMMDD(b.startDate, "start date"); //
          const burstEnd = parseDateStringYYYYMMDD(b.endDate, "end date"); //
          
          const startOffset = Math.round((burstStart.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          const endOffset = Math.round((burstEnd.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          
          const ganttStart = firstDateCol + startOffset; //
          const ganttEnd = firstDateCol + endOffset; //
          
          // Ensure the burst is within the drawable timeline and worksheet boundaries
          if (ganttStart <= ganttEnd && ganttStart >= firstDateCol && ganttEnd <= lastDateCol) { // Check ganttEnd against lastDateCol
            mergeBurstCells(itemRow, ganttStart, ganttEnd, b.deliverables, 'cinema');
          } else {
            // Optional: Log if a burst is outside the drawable timeline range for debugging
            // console.warn(`Cinema burst for item ${idx} (Market: ${it.market}, Creative: ${it.creative}) is outside the drawable timeline: Start ${b.startDate}, End ${b.endDate}. Calculated Gantt: ${ganttStart}-${ganttEnd}`);
          }
        });
      });

      currentRow = sectionEndRow + 1;
  }

  // --- Digital Display ---
  const groupedDigiDisplayRaw = mediaItems.digiDisplay || []; // Get raw items for Digital Display
  const groupedDigiDisplay: GroupedItem[] = groupLineItems(groupedDigiDisplayRaw, "Digital Display"); // Group them

  if (groupedDigiDisplay.length > 0) { // Only proceed if there are Digital Display items to display
      const { rowByItemIndex, sectionEndRow } = drawSection('Digital Display', groupedDigiDisplay, currentRow, 'Biddable'); // Draw the section
      
      const firstSundayUTC = new Date(Date.UTC(firstSunday.getFullYear(), firstSunday.getMonth(), firstSunday.getDate())); //

      groupedDigiDisplay.forEach((it, idx) => {
        const itemRow = rowByItemIndex[idx]; // Data rows start at digiDisplayDataStartActualRow
        const sortedBursts = [...it.bursts].sort((a, b) => parseDateStringYYYYMMDD(a.startDate, "start date").getTime() - parseDateStringYYYYMMDD(b.startDate, "start date").getTime()); //
        
        sortedBursts.forEach(b => {
          const burstStart = parseDateStringYYYYMMDD(b.startDate, "start date"); //
          const burstEnd = parseDateStringYYYYMMDD(b.endDate, "end date"); //
          
          const startOffset = Math.round((burstStart.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          const endOffset = Math.round((burstEnd.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          
          const ganttStart = firstDateCol + startOffset; //
          const ganttEnd = firstDateCol + endOffset; //
          
          // Ensure the burst is within the drawable timeline and worksheet boundaries
          if (ganttStart <= ganttEnd && ganttStart >= firstDateCol && ganttEnd <= lastDateCol) { // Check ganttEnd against lastDateCol
            mergeBurstCells(itemRow, ganttStart, ganttEnd, b.deliverables, 'digital display');
          } else {
            // Optional: Log if a burst is outside the drawable timeline range for debugging
            // console.warn(`Digital Display burst for item ${idx} (Market: ${it.market}, Creative: ${it.creative}) is outside the drawable timeline: Start ${b.startDate}, End ${b.endDate}. Calculated Gantt: ${ganttStart}-${ganttEnd}`);
          }
        });
      });

      currentRow = sectionEndRow + 1;
  }

  // --- Digital Audio ---
  const groupedDigiAudioRaw = mediaItems.digiAudio || []; // Get raw items for Digital Audio
  const groupedDigiAudio: GroupedItem[] = groupLineItems(groupedDigiAudioRaw, "Digital Audio"); // Group them

  if (groupedDigiAudio.length > 0) { // Only proceed if there are Digital Audio items to display
      const { rowByItemIndex, sectionEndRow } = drawSection('Digital Audio', groupedDigiAudio, currentRow, 'Biddable'); // Draw the section
      
      const firstSundayUTC = new Date(Date.UTC(firstSunday.getFullYear(), firstSunday.getMonth(), firstSunday.getDate())); //

      groupedDigiAudio.forEach((it, idx) => {
        const itemRow = rowByItemIndex[idx]; // Data rows start at digiAudioDataStartActualRow
        const sortedBursts = [...it.bursts].sort((a, b) => parseDateStringYYYYMMDD(a.startDate, "start date").getTime() - parseDateStringYYYYMMDD(b.startDate, "start date").getTime()); //
        
        sortedBursts.forEach(b => {
          const burstStart = parseDateStringYYYYMMDD(b.startDate, "start date"); //
          const burstEnd = parseDateStringYYYYMMDD(b.endDate, "end date"); //
          
          const startOffset = Math.round((burstStart.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          const endOffset = Math.round((burstEnd.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          
          const ganttStart = firstDateCol + startOffset; //
          const ganttEnd = firstDateCol + endOffset; //
          
          // Ensure the burst is within the drawable timeline and worksheet boundaries
          if (ganttStart <= ganttEnd && ganttStart >= firstDateCol && ganttEnd <= lastDateCol) { // Check ganttEnd against lastDateCol
            mergeBurstCells(itemRow, ganttStart, ganttEnd, b.deliverables, 'digital audio');
          } else {
            // Optional: Log if a burst is outside the drawable timeline range for debugging
            // console.warn(`Digital Audio burst for item ${idx} (Market: ${it.market}, Creative: ${it.creative}) is outside the drawable timeline: Start ${b.startDate}, End ${b.endDate}. Calculated Gantt: ${ganttStart}-${ganttEnd}`);
          }
        });
      });

      currentRow = sectionEndRow + 1;
  }

  // --- Digital Video ---
  const groupedDigiVideoRaw = mediaItems.digiVideo || []; // Get raw items for Digital Video
  const groupedDigiVideo: GroupedItem[] = groupLineItems(groupedDigiVideoRaw, "Digital Video"); // Group them

  if (groupedDigiVideo.length > 0) { // Only proceed if there are Digital Video items to display
      const { rowByItemIndex, sectionEndRow } = drawSection('Digital Video', groupedDigiVideo, currentRow, 'Biddable'); // Draw the section
      
      const firstSundayUTC = new Date(Date.UTC(firstSunday.getFullYear(), firstSunday.getMonth(), firstSunday.getDate())); //

      groupedDigiVideo.forEach((it, idx) => {
        const itemRow = rowByItemIndex[idx]; // Data rows start at digiVideoDataStartActualRow
        const sortedBursts = [...it.bursts].sort((a, b) => parseDateStringYYYYMMDD(a.startDate, "start date").getTime() - parseDateStringYYYYMMDD(b.startDate, "start date").getTime()); //
        
        sortedBursts.forEach(b => {
          const burstStart = parseDateStringYYYYMMDD(b.startDate, "start date"); //
          const burstEnd = parseDateStringYYYYMMDD(b.endDate, "end date"); //
          
          const startOffset = Math.round((burstStart.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          const endOffset = Math.round((burstEnd.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          
          const ganttStart = firstDateCol + startOffset; //
          const ganttEnd = firstDateCol + endOffset; //
          
          // Ensure the burst is within the drawable timeline and worksheet boundaries
          if (ganttStart <= ganttEnd && ganttStart >= firstDateCol && ganttEnd <= lastDateCol) { // Check ganttEnd against lastDateCol
            mergeBurstCells(itemRow, ganttStart, ganttEnd, b.deliverables, 'digital video');
          } else {
            // Optional: Log if a burst is outside the drawable timeline range for debugging
            // console.warn(`Digital Video burst for item ${idx} (Market: ${it.market}, Creative: ${it.creative}) is outside the drawable timeline: Start ${b.startDate}, End ${b.endDate}. Calculated Gantt: ${ganttStart}-${ganttEnd}`);
          }
        });
      });

      currentRow = sectionEndRow + 1;
  }

  // --- BVOD ---
  const groupedBvodRaw = mediaItems.bvod || []; // Get raw items for BVOD
  const groupedBvod: GroupedItem[] = groupLineItems(groupedBvodRaw, "BVOD"); // Group them

  if (groupedBvod.length > 0) { // Only proceed if there are BVOD items to display
      const { rowByItemIndex, sectionEndRow } = drawSection('BVOD', groupedBvod, currentRow, 'Biddable'); // Draw the section
      
      const firstSundayUTC = new Date(Date.UTC(firstSunday.getFullYear(), firstSunday.getMonth(), firstSunday.getDate())); //

      groupedBvod.forEach((it, idx) => {
        const itemRow = rowByItemIndex[idx]; // Data rows start at bvodDataStartActualRow
        const sortedBursts = [...it.bursts].sort((a, b) => parseDateStringYYYYMMDD(a.startDate, "start date").getTime() - parseDateStringYYYYMMDD(b.startDate, "start date").getTime()); //
        
        sortedBursts.forEach(b => {
          const burstStart = parseDateStringYYYYMMDD(b.startDate, "start date"); //
          const burstEnd = parseDateStringYYYYMMDD(b.endDate, "end date"); //
          
          const startOffset = Math.round((burstStart.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          const endOffset = Math.round((burstEnd.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          
          const ganttStart = firstDateCol + startOffset; //
          const ganttEnd = firstDateCol + endOffset; //
          
          // Ensure the burst is within the drawable timeline and worksheet boundaries
          if (ganttStart <= ganttEnd && ganttStart >= firstDateCol && ganttEnd <= lastDateCol) { // Check ganttEnd against lastDateCol
            mergeBurstCells(itemRow, ganttStart, ganttEnd, b.deliverables, 'bvod');
          } else {
            // Optional: Log if a burst is outside the drawable timeline range for debugging
            // console.warn(`BVOD burst for item ${idx} (Market: ${it.market}, Creative: ${it.creative}) is outside the drawable timeline: Start ${b.startDate}, End ${b.endDate}. Calculated Gantt: ${ganttStart}-${ganttEnd}`);
          }
        });
      });

      currentRow = sectionEndRow + 1;
  }

  // --- SEARCH ---
  const groupedSearchRaw = mediaItems.search || []; // Get raw items for Search
  const groupedSearch: GroupedItem[] = groupLineItems(groupedSearchRaw, "Search"); // Group them

  if (groupedSearch.length > 0) { // Only proceed if there are search items to display
      const { rowByItemIndex, sectionEndRow } = drawSection('Search', groupedSearch, currentRow, 'Biddable'); // Draw the section
      
      const firstSundayUTC = new Date(Date.UTC(firstSunday.getFullYear(), firstSunday.getMonth(), firstSunday.getDate())); //

      groupedSearch.forEach((it, idx) => {
        const itemRow = rowByItemIndex[idx]; // Data rows start at searchDataStartActualRow
        const sortedBursts = [...it.bursts].sort((a, b) => parseDateStringYYYYMMDD(a.startDate, "start date").getTime() - parseDateStringYYYYMMDD(b.startDate, "start date").getTime()); //
        
        sortedBursts.forEach(b => {
          const burstStart = parseDateStringYYYYMMDD(b.startDate, "start date"); //
          const burstEnd = parseDateStringYYYYMMDD(b.endDate, "end date"); //
          
          const startOffset = Math.round((burstStart.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          const endOffset = Math.round((burstEnd.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          
          const ganttStart = firstDateCol + startOffset; //
          const ganttEnd = firstDateCol + endOffset; //
          
          // Ensure the burst is within the drawable timeline and worksheet boundaries
          if (ganttStart <= ganttEnd && ganttStart >= firstDateCol && ganttEnd <= lastDateCol) { // Check ganttEnd against lastDateCol
            mergeBurstCells(itemRow, ganttStart, ganttEnd, b.deliverables, 'search');
          } else {
            // Optional: Log if a burst is outside the drawable timeline range for debugging
            // console.warn(`Search burst for item ${idx} (Market: ${it.market}, Creative: ${it.creative}) is outside the drawable timeline: Start ${b.startDate}, End ${b.endDate}. Calculated Gantt: ${ganttStart}-${ganttEnd}`);
          }
        });
      });

      currentRow = sectionEndRow + 1;
  }

  // --- SOCIAL MEDIA ---
  const groupedSocialMediaRaw = mediaItems.socialMedia || []; // Get raw items for Social Media
  const groupedSocialMedia: GroupedItem[] = groupLineItems(groupedSocialMediaRaw, "Social Media"); // Group them

  if (groupedSocialMedia.length > 0) { // Only proceed if there are search items to display
      const { rowByItemIndex, sectionEndRow } = drawSection('Social Media', groupedSocialMedia, currentRow, 'Biddable'); // Draw the section
      
      const firstSundayUTC = new Date(Date.UTC(firstSunday.getFullYear(), firstSunday.getMonth(), firstSunday.getDate())); //

      groupedSocialMedia.forEach((it, idx) => {
        const itemRow = rowByItemIndex[idx]; // Data rows start at socialMediaDataStartActualRow
        const sortedBursts = [...it.bursts].sort((a, b) => parseDateStringYYYYMMDD(a.startDate, "start date").getTime() - parseDateStringYYYYMMDD(b.startDate, "start date").getTime()); //
        
        sortedBursts.forEach(b => {
          const burstStart = parseDateStringYYYYMMDD(b.startDate, "start date"); //
          const burstEnd = parseDateStringYYYYMMDD(b.endDate, "end date"); //
          
          const startOffset = Math.round((burstStart.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          const endOffset = Math.round((burstEnd.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          
          const ganttStart = firstDateCol + startOffset; //
          const ganttEnd = firstDateCol + endOffset; //
          
          // Ensure the burst is within the drawable timeline and worksheet boundaries
          if (ganttStart <= ganttEnd && ganttStart >= firstDateCol && ganttEnd <= lastDateCol) { // Check ganttEnd against lastDateCol
            mergeBurstCells(itemRow, ganttStart, ganttEnd, b.deliverables, 'social media');
          } else {
            // Optional: Log if a burst is outside the drawable timeline range for debugging
            // console.warn(`Search burst for item ${idx} (Market: ${it.market}, Creative: ${it.creative}) is outside the drawable timeline: Start ${b.startDate}, End ${b.endDate}. Calculated Gantt: ${ganttStart}-${ganttEnd}`);
          }
        });
      });

      currentRow = sectionEndRow + 1;
  }

  // --- Programmatic Display ---
  const groupedProgDisplayRaw = mediaItems.progDisplay || []; // Get raw items for Search
  const groupedProgDisplay: GroupedItem[] = groupLineItems(groupedProgDisplayRaw, "Programmatic Display"); // Group them

  if (groupedProgDisplay.length > 0) { // Only proceed if there are search items to display
      const { rowByItemIndex, sectionEndRow } = drawSection('Programmatic Display', groupedProgDisplay, currentRow, 'Biddable'); // Draw the section
      
      const firstSundayUTC = new Date(Date.UTC(firstSunday.getFullYear(), firstSunday.getMonth(), firstSunday.getDate())); //

      groupedProgDisplay.forEach((it, idx) => {
        const itemRow = rowByItemIndex[idx]; // Data rows start at progDisplayDataStartActualRow
        const sortedBursts = [...it.bursts].sort((a, b) => parseDateStringYYYYMMDD(a.startDate, "start date").getTime() - parseDateStringYYYYMMDD(b.startDate, "start date").getTime()); //
        
        sortedBursts.forEach(b => {
          const burstStart = parseDateStringYYYYMMDD(b.startDate, "start date"); //
          const burstEnd = parseDateStringYYYYMMDD(b.endDate, "end date"); //
          
          const startOffset = Math.round((burstStart.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          const endOffset = Math.round((burstEnd.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          
          const ganttStart = firstDateCol + startOffset; //
          const ganttEnd = firstDateCol + endOffset; //
          
          // Ensure the burst is within the drawable timeline and worksheet boundaries
          if (ganttStart <= ganttEnd && ganttStart >= firstDateCol && ganttEnd <= lastDateCol) { // Check ganttEnd against lastDateCol
            mergeBurstCells(itemRow, ganttStart, ganttEnd, b.deliverables, 'programmatic display');
          } else {
            // Optional: Log if a burst is outside the drawable timeline range for debugging
            // console.warn(`Search burst for item ${idx} (Market: ${it.market}, Creative: ${it.creative}) is outside the drawable timeline: Start ${b.startDate}, End ${b.endDate}. Calculated Gantt: ${ganttStart}-${ganttEnd}`);
          }
        });
      });


      currentRow = sectionEndRow + 1;
  }

  // --- Programmatic Video ---
  const groupedProgVideoRaw = mediaItems.progVideo || []; // Get raw items for Search
  const groupedProgVideo: GroupedItem[] = groupLineItems(groupedProgVideoRaw, "Programmatic Video"); // Group them

  if (groupedProgVideo.length > 0) { // Only proceed if there are search items to display
      const { rowByItemIndex, sectionEndRow } = drawSection('Programmatic Video', groupedProgVideo, currentRow, 'Biddable'); // Draw the section
      
      const firstSundayUTC = new Date(Date.UTC(firstSunday.getFullYear(), firstSunday.getMonth(), firstSunday.getDate())); //

      groupedProgVideo.forEach((it, idx) => {
        const itemRow = rowByItemIndex[idx]; // Data rows start at progVideoDataStartActualRow
        const sortedBursts = [...it.bursts].sort((a, b) => parseDateStringYYYYMMDD(a.startDate, "start date").getTime() - parseDateStringYYYYMMDD(b.startDate, "start date").getTime()); //
        
        sortedBursts.forEach(b => {
          const burstStart = parseDateStringYYYYMMDD(b.startDate, "start date"); //
          const burstEnd = parseDateStringYYYYMMDD(b.endDate, "end date"); //
          
          const startOffset = Math.round((burstStart.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          const endOffset = Math.round((burstEnd.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          
          const ganttStart = firstDateCol + startOffset; //
          const ganttEnd = firstDateCol + endOffset; //
          
          // Ensure the burst is within the drawable timeline and worksheet boundaries
          if (ganttStart <= ganttEnd && ganttStart >= firstDateCol && ganttEnd <= lastDateCol) { // Check ganttEnd against lastDateCol
            mergeBurstCells(itemRow, ganttStart, ganttEnd, b.deliverables, 'programmatic video');
          } else {
            // Optional: Log if a burst is outside the drawable timeline range for debugging
            // console.warn(`Search burst for item ${idx} (Market: ${it.market}, Creative: ${it.creative}) is outside the drawable timeline: Start ${b.startDate}, End ${b.endDate}. Calculated Gantt: ${ganttStart}-${ganttEnd}`);
          }
        });
      });


      currentRow = sectionEndRow + 1;
  }

  // --- Programmatic BVOD ---
  const groupedProgBVODRaw = mediaItems.progBvod || []; // Get raw items for Search
  const groupedProgBVOD: GroupedItem[] = groupLineItems(groupedProgBVODRaw, "Programmatic BVOD"); // Group them

  if (groupedProgBVOD.length > 0) { // Only proceed if there are search items to display
      const { rowByItemIndex, sectionEndRow } = drawSection('Programmatic BVOD', groupedProgBVOD, currentRow, 'Biddable'); // Draw the section
      
      const firstSundayUTC = new Date(Date.UTC(firstSunday.getFullYear(), firstSunday.getMonth(), firstSunday.getDate())); //

      groupedProgBVOD.forEach((it, idx) => {
        const itemRow = rowByItemIndex[idx]; // Data rows start at progBVODDataStartActualRow
        const sortedBursts = [...it.bursts].sort((a, b) => parseDateStringYYYYMMDD(a.startDate, "start date").getTime() - parseDateStringYYYYMMDD(b.startDate, "start date").getTime()); //
        
        sortedBursts.forEach(b => {
          const burstStart = parseDateStringYYYYMMDD(b.startDate, "start date"); //
          const burstEnd = parseDateStringYYYYMMDD(b.endDate, "end date"); //
          
          const startOffset = Math.round((burstStart.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          const endOffset = Math.round((burstEnd.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          
          const ganttStart = firstDateCol + startOffset; //
          const ganttEnd = firstDateCol + endOffset; //
          
          // Ensure the burst is within the drawable timeline and worksheet boundaries
          if (ganttStart <= ganttEnd && ganttStart >= firstDateCol && ganttEnd <= lastDateCol) { // Check ganttEnd against lastDateCol
            mergeBurstCells(itemRow, ganttStart, ganttEnd, b.deliverables, 'programmatic bvod');
          } else {
            // Optional: Log if a burst is outside the drawable timeline range for debugging
            // console.warn(`Search burst for item ${idx} (Market: ${it.market}, Creative: ${it.creative}) is outside the drawable timeline: Start ${b.startDate}, End ${b.endDate}. Calculated Gantt: ${ganttStart}-${ganttEnd}`);
          }
        });
      });


      currentRow = sectionEndRow + 1;
  }

  // --- Programmatic Audio ---
  const groupedProgAudioRaw = mediaItems.progAudio || []; // Get raw items for Search
  const groupedProgAudio: GroupedItem[] = groupLineItems(groupedProgAudioRaw, "Programmatic Audio"); // Group them

  if (groupedProgAudio.length > 0) { // Only proceed if there are search items to display
      const { rowByItemIndex, sectionEndRow } = drawSection('Programmatic Audio', groupedProgAudio, currentRow, 'Biddable'); // Draw the section
      
      const firstSundayUTC = new Date(Date.UTC(firstSunday.getFullYear(), firstSunday.getMonth(), firstSunday.getDate())); //

      groupedProgAudio.forEach((it, idx) => {
        const itemRow = rowByItemIndex[idx]; // Data rows start at progAudioDataStartActualRow
        const sortedBursts = [...it.bursts].sort((a, b) => parseDateStringYYYYMMDD(a.startDate, "start date").getTime() - parseDateStringYYYYMMDD(b.startDate, "start date").getTime()); //
        
        sortedBursts.forEach(b => {
          const burstStart = parseDateStringYYYYMMDD(b.startDate, "start date"); //
          const burstEnd = parseDateStringYYYYMMDD(b.endDate, "end date"); //
          
          const startOffset = Math.round((burstStart.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          const endOffset = Math.round((burstEnd.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          
          const ganttStart = firstDateCol + startOffset; //
          const ganttEnd = firstDateCol + endOffset; //
          
          // Ensure the burst is within the drawable timeline and worksheet boundaries
          if (ganttStart <= ganttEnd && ganttStart >= firstDateCol && ganttEnd <= lastDateCol) { // Check ganttEnd against lastDateCol
            mergeBurstCells(itemRow, ganttStart, ganttEnd, b.deliverables, 'programmatic audio');
          } else {
            // Optional: Log if a burst is outside the drawable timeline range for debugging
            // console.warn(`Search burst for item ${idx} (Market: ${it.market}, Creative: ${it.creative}) is outside the drawable timeline: Start ${b.startDate}, End ${b.endDate}. Calculated Gantt: ${ganttStart}-${ganttEnd}`);
          }
        });
      });


      currentRow = sectionEndRow + 1;
  }

  // --- Programmatic OOH ---
  const groupedProgOohRaw = mediaItems.progOoh || []; // Get raw items for Search
  const groupedProgOoh: GroupedItem[] = groupLineItems(groupedProgOohRaw, "Programmatic OOH"); // Group them

  if (groupedProgOoh.length > 0) { // Only proceed if there are search items to display
      const { rowByItemIndex, sectionEndRow } = drawSection('Programmatic OOH', groupedProgOoh, currentRow, 'Biddable'); // Draw the section
      
      const firstSundayUTC = new Date(Date.UTC(firstSunday.getFullYear(), firstSunday.getMonth(), firstSunday.getDate())); //

      groupedProgOoh.forEach((it, idx) => {
        const itemRow = rowByItemIndex[idx]; // Data rows start at progOohDataStartActualRow
        const sortedBursts = [...it.bursts].sort((a, b) => parseDateStringYYYYMMDD(a.startDate, "start date").getTime() - parseDateStringYYYYMMDD(b.startDate, "start date").getTime()); //
        
        sortedBursts.forEach(b => {
          const burstStart = parseDateStringYYYYMMDD(b.startDate, "start date"); //
          const burstEnd = parseDateStringYYYYMMDD(b.endDate, "end date"); //
          
          const startOffset = Math.round((burstStart.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          const endOffset = Math.round((burstEnd.getTime() - firstSundayUTC.getTime()) / msPerDay); //
          
          const ganttStart = firstDateCol + startOffset; //
          const ganttEnd = firstDateCol + endOffset; //
          
          // Ensure the burst is within the drawable timeline and worksheet boundaries
          if (ganttStart <= ganttEnd && ganttStart >= firstDateCol && ganttEnd <= lastDateCol) { // Check ganttEnd against lastDateCol
            mergeBurstCells(itemRow, ganttStart, ganttEnd, b.deliverables, 'programmatic ooh');
          } else {
            // Optional: Log if a burst is outside the drawable timeline range for debugging
            // console.warn(`Search burst for item ${idx} (Market: ${it.market}, Creative: ${it.creative}) is outside the drawable timeline: Start ${b.startDate}, End ${b.endDate}. Calculated Gantt: ${ganttStart}-${ganttEnd}`);
          }
        });
      });


      currentRow = sectionEndRow + 1;
  }

  // --- Integration ---
  const groupedIntegrationRaw = mediaItems.integration || [];
  const groupedIntegration: GroupedItem[] = groupLineItems(groupedIntegrationRaw, "Integration");

  if (groupedIntegration.length > 0) {
      const { rowByItemIndex, sectionEndRow } = drawSection('Integration', groupedIntegration, currentRow, 'Biddable');

      const firstSundayUTC = new Date(Date.UTC(firstSunday.getFullYear(), firstSunday.getMonth(), firstSunday.getDate()));

      groupedIntegration.forEach((it, idx) => {
        const itemRow = rowByItemIndex[idx];
        const sortedBursts = [...it.bursts].sort((a, b) => parseDateStringYYYYMMDD(a.startDate, "start date").getTime() - parseDateStringYYYYMMDD(b.startDate, "start date").getTime());

        sortedBursts.forEach(b => {
          const burstStart = parseDateStringYYYYMMDD(b.startDate, "start date");
          const burstEnd = parseDateStringYYYYMMDD(b.endDate, "end date");

          const startOffset = Math.round((burstStart.getTime() - firstSundayUTC.getTime()) / msPerDay);
          const endOffset = Math.round((burstEnd.getTime() - firstSundayUTC.getTime()) / msPerDay);

          const ganttStart = firstDateCol + startOffset;
          const ganttEnd = firstDateCol + endOffset;

          if (ganttStart <= ganttEnd && ganttStart >= firstDateCol && ganttEnd <= lastDateCol) {
            mergeBurstCells(itemRow, ganttStart, ganttEnd, b.deliverables, 'integration');
          }
        });
      });

      currentRow = sectionEndRow + 1;
  }

  // --- Influencers ---
  const groupedInfluencersRaw = mediaItems.influencers || [];
  const groupedInfluencers: GroupedItem[] = groupLineItems(groupedInfluencersRaw, "Influencers");

  if (groupedInfluencers.length > 0) {
      const { rowByItemIndex, sectionEndRow } = drawSection('Influencers', groupedInfluencers, currentRow, 'Biddable');

      const firstSundayUTC = new Date(Date.UTC(firstSunday.getFullYear(), firstSunday.getMonth(), firstSunday.getDate()));

      groupedInfluencers.forEach((it, idx) => {
        const itemRow = rowByItemIndex[idx];
        const sortedBursts = [...it.bursts].sort((a, b) => parseDateStringYYYYMMDD(a.startDate, "start date").getTime() - parseDateStringYYYYMMDD(b.startDate, "start date").getTime());

        sortedBursts.forEach(b => {
          const burstStart = parseDateStringYYYYMMDD(b.startDate, "start date");
          const burstEnd = parseDateStringYYYYMMDD(b.endDate, "end date");

          const startOffset = Math.round((burstStart.getTime() - firstSundayUTC.getTime()) / msPerDay);
          const endOffset = Math.round((burstEnd.getTime() - firstSundayUTC.getTime()) / msPerDay);

          const ganttStart = firstDateCol + startOffset;
          const ganttEnd = firstDateCol + endOffset;

          if (ganttStart <= ganttEnd && ganttStart >= firstDateCol && ganttEnd <= lastDateCol) {
            mergeBurstCells(itemRow, ganttStart, ganttEnd, b.deliverables, 'influencers');
          }
        });
      });

      currentRow = sectionEndRow + 1;
  }

  // --- Production ---
  const groupedProductionRaw = mediaItems.production || [];
  const groupedProduction: GroupedItem[] = groupLineItems(groupedProductionRaw, "Production");

  if (groupedProduction.length > 0) {
      const { rowByItemIndex, sectionEndRow } = drawSection('Production', groupedProduction, currentRow, 'Production');

      const firstSundayUTC = new Date(Date.UTC(firstSunday.getFullYear(), firstSunday.getMonth(), firstSunday.getDate()));

      groupedProduction.forEach((it, idx) => {
        const itemRow = rowByItemIndex[idx];
        const sortedBursts = [...it.bursts].sort((a, b) => parseDateStringYYYYMMDD(a.startDate, "start date").getTime() - parseDateStringYYYYMMDD(b.startDate, "start date").getTime());

        sortedBursts.forEach(b => {
          const burstStart = parseDateStringYYYYMMDD(b.startDate, "start date");
          const burstEnd = parseDateStringYYYYMMDD(b.endDate, "end date");

          const startOffset = Math.round((burstStart.getTime() - firstSundayUTC.getTime()) / msPerDay);
          const endOffset = Math.round((burstEnd.getTime() - firstSundayUTC.getTime()) / msPerDay);

          const ganttStart = firstDateCol + startOffset;
          const ganttEnd = firstDateCol + endOffset;

          if (ganttStart <= ganttEnd && ganttStart >= firstDateCol && ganttEnd <= lastDateCol) {
            mergeBurstCells(itemRow, ganttStart, ganttEnd, b.deliverables, 'production');
          }
        });
      });

      currentRow = sectionEndRow + 1;
  }

  // --- Grand Total Row by Month (before MBA table) ---
  if (monthRanges.length > 0 && Object.keys(monthlyByChannel).length > 0) {
    const headerLastColNum = Math.max(14, lastDateCol);

    const monthlyGrandTotals: Record<string, number> = {};
    for (const { monthYear } of monthRanges) {
      monthlyGrandTotals[monthYear] = Object.keys(monthlyByChannel).reduce((sum, key) => {
        return sum + (monthlyByChannel[key]?.[monthYear] ?? 0);
      }, 0);
    }

    const serviceFeeTotal = mbaData?.totals?.service_fee ?? 0;
    const adServingTotal = mbaData?.totals?.adserving ?? 0;
    const monthKeys = monthRanges.map((range) => range.monthYear);
    // Fee and ad serving month cells: the billing schedule's exact amounts when
    // the caller supplies them (DOC-1, published versions). Otherwise the
    // fallback: each line's delivery-month weights, else the plan-wide media
    // share, spread over the row total.
    const usableWeights = (weights: Record<string, number> | undefined) =>
      weights && monthKeys.some((key) => (weights[key] ?? 0) > 0) ? weights : monthlyGrandTotals;
    const hasAmounts = (amounts: Record<string, number> | undefined): amounts is Record<string, number> =>
      Boolean(amounts) && Object.values(amounts!).some((v) => v !== 0);
    const serviceRowMonths = (
      lineTotal: number,
      amounts: Record<string, number> | undefined,
      weights: Record<string, number> | undefined,
    ): Record<string, number> =>
      hasAmounts(amounts)
        ? placeMonthAmountsOnSheet({ amounts, monthKeys })
        : allocateLineAcrossMonths({ lineTotal, monthKeys, weights: usableWeights(weights) });
    const monthlyServiceFee = serviceRowMonths(
      serviceFeeTotal,
      options?.serviceMonthAmounts?.fee,
      options?.serviceMonthWeights?.fee,
    );
    const monthlyAdServing = serviceRowMonths(
      adServingTotal,
      options?.serviceMonthAmounts?.adServing,
      options?.serviceMonthWeights?.adServing,
    );

    const summaryRowFill: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB_SAND } };

    if (mbaTotalsLayout === 'standard' && serviceFeeTotal > 0) {
      for (let colNum = 2; colNum <= headerLastColNum; colNum++) {
        style(sheet.getCell(currentRow, colNum), { fill: summaryRowFill });
      }
      sheet.mergeCells(currentRow, 2, currentRow, 12);
      style(sheet.getCell(currentRow, 2), {
        value: 'Service Fee',
        bold: true,
        align: 'right',
        fill: summaryRowFill,
        fontColor: ARGB_INK
      });
      style(sheet.getCell(currentRow, 14), {
        value: serviceFeeTotal,
        bold: true,
        align: 'right',
        numFmt: '$#,##0.00',
        fill: summaryRowFill,
        fontColor: ARGB_INK
      });
      for (const { monthYear, startCol, endCol } of monthRanges) {
        const amount = monthlyServiceFee[monthYear] ?? 0;
        if (startCol < endCol) {
          try {
            sheet.mergeCells(currentRow, startCol, currentRow, endCol);
          } catch {
            // Cell may already be part of a merge
          }
        }
        const cell = sheet.getCell(currentRow, startCol);
        style(cell, {
          value: amount,
          fontSize: 14,
          bold: true,
          align: 'center',
          verticalAlign: 'middle',
          fill: summaryRowFill,
          fontColor: ARGB_INK,
          numFmt: '$#,##0.00'
        });
        cell.border = lightDashedBorder;
      }
      currentRow++;
    }

    if (mbaTotalsLayout === 'standard' && adServingTotal > 0) {
      for (let colNum = 2; colNum <= headerLastColNum; colNum++) {
        style(sheet.getCell(currentRow, colNum), { fill: summaryRowFill });
      }
      sheet.mergeCells(currentRow, 2, currentRow, 12);
      style(sheet.getCell(currentRow, 2), {
        value: 'Ad Serving & Tech',
        bold: true,
        align: 'right',
        fill: summaryRowFill,
        fontColor: ARGB_INK
      });
      style(sheet.getCell(currentRow, 14), {
        value: adServingTotal,
        bold: true,
        align: 'right',
        numFmt: '$#,##0.00',
        fill: summaryRowFill,
        fontColor: ARGB_INK
      });
      for (const { monthYear, startCol, endCol } of monthRanges) {
        const amount = monthlyAdServing[monthYear] ?? 0;
        if (startCol < endCol) {
          try {
            sheet.mergeCells(currentRow, startCol, currentRow, endCol);
          } catch {
            // Cell may already be part of a merge
          }
        }
        const cell = sheet.getCell(currentRow, startCol);
        style(cell, {
          value: amount,
          fontSize: 14,
          bold: true,
          align: 'center',
          verticalAlign: 'middle',
          fill: summaryRowFill,
          fontColor: ARGB_INK,
          numFmt: '$#,##0.00'
        });
        cell.border = lightDashedBorder;
      }
      currentRow++;
    }

    const totalFill: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB_LIME } };
    // Campaign Total (col N) = core nettExGst (caller-supplied post-R2 totals_ex_gst).
    // Do not re-sum gross_media + fee + adserving — that omitted production and drifted from the MBA block.
    const grandTotalColN = mbaData?.totals?.totals_ex_gst ?? 0;

    for (let colNum = 2; colNum <= headerLastColNum; colNum++) {
      style(sheet.getCell(currentRow, colNum), { fill: totalFill });
    }
    sheet.mergeCells(currentRow, 2, currentRow, 12);
    style(sheet.getCell(currentRow, 2), {
      value: 'Total',
      bold: true,
      align: 'right',
      fill: totalFill,
      fontColor: ARGB_INK
    });

    style(sheet.getCell(currentRow, 14), {
      value: grandTotalColN,
      bold: true,
      align: 'right',
      numFmt: '$#,##0.00',
      fill: totalFill,
      fontColor: ARGB_INK
    });

    for (const { monthYear, startCol, endCol } of monthRanges) {
      // Billing months include production (computeSchedule month total). Column N is
      // totals_ex_gst, which includes production, so the Total row months do too.
      // The Production section keeps its own monthly columns.
      const grossForMonth = Object.keys(monthlyByChannel).reduce((sum, key) => {
        if (key === "production") return sum;
        return sum + (monthlyByChannel[key]?.[monthYear] ?? 0);
      }, 0);
      const productionForMonth = monthlyByChannel["production"]?.[monthYear] ?? 0;
      const totalForMonth = mbaTotalsLayout === 'standard'
        ? dollarsFromPartCents([
            grossForMonth,
            productionForMonth,
            monthlyServiceFee[monthYear] ?? 0,
            monthlyAdServing[monthYear] ?? 0,
          ])
        : dollarsFromPartCents([grossForMonth, productionForMonth]);
      if (startCol < endCol) {
        try {
          sheet.mergeCells(currentRow, startCol, currentRow, endCol);
        } catch {
          // Cell may already be part of a merge
        }
      }
      const cell = sheet.getCell(currentRow, startCol);
      style(cell, {
        value: totalForMonth,
        fontSize: 14,
        bold: true,
        align: 'center',
        verticalAlign: 'middle',
        fill: totalFill,
        fontColor: ARGB_INK,
        numFmt: '$#,##0.00'
      });
      cell.border = lightDashedBorder;
    }
    currentRow++;
  }

  // --- MBA Details Section ---
  if (mbaData) {
    // Start directly with the MBA data (no heading)

    // Gross Media Breakdown
    const tableStartRow = currentRow;
    if (mbaData.gross_media && mbaData.gross_media.length > 0) {
      style(sheet.getCell(currentRow, 13), {
        value: 'Media Type',
        fontSize: 15,
        bold: true,
        align: 'left'
      });
      style(sheet.getCell(currentRow, 14), {
        value: 'Gross Amount',
        fontSize: 15,
        bold: true,
        align: 'right'
      });
      currentRow++;

      mbaData.gross_media.forEach(item => {
        style(sheet.getCell(currentRow, 13), {
          value: item.media_type,
          fontSize: 15,
          align: 'left'
        });
        style(sheet.getCell(currentRow, 14), {
          value: item.gross_amount,
          fontSize: 15,
          align: 'right',
          numFmt: '$#,##0.00'
        });
        currentRow++;
      });
      currentRow++; // Add space after media breakdown
    }

    // Totals Section
    if (mbaData.totals) {
      const totals = mbaData.totals;
      
      style(sheet.getCell(currentRow, 13), {
        value: 'Total Gross Media:',
        fontSize: 15,
        bold: true,
        align: 'left'
      });
      style(sheet.getCell(currentRow, 14), {
        value: totals.gross_media,
        fontSize: 15,
        align: 'right',
        numFmt: '$#,##0.00'
      });
      currentRow++;

      if (totals.excluded_from_mba_scope_note) {
        style(sheet.getCell(currentRow, 13), {
          value: totals.excluded_from_mba_scope_note,
          fontSize: 12,
          align: 'left'
        });
        currentRow++;
      }

      if (mbaTotalsLayout === 'standard') {
        style(sheet.getCell(currentRow, 13), {
          value: 'Service Fee:',
          fontSize: 15,
          bold: true,
          align: 'left'
        });
        style(sheet.getCell(currentRow, 14), {
          value: totals.service_fee,
          fontSize: 15,
          align: 'right',
          numFmt: '$#,##0.00'
        });
        currentRow++;
      }

      style(sheet.getCell(currentRow, 13), {
        value: 'Production:',
        fontSize: 15,
        bold: true,
        align: 'left'
      });
      style(sheet.getCell(currentRow, 14), {
        value: totals.production,
        fontSize: 15,
        align: 'right',
        numFmt: '$#,##0.00'
      });
      currentRow++;

      if (mbaTotalsLayout === 'standard') {
        style(sheet.getCell(currentRow, 13), {
          value: 'Adserving/Tech:',
          fontSize: 15,
          bold: true,
          align: 'left'
        });
        style(sheet.getCell(currentRow, 14), {
          value: totals.adserving,
          fontSize: 15,
          align: 'right',
          numFmt: '$#,##0.00'
        });
        currentRow++;
      }

      // Add separator line
      currentRow++;
      style(sheet.getCell(currentRow, 13), {
        value: 'Total Ex GST:',
        fontSize: 15,
        bold: true,
        align: 'left',
        fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB_SAND } }
      });
      style(sheet.getCell(currentRow, 14), {
        value: totals.totals_ex_gst,
        fontSize: 15,
        bold: true,
        align: 'right',
        numFmt: '$#,##0.00',
        fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB_SAND } }
      });
      currentRow++;

      style(sheet.getCell(currentRow, 13), {
        value: 'Total Inc GST:',
        fontSize: 15,
        bold: true,
        align: 'left',
        fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB_SAND } }
      });
      style(sheet.getCell(currentRow, 14), {
        value: totals.total_inc_gst,
        fontSize: 15,
        bold: true,
        align: 'right',
        numFmt: '$#,##0.00',
        fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB_SAND } }
      });
      const tableEndRow = currentRow;
      
      // Add solid borders around the entire table
      const tableStartCol = 13; // Column M
      const tableEndCol = 14; // Column N
      
      // Top border
      for (let cIdx = tableStartCol; cIdx <= tableEndCol; cIdx++) {
        const cell = sheet.getCell(tableStartRow, cIdx);
        cell.border = { ...cell.border, top: { style: 'thin', color: { argb: ARGB_INK } } };
      }
      
      // Bottom border
      for (let cIdx = tableStartCol; cIdx <= tableEndCol; cIdx++) {
        const cell = sheet.getCell(tableEndRow, cIdx);
        cell.border = { ...cell.border, bottom: { style: 'thin', color: { argb: ARGB_INK } } };
      }
      
      // Left border
      for (let rIdx = tableStartRow; rIdx <= tableEndRow; rIdx++) {
        const cell = sheet.getCell(rIdx, tableStartCol);
        cell.border = { ...cell.border, left: { style: 'thin', color: { argb: ARGB_INK } } };
      }
      
      // Right border
      for (let rIdx = tableStartRow; rIdx <= tableEndRow; rIdx++) {
        const cell = sheet.getCell(rIdx, tableEndCol);
        cell.border = { ...cell.border, right: { style: 'thin', color: { argb: ARGB_INK } } };
      }
    }
  }

  if (options?.draft) {
    applyDraftStampToWorksheet(sheet)
  }

  applyWorkbookPrintSetup(sheet, "1:8")

  // Both layouts carry Monthly by supplier and Insertions (Q353-355). Clients
  // never get them: exportSheetVisibility keeps both staff and supplier only.
  addAaWorkbookSheets(workbook, {
    monthKeys,
    monthlyByChannel,
    monthlyBySupplier,
    mediaItems,
    showClientPays: mbaTotalsLayout === "aa" && options?.aaShowClientPays === true,
  })
  if (options?.draft) {
    for (const name of ["Monthly by supplier", "Insertions"]) {
      const extra = workbook.getWorksheet(name)
      if (extra) applyDraftStampToWorksheet(extra)
    }
  }

  return workbook;
}

export function addKPISheet(
  workbook: ExcelJS.Workbook,
  kpiRows: KPISheetRow[],
  options?: { draft?: boolean; publishers?: readonly PublisherNameRef[] }
): void {
  if (!kpiRows || kpiRows.length === 0) return

  const ws = workbook.addWorksheet('Campaign KPIs')
  ws.views = [{ state: 'normal', showGridLines: false }]

  // Column widths: A=3, B=28, C=32, D=18, E=14, F=14, G=10, H=10,
  //                I=10, J=10, K=14, L=14, M=14
  const colWidths = [3, 28, 32, 18, 14, 14, 10, 10, 10, 10, 14, 14, 14]
  colWidths.forEach((w, i) => { ws.getColumn(i + 1).width = w })

  let r = 1

  // Title row
  ws.mergeCells(r, 1, r, 13)
  const titleCell = ws.getCell(r, 1)
  titleCell.value = 'Campaign KPIs'
  titleCell.font = { name: BRAND.font.excel, size: 20, bold: true }
  titleCell.alignment = { horizontal: 'left', vertical: 'middle' }
  ws.getRow(r).height = 30
  r++

  // Blank row
  r++

  // Group rows by mediaType preserving order of first appearance
  const groups = new Map<string, KPISheetRow[]>()
  for (const row of kpiRows) {
    if (!groups.has(row.mediaType)) groups.set(row.mediaType, [])
    groups.get(row.mediaType)!.push(row)
  }

  const COL_HEADERS = [
    '', 'Publisher', 'Creative / Targeting', 'Buy Type',
    'Spend', 'Deliverables', 'CTR', 'VTR', 'Conv Rate',
    'Frequency', 'Est. Clicks', 'Est. Views', 'Est. Reach',
  ]

  const numFmt = (cell: ExcelJS.Cell, fmt: string, value: number, bold = false) => {
    cell.value = value
    cell.numFmt = fmt
    cell.alignment = { horizontal: 'right', vertical: 'middle' }
    if (bold) cell.font = { name: BRAND.font.excel, size: 10, bold: true }
  }

  const writeMetric = (cell: ExcelJS.Cell, format: string, value: number | null) => {
    if (value === null) {
      cell.value = ""
    } else {
      numFmt(cell, format, value)
    }
  }

  const txt = (cell: ExcelJS.Cell, value: string, bold = false, color?: string) => {
    cell.value = value
    cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: false }
    cell.font = { name: BRAND.font.excel, size: 10, bold, color: color ? { argb: color } : undefined }
  }

  const fillCell = (cell: ExcelJS.Cell, argb: string) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb } }
  }

  for (const [mediaType, rows] of groups) {
    const label = KPI_MEDIA_LABELS[mediaType] ?? mediaType
    const familyHex = familyHexForKpiKey(mediaType)
    const color = hexToArgb(familyHex)
    const tint = ARGB_SAND

    // — Media type header row —
    ws.mergeCells(r, 1, r, 13)
    const hdrCell = ws.getCell(r, 1)
    txt(hdrCell, label, true, hexToArgb(readableTextOn(familyHex)))
    fillCell(hdrCell, color)
    ws.getRow(r).height = 18
    r++

    // — Column header row —
    COL_HEADERS.forEach((h, i) => {
      const cell = ws.getCell(r, i + 1)
      cell.value = h
      cell.font = { name: BRAND.font.excel, size: 9, bold: true, color: { argb: ARGB_INK } }
      cell.alignment = { horizontal: i >= 4 ? 'right' : 'left', vertical: 'middle' }
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB_SAND } }
    })
    ws.getRow(r).height = 14
    r++

    // — Data rows —
    rows.forEach((row, idx) => {
      const rowFill = idx % 2 === 0 ? ARGB_WHITE : ARGB_SAND
      for (let c = 1; c <= 13; c++) {
        fillCell(ws.getCell(r, c), rowFill)
        ws.getCell(r, c).font = { name: BRAND.font.excel, size: 10 }
      }
      txt(ws.getCell(r, 2), publisherDisplayName(row.publisher, options?.publishers))
      txt(ws.getCell(r, 3), row.label)
      txt(ws.getCell(r, 4), buyTypeCell({ buyType: row.buyType, clientPays: row.clientPays === true }))
      numFmt(ws.getCell(r, 5),  '$#,##0.00', row.spend)
      numFmt(ws.getCell(r, 6),  '#,##0',     row.deliverables)
      writeMetric(ws.getCell(r, 7),  '0.00%',     row.ctr)
      writeMetric(ws.getCell(r, 8),  '0.00%',     row.vtr)
      writeMetric(ws.getCell(r, 9),  '0.00%',     row.conversion_rate)
      writeMetric(ws.getCell(r, 10), '0.0',       row.frequency)
      writeMetric(ws.getCell(r, 11), '#,##0',     row.calculatedClicks)
      writeMetric(ws.getCell(r, 12), '#,##0',     row.calculatedViews)
      writeMetric(ws.getCell(r, 13), '#,##0',     row.calculatedReach)
      ws.getRow(r).height = 14
      r++
    })

    // — Channel subtotal row —
    const sumField = (f: keyof KPISheetRow) =>
      rows.reduce((s, rw) => s + ((rw[f] as number | null) ?? 0), 0)

    for (let c = 1; c <= 13; c++) fillCell(ws.getCell(r, c), tint)
    ws.mergeCells(r, 1, r, 4)
    txt(ws.getCell(r, 1), `Total ${label}`, true)
    fillCell(ws.getCell(r, 1), tint)
    numFmt(ws.getCell(r, 5),  '$#,##0.00', sumField('spend'),              true)
    numFmt(ws.getCell(r, 6),  '#,##0',     sumField('deliverables'),       true)
    // cols 7-10 (KPI benchmarks): leave blank for subtotal
    numFmt(ws.getCell(r, 11), '#,##0',     sumField('calculatedClicks'),   true)
    numFmt(ws.getCell(r, 12), '#,##0',     sumField('calculatedViews'),    true)
    numFmt(ws.getCell(r, 13), '#,##0',     sumField('calculatedReach'),    true)
    ws.getRow(r).height = 15
    r++

    // blank gap between groups
    r++
  }

  // — Grand total row —
  const allRows = kpiRows
  for (let c = 1; c <= 13; c++) fillCell(ws.getCell(r, c), ARGB_LIME)
  ws.mergeCells(r, 1, r, 4)
  txt(ws.getCell(r, 1), 'Grand Total', true)
  fillCell(ws.getCell(r, 1), ARGB_LIME)
  const grandSum = (f: keyof KPISheetRow) =>
    allRows.reduce((s, rw) => s + ((rw[f] as number | null) ?? 0), 0)
  numFmt(ws.getCell(r, 5),  '$#,##0.00', grandSum('spend'),              true)
  // Deliverables mix units (clicks, impressions, spots). Leave the total blank.
  numFmt(ws.getCell(r, 11), '#,##0',     grandSum('calculatedClicks'),   true)
  numFmt(ws.getCell(r, 12), '#,##0',     grandSum('calculatedViews'),    true)
  numFmt(ws.getCell(r, 13), '#,##0',     grandSum('calculatedReach'),    true)
  ws.getRow(r).height = 16

  if (options?.draft) {
    applyDraftStampToWorksheet(ws)
  }

  applyWorkbookPrintSetup(ws, "1:1")
}