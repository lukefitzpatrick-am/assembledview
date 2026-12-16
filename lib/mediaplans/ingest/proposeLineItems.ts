/**
 * MR-3 — propose AV line items + panel children from detected shape + profile.
 * Proposal only: never writes media_plan_* tables; never mints line_item_id.
 */

import type { DetectedSheetShape } from "@/lib/mediaplans/ingest/detectShape"
import {
  columnIndexForHeader,
  findPackageInvestmentCells,
  inferMediaAmountBasis,
  lineMediaForRow,
  placePackageInvestments,
  reconcileSections,
  resolveFileStatedTotal,
  roundCents,
  sumRateCardColumn,
  type FileStatedSource,
  type SectionReconciliation,
} from "@/lib/mediaplans/ingest/moneyRules"
import {
  DERIVED_WARNING_PCT,
  evaluateReconciliationGate,
  isMoneyTarget,
  parseMoneyCell,
} from "@/lib/mediaplans/ingest/moneyTargets"
import { stripPublisherPrefix } from "@/lib/mediaplans/ingest/controlledVocabularies"
import {
  interpretGridCell,
  isReferenceIgnoreTarget,
  type BookingStatus,
  type GridSemantics,
  type PublisherProfileConfig,
} from "@/lib/mediaplans/ingest/publisherProfileConfig"
import { resolveControlledFormat } from "@/lib/mediaplans/ingest/resolveControlledOoh"

export type ProposedBurst = {
  start_date: string | null
  end_date: string | null
  quantity: number
  /** Always 0 for bonus / bonus_display. */
  media_amount: number
  booking_status: BookingStatus
}

/** Per-panel period presence — mirrors burst letter runs; no money. */
export type ProposedPanelFlight = {
  period_start: string
  period_end: string
  /** Contiguous grid columns in this run (for "live N of M"). */
  period_count: number
  is_live: boolean
  is_bonus: boolean
}

export type ProposedPanel = {
  descriptors: Record<string, string>
  raw_unmapped: Record<string, string>
  source_publisher: string
  source_row_ref: string
  flights: ProposedPanelFlight[]
  /** Denominator for flight summary — sheet grid width at propose time. */
  grid_period_count: number
}

export type ProposedLineItem = {
  grouping: Record<string, string>
  panels: ProposedPanel[]
  bursts: ProposedBurst[]
  /**
   * Publisher bought-rate cell for the row (`media_rate:bought`).
   * Display/rate; also the line investment when money_rules.media_amount_basis
   * is `line_total`.
   */
  bought_rate?: number | null
  /**
   * Package files (money_rules.package_investment, Q757): the paid site that
   * carries the package price is `package`; the other paid sites in that
   * package are `package_inclusions` ($0). Bonus-only sites stay bonus.
   */
  package_role?: "package" | "package_inclusions" | "bonus"
  /** One-off charges seen on source rows — not imported into media. */
  charges_detected?: {
    production: number
    installation: number
  }
}

export type IngestReconciliation = {
  line_item_count: number
  panel_count: number
  burst_count: number
  total_media_amount: number
  file_stated_total: number | null
  /** How `file_stated_total` was obtained — never a silent column sum. */
  file_stated_source?: FileStatedSource | null
  /** Rate-card column Σ (info only). */
  rate_card_total?: number | null
  /** 0–1; (rate-card − stated) / rate-card when both known. */
  rate_card_discount_pct?: number | null
  section_reconciliations?: SectionReconciliation[]
  /** Absolute |computed − stated|; null when no stated total. */
  delta: number | null
  /** Relative delta; null when no stated total. */
  delta_pct: number | null
  /** True when Accept is allowed (file-total gate). */
  accept_ok: boolean
  /** Human reason when Accept is blocked. */
  block_reason: string | null
  /** Non-blocking warnings (derived vs stated, charges not imported, …). */
  warnings: string[]
  /** Σ production + installation seen; never silently dropped. */
  charges_detected_total: number
}

export type IngestProposal = {
  publisher_name: string
  media_type: string
  sheet_name: string
  /** Profile grid semantics — stamp uses this, never infers from media type. */
  grid_semantics?: GridSemantics
  line_items: ProposedLineItem[]
  reconciliation: IngestReconciliation
}

type RowContext = Record<string, string>

type RowMoney = {
  stated: number | null
  weeklyRate: number | null
  lunarRate: number | null
  boughtRate: number | null
  production: number | null
  installation: number | null
}

