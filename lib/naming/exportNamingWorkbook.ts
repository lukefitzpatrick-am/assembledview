import type ExcelJS from "exceljs"

import { BRAND } from "@/lib/brand"
import { excelFont, fillForHex, paintSandHeader, stampAptos } from "@/lib/excel/brandSheet"
import { coerceBurstDateLocal } from "@/lib/mediaplan/burstDate"
import { resolveLineItemBursts } from "@/lib/mediaplan/deriveBursts"
import type { MediaContainerBestPractice, Publisher } from "@/lib/types/publisher"

import { chosenPublishersFor, renderBestPracticeBlock } from "./bestPractice"
import type { CarriedRow, NamingBuild } from "./carryNamingBuild"
import {
  channelRows,
  collectSkippedLineItems,
  deriveChannelTabs,
  type ChannelDetailRow,
  type ChannelFamily,
  type ChannelTab,
  type TokenOverrides,
} from "./channelTabs"
import { slugify } from "./compose"
import {
  INVALID_NAME_CELL,
  NEEDS_INPUT_CELL,
  emptyRequiredFreeKeysOnly,
} from "./exportTraffickingWorkbook"
import type { PlanGlobals } from "./fromPlan"
import { levelNeedsLineItemSeed, templatesForPlatform } from "./fromPlan"
import { composeFormula, type FormulaRefs } from "./formula"
import { nameLimit } from "./nameChecks"
import { PICKLISTS, TEMPLATES } from "./templates"
import type { NamingTemplate, TemplateElement } from "./types"

export { INVALID_NAME_CELL, NEEDS_INPUT_CELL, emptyRequiredFreeKeysOnly }

/** Stable Input-sheet global addresses (formula refs depend on these). */
export const INPUT_GLOBAL_CELLS = {
  brand: { row: 1, col: 2 },
  campaign: { row: 2, col: 2 },
  mba: { row: 3, col: 2 },
  month_start: { row: 4, col: 2 },
} as const

export const INPUT_TABLE_HEADER_ROW = 6
export const INPUT_TABLE_DATA_START_ROW = 7

/** Input-sheet columns. Order is law for formula column refs: only append. */
export const INPUT_COLUMNS = [
  "line_item_id",
  "channelKey",
  "tab_label",
  "family",
  "publisher",
  "media_type",
  "buy_type",
  "targeting_raw",
  "targeting_token",
  "geo_raw",
  "geo_token",
  "creative_name",
  "size",
  "publisher_token",
  "rows_built",
  "status",
] as const

export type InputColumn = (typeof INPUT_COLUMNS)[number]

const INPUT_SHEET_NAME = "Input sheet"
const LISTS_SHEET_NAME = "Lists"

/** Blank rows under each level, formulas ready, for the trader's own splits. */
export const SPARE_ROWS = 10

/** Social lines get one tab per platform (Luke, Q804); fb and ig share Meta. */
const SOCIAL_TABS: ReadonlyArray<{
  label: string
  codes: readonly string[]
  levelNames?: Record<string, string>
}> = [
  { label: "Meta", codes: ["fbig", "fb", "ig"] },
  { label: "TikTok", codes: ["tt"], levelNames: { ad_set: "Ad group" } },
  { label: "LinkedIn", codes: ["li"], levelNames: { campaign: "Campaign group", ad_set: "Campaign" } },
  { label: "Pinterest", codes: ["pi"], levelNames: { ad_set: "Ad group" } },
  { label: "X", codes: ["tw"], levelNames: { ad_set: "Ad group" } },
  { label: "Snapchat", codes: ["sc"], levelNames: { ad_set: "Ad squad" } },
  { label: "Reddit", codes: ["rd"], levelNames: { ad_set: "Ad group" } },
]

const GLOBAL_KEYS = new Set(["brand", "client", "campaign", "mba", "month_start"])
const LINE_KEYS: Record<string, InputColumn> = {
  publisher: "publisher_token",
  media_type: "media_type",
  targeting: "targeting_token",
  buy_type: "buy_type",
  line_item_id: "line_item_id",
}
const PARENT_LEVEL: Record<string, string> = {
  campaign_name: "campaign",
  io_name: "insertion_order",
}
/** Plan creative text longer than this is a description, not a name: the trader types one. */
const CREATIVE_NAME_MAX = 40

const PLAN_FILL = fillForHex(BRAND.derived.sandTint)
const YOURS_FILL = fillForHex(BRAND.colour.lime)

const GLOBAL_RULES = [
  "Plan cells (sand) come from the plan through the Input sheet. Change the plan in AssembledView, not the cell.",
  "Your cells (green) are yours: pick from the list or type your own words. Spaces and dashes in your words become _.",
  "Split a plan line: copy its row, or fill a spare row under the level, pick the same line, and add a split word so the names differ.",
  "Many rows can use one line. One row is for one line only.",
  "line_item_id is ALWAYS the last element at each platform's pacing level. Pacing reads it back.",
  "Every level has an optional split word (custom where the level already had one). Empty, it changes nothing.",
  "Check column: a note means the name needs a look (same name as another row, line not on the plan, empty green cell, too long). The download is never blocked.",
  "Rows built and Status on the Input sheet count the rows at each line's pacing level.",
  "Element values use _ internally; - is the separator.",
  "Rows without line_item_id cannot sync — see Skipped rows on the Input sheet.",
]

