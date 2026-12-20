/** Pack 2 (Q803): a trader's rows carry over to the next version's workbook, with a Changes tab. */
import assert from "node:assert/strict"
import test from "node:test"

import ExcelJS from "exceljs"

import { NamingBuildError, readNamingBuild } from "../carryNamingBuild.js"
import { buildNamingWorkbook } from "../exportNamingWorkbook.js"

type Sheet = ExcelJS.Worksheet

const GLOBALS = {
  brand: "jayco",
  client: "jayco",
  campaign: "jayco001",
  mba: "jayco001",
  month_start: "jul26",
  campaign_start_date: "2026-07-01",
}

function blocks(sheet: Sheet) {
  const out: Array<{ title: string; keys: string[]; rows: number[] }> = []
  for (let r = 1; r < sheet.rowCount; r++) {
    const heads: string[] = []
    for (let c = 1; sheet.getCell(r + 1, c).value; c++) heads.push(String(sheet.getCell(r + 1, c).value))
    if (heads.at(-1) !== "Check" || heads.at(-2) !== "Name") continue
    const rows: number[] = []
    let row = r + 2
    for (; sheet.getRow(row).hasValues; row++) rows.push(row)
    out.push({ title: String(sheet.getCell(r, 1).value), keys: heads, rows })
    r = row
  }
  return out
}

const col = (b: { keys: string[] }, key: string) => b.keys.indexOf(key) + 1
const text = (v: ExcelJS.CellValue) =>
  v && typeof v === "object" ? String((v as { result?: unknown }).result ?? "") : String(v ?? "")

/** Write and read back, as the trader's saved file would come in. */
async function roundTrip(wb: ExcelJS.Workbook): Promise<ExcelJS.Workbook> {
  const out = new ExcelJS.Workbook()
  await out.xlsx.load((await wb.xlsx.writeBuffer()) as ExcelJS.Buffer)
  return out
}

test("carry over: trader rows stay, removed lines are flagged, new lines are seeded, Changes lists what to do", async () => {
  const v1 = await buildNamingWorkbook({
    globals: GLOBALS,
    version: 1,
    lineItems: {
      digitalDisplay: [
        { line_item_id: "jayco001dd1", publisher: "Nine", targeting: "a25", size: "300x250" },
      ],
      search: [{ line_item_id: "jayco001se1", publisher: "Google", targeting: "brand" }],
      socialMedia: [{ line_item_id: "jayco001sm1", publisher: "Meta", targeting: "lookalike" }],
    },
    tokenOverrides: { jayco001sm1: { targeting: "lal_short" } },
  })

  // The trader adds an ad group in a blank row of the Search tab and saves (Excel works the name out).
  const search = v1.getWorksheet("Search")!
  const adGroup = blocks(search).find((b) => b.title === "Ad group")!
  const spare = adGroup.rows.find((r) => !text(search.getCell(r, col(adGroup, "Name")).value))!
  search.getCell(spare, 1).value = "jayco001se1"
  search.getCell(spare, col(adGroup, "split (your word)")).value = "exact"
  search.getCell(spare, col(adGroup, "Name")).value = { formula: "X", result: "old-exact-name-jayco001se1" } as ExcelJS.CellValue
  const old = readNamingBuild(await roundTrip(v1))
  assert.equal(old.mba, "jayco001")
  assert.equal(old.lines.get("jayco001sm1")?.targeting_token, "lal_short")

  const v2 = await buildNamingWorkbook({
    globals: GLOBALS,
    version: 2,
    lineItems: {
      digitalDisplay: [{ line_item_id: "jayco001dd2", publisher: "Seven", targeting: "a25", size: "728x90" }],
      search: [{ line_item_id: "jayco001se1", publisher: "Google", targeting: "brand" }],
      socialMedia: [{ line_item_id: "jayco001sm1", publisher: "Meta", targeting: "lookalike" }],
    },
    carry: old,
  })

  // The trader's ad group is still there with its split word, name rebuilt by AV.
  const s2 = v2.getWorksheet("Search")!
  const ag2 = blocks(s2).find((b) => b.title === "Ad group")!
  const split = ag2.rows.find((r) => s2.getCell(r, col(ag2, "split (your word)")).value === "exact")
  assert.ok(split, "carried ad group row")
  assert.match(text(s2.getCell(split!, col(ag2, "Name")).value), /-exact-jayco001se1$/)

  // Unchanged targeting text keeps the token the old names used.
  const meta = v2.getWorksheet("Meta")!
  assert.ok(
    blocks(meta).some((b) => b.rows.some((r) => text(meta.getCell(r, col(b, "Name")).value).includes("lal_short"))),
  )

  // dd1 left the plan: its row stays, flagged; dd2 is seeded new.
  const dd = v2.getWorksheet("Digital Display")!
  const placement = blocks(dd).find((b) => b.title === "Placement")!
  const gone = placement.rows.find((r) => dd.getCell(r, 1).value === "jayco001dd1")!
  assert.match(text(dd.getCell(gone, col(placement, "Check")).value), /Line not on this plan/)
  assert.ok(placement.rows.some((r) => dd.getCell(r, 1).value === "jayco001dd2"))

  const changes = v2.getWorksheet("Changes")!
  const rows: string[][] = []
  changes.eachRow((row, n) => {
    if (n > 1) rows.push((row.values as ExcelJS.CellValue[]).slice(1).map((v) => text(v)))
  })
  const todo = (line: string) => rows.filter((r) => r[2] === line).map((r) => r[5])
  assert.ok(todo("jayco001dd1").some((t) => t.startsWith("Line is off the plan")))
  assert.ok(todo("jayco001dd2").some((t) => t.startsWith("New: build it")))
  assert.ok(todo("jayco001se1").some((t) => t.startsWith("Rename it")), "the trader's row had an Excel name AV now rebuilds")
  assert.ok(!todo("jayco001sm1").length, "unchanged lines need nothing")
  assert.equal(v2.worksheets[1].name, "Changes")
})