function headerKey(h: string): string {
  return h.replace(/\s+/g, " ").trim().toLowerCase()
}

function buildHeaderLookup(
  profile: PublisherProfileConfig,
  shape: DetectedSheetShape,
): {
  mapped: Map<number, string>
  headersByCol: Map<number, string>
} {
  const byHeader = new Map<string, string>()
  for (const [pub, canon] of Object.entries(profile.column_map)) {
    byHeader.set(headerKey(pub), canon)
  }
  const mapped = new Map<number, string>()
  const headersByCol = new Map<number, string>()
  for (const d of shape.descriptor_columns) {
    headersByCol.set(d.col, d.header)
    const canon = byHeader.get(headerKey(d.header))
    if (canon) mapped.set(d.col, canon)
  }
  return { mapped, headersByCol }
}

function readRowMoney(
  profile: PublisherProfileConfig,
  shape: DetectedSheetShape,
  row: number,
): RowMoney {
  const { mapped } = buildHeaderLookup(profile, shape)
  const out: RowMoney = {
    stated: null,
    weeklyRate: null,
    lunarRate: null,
    boughtRate: null,
    production: null,
    installation: null,
  }
  for (const d of shape.descriptor_columns) {
    const canon = mapped.get(d.col)
    if (!canon || !isMoneyTarget(canon)) continue
    const n = parseMoneyCell(shape.matrix[row]?.[d.col] ?? "")
    if (n == null) continue
    if (canon === "media_amount:stated") out.stated = n
    else if (canon === "media_rate:weekly") out.weeklyRate = n
    else if (canon === "media_rate:lunar") out.lunarRate = n
    else if (canon === "media_rate:bought") out.boughtRate = n
    else if (canon === "charge:production") out.production = n
    else if (canon === "charge:installation") out.installation = n
  }
  return out
}

/**
 * A price merged down several rows (oOh! Media Investment) is one package:
 * the top row carries it, the rows it covers are inclusions at $0 (Q757).
 */
function mergedMoneyRole(
  profile: PublisherProfileConfig,
  shape: DetectedSheetShape,
  row: number,
): "package" | "package_inclusions" | null {
  const merges = shape.vertical_money_merges ?? []
  if (merges.length === 0) return null
  const { mapped } = buildHeaderLookup(profile, shape)
  for (const m of merges) {
    const canon = mapped.get(m.col)
    if (!canon || !isMoneyTarget(canon) || canon.startsWith("charge:")) continue
    if (row === m.top) return "package"
    if (row > m.top && row <= m.bottom) return "package_inclusions"
  }
  return null
}

/** `money_rules.bonus_row_labels`: a descriptor cell (not the grid) names the row as bonus. */
function isBonusRow(
  profile: PublisherProfileConfig,
  shape: DetectedSheetShape,
  row: number,
): boolean {
  const labels = profile.money_rules.bonus_row_labels
  if (!labels?.length) return false
  const cells = shape.matrix[row] ?? []
  // Text anywhere on the row counts (oOh! writes "GTD Bonus Included" across the week grid); numbers never do.
  return cells.some(
    (cell) =>
      !/^-?\d+(\.\d+)?$/.test(String(cell ?? "")) &&
      labels.some((l) => String(cell ?? "").toLowerCase().includes(l.toLowerCase())),
  )
}

function countPaidWeeks(
  profile: PublisherProfileConfig,
  shape: DetectedSheetShape,
  row: number,
): number {
  if (isBonusRow(profile, shape, row)) return 0
  let n = 0
  for (const g of shape.grid_columns) {
    const raw = shape.matrix[row]?.[g.col] ?? ""
    const it = interpretGridCell(profile, raw)
    if (profile.grid_semantics === "count") {
      if (it.quantity != null && it.quantity > 0) n++
    } else if (it.booking_status === "paid") {
      n++
    }
  }
  return n
}

/**
 * Rate × period for the derived cross-check only: weekly → lunar/4.
 * Line media itself comes from money_rules.media_amount_basis.
 */
function derivedMediaForRow(
  money: RowMoney,
  paidWeeks: number,
): number | null {
  if (paidWeeks <= 0) return null
  if (money.weeklyRate != null) return money.weeklyRate * paidWeeks
  if (money.lunarRate != null) return (money.lunarRate / 4) * paidWeeks
  return null
}