export type NamingWorkbookInput = {
  globals: PlanGlobals
  lineItems: Record<string, unknown[]>
  version: string | number
  publishers?: Publisher[]
  containerBestPractice?: MediaContainerBestPractice[]
  tokenOverrides?: TokenOverrides
  /** The trader's last workbook (Q803): their rows come across and a Changes tab lists what to do. */
  carry?: NamingBuild
}

type LineRow = ChannelDetailRow & { sizes: string[] }

type SheetPlan = {
  label: string
  family: ChannelFamily
  containerKey: string
  lines: LineRow[]
  levelNames?: Record<string, string>
}

type Kind = "literal" | "global" | "line" | "parent" | "pick" | "free"

type Block = {
  level: string
  nameRange: string
  names: string[]
  byCode: Map<string, string>
  cellOf: Map<string, string>
  /** carried rows: old name -> new name, so child rows keep pointing at their parent */
  renamed: Map<string, string>
}

type Seed = {
  line?: LineRow
  /** a carried row's line id, kept even when the line has left the plan */
  lineId?: string
  size?: string
  code?: string
  month?: string
  parent?: string
  carried?: CarriedRow
  /** a carried row whose line is now on another tab */
  movedTo?: string
}

type Change = { tab: string; level: string; line: string; oldName: string; newName: string; todo: string }

type Ctx = {
  globals: PlanGlobals
  idRange: string
  lists: Map<string, string>
  lineItems: Record<string, unknown[]>
  lineById: Map<string, LineRow>
  carry?: NamingBuild
  /** "sheet|block title" pairs of the old file that found a home */
  carryUsed: Set<string>
  changes: Change[]
}

function colLetter(col1Based: number): string {
  let n = col1Based
  let s = ""
  while (n > 0) {
    const rem = (n - 1) % 26
    s = String.fromCharCode(65 + rem) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

function quoteSheet(name: string): string {
  return `'${name.replace(/'/g, "''")}'`
}

function inputAbsRef(col1Based: number, row: number): string {
  return `${quoteSheet(INPUT_SHEET_NAME)}!$${colLetter(col1Based)}$${row}`
}

function inputColIndex(key: InputColumn): number {
  return INPUT_COLUMNS.indexOf(key) + 1
}

function levelHeading(level: string, names?: Record<string, string>): string {
  if (names?.[level]) return names[level]
  const spaced = level.replace(/_/g, " ")
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

export function namingWorkbookFilename(
  mba: string,
  version: string | number,
  date: Date = new Date(),
): string {
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, "0")
  const d = String(date.getUTCDate()).padStart(2, "0")
  const stem = String(mba || "mba")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "")
  const ver = String(version ?? "")
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "")
  return `naming-${stem || "mba"}-v${ver || "0"}-${y}${m}${d}.xlsx`
}

/** "300x250, 728x90" or "15s" → distinct size tokens. */
function splitSizes(raw: string | undefined): string[] {
  return String(raw ?? "")
    .split(/[,;\n/|&+]+|\band\b/i)
    .map((s) => s.trim().toLowerCase().replace(/\s+/g, ""))
    .filter(Boolean)
}

/** One row per line id (plans can repeat a line once per burst), sizes merged. */
function dedupeLines(rows: ChannelDetailRow[]): LineRow[] {
  const byId = new Map<string, LineRow>()
  for (const row of rows) {
    const seen = byId.get(row.line_item_id)
    if (!seen) {
      byId.set(row.line_item_id, { ...row, sizes: splitSizes(row.size) })
      continue
    }
    for (const s of splitSizes(row.size)) if (!seen.sizes.includes(s)) seen.sizes.push(s)
  }
  return [...byId.values()]
}

/** The months this tab's lines run, in order; all twelve if none has dates. */
function campaignMonths(lineItems: Record<string, unknown[]>, ids: Set<string>): string[] {
  let first: Date | null = null
  let last: Date | null = null
  for (const items of Object.values(lineItems)) {
    if (!Array.isArray(items)) continue
    for (const item of items) {
      const raw = item as Record<string, unknown> | null
      if (!ids.has(String(raw?.line_item_id ?? raw?.lineItemId ?? ""))) continue
      for (const burst of resolveLineItemBursts(item)) {
        const s = coerceBurstDateLocal(burst?.startDate ?? burst?.start_date)
        const e = coerceBurstDateLocal(burst?.endDate ?? burst?.end_date) ?? s
        if (s && (!first || s < first)) first = s
        if (e && (!last || e > last)) last = e
      }
    }
  }
  const all = PICKLISTS.months
  if (!first || !last) return [...all]
  const out: string[] = []
  const cursor = new Date(first.getFullYear(), first.getMonth(), 1)
  while (cursor <= last && out.length < 12) {
    out.push(all[cursor.getMonth()])
    cursor.setMonth(cursor.getMonth() + 1)
  }
  return out
}

/** Every level gets an optional split word unless it already has an optional free part. */
function withSplit(template: NamingTemplate): NamingTemplate {
  if (template.elements.some((el) => el.source === "free" && el.optional)) return template
  const split: TemplateElement = { key: "split", source: "free", optional: true }
  const elements = [...template.elements]
  const idAt = elements.findIndex((el) => el.isLineItemId)
  elements.splice(idAt < 0 ? elements.length : idAt, 0, split)
  return { ...template, elements }
}

