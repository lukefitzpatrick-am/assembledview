"use client"

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
} from "react"
import { MemoExpertGridRow } from "@/components/media-containers/MemoExpertGridRow"
import {
  ExpertGridVirtualSpacerBody,
  useExpertGridRowVirtualizer,
} from "@/components/media-containers/useExpertGridRowVirtualizer"
import {
  EXPERT_GRID_BODY_ROW_HEIGHT_PX,
  EXPERT_GRID_ROW_OVERSCAN_DEFAULT,
  EXPERT_GRID_THEAD_HEIGHT_ESTIMATE_PX,
  assertExpertGridBodyRowHeightPx,
} from "@/lib/mediaplan/oohExpertVirtualization"
import { isExpertRowIncomplete, expertRowIncompleteReasons } from "@/lib/mediaplan/expertRowCompleteness"
import {
  buildMapsPreservingIdentity,
  finalizeRowsPreservingIdentity,
  mapRowAtIndex,
  normalizeRowsPreservingIdentity,
  updateRowAtIndex,
  type MapBuildCacheEntry,
  type NormalizeRowCacheEntry,
} from "@/lib/mediaplan/expertGridRowPerf"
import {
  differenceInCalendarDays,
  format,
  parse as parseDateFns,
  startOfDay,
} from "date-fns"
import {
  ChevronsLeftRight,
  ChevronsRightLeft,
  Copy,
  GitMerge,
  Grid3x3,
  Plus,
  Trash2,
  X,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Combobox, type ComboboxOption } from "@/components/media-containers/ExpertGridCombobox"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { EndDateOrderMessage } from "@/components/mediaplan/EndDateOrderMessage"
import { SingleDatePicker } from "@/components/ui/single-date-picker"
import { Label } from "@/components/ui/label"
import { useToast } from "@/components/ui/use-toast"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { fuzzyMatchNetwork, fuzzyMatchStation } from "@/lib/mediaplan/expertOohFuzzyMatch"
import {
  deleteExpertRow,
  duplicateExpertRow,
} from "@/lib/mediaplan/expertRowLifecycle"
import { reorderExpertRows, weekColStyle, mergedSpanWidthPx } from "@/lib/mediaplan/expertGridInteractions"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { ExpertGridBillingHeaderLabel } from "@/components/media-containers/ExpertGridBillingHeaderLabel"
import {
  EXPERT_REORDER_COL_WIDTH_PX,
  ExpertGridRowReorderCell,
  ExpertGridRowReorderHeaderCell,
} from "@/components/media-containers/ExpertGridRowReorderCell"
import {
  cumulativeLeftOffsets,
  expertGridDescriptorStickySpanWidthPx,
  expertGridRowZebraProps,
  expertGridStickyLeftWidthPx,
  expertGridStickyStyleBody,
  expertGridStickyStyleDescriptorTotalLabel,
  expertGridStickyStyleHeaderCorner,
  expertGridStickyStyleReorderBody,
  expertGridStickyStyleReorderHeader,
  expertGridStickyTd,
  expertGridStickyThCorner,
  expertGridStickyThWeek,
  expertGridStickyZeroWidthClass,
  EXPERT_GRID_ROW_CLASS,
  EXPERT_GRID_TABLE_CLASS,
  EXPERT_GRID_WEEK_BODY_Z,
} from "@/components/media-containers/expertGridSticky"
import { ExpertGridWeekResizeHandle } from "@/components/media-containers/ExpertGridWeekResizeHandle"
import { ExpertGridWeekCommencesBar } from "@/components/media-containers/ExpertGridWeekCommencesBar"
import { ExpertGridWeekContextMenu } from "@/components/media-containers/ExpertGridWeekContextMenu"
import { useExpertRowReorder } from "@/hooks/useExpertRowReorder"
import { useExpertWeekColumnWidths } from "@/hooks/useExpertWeekColumnWidths"
import type {
  ExpertWeeklyValues,
  OohExpertMergedWeekSpan,
} from "@/lib/mediaplan/expertModeWeeklySchedule"
import {
  anchorPasteColumnFromKey,
  clipboardMatrixFromDataTransfer,
  parseDatePasteValue,
  parseRatePasteValue,
  parseWeeklyPasteValue,
  readClipboardMatrixAsync,
  resolvePasteColumn,
  rowHasNumericWeekPasteCell,
  trimEmptyEdgeColumns,
} from "@/lib/mediaplan/expertGridPaste"
import {
  expertGridCellId,
  focusExpertGridCell,
  handleExpertGridInputKeyDown,
} from "@/lib/mediaplan/expertGridKeyboardNav"
import {
  applyExpertFillDown,
  applyExpertWeekSpanFill,
  type ExpertFillRange,
} from "@/lib/mediaplan/expertGridFill"
import {
  ExpertGridFillHandle,
  ExpertGridWeekSpanFillHandle,
} from "@/components/media-containers/ExpertGridFillHandle"
import {
  ExpertGridCompactRowLabelChrome,
  ExpertGridDescriptorPinButton,
} from "@/components/media-containers/ExpertGridDescriptorChrome"
import {
  expertRowBudget,
  expertRowNetMedia,
  expertRowNetMediaTooltip,
  expertRowQuantitySum,
} from "@/lib/mediaplan/expertRowCost"
import { campaignTotals, fromCents } from "@/lib/money"
import type {
  ExpertGridChannelConfig,
  ExpertScheduleRowCommon,
  ExpertGridSiteOption,
  ExpertGridStationOption,
  ExpertGridTitleOption,
  ExpertDescriptorColumn,
} from "@/lib/mediaplan/expertGridChannelConfig"
import {
  expertGridBodyDescriptorColumns,
  expertGridDescriptorKeys,
  expertGridDescriptorColWidths,
  expertGridDescriptorColWidthsForMode,
  expertGridDescriptorHeadLabels,
  expertGridDescriptorWidthKeys,
  getRowBoolean,
  getRowString,
  normalizeOptionPaste,
} from "@/lib/mediaplan/expertGridChannelConfig"
import {
  adjustScrollLeftForDescriptorWidthChange,
  applyDescriptorScrollEvent,
  descriptorErrorForcesExpand,
  descriptorPinStorageKey,
  nextDescriptorPin,
  parseDescriptorPin,
  resolveExpertGridDescriptorMode,
  serializeDescriptorPin,
  type ExpertGridDescriptorMode,
} from "@/lib/mediaplan/expertGridDescriptorMode"
import {
  buildWeeklyGanttColumnsFromCampaign,
  type WeeklyGanttWeekColumn,
  type WeekStartsOn,
} from "@/lib/utils/weeklyGanttColumns"
import { useWeekStartsOn } from "@/lib/mediaplan/useWeekStartsOn"
import { formatAUD } from "@/lib/format/money"
import {
  commitUnitRateInput,
  formatUnitRateCellValue,
} from "@/lib/mediaplan/expertGridUnitRateDisplay"
import { cn } from "@/lib/utils"
import {
  getMediaTypeThemeHex,
  mediaTypeTotalsRowStyle,
  rgbaFromHex,
} from "@/lib/mediaplan/mediaTypeAccents"
import {
  buildDayColumnsForWeek,
  collapseDailyToWeekly,
  expandWeekToDaily,
  resizeSpanWeeks,
  weekDayKeys,
  rebucketRowsForWeekStartsOn,
  spreadMergedSpanAcrossWeekColumns,
  weekHasDailyValues,
  weekIsUniform,
  type DayColumn,
  type ExpertDailyValues,
} from "@/lib/mediaplan/expertDayModel"
import {
  budgetCellDisplay,
  clearConflictingDayDetail,
  DAY_COL_WIDTH_PX,
  qtyFromBudgetInput,
  rowSupportsBudgetEntry,
  type GridEntryMode,
} from "@/lib/mediaplan/expertGridDayEntry"

import {
  WEEK_GRID_COL_OFFSET,
  WEEK_COL_WIDTH_PX as SEARCH_EXPERT_WEEK_COL_WIDTH_PX,
  WEEK_SCROLLER_EDGE as SEARCH_EXPERT_WEEK_SCROLLER_EDGE,
  WEEK_CELL_VISUAL_CLASSES as SEARCH_WEEK_CELL_VISUAL_CLASSES,
  expertGridParseNum as parseNum,
  weekKeysInSpanInclusive,
  findMergedSpanForWeek,
  weekCellIsPopulated,
  normalizeWeekValueForExpertGridBoundary,
  weeklyCellDisplayValue,
  sortWeekKeysByTimeline,
  weekKeysAreContiguous,
  selectionOverlapsMergedSpan,
  normalizeWeekRect as normalizeSearchWeekRect,
  weekCellInRect as searchWeekCellInRect,
  rectToMultiCellSelection,
  selectionBoundsFromWeeklyExportSelection,
  coerceWeeklySelectionBounds,
  enumerateWeeklyPasteTargets,
  prepareWeeklyPasteDataWithWeekAlignment,
  buildWeeklyPasteTargetsAnchorOnly,
  mapClipboardMatrixToWeeklyTargets,
  applyWeeklyPasteMatrixToSelection,
  copiedWeekSpansFromSelection,
  clipboardMatrixMatchesCopiedPayload,
  type CopiedWeekSpan,
  weekRangeOutlineFlags as tvWeekRangeOutlineFlags,
  weekOutlineEdgeClasses as tvWeekOutlineEdgeClasses,
  mergeReadyOutlineFlags as oohMergeReadyOutlineFlags,
  mergeReadyOutlineEdgeClasses as oohMergeReadyOutlineEdgeClasses,
  weekCellInMergePulseHighlight as tvWeekCellInMergePulseHighlight,
  mergeKeysFromRect as oohMergeKeysFromRect,
  normalizeWeekMergeSelection as normalizeSearchWeekMergeSelection,
  weekPlainClickPreservesWeekAreaSelection,
  canOpenWeekCellContextMenu,
  resolveWeekCellContextMenuTarget,
  asyncClipboardReadAvailable,
  WEEK_CELL_CONTEXT_MENU_PASTE_UNAVAILABLE_REASON,
  WEEK_CELL_CONTEXT_MENU_NO_SELECTION_REASON,
  requireWeeklyMenuSelection,
  weekShiftClickSelection,
  deriveMergeEligibility as deriveSearchMergeEligibility,
  weekCellExportText,
  mergedWeekSpansAfterCutRect,
  clearSpanDateOverridesOnWeekRangeChange,
  resolveWeeklyExportSelection,
  weeklySelectionStealsDelete,
  buildWeeklyExportTsv,
  applyWeeklyCutToRows,
  type ExpertWeekRectSelection,
  type ExpertMultiCellSelection,
  type WeeklyExportSelection,
  type WeekMergeSelectionNormalized,
  type ExpertGridRowWithWeekly,
} from "@/lib/mediaplan/expertGridShared"
import {
  deltaDaysFromPx,
  resizeSpanEdgeByDays,
  setExpertRowEdgeDate,
  spanEdgeDayDeltaBounds,
  spanEdgeYmd,
  spanPartialCoveragePlan,
  type SpanEdgeResizeMode,
} from "@/lib/mediaplan/expertSpanDates"

type SearchWeekRectSelection = ExpertWeekRectSelection
type SearchMultiCellSelection = ExpertMultiCellSelection
type SearchWeekMergeSelectionNormalized = WeekMergeSelectionNormalized

const DEBUG_SEARCH_MERGE = false

/**
 * F-28 Phase 2 — row virtualization (shared helper from OOH). Fixed row height
 * matches {@link EXPERT_GRID_BODY_ROW_HEIGHT_PX}; no measureElement.
 */
const SEARCH_EXPERT_ROW_VIRTUALIZATION = true
const SEARCH_EXPERT_ROW_OVERSCAN = EXPERT_GRID_ROW_OVERSCAN_DEFAULT

/**
 * Parse clipboard text that may contain tab-separated values (Excel/Sheets)
 * into a row/column matrix.
 */
function parseClipboardToMatrix(text: string): string[][] {
  if (!text || text.trim() === "") return []
  return text
    .split(/\r?\n/)
    .filter((row) => row.length > 0)
    .map((row) => row.split("\t"))
}

type SearchCopiedCells = {
  data: (string | number)[][]
  sourceRows: number
  sourceCols: number
  selection: SearchMultiCellSelection
  spans: CopiedWeekSpan[]
}

function buildSearchCopiedCells(
  sel: WeeklyExportSelection,
  rows: readonly ExpertGridRowWithWeekly[],
  weekKeys: readonly string[],
  text: string
): SearchCopiedCells | null {
  const selection = selectionBoundsFromWeeklyExportSelection(sel, weekKeys)
  if (!selection) return null
  const matrix = text.split("\n").map((line) => line.split("\t"))
  return {
    data: matrix,
    sourceRows: selection.endRow - selection.startRow + 1,
    sourceCols: selection.endCol - selection.startCol + 1,
    selection,
    spans: copiedWeekSpansFromSelection(sel, rows, weekKeys),
  }
}

function normalizeSearchPlatformPaste(
  raw: string,
  platformNames: string[]
): string {
  const v = raw.trim()
  if (!v) return ""
  const exact = platformNames.find((n) => n.toLowerCase() === v.toLowerCase())
  if (exact) return exact
  const fz = fuzzyMatchNetwork(v, platformNames)
  return fz?.matched ?? v
}