function looksLikeOohFormatHeader(
  value: string,
  publisherName?: string | null,
): boolean {
  if (resolveControlledFormat(value, publisherName ?? undefined)) return true
  const stripped = stripPublisherPrefix(value, publisherName)
  return /digital|format|large|small|rail|transit|furniture|street|retail|active/i.test(
    stripped,
  )
}

/**
 * Carry grouping-row context down. Grouping rows never write into identity
 * column_map fields (site_number, panel_name, …) — only into grouping_keys
 * that are context fields, or state/format/market/geography when the cell
 * lands in a column mapped to those.
 *
 * Stacked format+market headers: each row takes the nearest format header
 * above it. A later format section overwrites format (and publisher_format_name)
 * and clears market so the next city header fills market.
 */
function applyGroupingRow(
  profile: PublisherProfileConfig,
  shape: DetectedSheetShape,
  row: number,
  ctx: RowContext,
  stackFields: string[],
): RowContext {
  const next = { ...ctx }
  const vals: string[] = []
  const populated: { col: number; text: string }[] = []
  for (const d of shape.descriptor_columns) {
    const t = shape.matrix[row]?.[d.col] ?? ""
    if (t) {
      vals.push(t)
      populated.push({ col: d.col, text: t })
    }
  }
  const value = vals[0] ?? ""
  if (!value) return next

  const CONTEXT_CANON = new Set([
    "state",
    "format",
    "market",
    "geography",
    "publisher_format_name",
    "station",
    "network",
  ])

  const { mapped } = buildHeaderLookup(profile, shape)
  for (const p of populated) {
    const canon = mapped.get(p.col)
    if (canon && CONTEXT_CANON.has(canon)) {
      next[canon] = p.text
      if (canon === "publisher_format_name" && !next.format) {
        next.format = p.text
      }
      if (canon === "geography" && !next.market) next.market = p.text
      if (canon === "state" && !next.market) next.market = p.text
      return next
    }
  }

  const contextKeys = profile.grouping_keys.filter(
    (k) => !Object.values(profile.column_map).includes(k) || CONTEXT_CANON.has(k),
  )
  const fields =
    contextKeys.length > 0
      ? contextKeys.filter(
          (k) =>
            CONTEXT_CANON.has(k) || !Object.values(profile.column_map).includes(k),
        )
      : stackFields
  const useFields = fields.length > 0 ? fields : stackFields
  if (useFields.length === 0) {
    next.group = value
    return next
  }

  const formatIdx = useFields.indexOf("format")
  const marketIdx = useFields.indexOf("market")
  let idx = useFields.findIndex((f) => !next[f])
  if (idx < 0) idx = useFields.length - 1
  if (formatIdx >= 0 && looksLikeOohFormatHeader(value, profile.publisher_name)) {
    idx = formatIdx
  } else if (
    marketIdx >= 0 &&
    next.format &&
    populated.length === 1 &&
    value.length < 40 &&
    !looksLikeOohFormatHeader(value, profile.publisher_name)
  ) {
    idx = marketIdx
  }
  next[useFields[idx]!] = value
  if (useFields[idx] === "format") {
    next.publisher_format_name = value
  }
  for (let i = idx + 1; i < useFields.length; i++) delete next[useFields[i]!]
  return next
}

function rowToPanel(
  profile: PublisherProfileConfig,
  shape: DetectedSheetShape,
  row: number,
  ctx: RowContext,
): { panel: ProposedPanel; descriptors: Record<string, string> } {
  const { mapped, headersByCol } = buildHeaderLookup(profile, shape)
  const descriptors: Record<string, string> = { ...ctx }
  const raw_unmapped: Record<string, string> = {}

  for (const d of shape.descriptor_columns) {
    const raw = shape.matrix[row]?.[d.col] ?? ""
    if (!raw) continue
    const canon = mapped.get(d.col)
    if (canon) {
      // Money and reference:ignore never land on panels (schema / ignore rule).
      if (isMoneyTarget(canon) || isReferenceIgnoreTarget(canon)) continue
      descriptors[canon] = raw
    } else {
      raw_unmapped[headersByCol.get(d.col) ?? `col_${d.col}`] = raw
    }
  }

  const panel: ProposedPanel = {
    descriptors: { ...descriptors },
    raw_unmapped,
    source_publisher: profile.publisher_name,
    source_row_ref: `${shape.sheet_name}!r${row}`,
    flights: [],
    grid_period_count: shape.grid_columns.length,
  }
  return { panel, descriptors }
}