function kindOf(el: TemplateElement): Kind {
  if (el.source === "literal") return "literal"
  if (el.source === "picklist") return "pick"
  if (el.source === "free" || el.key === "creative_name") return "free"
  if (PARENT_LEVEL[el.key]) return "parent"
  if (GLOBAL_KEYS.has(el.key)) return "global"
  if (LINE_KEYS[el.key]) return "line"
  return "free"
}

function cleanWord(value: string): string {
  // Same as the sheet: TRIM (collapses spaces), then each space or dash to _.
  return value.trim().replace(/ +/g, " ").replace(/[ -]/g, "_")
}

/** JS twin of the name formula: same parts, same skips, used for cached results. */
function nameFromValues(template: NamingTemplate, values: Record<string, string>): string {
  const parts: string[] = []
  for (const el of template.elements) {
    const kind = kindOf(el)
    const raw = kind === "literal" ? String(el.literal ?? el.key) : values[el.key] ?? ""
    const v = kind === "free" || kind === "pick" ? cleanWord(raw) : raw
    // Same skip rule as composeFormula: only optional and source "free" parts drop out when blank.
    if (!v && (el.source === "free" || el.optional)) continue
    parts.push(v)
  }
  return parts.join("-").toLowerCase()
}

function globalValue(key: string, globals: PlanGlobals): string {
  if (key === "client") return globals.client || globals.brand
  return String(globals[key as keyof PlanGlobals] ?? "")
}

function lineValue(key: string, line: LineRow | undefined): string {
  if (!line) return ""
  if (key === "publisher") return slugify(line.publisher)
  if (key === "targeting") return line.targeting_token
  return String(line[key as keyof LineRow] ?? "")
}

function seedValues(
  template: NamingTemplate,
  ctx: Ctx,
  seed: Seed,
): Record<string, string> {
  const values: Record<string, string> = {}
  for (const el of template.elements) {
    const kind = kindOf(el)
    if (kind === "global") values[el.key] = globalValue(el.key, ctx.globals)
    else if (kind === "line") values[el.key] = el.key === "line_item_id" && !seed.line ? seed.lineId ?? "" : lineValue(el.key, seed.line)
    else if (kind === "parent") values[el.key] = seed.parent ?? ""
    else if (kind === "pick") {
      if (el.key === "size") values[el.key] = seed.size ?? ""
      else if (el.key === "platform_code") values[el.key] = seed.code ?? ""
      else if (el.key === "month") values[el.key] = seed.month ?? ""
      else if (el.key === "geo") values[el.key] = seed.line?.geo_token ?? ""
      else values[el.key] = PICKLISTS[el.picklist ?? ""]?.[0] ?? ""
    } else if (kind === "free") {
      if (el.key === "creative_name") {
        const c = slugify(seed.line?.creative_name ?? "")
        values[el.key] = c.length <= CREATIVE_NAME_MAX ? c : ""
      } else if (el.key === "geo") values[el.key] = seed.line?.geo_token ?? ""
      else values[el.key] = ""
    }
    // A carried row keeps the trader's own cells (its parent is mapped by the caller).
    const kept = seed.carried?.values[el.key]
    if (kept !== undefined && (kind === "pick" || kind === "free")) values[el.key] = kept
  }
  return values
}

function writeInputSheet(
  workbook: ExcelJS.Workbook,
  globals: PlanGlobals,
  inputRows: ChannelDetailRow[],
  lineItems: Record<string, unknown[]>,
): ExcelJS.Worksheet {
  const sheet = workbook.addWorksheet(INPUT_SHEET_NAME)
  for (let c = 1; c <= INPUT_COLUMNS.length; c++) {
    sheet.getColumn(c).width = c === 1 ? 16 : 18
  }

  const globalEntries: Array<[keyof typeof INPUT_GLOBAL_CELLS, string]> = [
    ["brand", globals.brand],
    ["campaign", globals.campaign],
    ["mba", globals.mba],
    ["month_start", globals.month_start],
  ]
  for (const [key, value] of globalEntries) {
    const { row, col } = INPUT_GLOBAL_CELLS[key]
    sheet.getCell(row, 1).value = key
    sheet.getCell(row, 1).font = { bold: true }
    sheet.getCell(row, col).value = value
  }

  INPUT_COLUMNS.forEach((h, i) => {
    const cell = sheet.getCell(INPUT_TABLE_HEADER_ROW, i + 1)
    cell.value = h
    paintSandHeader(cell)
  })

  sheet.views = [{ state: "frozen", ySplit: INPUT_TABLE_HEADER_ROW, activeCell: "A7" }]

  inputRows.forEach((row, idx) => {
    const r = INPUT_TABLE_DATA_START_ROW + idx
    const values: Partial<Record<InputColumn, string>> = {
      line_item_id: row.line_item_id,
      channelKey: row.channelKey,
      tab_label: row.tab_label,
      family: row.family,
      publisher: row.publisher,
      media_type: row.media_type,
      buy_type: row.buy_type,
      targeting_raw: row.targeting_raw,
      targeting_token: row.targeting_token,
      geo_raw: row.geo_raw,
      geo_token: row.geo_token,
      creative_name: row.creative_name,
      size: row.size ?? "",
      publisher_token: slugify(row.publisher),
    }
    for (const [key, value] of Object.entries(values)) {
      sheet.getCell(r, inputColIndex(key as InputColumn)).value = value
    }
  })

  const skipped = collectSkippedLineItems(lineItems)
  let noteRow = INPUT_TABLE_DATA_START_ROW + Math.max(inputRows.length, 1) + 2
  sheet.getCell(noteRow, 1).value = "Skipped rows (cannot sync)"
  sheet.getCell(noteRow, 1).font = { bold: true }
  noteRow++
  sheet.getCell(noteRow, 1).value =
    "reason: missing_line_item_id — line items with no id are excluded from channel tabs"
  noteRow++

  const total = skipped.reduce((sum, g) => sum + g.count, 0)
  sheet.getCell(noteRow, 1).value = `Total skipped count: ${total}`
  noteRow++

  if (skipped.length === 0) {
    sheet.getCell(noteRow, 1).value = "(none)"
  } else {
    ;["channel", "publisher", "count"].forEach((h, i) => {
      sheet.getCell(noteRow, i + 1).value = h
      paintSandHeader(sheet.getCell(noteRow, i + 1))
    })
    noteRow++
    for (const g of skipped) {
      sheet.getCell(noteRow, 1).value = g.channelKey
      sheet.getCell(noteRow, 2).value = g.publisher
      sheet.getCell(noteRow, 3).value = g.count
      noteRow++
    }
  }
  return sheet
}