/** Site and title match key: trimmed, lower case, spaces collapsed (also the card site list). */
export function normalizeKey(input: unknown): string {
  return String(input ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
}

function normalizeNamePaste(raw: string, names: string[]): string {
  const v = raw.trim()
  if (!v) return ""
  const exact = names.find((n) => n.toLowerCase() === v.toLowerCase())
  if (exact) return exact
  const fz = fuzzyMatchStation(v, names)
  return fz?.matched ?? v
}

function findDescriptorColumn(
  config: ExpertGridChannelConfig<ExpertScheduleRowCommon>,
  key: string
): ExpertDescriptorColumn | undefined {
  return [...config.descriptorCore, ...config.descriptorTail].find(
    (c) => c.key === key
  )
}

function dependentClearsOnPublisherChange(
  config: ExpertGridChannelConfig<ExpertScheduleRowCommon>
): Record<string, string> {
  const patch: Record<string, string> = {}
  for (const col of [...config.descriptorCore, ...config.descriptorTail]) {
    if (col.kind === "combobox-sites" || col.kind === "combobox-titles") {
      patch[col.key] = ""
    }
  }
  return patch
}

function parseRowYmd(ymd: string): Date | null {
  if (!ymd?.trim()) return null
  const d = startOfDay(new Date(`${ymd.trim()}T12:00:00`))
  return Number.isNaN(d.getTime()) ? null : d
}


export interface ExpertGridProps<TRow extends ExpertScheduleRowCommon = ExpertScheduleRowCommon> {
  config: ExpertGridChannelConfig<TRow>
  campaignStartDate: Date
  campaignEndDate: Date
  feePercent: number
  /** Controlled row data; parent should initialize from standard line items when entering expert mode. */
  rows: TRow[]
  onRowsChange: (rows: TRow[]) => void
  /** Publisher names for publisher combobox + fuzzy matching */
  publishers?: { publisher_name: string }[]
  /** Site options (platform + site) for combobox-sites columns */
  sites?: ExpertGridSiteOption[]
  /** Station options for combobox-stations columns */
  stations?: ExpertGridStationOption[]
  /** Title options (network + title) for combobox-titles columns */
  titles?: ExpertGridTitleOption[]
  /**
   * Runtime combobox options keyed by descriptor column key
   * (for `combobox-dynamic` columns, e.g. Production Type).
   */
  extraComboboxOptions?: Partial<Record<string, ComboboxOption[]>>
  onReorder?: () => void
  /**
   * Controlled week-start (0=Sun … 6=Sat). When omitted, ExpertGrid reads
   * the shared `av:week-starts-on` store (default Sunday). Parents that Apply
   * must pass this (and `onWeekStartsOnChange`) so Apply columns match grid
   * week keys. Not persisted to the database.
   */
  weekStartsOn?: WeekStartsOn
  onWeekStartsOnChange?: (v: WeekStartsOn) => void
}


type SearchExpertFocusedCell = { rowIndex: number; columnKey: string }

type WeekCellContextMenuState = {
  x: number
  y: number
  returnFocusTo: HTMLElement
  selection: WeeklyExportSelection | null
  focusedCell: SearchExpertFocusedCell | null
  weekRectSelection: SearchWeekRectSelection | null
  weekMultiSelect: { rowIndex: number; keys: string[] } | null
  weekStripSelection: { rowIndex: number } | null
}

type WeekPasteSourceOverride = {
  focusedCell: SearchExpertFocusedCell
  weekRectSelection: SearchWeekRectSelection | null
  weekStripSelection: { rowIndex: number } | null
  weekMultiSelect: { rowIndex: number; keys: string[] } | null
}
type WeekDragSource =
  | {
      type: "single"
      rowIndex: number
      weekKey: string
      value: number | ""
    }
  | {
      type: "merged"
      rowIndex: number
      weekKey: string
      spanId: string
      startWeekKey: string
      endWeekKey: string
      spanLength: number
      totalQty: number
    }

type FuzzyMatchField = string

interface PendingFuzzyMatch {
  rowIndex: number
  field: FuzzyMatchField
  value: string
  matched: string
}

type SearchRowMergeSpanMeta = Readonly<{
  id: string
  startWeekKey: string
  endWeekKey: string
  totalQty: number
  spanLength: number
  weekKeysIncluded: readonly string[]
}>

type SearchRowMergeMap = Readonly<{
  anchorByWeekKey: Readonly<Record<string, string>>
  interiorByWeekKey: Readonly<Record<string, string>>
  spanById: Readonly<Record<string, OohExpertMergedWeekSpan>>
  spanMetaByAnchorWeekKey: Readonly<Record<string, SearchRowMergeSpanMeta>>
}>

export function ExpertGrid<TRow extends ExpertScheduleRowCommon>({
  config,
  campaignStartDate,
  campaignEndDate,
  feePercent,
  rows,
  onRowsChange,
  publishers = [],
  sites = [],
  stations = [],
  titles = [],
  extraComboboxOptions,
  onReorder,
  weekStartsOn: weekStartsOnProp,
  onWeekStartsOnChange,
}: ExpertGridProps<TRow>) {
  const MEDIA_ACCENT_HEX = getMediaTypeThemeHex(config.mediaTypeKey)
  const bodyRowHeightPx =
    config.bodyRowHeightPx ?? EXPERT_GRID_BODY_ROW_HEIGHT_PX
  const searchExpertHeaderCellBgStyle = {
    backgroundColor: rgbaFromHex(MEDIA_ACCENT_HEX, 0.08),
  }
  const searchExpertTotalsRowBgStyle = {
    backgroundColor: rgbaFromHex(MEDIA_ACCENT_HEX, 0.06),
  }

  const { toast } = useToast()
  const domGridId = useId().replace(/:/g, "")
  const [focusedCell, setFocusedCell] = useState<SearchExpertFocusedCell | null>(
    null
  )
  const focusedCellRef = useRef<SearchExpertFocusedCell | null>(null)
  focusedCellRef.current = focusedCell

  const [rowCountInput, setRowCountInput] = useState<string>("1")
  const [showBillingCols, setShowBillingCols] = useState(false)
  const [descriptorScrollMode, setDescriptorScrollMode] =
    useState<ExpertGridDescriptorMode>("expanded")
  const [descriptorFocusWithin, setDescriptorFocusWithin] = useState(false)
  const [descriptorPinned, setDescriptorPinned] = useState<boolean | null>(null)
  const [pendingFuzzyMatch, setPendingFuzzyMatch] =
    useState<PendingFuzzyMatch | null>(null)
  const fuzzyMatchAutoApplyRef = useRef(false)
  const fuzzyCorrectionMapRef = useRef<Record<string, string>>({})
  const platformNames = useMemo(
    () => Array.from(new Set(publishers.map((p) => p.publisher_name).filter(Boolean))),
    [publishers]
  )

  const [storedWeekStartsOn, setStoredWeekStartsOn] = useWeekStartsOn()
  const weekStartsOn = weekStartsOnProp ?? storedWeekStartsOn
  const weekColumns = useMemo(
    () =>
      buildWeeklyGanttColumnsFromCampaign(
        campaignStartDate,
        campaignEndDate,
        weekStartsOn
      ),
    [campaignStartDate, campaignEndDate, weekStartsOn]
  )
  const weekKeys = useMemo(() => weekColumns.map((c) => c.weekKey), [weekColumns])
  /** Campaign-clamped day keys per week column (for day-level detail). */
  const dayKeysByWeekKey = useMemo<Record<string, readonly string[]>>(() => {
    const out: Record<string, readonly string[]> = {}
    for (const col of weekColumns) {
      out[col.weekKey] = weekDayKeys(col, campaignStartDate, campaignEndDate)
    }
    return out
  }, [weekColumns, campaignStartDate, campaignEndDate])
  /** Full day-column descriptors per week (labels + dates for expanded render). */
  const dayColumnsByWeekKey = useMemo<Record<string, readonly DayColumn[]>>(() => {
    const out: Record<string, readonly DayColumn[]> = {}
    for (const col of weekColumns) {
      out[col.weekKey] = buildDayColumnsForWeek(
        col,
        campaignStartDate,
        campaignEndDate
      )
    }
    return out
  }, [weekColumns, campaignStartDate, campaignEndDate])
  /** Session-only view state: weeks currently expanded into day sub-columns. */
  const [expandedWeekKeys, setExpandedWeekKeys] = useState<Set<string>>(
    () => new Set()
  )
  /**
   * Session-only entry mode. Cells always STORE deliverables; budget mode
   * converts typed $ to qty via the row's unit rate and displays derived cost.
   */
  const [entryMode, setEntryMode] = useState<GridEntryMode>("deliverables")
  /** Raw text buffer for the budget-mode cell being typed in (decimal-friendly). */
  const [budgetDraft, setBudgetDraft] = useState<{
    rowIndex: number
    cellKey: string
    text: string
  } | null>(null)
  /** Raw text while the Unit Rate cell is focused — never formatRate mid-keystroke. */
  const [unitRateDraft, setUnitRateDraft] = useState<{
    rowIndex: number
    text: string
  } | null>(null)

  const [weekStripSelection, setWeekStripSelection] = useState<{
    rowIndex: number
  } | null>(null)
  const [weekMultiSelect, setWeekMultiSelect] = useState<{
    rowIndex: number
    keys: string[]
  } | null>(null)
  const [weekRectSelection, setWeekRectSelection] =
    useState<SearchWeekRectSelection | null>(null)
  // Multi-cell selection state for copy/paste operations.
  const [multiCellSelection, setMultiCellSelection] =
    useState<SearchMultiCellSelection | null>(null)
  const [isSelecting, setIsSelecting] = useState(false)
  const [copiedCells, setCopiedCells] = useState<SearchCopiedCells | null>(null)
  const copiedCellsRef = useRef(copiedCells)
  copiedCellsRef.current = copiedCells
  const [pendingMergeSelection, setPendingMergeSelection] = useState<{
    rowIndex: number
    keys: string[]
    anchorWeekKey: string
  } | null>(null)
  const [weekDragSource, setWeekDragSource] = useState<WeekDragSource | null>(
    null
  )
  const [weekDragOver, setWeekDragOver] = useState<{
    rowIndex: number
    weekKey: string
    valid: boolean
  } | null>(null)
  const [weekContextMenu, setWeekContextMenu] =
    useState<WeekCellContextMenuState | null>(null)
  const fillHandleDraggingRef = useRef(false)
  const weekAreaDragRef = useRef<{
    rowIndex: number
    weekKey: string
  } | null>(null)
  /** Latest rect set during a pointer-drag across week cells (for post-drag click handling). */
  const lastDragRectDuringGestureRef = useRef<SearchWeekRectSelection | null>(null)
  /**
   * After a multi-cell drag ends, the next click inside this rect only finalizes focus/anchor;
   * clicks outside clear this ref so a new selection can apply immediately.
   */
  const postDragWeekClickRectRef = useRef<SearchWeekRectSelection | null>(null)
  const weekRectSelectionRef = useRef<SearchWeekRectSelection | null>(null)
  weekRectSelectionRef.current = weekRectSelection
  const weekStripSelectionRef = useRef(weekStripSelection)
  weekStripSelectionRef.current = weekStripSelection
  const lastPendingMergeSelectionLogRef = useRef<string>("")
  const mergedAnchorInputRefs = useRef<Record<string, HTMLInputElement | null>>({})
  const lastWeekAnchorRef = useRef<{ rowIndex: number; weekKey: string } | null>(
    null
  )
  /** When true, paste capture skips applying (keyboard path uses async clipboard read). */
  const suppressNextPasteApplyRef = useRef(false)

  /** Full merged span band on a row (anchor + interiors) after interior click → anchor focus. */
  const [mergeSpanHighlightPulse, setMergeSpanHighlightPulse] = useState<{
    rowIndex: number
    startWeekKey: string
    endWeekKey: string
  } | null>(null)
  const mergePulseTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    setMultiCellSelection(rectToMultiCellSelection(weekRectSelection, weekKeys))
  }, [weekRectSelection, weekKeys])

  useEffect(() => {
    return () => {
      if (mergePulseTimeoutRef.current) {
        clearTimeout(mergePulseTimeoutRef.current)
      }
    }
  }, [])

  const flashMergedSpanHighlight = useCallback(
    (rowIndex: number, startWeekKey: string, endWeekKey: string) => {
      if (mergePulseTimeoutRef.current) {
        clearTimeout(mergePulseTimeoutRef.current)
      }
      setMergeSpanHighlightPulse({ rowIndex, startWeekKey, endWeekKey })
      mergePulseTimeoutRef.current = setTimeout(() => {
        setMergeSpanHighlightPulse(null)
        mergePulseTimeoutRef.current = null
      }, 1300)
    },
    []
  )

  const searchDescriptorKeys = useMemo(
    () =>
      expertGridDescriptorKeys(config, showBillingCols),
    [config, showBillingCols]
  )

  const bodyDescriptorColumns = useMemo(
    () => expertGridBodyDescriptorColumns(config, showBillingCols),
    [config, showBillingCols]
  )

  const expandedDescriptorColWidths = useMemo(
    () => expertGridDescriptorColWidths(config, showBillingCols),
    [config, showBillingCols]
  )
  const compactDescriptorColWidths = useMemo(
    () =>
      expertGridDescriptorColWidthsForMode(config, showBillingCols, "compact"),
    [config, showBillingCols]
  )
  const descriptorWidthKeys = useMemo(
    () => expertGridDescriptorWidthKeys(config, showBillingCols),
    [config, showBillingCols]
  )

  const bidStrategyOptions = useMemo(
    () =>
      config.descriptorCore.find((c) => c.key === "bidStrategy")?.options ?? [],
    [config]
  )
  const buyTypeOptions = useMemo(
    () =>
      config.descriptorCore.find((c) => c.key === "buyType")?.options ?? [],
    [config]
  )

  const platformComboboxOptions: ComboboxOption[] = useMemo(
    () => platformNames.map((name) => ({ value: name, label: name })),
    [platformNames]
  )

  const siteNames = useMemo(
    () =>
      Array.from(
        new Set(
          sites
            .map((s) => s.site?.trim())
            .filter((name): name is string => Boolean(name))
        )
      ),
    [sites]
  )

  const stationNames = useMemo(
    () =>
      Array.from(
        new Set(
          stations
            .map((s) => s.station?.trim())
            .filter((name): name is string => Boolean(name))
        )
      ),
    [stations]
  )

  const titleNames = useMemo(
    () => Array.from(new Set(titles.map((t) => t.title).filter(Boolean))),
    [titles]
  )

  const stationComboboxOptions: ComboboxOption[] = useMemo(
    () => stationNames.map((name) => ({ value: name, label: name })),
    [stationNames]
  )

  const publisherDependentClears = useMemo(
    () => dependentClearsOnPublisherChange(config),
    [config]
  )

  const siteComboboxOptionsForRow = useCallback(
    (row: TRow): ComboboxOption[] => {
      const pub = getRowString(row, config.publisherField)
      const pubKey = normalizeKey(pub)
      const filtered = pubKey
        ? sites.filter((s) => normalizeKey(s.platform) === pubKey)
        : sites
      const names = Array.from(
        new Set(
          filtered
            .map((s) => s.site?.trim())
            .filter((name): name is string => Boolean(name))
        )
      )
      return names.map((name) => ({ value: name, label: name }))
    },
    [sites, config.publisherField]
  )

  const titleComboboxOptionsForRow = useCallback(
    (row: TRow): ComboboxOption[] => {
      const network = getRowString(row, "network")
      const netKey = normalizeKey(network)
      const filtered = netKey
        ? titles.filter((t) => normalizeKey(t.network) === netKey)
        : titles
      const names = Array.from(
        new Set(filtered.map((t) => t.title).filter(Boolean))
      )
      return names.map((name) => ({ value: name, label: name }))
    },
    [titles]
  )

  const normalizeRowCacheRef = useRef(
    new Map<string, NormalizeRowCacheEntry<TRow>>()
  )
  const normalizedRows = useMemo(() => {
    const { rows: next, cache } = normalizeRowsPreservingIdentity(
      rows,
      weekKeys,
      (r, keys) => {
        const nextWeekly: ExpertWeeklyValues = {} as ExpertWeeklyValues
        for (const k of keys) {
          const v = r.weeklyValues[k]
          // Expert UX: backend/default zeroes for untouched weeks should render blank.
          nextWeekly[k] = normalizeWeekValueForExpertGridBoundary(v)
        }
        return {
          ...r,
          weeklyValues: nextWeekly,
          mergedWeekSpans: Array.isArray(r.mergedWeekSpans)
            ? r.mergedWeekSpans
            : [],
        }
      },
      normalizeRowCacheRef.current
    )
    normalizeRowCacheRef.current = cache
    return next
  }, [rows, weekKeys])

  const rowMergeMapCacheRef = useRef(
    new Map<
      string,
      MapBuildCacheEntry<
        TRow["mergedWeekSpans"],
        SearchRowMergeMap
      >
    >()
  )
  const rowMergeMaps = useMemo<readonly SearchRowMergeMap[]>(() => {
    const { maps, cache } = buildMapsPreservingIdentity(
      normalizedRows,
      weekKeys,
      (row) => row.mergedWeekSpans,
      (row) => {
        const anchorByWeekKey: Record<string, string> = {}
        const interiorByWeekKey: Record<string, string> = {}
        const spanById: Record<string, OohExpertMergedWeekSpan> = {}
        const spanMetaByAnchorWeekKey: Record<string, SearchRowMergeSpanMeta> = {}
        const occupiedWeekKeys = new Set<string>()
        // A row can contain multiple non-overlapping merged groups with gaps.
        // Each accepted span contributes its own anchor/interior occupancy maps.
        for (const span of row.mergedWeekSpans ?? []) {
          if (spanById[span.id]) {
            continue
          }
          const keysRaw = weekKeysInSpanInclusive(
            weekKeys,
            span.startWeekKey,
            span.endWeekKey
          )
          const keys = keysRaw.filter((k) => weekKeys.includes(k))
          if (keys.length === 0) continue
          // Prefer first valid span: later overlapping/conflicting spans are ignored.
          if (keys.some((k) => occupiedWeekKeys.has(k))) {
            continue
          }
          const anchorWeekKey = keys[0]!
          anchorByWeekKey[anchorWeekKey] = span.id
          for (let i = 1; i < keys.length; i += 1) {
            interiorByWeekKey[keys[i]!] = span.id
          }
          for (const key of keys) occupiedWeekKeys.add(key)
          spanById[span.id] = span
          spanMetaByAnchorWeekKey[anchorWeekKey] = Object.freeze({
            id: span.id,
            startWeekKey: span.startWeekKey,
            endWeekKey: span.endWeekKey,
            totalQty: span.totalQty,
            spanLength: keys.length,
            weekKeysIncluded: Object.freeze([...keys]),
          })
        }
        return Object.freeze({
          anchorByWeekKey: Object.freeze(anchorByWeekKey),
          interiorByWeekKey: Object.freeze(interiorByWeekKey),
          spanById: Object.freeze(spanById),
          spanMetaByAnchorWeekKey: Object.freeze(spanMetaByAnchorWeekKey),
        })
      },
      rowMergeMapCacheRef.current
    )
    rowMergeMapCacheRef.current = cache
    return maps
  }, [normalizedRows, weekKeys])

  useEffect(() => {
    if (!DEBUG_SEARCH_MERGE) return
    const nextSig = pendingMergeSelection
      ? `${pendingMergeSelection.rowIndex}:${pendingMergeSelection.keys.join(",")}:${pendingMergeSelection.anchorWeekKey}`
      : "null"
    if (lastPendingMergeSelectionLogRef.current === nextSig) return
    lastPendingMergeSelectionLogRef.current = nextSig
  }, [pendingMergeSelection])

  const normalizedRowsRef = useRef(normalizedRows)
  normalizedRowsRef.current = normalizedRows
  const weekMultiSelectRef = useRef(weekMultiSelect)
  weekMultiSelectRef.current = weekMultiSelect

  const descriptorErrorWithin = useMemo(() => {
    if (!focusedCell) return false
    const compactIdx = descriptorWidthKeys.indexOf(focusedCell.columnKey)
    if (compactIdx < 0) return false
    if ((compactDescriptorColWidths[compactIdx] ?? 0) > 0) return false
    const row = normalizedRows[focusedCell.rowIndex]
    if (!row) return false
    return descriptorErrorForcesExpand(
      compactDescriptorColWidths,
      descriptorWidthKeys,
      expertRowIncompleteReasons(row)
    )
  }, [
    compactDescriptorColWidths,
    descriptorWidthKeys,
    focusedCell,
    normalizedRows,
  ])

  const descriptorMode = resolveExpertGridDescriptorMode({
    focusWithin: descriptorFocusWithin,
    errorWithin: descriptorErrorWithin,
    pinned: descriptorPinned,
    auto: descriptorScrollMode,
  })

  const descriptorColWidths =
    descriptorMode === "compact"
      ? compactDescriptorColWidths
      : expandedDescriptorColWidths

  const leftOffsets = useMemo(
    () => cumulativeLeftOffsets(descriptorColWidths),
    [descriptorColWidths]
  )

  /** Totals-label width: same keys as colSpan, not trailing. */
  const descriptorStickySpanWidthPx = useMemo(
    () =>
      expertGridDescriptorStickySpanWidthPx(
        descriptorColWidths,
        searchDescriptorKeys.length
      ),
    [descriptorColWidths, searchDescriptorKeys.length]
  )

  const stickyStyleBodyDescriptorTotalLabel = useMemo(() => {
    const style = expertGridStickyStyleDescriptorTotalLabel(
      descriptorStickySpanWidthPx
    )
    if (process.env.NODE_ENV !== "production") {
      const spanned = searchDescriptorKeys.reduce(
        (s, _k, i) => s + (descriptorColWidths[i] ?? 0),
        0
      )
      if (descriptorStickySpanWidthPx !== spanned) {
        console.error(
          "[expert-grid] totals-label width",
          descriptorStickySpanWidthPx,
          "!== spanned column sum",
          spanned
        )
      }
    }
    return style
  }, [
    descriptorColWidths,
    descriptorStickySpanWidthPx,
    searchDescriptorKeys,
  ])

  const pushRows = useCallback(
    (next: TRow[]) => {
      const withDates = finalizeRowsPreservingIdentity(next, (r) => {
        // Week-level writes win over day detail (single invariant chokepoint).
        const cleared = clearConflictingDayDetail(r, dayKeysByWeekKey, weekKeys)
        const dates = config.deriveScheduleYmdFromRow(
          cleared,
          weekColumns,
          campaignStartDate,
          campaignEndDate,
          dayKeysByWeekKey
        )
        if (
          cleared === r &&
          dates.startDate === r.startDate &&
          dates.endDate === r.endDate
        ) {
          return r
        }
        if (
          dates.startDate === cleared.startDate &&
          dates.endDate === cleared.endDate
        ) {
          return cleared
        }
        return { ...cleared, ...dates }
      })
      onRowsChange(withDates)
    },
    [
      config,
      onRowsChange,
      weekColumns,
      campaignStartDate,
      campaignEndDate,
      dayKeysByWeekKey,
      weekKeys,
    ]
  )

  const pendingWeekRebucketRef = useRef<typeof normalizedRowsRef.current | null>(
    null
  )
  const handleWeekStartsOnChange = useCallback(
    (next: WeekStartsOn) => {
      if (next === weekStartsOn) return
      const oldColumns = weekColumns
      const newColumns = buildWeeklyGanttColumnsFromCampaign(
        campaignStartDate,
        campaignEndDate,
        next
      )
      pendingWeekRebucketRef.current = rebucketRowsForWeekStartsOn(
        normalizedRowsRef.current,
        oldColumns,
        newColumns,
        campaignStartDate,
        campaignEndDate
      )
      setExpandedWeekKeys(new Set())
      if (weekStartsOnProp === undefined) {
        setStoredWeekStartsOn(next)
      }
      onWeekStartsOnChange?.(next)
    },
    [
      weekStartsOn,
      weekStartsOnProp,
      onWeekStartsOnChange,
      setStoredWeekStartsOn,
      weekColumns,
      campaignStartDate,
      campaignEndDate,
    ]
  )
  useEffect(() => {
    const pending = pendingWeekRebucketRef.current
    if (!pending) return
    pendingWeekRebucketRef.current = null
    pushRows(pending)
  }, [weekStartsOn, pushRows])

  const handleRowEdgeDatePick = useCallback(
    (rowIndex: number, edge: "start" | "end", picked: Date | undefined) => {
      if (!picked) return
      const ymd = format(startOfDay(picked), "yyyy-MM-dd")
      const row = normalizedRowsRef.current[rowIndex]
      if (!row) return
      const result = setExpertRowEdgeDate(
        row,
        edge,
        ymd,
        weekColumns,
        campaignStartDate,
        campaignEndDate,
        dayKeysByWeekKey
      )
      if ("error" in result) {
        toast({
          variant: "destructive",
          title: "Cannot update date",
          description: result.error,
        })
        return
      }
      const next = mapRowAtIndex(normalizedRowsRef.current, rowIndex, (r) => ({
        ...r,
        weeklyValues: { ...result.weeklyValues },
        dailyValues: result.dailyValues,
        mergedWeekSpans: result.mergedWeekSpans
          ? [...result.mergedWeekSpans]
          : r.mergedWeekSpans,
      }))
      if (next) pushRows(next)
    },
    [
      campaignEndDate,
      campaignStartDate,
      dayKeysByWeekKey,
      pushRows,
      toast,
      weekColumns,
    ]
  )

  /** A burst shortcut in a date cell: both edges, moving the one that keeps start before end first. */
  const handleRowRangePick = useCallback(
    (rowIndex: number, from: Date, to: Date) => {
      const row = normalizedRowsRef.current[rowIndex]
      if (!row) return
      const ymd = (d: Date) => format(startOfDay(d), "yyyy-MM-dd")
      const order: Array<["start" | "end", Date]> =
        row.endDate && ymd(from) > row.endDate
          ? [["end", to], ["start", from]]
          : [["start", from], ["end", to]]
      let cur = row
      for (const [edge, d] of order) {
        const result = setExpertRowEdgeDate(
          cur,
          edge,
          ymd(d),
          weekColumns,
          campaignStartDate,
          campaignEndDate,
          dayKeysByWeekKey
        )
        if ("error" in result) {
          toast({
            variant: "destructive",
            title: "Cannot update date",
            description: result.error,
          })
          return
        }
        cur = {
          ...cur,
          weeklyValues: { ...result.weeklyValues },
          dailyValues: result.dailyValues,
          mergedWeekSpans: result.mergedWeekSpans
            ? [...result.mergedWeekSpans]
            : cur.mergedWeekSpans,
        }
      }
      const next = mapRowAtIndex(normalizedRowsRef.current, rowIndex, () => cur)
      if (next) pushRows(next)
    },
    [
      campaignEndDate,
      campaignStartDate,
      dayKeysByWeekKey,
      pushRows,
      toast,
      weekColumns,
    ]
  )

  const gridScrollRef = useRef<HTMLDivElement>(null)
  const prevStickyWidthRef = useRef<number | null>(null)
  const pinHydratedRef = useRef(false)
  const pendingDescriptorCompensationRef = useRef(false)
  const stickyWidthsRef = useRef({
    expandedStickyWidthPx: 0,
    compactStickyWidthPx: 0,
    currentStickyWidthPx: 0,
  })
  stickyWidthsRef.current = {
    expandedStickyWidthPx: expertGridStickyLeftWidthPx(
      expandedDescriptorColWidths
    ),
    compactStickyWidthPx: expertGridStickyLeftWidthPx(
      compactDescriptorColWidths
    ),
    currentStickyWidthPx: expertGridStickyLeftWidthPx(descriptorColWidths),
  }

  useEffect(() => {
    pinHydratedRef.current = false
    try {
      setDescriptorPinned(
        parseDescriptorPin(
          localStorage.getItem(descriptorPinStorageKey(config.mediaTypeKey))
        )
      )
    } catch {
      setDescriptorPinned(null)
    }
  }, [config.mediaTypeKey])

  useEffect(() => {
    if (!pinHydratedRef.current) {
      pinHydratedRef.current = true
      return
    }
    try {
      const key = descriptorPinStorageKey(config.mediaTypeKey)
      const raw = serializeDescriptorPin(descriptorPinned)
      if (raw == null) localStorage.removeItem(key)
      else localStorage.setItem(key, raw)
    } catch {
      /* private mode / disabled storage */
    }
  }, [config.mediaTypeKey, descriptorPinned])

  useEffect(() => {
    const el = gridScrollRef.current
    if (!el) return
    let raf = 0
    const onUserScrollIntent = () => {
      pendingDescriptorCompensationRef.current = false
    }
    const onScroll = () => {
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        if (pendingDescriptorCompensationRef.current) return
        const w = stickyWidthsRef.current
        setDescriptorScrollMode((cur) =>
          applyDescriptorScrollEvent({
            current: cur,
            scrollLeft: el.scrollLeft,
            scrollWidth: el.scrollWidth,
            clientWidth: el.clientWidth,
            expandedStickyWidthPx: w.expandedStickyWidthPx,
            compactStickyWidthPx: w.compactStickyWidthPx,
            currentStickyWidthPx: w.currentStickyWidthPx,
            userInitiated: true,
          }).mode
        )
      })
    }
    el.addEventListener("scroll", onScroll, { passive: true })
    el.addEventListener("wheel", onUserScrollIntent, { passive: true })
    el.addEventListener("pointerdown", onUserScrollIntent, { passive: true })
    el.addEventListener("keydown", onUserScrollIntent)
    el.addEventListener("touchstart", onUserScrollIntent, { passive: true })
    return () => {
      el.removeEventListener("scroll", onScroll)
      el.removeEventListener("wheel", onUserScrollIntent)
      el.removeEventListener("pointerdown", onUserScrollIntent)
      el.removeEventListener("keydown", onUserScrollIntent)
      el.removeEventListener("touchstart", onUserScrollIntent)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [normalizedRows.length])

  useLayoutEffect(() => {
    const el = gridScrollRef.current
    const nextWidth = expertGridStickyLeftWidthPx(descriptorColWidths)
    const prev = prevStickyWidthRef.current
    prevStickyWidthRef.current = nextWidth
    if (!el || prev == null || prev === nextWidth) return
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth)
    pendingDescriptorCompensationRef.current = true
    el.scrollLeft = adjustScrollLeftForDescriptorWidthChange(
      el.scrollLeft,
      prev,
      nextWidth,
      maxScroll
    )
  }, [descriptorColWidths])

  const isDescriptorFocusTarget = useCallback((t: EventTarget | null) => {
    if (!(t instanceof HTMLElement)) return false
    if (t.closest("[data-eg-descriptor-cell]")) return true
    if (t.closest('[aria-label="Fill down"]')) return true
    return false
  }, [])

  const handleDescriptorFocusCapture = useCallback(
    (e: FocusEvent) => {
      if (isDescriptorFocusTarget(e.target)) setDescriptorFocusWithin(true)
    },
    [isDescriptorFocusTarget]
  )

  const handleDescriptorBlurCapture = useCallback(
    (e: FocusEvent) => {
      const next = e.relatedTarget
      requestAnimationFrame(() => {
        const active = document.activeElement
        if (
          !isDescriptorFocusTarget(active) &&
          !isDescriptorFocusTarget(next)
        ) {
          setDescriptorFocusWithin(false)
        }
      })
    },
    [isDescriptorFocusTarget]
  )

  const cycleDescriptorPin = useCallback(() => {
    setDescriptorPinned((cur) => nextDescriptorPin(cur))
  }, [])

  const handleReorder = useCallback(
    (from: number, to: number) => {
      const next = reorderExpertRows(normalizedRowsRef.current, from, to)
      if (!next) return
      pushRows(next)
      onReorder?.()
    },
    [pushRows, onReorder]
  )

  const theadRef = useRef<HTMLTableSectionElement>(null)
  const [theadHeightPx, setTheadHeightPx] = useState(
    EXPERT_GRID_THEAD_HEIGHT_ESTIMATE_PX
  )
  useLayoutEffect(() => {
    const el = theadRef.current
    if (!el) return
    const measure = () => {
      const h = el.offsetHeight
      if (h > 0) setTheadHeightPx((prev) => (prev === h ? prev : h))
    }
    measure()
    if (typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const rowReorderVirtual = useMemo(
    () =>
      SEARCH_EXPERT_ROW_VIRTUALIZATION
        ? {
            rowCount: normalizedRows.length,
            estimateSizePx: bodyRowHeightPx,
            getScrollElement: () => gridScrollRef.current,
            getBodyOffsetTop: () => theadHeightPx,
          }
        : null,
    [normalizedRows.length, theadHeightPx, bodyRowHeightPx]
  )

  const { dragRowIndex, handleProps, rowDropProps, isDropTarget } =
    useExpertRowReorder(handleReorder, rowReorderVirtual)
  const rowVirtualizerRef = useRef<{
    scrollToIndex: (
      index: number,
      opts?: { align?: "start" | "center" | "end" | "auto" }
    ) => void
  } | null>(null)

  const ensureRowVisible = useCallback((rowIndex: number) => {
    if (!SEARCH_EXPERT_ROW_VIRTUALIZATION) return
    rowVirtualizerRef.current?.scrollToIndex(rowIndex, { align: "auto" })
  }, [])

  const { weekColumnWidths, setWeekColumnWidth } = useExpertWeekColumnWidths()

  const resolveWeekDragSource = useCallback(
    (rowIndex: number, weekKey: string): WeekDragSource | null => {
      const row = normalizedRows[rowIndex]
      if (!row) return null
      const span = findMergedSpanForWeek(row, weekKey, weekKeys)
      if (span && span.startWeekKey === weekKey) {
        const keys = weekKeysInSpanInclusive(
          weekKeys,
          span.startWeekKey,
          span.endWeekKey
        )
        return {
          type: "merged",
          rowIndex,
          weekKey,
          spanId: span.id,
          startWeekKey: span.startWeekKey,
          endWeekKey: span.endWeekKey,
          spanLength: keys.length,
          totalQty: span.totalQty,
        }
      }
      if (span && span.startWeekKey !== weekKey) return null
      const value = row.weeklyValues[weekKey]
      if (
        value === undefined ||
        value === null ||
        value === "" ||
        (typeof value === "number" && value === 0)
      ) {
        return null
      }
      return {
        type: "single",
        rowIndex,
        weekKey,
        value,
      }
    },
    [normalizedRows, weekKeys]
  )

  const validateWeekDropTarget = useCallback(
    (
      drag: WeekDragSource,
      targetRowIndex: number,
      targetWeekKey: string
    ): { ok: boolean; reason?: string } => {
      const targetRow = normalizedRows[targetRowIndex]
      if (!targetRow) return { ok: false, reason: "Target row is unavailable." }
      const targetRowMergeMap = rowMergeMaps[targetRowIndex]
      const targetAnchorSpanId = targetRowMergeMap?.anchorByWeekKey[targetWeekKey]
      const targetInteriorSpanId = targetRowMergeMap?.interiorByWeekKey[targetWeekKey]
      const targetMembership: "anchor" | "interior" | "none" = targetInteriorSpanId
        ? "interior"
        : targetAnchorSpanId
          ? "anchor"
          : "none"
      if (targetMembership === "interior") {
        return { ok: false, reason: "Cannot drop into interior merged weeks." }
      }
      if (drag.type === "single") {
        if (drag.rowIndex === targetRowIndex && drag.weekKey === targetWeekKey) {
          return { ok: false, reason: "Same source and destination cell." }
        }
        if (targetMembership !== "none") {
          return {
            ok: false,
            reason: "Dropping onto merged anchors is not supported in phase 1.",
          }
        }
        return { ok: true }
      }
      const startIdx = weekKeys.indexOf(targetWeekKey)
      if (startIdx < 0) return { ok: false, reason: "Invalid target week." }
      const endIdx = startIdx + drag.spanLength - 1
      if (endIdx >= weekKeys.length) {
        return {
          ok: false,
          reason: "Merged span does not fit from this starting week.",
        }
      }
      for (let wi = startIdx; wi <= endIdx; wi++) {
        const wk = weekKeys[wi]!
        const existingSpanId =
          targetRowMergeMap?.anchorByWeekKey[wk] ??
          targetRowMergeMap?.interiorByWeekKey[wk]
        if (!existingSpanId) continue
        const isOwnSpan =
          targetRowIndex === drag.rowIndex && existingSpanId === drag.spanId
        if (!isOwnSpan) {
          return {
            ok: false,
            reason: "Target range overlaps another merged span.",
          }
        }
      }
      return { ok: true }
    },
    [normalizedRows, rowMergeMaps, weekKeys]
  )

  const clearWeekDragUiState = useCallback(() => {
    setWeekDragSource(null)
    setWeekDragOver(null)
  }, [])

  const resetTransientWeekUiState = useCallback(
    (options?: { preserveFocus?: boolean; preserveMergePulse?: boolean }) => {
      setWeekStripSelection(null)
      setWeekMultiSelect(null)
      setWeekRectSelection(null)
      setMultiCellSelection(null)
      setCopiedCells(null)
      setIsSelecting(false)
      setPendingMergeSelection(null)
      setWeekDragSource(null)
      setWeekDragOver(null)
      lastWeekAnchorRef.current = null
      weekAreaDragRef.current = null
      lastDragRectDuringGestureRef.current = null
      postDragWeekClickRectRef.current = null

      if (!options?.preserveMergePulse) {
        setMergeSpanHighlightPulse(null)
      }

      if (!options?.preserveFocus) {
        const focused = focusedCellRef.current
        if (focused && weekKeys.includes(focused.columnKey)) {
          focusedCellRef.current = null
          setFocusedCell(null)
        }
      }
    },
    [weekKeys]
  )

  const updateRow = useCallback(
    (rowIndex: number, patch: Partial<TRow>) => {
      const next = updateRowAtIndex(
        normalizedRowsRef.current,
        rowIndex,
        patch
      )
      if (!next) return
      pushRows(next)
    },
    [pushRows]
  )

  const tryFuzzyMatch = useCallback(
    (rowIndex: number, field: FuzzyMatchField, value: string) => {
      if (!value.trim()) return
      const corrKey = `${field}:${value.trim().toLowerCase()}`
      const corrected = fuzzyCorrectionMapRef.current[corrKey]
      if (corrected) {
        updateRow(rowIndex, { [field]: corrected } as Partial<TRow>)
        return
      }
      let match: { matched: string } | null = null
      if (field === config.publisherField) {
        match = fuzzyMatchNetwork(value, platformNames)
      } else {
        const descCol = findDescriptorColumn(config, String(field))
        if (descCol?.kind === "combobox-sites") {
          match = fuzzyMatchStation(value, siteNames)
        } else if (descCol?.kind === "combobox-stations") {
          match = fuzzyMatchStation(value, stationNames)
        } else if (descCol?.kind === "combobox-titles") {
          match = fuzzyMatchStation(value, titleNames)
        }
      }
      if (!match) return
      if (fuzzyMatchAutoApplyRef.current) {
        updateRow(rowIndex, { [field]: match.matched } as Partial<TRow>)
      } else {
        setPendingFuzzyMatch({
          rowIndex,
          field,
          value: value.trim(),
          matched: match.matched,
        })
      }
    },
    [config, platformNames, siteNames, stationNames, titleNames, updateRow]
  )

  const handleFuzzyMatchConfirm = useCallback(
    (enableAutoMatch: boolean) => {
      if (!pendingFuzzyMatch) return
      const { field, matched, value } = pendingFuzzyMatch
      const key = `${field}:${value.trim().toLowerCase()}`
      if (enableAutoMatch) {
        fuzzyMatchAutoApplyRef.current = true
        fuzzyCorrectionMapRef.current[key] = matched
      }
      const targetNorm = value.trim().toLowerCase()
      const rowsNow = normalizedRowsRef.current
      let changed = false
      const next = rowsNow.map((r) => {
        const cur = String(r[field] ?? "")
        if (cur.trim().toLowerCase() === targetNorm) {
          changed = true
          return { ...r, [field]: matched }
        }
        return r
      })
      if (changed) pushRows(next)
      setPendingFuzzyMatch(null)
    },
    [pendingFuzzyMatch, pushRows]
  )

  const handleRowCountBlur = useCallback(() => {
    if (rowCountInput === "") {
      setRowCountInput("1")
      return
    }
    const n = Math.max(1, Math.min(500, parseInt(rowCountInput, 10) || 1))
    setRowCountInput(String(n))
  }, [rowCountInput])

  const navColCount =
    searchDescriptorKeys.length + WEEK_GRID_COL_OFFSET + weekKeys.length
  const firstWeekNavColIndex = searchDescriptorKeys.length + WEEK_GRID_COL_OFFSET
  const unitRateNavColIndex = searchDescriptorKeys.indexOf("unitRate")

  const stickyThCorner = (className?: string) => expertGridStickyThCorner(className)

  const stickyThWeek = expertGridStickyThWeek()

  const stickyTd = (index: number, className?: string) =>
    expertGridStickyTd(
      cn(expertGridStickyZeroWidthClass(descriptorColWidths[index]), className)
    )

  const stickyStyleBody = (index: number) =>
    expertGridStickyStyleBody(index, leftOffsets, descriptorColWidths)

  const stickyStyleHeaderCorner = (index: number) =>
    expertGridStickyStyleHeaderCorner(index, leftOffsets, descriptorColWidths)

  const stickyDescriptorTdAttrs = (index: number, extraClass?: string) => {
    const hidden = (descriptorColWidths[index] ?? 0) === 0
    return {
      className: stickyTd(index, extraClass),
      style: stickyStyleBody(index),
      "data-eg-descriptor-cell": "" as const,
      ...(hidden ? { "aria-hidden": true as const } : {}),
    }
  }

  const stickyStyleReorderBody = expertGridStickyStyleReorderBody()

  const stickyStyleReorderHeader = expertGridStickyStyleReorderHeader()


  const handleGridInputKeyDown = useCallback(
    (
      rowIndex: number,
      colIndex: number,
      e: KeyboardEvent<HTMLElement>
    ) => {
      const t = e.currentTarget
      const input =
        t instanceof HTMLInputElement ? t : null
      const isDate = input?.type === "date"
      if (
        input &&
        e.key === "ArrowRight" &&
        !isDate &&
        colIndex === unitRateNavColIndex &&
        unitRateNavColIndex >= 0
      ) {
        const len = input.value.length
        const start = input.selectionStart ?? 0
        const end = input.selectionEnd ?? 0
        if (start === len && end === len) {
          e.preventDefault()
          focusExpertGridCell(
            domGridId,
            rowIndex,
            firstWeekNavColIndex,
            ensureRowVisible,
            "forward",
            navColCount
          )
          return
        }
      }
      if (
        input &&
        e.key === "ArrowLeft" &&
        !isDate &&
        colIndex === firstWeekNavColIndex
      ) {
        const start = input.selectionStart ?? 0
        const end = input.selectionEnd ?? 0
        if (start === 0 && end === 0 && unitRateNavColIndex >= 0) {
          e.preventDefault()
          focusExpertGridCell(
            domGridId,
            rowIndex,
            unitRateNavColIndex,
            ensureRowVisible,
            "back",
            navColCount
          )
          return
        }
      }
      handleExpertGridInputKeyDown({
        gridId: domGridId,
        rowIndex,
        colIndex,
        rowCount: normalizedRows.length,
        colCount: navColCount,
        event: e,
        ensureVisible: ensureRowVisible,
      })
    },
    [
      domGridId,
      ensureRowVisible,
      firstWeekNavColIndex,
      navColCount,
      normalizedRows.length,
      unitRateNavColIndex,
    ]
  )

  const updateWeeklyCell = useCallback(
    (rowIndex: number, weekKey: string, raw: string) => {
      const rowsNow = normalizedRowsRef.current
      const row = rowsNow[rowIndex]
      if (!row) return
      const span = findMergedSpanForWeek(row, weekKey, weekKeys)
      if (span && span.startWeekKey !== weekKey) return

      const cleaned = raw.replace(/[^\d.-]/g, "")
      if (cleaned === "" || cleaned === "-") {
        if (span) {
          // Preserve merge topology on edit clear/delete; only the X control unmerges.
          const next = mapRowAtIndex(rowsNow, rowIndex, (r) => ({
            ...r,
            mergedWeekSpans: (r.mergedWeekSpans ?? []).map((s) =>
              s.id === span.id ? { ...s, totalQty: 0 } : s
            ),
          }))
          if (next) pushRows(next)
          return
        }
        const next = mapRowAtIndex(rowsNow, rowIndex, (r) => ({
          ...r,
          weeklyValues: { ...r.weeklyValues, [weekKey]: "" as const },
        }))
        if (next) pushRows(next)
        return
      }
      const n = Number.parseFloat(cleaned)
      if (!Number.isFinite(n)) return
      if (span) {
        const next = mapRowAtIndex(rowsNow, rowIndex, (r) => ({
          ...r,
          mergedWeekSpans: (r.mergedWeekSpans ?? []).map((s) =>
            s.id === span.id ? { ...s, totalQty: n } : s
          ),
        }))
        if (next) pushRows(next)
        return
      }
      const next = mapRowAtIndex(rowsNow, rowIndex, (r) => ({
        ...r,
        weeklyValues: { ...r.weeklyValues, [weekKey]: n },
      }))
      if (next) pushRows(next)
    },
    [pushRows, weekKeys]
  )

  /**
   * Edit one day cell of an expanded week. First edit on a week without day
   * detail materialises the week's even split (Rule 3) into `dailyValues` and
   * blanks the week cell; the invariant chokepoint in pushRows keeps the two
   * representations from ever coexisting.
   */
  const updateDailyCell = useCallback(
    (rowIndex: number, weekKey: string, dayKey: string, raw: string) => {
      const rowsNow = normalizedRowsRef.current
      const row = rowsNow[rowIndex]
      if (!row) return
      // Merged weeks are edited via their anchor cell, never day cells.
      if (findMergedSpanForWeek(row, weekKey, weekKeys)) return
      const dayKeys = [...(dayKeysByWeekKey[weekKey] ?? [])]
      if (dayKeys.length === 0) return

      const nextDaily: ExpertDailyValues = { ...(row.dailyValues ?? {}) }
      const hasDetail =
        !!row.dailyValues && weekHasDailyValues(row.dailyValues, dayKeys)
      if (!hasDetail) {
        const split = expandWeekToDaily(
          row.weeklyValues[weekKey] ?? "",
          dayKeys
        )
        for (const k of dayKeys) nextDaily[k] = split[k] ?? 0
      }

      const cleaned = raw.replace(/[^\d.-]/g, "")
      if (cleaned === "" || cleaned === "-") {
        nextDaily[dayKey] = ""
      } else {
        const n = Number.parseFloat(cleaned)
        if (!Number.isFinite(n)) return
        nextDaily[dayKey] = n
      }

      const next = mapRowAtIndex(rowsNow, rowIndex, (r) => ({
        ...r,
        weeklyValues: { ...r.weeklyValues, [weekKey]: "" as const },
        dailyValues: nextDaily,
      }))
      if (next) pushRows(next)
    },
    [dayKeysByWeekKey, pushRows, weekKeys]
  )

  /**
   * Expand/collapse a week column into day sub-columns (session-only view
   * state). Collapsing tidies data per Rule 1: any row whose day detail for
   * this week is uniform folds back to a single week-level value.
   */
  const toggleWeekExpanded = useCallback(
    (weekKey: string) => {
      const collapsing = expandedWeekKeys.has(weekKey)
      setExpandedWeekKeys((prev) => {
        const next = new Set(prev)
        if (next.has(weekKey)) next.delete(weekKey)
        else next.add(weekKey)
        return next
      })
      if (!collapsing) return

      const dayKeys = [...(dayKeysByWeekKey[weekKey] ?? [])]
      if (dayKeys.length === 0) return
      const rowsNow = normalizedRowsRef.current
      let mutated = false
      const folded = rowsNow.map((r) => {
        if (!r.dailyValues || !weekHasDailyValues(r.dailyValues, dayKeys)) {
          return r
        }
        if (!weekIsUniform(r.dailyValues, dayKeys)) return r
        const sum = collapseDailyToWeekly(r.dailyValues, dayKeys)
        const nextDaily = { ...r.dailyValues }
        for (const k of dayKeys) delete nextDaily[k]
        mutated = true
        const weeklyValues = { ...r.weeklyValues, [weekKey]: sum }
        if (Object.keys(nextDaily).length === 0) {
          const { dailyValues: _omit, ...rest } = r
          return { ...rest, weeklyValues }
        }
        return { ...r, weeklyValues, dailyValues: nextDaily }
      })
      if (mutated) pushRows(folded as TRow[])
    },
    [dayKeysByWeekKey, expandedWeekKeys, pushRows]
  )

  /**
   * Feature 6 — span-edge resize (week- or day-grained). Growth is clamped at the
   * first obstruction (sibling span, populated week cell, or day-detailed week), so
   * resizing never absorbs or destroys values; the burst total is unchanged.
   */
  type SpanEdgeResizeDrag = {
    rowIndex: number
    spanId: string
    edge: "start" | "end"
    mode: SpanEdgeResizeMode
    originClientX: number
    minDelta: number
    maxDelta: number
    deltaWeeks: number
    deltaDays: number
    edgeYmd: string | null
    clientX: number
    clientY: number
  }
  const [spanEdgeResize, setSpanEdgeResize] =
    useState<SpanEdgeResizeDrag | null>(null)
  const spanEdgeResizeRef = useRef(spanEdgeResize)
  spanEdgeResizeRef.current = spanEdgeResize

  /** Rendered width of one week column (day sub-columns when expanded). */
  const widthForWeekKey = useCallback(
    (k: string): number => {
      if (expandedWeekKeys.has(k)) {
        return (
          Math.max(1, (dayColumnsByWeekKey[k] ?? []).length) * DAY_COL_WIDTH_PX
        )
      }
      return weekColumnWidths[k] ?? SEARCH_EXPERT_WEEK_COL_WIDTH_PX
    },
    [expandedWeekKeys, dayColumnsByWeekKey, weekColumnWidths]
  )

  /** Horizontal drag distance → whole weeks crossed (variable column widths). */
  const deltaWeeksFromPx = useCallback(
    (edgeIdx: number, dx: number): number => {
      let remaining = Math.abs(dx)
      let steps = 0
      if (dx > 0) {
        for (let i = edgeIdx + 1; i < weekKeys.length; i += 1) {
          const w = widthForWeekKey(weekKeys[i]!)
          if (remaining < w / 2) break
          remaining -= w
          steps += 1
        }
        return steps
      }
      for (let i = edgeIdx; i >= 0; i -= 1) {
        const w = widthForWeekKey(weekKeys[i]!)
        if (remaining < w / 2) break
        remaining -= w
        steps += 1
      }
      return -steps
    },
    [weekKeys, widthForWeekKey]
  )

  const beginSpanEdgeResize = useCallback(
    (
      rowIndex: number,
      spanId: string,
      edge: "start" | "end",
      clientX: number,
      clientY: number
    ) => {
      const row = normalizedRowsRef.current[rowIndex]
      if (!row) return
      const span = (row.mergedWeekSpans ?? []).find((s) => s.id === spanId)
      if (!span) return
      const si = weekKeys.indexOf(span.startWeekKey)
      const ei = weekKeys.indexOf(span.endWeekKey)
      if (si < 0 || ei < 0) return

      const occupied = new Set<string>()
      for (const s of row.mergedWeekSpans ?? []) {
        if (s.id === spanId) continue
        for (const k of weekKeysInSpanInclusive(
          weekKeys,
          s.startWeekKey,
          s.endWeekKey
        )) {
          occupied.add(k)
        }
      }
      const weekBlocked = (k: string): boolean => {
        if (occupied.has(k)) return true
        const v = row.weeklyValues[k]
        if (v !== "" && v !== undefined && v !== null) return true
        const dk = [...(dayKeysByWeekKey[k] ?? [])]
        if (row.dailyValues && weekHasDailyValues(row.dailyValues, dk)) {
          return true
        }
        return false
      }

      let minDelta: number
      let maxDelta: number
      const edgeWeekKey =
        edge === "start" ? span.startWeekKey : span.endWeekKey
      const mode: SpanEdgeResizeMode = expandedWeekKeys.has(edgeWeekKey)
        ? "day"
        : "week"
      const edgeYmd =
        mode === "day"
          ? spanEdgeYmd(
              span,
              edge,
              weekColumns,
              campaignStartDate,
              campaignEndDate
            )
          : null

      if (mode === "day" && edgeYmd) {
        const dayBounds = spanEdgeDayDeltaBounds(
          span,
          edge,
          weekColumns,
          campaignStartDate,
          campaignEndDate,
          dayKeysByWeekKey,
          weekBlocked
        )
        if (!dayBounds) return
        minDelta = dayBounds.minDelta
        maxDelta = dayBounds.maxDelta
      } else if (edge === "end") {
        minDelta = si - ei
        let g = 0
        for (let i = ei + 1; i < weekKeys.length; i += 1) {
          if (weekBlocked(weekKeys[i]!)) break
          g += 1
        }
        maxDelta = g
      } else {
        let g = 0
        for (let i = si - 1; i >= 0; i -= 1) {
          if (weekBlocked(weekKeys[i]!)) break
          g += 1
        }
        minDelta = -g
        maxDelta = ei - si
      }

      setSpanEdgeResize({
        rowIndex,
        spanId,
        edge,
        mode,
        originClientX: clientX,
        minDelta,
        maxDelta,
        deltaWeeks: 0,
        deltaDays: 0,
        edgeYmd,
        clientX,
        clientY,
      })
    },
    [
      campaignEndDate,
      campaignStartDate,
      dayKeysByWeekKey,
      expandedWeekKeys,
      weekColumns,
      weekKeys,
    ]
  )

  const applySpanEdgeResize = useCallback(() => {
    const drag = spanEdgeResizeRef.current
    setSpanEdgeResize(null)
    if (!drag) return
    if (drag.mode === "day") {
      if (drag.deltaDays === 0) return
      const rowsNow = normalizedRowsRef.current
      const row = rowsNow[drag.rowIndex]
      if (!row) return
      const span = (row.mergedWeekSpans ?? []).find((s) => s.id === drag.spanId)
      if (!span) return
      const resized = resizeSpanEdgeByDays(
        span,
        drag.edge,
        drag.deltaDays,
        weekColumns,
        campaignStartDate,
        campaignEndDate,
        dayKeysByWeekKey,
        { minDelta: drag.minDelta, maxDelta: drag.maxDelta }
      )
      if (!resized) return
      const mergedWeekSpans = (row.mergedWeekSpans ?? []).map((s) =>
        s.id === drag.spanId
          ? {
              ...s,
              startWeekKey: resized.startWeekKey,
              endWeekKey: resized.endWeekKey,
              startYmd: resized.startYmd,
              endYmd: resized.endYmd,
            }
          : s
      )
      const weeklyValues = { ...row.weeklyValues }
      for (const k of weekKeysInSpanInclusive(
        weekKeys,
        resized.startWeekKey,
        resized.endWeekKey
      )) {
        weeklyValues[k] = ""
      }
      pushRows(
        rowsNow.map((r, i) =>
          i === drag.rowIndex ? { ...r, weeklyValues, mergedWeekSpans } : r
        )
      )
      return
    }

    if (drag.deltaWeeks === 0) return
    const rowsNow = normalizedRowsRef.current
    const row = rowsNow[drag.rowIndex]
    if (!row) return
    const span = (row.mergedWeekSpans ?? []).find((s) => s.id === drag.spanId)
    if (!span) return
    const resized = resizeSpanWeeks(
      weekKeys,
      span.startWeekKey,
      span.endWeekKey,
      drag.edge,
      drag.deltaWeeks
    )
    if (!resized) return
    const mergedWeekSpans = (row.mergedWeekSpans ?? []).map((s) =>
      s.id === drag.spanId
        ? clearSpanDateOverridesOnWeekRangeChange(
            s,
            resized.startWeekKey,
            resized.endWeekKey
          )
        : s
    )
    // Belt-and-braces: covered weeks stay empty (growth already clamps to
    // empty weeks; shrink releases weeks as empty).
    const weeklyValues = { ...row.weeklyValues }
    for (const k of weekKeysInSpanInclusive(
      weekKeys,
      resized.startWeekKey,
      resized.endWeekKey
    )) {
      weeklyValues[k] = ""
    }
    pushRows(
      rowsNow.map((r, i) =>
        i === drag.rowIndex ? { ...r, weeklyValues, mergedWeekSpans } : r
      )
    )
  }, [
    campaignEndDate,
    campaignStartDate,
    dayKeysByWeekKey,
    pushRows,
    weekColumns,
    weekKeys,
  ])

  const spanEdgeResizeActive = spanEdgeResize !== null
  useEffect(() => {
    if (!spanEdgeResizeActive) return
    const onMove = (e: PointerEvent) => {
      setSpanEdgeResize((prev) => {
        if (!prev) return prev
        const row = normalizedRowsRef.current[prev.rowIndex]
        const span = row?.mergedWeekSpans?.find((s) => s.id === prev.spanId)
        if (!row || !span) return prev
        const si = weekKeys.indexOf(span.startWeekKey)
        const ei = weekKeys.indexOf(span.endWeekKey)
        const edgeIdx = prev.edge === "end" ? ei : si
        if (edgeIdx < 0) return prev
        const dx = e.clientX - prev.originClientX
        const deltaWeeks =
          prev.mode === "week"
            ? Math.min(
                prev.maxDelta,
                Math.max(prev.minDelta, deltaWeeksFromPx(edgeIdx, dx))
              )
            : prev.deltaWeeks
        const deltaDays =
          prev.mode === "day" && prev.edgeYmd
            ? Math.min(
                prev.maxDelta,
                Math.max(
                  prev.minDelta,
                  deltaDaysFromPx(prev.edgeYmd, dx, {
                    weekKeys,
                    expandedWeekKeys,
                    dayKeysByWeekKey,
                    weekColumnWidths,
                    defaultWeekColWidthPx: SEARCH_EXPERT_WEEK_COL_WIDTH_PX,
                    dayColWidthPx: DAY_COL_WIDTH_PX,
                  })
                )
              )
            : prev.deltaDays
        const next = {
          ...prev,
          deltaWeeks,
          deltaDays,
          clientX: e.clientX,
          clientY: e.clientY,
        }
        // Keep the ref in lock-step so pointerup never applies a stale delta.
        spanEdgeResizeRef.current = next
        return next
      })
    }
    const onUp = () => {
      applySpanEdgeResize()
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
    return () => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
    }
  }, [
    spanEdgeResizeActive,
    applySpanEdgeResize,
    deltaWeeksFromPx,
    dayKeysByWeekKey,
    expandedWeekKeys,
    weekColumnWidths,
    weekKeys,
  ])

  const unmergeWeekSpan = useCallback(
    (rowIndex: number, spanId: string) => {
      const rowsNow = normalizedRowsRef.current
      const row = rowsNow[rowIndex]
      if (!row) return
      // Dedicated and only destructive merge removal path.
      // Remove only the chosen span; all other merged groups on this row are preserved.
      const next = mapRowAtIndex(rowsNow, rowIndex, (r) => ({
        ...r,
        mergedWeekSpans: (r.mergedWeekSpans ?? []).filter(
          (span) => span.id !== spanId
        ),
      }))
      if (next) pushRows(next)
      resetTransientWeekUiState()
    },
    [pushRows, resetTransientWeekUiState]
  )

  const addRow = useCallback(() => {
    const parsed = Math.max(
      1,
      Math.min(500, parseInt(rowCountInput, 10) || 1)
    )
    const idPrefix =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `search-expert-${Date.now()}`
    const newRows = Array.from({ length: parsed }, (_, i) =>
      config.createEmptyRow(
        `${idPrefix}-${i}`,
        campaignStartDate,
        campaignEndDate,
        weekKeys
      )
    )
    const next = [...normalizedRowsRef.current, ...newRows]
    pushRows(next)
    resetTransientWeekUiState()
    setRowCountInput(String(parsed))
  }, [
    campaignStartDate,
    campaignEndDate,
    config,
    pushRows,
    resetTransientWeekUiState,
    rowCountInput,
    weekKeys,
  ])

  const duplicateRow = useCallback(
    (rowIndex: number) => {
      const next = duplicateExpertRow(
        normalizedRowsRef.current,
        rowIndex,
        () =>
          typeof crypto !== "undefined" && crypto.randomUUID
            ? crypto.randomUUID()
            : `search-expert-${Date.now()}-${rowIndex}`,
        (i) =>
          typeof crypto !== "undefined" && crypto.randomUUID
            ? crypto.randomUUID()
            : `sp-${Date.now()}-${i}`
      )
      if (!next) return
      pushRows(next)
      resetTransientWeekUiState()
    },
    [pushRows, resetTransientWeekUiState]
  )

  const clearPendingMergeSelection = useCallback((reason: string) => {
    // Sticky by default: only explicit reset paths should clear merge intent.
    setPendingMergeSelection((prev) => {
      if (!prev) return prev
      void reason
      return null
    })
  }, [])

  /** Clears only week-area state that involves this merged anchor (not other rows/ranges). */
  const clearWeekSelectionWhereMergedAnchorInvolved = useCallback(
    (rowIndex: number, weekKey: string) => {
      setWeekRectSelection((prev) =>
        prev && searchWeekCellInRect(rowIndex, weekKey, prev, weekKeys)
          ? null
          : prev
      )
      setWeekMultiSelect((prev) =>
        prev &&
        prev.rowIndex === rowIndex &&
        prev.keys.includes(weekKey)
          ? null
          : prev
      )
      setWeekStripSelection((prev) =>
        prev && prev.rowIndex === rowIndex ? null : prev
      )
      setPendingMergeSelection((p) => {
        if (!p || p.rowIndex !== rowIndex) return p
        if (p.keys.includes(weekKey)) return null
        return p
      })
      postDragWeekClickRectRef.current = null
      weekAreaDragRef.current = null
    },
    [weekKeys]
  )

  /** Single interaction gateway for merged anchors: edit focus only, no week-range selection. */
  const focusMergedAnchorEditSurface = useCallback(
    (rowIndex: number, weekKey: string, e?: React.SyntheticEvent) => {
      e?.preventDefault()
      e?.stopPropagation()
      clearWeekSelectionWhereMergedAnchorInvolved(rowIndex, weekKey)
      lastWeekAnchorRef.current = { rowIndex, weekKey }
      mergedAnchorInputRefs.current[`${rowIndex}:${weekKey}`]?.focus()
    },
    [clearWeekSelectionWhereMergedAnchorInvolved]
  )

  const deleteRow = useCallback(
    (rowIndex: number) => {
      const next = deleteExpertRow(normalizedRowsRef.current, rowIndex)
      if (!next) return
      pushRows(next)
      resetTransientWeekUiState()
    },
    [pushRows, resetTransientWeekUiState]
  )

  const toggleWeekMultiSelect = useCallback(
    (rowIndex: number, weekKey: string) => {
      setWeekRectSelection(null)
      setWeekMultiSelect((prev) => {
        if (!prev || prev.rowIndex !== rowIndex) {
          return { rowIndex, keys: [weekKey] }
        }
        const set = new Set(prev.keys)
        if (set.has(weekKey)) set.delete(weekKey)
        else set.add(weekKey)
        const keys = sortWeekKeysByTimeline([...set], weekKeys)
        return { rowIndex, keys }
      })
      setWeekStripSelection(null)
    },
    [weekKeys]
  )

  const rangeWeekMultiSelect = useCallback(
    (rowIndex: number, anchorKey: string, endKey: string) => {
      const i0 = weekKeys.indexOf(anchorKey)
      const i1 = weekKeys.indexOf(endKey)
      if (i0 < 0 || i1 < 0) return
      const lo = Math.min(i0, i1)
      const hi = Math.max(i0, i1)
      setWeekMultiSelect({
        rowIndex,
        keys: weekKeys.slice(lo, hi + 1),
      })
      setWeekRectSelection(
        normalizeSearchWeekRect(rowIndex, anchorKey, rowIndex, endKey, weekKeys)
      )
      setWeekStripSelection(null)
    },
    [weekKeys]
  )

  const applyWeekShiftClickResult = useCallback(
    (
      result: ReturnType<typeof weekShiftClickSelection>,
      targetWeekKey: string
    ) => {
      lastWeekAnchorRef.current = result.persistOrigin
      if (result.sameRow) {
        rangeWeekMultiSelect(
          result.persistOrigin.rowIndex,
          result.persistOrigin.weekKey,
          targetWeekKey
        )
        return
      }
      setWeekRectSelection(result.rect)
      setWeekMultiSelect(null)
      setWeekStripSelection(null)
      clearPendingMergeSelection("cross-row shift-click selection")
    },
    [rangeWeekMultiSelect, clearPendingMergeSelection]
  )

  const lockPendingMergeSelectionFromCurrentSelection = useCallback(() => {
    const n = deriveSearchMergeEligibility(
      weekRectSelectionRef.current,
      weekMultiSelectRef.current,
      weekKeys
    )
    if (!n || n.orderedWeekKeys.length < 1) return
    setPendingMergeSelection((prev) => {
      const next = {
        rowIndex: n.rowIndex,
        keys: n.orderedWeekKeys,
        anchorWeekKey: n.anchorWeekKey,
      }
      if (
        prev &&
        prev.rowIndex === next.rowIndex &&
        prev.anchorWeekKey === next.anchorWeekKey &&
        prev.keys.length === next.keys.length &&
        prev.keys.every((k, i) => k === next.keys[i])
      ) {
        return prev
      }
      return next
    })
  }, [weekKeys])

  useEffect(() => {
    lockPendingMergeSelectionFromCurrentSelection()
  }, [
    weekRectSelection,
    weekMultiSelect,
    lockPendingMergeSelectionFromCurrentSelection,
  ])

  const derivedMergeTarget = useMemo(() => {
    const n = deriveSearchMergeEligibility(weekRectSelection, weekMultiSelect, weekKeys)
    if (!n || n.orderedWeekKeys.length < 1) return null
    return { rowIndex: n.rowIndex, keys: n.orderedWeekKeys }
  }, [weekRectSelection, weekMultiSelect, weekKeys])

  const mergeTarget = useMemo(() => {
    if (!derivedMergeTarget || derivedMergeTarget.keys.length < 1) {
      return null
    }
    const sorted = sortWeekKeysByTimeline([...derivedMergeTarget.keys], weekKeys)
    if (sorted.length < 1 || !weekKeysAreContiguous(sorted, weekKeys)) {
      return null
    }
    const rowIndex = derivedMergeTarget.rowIndex
    const row = normalizedRows[rowIndex]
    if (!row) return null
    if (selectionOverlapsMergedSpan(rowMergeMaps[rowIndex], sorted, weekKeys)) {
      return null
    }
    return { rowIndex, keys: sorted }
  }, [derivedMergeTarget, normalizedRows, rowMergeMaps, weekKeys])
  const mergeTargetRef = useRef(mergeTarget)
  mergeTargetRef.current = mergeTarget

  useEffect(() => {
    const endDrag = () => {
      setIsSelecting(false)
      const r = lastDragRectDuringGestureRef.current
      lastDragRectDuringGestureRef.current = null
      weekAreaDragRef.current = null
      const multiCellDrag =
        Boolean(r) &&
        !(
          r!.rowStart === r!.rowEnd && r!.weekKeyStart === r!.weekKeyEnd
        )
      if (multiCellDrag) {
        postDragWeekClickRectRef.current = r
      } else {
        postDragWeekClickRectRef.current = null
      }
    }
    window.addEventListener("pointerup", endDrag)
    window.addEventListener("pointercancel", endDrag)
    return () => {
      window.removeEventListener("pointerup", endDrag)
      window.removeEventListener("pointercancel", endDrag)
    }
  }, [])

  useEffect(() => {
    const handleMouseUp = () => {
      setIsSelecting(false)
    }
    document.addEventListener("mouseup", handleMouseUp)
    return () => document.removeEventListener("mouseup", handleMouseUp)
  }, [])

  const handleMergeSelectedWeeks = useCallback(() => {
    // Prefer current selection so users can merge any contiguous week combo on any row.
    const n = deriveSearchMergeEligibility(
      weekRectSelectionRef.current,
      weekMultiSelectRef.current,
      weekKeys
    )
    const sel =
      n && n.orderedWeekKeys.length >= 1
        ? {
            rowIndex: n.rowIndex,
            keys: n.orderedWeekKeys,
            anchorWeekKey: n.anchorWeekKey,
          }
        : null
    if (!sel || sel.keys.length < 1) {
      const r = weekRectSelectionRef.current
      if (r && r.rowStart !== r.rowEnd) {
        toast({
          variant: "destructive",
          title: "Merge one row only",
          description:
            "Select contiguous weeks on a single row. Multi-row selections are for copy and paste.",
        })
      }
      return
    }
    const sorted = sortWeekKeysByTimeline(sel.keys, weekKeys)
    if (!weekKeysAreContiguous(sorted, weekKeys)) {
      toast({
        variant: "destructive",
        title: "Contiguous weeks only",
        description:
          "Select adjacent weeks on one line (use Shift+click for a range).",
      })
      return
    }
    const rowIndex = sel.rowIndex
    const rowsNow = normalizedRowsRef.current
    const row = rowsNow[rowIndex]
    if (!row) return
    if (selectionOverlapsMergedSpan(rowMergeMaps[rowIndex], sorted, weekKeys)) {
      toast({
        variant: "destructive",
        title: "Selection overlaps a merged block",
        description:
          "Leave at least one unmerged week between groups, or unmerge the existing block first.",
      })
      return
    }
    let sum = 0
    for (const k of sorted) {
      sum += parseNum(row.weeklyValues[k])
      // Fold day-level detail into the merged total; pushRows drops the
      // now-covered day keys via clearConflictingDayDetail.
      for (const dk of dayKeysByWeekKey[k] ?? []) {
        const dv = row.dailyValues?.[dk]
        if (dv === "" || dv === undefined) continue
        sum += parseNum(dv)
      }
    }
    const newId =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `merge-${Date.now()}`
    const newSpan: OohExpertMergedWeekSpan = {
      id: newId,
      startWeekKey: sorted[0]!,
      endWeekKey: sorted[sorted.length - 1]!,
      totalQty: sum,
    }
    const weeklyValues = { ...row.weeklyValues }
    for (const k of sorted) weeklyValues[k] = ""
    // Append-only for merge topology: existing non-overlapping spans on this row remain untouched.
    const mergedWeekSpans = [...(row.mergedWeekSpans ?? []), newSpan]
    pushRows(
      rowsNow.map((r, i) =>
        i === rowIndex ? { ...r, weeklyValues, mergedWeekSpans } : r
      )
    )
    resetTransientWeekUiState()
    toast({
      title: "Weeks merged",
      description: `Merged ${sorted.length} week${sorted.length === 1 ? "" : "s"} into one burst. Edit the value or click the red ✕ to unmerge.`,
    })
  }, [dayKeysByWeekKey, pushRows, resetTransientWeekUiState, rowMergeMaps, toast, weekKeys])

  const mergeWeeksReady =
    mergeTarget !== null &&
    mergeTarget.keys.length >= 1 &&
    weekKeysAreContiguous(mergeTarget.keys, weekKeys)

  useEffect(() => {
    if (!mergeWeeksReady || !mergeTarget) return
    const lastKey = mergeTarget.keys[mergeTarget.keys.length - 1]
    if (!lastKey) return
    const lastWi = weekKeys.indexOf(lastKey)
    if (lastWi < 0) return
    const cellId = expertGridCellId(
      domGridId,
      mergeTarget.rowIndex,
      searchDescriptorKeys.length + WEEK_GRID_COL_OFFSET + lastWi
    )
    document
      .getElementById(cellId)
      ?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" })
  }, [domGridId, mergeTarget, mergeWeeksReady, searchDescriptorKeys.length, weekKeys])

  useEffect(() => {
    if (!DEBUG_SEARCH_MERGE) return
  }, [
    mergeTarget,
    derivedMergeTarget,
    mergeWeeksReady,
    weekRectSelection,
    weekMultiSelect,
  ])

  const {
    virtualItems,
    paddingTop,
    paddingBottom,
    scrollToIndex,
  } = useExpertGridRowVirtualizer({
    count: normalizedRows.length,
    getScrollElement: () => gridScrollRef.current,
    estimateSize: bodyRowHeightPx,
    overscan: SEARCH_EXPERT_ROW_OVERSCAN,
    scrollMargin: theadHeightPx,
    scrollPaddingStart: theadHeightPx,
  })
  rowVirtualizerRef.current = { scrollToIndex }

  useLayoutEffect(() => {
    if (process.env.NODE_ENV === "production") return
    const row = gridScrollRef.current?.querySelector<HTMLElement>(
      "tbody tr[data-search-expert-row-index]"
    )
    if (!row) return
    assertExpertGridBodyRowHeightPx(
      row,
      bodyRowHeightPx,
      config.channelLabel
    )
  }, [normalizedRows.length, virtualItems.length, bodyRowHeightPx, config.channelLabel])

  const virtualSpacerColSpan = useMemo(() => {
    let weekCells = 0
    for (const col of weekColumns) {
      weekCells += expandedWeekKeys.has(col.weekKey)
        ? Math.max(1, (dayColumnsByWeekKey[col.weekKey] ?? []).length)
        : 1
    }
    return (
      1 + searchDescriptorKeys.length + WEEK_GRID_COL_OFFSET + weekCells
    )
  }, [
    weekColumns,
    expandedWeekKeys,
    dayColumnsByWeekKey,
    searchDescriptorKeys.length,
  ])

  useEffect(() => {
    const handleDocumentPointerDown = (ev: PointerEvent) => {
      const root = gridScrollRef.current
      if (!root) return
      const target = ev.target
      if (!(target instanceof Node)) return
      if (!root.contains(target)) {
        resetTransientWeekUiState()
      }
    }
    window.addEventListener("pointerdown", handleDocumentPointerDown, true)
    return () => {
      window.removeEventListener("pointerdown", handleDocumentPointerDown, true)
    }
  }, [resetTransientWeekUiState])

  const handleCellFocus = useCallback((rowIndex: number, columnKey: string) => {
    const next = { rowIndex, columnKey }
    focusedCellRef.current = next
    setFocusedCell(next)
  }, [])

  const handleFillDown = useCallback(
    (rowIndex: number, columnKey: string, range: ExpertFillRange) => {
      const column = findDescriptorColumn(config, columnKey)
      if (!column) return
      const next = applyExpertFillDown({
        rows: normalizedRowsRef.current,
        sourceRowIndex: rowIndex,
        column,
        range,
        publisherNames: platformNames,
      })
      if (next) pushRows(next)
    },
    [config, platformNames, pushRows]
  )

  const handleWeekSpanFill = useCallback(
    (
      rowIndex: number,
      sourceStartWeekKey: string,
      sourceEndWeekKey: string,
      dragEndWeekKey: string
    ) => {
      const next = applyExpertWeekSpanFill({
        rows: normalizedRowsRef.current,
        weekKeys,
        sourceRowIndex: rowIndex,
        sourceStartWeekKey,
        sourceEndWeekKey,
        dragEndWeekKey,
      })
      if (next) pushRows(next)
    },
    [pushRows, weekKeys]
  )

  const pasteMatrixIntoGrid = useCallback(
    (matrix: string[][], source?: WeekPasteSourceOverride) => {
      if (!matrix || matrix.length === 0) return
      const copied = copiedCellsRef.current
      const internalMatch = Boolean(
        copied && clipboardMatrixMatchesCopiedPayload(matrix, copied)
      )
      const workingMatrix = internalMatch
        ? copied!.data.map((row) => row.map((cell) => String(cell ?? "")))
        : trimEmptyEdgeColumns(matrix)
      const internalSpans = internalMatch ? copied!.spans : undefined
      if (!workingMatrix.length) return
      setUnitRateDraft(null)

      // Paste is deliverables-only: silently interpreting clipboard numbers
      // as $ (or as qty while the grid displays $) would corrupt data.
      if (entryMode === "budget") {
        toast({
          variant: "destructive",
          title: "Paste is deliverables-only",
          description:
            "Switch entry mode to Deliverables to paste, or type $ amounts directly into cells.",
        })
        return
      }

      const fc = source?.focusedCell ?? focusedCellRef.current
      if (!fc) {
        toast({
          variant: "destructive",
          title: "Paste skipped",
          description:
            "Focus a cell in the grid before pasting from Excel.",
        })
        return
      }

      const anchor = anchorPasteColumnFromKey(
        fc.columnKey,
        searchDescriptorKeys,
        weekKeys
      )
      if (anchor === null) {
        toast({
          variant: "destructive",
          title: "Paste skipped",
          description:
            "Focus a cell in the grid before pasting from Excel.",
        })
        return
      }

      const fcIsWeek = weekKeys.includes(fc.columnKey)

      if (fcIsWeek) {
        const working = workingMatrix
        if (working.length === 0) return

        const nextRows: TRow[] = normalizedRows.map((r) => ({
          ...r,
          weeklyValues: { ...r.weeklyValues },
          mergedWeekSpans: [...(r.mergedWeekSpans ?? [])],
        }))

        const {
          applied,
          errorReasons,
          layout,
          usedWeekAlignmentToast,
          droppedUnfittedSpans,
        } = applyWeeklyPasteMatrixToSelection({
            matrix: working,
            weekColumns,
            anchorRow: fc.rowIndex,
            anchorWeekKey: fc.columnKey,
            weekRectSelection:
              source?.weekRectSelection ?? weekRectSelectionRef.current,
            weekStripSelection:
              source?.weekStripSelection ?? weekStripSelectionRef.current,
            weekMultiSelect: source?.weekMultiSelect ?? weekMultiSelectRef.current,
            weekKeys,
            rowCount: normalizedRows.length,
            nextRows,
            copiedSpans: internalSpans,
          })

        if (applied > 0) {
          pushRows(nextRows)
          if (usedWeekAlignmentToast) {
            toast({
              title: "Weeks aligned",
              description:
                "Pasted weeks were aligned to the closest campaign weeks.",
            })
          }
          if (layout !== "direct") {
            const spanNote = droppedUnfittedSpans
              ? " Merged spans that did not fit whole were dropped; the value was written to the first cell only."
              : ""
            if (layout === "tile") {
              toast({
                title: "Pattern repeated across selection",
                description:
                  "Clipboard values were tiled or repeated to fill the selected weeks." +
                  spanNote,
              })
            } else {
              toast({
                title: "Paste clipped to selection",
                description:
                  "Only the top-left part of the clipboard fit the selected area." +
                  spanNote,
              })
            }
          }
        }

        const uniqueErrors = [...new Set(errorReasons)]
        if (uniqueErrors.length > 0) {
          const preview = uniqueErrors.slice(0, 2).join(" ")
          toast({
            variant: "destructive",
            title: "Some pasted values were skipped",
            description: `${preview}${uniqueErrors.length > 2 ? " …" : ""}`,
          })
        }
        return
      }

      let working = trimEmptyEdgeColumns(matrix)
      if (working.length === 0) return

      const anchorRow = fc.rowIndex

      const nextRows: TRow[] = normalizedRows.map((r) => ({
        ...r,
        weeklyValues: { ...r.weeklyValues },
        mergedWeekSpans: [...(r.mergedWeekSpans ?? [])],
      }))

      let applied = 0
      const errorReasons: string[] = []

      for (let dr = 0; dr < working.length; dr++) {
        const targetRow = anchorRow + dr
        if (targetRow < 0 || targetRow >= nextRows.length) continue

        const pasteRow = working[dr] ?? []
        for (let dc = 0; dc < pasteRow.length; dc++) {
          const raw = pasteRow[dc] ?? ""
          const pasteCol = anchor + dc
          const target = resolvePasteColumn(
            pasteCol,
            searchDescriptorKeys,
            weekKeys
          )
          if (!target) continue

          const cur = nextRows[targetRow]

          if (target.kind === "week") {
            const res = parseWeeklyPasteValue(raw)
            if (!res.ok) {
              errorReasons.push(res.reason)
              continue
            }
            const sp = findMergedSpanForWeek(cur, target.weekKey, weekKeys)
            if (sp && sp.startWeekKey !== target.weekKey) {
              continue
            }
            if (sp && sp.startWeekKey === target.weekKey) {
              // Preserve merged spans in generic paste flow; empty paste zeroes quantity.
              const nextQty = res.value === "" ? 0 : (res.value as number)
              nextRows[targetRow] = {
                ...cur,
                mergedWeekSpans: (cur.mergedWeekSpans ?? []).map((s) =>
                  s.id === sp.id ? { ...s, totalQty: nextQty } : s
                ),
              }
              applied += 1
              continue
            }
            nextRows[targetRow] = {
              ...cur,
              weeklyValues: { ...cur.weeklyValues, [target.weekKey]: res.value },
            }
            applied += 1
            continue
          }

          const field = target.field as keyof TRow
          if (field === "startDate" || field === "endDate") {
            continue
          }
          if (field === "unitRate") {
            const res = parseRatePasteValue(raw)
            if (!res.ok) {
              errorReasons.push(res.reason)
              continue
            }
            nextRows[targetRow] = { ...cur, unitRate: res.value }
            applied += 1
          } else if (
            (config.billingFlagKeys as readonly string[]).includes(String(field))
          ) {
            const v = raw.trim().toLowerCase()
            const truthy =
              v === "true" || v === "1" || v === "yes" || v === "y"
            nextRows[targetRow] = {
              ...cur,
              [field]: truthy,
            } as TRow
            applied += 1
          } else if (
            findDescriptorColumn(config, String(field))?.kind ===
              "combobox-static" ||
            findDescriptorColumn(config, String(field))?.kind ===
              "combobox-dynamic"
          ) {
            const col = findDescriptorColumn(config, String(field))!
            const normalized = col.normalizePaste
              ? col.normalizePaste(raw, { publisherNames: platformNames })
              : col.kind === "combobox-dynamic"
                ? normalizeOptionPaste(
                    raw,
                    extraComboboxOptions?.[String(field)] ?? []
                  )
                : normalizeOptionPaste(raw, col.options ?? [])
            nextRows[targetRow] = {
              ...cur,
              [field]: normalized,
            } as TRow
            applied += 1
          } else if (field === config.publisherField) {
            const plt = normalizeSearchPlatformPaste(raw, platformNames)
            nextRows[targetRow] = {
              ...cur,
              [config.publisherField]: plt,
              ...publisherDependentClears,
            } as TRow
            applied += 1
          } else {
            const descCol = findDescriptorColumn(config, String(field))
            if (descCol?.kind === "combobox-sites") {
              nextRows[targetRow] = {
                ...cur,
                [field]: normalizeNamePaste(raw, siteNames),
              } as TRow
              applied += 1
            } else if (descCol?.kind === "combobox-stations") {
              nextRows[targetRow] = {
                ...cur,
                [field]: normalizeNamePaste(raw, stationNames),
              } as TRow
              applied += 1
            } else if (descCol?.kind === "combobox-titles") {
              nextRows[targetRow] = {
                ...cur,
                [field]: normalizeNamePaste(raw, titleNames),
              } as TRow
              applied += 1
            } else {
              const v = raw.trim()
              nextRows[targetRow] = { ...cur, [field]: v } as TRow
              applied += 1
            }
          }
        }
      }

      if (applied > 0) {
        pushRows(nextRows)
      }

      const uniqueErrors = [...new Set(errorReasons)]
      if (uniqueErrors.length > 0) {
        const preview = uniqueErrors.slice(0, 2).join(" ")
        toast({
          variant: "destructive",
          title: "Some pasted values were skipped",
          description: `${preview}${uniqueErrors.length > 2 ? " …" : ""}`,
        })
      }
    },
    [
      entryMode,
      normalizedRows,
      config,
      platformNames,
      siteNames,
      stationNames,
      titleNames,
      publisherDependentClears,
      searchDescriptorKeys,
      pushRows,
      toast,
      weekColumns,
      weekKeys,
      extraComboboxOptions,
    ]
  )

  const resolveCurrentWeeklyExportSelection = useCallback((): WeeklyExportSelection | null => {
    return resolveWeeklyExportSelection(
      weekRectSelectionRef.current,
      weekMultiSelectRef.current,
      weekStripSelectionRef.current,
      mergeTargetRef.current,
      focusedCellRef.current,
      weekKeys,
      normalizedRowsRef.current
    )
  }, [weekKeys])

  const commitResolvedWeeklyCut = useCallback(
    (sel: WeeklyExportSelection): boolean => {
      const next = applyWeeklyCutToRows(
        sel,
        normalizedRowsRef.current,
        weekKeys,
        dayKeysByWeekKey
      )
      if (!next) return false
      pushRows(next)
      switch (sel.kind) {
        case "rect":
        case "mergeContiguous":
          setWeekRectSelection(null)
          setWeekMultiSelect(null)
          break
        case "strip":
          setWeekStripSelection(null)
          break
        default:
          break
      }
      return true
    },
    [dayKeysByWeekKey, pushRows, weekKeys]
  )

  const closeWeekContextMenu = useCallback(() => {
    setWeekContextMenu(null)
  }, [])

  const handleWeekCellContextMenu = useCallback(
    (e: React.MouseEvent, rowIndex: number, weekKey: string) => {
      if (
        !canOpenWeekCellContextMenu({
          spanEdgeResize: spanEdgeResizeRef.current,
          fillHandleDragging: fillHandleDraggingRef.current,
          weekAreaDragActive:
            weekAreaDragRef.current != null || isSelecting,
        })
      ) {
        e.preventDefault()
        e.stopPropagation()
        return
      }
      e.preventDefault()
      e.stopPropagation()
      const sel = resolveCurrentWeeklyExportSelection()
      const target = resolveWeekCellContextMenuTarget(
        rowIndex,
        weekKey,
        sel,
        weekKeys
      )
      let capturedSel = sel
      let capturedFocus = focusedCellRef.current
      let capturedRect = weekRectSelectionRef.current
      let capturedMulti = weekMultiSelectRef.current
        ? {
            rowIndex: weekMultiSelectRef.current.rowIndex,
            keys: [...weekMultiSelectRef.current.keys],
          }
        : null
      let capturedStrip = weekStripSelectionRef.current
      if (target.action === "collapse") {
        focusedCellRef.current = target.focusedCell
        setFocusedCell(target.focusedCell)
        weekRectSelectionRef.current = target.weekRect
        setWeekRectSelection(target.weekRect)
        setWeekMultiSelect(null)
        setWeekStripSelection(null)
        lastWeekAnchorRef.current = { rowIndex, weekKey }
        capturedSel = { kind: "rect", rect: target.weekRect }
        capturedFocus = target.focusedCell
        capturedRect = target.weekRect
        capturedMulti = null
        capturedStrip = null
      }
      setWeekContextMenu({
        x: e.clientX,
        y: e.clientY,
        returnFocusTo:
          e.target instanceof HTMLElement
            ? e.target
            : (e.currentTarget as HTMLElement),
        selection: capturedSel,
        focusedCell: capturedFocus,
        weekRectSelection: capturedRect,
        weekMultiSelect: capturedMulti,
        weekStripSelection: capturedStrip,
      })
    },
    [isSelecting, resolveCurrentWeeklyExportSelection, weekKeys]
  )

  const pasteFromWeekContextMenu = useCallback(
    (menu: WeekCellContextMenuState) => {
      void (async () => {
        if (!menu.focusedCell) {
          toast({
            variant: "destructive",
            title: "Paste skipped",
            description: WEEK_CELL_CONTEXT_MENU_NO_SELECTION_REASON,
          })
          return
        }
        const pasteSource: WeekPasteSourceOverride = {
          focusedCell: menu.focusedCell,
          weekRectSelection: menu.weekRectSelection,
          weekStripSelection: menu.weekStripSelection,
          weekMultiSelect: menu.weekMultiSelect,
        }
        const matrix = await readClipboardMatrixAsync()
        if (!matrix?.length) {
          toast({
            variant: "destructive",
            title: "Paste unavailable",
            description: WEEK_CELL_CONTEXT_MENU_PASTE_UNAVAILABLE_REASON,
          })
          return
        }
        pasteMatrixIntoGrid(matrix, pasteSource)
      })()
    },
    [pasteMatrixIntoGrid, toast]
  )

  const deleteFromWeekContextMenu = useCallback(
    (sel: WeeklyExportSelection | null) => {
      const req = requireWeeklyMenuSelection(sel)
      if (!req.ok) {
        toast({
          variant: "destructive",
          title: "Delete skipped",
          description: req.reason,
        })
        return
      }
      commitResolvedWeeklyCut(req.selection)
    },
    [commitResolvedWeeklyCut, toast]
  )

  const handleWeekCellDeleteOrBackspace = useCallback(
    (e: KeyboardEvent<HTMLElement>): boolean => {
      if (e.key !== "Delete" && e.key !== "Backspace") return false
      const sel = resolveCurrentWeeklyExportSelection()
      if (!weeklySelectionStealsDelete(sel, weekKeys)) return false
      e.preventDefault()
      e.stopPropagation()
      if (sel) commitResolvedWeeklyCut(sel)
      return true
    },
    [
      commitResolvedWeeklyCut,
      resolveCurrentWeeklyExportSelection,
      weekKeys,
    ]
  )

  const copySelectedWeekRangeToClipboard = useCallback(async (
    sel: WeeklyExportSelection | null = resolveCurrentWeeklyExportSelection()
  ): Promise<boolean> => {
    const rows = normalizedRowsRef.current
    if (!sel) return false
    const text = buildWeeklyExportTsv(sel, rows, weekKeys)
    if (!text) return false
    try {
      await navigator.clipboard.writeText(text)
      const payload = buildSearchCopiedCells(sel, rows, weekKeys, text)
      if (payload) setCopiedCells(payload)
      return true
    } catch {
      return false
    }
  }, [resolveCurrentWeeklyExportSelection, weekKeys])

  const cutSelectedWeekRangeToClipboard = useCallback(async (
    sel: WeeklyExportSelection | null = resolveCurrentWeeklyExportSelection()
  ): Promise<boolean> => {
    const rows = normalizedRowsRef.current
    if (!sel) return false
    const text = buildWeeklyExportTsv(sel, rows, weekKeys)
    if (!text) return false
    try {
      await navigator.clipboard.writeText(text)
      const payload = buildSearchCopiedCells(sel, rows, weekKeys, text)
      if (payload) setCopiedCells(payload)
    } catch {
      toast({
        variant: "destructive",
        title: "Copy failed",
        description:
          "The selection was cleared, but it could not be copied to the clipboard.",
      })
    }
    commitResolvedWeeklyCut(sel)
    return true
  }, [
    commitResolvedWeeklyCut,
    resolveCurrentWeeklyExportSelection,
    toast,
    weekKeys,
  ])

  const copyFromWeekContextMenu = useCallback(
    (sel: WeeklyExportSelection | null) => {
      const req = requireWeeklyMenuSelection(sel)
      if (!req.ok) {
        toast({
          variant: "destructive",
          title: "Copy skipped",
          description: req.reason,
        })
        return
      }
      void (async () => {
        const ok = await copySelectedWeekRangeToClipboard(req.selection)
        if (!ok) {
          toast({
            variant: "destructive",
            title: "Copy failed",
            description: "The selection could not be copied to the clipboard.",
          })
        }
      })()
    },
    [copySelectedWeekRangeToClipboard, toast]
  )

  const cutFromWeekContextMenu = useCallback(
    (sel: WeeklyExportSelection | null) => {
      const req = requireWeeklyMenuSelection(sel)
      if (!req.ok) {
        toast({
          variant: "destructive",
          title: "Cut skipped",
          description: req.reason,
        })
        return
      }
      void (async () => {
        const ok = await cutSelectedWeekRangeToClipboard(req.selection)
        if (!ok) {
          toast({
            variant: "destructive",
            title: "Cut skipped",
            description: "The selection could not be cut.",
          })
        }
      })()
    },
    [cutSelectedWeekRangeToClipboard, toast]
  )

  const handlePasteCapture = useCallback(
    (e: React.ClipboardEvent) => {
      if (suppressNextPasteApplyRef.current) {
        suppressNextPasteApplyRef.current = false
        e.preventDefault()
        e.stopPropagation()
        return
      }
      e.preventDefault()
      e.stopPropagation()

      const plainText = e.clipboardData.getData("text/plain")
      const plainMatrix = parseClipboardToMatrix(plainText)
      let matrix =
        plainMatrix.length > 0
          ? plainMatrix
          : clipboardMatrixFromDataTransfer(e.clipboardData)
      if (!matrix || matrix.length === 0) return
      pasteMatrixIntoGrid(matrix)
    },
    [pasteMatrixIntoGrid]
  )

  const handleGridKeyDownCapture = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      const root = gridScrollRef.current
      if (!root) return
      const t = e.target
      if (!(t instanceof Node) || !root.contains(t)) return

      const mod = e.ctrlKey || e.metaKey
      if (!mod) return

      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key

      if (key === "c") {
        const sel = resolveCurrentWeeklyExportSelection()
        if (sel) {
          e.preventDefault()
          e.stopPropagation()
          void copySelectedWeekRangeToClipboard()
        }
        return
      }

      if (key === "x") {
        const sel = resolveCurrentWeeklyExportSelection()
        if (sel) {
          e.preventDefault()
          e.stopPropagation()
          void cutSelectedWeekRangeToClipboard()
        }
        return
      }

      if (key === "v") {
        const fc = focusedCellRef.current
        const fcIsWeek = Boolean(
          fc && weekKeys.includes(fc.columnKey)
        )

        if (!fcIsWeek) {
          return
        }

        e.preventDefault()
        e.stopPropagation()
        suppressNextPasteApplyRef.current = true
        window.setTimeout(() => {
          if (suppressNextPasteApplyRef.current) {
            suppressNextPasteApplyRef.current = false
          }
        }, 0)
        void (async () => {
          const matrix = await readClipboardMatrixAsync()
          if (!matrix?.length) return
          pasteMatrixIntoGrid(matrix)
        })()
      }
    },
    [
      copySelectedWeekRangeToClipboard,
      cutSelectedWeekRangeToClipboard,
      pasteMatrixIntoGrid,
      resolveCurrentWeeklyExportSelection,
      weekKeys,
    ]
  )

  const handleCopyCapture = useCallback(
    (e: React.ClipboardEvent) => {
      const rows = normalizedRowsRef.current
      const sel = resolveCurrentWeeklyExportSelection()
      if (!sel) return
      const text = buildWeeklyExportTsv(sel, rows, weekKeys)
      if (!text) return
      e.preventDefault()
      e.stopPropagation()
      e.clipboardData.setData("text/plain", text)
      void navigator.clipboard.writeText(text).catch(() => {})
      const payload = buildSearchCopiedCells(sel, rows, weekKeys, text)
      if (payload) setCopiedCells(payload)
    },
    [resolveCurrentWeeklyExportSelection, weekKeys]
  )

  const handleCutCapture = useCallback(
    (e: React.ClipboardEvent) => {
      const rows = normalizedRowsRef.current
      const sel = resolveCurrentWeeklyExportSelection()
      if (!sel) return
      const text = buildWeeklyExportTsv(sel, rows, weekKeys)
      if (!text) return
      e.preventDefault()
      e.stopPropagation()
      e.clipboardData.setData("text/plain", text)
      void navigator.clipboard.writeText(text).catch(() => {})
      const payload = buildSearchCopiedCells(sel, rows, weekKeys, text)
      if (payload) setCopiedCells(payload)
      commitResolvedWeeklyCut(sel)
    },
    [commitResolvedWeeklyCut, resolveCurrentWeeklyExportSelection, weekKeys]
  )

  const containerTotals = useMemo(() => {
    let sumQty = 0
    const perWeek: Record<string, number> = {}
    for (const k of weekKeys) perWeek[k] = 0
    const lines: Parameters<typeof campaignTotals>[0] = []

    for (const row of normalizedRows) {
      const budgetIncludesFees = !!row.budgetIncludesFees
      const clientPaysForMedia = !!row.clientPaysForMedia
      const buyType = row.buyType ?? undefined
      lines.push({
        buyType,
        budgetIncludesFees,
        clientPaysForMedia,
        bursts: [
          {
            budget: expertRowBudget(row, weekKeys, feePercent),
            buyType,
            budgetIncludesFees,
            clientPaysForMedia,
          },
        ],
      })
      for (const k of weekKeys) {
        const q = parseNum(row.weeklyValues[k])
        perWeek[k] += q
        sumQty += q
      }
      // Day-detailed weeks keep an empty week cell; their qty lives in dailyValues.
      if (row.dailyValues) {
        for (const k of weekKeys) {
          for (const dk of dayKeysByWeekKey[k] ?? []) {
            const dv = row.dailyValues[dk]
            if (dv === "" || dv === undefined) continue
            const q = parseNum(dv)
            perWeek[k] += q
            sumQty += q
          }
        }
      }
      for (const span of row.mergedWeekSpans ?? []) {
        const q = span.totalQty
        if (!Number.isFinite(q) || q === 0) continue
        sumQty += q
        const spread = spreadMergedSpanAcrossWeekColumns(
          span,
          weekColumns,
          campaignStartDate,
          campaignEndDate
        )
        const parts = Object.entries(spread)
        if (parts.length === 0) {
          if (span.startWeekKey in perWeek) perWeek[span.startWeekKey] += q
          continue
        }
        for (const [key, part] of parts) {
          if (key in perWeek) perWeek[key] += part
        }
      }
    }

    const money = campaignTotals(lines, { feePct: feePercent })

    return {
      sumNet: fromCents(money.mediaCents),
      sumQty,
      perWeek,
      fee: fromCents(money.feeCents),
      totalWithFee: fromCents(money.totalCents),
    }
  }, [
    campaignEndDate,
    campaignStartDate,
    dayKeysByWeekKey,
    feePercent,
    normalizedRows,
    weekColumns,
    weekKeys,
  ])

  const descriptorHeadLabels = useMemo(
    () => expertGridDescriptorHeadLabels(config, showBillingCols),
    [config, showBillingCols]
  )

  const colIndexOf = useCallback(
    (key: string) => searchDescriptorKeys.indexOf(key),
    [searchDescriptorKeys]
  )

  const campaignRangeLabel = `${format(campaignStartDate, "MMM d, yyyy")} – ${format(campaignEndDate, "MMM d, yyyy")}`

  /** Shared layout fingerprint — changes here re-render every memoised row. */
  const layoutSig = useMemo(() => {
    const expanded = [...expandedWeekKeys].sort().join(",")
    const widths = Object.keys(weekColumnWidths)
      .sort()
      .map((k) => `${k}:${weekColumnWidths[k]}`)
      .join(",")
    return [
      entryMode,
      showBillingCols ? "1" : "0",
      expanded,
      widths,
      String(feePercent),
      weekKeys.join(","),
      descriptorColWidths.join(","),
      // Selection overlays span rows — bump all rows when the area selection changes.
      weekStripSelection
        ? `ss:${weekStripSelection.rowIndex}`
        : "",
      weekMultiSelect
        ? `ms:${weekMultiSelect.rowIndex}:${weekMultiSelect.keys.join(",")}`
        : "",
      weekRectSelection
        ? `wr:${weekRectSelection.rowStart}:${weekRectSelection.rowEnd}:${weekRectSelection.weekKeyStart}:${weekRectSelection.weekKeyEnd}`
        : "",
      multiCellSelection
        ? `mc:${multiCellSelection.startRow}:${multiCellSelection.endRow}:${multiCellSelection.startCol}:${multiCellSelection.endCol}`
        : "",
      pendingMergeSelection
        ? `pm:${pendingMergeSelection.rowIndex}:${pendingMergeSelection.keys.join(",")}`
        : "",
      weekDragSource ? `wds:${weekDragSource.rowIndex}:${weekDragSource.weekKey}` : "",
      copiedCells ? "copy" : "",
      isSelecting ? "sel" : "",
    ].join("|")
  }, [
    copiedCells,
    descriptorColWidths,
    entryMode,
    expandedWeekKeys,
    feePercent,
    isSelecting,
    multiCellSelection,
    pendingMergeSelection,
    showBillingCols,
    weekColumnWidths,
    weekDragSource,
    weekKeys,
    weekMultiSelect,
    weekRectSelection,
    weekStripSelection,
  ])

  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex h-full min-h-0 flex-col">
      <Card className="relative flex min-h-0 flex-1 flex-col overflow-hidden border-0 shadow-md">
        {spanEdgeResize ? (
          <div
            className="pointer-events-none fixed z-eg-hint rounded-md border border-border bg-background px-2 py-1 text-xs tabular-nums shadow-md"
            style={{
              left: spanEdgeResize.clientX + 12,
              top: spanEdgeResize.clientY - 28,
            }}
          >
            {spanEdgeResize.mode === "day" ? (
              <>
                {spanEdgeResize.deltaDays > 0
                  ? `+${spanEdgeResize.deltaDays}`
                  : spanEdgeResize.deltaDays}{" "}
                d
              </>
            ) : (
              <>
                {spanEdgeResize.deltaWeeks > 0
                  ? `+${spanEdgeResize.deltaWeeks}`
                  : spanEdgeResize.deltaWeeks}{" "}
                wk
              </>
            )}
          </div>
        ) : null}
        <div className="flex min-h-0 min-w-0 flex-1 flex-row">
          <div
            className="w-1 shrink-0 self-stretch"
            style={{ backgroundColor: MEDIA_ACCENT_HEX }}
            aria-hidden
          />
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <CardHeader className="flex shrink-0 flex-row flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-muted/5 pb-3">
          <CardTitle className="text-base font-semibold tracking-tight">
            {config.channelLabel} Media — Expert Schedule
          </CardTitle>
          <div className="flex flex-wrap items-center gap-3">
            <div
              className="flex items-center gap-0.5 rounded-md border border-border/60 p-0.5"
              role="group"
              aria-label="Cell entry mode"
            >
              <Button
                type="button"
                size="sm"
                variant={entryMode === "deliverables" ? "secondary" : "ghost"}
                className="h-7 px-2 text-xs"
                title="Enter deliverable quantities per week (spots, impressions, clicks, etc.)."
                onClick={() => {
                  setEntryMode("deliverables")
                  setBudgetDraft(null)
                }}
              >
                Deliverables
              </Button>
              <Button
                type="button"
                size="sm"
                variant={entryMode === "budget" ? "secondary" : "ghost"}
                className="h-7 px-2 text-xs"
                title="Enter $ amounts per week; converted to deliverables via the row unit rate. Stored as deliverables."
                onClick={() => {
                  setEntryMode("budget")
                  setBudgetDraft(null)
                }}
              >
                $ Budget
              </Button>
            </div>
            <div className="flex items-center gap-2">
              <Label htmlFor="search-expert-row-count" className="sr-only">Add rows count</Label>
              <Input
                id="search-expert-row-count"
                type="number"
                min={1}
                max={500}
                title="How many empty rows to append (1–500)."
                className="w-16 h-8 border-0 bg-transparent text-sm shadow-none focus-visible:ring-2 focus-visible:ring-ring"
                value={rowCountInput}
                onChange={(e) => setRowCountInput(e.target.value.replace(/\D/g, ""))}
                onBlur={handleRowCountBlur}
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addRow}
              title="How many empty rows to append (1–500)."
            >
              <Plus className="mr-1 h-4 w-4" />
              {`Add ${Math.max(1, Math.min(500, Number.parseInt(rowCountInput || "1", 10) || 1))} rows`}
            </Button>
            {config.billingFlagKeys.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-xs text-muted-foreground"
                title="Show or hide fee / media / total billing columns on the schedule."
                onClick={() => setShowBillingCols((v) => !v)}
              >
                {showBillingCols ? "Hide" : "Show"} billing columns
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="flex min-h-0 flex-1 flex-col space-y-4 overflow-hidden pt-5">
          <div className="flex shrink-0 flex-wrap items-baseline justify-between gap-2 text-sm">
            <p className="text-muted-foreground">
              <span className="font-medium text-foreground">Campaign</span>{" "}
              <span className="tabular-nums">{campaignRangeLabel}</span>
              <span className="mx-1.5 text-border">·</span>
              <span>{weekColumns.length} week columns</span>
            </p>
          </div>

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border/80 bg-card/30 shadow-sm">
            <div className="flex shrink-0 items-center border-b border-border/60 bg-card/60 px-3 py-1.5">
              <ExpertGridWeekCommencesBar
                weekStartsOn={weekStartsOn}
                onWeekStartsOnChange={handleWeekStartsOnChange}
              />
            </div>
            {normalizedRows.length === 0 ? (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-6 py-14 text-center">
                <div
                  className="rounded-full border border-border/60 p-3 text-muted-foreground/45"
                  style={{ backgroundColor: rgbaFromHex(MEDIA_ACCENT_HEX, 0.06) }}
                  aria-hidden
                >
                  <Grid3x3 className="h-8 w-8" strokeWidth={1.25} />
                </div>
                <div className="space-y-2 max-w-md">
                  <p className="text-sm font-medium text-foreground">
                    No expert schedule rows
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Add a row to enter buy details and weekly quantities, or
                    return to Standard mode to build line items first—switching
                    to Expert again will map them into this grid.
                  </p>
                </div>
                <Button type="button" size="sm" onClick={addRow}>
                  <Plus className="mr-1 h-4 w-4" />
                  Add first row
                </Button>
              </div>
            ) : (
              <div
                ref={gridScrollRef}
                className="relative h-full min-h-0 min-w-0 flex-1 overflow-x-auto overflow-y-auto overscroll-contain [scrollbar-gutter:stable]"
                style={{
                  ["--eg-body-row-height" as string]: `${bodyRowHeightPx}px`,
                }}
                onKeyDownCapture={handleGridKeyDownCapture}
                onPasteCapture={handlePasteCapture}
                onCopyCapture={handleCopyCapture}
                onCutCapture={handleCutCapture}
                onFocusCapture={handleDescriptorFocusCapture}
                onBlurCapture={handleDescriptorBlurCapture}
                data-expert-grid={domGridId}
                data-search-expert-grid-scroll=""
                data-eg-descriptor-mode={descriptorMode}
              >
                <table className={EXPERT_GRID_TABLE_CLASS}>
                  <thead ref={theadRef} className="[&_tr]:border-b-0">
                    <tr>
                      <ExpertGridRowReorderHeaderCell
                        className={stickyThCorner("text-center")}
                        style={stickyStyleReorderHeader}
                      >
                        <ExpertGridDescriptorPinButton
                          pinned={descriptorPinned}
                          onCycle={cycleDescriptorPin}
                        />
                      </ExpertGridRowReorderHeaderCell>
                      {descriptorHeadLabels.map((label, i) => (
                        <th
                          key={`h-${i}`}
                          className={cn(
                            stickyThCorner(
                              i === descriptorHeadLabels.length - 1
                                ? SEARCH_EXPERT_WEEK_SCROLLER_EDGE
                                : undefined
                            ),
                            expertGridStickyZeroWidthClass(descriptorColWidths[i])
                          )}
                          style={stickyStyleHeaderCorner(i)}
                          data-eg-descriptor-cell=""
                          aria-hidden={
                            (descriptorColWidths[i] ?? 0) === 0 ? true : undefined
                          }
                        >
                          {(() => {
                            const descKey = searchDescriptorKeys[i]
                            const tipCol = descKey
                              ? [...config.descriptorCore, ...config.descriptorTail].find(
                                  (c) => c.key === descKey
                                )
                              : undefined
                            if (tipCol?.headerTooltip) {
                              return (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <span className="cursor-help">{label}</span>
                                  </TooltipTrigger>
                                  <TooltipContent side="bottom" className="max-w-xs text-xs">
                                    {tipCol.headerTooltip}
                                  </TooltipContent>
                                </Tooltip>
                              )
                            }
                            return <ExpertGridBillingHeaderLabel label={label} />
                          })()}
                        </th>
                      ))}
                      {weekColumns.map((col) => {
                        const dayCols = expandedWeekKeys.has(col.weekKey)
                          ? dayColumnsByWeekKey[col.weekKey] ?? []
                          : []
                        if (dayCols.length > 0) {
                          // Expanded week — one narrow header per campaign day.
                          return dayCols.map((dayCol, di) => (
                            <th
                              key={`${col.weekKey}-${dayCol.dayKey}`}
                              className={cn(stickyThWeek, "relative")}
                              style={{
                                width: DAY_COL_WIDTH_PX,
                                minWidth: DAY_COL_WIDTH_PX,
                                maxWidth: DAY_COL_WIDTH_PX,
                                boxSizing: "border-box",
                                ...searchExpertHeaderCellBgStyle,
                              }}
                              title={`${col.labelFull} — ${dayCol.dayKey}`}
                            >
                              <span className="flex min-h-[3rem] w-full cursor-default items-center justify-center px-0.5 py-1">
                                <span className="text-[10px] font-semibold uppercase leading-snug tracking-wide text-muted-foreground tabular-nums">
                                  {dayCol.labelShort}
                                </span>
                              </span>
                              {di === 0 ? (
                                <button
                                  type="button"
                                  aria-label={`Collapse ${col.labelShort} back to one week column`}
                                  title={`Collapse ${col.labelShort} back to one week column`}
                                  className="absolute left-0 top-0 z-10 flex h-6 w-6 items-center justify-center rounded-sm border border-border/50 bg-background/90 text-muted-foreground shadow-e0 transition-colors hover:bg-muted hover:text-foreground"
                                  onMouseDown={(e) => {
                                    e.preventDefault()
                                    e.stopPropagation()
                                  }}
                                  onClick={(e) => {
                                    e.preventDefault()
                                    e.stopPropagation()
                                    toggleWeekExpanded(col.weekKey)
                                  }}
                                >
                                  <ChevronsRightLeft className="h-3.5 w-3.5" />
                                </button>
                              ) : null}
                            </th>
                          ))
                        }
                        return (
                          <th
                            key={col.weekKey}
                            className={cn(stickyThWeek, "relative")}
                            style={{
                              ...weekColStyle(col.weekKey, weekColumnWidths),
                              ...searchExpertHeaderCellBgStyle,
                            }}
                            title={col.labelFull}
                          >
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  aria-label={`Expand ${col.labelShort} into day columns`}
                                  title={`Expand ${col.labelShort} into day columns`}
                                  className="flex min-h-[3rem] w-full cursor-pointer items-center justify-center gap-1 px-5 py-1 text-center transition-colors hover:bg-muted/40"
                                  onMouseDown={(e) => {
                                    e.preventDefault()
                                    e.stopPropagation()
                                  }}
                                  onClick={(e) => {
                                    e.preventDefault()
                                    e.stopPropagation()
                                    toggleWeekExpanded(col.weekKey)
                                  }}
                                >
                                  <ChevronsLeftRight
                                    className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                                    aria-hidden
                                  />
                                  <span className="text-[11px] font-semibold uppercase leading-snug tracking-wider text-foreground tabular-nums">
                                    {col.labelShort}
                                  </span>
                                </button>
                              </TooltipTrigger>
                              <TooltipContent
                                side="bottom"
                                className="max-w-xs text-xs"
                              >
                                {col.labelFull} — click to expand into days
                              </TooltipContent>
                            </Tooltip>
                            <button
                              type="button"
                              aria-label={`Expand ${col.labelShort} into day columns`}
                              title={`Expand ${col.labelShort} into day columns`}
                              className="absolute left-0 top-0 z-10 flex h-6 w-6 items-center justify-center rounded-sm border border-border/50 bg-background/90 text-muted-foreground shadow-e0 transition-colors hover:bg-muted hover:text-foreground"
                              onMouseDown={(e) => {
                                e.preventDefault()
                                e.stopPropagation()
                              }}
                              onClick={(e) => {
                                e.preventDefault()
                                e.stopPropagation()
                                toggleWeekExpanded(col.weekKey)
                              }}
                            >
                              <ChevronsLeftRight className="h-3.5 w-3.5" />
                            </button>
                            <ExpertGridWeekResizeHandle
                              weekKey={col.weekKey}
                              currentWidth={weekColumnWidths[col.weekKey] ?? SEARCH_EXPERT_WEEK_COL_WIDTH_PX}
                              onResize={setWeekColumnWidth}
                            />
                          </th>
                        )
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const renderScheduleRow = (
                        row: TRow,
                        rowIndex: number
                      ) => {
                      const rowMergeMapForRow =
                        rowMergeMaps[rowIndex] ??
                        ({
                          anchorByWeekKey: {},
                          interiorByWeekKey: {},
                          spanById: {},
                          spanMetaByAnchorWeekKey: {},
                        } as SearchRowMergeMap)
                      const rowUiSig = [
                        isDropTarget(rowIndex) ? "1" : "0",
                        dragRowIndex === rowIndex ? "1" : "0",
                        weekDragOver?.rowIndex === rowIndex
                          ? `wo:${weekDragOver.weekKey}:${weekDragOver.valid ? 1 : 0}`
                          : "",
                        focusedCell?.rowIndex === rowIndex
                          ? `f:${focusedCell.columnKey}`
                          : "",
                        budgetDraft?.rowIndex === rowIndex
                          ? `bd:${budgetDraft.cellKey}:${budgetDraft.text}`
                          : "",
                        unitRateDraft?.rowIndex === rowIndex
                          ? `ur:${unitRateDraft.text}`
                          : "",
                        mergeSpanHighlightPulse?.rowIndex === rowIndex
                          ? `mp:${mergeSpanHighlightPulse.startWeekKey}:${mergeSpanHighlightPulse.endWeekKey}`
                          : "",
                      ].join("|")
                      return (
                        <MemoExpertGridRow
                          key={row.id}
                          row={row}
                          rowIndex={rowIndex}
                          rowMergeMap={rowMergeMapForRow}
                          layoutSig={layoutSig}
                          rowUiSig={rowUiSig}
                          render={() => {
                      const net = expertRowNetMedia(row, weekKeys, feePercent)
                      const qtySum = expertRowQuantitySum(row, weekKeys)
                      const rowUnitRate = parseNum(row.unitRate)
                      const rowBudgetFees = {
                        budgetIncludesFees: !!row.budgetIncludesFees,
                        feePct: feePercent,
                      }
                      const rowBudgetEntryOk = rowSupportsBudgetEntry(
                        row.buyType,
                        rowUnitRate
                      )
                      const netMediaTooltip = expertRowNetMediaTooltip(row, qtySum)
                      const stripe =
                        rowIndex % 2 === 1 ? "bg-muted/10" : ""
                      const stripeStyle =
                        rowIndex % 2 === 0
                          ? {
                              backgroundColor: rgbaFromHex(
                                MEDIA_ACCENT_HEX,
                                0.03
                              ),
                            }
                          : undefined
                      const grossCol = searchDescriptorKeys.length
                      const actionsCol = searchDescriptorKeys.length + 1
                      const sigmaCol = searchDescriptorKeys.length + 2
                      return (
                        <tr
                          className={cn(
                            stripe,
                            EXPERT_GRID_ROW_CLASS,
                            isDropTarget(rowIndex) &&
                              "bg-primary/10 ring-1 ring-inset ring-primary/40"
                          )}
                          {...expertGridRowZebraProps(rowIndex)}
                          data-search-expert-row-index={rowIndex}
                          style={{
                            ...stripeStyle,
                            height: bodyRowHeightPx,
                            maxHeight: bodyRowHeightPx,
                          }}
                          {...rowDropProps(rowIndex)}
                        >
                          <ExpertGridRowReorderCell
                            rowIndex={rowIndex}
                            handleProps={handleProps(rowIndex)}
                            isDragging={dragRowIndex === rowIndex}
                            incompleteReasons={
                              isExpertRowIncomplete(row)
                                ? expertRowIncompleteReasons(row)
                                : undefined
                            }
                            className={stickyTd(0, "text-center")}
                            style={stickyStyleReorderBody}
                          />
                          {bodyDescriptorColumns.map((col) => {
                            const ci = colIndexOf(col.key)
                            if (ci < 0) return null
                            const cellId = expertGridCellId(domGridId, rowIndex, ci)
                            const showFillHandle =
                              focusedCell?.rowIndex === rowIndex &&
                              focusedCell?.columnKey === col.key &&
                              !col.readOnly &&
                              col.kind !== "checkbox-billing"
                            const isCompactRowLabel =
                              descriptorMode === "compact" &&
                              col.key === config.rowLabelKey
                            const descriptorTdAttrs = stickyDescriptorTdAttrs(
                              ci,
                              cn(
                                (showFillHandle || isCompactRowLabel) &&
                                  "relative",
                                isCompactRowLabel &&
                                  "[&>:not([data-eg-compact-chrome])]:opacity-0"
                              )
                            )
                            const fillHandleNode = showFillHandle ? (
                              <ExpertGridFillHandle
                                onFillAllBelow={() =>
                                  handleFillDown(rowIndex, col.key, {
                                    mode: "all-below",
                                  })
                                }
                                onFillDrag={(rowCount) =>
                                  handleFillDown(rowIndex, col.key, {
                                    mode: "drag",
                                    rowCount,
                                  })
                                }
                                onDraggingChange={(dragging) => {
                                  fillHandleDraggingRef.current = dragging
                                }}
                              />
                            ) : null
                            const compactRowLabelChrome = isCompactRowLabel ? (
                              <ExpertGridCompactRowLabelChrome
                                labelText={getRowString(row, col.key)}
                                onDuplicate={() => duplicateRow(rowIndex)}
                                onDelete={() => deleteRow(rowIndex)}
                                deleteDisabled={normalizedRows.length <= 1}
                              />
                            ) : null
                            if (col.kind === "checkbox-billing") {
                              return (
                                <td
                                  key={col.key}
                                  {...descriptorTdAttrs}
                                >
                                  {compactRowLabelChrome}
                                  {fillHandleNode}
                                  <div className="flex h-8 items-center justify-center overflow-hidden">
                                    <Checkbox
                                      id={cellId}
                                      checked={getRowBoolean(row, col.key)}
                                      onCheckedChange={(v) =>
                                        updateRow(rowIndex, {
                                          [col.key]: v === true,
                                        } as Partial<TRow>)
                                      }
                                      onFocus={() =>
                                        handleCellFocus(rowIndex, col.key)
                                      }
                                      onKeyDown={(e) =>
                                        handleGridInputKeyDown(rowIndex, ci, e)
                                      }
                                    />
                                  </div>
                                </td>
                              )
                            }
                            if (col.kind === "date-start") {
                              return (
                                <td
                                  key={col.key}
                                  {...descriptorTdAttrs}
                                >
                                  {compactRowLabelChrome}
                                  {fillHandleNode}
                                  <SingleDatePicker
                                    id={cellId}
                                    value={parseRowYmd(row.startDate)}
                                    onChange={(d) =>
                                      handleRowEdgeDatePick(rowIndex, "start", d)
                                    }
                                    aria-label={`Start date, row ${rowIndex + 1}`}
                                    calendarContext="media-burst"
                                    mediaBurstRole="start"
                                    campaignStartDate={campaignStartDate}
                                    campaignEndDate={campaignEndDate}
                                    align="start"
                                    burstRange={{
                                      start: parseRowYmd(row.startDate),
                                      end: parseRowYmd(row.endDate),
                                      onRange: (a, b) => handleRowRangePick(rowIndex, a, b),
                                    }}
                                    className="h-8 w-full border-0 bg-transparent px-0 text-[11px] text-muted-foreground shadow-none focus-within:ring-1 focus-within:ring-offset-0 [&>button]:hidden"
                                    title={row.startDate}
                                  />
                                </td>
                              )
                            }
                            if (col.kind === "date-end") {
                              return (
                                <td
                                  key={col.key}
                                  {...descriptorTdAttrs}
                                >
                                  {compactRowLabelChrome}
                                  {fillHandleNode}
                                  <SingleDatePicker
                                    id={cellId}
                                    value={parseRowYmd(row.endDate)}
                                    onChange={(d) =>
                                      handleRowEdgeDatePick(rowIndex, "end", d)
                                    }
                                    aria-label={`End date, row ${rowIndex + 1}`}
                                    calendarContext="media-burst"
                                    mediaBurstRole="end"
                                    campaignStartDate={campaignStartDate}
                                    campaignEndDate={campaignEndDate}
                                    align="start"
                                    burstRange={{
                                      start: parseRowYmd(row.startDate),
                                      end: parseRowYmd(row.endDate),
                                      onRange: (a, b) => handleRowRangePick(rowIndex, a, b),
                                    }}
                                    className="h-8 w-full border-0 bg-transparent px-0 text-[11px] text-muted-foreground shadow-none focus-within:ring-1 focus-within:ring-offset-0 [&>button]:hidden"
                                    title={row.endDate}
                                  />
                                  <EndDateOrderMessage start={row.startDate} end={row.endDate} />
                                </td>
                              )
                            }
                            if (col.kind === "combobox-publishers") {
                              const pubVal = getRowString(row, col.key)
                              return (
                                <td
                                  key={col.key}
                                  {...descriptorTdAttrs}
                                >
                                  {compactRowLabelChrome}
                                  {fillHandleNode}
                                  <Combobox
                                    id={cellId}
                                    options={platformComboboxOptions}
                                    value={pubVal}
                                    onValueChange={(v) =>
                                      updateRow(rowIndex, {
                                        [col.key]: v,
                                        ...publisherDependentClears,
                                      } as Partial<TRow>)
                                    }
                                    placeholder="Select"
                                    searchPlaceholder={
                                      config.publisherField === "network"
                                        ? "Search networks…"
                                        : config.publisherField === "publisher"
                                          ? "Search publishers…"
                                          : "Search platforms…"
                                    }
                                    emptyText={
                                      platformNames.length === 0
                                        ? config.publisherField === "network"
                                          ? "No networks."
                                          : config.publisherField === "publisher"
                                            ? "No publishers."
                                            : "No platforms."
                                        : "No match."
                                    }
                                    buttonClassName="h-8 border-0 bg-transparent px-1 text-xs shadow-none focus-visible:ring-1"
                                    onTriggerFocus={() =>
                                      handleCellFocus(rowIndex, col.key)
                                    }
                                    onOpenChange={(open) => {
                                      if (open) {
                                        handleCellFocus(rowIndex, col.key)
                                      } else {
                                        tryFuzzyMatch(rowIndex, col.key, pubVal)
                                      }
                                    }}
                                  />
                                </td>
                              )
                            }
                            if (col.kind === "combobox-sites") {
                              const siteVal = getRowString(row, col.key)
                              const siteOpts = siteComboboxOptionsForRow(row)
                              const pubVal = getRowString(row, config.publisherField)
                              return (
                                <td
                                  key={col.key}
                                  {...descriptorTdAttrs}
                                >
                                  {compactRowLabelChrome}
                                  {fillHandleNode}
                                  <Combobox
                                    id={cellId}
                                    options={siteOpts}
                                    value={siteVal}
                                    onValueChange={(v) =>
                                      updateRow(rowIndex, {
                                        [col.key]: v,
                                      } as Partial<TRow>)
                                    }
                                    placeholder="Select"
                                    searchPlaceholder="Search sites…"
                                    emptyText={
                                      pubVal.trim() && siteOpts.length === 0
                                        ? "No sites for this publisher."
                                        : siteNames.length === 0
                                          ? "No sites."
                                          : "No match."
                                    }
                                    buttonClassName="h-8 border-0 bg-transparent px-1 text-xs shadow-none focus-visible:ring-1"
                                    onTriggerFocus={() =>
                                      handleCellFocus(rowIndex, col.key)
                                    }
                                    onOpenChange={(open) => {
                                      if (open) {
                                        handleCellFocus(rowIndex, col.key)
                                      } else {
                                        tryFuzzyMatch(rowIndex, col.key, siteVal)
                                      }
                                    }}
                                  />
                                </td>
                              )
                            }
                            if (col.kind === "combobox-stations") {
                              const stationVal = getRowString(row, col.key)
                              return (
                                <td
                                  key={col.key}
                                  {...descriptorTdAttrs}
                                >
                                  {compactRowLabelChrome}
                                  {fillHandleNode}
                                  <Combobox
                                    id={cellId}
                                    options={stationComboboxOptions}
                                    value={stationVal}
                                    onValueChange={(v) =>
                                      updateRow(rowIndex, {
                                        [col.key]: v,
                                      } as Partial<TRow>)
                                    }
                                    placeholder="Select"
                                    searchPlaceholder="Search stations…"
                                    emptyText={
                                      stationNames.length === 0
                                        ? "No stations."
                                        : "No match."
                                    }
                                    buttonClassName="h-8 border-0 bg-transparent px-1 text-xs shadow-none focus-visible:ring-1"
                                    onTriggerFocus={() =>
                                      handleCellFocus(rowIndex, col.key)
                                    }
                                    onOpenChange={(open) => {
                                      if (open) {
                                        handleCellFocus(rowIndex, col.key)
                                      } else {
                                        tryFuzzyMatch(
                                          rowIndex,
                                          col.key,
                                          stationVal
                                        )
                                      }
                                    }}
                                  />
                                </td>
                              )
                            }
                            if (col.kind === "combobox-titles") {
                              const titleVal = getRowString(row, col.key)
                              const titleOpts = titleComboboxOptionsForRow(row)
                              const networkVal = getRowString(row, "network")
                              return (
                                <td
                                  key={col.key}
                                  {...descriptorTdAttrs}
                                >
                                  {compactRowLabelChrome}
                                  {fillHandleNode}
                                  <Combobox
                                    id={cellId}
                                    options={titleOpts}
                                    value={titleVal}
                                    onValueChange={(v) =>
                                      updateRow(rowIndex, {
                                        [col.key]: v,
                                      } as Partial<TRow>)
                                    }
                                    placeholder="Select"
                                    searchPlaceholder="Search titles…"
                                    emptyText={
                                      networkVal.trim() && titleOpts.length === 0
                                        ? "No titles for this network."
                                        : titleNames.length === 0
                                          ? "No titles."
                                          : "No match."
                                    }
                                    buttonClassName="h-8 border-0 bg-transparent px-1 text-xs shadow-none focus-visible:ring-1"
                                    onTriggerFocus={() =>
                                      handleCellFocus(rowIndex, col.key)
                                    }
                                    onOpenChange={(open) => {
                                      if (open) {
                                        handleCellFocus(rowIndex, col.key)
                                      } else {
                                        tryFuzzyMatch(rowIndex, col.key, titleVal)
                                      }
                                    }}
                                  />
                                </td>
                              )
                            }
                            if (col.kind === "combobox-static" || col.kind === "combobox-dynamic") {
                              const opts =
                                col.kind === "combobox-dynamic"
                                  ? (extraComboboxOptions?.[col.key] ??
                                    col.options ??
                                    [])
                                  : (col.options ?? [])
                              const val = getRowString(row, col.key)
                              const isBid = col.key === "bidStrategy"
                              const isBuy = col.key === "buyType"
                              return (
                                <td
                                  key={col.key}
                                  {...descriptorTdAttrs}
                                >
                                  {compactRowLabelChrome}
                                  {fillHandleNode}
                                  <Combobox
                                    id={cellId}
                                    options={opts}
                                    value={val}
                                    onValueChange={(v) =>
                                      updateRow(rowIndex, {
                                        [col.key]: v,
                                      } as Partial<TRow>)
                                    }
                                    placeholder="Select"
                                    searchPlaceholder={
                                      col.searchPlaceholder ??
                                      (isBid
                                        ? "Search bid strategies…"
                                        : isBuy
                                          ? "Search buy types…"
                                          : "Search…")
                                    }
                                    buttonClassName="h-8 border-0 bg-transparent px-1 text-xs shadow-none focus-visible:ring-1"
                                    onTriggerFocus={() =>
                                      handleCellFocus(rowIndex, col.key)
                                    }
                                    onOpenChange={(open) => {
                                      if (open) {
                                        handleCellFocus(rowIndex, col.key)
                                      }
                                    }}
                                  />
                                </td>
                              )
                            }
                            if (col.kind === "unit-rate") {
                              return (
                                <td
                                  key={col.key}
                                  {...descriptorTdAttrs}
                                >
                                  {compactRowLabelChrome}
                                  {fillHandleNode}
                                  <Input
                                    id={cellId}
                                    className="h-8 border-0 bg-transparent px-1 text-xs shadow-none focus-visible:ring-1"
                                    inputMode="decimal"
                                    value={
                                      unitRateDraft?.rowIndex === rowIndex
                                        ? unitRateDraft.text
                                        : formatUnitRateCellValue(
                                            row.unitRate,
                                            false
                                          )
                                    }
                                    onFocus={() => {
                                      handleCellFocus(rowIndex, col.key)
                                      setUnitRateDraft({
                                        rowIndex,
                                        text: formatUnitRateCellValue(
                                          row.unitRate,
                                          true
                                        ),
                                      })
                                    }}
                                    onBlur={(e) => {
                                      updateRow(rowIndex, {
                                        unitRate: commitUnitRateInput(
                                          e.target.value
                                        ),
                                      } as Partial<TRow>)
                                      setUnitRateDraft((prev) =>
                                        prev && prev.rowIndex === rowIndex
                                          ? null
                                          : prev
                                      )
                                    }}
                                    onKeyDown={(e) =>
                                      handleGridInputKeyDown(rowIndex, ci, e)
                                    }
                                    onChange={(e) => {
                                      const text = e.target.value
                                      setUnitRateDraft({
                                        rowIndex,
                                        text,
                                      })
                                      updateRow(rowIndex, {
                                        unitRate: text,
                                      } as Partial<TRow>)
                                    }}
                                  />
                                </td>
                              )
                            }
                            return (
                              <td
                                key={col.key}
                                {...descriptorTdAttrs}
                              >
                                {compactRowLabelChrome}
                                {fillHandleNode}
                                <Input
                                  id={cellId}
                                  className="h-8 border-0 bg-transparent px-1 text-xs shadow-none focus-visible:ring-1"
                                  value={getRowString(row, col.key)}
                                  onFocus={() =>
                                    handleCellFocus(rowIndex, col.key)
                                  }
                                  onKeyDown={(e) =>
                                    handleGridInputKeyDown(rowIndex, ci, e)
                                  }
                                  onChange={(e) =>
                                    updateRow(rowIndex, {
                                      [col.key]: e.target.value,
                                    } as Partial<TRow>)
                                  }
                                />
                              </td>
                            )
                          })}
                          <td {...stickyDescriptorTdAttrs(grossCol)}>
                            <div
                              className="flex h-8 items-center px-1 text-xs tabular-nums"
                              title={netMediaTooltip}
                            >
                              {formatAUD(net)}
                            </div>
                          </td>
                          <td {...stickyDescriptorTdAttrs(actionsCol, "text-center")}>
                            <div className="flex justify-center gap-0.5">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 shrink-0"
                                onClick={() => duplicateRow(rowIndex)}
                                aria-label="Duplicate row"
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 shrink-0 text-destructive hover:text-destructive"
                                onClick={() => deleteRow(rowIndex)}
                                disabled={normalizedRows.length <= 1}
                                aria-label="Delete row"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </td>
                          <td
                            {...stickyDescriptorTdAttrs(
                              sigmaCol,
                              cn(
                                "text-muted-foreground",
                                SEARCH_EXPERT_WEEK_SCROLLER_EDGE
                              )
                            )}
                          >
                            <div
                              className="flex h-8 items-center justify-end px-1 text-xs tabular-nums"
                              title="Row subtotal: sum of weekly quantities"
                            >
                              {qtySum === 0
                                ? "—"
                                : qtySum.toLocaleString("en-AU", {
                                    maximumFractionDigits: 2,
                                  })}
                            </div>
                          </td>
                          {(() => {
                            const renderedWeekCells: React.ReactNode[] = []
                            const rowMergeMap = rowMergeMaps[rowIndex]
                            for (let wi = 0; wi < weekColumns.length; wi += 1) {
                              const col = weekColumns[wi]!
                              const cell = row.weeklyValues[col.weekKey]
                              const interiorSpanId =
                                rowMergeMap?.interiorByWeekKey[col.weekKey]
                              if (interiorSpanId) {
                                // Interior weeks are owned by the anchor td via colSpan.
                                continue
                              }
                              const anchorSpanId =
                                rowMergeMap?.anchorByWeekKey[col.weekKey]
                              const mSpan = anchorSpanId
                                ? rowMergeMap?.spanById[anchorSpanId] ?? null
                                : null
                              const spanMeta = anchorSpanId
                                ? rowMergeMap?.spanMetaByAnchorWeekKey[col.weekKey]
                                : null
                              const spanKeys = spanMeta
                                ? [...spanMeta.weekKeysIncluded]
                                : [col.weekKey]
                              const spanLen = Math.max(1, spanMeta?.spanLength ?? 1)
                              // Column units: an expanded week occupies one
                              // column per campaign day; collapsed weeks one.
                              const spanUnits = spanKeys.reduce(
                                (s, k) =>
                                  s +
                                  (expandedWeekKeys.has(k)
                                    ? Math.max(
                                        1,
                                        (dayColumnsByWeekKey[k] ?? []).length
                                      )
                                    : 1),
                                0
                              )
                              const partialPlan =
                                mSpan &&
                                (expandedWeekKeys.has(mSpan.startWeekKey) ||
                                  expandedWeekKeys.has(mSpan.endWeekKey))
                                  ? spanPartialCoveragePlan(
                                      mSpan,
                                      weekColumns,
                                      campaignStartDate,
                                      campaignEndDate,
                                      expandedWeekKeys,
                                      dayKeysByWeekKey
                                    )
                                  : null
                              const anchorColSpan =
                                partialPlan?.anchorColUnits ?? spanUnits

                              const renderSpanUncoveredDayCell = (
                                dayKey: string,
                                weekKey: string
                              ) => {
                                const dayCol = (
                                  dayColumnsByWeekKey[weekKey] ?? []
                                ).find((d) => d.dayKey === dayKey)
                                if (!dayCol) return
                                const dk = [...(dayKeysByWeekKey[weekKey] ?? [])]
                                const hasDetail =
                                  !!row.dailyValues &&
                                  weekHasDailyValues(row.dailyValues, dk)
                                const rawV = hasDetail
                                  ? row.dailyValues?.[dayKey] ?? ""
                                  : ""
                                const qtyDisplayV =
                                  rawV === "" || rawV === 0 ? "" : String(rawV)
                                const displayV =
                                  entryMode === "budget" && rowBudgetEntryOk
                                    ? budgetDraft &&
                                      budgetDraft.rowIndex === rowIndex &&
                                      budgetDraft.cellKey === dayKey
                                      ? budgetDraft.text
                                      : budgetCellDisplay(
                                          row.buyType,
                                          rowUnitRate,
                                          rawV === "" ? 0 : rawV,
                                          rowBudgetFees
                                        )
                                    : qtyDisplayV
                                renderedWeekCells.push(
                                  <td
                                    key={`${row.id}-${dayKey}-uncovered`}
                                    className="border-b border-r p-0 align-middle bg-inherit"
                                    style={{
                                      width: DAY_COL_WIDTH_PX,
                                      minWidth: DAY_COL_WIDTH_PX,
                                      maxWidth: DAY_COL_WIDTH_PX,
                                      boxSizing: "border-box",
                                    }}
                                  >
                                    <Input
                                      className="box-border h-8 w-full min-w-0 max-w-full rounded-none border-0 bg-transparent px-0.5 text-center text-[11px] tabular-nums shadow-none"
                                      inputMode="decimal"
                                      value={displayV}
                                      disabled={
                                        entryMode === "budget" && !rowBudgetEntryOk
                                      }
                                      onChange={(e) => {
                                        if (entryMode === "budget") {
                                          if (!rowBudgetEntryOk) return
                                          const text = e.target.value
                                          setBudgetDraft({
                                            rowIndex,
                                            cellKey: dayKey,
                                            text,
                                          })
                                          const cleaned = text.replace(
                                            /[^\d.-]/g,
                                            ""
                                          )
                                          if (
                                            cleaned === "" ||
                                            cleaned === "-"
                                          ) {
                                            updateDailyCell(
                                              rowIndex,
                                              weekKey,
                                              dayKey,
                                              ""
                                            )
                                            return
                                          }
                                          const budget =
                                            Number.parseFloat(cleaned)
                                          if (!Number.isFinite(budget)) return
                                          updateDailyCell(
                                            rowIndex,
                                            weekKey,
                                            dayKey,
                                            String(
                                              qtyFromBudgetInput(
                                                row.buyType,
                                                rowUnitRate,
                                                budget,
                                                rowBudgetFees
                                              )
                                            )
                                          )
                                          return
                                        }
                                        updateDailyCell(
                                          rowIndex,
                                          weekKey,
                                          dayKey,
                                          e.target.value
                                        )
                                      }}
                                      onBlur={() => {
                                        setBudgetDraft((prev) =>
                                          prev &&
                                          prev.rowIndex === rowIndex &&
                                          prev.cellKey === dayKey
                                            ? null
                                            : prev
                                        )
                                      }}
                                    />
                                  </td>
                                )
                              }

                              if (partialPlan) {
                                for (const leadKey of partialPlan.leadingDayKeys) {
                                  renderSpanUncoveredDayCell(
                                    leadKey,
                                    mSpan!.startWeekKey
                                  )
                                }
                              }
                              if (!mSpan && expandedWeekKeys.has(col.weekKey)) {
                                const dayCols =
                                  dayColumnsByWeekKey[col.weekKey] ?? []
                                if (dayCols.length > 0) {
                                  const dk = [
                                    ...(dayKeysByWeekKey[col.weekKey] ?? []),
                                  ]
                                  const hasDetail =
                                    !!row.dailyValues &&
                                    weekHasDailyValues(row.dailyValues, dk)
                                  const split = hasDetail
                                    ? null
                                    : expandWeekToDaily(
                                        row.weeklyValues[col.weekKey] ?? "",
                                        dk
                                      )
                                  for (const dayCol of dayCols) {
                                    const rawV = hasDetail
                                      ? row.dailyValues?.[dayCol.dayKey] ?? ""
                                      : split?.[dayCol.dayKey] ?? ""
                                    const qtyDisplayV =
                                      rawV === "" || rawV === 0
                                        ? ""
                                        : String(rawV)
                                    const displayV =
                                      entryMode === "budget" && rowBudgetEntryOk
                                        ? budgetDraft &&
                                          budgetDraft.rowIndex === rowIndex &&
                                          budgetDraft.cellKey === dayCol.dayKey
                                          ? budgetDraft.text
                                          : budgetCellDisplay(
                                              row.buyType,
                                              rowUnitRate,
                                              rawV === "" ? 0 : rawV,
                                              rowBudgetFees
                                            )
                                        : qtyDisplayV
                                    renderedWeekCells.push(
                                      <td
                                        key={`${row.id}-${dayCol.dayKey}`}
                                        className="border-b border-r p-0 align-middle bg-primary/[0.04]"
                                        style={{
                                          width: DAY_COL_WIDTH_PX,
                                          minWidth: DAY_COL_WIDTH_PX,
                                          maxWidth: DAY_COL_WIDTH_PX,
                                          boxSizing: "border-box",
                                        }}
                                        title={
                                          hasDetail
                                            ? `Day value — ${dayCol.dayKey}`
                                            : "Derived from the week's even split — editing saves day-level detail"
                                        }
                                      >
                                        <Input
                                          className={cn(
                                            "box-border h-8 w-full min-w-0 max-w-full rounded-none border-0 bg-transparent px-0.5 text-center text-[11px] tabular-nums shadow-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-primary/55 focus-visible:ring-offset-0",
                                            hasDetail
                                              ? "text-foreground font-medium"
                                              : "italic text-muted-foreground"
                                          )}
                                          inputMode="decimal"
                                          value={displayV}
                                          disabled={
                                            entryMode === "budget" &&
                                            !rowBudgetEntryOk
                                          }
                                          onChange={(e) => {
                                            if (entryMode === "budget") {
                                              if (!rowBudgetEntryOk) return
                                              const text = e.target.value
                                              setBudgetDraft({
                                                rowIndex,
                                                cellKey: dayCol.dayKey,
                                                text,
                                              })
                                              const cleaned = text.replace(
                                                /[^\d.-]/g,
                                                ""
                                              )
                                              if (
                                                cleaned === "" ||
                                                cleaned === "-"
                                              ) {
                                                updateDailyCell(
                                                  rowIndex,
                                                  col.weekKey,
                                                  dayCol.dayKey,
                                                  ""
                                                )
                                                return
                                              }
                                              const budget =
                                                Number.parseFloat(cleaned)
                                              if (!Number.isFinite(budget)) {
                                                return
                                              }
                                              updateDailyCell(
                                                rowIndex,
                                                col.weekKey,
                                                dayCol.dayKey,
                                                String(
                                                  qtyFromBudgetInput(
                                                    row.buyType,
                                                    rowUnitRate,
                                                    budget,
                                                    rowBudgetFees
                                                  )
                                                )
                                              )
                                              return
                                            }
                                            updateDailyCell(
                                              rowIndex,
                                              col.weekKey,
                                              dayCol.dayKey,
                                              e.target.value
                                            )
                                          }}
                                          onBlur={() => {
                                            setBudgetDraft((prev) =>
                                              prev &&
                                              prev.rowIndex === rowIndex &&
                                              prev.cellKey === dayCol.dayKey
                                                ? null
                                                : prev
                                            )
                                          }}
                                        />
                                      </td>
                                    )
                                  }
                                  continue
                                }
                              }
                              const dayKeysForWeek =
                                dayKeysByWeekKey[col.weekKey] ?? []
                              const hasDayDetail =
                                !mSpan &&
                                !!row.dailyValues &&
                                weekHasDailyValues(
                                  row.dailyValues,
                                  [...dayKeysForWeek]
                                )
                              const daySum = hasDayDetail
                                ? collapseDailyToWeekly(
                                    row.dailyValues!,
                                    [...dayKeysForWeek]
                                  )
                                : ""
                              const displayBase = weeklyCellDisplayValue(cell, mSpan)
                              // Day-detailed weeks show their day-sum in the
                              // collapsed cell; a week-level edit replaces the
                              // day detail (enforced in pushRows).
                              const display =
                                hasDayDetail && displayBase === "" && daySum !== ""
                                  ? String(daySum)
                                  : displayBase
                              // Budget mode: show derived qty × rate (or the
                              // in-flight typing buffer); qty stays the model.
                              const cellQtyNum = mSpan
                                ? Number.isFinite(mSpan.totalQty)
                                  ? mSpan.totalQty
                                  : 0
                                : hasDayDetail
                                  ? daySum === ""
                                    ? 0
                                    : daySum
                                  : parseNum(cell)
                              // Blocked rows (no rate / bonus) keep showing
                              // their qty read-only rather than a blank cell.
                              const inputDisplay =
                                entryMode === "budget" && rowBudgetEntryOk
                                  ? budgetDraft &&
                                    budgetDraft.rowIndex === rowIndex &&
                                    budgetDraft.cellKey === col.weekKey
                                    ? budgetDraft.text
                                    : budgetCellDisplay(
                                        row.buyType,
                                        rowUnitRate,
                                        cellQtyNum,
                                        rowBudgetFees
                                      )
                                  : display
                              const budgetEntryBlocked =
                                entryMode === "budget" && !rowBudgetEntryOk
                              const colIndex =
                                searchDescriptorKeys.length +
                                WEEK_GRID_COL_OFFSET +
                                wi
                              const multiHighlight = spanKeys.some(
                                (key) =>
                                  weekMultiSelect?.rowIndex === rowIndex &&
                                  weekMultiSelect.keys.includes(key)
                              )
                              const weekQtyVisual = mSpan
                                ? Number.isFinite(mSpan.totalQty) && mSpan.totalQty !== 0
                                : hasDayDetail
                                  ? daySum !== "" && daySum !== 0
                                  : (() => {
                                      const v = row.weeklyValues[col.weekKey]
                                      if (v === "" || v === undefined || v === null)
                                        return false
                                      return (
                                        Number.isFinite(parseNum(v)) && parseNum(v) !== 0
                                      )
                                    })()
                              const mergeReadyOnCell = spanKeys.some(
                                (key) =>
                                  mergeTarget !== null &&
                                  mergeTarget.rowIndex === rowIndex &&
                                  mergeTarget.keys.includes(key)
                              )
                              const stripOutlineRow =
                                !weekRectSelection &&
                                weekStripSelection !== null &&
                                weekStripSelection.rowIndex === rowIndex
                                  ? weekStripSelection.rowIndex
                                  : null
                              const rangeOutline = tvWeekRangeOutlineFlags(
                                rowIndex,
                                wi,
                                weekRectSelection,
                                stripOutlineRow,
                                weekKeys
                              )
                              const mergeReadyOutline = oohMergeReadyOutlineFlags(
                                rowIndex,
                                wi,
                                mergeTarget,
                                mergeWeeksReady,
                                weekKeys
                              )
                              const inRectPasteBand = Boolean(
                                weekRectSelection && rangeOutline.inRange
                              )
                              const inStripPasteBand = Boolean(
                                !weekRectSelection &&
                                  weekStripSelection &&
                                  rangeOutline.inRange
                              )
                              const inMergePulseHighlight = spanKeys.some(
                                (key) =>
                                  tvWeekCellInMergePulseHighlight(
                                    rowIndex,
                                    key,
                                    mergeSpanHighlightPulse,
                                    weekKeys
                                  )
                              )
                              const isMergedAnchorCell = Boolean(mSpan)
                              const showMergeContextTrigger =
                                mergeWeeksReady &&
                                mergeTarget !== null &&
                                mergeTarget.rowIndex === rowIndex &&
                                !isMergedAnchorCell &&
                                col.weekKey ===
                                  mergeTarget.keys[mergeTarget.keys.length - 1]!
                              const isActiveWeekCell =
                                focusedCell?.rowIndex === rowIndex &&
                                focusedCell.columnKey === col.weekKey
                              const isSingleDraggableCell =
                                !isMergedAnchorCell && weekQtyVisual && !hasDayDetail
                              const isMergedDraggableCell = isMergedAnchorCell
                              const isDraggableWeekCell =
                                (isSingleDraggableCell || isMergedDraggableCell) &&
                                display.trim() !== ""
                              const isRangeOutlined = rangeOutline.inRange
                              const isDragDropTargetCell =
                                weekDragOver?.rowIndex === rowIndex &&
                                weekDragOver.weekKey === col.weekKey
                              const isDragDropTargetValid = Boolean(
                                isDragDropTargetCell && weekDragOver?.valid
                              )
                              const isSelectionHighlighted =
                                isRangeOutlined ||
                                inRectPasteBand ||
                                inStripPasteBand ||
                                multiHighlight ||
                                mergeReadyOnCell ||
                                inMergePulseHighlight
                              const isInMultiSelection = Boolean(
                                multiCellSelection &&
                                  rowIndex >= multiCellSelection.startRow &&
                                  rowIndex <= multiCellSelection.endRow &&
                                  wi >= multiCellSelection.startCol &&
                                  wi <= multiCellSelection.endCol
                              )
                              const isInCopiedSelection = Boolean(
                                copiedCells &&
                                  rowIndex >= copiedCells.selection.startRow &&
                                  rowIndex <= copiedCells.selection.endRow &&
                                  wi >= copiedCells.selection.startCol &&
                                  wi <= copiedCells.selection.endCol
                              )
                              const isEmptyWeekCell = !weekQtyVisual && !isMergedAnchorCell
                              const isPopulatedNonMergedCell =
                                weekQtyVisual &&
                                !isMergedAnchorCell &&
                                !isSelectionHighlighted
                              const isFocusVisible = isActiveWeekCell
                              const tdClassName = cn(
                                "border-b border-r p-0 align-middle",
                                EXPERT_GRID_WEEK_BODY_Z,
                                // Base states (empty / populated non-merged / merged anchor via wrapper).
                                isEmptyWeekCell && "bg-inherit",
                                isPopulatedNonMergedCell &&
                                  SEARCH_WEEK_CELL_VISUAL_CLASSES.populatedSingleTd,
                                // Selection overlays remain readable above base fills.
                                !isMergedAnchorCell &&
                                  inRectPasteBand &&
                                  "bg-primary/[0.14] dark:bg-primary/12",
                                !isMergedAnchorCell &&
                                  inStripPasteBand &&
                                  "bg-pacing-ahead-bg",
                                !isMergedAnchorCell &&
                                  inMergePulseHighlight &&
                                  "z-eg-ring-lo bg-primary/10 ring-2 ring-inset ring-primary/45",
                                !isMergedAnchorCell &&
                                  multiHighlight &&
                                  !isRangeOutlined &&
                                  "bg-primary/10 ring-1 ring-inset ring-primary/40",
                                !isMergedAnchorCell &&
                                  isInMultiSelection &&
                                  "ring-2 ring-primary ring-inset bg-primary/10",
                                !isMergedAnchorCell &&
                                  isInCopiedSelection &&
                                  "ring-2 ring-dashed ring-pacing-ahead animate-pulse",
                                !isMergedAnchorCell &&
                                  mergeReadyOnCell &&
                                  "search-expert-week-cell--merge-ready z-eg-ring bg-pacing-behind-bg ring-2 ring-inset ring-pacing-behind shadow-e0",
                                isDragDropTargetValid &&
                                  "z-eg-ring ring-2 ring-inset ring-pacing-on-track bg-pacing-on-track-bg",
                                isDragDropTargetCell &&
                                  !isDragDropTargetValid &&
                                  "z-eg-ring ring-1 ring-inset ring-destructive/55 bg-destructive/8",
                                isMergedAnchorCell && "bg-transparent overflow-hidden",
                                isDraggableWeekCell && "cursor-grab",
                                isDragDropTargetCell &&
                                  !isDragDropTargetValid &&
                                  "cursor-not-allowed",
                                tvWeekOutlineEdgeClasses(rangeOutline),
                                !isMergedAnchorCell &&
                                  oohMergeReadyOutlineEdgeClasses(mergeReadyOutline),
                                // Focus wins visual priority.
                                isFocusVisible &&
                                  !isMergedAnchorCell &&
                                  !mergeReadyOnCell &&
                                  "z-eg-ring ring-2 ring-primary ring-offset-1 ring-offset-background shadow-md",
                                // Live feedback while a span edge is dragged.
                                spanEdgeResize !== null &&
                                  mSpan !== null &&
                                  spanEdgeResize.spanId === mSpan.id &&
                                  "z-eg-ring-hi ring-2 ring-primary ring-inset"
                              )
                              const mergedAnchorWrapperClassName = cn(
                                !isMergedAnchorCell &&
                                  "relative flex h-full min-h-8 w-full items-center",
                                isMergedAnchorCell &&
                                  SEARCH_WEEK_CELL_VISUAL_CLASSES.mergedSurface,
                                isMergedAnchorCell && "cursor-pointer",
                                isDragDropTargetCell &&
                                  !isDragDropTargetValid &&
                                  "cursor-not-allowed"
                              )
                              const inputClassName = cn(
                                "box-border w-full min-w-0 max-w-full rounded-none border-0 text-center text-[11px] tabular-nums shadow-none transition-colors duration-150",
                                isMergedAnchorCell
                                  ? SEARCH_WEEK_CELL_VISUAL_CLASSES.mergedInput
                                  : "h-8 px-0.5 bg-transparent",
                                !isMergedAnchorCell && "focus-visible:ring-2 focus-visible:ring-offset-0",
                                mergeReadyOnCell
                                  ? "focus-visible:ring-pacing-behind"
                                  : !isMergedAnchorCell &&
                                      "focus-visible:ring-primary/55",
                                isMergedAnchorCell &&
                                  "absolute inset-0 z-eg-under max-h-none",
                                isFocusVisible &&
                                  !isMergedAnchorCell &&
                                  !mergeReadyOnCell &&
                                  "bg-background/50 dark:bg-background/35",
                                weekQtyVisual &&
                                  !isMergedAnchorCell &&
                                  "text-foreground font-medium",
                                weekQtyVisual &&
                                  isMergedAnchorCell &&
                                  "text-foreground"
                              )
                              // Pixel width only applies while every covered
                              // week is collapsed; expanded weeks are sized by
                              // their day sub-columns via colSpan.
                              const mergedAnchorWidthPx =
                                mSpan &&
                                !spanKeys.some((k) => expandedWeekKeys.has(k))
                                  ? mergedSpanWidthPx(
                                      weekKeys,
                                      mSpan.startWeekKey,
                                      mSpan.endWeekKey,
                                      weekColumnWidths,
                                    )
                                  : null
                              renderedWeekCells.push(
                                <td
                                  key={`${row.id}-${col.weekKey}`}
                                  data-search-expert-week-key={col.weekKey}
                                  colSpan={anchorColSpan}
                                  style={
                                    isMergedAnchorCell && mergedAnchorWidthPx != null
                                      ? {
                                          width: mergedAnchorWidthPx,
                                          minWidth: mergedAnchorWidthPx,
                                          maxWidth: mergedAnchorWidthPx,
                                          boxSizing: "border-box",
                                        }
                                      : weekColStyle(col.weekKey, weekColumnWidths)
                                  }
                                  className={tdClassName}
                                  onContextMenu={(e) =>
                                    handleWeekCellContextMenu(
                                      e,
                                      rowIndex,
                                      col.weekKey
                                    )
                                  }
                                  title={
                                    isMergedAnchorCell
                                      ? partialPlan
                                        ? `Merged burst ${partialPlan.startYmd} – ${partialPlan.endYmd} — drag to move`
                                        : "Drag to move merged burst"
                                      : hasDayDetail
                                        ? "Day-level detail (sum shown) — typing a value replaces it with a uniform week"
                                        : isSingleDraggableCell
                                          ? "Drag to move deliverable"
                                          : weekDragSource
                                            ? "Merged interior — drop on anchor or empty week"
                                            : undefined
                                  }
                                  onMouseEnter={(e) => {
                                    if (!isSelecting) return
                                    if ((e.buttons & 1) === 0) return
                                    const drag = weekAreaDragRef.current
                                    if (!drag) return
                                    if (isMergedAnchorCell) return
                                    const next = normalizeSearchWeekRect(
                                      drag.rowIndex,
                                      drag.weekKey,
                                      rowIndex,
                                      col.weekKey,
                                      weekKeys
                                    )
                                    lastDragRectDuringGestureRef.current = next
                                    setWeekRectSelection(next)
                                    setWeekMultiSelect(null)
                                    setWeekStripSelection(null)
                                  }}
                                  onDragOver={(e) => {
                                    if (!weekDragSource) return
                                    const verdict = validateWeekDropTarget(
                                      weekDragSource,
                                      rowIndex,
                                      col.weekKey
                                    )
                                    if (!verdict.ok) {
                                      setWeekDragOver({
                                        rowIndex,
                                        weekKey: col.weekKey,
                                        valid: false,
                                      })
                                      return
                                    }
                                    e.preventDefault()
                                    e.dataTransfer.dropEffect = "move"
                                    setWeekDragOver({
                                      rowIndex,
                                      weekKey: col.weekKey,
                                      valid: true,
                                    })
                                  }}
                                  onDrop={(e) => {
                                    e.preventDefault()
                                    const drag = weekDragSource
                                    if (!drag) return
                                    const verdict = validateWeekDropTarget(
                                      drag,
                                      rowIndex,
                                      col.weekKey
                                    )
                                    if (!verdict.ok) {
                                      clearWeekDragUiState()
                                      if (verdict.reason) {
                                        toast({
                                          variant: "destructive",
                                          title: "Invalid drop target",
                                          description: verdict.reason,
                                        })
                                      }
                                      return
                                    }

                                    const nextRows = normalizedRows.map((r) => ({
                                      ...r,
                                      weeklyValues: { ...r.weeklyValues },
                                      mergedWeekSpans: [...(r.mergedWeekSpans ?? [])],
                                    }))
                                    if (drag.type === "single") {
                                      if (
                                        drag.rowIndex === rowIndex &&
                                        drag.weekKey === col.weekKey
                                      ) {
                                        clearWeekDragUiState()
                                        return
                                      }
                                      const srcRow = nextRows[drag.rowIndex]
                                      const dstRow = nextRows[rowIndex]
                                      if (!srcRow || !dstRow) {
                                        clearWeekDragUiState()
                                        return
                                      }
                                      srcRow.weeklyValues[drag.weekKey] = ""
                                      dstRow.weeklyValues[col.weekKey] = drag.value
                                      pushRows(nextRows)
                                      clearWeekDragUiState()
                                      return
                                    }

                                    const targetStartIdx = weekKeys.indexOf(col.weekKey)
                                    if (targetStartIdx < 0) {
                                      clearWeekDragUiState()
                                      return
                                    }
                                    const targetEndIdx =
                                      targetStartIdx + drag.spanLength - 1
                                    if (targetEndIdx >= weekKeys.length) {
                                      clearWeekDragUiState()
                                      return
                                    }
                                    const newStartWeekKey = weekKeys[targetStartIdx]!
                                    const newEndWeekKey = weekKeys[targetEndIdx]!
                                    const sourceRow = nextRows[drag.rowIndex]
                                    const targetRow = nextRows[rowIndex]
                                    if (!sourceRow || !targetRow) {
                                      clearWeekDragUiState()
                                      return
                                    }
                                    sourceRow.mergedWeekSpans = (
                                      sourceRow.mergedWeekSpans ?? []
                                    ).filter((sp) => sp.id !== drag.spanId)
                                    for (const k of weekKeysInSpanInclusive(
                                      weekKeys,
                                      drag.startWeekKey,
                                      drag.endWeekKey
                                    )) {
                                      sourceRow.weeklyValues[k] = ""
                                    }
                                    for (const k of weekKeysInSpanInclusive(
                                      weekKeys,
                                      newStartWeekKey,
                                      newEndWeekKey
                                    )) {
                                      targetRow.weeklyValues[k] = ""
                                    }
                                    targetRow.mergedWeekSpans = [
                                      ...(targetRow.mergedWeekSpans ?? []),
                                      clearSpanDateOverridesOnWeekRangeChange(
                                        {
                                          id: drag.spanId,
                                          startWeekKey: newStartWeekKey,
                                          endWeekKey: newEndWeekKey,
                                          totalQty: drag.totalQty,
                                        },
                                        newStartWeekKey,
                                        newEndWeekKey
                                      ),
                                    ]
                                    pushRows(nextRows)
                                    clearWeekDragUiState()
                                  }}
                                >
                                  <div
                                    className={mergedAnchorWrapperClassName}
                                    onMouseDown={(e) => {
                                      if (!isMergedAnchorCell) return
                                      if (e.button !== 0) return
                                      focusMergedAnchorEditSurface(
                                        rowIndex,
                                        col.weekKey,
                                        e
                                      )
                                    }}
                                    onClick={(e) => {
                                      if (!isMergedAnchorCell) return
                                      if (
                                        e.target instanceof HTMLElement &&
                                        e.target.closest("button")
                                      ) {
                                        return
                                      }
                                      focusMergedAnchorEditSurface(
                                        rowIndex,
                                        col.weekKey,
                                        e
                                      )
                                    }}
                                    onDoubleClick={(e) => {
                                      if (!isMergedAnchorCell) return
                                      focusMergedAnchorEditSurface(
                                        rowIndex,
                                        col.weekKey,
                                        e
                                      )
                                    }}
                                  >
                                    <Input
                                      ref={(el) => {
                                        const refKey = `${rowIndex}:${col.weekKey}`
                                        if (isMergedAnchorCell) {
                                          mergedAnchorInputRefs.current[refKey] = el
                                          return
                                        }
                                        delete mergedAnchorInputRefs.current[refKey]
                                      }}
                                      id={expertGridCellId(
                                        domGridId,
                                        rowIndex,
                                        colIndex
                                      )}
                                      className={cn(
                                        inputClassName,
                                        isMergedAnchorCell &&
                                          "bg-transparent shadow-none ring-0 focus-visible:ring-0 focus-visible:ring-offset-0"
                                      )}
                                      inputMode="decimal"
                                      value={inputDisplay}
                                      disabled={budgetEntryBlocked}
                                      draggable={isDraggableWeekCell}
                                      onDragStart={(e) => {
                                        if (e.shiftKey || e.ctrlKey || e.metaKey) {
                                          e.preventDefault()
                                          return
                                        }
                                        // resolveWeekDragSource returns the "merged" variant when called on a
                                        // merged anchor cell, so the same path serves both single and merged drags.
                                        const source = resolveWeekDragSource(
                                          rowIndex,
                                          col.weekKey
                                        )
                                        if (!source) {
                                          e.preventDefault()
                                          return
                                        }
                                        e.dataTransfer.effectAllowed = "move"
                                        e.dataTransfer.setData(
                                          "text/plain",
                                          `${source.rowIndex}:${source.weekKey}`
                                        )
                                        setWeekDragSource(source)
                                        setWeekDragOver(null)
                                      }}
                                      onDragEnd={() => {
                                        clearWeekDragUiState()
                                      }}
                                      onMouseDown={(e) => {
                                      if (isMergedAnchorCell) {
                                        // Merged anchors never start drag-select: edit surface only.
                                        e.stopPropagation()
                                        return
                                      }
                                      if (e.button !== 0) return
                                      if (e.ctrlKey || e.metaKey) return
                                      if (e.shiftKey) {
                                        // Extend on pointerdown while focusedCell is still
                                        // the origin. Click is too late: focus has already
                                        // moved, and HTML5 drag on valued cells swallows click.
                                        e.preventDefault()
                                        e.stopPropagation()
                                        applyWeekShiftClickResult(
                                          weekShiftClickSelection(
                                            lastWeekAnchorRef.current,
                                            focusedCellRef.current,
                                            {
                                              rowIndex,
                                              weekKey: col.weekKey,
                                            },
                                            weekKeys
                                          ),
                                          col.weekKey
                                        )
                                        return
                                      }
                                      const currentRect = weekRectSelectionRef.current
                                      const currentMulti = weekMultiSelectRef.current
                                      if (
                                        weekPlainClickPreservesWeekAreaSelection(
                                          rowIndex,
                                          col.weekKey,
                                          currentRect,
                                          currentMulti,
                                          weekKeys
                                        )
                                      ) {
                                        return
                                      }
                                      weekAreaDragRef.current = {
                                        rowIndex,
                                        weekKey: col.weekKey,
                                      }
                                      setIsSelecting(true)
                                      clearPendingMergeSelection(
                                        "brand new incompatible selection"
                                      )
                                    }}
                                      onClick={(e) => {
                                      if (isMergedAnchorCell) {
                                        focusMergedAnchorEditSurface(
                                          rowIndex,
                                          col.weekKey,
                                          e
                                        )
                                        return
                                      }
                                      const prevSel = weekMultiSelectRef.current
                                      if (
                                        prevSel &&
                                        prevSel.rowIndex !== rowIndex
                                      ) {
                                        setWeekMultiSelect(null)
                                        setWeekRectSelection(null)
                                      }
                                      const ctrl = e.ctrlKey || e.metaKey
                                      const shift = e.shiftKey

                                      if (ctrl || shift) {
                                        postDragWeekClickRectRef.current = null
                                      } else {
                                        const postDragRect =
                                          postDragWeekClickRectRef.current
                                        if (postDragRect) {
                                          postDragWeekClickRectRef.current = null
                                          if (
                                            searchWeekCellInRect(
                                              rowIndex,
                                              col.weekKey,
                                              postDragRect,
                                              weekKeys
                                            )
                                          ) {
                                            lastWeekAnchorRef.current = {
                                              rowIndex,
                                              weekKey: col.weekKey,
                                            }
                                            setWeekStripSelection(null)
                                            return
                                          }
                                        }
                                      }

                                      if (ctrl) {
                                        e.preventDefault()
                                        const pending = pendingMergeSelection
                                        if (
                                          pending &&
                                          pending.keys.length >= 2 &&
                                          pending.rowIndex !== rowIndex
                                        ) {
                                          clearPendingMergeSelection(
                                            "brand new incompatible selection"
                                          )
                                        }
                                        toggleWeekMultiSelect(
                                          rowIndex,
                                          col.weekKey
                                        )
                                        return
                                      }
                                      if (shift) {
                                        e.preventDefault()
                                        // Click is a fallback only. Do not pass live
                                        // focusedCell — it has already moved to this cell.
                                        applyWeekShiftClickResult(
                                          weekShiftClickSelection(
                                            lastWeekAnchorRef.current,
                                            null,
                                            {
                                              rowIndex,
                                              weekKey: col.weekKey,
                                            },
                                            weekKeys
                                          ),
                                          col.weekKey
                                        )
                                        return
                                      }
                                      lastWeekAnchorRef.current = {
                                        rowIndex,
                                        weekKey: col.weekKey,
                                      }
                                      if (!shift && !isMergedAnchorCell) {
                                        if (
                                          weekPlainClickPreservesWeekAreaSelection(
                                            rowIndex,
                                            col.weekKey,
                                            weekRectSelectionRef.current,
                                            weekMultiSelectRef.current,
                                            weekKeys
                                          )
                                        ) {
                                          setWeekStripSelection(null)
                                          return
                                        }
                                        clearPendingMergeSelection(
                                          "brand new incompatible selection"
                                        )
                                        setWeekMultiSelect(null)
                                        setWeekRectSelection(
                                          normalizeSearchWeekRect(
                                            rowIndex,
                                            col.weekKey,
                                            rowIndex,
                                            col.weekKey,
                                            weekKeys
                                          )
                                        )
                                      }
                                      setWeekStripSelection(null)
                                    }}
                                      onFocus={() => {
                                      if (isMergedAnchorCell) {
                                        clearWeekSelectionWhereMergedAnchorInvolved(
                                          rowIndex,
                                          col.weekKey
                                        )
                                      }
                                      if (
                                        weekStripSelection &&
                                        weekStripSelection.rowIndex !== rowIndex
                                      ) {
                                        setWeekStripSelection(null)
                                      }
                                      // Non-merged: week area selection is not cleared on focus alone.
                                      handleCellFocus(rowIndex, col.weekKey)
                                    }}
                                      onKeyDown={(e) => {
                                      // Multi-cell Delete/Backspace range-clears via
                                      // applyWeeklyCutToRows (logical rows). A single
                                      // caret stays native — including merged-anchor edit.
                                      if (handleWeekCellDeleteOrBackspace(e)) {
                                        return
                                      }
                                      if (
                                        (e.ctrlKey || e.metaKey) &&
                                        e.key.toLowerCase() === "a"
                                      ) {
                                        e.preventDefault()
                                        if (isMergedAnchorCell) {
                                          return
                                        }
                                        setWeekStripSelection({ rowIndex })
                                        setWeekMultiSelect(null)
                                        setWeekRectSelection(null)
                                        clearPendingMergeSelection(
                                          "brand new incompatible selection"
                                        )
                                        return
                                      }
                                      if (
                                        (e.ctrlKey || e.metaKey) &&
                                        e.key.toLowerCase() === "m"
                                      ) {
                                        e.preventDefault()
                                        if (mergeWeeksReady) {
                                          handleMergeSelectedWeeks()
                                        }
                                        return
                                      }
                                      if (e.key === "Escape") {
                                        // Escape is an explicit user reset for all transient selection state.
                                        resetTransientWeekUiState()
                                      }
                                      handleGridInputKeyDown(
                                        rowIndex,
                                        colIndex,
                                        e
                                      )
                                    }}
                                      onChange={(e) => {
                                        if (entryMode === "budget") {
                                          if (!rowBudgetEntryOk) return
                                          const text = e.target.value
                                          setBudgetDraft({
                                            rowIndex,
                                            cellKey: col.weekKey,
                                            text,
                                          })
                                          const cleaned = text.replace(
                                            /[^\d.-]/g,
                                            ""
                                          )
                                          if (cleaned === "" || cleaned === "-") {
                                            updateWeeklyCell(
                                              rowIndex,
                                              col.weekKey,
                                              ""
                                            )
                                            return
                                          }
                                          const budget =
                                            Number.parseFloat(cleaned)
                                          if (!Number.isFinite(budget)) return
                                          updateWeeklyCell(
                                            rowIndex,
                                            col.weekKey,
                                            String(
                                              qtyFromBudgetInput(
                                                row.buyType,
                                                rowUnitRate,
                                                budget,
                                                rowBudgetFees
                                              )
                                            )
                                          )
                                          return
                                        }
                                        updateWeeklyCell(
                                          rowIndex,
                                          col.weekKey,
                                          e.target.value
                                        )
                                      }}
                                      onBlur={() => {
                                        setBudgetDraft((prev) =>
                                          prev &&
                                          prev.rowIndex === rowIndex &&
                                          prev.cellKey === col.weekKey
                                            ? null
                                            : prev
                                        )
                                      }}
                                    />
                                    {isMergedAnchorCell && mSpan ? (
                                      <>
                                        <div
                                          role="separator"
                                          aria-label="Resize merged burst from its start week"
                                          title="Drag to resize burst (start edge)"
                                          className="absolute inset-y-0 left-0 z-eg-resize w-1.5 cursor-ew-resize transition-colors hover:bg-primary/50"
                                          onPointerDown={(e) => {
                                            e.preventDefault()
                                            e.stopPropagation()
                                            beginSpanEdgeResize(
                                              rowIndex,
                                              mSpan.id,
                                              "start",
                                              e.clientX,
                                              e.clientY
                                            )
                                          }}
                                          onMouseDown={(e) => e.stopPropagation()}
                                          onClick={(e) => e.stopPropagation()}
                                          onDoubleClick={(e) => e.stopPropagation()}
                                        />
                                        <div
                                          role="separator"
                                          aria-label="Resize merged burst from its end week"
                                          title="Drag to resize burst (end edge)"
                                          className="absolute inset-y-0 right-0 z-eg-resize w-1.5 cursor-ew-resize transition-colors hover:bg-primary/50"
                                          onPointerDown={(e) => {
                                            e.preventDefault()
                                            e.stopPropagation()
                                            beginSpanEdgeResize(
                                              rowIndex,
                                              mSpan.id,
                                              "end",
                                              e.clientX,
                                              e.clientY
                                            )
                                          }}
                                          onMouseDown={(e) => e.stopPropagation()}
                                          onClick={(e) => e.stopPropagation()}
                                          onDoubleClick={(e) => e.stopPropagation()}
                                        />
                                        {isActiveWeekCell ? (
                                          <ExpertGridWeekSpanFillHandle
                                            onFillToWeek={(endWeekKey) =>
                                              handleWeekSpanFill(
                                                rowIndex,
                                                mSpan.startWeekKey,
                                                mSpan.endWeekKey,
                                                endWeekKey
                                              )
                                            }
                                            onDraggingChange={(dragging) => {
                                              fillHandleDraggingRef.current =
                                                dragging
                                            }}
                                          />
                                        ) : null}
                                      </>
                                    ) : null}
                                    {mSpan ? (
                                      <button
                                        type="button"
                                        className="pointer-events-auto absolute right-1 top-1 z-eg-cell-float inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-destructive/60 bg-pacing-critical-bg text-status-critical-fg shadow-e1 transition-colors hover:border-destructive hover:bg-destructive hover:text-destructive-foreground"
                                        aria-label="Unmerge weeks"
                                        title="Unmerge weeks"
                                        onMouseDown={(e) => {
                                          // Unmerge is X-only; never pass through to cell/input handlers.
                                          e.preventDefault()
                                          e.stopPropagation()
                                        }}
                                        onPointerDown={(e) => {
                                          e.preventDefault()
                                          e.stopPropagation()
                                        }}
                                        onClick={(e) => {
                                          e.preventDefault()
                                          e.stopPropagation()
                                          unmergeWeekSpan(rowIndex, mSpan.id)
                                        }}
                                      >
                                        <X className="h-3 w-3" />
                                      </button>
                                    ) : null}
                                    {showMergeContextTrigger ? (
                                      <button
                                        type="button"
                                        className="pointer-events-auto absolute right-0 top-0 z-eg-cell-float-hi flex h-6 w-6 items-center justify-center rounded-md border border-border bg-background/95 shadow-md transition-colors hover:bg-muted"
                                        aria-label="Merge selected weeks into one burst"
                                        title="Merge selected weeks into one burst"
                                        onMouseDown={(e) => {
                                          e.preventDefault()
                                          e.stopPropagation()
                                        }}
                                        onClick={(e) => {
                                          e.preventDefault()
                                          e.stopPropagation()
                                          handleMergeSelectedWeeks()
                                        }}
                                      >
                                        <GitMerge className="h-3.5 w-3.5" />
                                      </button>
                                    ) : null}
                                  </div>
                                </td>
                              )
                              if (partialPlan) {
                                for (const trailKey of partialPlan.trailingDayKeys) {
                                  renderSpanUncoveredDayCell(
                                    trailKey,
                                    mSpan!.endWeekKey
                                  )
                                }
                              }
                              wi += spanLen - 1
                            }
                            return renderedWeekCells
                          })()}
                        </tr>
                      )
                          }}
                        />
                      )
                      }

                      if (!SEARCH_EXPERT_ROW_VIRTUALIZATION) {
                        return normalizedRows.map((row, rowIndex) =>
                          renderScheduleRow(row, rowIndex)
                        )
                      }

                      return (
                        <ExpertGridVirtualSpacerBody
                          colSpan={virtualSpacerColSpan}
                          paddingTop={paddingTop}
                          paddingBottom={paddingBottom}
                        >
                          {virtualItems.map((vi) => {
                            const row = normalizedRows[vi.index]
                            if (!row) return null
                            return renderScheduleRow(row, vi.index)
                          })}
                        </ExpertGridVirtualSpacerBody>
                      )
                    })()}
                    <tr
                      className="border-t-2 border-solid font-medium"
                      style={mediaTypeTotalsRowStyle(MEDIA_ACCENT_HEX)}
                    >
                      <td
                        className={stickyTd(0)}
                        style={{
                          width: EXPERT_REORDER_COL_WIDTH_PX,
                          minWidth: EXPERT_REORDER_COL_WIDTH_PX,
                          maxWidth: EXPERT_REORDER_COL_WIDTH_PX,
                          ...stickyStyleReorderBody,
                        }}
                      />
                      <td
                        className={stickyTd(0)}
                        style={stickyStyleBodyDescriptorTotalLabel}
                        colSpan={searchDescriptorKeys.length}
                        data-eg-descriptor-cell=""
                      >
                        <div className="flex h-8 items-center px-1">
                          <span
                            className="text-xs font-semibold uppercase tracking-wide"
                            style={{ color: "hsl(var(--foreground))" }}
                          >
                            Weekly totals
                          </span>
                        </div>
                      </td>
                      <td
                        {...stickyDescriptorTdAttrs(
                          searchDescriptorKeys.length,
                          "h-8 px-1 text-xs tabular-nums"
                        )}
                      >
                        <div className="flex h-full items-center">
                          {formatAUD(containerTotals.sumNet)}
                        </div>
                      </td>
                      <td
                        {...stickyDescriptorTdAttrs(
                          searchDescriptorKeys.length + 1,
                          "h-8"
                        )}
                      />
                      <td
                        {...stickyDescriptorTdAttrs(
                          searchDescriptorKeys.length + 2,
                          cn(
                            "h-8 px-1 text-xs tabular-nums text-muted-foreground",
                            SEARCH_EXPERT_WEEK_SCROLLER_EDGE
                          )
                        )}
                      >
                        <div className="flex h-full items-center justify-end">
                          {containerTotals.sumQty === 0
                            ? "—"
                            : containerTotals.sumQty.toLocaleString("en-AU", {
                                maximumFractionDigits: 2,
                              })}
                        </div>
                      </td>
                      {weekColumns.map((col) => {
                        const units = expandedWeekKeys.has(col.weekKey)
                          ? Math.max(
                              1,
                              (dayColumnsByWeekKey[col.weekKey] ?? []).length
                            )
                          : 1
                        return (
                          <td
                            key={`t-${col.weekKey}`}
                            colSpan={units}
                            style={{
                              ...(units === 1
                                ? weekColStyle(col.weekKey, weekColumnWidths)
                                : {
                                    width: units * DAY_COL_WIDTH_PX,
                                    minWidth: units * DAY_COL_WIDTH_PX,
                                    boxSizing: "border-box",
                                  }),
                              ...searchExpertTotalsRowBgStyle,
                            }}
                            className="h-8 border-b border-r px-0.5 text-center text-xs tabular-nums align-middle"
                          >
                            <div className="flex h-full items-center justify-center">
                              {containerTotals.perWeek[col.weekKey] === 0
                                ? "—"
                                : containerTotals.perWeek[col.weekKey].toLocaleString(
                                    "en-AU",
                                    { maximumFractionDigits: 2 }
                                  )}
                            </div>
                          </td>
                        )
                      })}
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {normalizedRows.length > 0 ? (
          <div
            className="shrink-0 rounded-lg border border-border/80 bg-muted/15 px-3 py-2.5 shadow-sm"
            style={{
              borderLeftWidth: 3,
              borderLeftColor: rgbaFromHex(MEDIA_ACCENT_HEX, 0.45),
            }}
          >
            <div className="flex flex-wrap gap-2">
              <span className="inline-flex items-baseline gap-2 rounded-full border border-border/70 bg-background/80 px-3 py-1 text-xs shadow-sm">
                <span className="text-muted-foreground">Total Deliverables</span>
                <span className="font-semibold tabular-nums text-foreground">
                  {containerTotals.sumQty.toLocaleString("en-AU", {
                    maximumFractionDigits: 2,
                  })}
                </span>
              </span>
              <span className="inline-flex items-baseline gap-2 rounded-full border border-border/70 bg-background/80 px-3 py-1 text-xs shadow-sm">
                <span className="text-muted-foreground">Net media</span>
                <span className="font-semibold tabular-nums text-foreground">
                  {formatAUD(containerTotals.sumNet)}
                </span>
              </span>
              <span className="inline-flex items-baseline gap-2 rounded-full border border-border/70 bg-background/80 px-3 py-1 text-xs shadow-sm">
                <span className="text-muted-foreground">
                  Fees ({feePercent}% of gross)
                </span>
                <span className="font-semibold tabular-nums text-foreground">
                  {formatAUD(containerTotals.fee)}
                </span>
              </span>
              <span
                className="inline-flex items-baseline gap-2 rounded-full border border-transparent px-3 py-1 text-xs"
                style={{
                  backgroundColor: "var(--tone-neutral-bg)",
                  color: "var(--tone-neutral-fg)",
                }}
              >
                <span className="text-muted-foreground">Total w/ fees</span>
                <span
                  className="font-semibold tabular-nums"
                  style={{ color: "hsl(var(--foreground))" }}
                >
                  {formatAUD(containerTotals.totalWithFee)}
                </span>
              </span>
            </div>
          </div>
          ) : null}
        </CardContent>
          </div>
        </div>
        {DEBUG_SEARCH_MERGE ? (
          <div className="pointer-events-none absolute bottom-2 right-2 z-eg-hint max-w-[360px] rounded-md border bg-background/95 p-2 text-[11px] leading-snug shadow-lg">
            <div className="mb-1 font-medium text-foreground">Search merge debug</div>
            <pre className="whitespace-pre-wrap break-words text-muted-foreground">
{JSON.stringify(
  {
    focusedCell,
    weekRectSelection,
    weekMultiSelect,
    pendingMergeSelection,
    mergeWeeksReady,
    mergeTarget,
  },
  null,
  2
)}
            </pre>
          </div>
        ) : null}
      </Card>
      </div>

      {weekContextMenu ? (
        <ExpertGridWeekContextMenu
          x={weekContextMenu.x}
          y={weekContextMenu.y}
          returnFocusTo={weekContextMenu.returnFocusTo}
          pasteDisabled={
            typeof navigator === "undefined" ||
            !asyncClipboardReadAvailable(navigator.clipboard)
          }
          onCut={() => {
            cutFromWeekContextMenu(weekContextMenu.selection)
          }}
          onCopy={() => {
            copyFromWeekContextMenu(weekContextMenu.selection)
          }}
          onPaste={() => {
            pasteFromWeekContextMenu(weekContextMenu)
          }}
          onDelete={() => {
            deleteFromWeekContextMenu(weekContextMenu.selection)
          }}
          onClose={closeWeekContextMenu}
        />
      ) : null}

      <AlertDialog
        open={!!pendingFuzzyMatch}
        onOpenChange={(open) => {
          if (!open) setPendingFuzzyMatch(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Fuzzy match suggestion</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingFuzzyMatch ? (
                <>
                  Did you mean &quot;{pendingFuzzyMatch.matched}&quot; instead of
                  &quot;{pendingFuzzyMatch.value}&quot;?
                </>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel type="button">Cancel</AlertDialogCancel>
            <AlertDialogAction
              type="button"
              onClick={() => handleFuzzyMatchConfirm(false)}
            >
              Use once
            </AlertDialogAction>
            <AlertDialogAction
              type="button"
              onClick={() => handleFuzzyMatchConfirm(true)}
            >
              Use &amp; always auto-match
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

    </TooltipProvider>
  )
}