type StatusRun = {
  status: BookingStatus
  startColIdx: number
  endColIdx: number
  length: number
  quantitySum: number
}

/**
 * Contiguous paid/bonus letter runs (and count cells). Dark letters / blank
 * break the run and never produce a flight — same as bursts.
 */
function buildStatusRunsForRow(
  profile: PublisherProfileConfig,
  shape: DetectedSheetShape,
  row: number,
): StatusRun[] {
  if (shape.grid_columns.length === 0) return []
  if (isBonusRow(profile, shape, row)) {
    return buildStatusRunsForRow({ ...profile, money_rules: {} }, shape, row).map((r) =>
      r.status === "paid" ? { ...r, status: "bonus" as const } : r,
    )
  }

  if (profile.grid_semantics === "count") {
    const runs: StatusRun[] = []
    for (let i = 0; i < shape.grid_columns.length; i++) {
      const g = shape.grid_columns[i]!
      const raw = shape.matrix[row]?.[g.col] ?? ""
      const interpreted = interpretGridCell(profile, raw)
      if (interpreted.quantity == null || interpreted.quantity <= 0) continue
      runs.push({
        status: "paid",
        startColIdx: i,
        endColIdx: i,
        length: 1,
        quantitySum: interpreted.quantity,
      })
    }
    return runs
  }

  const runs: StatusRun[] = []
  let current: StatusRun | null = null

  for (let i = 0; i < shape.grid_columns.length; i++) {
    const g = shape.grid_columns[i]!
    const raw = shape.matrix[row]?.[g.col] ?? ""
    if (!raw) {
      current = null
      continue
    }
    const interpreted = interpretGridCell(profile, raw)
    if (
      interpreted.booking_status === "unavailable" ||
      interpreted.booking_status === "unmapped"
    ) {
      current = null
      continue
    }
    const status = interpreted.booking_status
    if (
      current &&
      current.status === status &&
      current.endColIdx === i - 1
    ) {
      current.endColIdx = i
      current.length++
    } else {
      current = {
        status,
        startColIdx: i,
        endColIdx: i,
        length: 1,
        quantitySum: 0,
      }
      runs.push(current)
    }
  }
  return runs
}

const PANEL_IDENTITY_FIELDS = new Set(["site_number", "panel_name"])

/** Same title copied across many descriptor cells is a banner, not a buy id. */
const BANNER_DESCRIPTOR_COPIES = 3

function descriptorCopyCount(
  shape: DetectedSheetShape,
  row: number,
  value: string,
): number {
  let n = 0
  for (const d of shape.descriptor_columns) {
    if ((shape.matrix[row]?.[d.col] ?? "").trim() === value) n++
  }
  return n
}

function rowHasPanelOrGroupingIdentity(
  profile: PublisherProfileConfig,
  shape: DetectedSheetShape,
  row: number,
): boolean {
  const { mapped } = buildHeaderLookup(profile, shape)
  const identityCanons = new Set([
    ...profile.grouping_keys,
    ...PANEL_IDENTITY_FIELDS,
  ])
  for (const d of shape.descriptor_columns) {
    const canon = mapped.get(d.col)
    if (!canon || !identityCanons.has(canon)) continue
    const val = (shape.matrix[row]?.[d.col] ?? "").trim()
    if (!val) continue
    if (descriptorCopyCount(shape, row, val) >= BANNER_DESCRIPTOR_COPIES) {
      continue
    }
    return true
  }
  return false
}

/**
 * Narrow occupancy `data_rows` to buy rows: keep only (a) panel/grouping
 * identity on the row itself, or (b) at least one grid cell that
 * `buildStatusRunsForRow` would treat as a booked legend status.
 * Mutates `shape.data_rows` so unparsed labelling sees the leftovers.
 */
export function retainBuyDataRows(
  shape: DetectedSheetShape,
  profile: PublisherProfileConfig,
): void {
  if (shape.grid_columns.length === 0) return
  shape.data_rows = shape.data_rows.filter(
    (row) =>
      rowHasPanelOrGroupingIdentity(profile, shape, row) ||
      buildStatusRunsForRow(profile, shape, row).length > 0,
  )
}

