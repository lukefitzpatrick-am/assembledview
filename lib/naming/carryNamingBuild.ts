/**
 * Pack 2 (Q803): read a trader's last naming workbook so the next version can
 * carry their rows over. Reads the file once; nothing is stored. Only the
 * trader's own cells (line, picks, free words, parents, split) come across;
 * plan parts are rebuilt from the new version.
 */
import type ExcelJS from "exceljs"

import { INPUT_COLUMNS, INPUT_GLOBAL_CELLS, INPUT_TABLE_DATA_START_ROW, INPUT_TABLE_HEADER_ROW } from "./exportNamingWorkbook"
import { utcDateISO } from "@/lib/dates/civil"

/** One row the trader had in a level block. `values` holds only the cells read from the file, by header key. */
export type CarriedRow = { values: Record<string, string>; oldName: string }

type CarriedLine = { targeting_raw: string; targeting_token: string; geo_raw: string; geo_token: string }

export type NamingBuild = {
  mba: string
  /** sheet name -> block title -> rows, in file order */
  sheets: Map<string, Map<string, CarriedRow[]>>
  /** line id -> the tokens the old file used, so unchanged lines keep their names */
  lines: Map<string, CarriedLine>
}

export class NamingBuildError extends Error {}

const SKIP_SHEETS = new Set(["Start here", "Input sheet", "Lists", "Guide", "Rules", "Changes"])

/** Any ExcelJS cell value as the text a trader sees (formula cells give their saved result). */
function cellText(value: ExcelJS.CellValue | undefined): string {
  if (value == null) return ""
  if (typeof value === "string") return value.trim()
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  if (value instanceof Date) return utcDateISO(value)
  if (typeof value === "object") {
    if ("result" in value) return cellText(value.result as ExcelJS.CellValue)
    if ("richText" in value) return value.richText.map((t) => t.text).join("").trim()
    if ("text" in value) return String(value.text).trim()
    if ("formula" in value || "sharedFormula" in value) return ""
    if ("error" in value) return ""
  }
  return ""
}

function headerKey(text: string): string {
  return text === "split (your word)" ? "split" : text
}

function headerAt(sheet: ExcelJS.Worksheet, r: number): string[] | null {
  const row = sheet.getRow(r)
  const heads: string[] = []
  for (let c = 1; c <= row.cellCount; c++) heads.push(headerKey(cellText(row.getCell(c).value)))
  const nameAt = heads.indexOf("Name")
  return nameAt > 0 && heads[nameAt + 1] === "Check" ? heads.slice(0, nameAt + 1) : null
}

/**
 * Level blocks: a title row, a header row ending Name, Check, then every row
 * down to the next block's title, gaps and rows typed under the spares
 * included. A row comes across when any of its cells has a value, whatever
 * its Name shows: a trader's row is never dropped.
 */
function readBlocks(sheet: ExcelJS.Worksheet): Map<string, CarriedRow[]> {
  const out = new Map<string, CarriedRow[]>()
  const headers: Array<{ row: number; keys: string[] }> = []
  for (let r = 2; r <= sheet.rowCount; r++) {
    const heads = headerAt(sheet, r)
    if (heads) headers.push({ row: r, keys: heads.slice(0, -1) })
  }
  headers.forEach(({ row: h, keys }, i) => {
    const title = cellText(sheet.getCell(h - 1, 1).value) || `Rows above row ${h}`
    const end = i + 1 < headers.length ? headers[i + 1].row - 2 : sheet.rowCount
    const rows = out.get(title) ?? []
    for (let r = h + 1; r <= end; r++) {
      const cells = keys.map((_, c) => cellText(sheet.getCell(r, c + 1).value))
      const oldName = cellText(sheet.getCell(r, keys.length + 1).value)
      if (!oldName && cells.every((v) => !v)) continue
      const values: Record<string, string> = {}
      keys.forEach((k, c) => {
        if (k) values[k] = cells[c]
      })
      rows.push({ values, oldName })
    }
    out.set(title, rows)
  })
  return out
}

/** Reads an AV naming workbook (pack 1 layout). Throws NamingBuildError for anything else. */
export function readNamingBuild(workbook: ExcelJS.Workbook): NamingBuild {
  const input = workbook.getWorksheet("Input sheet")
  if (!input) throw new NamingBuildError("This is not an AV naming workbook (no Input sheet).")
  const header = INPUT_COLUMNS.map((_, i) => cellText(input.getCell(INPUT_TABLE_HEADER_ROW, i + 1).value))
  if (header[0] !== "line_item_id" || !header.includes("rows_built")) {
    throw new NamingBuildError("This naming workbook is the old layout. Download the new one, rebuild once, then carry it over next time.")
  }
  const mba = cellText(input.getCell(INPUT_GLOBAL_CELLS.mba.row, INPUT_GLOBAL_CELLS.mba.col).value).toLowerCase()

  const lines = new Map<string, CarriedLine>()
  const col = (key: (typeof INPUT_COLUMNS)[number]) => INPUT_COLUMNS.indexOf(key) + 1
  for (let r = INPUT_TABLE_DATA_START_ROW; r <= input.rowCount; r++) {
    const id = cellText(input.getCell(r, 1).value)
    if (!id) continue
    lines.set(id, {
      targeting_raw: cellText(input.getCell(r, col("targeting_raw")).value),
      targeting_token: cellText(input.getCell(r, col("targeting_token")).value),
      geo_raw: cellText(input.getCell(r, col("geo_raw")).value),
      geo_token: cellText(input.getCell(r, col("geo_token")).value),
    })
  }

  const sheets = new Map<string, Map<string, CarriedRow[]>>()
  for (const sheet of workbook.worksheets) {
    if (SKIP_SHEETS.has(sheet.name)) continue
    const blocks = readBlocks(sheet)
    if (blocks.size) sheets.set(sheet.name, blocks)
  }
  return { mba, sheets, lines }
}
