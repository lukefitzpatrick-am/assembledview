import assert from "node:assert/strict"
import test from "node:test"
import type ExcelJS from "exceljs"

import {
  generateMediaPlan,
  type LineItem,
  type MediaItems,
  type MediaPlanHeader,
} from "@/lib/generateMediaPlan"

const HEADER: MediaPlanHeader = {
  logoBase64: "",
  logoWidth: 0,
  logoHeight: 0,
  client: "Test Client",
  brand: "Test Brand",
  campaignName: "Vertical Merge",
  mbaNumber: "MBA0001",
  clientContact: "Jane",
  planVersion: "1",
  poNumber: "PO1",
  campaignBudget: "100000",
  campaignStatus: "Approved",
  campaignStart: "01/01/2026",
  campaignEnd: "31/01/2026",
}

function emptyMedia(overrides: Partial<MediaItems> = {}): MediaItems {
  return {
    search: [],
    socialMedia: [],
    digiAudio: [],
    digiDisplay: [],
    digiVideo: [],
    bvod: [],
    progDisplay: [],
    progVideo: [],
    progBvod: [],
    progOoh: [],
    progAudio: [],
    newspaper: [],
    magazines: [],
    television: [],
    radio: [],
    ooh: [],
    cinema: [],
    integration: [],
    influencers: [],
    production: [],
    ...overrides,
  }
}

function searchLine(overrides: Partial<LineItem>): LineItem {
  return {
    market: "National",
    platform: "Google",
    bidStrategy: "maximize_clicks",
    targeting: "Brand",
    creative: "RSA",
    buyingDemo: "All",
    buyType: "cpc",
    startDate: "2026-01-05",
    endDate: "2026-01-31",
    deliverables: 1000,
    deliverablesAmount: "5000",
    grossMedia: "5000",
    ...overrides,
  }
}

type ParsedMerge = {
  range: string
  startCol: number
  startRow: number
  endCol: number
  endRow: number
}

function colFromLetters(letters: string): number {
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n
}

function parseA1Range(range: string): ParsedMerge {
  const [a, b] = range.split(":")
  const end = b ?? a
  const parse = (ref: string) => {
    const m = /^([A-Z]+)(\d+)$/.exec(ref)
    if (!m) throw new Error(`bad A1 ref ${ref} in ${range}`)
    return { col: colFromLetters(m[1]!), row: Number(m[2]) }
  }
  const s = parse(a!)
  const e = parse(end)
  return {
    range,
    startCol: Math.min(s.col, e.col),
    startRow: Math.min(s.row, e.row),
    endCol: Math.max(s.col, e.col),
    endRow: Math.max(s.row, e.row),
  }
}

function worksheetMerges(ws: ExcelJS.Worksheet): ParsedMerge[] {
  const model = (ws as unknown as { model?: { merges?: string[] } }).model
  if (Array.isArray(model?.merges) && model.merges.length > 0) {
    return model.merges.map(parseA1Range)
  }
  const internal = (ws as unknown as { _merges?: Record<string, { range?: string } | string> })._merges
  if (internal && typeof internal === "object") {
    return Object.values(internal).flatMap((m) => {
      const range = typeof m === "string" ? m : m?.range
      return range ? [parseA1Range(range)] : []
    })
  }
  return []
}

function mediaPlanSheet(wb: ExcelJS.Workbook): ExcelJS.Worksheet {
  const sheet = wb.getWorksheet("Media Plan")
  assert.ok(sheet, "expected Media Plan worksheet")
  return sheet
}

function verticalMergesInCol(merges: ParsedMerge[], col: number): ParsedMerge[] {
  return merges.filter((m) => m.startCol === col && m.endCol === col && m.endRow > m.startRow)
}