function allocateMediaToBursts(
  runs: StatusRun[],
  profile: PublisherProfileConfig,
  shape: DetectedSheetShape,
  authoritativeMedia: number,
): ProposedBurst[] {
  const paidRuns = runs.filter((r) => r.status === "paid")
  const weightTotal =
    profile.grid_semantics === "count"
      ? paidRuns.reduce((s, r) => s + r.quantitySum, 0)
      : paidRuns.reduce((s, r) => s + r.length, 0)

  let allocated = 0
  const out: ProposedBurst[] = []
  let paidIndex = 0

  for (const run of runs) {
    const startG = shape.grid_columns[run.startColIdx]!
    const endG = shape.grid_columns[run.endColIdx]!
    const isBonus =
      run.status === "bonus" || run.status === "bonus_display"
    let media_amount = 0
    if (
      !isBonus &&
      run.status === "paid" &&
      authoritativeMedia > 0 &&
      weightTotal > 0
    ) {
      paidIndex++
      const weight =
        profile.grid_semantics === "count" ? run.quantitySum : run.length
      if (paidIndex === paidRuns.length) {
        media_amount = Math.round((authoritativeMedia - allocated) * 100) / 100
      } else {
        media_amount =
          Math.round(((authoritativeMedia * weight) / weightTotal) * 100) / 100
        allocated += media_amount
      }
    }
    out.push({
      start_date: startG.start_date,
      end_date: endG.end_date ?? endG.start_date,
      quantity:
        profile.grid_semantics === "count" ? run.quantitySum : run.length,
      media_amount,
      booking_status: run.status,
    })
  }
  return out
}

function buildBurstsForRow(
  profile: PublisherProfileConfig,
  shape: DetectedSheetShape,
  row: number,
  money: RowMoney = {
    stated: null,
    weeklyRate: null,
    lunarRate: null,
    boughtRate: null,
    production: null,
    installation: null,
  },
  warnings: string[] = [],
  /** Package price placed on this row (undefined = profile has no package rule). */
  packageMedia?: number,
): ProposedBurst[] {
  const runs = buildStatusRunsForRow(profile, shape, row)
  if (packageMedia !== undefined) {
    return allocateMediaToBursts(runs, profile, shape, packageMedia)
  }
  const paidWeeks = countPaidWeeks(profile, shape, row)
  const lineColName = profile.money_rules.stated_total?.column
  const lineCol =
    lineColName != null ? columnIndexForHeader(shape, lineColName) : null
  const lineColumnValue =
    lineCol != null
      ? parseMoneyCell(shape.matrix[row]?.[lineCol] ?? "")
      : null
  const derived = derivedMediaForRow(money, paidWeeks)
  const fromRules = lineMediaForRow(
    money,
    paidWeeks,
    profile,
    lineColumnValue,
  )
  let authoritative = fromRules ?? 0
  if (authoritative > 0 && derived != null && derived > 0) {
    const vs = Math.abs(derived - authoritative) / authoritative
    if (vs > DERIVED_WARNING_PCT) {
      const pct = vs * 100
      warnings.push(
        `${shape.sheet_name}!r${row}: derived $${derived.toFixed(2)} diverges from line media $${authoritative.toFixed(2)} by ${pct.toFixed(1)}% (cross-check only)`,
      )
    }
  }

  return allocateMediaToBursts(runs, profile, shape, authoritative)
}

/** Flights require resolved period dates (MR-7); unresolved runs are skipped. */
function buildFlightsForRow(
  profile: PublisherProfileConfig,
  shape: DetectedSheetShape,
  row: number,
): ProposedPanelFlight[] {
  const out: ProposedPanelFlight[] = []
  for (const run of buildStatusRunsForRow(profile, shape, row)) {
    const startG = shape.grid_columns[run.startColIdx]!
    const endG = shape.grid_columns[run.endColIdx]!
    const period_start = startG.start_date
    const period_end = endG.end_date ?? endG.start_date
    if (!period_start || !period_end) continue
    const isBonus =
      run.status === "bonus" || run.status === "bonus_display"
    out.push({
      period_start,
      period_end,
      period_count: run.length,
      is_live: true,
      is_bonus: isBonus,
    })
  }
  return out
}

function groupingKeyValue(
  keys: string[],
  descriptors: Record<string, string>,
): string {
  return keys.map((k) => descriptors[k] ?? "").join("||")
}

type Acc = {
  grouping: Record<string, string>
  panels: ProposedPanel[]
  bursts: ProposedBurst[]
  production: number
  installation: number
  bought_rate: number | null
  package_role?: ProposedLineItem["package_role"]
}