test("readNamingBuild refuses a file that is not an AV naming workbook", () => {
  const wb = new ExcelJS.Workbook()
  wb.addWorksheet("Sheet1")
  assert.throws(() => readNamingBuild(wb), NamingBuildError)
})

test("carry over: rows with no name or typed under the spare rows still come across; a new line finds its own platform's campaign", async () => {
  const v1 = await buildNamingWorkbook({
    globals: GLOBALS,
    version: 1,
    lineItems: { socialMedia: [{ line_item_id: "jayco001sm1", publisher: "Facebook", targeting: "a" }] },
  })
  const meta = v1.getWorksheet("Meta")!
  const ad = blocks(meta).find((b) => b.title === "Ad")!
  // A spare Ad row where only a later green cell was typed (its Name never built), and a row typed in the gap under the block.
  meta.getCell(ad.rows.at(-1)!, col(ad, "content")).value = "hero"
  meta.getCell(ad.rows.at(-1)! + 1, col(ad, "content")).value = "below"
  const old = readNamingBuild(await roundTrip(v1))
  const carried = old.sheets.get("Meta")!.get("Ad")!.map((r) => r.values.content)
  assert.ok(carried.includes("hero") && carried.includes("below"))

  const v2 = await buildNamingWorkbook({
    globals: GLOBALS,
    version: 2,
    lineItems: {
      socialMedia: [
        { line_item_id: "jayco001sm1", publisher: "Facebook", targeting: "a" },
        { line_item_id: "jayco001sm2", publisher: "Meta", platform: "Instagram", targeting: "b" },
      ],
    },
    carry: old,
  })
  const m2 = v2.getWorksheet("Meta")!
  const adSet = blocks(m2).find((b) => b.title === "Ad set")!
  const sm2 = adSet.rows.find((r) => m2.getCell(r, 1).value === "jayco001sm2")!
  assert.match(text(m2.getCell(sm2, col(adSet, "Name")).value), /^ig-/)
  const ad2 = blocks(m2).find((b) => b.title === "Ad")!
  const contents = ad2.rows.map((r) => text(m2.getCell(r, col(ad2, "content")).value))
  assert.ok(contents.includes("hero") && contents.includes("below"))
})