function writeListsSheet(workbook: ExcelJS.Workbook): Map<string, string> {
  const sheet = workbook.addWorksheet(LISTS_SHEET_NAME)
  sheet.state = "hidden"
  const ranges = new Map<string, string>()
  Object.entries(PICKLISTS).forEach(([key, list], i) => {
    const col = i + 1
    sheet.getCell(1, col).value = key
    list.forEach((v, j) => {
      sheet.getCell(j + 2, col).value = v
    })
    const letter = colLetter(col)
    ranges.set(key, `${quoteSheet(LISTS_SHEET_NAME)}!$${letter}$2:$${letter}$${list.length + 1}`)
  })
  return ranges
}

function listValidation(range: string): ExcelJS.DataValidation {
  // Warn-free: a trader may need a value the list does not have yet (a new size).
  return { type: "list", allowBlank: true, formulae: [range], showErrorMessage: false }
}

/**
 * One level block: header, seeded rows, then SPARE_ROWS blank rows whose
 * formulas fill in once the trader picks a line (or fills the first green cell).
 */
function writeBlock(
  sheet: ExcelJS.Worksheet,
  startRow: number,
  template: NamingTemplate,
  ctx: Ctx,
  seeds: Seed[],
  parent: Block | undefined,
  levelNames: Record<string, string> | undefined,
  tab: string,
): { block: Block; nextRow: number; lineRange?: string; rowsPerLine: Map<string, number> } {
  const aug = withSplit(template)
  const hasLine = levelNeedsLineItemSeed(template)
  const keys = [...(hasLine ? ["line"] : []), ...aug.elements.map((el) => el.key)]
  const colOf = new Map(keys.map((k, i) => [k, i + 1]))
  const nameCol = keys.length + 1
  const checkCol = keys.length + 2
  const limit = nameLimit(template.platform, template.level)
  const parentEl = aug.elements.find((el) => kindOf(el) === "parent")

  let row = startRow
  const title = sheet.getCell(row, 1)
  title.value = levelHeading(template.level, levelNames)
  title.font = excelFont({ bold: true, size: 12 })
  row++
  ;[...keys.map((k) => (k === "split" ? "split (your word)" : k)), "Name", "Check"].forEach(
    (h, i) => paintSandHeader(Object.assign(sheet.getCell(row, i + 1), { value: h })),
  )
  row++

  // Seeded rows first, deduped on their name (one package, not one per line). Carried rows are the trader's: never dropped.
  const seeded: Array<{ seed: Seed; values: Record<string, string>; name: string }> = []
  const seenNames = new Set<string>()
  for (const seed of seeds) {
    const values = seedValues(aug, ctx, seed)
    const name = nameFromValues(aug, values)
    if (!seed.carried && seenNames.has(name)) continue
    seenNames.add(name)
    seeded.push({ seed, values, name })
  }
  const nameCount = new Map<string, number>()
  for (const x of seeded) nameCount.set(x.name, (nameCount.get(x.name) ?? 0) + 1)

  const firstRow = row
  const lastRow = row + seeded.length + SPARE_ROWS - 1
  const nameLetter = colLetter(nameCol)
  const nameRange = `$${nameLetter}$${firstRow}:$${nameLetter}$${lastRow}`
  const firstYoursKey = keys.find((k) => {
    if (k === "line") return true
    const el = aug.elements.find((e) => e.key === k)
    return el ? ["pick", "free", "parent"].includes(kindOf(el)) : false
  })
  const block: Block = { level: template.level, nameRange, names: [], byCode: new Map(), cellOf: new Map(), renamed: new Map() }
  const rowsPerLine = new Map<string, number>()

  for (let i = 0; i < seeded.length + SPARE_ROWS; i++) {
    const r = firstRow + i
    const s = seeded[i]
    if (!s && !firstYoursKey) break
    const local = (key: string) => `$${colLetter(colOf.get(key)!)}${r}`
    const trigger = firstYoursKey ? local(firstYoursKey) : ""
    // Spare rows stay blank until the trader fills their first green cell.
    const whenUsed = (expr: string) => (s ? expr : `IF(${trigger}="","",${expr})`)
    const refs: FormulaRefs = {}
    const required: string[] = []
    const fromPlan: string[] = []

    if (hasLine) {
      const cell = sheet.getCell(r, 1)
      cell.value = s?.seed.line?.line_item_id ?? s?.seed.lineId ?? ""
      cell.fill = YOURS_FILL
      cell.dataValidation = listValidation(ctx.idRange)
      required.push(local("line"))
    }

    for (const el of aug.elements) {
      const kind = kindOf(el)
      const cell = sheet.getCell(r, colOf.get(el.key)!)
      const seedValue = s?.values[el.key] ?? ""
      if (kind === "literal") {
        const lit = el.literal ?? el.key
        cell.value = s ? lit : { formula: whenUsed(`"${lit}"`), result: "" }
        cell.fill = PLAN_FILL
        continue
      }
      if (kind === "global") {
        const g = INPUT_GLOBAL_CELLS[el.key as keyof typeof INPUT_GLOBAL_CELLS]
        const value = globalValue(el.key, ctx.globals)
        cell.value = g
          ? { formula: whenUsed(inputAbsRef(g.col, g.row)), result: s ? value : "" }
          : s
            ? value
            : { formula: whenUsed(`"${value.replace(/"/g, '""')}"`), result: "" }
        cell.fill = PLAN_FILL
        refs[el.key] = local(el.key)
        if (!el.optional) fromPlan.push(local(el.key))
        continue
      }
      if (kind === "line") {
        const idCell = `$A${r}`
        const formula =
          el.key === "line_item_id"
            ? `IF(${idCell}="","",${idCell})`
            : `IF(${idCell}="","",IFERROR(INDEX(${ctx.idRange.replace(/\$A\$/g, `$${colLetter(inputColIndex(LINE_KEYS[el.key]))}$`)},MATCH(${idCell},${ctx.idRange},0))&"",""))`
        cell.value = { formula, result: seedValue }
        cell.fill = PLAN_FILL
        refs[el.key] = local(el.key)
        if (!el.optional) fromPlan.push(local(el.key))
        continue
      }
      // A seeded parent links to its parent's name cell, so it follows edits there.
      const parentCell = kind === "parent" && s ? parent?.cellOf.get(seedValue) : undefined
      cell.value = parentCell ? { formula: parentCell, result: seedValue } : seedValue
      cell.fill = YOURS_FILL
      if (!el.optional) required.push(local(el.key))
      if (kind === "parent" && parent) cell.dataValidation = listValidation(parent.nameRange)
      if (kind === "pick" && el.picklist && ctx.lists.has(el.picklist)) {
        cell.dataValidation = listValidation(ctx.lists.get(el.picklist)!)
      }
      refs[el.key] =
        kind === "free" || kind === "pick"
          ? `SUBSTITUTE(SUBSTITUTE(TRIM(${local(el.key)})," ","_"),"-","_")`
          : local(el.key)
    }

    const body = composeFormula(aug, refs).replace(/^=/, "")
    sheet.getCell(r, nameCol).value = {
      formula: whenUsed(body),
      result: s?.name ?? "",
    }

    // Check: warns, never blocks (Luke, 7 Dec). Excel works it out live.
    const n = `$${nameLetter}${r}`
    const parts: string[] = []
    if (hasLine) {
      parts.push(`IF(COUNTIF(${ctx.idRange},$A${r})=0,"Line not on this plan. ","")`)
    }
    if (required.length) {
      parts.push(`IF(OR(${required.map((c) => `${c}=""`).join(",")}),"Fill the green cells. ","")`)
    }
    if (fromPlan.length) {
      parts.push(`IF(OR(${fromPlan.map((c) => `${c}=""`).join(",")}),"Plan value missing, fix the plan in AV. ","")`)
    }
    // SUMPRODUCT, not COUNTIF: COUNTIF fails past 255 characters and reads * ? ~ as wildcards.
    if (parentEl && parent) {
      parts.push(
        `IF(SUMPRODUCT(--(${parent.nameRange}=${local(parentEl.key)}))=0,"Pick a ${levelHeading(parent.level, levelNames).toLowerCase()} from the list. ","")`,
      )
    }
    parts.push(`IF(SUMPRODUCT(--(${nameRange}=${n}))>1,"Same name as another row, add a split word. ","")`)
    parts.push(`IF(LEN(${n})>${limit},"Over the ${limit} character limit. ","")`)
    const emptyYours = aug.elements.some(
      (el) => !el.optional && ["pick", "free", "parent"].includes(kindOf(el)) && !s?.values[el.key],
    )
    const planGap = aug.elements.some(
      (el) => !el.optional && ["global", "line"].includes(kindOf(el)) && !s?.values[el.key],
    )
    const cached = s
      ? [
          hasLine && !s.seed.line ? "Line not on this plan. " : "",
          emptyYours ? "Fill the green cells. " : "",
          planGap ? "Plan value missing, fix the plan in AV. " : "",
          parentEl && parent && !parent.names.includes(s.values[parentEl.key] ?? "")
            ? `Pick a ${levelHeading(parent.level, levelNames).toLowerCase()} from the list. `
            : "",
          (nameCount.get(s.name) ?? 0) > 1 ? "Same name as another row, add a split word. " : "",
          s.name.length > limit ? `Over the ${limit} character limit. ` : "",
        ]
          .join("")
          .trim()
      : ""
    const check = sheet.getCell(r, checkCol)
    check.value = { formula: `IF(${n}="","",TRIM(${parts.join("&")}))`, result: cached }
    check.font = excelFont({ bold: true, color: { argb: `FF${BRAND.functional.coralText.slice(1)}` } })

    if (s) {
      block.names.push(s.name)
      block.cellOf.set(s.name, `$${nameLetter}$${r}`)
      if (s.seed.carried) block.renamed.set(s.seed.carried.oldName, s.name)
      if (ctx.carry) {
        const line = s.seed.line?.line_item_id ?? s.seed.lineId ?? ""
        const level = levelHeading(template.level, levelNames)
        const oldName = s.seed.carried?.oldName ?? ""
        const todo = !s.seed.carried
          ? `New: build it in ${tab}`
          : hasLine && !s.seed.line
            ? `Line is off the plan: pause it in ${tab}, don't delete`
            : s.seed.movedTo
              ? `Line moved to ${s.seed.movedTo}: pause it in ${tab}, build it there`
              : oldName !== s.name
              ? `Rename it in ${tab}`
              : ""
        if (todo) ctx.changes.push({ tab, level, line, oldName, newName: hasLine && !s.seed.line ? "" : s.name, todo })
      }
      if (s.seed.code) block.byCode.set(s.seed.code, s.name)
      const id = s.seed.line?.line_item_id
      if (id) rowsPerLine.set(id, (rowsPerLine.get(id) ?? 0) + 1)
    }
    row = r + 1
  }

  return {
    block,
    nextRow: row + 1,
    lineRange: hasLine ? `$A$${firstRow}:$A$${lastRow}` : undefined,
    rowsPerLine,
  }
}