function groupingFromDescriptors(
  keys: string[],
  descriptors: Record<string, string>,
): Record<string, string> {
  const grouping: Record<string, string> = {}
  for (const k of keys) {
    if (descriptors[k]) grouping[k] = descriptors[k]!
  }
  return grouping
}

function rowIdentityGrouping(
  descriptors: Record<string, string>,
): Record<string, string> {
  const grouping: Record<string, string> = {}
  for (const [k, v] of Object.entries(descriptors)) {
    if (v) grouping[k] = v
  }
  return grouping
}

function mergeCountBursts(acc: Acc, rowBursts: ProposedBurst[]): void {
  for (const b of rowBursts) {
    const existing = acc.bursts.find(
      (x) =>
        x.start_date === b.start_date &&
        x.end_date === b.end_date &&
        x.booking_status === b.booking_status,
    )
    if (existing) {
      existing.quantity += b.quantity
      existing.media_amount =
        Math.round((existing.media_amount + b.media_amount) * 100) / 100
    } else {
      acc.bursts.push({ ...b })
    }
  }
}

function accToLineItem(g: Acc): ProposedLineItem {
  const item: ProposedLineItem = {
    grouping: g.grouping,
    panels: g.panels,
    bursts: g.bursts,
  }
  if (g.bought_rate != null) item.bought_rate = g.bought_rate
  if (g.package_role) item.package_role = g.package_role
  if (g.production > 0 || g.installation > 0) {
    item.charges_detected = {
      production: g.production,
      installation: g.installation,
    }
  }
  return item
}

/**
 * Build an ingest proposal. Does not write to any plan table.
 * Guarantees no `line_item_id` on the returned object.
 *
 * Default `per_row`: each classified buy row is one line. `grouped` retains
 * the grouping_keys collapse for a future publisher whose file is not
 * row-per-buy.
 */