test("blank values never merge", async () => {
  const workbook = await generateMediaPlan(
    HEADER,
    emptyMedia({
      search: [
        searchLine({
          line_item_id: "SE1",
          targeting: "Brand",
          bidStrategy: "",
          buyingDemo: "",
          size: "",
        }),
        searchLine({
          line_item_id: "SE2",
          targeting: "Generic",
          bidStrategy: "",
          buyingDemo: "",
          size: "",
        }),
      ],
    }),
  )
  const sheet = mediaPlanSheet(workbook)
  const merges = worksheetMerges(sheet)
  assert.equal(verticalMergesInCol(merges, 4).length, 0, "empty Bid Strategy must not merge")
  assert.equal(verticalMergesInCol(merges, 9).length, 0, "empty Length/size must not merge")
  assert.equal(verticalMergesInCol(merges, 11).length, 0, "empty Buying Demo must not merge")
})

test("gantt burst merges remain on columns >= 15", async () => {
  const workbook = await generateMediaPlan(
    HEADER,
    emptyMedia({
      search: [
        searchLine({ line_item_id: "SE1", targeting: "Brand" }),
        searchLine({ line_item_id: "SE2", targeting: "Generic" }),
      ],
    }),
  )
  const sheet = mediaPlanSheet(workbook)
  const merges = worksheetMerges(sheet)
  const ganttMerges = merges.filter((m) => m.startCol >= 15 && m.endCol >= 15)
  assert.ok(ganttMerges.length > 0, "expected gantt/date-area merges to remain")
})

test("C-1: column N header reads Net Media (it holds net mediaAmount)", async () => {
  const workbook = await generateMediaPlan(HEADER, emptyMedia({ search: [searchLine({ line_item_id: "SE1" })] }))
  const headers: string[] = []
  mediaPlanSheet(workbook).eachRow((row) => headers.push(String(row.getCell(14).value ?? "")))
  assert.ok(headers.includes("Net Media"))
  assert.ok(!headers.includes("Gross Media"))
})

function oohBurstLine(overrides: Partial<LineItem>): LineItem {
  return {
    market: "Sydney",
    network: "JCDecaux",
    oohFormat: "large_format",
    oohType: "Billboard",
    placement: "DFO Uni Hill",
    size: "6x3",
    buyingDemo: "P25-54",
    buyType: "fixed_cost",
    startDate: "2026-10-26",
    endDate: "2026-11-01",
    deliverables: 1,
    deliverablesAmount: "306.08",
    grossMedia: "306.08",
    line_item_id: "glenda008OH1",
    lineItemId: "glenda008OH1",
    ...overrides,
  }
}

test("OOH Excel keeps one row per flight — paid and bonus dates never min/max merge", async () => {
  const workbook = await generateMediaPlan(
    HEADER,
    emptyMedia({
      ooh: [
        oohBurstLine({
          startDate: "2026-09-28",
          endDate: "2026-10-04",
          buyType: "fixed_cost",
          deliverablesAmount: "1632.62",
          grossMedia: "1632.62",
        }),
        oohBurstLine({
          startDate: "2027-03-15",
          endDate: "2027-03-21",
          buyType: "fixed_cost",
          deliverablesAmount: "1632.62",
          grossMedia: "1632.62",
        }),
      ],
    }),
  )
  const sheet = mediaPlanSheet(workbook)
  const dates: string[] = []
  sheet.eachRow((row) => {
    const start = row.getCell(7).value
    const end = row.getCell(8).value
    if (start instanceof Date && end instanceof Date) {
      const ymd = (d: Date) => d.toISOString().slice(0, 10)
      dates.push(`${ymd(start)}→${ymd(end)}`)
    }
  })
  assert.ok(
    dates.includes("2026-09-28→2026-10-04"),
    `missing first paid week in ${dates.join(", ")}`,
  )
  assert.ok(
    dates.includes("2027-03-15→2027-03-21"),
    `missing second paid week in ${dates.join(", ")}`,
  )
  assert.equal(
    dates.some((d) => d.startsWith("2026-09-28") && d.endsWith("2027-03-21")),
    false,
    "two non-contiguous paid weeks must not collapse to one Start/End",
  )
})