function writeChannelSheet(
  workbook: ExcelJS.Workbook,
  plan: SheetPlan,
  ctx: Ctx,
  lineTabRange: Map<string, { range: string; count: number }>,
): void {
  const sheet = workbook.addWorksheet(plan.label)
  const templates = templatesForPlatform(plan.family)
  const codes = [...new Set(plan.lines.map((l) => l.social_code).filter((c): c is string => !!c))]
  const blocks = new Map<string, Block>()
  let row = 1

  for (const template of templates) {
    const keys = template.elements.map((el) => el.key)
    const parentKey = keys.find((k) => PARENT_LEVEL[k])
    const parent = parentKey ? blocks.get(PARENT_LEVEL[parentKey]) : undefined
    const parentFor = (line?: LineRow) =>
      (line?.social_code && parent?.byCode.get(line.social_code)) || parent?.names[0] || ""

    let seeds: Seed[]
    if (levelNeedsLineItemSeed(template)) {
      seeds = plan.lines.flatMap((line) =>
        (keys.includes("size") && line.sizes.length ? line.sizes : [undefined]).map((size) => ({
          line,
          size,
          parent: parentFor(line),
        })),
      )
    } else if (keys.includes("platform_code")) {
      seeds = (codes.length ? codes : [""]).map((code) => ({ code }))
    } else if (keys.includes("month")) {
      seeds = (parent?.names ?? [""]).flatMap((p) => campaignMonths(ctx.lineItems, new Set(plan.lines.map((l) => l.line_item_id))).map((month) => ({ parent: p, month })))
    } else if (parentKey) {
      seeds = (parent?.names.length ? parent.names : [""]).map((p) => ({ parent: p }))
    } else {
      seeds = [{}]
    }

    const title = levelHeading(template.level, plan.levelNames)
    const carried = ctx.carry?.sheets.get(plan.label)?.get(title)
    if (carried) {
      ctx.carryUsed.add(`${plan.label}|${title}`)
      const parentEl = template.elements.find((el) => PARENT_LEVEL[el.key])
      const hasLine = levelNeedsLineItemSeed(template)
      const kept: Seed[] = carried.map((row) => {
        const lineId = hasLine ? row.values.line ?? "" : undefined
        const oldParent = parentEl ? row.values[parentEl.key] ?? "" : undefined
        // A line now on another tab still names the same way (the sheet looks it up), but Changes says it moved.
        const line = lineId ? ctx.lineById.get(lineId) : undefined
        return {
          carried: row,
          lineId,
          line,
          movedTo: line && !plan.lines.some((l) => l.line_item_id === lineId) ? line.tab_label : undefined,
          code: row.values.platform_code || undefined,
          month: row.values.month || undefined,
          size: row.values.size || undefined,
          parent: oldParent === undefined ? undefined : parent?.renamed.get(oldParent) ?? oldParent,
        }
      })
      // Plan rows the trader never had, matched on what AV seeds by: line and size, platform code, month, parent.
      const seedKey = (k: Seed) => [k.line?.line_item_id ?? k.lineId, k.size, k.code, k.month, k.parent].map((v) => v ?? "").join("|")
      const keptKeys = new Set(
        kept.map((k) =>
          seedKey({
            ...k,
            size: keys.includes("size") && k.line?.sizes.length ? k.size : undefined,
            parent: hasLine ? undefined : k.parent,
          }),
        ),
      )
      seeds = [...kept, ...seeds.filter((seed) => !keptKeys.has(seedKey({ ...seed, parent: hasLine ? undefined : seed.parent })))]
    }

    const out = writeBlock(sheet, row, template, ctx, seeds, parent, plan.levelNames, plan.label)
    blocks.set(template.level, out.block)
    if (template.isPacingGrain && out.lineRange) {
      for (const line of plan.lines) {
        lineTabRange.set(line.line_item_id, {
          range: `${quoteSheet(plan.label)}!${out.lineRange}`,
          count: out.rowsPerLine.get(line.line_item_id) ?? 0,
        })
      }
    }
    row = out.nextRow
  }

  const widest = Math.max(14, ...templates.map((t) => t.elements.length + 4))
  for (let c = 1; c <= widest; c++) sheet.getColumn(c).width = 20
  stampAptos(sheet)
}