export function proposeLineItemsFromSheet(
  shape: DetectedSheetShape,
  profile: PublisherProfileConfig,
): IngestProposal {
  retainBuyDataRows(shape, profile)
  const stackFields =
    profile.media_type === "radio"
      ? ["market", "network", "station"]
      : ["format", "market"]

  let ctx: RowContext = {}
  const groupingSet = new Set(shape.grouping_rows)
  const warnings: string[] = []
  let lineColumnSum = 0
  let charges_detected_total = 0
  const lineMediaBySourceRow: { sourceRow: number; media: number }[] = []
  const grouped = profile.line_granularity === "grouped"
  const groups = new Map<string, Acc>()
  const perRow: Acc[] = []

  const pkgRule = profile.money_rules.package_investment
  const pkgCells = pkgRule
    ? findPackageInvestmentCells(shape.matrix, pkgRule.label_includes)
    : []
  const pkgPaidRows = pkgRule
    ? [...shape.data_rows]
        .sort((a, b) => a - b)
        .filter((r) => countPaidWeeks(profile, shape, r) > 0)
    : []
  const pkg = pkgRule ? placePackageInvestments(pkgCells, pkgPaidRows) : null

  const rowOrder = [
    ...new Set(
      [...shape.grouping_rows, ...shape.data_rows].sort((a, b) => a - b),
    ),
  ]

  let unlabelledTotal: number | null = null
  for (const row of rowOrder) {
    if (groupingSet.has(row)) {
      ctx = applyGroupingRow(profile, shape, row, ctx, stackFields)
      continue
    }
    if (!shape.data_rows.includes(row)) continue

    const money = readRowMoney(profile, shape, row)
    const { panel, descriptors } = rowToPanel(profile, shape, row, ctx)
    if (
      profile.money_rules.unlabelled_total_row &&
      Object.values(descriptors).every((v) => !String(v ?? "").trim())
    ) {
      const v = money.boughtRate ?? money.stated
      if (v != null && v > 0 && unlabelledTotal == null) unlabelledTotal = roundCents(v)
      continue
    }
    panel.flights = buildFlightsForRow(profile, shape, row)
    panel.grid_period_count = shape.grid_columns.length
    const keys =
      profile.grouping_keys.length > 0
        ? profile.grouping_keys
        : Object.keys(descriptors).slice(0, 2)
    const grouping = grouped
      ? groupingFromDescriptors(keys, descriptors)
      : rowIdentityGrouping(descriptors)

    const rowAcc: Acc = {
      grouping,
      panels: [panel],
      bursts: [],
      production: 0,
      installation: 0,
      bought_rate: money.boughtRate,
    }

    if (money.production != null && money.production > 0) {
      rowAcc.production += money.production
      charges_detected_total += money.production
    }
    if (money.installation != null && money.installation > 0) {
      rowAcc.installation += money.installation
      charges_detected_total += money.installation
    }

    const paidWeeks = countPaidWeeks(profile, shape, row)
    if (pkg && paidWeeks > 0) {
      rowAcc.package_role = pkg.byRow.has(row) ? "package" : "package_inclusions"
    }
    const merged = mergedMoneyRole(profile, shape, row)
    if (!pkg && merged && paidWeeks > 0) rowAcc.package_role = merged
    // A bonus row with no dated weeks (oOh! "GTD Bonus Included") is still a bonus line (Q758).
    if (isBonusRow(profile, shape, row)) rowAcc.package_role = "bonus"
    const lineColName = profile.money_rules.stated_total?.column
    const lineCol =
      lineColName != null ? columnIndexForHeader(shape, lineColName) : null
    const lineColumnValue =
      lineCol != null
        ? parseMoneyCell(shape.matrix[row]?.[lineCol] ?? "")
        : inferMediaAmountBasis(profile) === "line_total"
          ? (money.boughtRate ?? money.stated)
          : money.stated
    if (
      lineColumnValue != null &&
      lineColumnValue > 0 &&
      (paidWeeks > 0 || inferMediaAmountBasis(profile) === "line_total")
    ) {
      lineColumnSum += lineColumnValue
    }

    const rowBursts = buildBurstsForRow(
      profile,
      shape,
      row,
      money,
      warnings,
      pkg ? (pkg.byRow.get(row) ?? 0) : undefined,
    )
    const rowMedia = roundCents(
      rowBursts.reduce((s, b) => s + b.media_amount, 0),
    )
    lineMediaBySourceRow.push({ sourceRow: row, media: rowMedia })
    rowAcc.bursts = rowBursts.map((b) => ({ ...b }))

    if (!grouped) {
      perRow.push(rowAcc)
      continue
    }

    const gk = groupingKeyValue(keys, descriptors)
    let acc = groups.get(gk)
    if (!acc) {
      acc = {
        grouping,
        panels: [],
        bursts: [],
        production: 0,
        installation: 0,
        bought_rate: null,
        package_role: rowAcc.package_role,
      }
      groups.set(gk, acc)
    }
    acc.panels.push(panel)
    acc.production += rowAcc.production
    acc.installation += rowAcc.installation
    if (acc.bought_rate == null && rowAcc.bought_rate != null) {
      acc.bought_rate = rowAcc.bought_rate
    }
    if (profile.grid_semantics === "count") {
      mergeCountBursts(acc, rowBursts)
    } else {
      for (const b of rowBursts) acc.bursts.push({ ...b })
    }
  }

  const line_items: ProposedLineItem[] = grouped
    ? [...groups.values()].map(accToLineItem)
    : perRow.map(accToLineItem)

  const panel_count = line_items.reduce((n, li) => n + li.panels.length, 0)
  const burst_count = line_items.reduce((n, li) => n + li.bursts.length, 0)
  const total_media_amount =
    Math.round(
      line_items.reduce(
        (n, li) => n + li.bursts.reduce((m, b) => m + b.media_amount, 0),
        0,
      ) * 100,
    ) / 100

  const statedResolved = pkg
    ? {
        file_stated_total:
          pkgCells.length > 0
            ? roundCents(pkgCells.reduce((n, c) => n + c.value, 0))
            : null,
        file_stated_source:
          pkgCells.length > 0 ? ("stated_cell" as const) : null,
        warning:
          pkgCells.length > 0
            ? null
            : `No "${pkgRule!.label_includes}" row found on this sheet.`,
      }
    : unlabelledTotal != null
      ? { file_stated_total: unlabelledTotal, file_stated_source: "stated_cell" as const, warning: null }
      : resolveFileStatedTotal({
          profile,
          shape,
          lineColumnSum,
        })
  if (statedResolved.warning) warnings.push(statedResolved.warning)
  const file_stated_total = statedResolved.file_stated_total

  const section = reconcileSections({
    profile,
    shape,
    lineItems: lineMediaBySourceRow,
  })
  if (section.reason) warnings.push(section.reason)

  const rateCardHeader = profile.money_rules.rate_card?.column
  const rate_card_total = rateCardHeader
    ? sumRateCardColumn(shape, rateCardHeader, shape.data_rows)
    : null
  const rate_card_discount_pct =
    rate_card_total != null &&
    rate_card_total > 0 &&
    file_stated_total != null &&
    file_stated_total > 0
      ? (rate_card_total - file_stated_total) / rate_card_total
      : null

  if (charges_detected_total > 0) {
    warnings.push(
      `Charges detected, not imported: $${charges_detected_total.toFixed(2)} (production/installation)`,
    )
  }

  const gate = evaluateReconciliationGate({
    total_media_amount,
    file_stated_total,
  })
  // Rate card is never the price: paid sites with no placed package price block.
  const pkgReason =
    pkg && pkgPaidRows.length > 0 && pkgCells.length === 0
      ? `Paid sites but no "${pkgRule!.label_includes}" row: the site rates are rate card, not the price. Enter the money by hand.`
      : pkg && pkg.unplaced.length > 0
        ? `Package price $${pkg.unplaced[0]!.value.toFixed(2)} (row ${pkg.unplaced[0]!.row}) has no paid site above it.`
        : pkg && pkg.trailing.length > 0
          ? `${pkg.trailing.length} paid site(s) below the last "${pkgRule!.label_includes}" row (first at row ${pkg.trailing[0]}) have no package price. Enter the money by hand.`
          : null
  const accept_ok = gate.ok && section.ok && pkgReason == null
  const block_reason = !gate.ok
    ? gate.reason
    : !section.ok
      ? section.reason
      : pkgReason

  const proposal: IngestProposal = {
    publisher_name: profile.publisher_name,
    media_type: profile.media_type,
    sheet_name: shape.sheet_name,
    grid_semantics: profile.grid_semantics,
    line_items,
    reconciliation: {
      line_item_count: line_items.length,
      panel_count,
      burst_count,
      total_media_amount,
      file_stated_total,
      file_stated_source: statedResolved.file_stated_source,
      rate_card_total,
      rate_card_discount_pct,
      section_reconciliations: section.sections,
      delta: gate.delta,
      delta_pct: gate.delta_pct,
      accept_ok,
      block_reason,
      warnings,
      charges_detected_total,
    },
  }

  assertNoLineItemId(proposal)
  return proposal
}

