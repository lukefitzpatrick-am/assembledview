/**
 * R7/4.x: a PDF schedule's cells, as Claude copies them, become a workbook of
 * text cells the Hub engine reads like any .xlsx. Nothing is summed or mapped here.
 */
import assert from "node:assert/strict"
import { test } from "node:test"

import ExcelJS from "exceljs"

import { isPdfUpload, parseScheduleGrid, pdfWorkbookFileName, scheduleGridToXlsx } from "../pdfSchedule.js"

const enc = (s: string) => new TextEncoder().encode(s)

test("isPdfUpload: by magic bytes or name", () => {
  assert.equal(isPdfUpload("x.bin", enc("%PDF-1.7")), true)
  assert.equal(isPdfUpload("Radio.PDF", enc("junk")), true)
  assert.equal(isPdfUpload("Radio.pdf", enc("PK\u0003\u0004")), false)
  assert.equal(isPdfUpload("x", enc("\n\n%PDF-1.4")), true)
  assert.equal(isPdfUpload("plan.xlsx", enc("PK\u0003\u0004")), false)
  assert.equal(pdfWorkbookFileName("SCA Radio.pdf"), "SCA Radio (from PDF).xlsx")
})

test("parseScheduleGrid: refuses an empty read, cleans names, caps size", () => {
  assert.throws(() => parseScheduleGrid(null), /No table/)
  assert.throws(() => parseScheduleGrid({ sheets: [{ name: "a", rows: [["", " "]] }] }), /No table/)
  const g = parseScheduleGrid({ sheets: [{ name: "Week 1/2: SCA", rows: [["Station", 5, null]] }, { rows: [["x"]] }] })
  assert.deepEqual(g.sheets.map((s) => s.name), ["Week 1 2  SCA", "Table 2"])
  const odd = parseScheduleGrid({ sheets: ["History", "'Summer Sale'", "''"].map((name) => ({ name, rows: [["x"]] })) })
  assert.deepEqual(odd.sheets.map((s) => s.name), ["History 1", "Summer Sale", "Table 3"])
  assert.deepEqual(g.sheets[0].rows[0], ["Station", "5", ""])
})

test("scheduleGridToXlsx: cells stay as printed text, duplicate sheet names get a number", async () => {
  const grid = parseScheduleGrid({
    sheets: [
      { name: "Radio", rows: [["Station", "Spots", "Cost"], ["2GB", "20", "$12,500.00"], ["", "", ""]] },
      { name: "radio", rows: [["Total", "", "$12,500.00"]] },
    ],
  })
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load((await scheduleGridToXlsx(grid)) as never)
  assert.deepEqual(wb.worksheets.map((w) => w.name), ["Radio", "radio 2"])
  const row = wb.worksheets[0].getRow(2)
  assert.deepEqual([row.getCell(1).value, row.getCell(2).value, row.getCell(3).value], ["2GB", "20", "$12,500.00"])
})