function writeStartSheet(workbook: ExcelJS.Workbook, globals: PlanGlobals, version: string | number): void {
  const sheet = workbook.addWorksheet("Start here")
  sheet.getColumn(1).width = 110
  const lines = [
    `Naming conventions: ${globals.campaign} (${globals.mba}), plan version ${version}`,
    "",
    "1. Each platform has its own tab. Each tab has its levels top to bottom (campaign, then the levels under it).",
    "2. AV has made one row for each plan line at each level. Simple campaigns need no more work.",
    "3. Sand cells come from the plan. Green cells are yours: pick from the list or type.",
    "4. To split a line into more campaigns, ad sets, ad groups or packages: copy its row (or use a blank row under the level), pick the same line, and add a split word.",
    "5. Names build themselves. The line id is always last at the pacing level, so delivery matches the plan.",
    "6. Read the Check column. A note there means the name needs a look. Nothing is blocked.",
    "7. The Input sheet shows each line's Rows built and Status (Built or Not built).",
    "8. Best practice notes for each channel and publisher are on the Guide tab.",
    "9. Add rows inside a level's block (use its blank rows, or insert rows above the last one). Rows below a block are not counted or checked.",
    "10. A blank row fills in once its first green cell (the line, or the first pick) is filled.",
  ]
  lines.forEach((text, i) => {
    sheet.getCell(i + 1, 1).value = text
  })
  sheet.getCell(1, 1).font = excelFont({ bold: true, size: 14 })
  stampAptos(sheet)
}