function assertNoLineItemId(value: unknown, path = "proposal"): void {
  if (value == null) return
  if (Array.isArray(value)) {
    value.forEach((v, i) => assertNoLineItemId(v, `${path}[${i}]`))
    return
  }
  if (typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === "line_item_id") {
        throw new Error(`line_item_id must not appear on proposal (${path})`)
      }
      assertNoLineItemId(v, `${path}.${k}`)
    }
  }
}

/** Test helper: build bursts from an explicit cell list + grid column dates. */
export function buildBurstsFromCellsForTest(
  profile: PublisherProfileConfig,
  cells: string[],
  periods: { start_date: string; end_date: string }[],
): ProposedBurst[] {
  return shapeFromCellsForTest(profile, cells, periods).bursts
}

/** Test helper: build panel flights from the same cell list as bursts. */
export function buildFlightsFromCellsForTest(
  profile: PublisherProfileConfig,
  cells: string[],
  periods: { start_date: string; end_date: string }[],
): ProposedPanelFlight[] {
  return shapeFromCellsForTest(profile, cells, periods).flights
}

function shapeFromCellsForTest(
  profile: PublisherProfileConfig,
  cells: string[],
  periods: { start_date: string; end_date: string }[],
): { bursts: ProposedBurst[]; flights: ProposedPanelFlight[] } {
  const row: string[] = []
  cells.forEach((c, i) => {
    row[i + 1] = c
  })
  const shape: DetectedSheetShape = {
    sheet_name: "test",
    header_row: 1,
    header_confidence: 1,
    descriptor_columns: [],
    descriptor_confidence: 1,
    grid_columns: periods.map((p, i) => ({
      col: i + 1,
      header: p.start_date,
      start_date: p.start_date,
      end_date: p.end_date,
      confidence: 1,
    })),
    grid_confidence: 1,
    grouping_rows: [],
    data_rows: [2],
    matrix: [[], [], row],
    file_stated_total: null,
    line_item_sheet_confidence: 1,
  }
  return {
    bursts: buildBurstsForRow(profile, shape, 2),
    flights: buildFlightsForRow(profile, shape, 2),
  }
}