/** What the trader must do in the platforms after a republish. Old rows with no home here are paused, never deleted. */
function writeChangesSheet(sheet: ExcelJS.Worksheet, carry: NamingBuild, ctx: Ctx): void {
  const rows = [...ctx.changes]
  for (const [tab, blocks] of carry.sheets) {
    for (const [level, carried] of blocks) {
      if (ctx.carryUsed.has(`${tab}|${level}`)) continue
      for (const row of carried) {
        rows.push({ tab, level, line: row.values.line ?? "", oldName: row.oldName, newName: "", todo: `Gone from the plan: pause it in ${tab}, don't delete` })
      }
    }
  }
  const head = ["Tab", "Level", "Line", "Old name", "New name", "What to do"]
  head.forEach((h, i) => paintSandHeader(Object.assign(sheet.getCell(1, i + 1), { value: h })))
  rows.forEach((c, i) => {
    sheet.getRow(i + 2).values = [c.tab, c.level, c.line, c.oldName, c.newName, c.todo]
  })
  if (!rows.length) sheet.getCell(2, 1).value = "Nothing to change in the platforms: every name is the same as last time."
  ;[16, 18, 18, 60, 60, 44].forEach((w, i) => (sheet.getColumn(i + 1).width = w))
  sheet.views = [{ state: "frozen", ySplit: 1 }]
  stampAptos(sheet)
}

function writeGuideSheet(
  workbook: ExcelJS.Workbook,
  plans: SheetPlan[],
  publishers: Publisher[],
  containerBestPractice: MediaContainerBestPractice[],
): void {
  const sheet = workbook.addWorksheet("Guide")
  sheet.getColumn(1).width = 120
  const done = new Set<string>()
  let row = 1
  for (const plan of plans) {
    const containerNote =
      containerBestPractice.find((c) => c.media_container === plan.containerKey && c.is_active)
        ?.best_practice ?? null
    if (plan.containerKey && !done.has(`c:${plan.containerKey}`)) {
      done.add(`c:${plan.containerKey}`)
      row = renderBestPracticeBlock(sheet, row, `Best Practice - ${plan.label}`, containerNote, 1)
    }
    for (const publisher of chosenPublishersFor(plan.lines, publishers)) {
      if (done.has(`p:${publisher.id}`)) continue
      done.add(`p:${publisher.id}`)
      row = renderBestPracticeBlock(
        sheet,
        row,
        `Best Practice - ${publisher.publisher_name}`,
        publisher.best_practice ?? null,
        1,
      )
    }
  }
  if (row === 1) sheet.getCell(1, 1).value = "No best practice notes for these channels yet."
  stampAptos(sheet)
}

function writeRulesSheet(workbook: ExcelJS.Workbook): void {
  const sheet = workbook.addWorksheet("Rules")
  sheet.getColumn(1).width = 14
  sheet.getColumn(2).width = 18
  sheet.getColumn(3).width = 72
  sheet.getColumn(4).width = 14

  ;["platform", "level", "element_order", "pacing_grain"].forEach((h, i) => {
    paintSandHeader(Object.assign(sheet.getCell(1, i + 1), { value: h }))
  })

  let rowIndex = 2
  for (const template of TEMPLATES) {
    sheet.getCell(rowIndex, 1).value = template.platform
    sheet.getCell(rowIndex, 2).value = template.level
    sheet.getCell(rowIndex, 3).value = withSplit(template).elements.map((el) => el.key).join(" - ")
    sheet.getCell(rowIndex, 4).value = template.isPacingGrain ? "yes" : "no"
    rowIndex++
  }

  rowIndex += 1
  sheet.getCell(rowIndex, 1).value = "Global rules"
  sheet.getCell(rowIndex, 1).font = { bold: true }
  rowIndex++
  for (const line of GLOBAL_RULES) {
    sheet.getCell(rowIndex, 1).value = line
    sheet.mergeCells(rowIndex, 1, rowIndex, 4)
    rowIndex++
  }
  stampAptos(sheet)
}

/** Channel tabs as today, with Social split into one tab per platform (Q804). */
function sheetPlans(tabs: ChannelTab[], lineItems: Record<string, unknown[]>, tokenOverrides?: TokenOverrides): SheetPlan[] {
  const plans: SheetPlan[] = []
  for (const tab of tabs) {
    const lines = dedupeLines(channelRows(tab, lineItems, tokenOverrides).rows)
    if (tab.channelKey !== "socialMedia") {
      plans.push({ label: tab.label, family: tab.family, containerKey: tab.containerKey, lines })
      continue
    }
    for (const social of SOCIAL_TABS) {
      const mine = lines.filter((l) => social.codes.includes(l.social_code ?? "fbig"))
      if (!mine.length) continue
      plans.push({
        label: social.label,
        family: tab.family,
        containerKey: tab.containerKey,
        lines: mine.map((l) => ({ ...l, tab_label: social.label })),
        levelNames: social.levelNames,
      })
    }
  }
  return plans
}

/**
 * Build the naming workbook: Start here → Input sheet → one tab per channel or
 * social platform → Guide → Rules (+ hidden Lists). Names are live formulas with
 * cached results; traders add rows under each level (Luke, Q799-805).
 */
export async function buildNamingWorkbook(
  input: NamingWorkbookInput,
): Promise<ExcelJS.Workbook> {
  const ExcelJSMod = (await import("exceljs")).default
  const workbook = new ExcelJSMod.Workbook()
  workbook.creator = "AssembledView"
  workbook.created = new Date()

  const plans = sheetPlans(deriveChannelTabs(input.lineItems), input.lineItems, input.tokenOverrides)
  // Carried over: a line whose targeting or geo text is unchanged keeps the token its names were built on.
  for (const line of plans.flatMap((p) => p.lines)) {
    const old = input.carry?.lines.get(line.line_item_id)
    if (!old) continue
    if (old.targeting_token && old.targeting_raw === line.targeting_raw) line.targeting_token = old.targeting_token
    if (old.geo_token && old.geo_raw === line.geo_raw) line.geo_token = old.geo_token
  }
  const inputRows: LineRow[] = []
  const seen = new Set<string>()
  for (const plan of plans) {
    for (const line of plan.lines) {
      if (seen.has(line.line_item_id)) continue
      seen.add(line.line_item_id)
      inputRows.push(line)
    }
  }

  writeStartSheet(workbook, input.globals, input.version)
  const changesSheet = input.carry ? workbook.addWorksheet("Changes") : undefined
  const inputSheet = writeInputSheet(workbook, input.globals, inputRows, input.lineItems)
  const lists = writeListsSheet(workbook)
  const idLast = INPUT_TABLE_DATA_START_ROW + Math.max(inputRows.length, 1) - 1
  const ctx: Ctx = {
    globals: input.globals,
    idRange: `${quoteSheet(INPUT_SHEET_NAME)}!$A$${INPUT_TABLE_DATA_START_ROW}:$A$${idLast}`,
    lists,
    lineItems: input.lineItems,
    lineById: new Map(inputRows.map((l) => [l.line_item_id, l])),
    carry: input.carry,
    carryUsed: new Set(),
    changes: [],
  }

  const lineTabRange = new Map<string, { range: string; count: number }>()
  for (const plan of plans) writeChannelSheet(workbook, plan, ctx, lineTabRange)
  if (changesSheet && input.carry) writeChangesSheet(changesSheet, input.carry, ctx)

  // Rows built / Status, now that every tab's pacing rows are known.
  const builtCol = inputColIndex("rows_built")
  const statusCol = inputColIndex("status")
  inputRows.forEach((line, idx) => {
    const r = INPUT_TABLE_DATA_START_ROW + idx
    const built = lineTabRange.get(line.line_item_id)
    if (!built) return
    const builtRef = `${colLetter(builtCol)}${r}`
    inputSheet.getCell(r, builtCol).value = { formula: `COUNTIF(${built.range},$A${r})`, result: built.count }
    inputSheet.getCell(r, statusCol).value = {
      formula: `IF(${builtRef}>0,"Built","Not built")`,
      result: built.count > 0 ? "Built" : "Not built",
    }
  })
  stampAptos(inputSheet)
  await inputSheet.protect("", { selectLockedCells: true, selectUnlockedCells: true })

  writeGuideSheet(workbook, plans, input.publishers ?? [], input.containerBestPractice ?? [])
  writeRulesSheet(workbook)
  return workbook
}
