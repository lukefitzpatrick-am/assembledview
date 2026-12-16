import assert from "node:assert/strict"
import test from "node:test"

import type { BestPractice } from "@/lib/types/bestPractice"
import type { MediaContainerBestPractice, Publisher } from "@/lib/types/publisher"

import { composeName } from "../compose.js"
import { evaluateNamingFormula } from "../formula.js"
import {
  INPUT_COLUMNS,
  INPUT_GLOBAL_CELLS,
  INPUT_TABLE_DATA_START_ROW,
  INPUT_TABLE_HEADER_ROW,
  INVALID_NAME_CELL,
  SPARE_ROWS,
  buildNamingWorkbook,
  namingWorkbookFilename,
} from "../exportNamingWorkbook.js"
import { getTemplate } from "../templates.js"

function item(
  overrides: Record<string, unknown>,
): Record<string, unknown> {
  return { ...overrides }
}

function formulaEquals(value: unknown): value is { formula: string; result: string } {
  return (
    !!value &&
    typeof value === "object" &&
    "formula" in value &&
    "result" in value &&
    typeof (value as { formula: unknown }).formula === "string"
  )
}

function cellMapFromSheet(
  sheet: { eachRow: (cb: (row: { number: number; getCell: (c: number) => { value: unknown } }, rowNumber: number) => void) => void },
  sheetNameForRefs?: string,
): Record<string, string> {
  const cells: Record<string, string> = {}
  sheet.eachRow((row, rowNumber) => {
    for (let c = 1; c <= 40; c++) {
      const v = row.getCell(c).value
      if (v === null || v === undefined) continue
      const letter = String.fromCharCode(64 + c)
      const localRef = `$${letter}$${rowNumber}`
      const absRef = sheetNameForRefs
        ? `'${sheetNameForRefs}'!${localRef}`
        : localRef
      const text =
        typeof v === "string" || typeof v === "number" || typeof v === "boolean"
          ? String(v)
          : formulaEquals(v)
            ? String(v.result ?? "")
            : ""
      if (text !== "" || typeof v === "string") {
        cells[localRef] = typeof v === "string" ? v : text
        cells[`$${letter}${rowNumber}`] = cells[localRef]
        if (sheetNameForRefs) cells[absRef] = cells[localRef]
      }
    }
  })
  return cells
}

const sampleBp: BestPractice = {
  version: 1,
  sections: [{ heading: "Naming", items: ["Use approved size list"] }],
}

test("namingWorkbookFilename includes mba, version, date", () => {
  const name = namingWorkbookFilename(
    "jayco001",
    3,
    new Date(Date.UTC(2026, 6, 22)),
  )
  assert.equal(name, "naming-jayco001-v3-20260722.xlsx")
})


test("buildNamingWorkbook: Input globals B1-B4, frozen header, skipped note", async () => {
  const workbook = await buildNamingWorkbook({
    globals: {
      brand: "jayco",
      client: "jayco",
      campaign: "jayco001",
      mba: "jayco001",
      month_start: "jan26",
      campaign_start_date: "2026-01-01",
    },
    version: 1,
    lineItems: {
      digitalDisplay: [
        item({ line_item_id: "dd1", publisher: "Nine", targeting: "A25" }),
        item({ publisher: "Seven", platform: "Seven" }),
        item({ publisher: "Seven" }),
      ],
    },
  })

  const input = workbook.getWorksheet("Input sheet")!
  assert.equal(input.getCell(1, 1).value, "brand")
  assert.equal(input.getCell(INPUT_GLOBAL_CELLS.brand.row, INPUT_GLOBAL_CELLS.brand.col).value, "jayco")
  assert.equal(input.getCell(2, 2).value, "jayco001")
  assert.equal(input.getCell(3, 2).value, "jayco001")
  assert.equal(input.getCell(4, 2).value, "jan26")

  assert.equal(input.getCell(INPUT_TABLE_HEADER_ROW, 1).value, INPUT_COLUMNS[0])
  assert.equal(
    input.getCell(INPUT_TABLE_DATA_START_ROW, 1).value,
    "dd1",
  )

  const views = input.views ?? []
  assert.ok(
    views.some((v) => v.state === "frozen" && v.ySplit === INPUT_TABLE_HEADER_ROW),
    "expected frozen header row",
  )

  const values = JSON.stringify(input.getSheetValues())
  assert.match(values, /Skipped rows/i)
  assert.match(values, /missing_line_item_id/)
  assert.match(values, /digitalDisplay/)
  assert.match(values, /Seven/)
  assert.match(values, /count:\s*2|2/)
})


type Sheet = NonNullable<Awaited<ReturnType<typeof buildNamingWorkbook>>["worksheets"][number]>

const GLOBALS = {
  brand: "jayco",
  client: "jayco",
  campaign: "jayco001",
  mba: "jayco001",
  month_start: "jul26",
  campaign_start_date: "2026-07-01",
}

const bursts = (start: string, end: string) => [{ startDate: start, endDate: end }]

/** Every level block on a sheet: its title, header keys and data rows (seeded + spare). */
function blocks(sheet: Sheet) {
  const out: Array<{ title: string; keys: string[]; rows: number[] }> = []
  let current: (typeof out)[number] | null = null
  for (let r = 1; r <= sheet.rowCount; r++) {
    const a = sheet.getCell(r, 1).value
    const b = sheet.getCell(r, 2).value
    if (typeof a === "string" && (b === null || b === undefined) && sheet.getCell(r + 1, 1).value) {
      current = { title: a, keys: [], rows: [] }
      out.push(current)
      const keys: string[] = []
      for (let c = 1; sheet.getCell(r + 1, c).value; c++) keys.push(String(sheet.getCell(r + 1, c).value))
      current.keys = keys
      r++
      continue
    }
    if (current && sheet.getCell(r, current.keys.indexOf("Name") + 1).value) current.rows.push(r)
    else current = null
  }
  return out
}

function nameCell(sheet: Sheet, block: { keys: string[] }, r: number) {
  return sheet.getCell(r, block.keys.indexOf("Name") + 1).value as { formula: string; result?: string }
}

const SHEETS_WITHOUT_NAMES = new Set(["Start here", "Input sheet", "Lists", "Guide", "Rules"])

test("buildNamingWorkbook: tab order, social split by platform, offline excluded", async () => {
  const workbook = await buildNamingWorkbook({
    globals: GLOBALS,
    version: 2,
    lineItems: {
      digitalDisplay: [item({ line_item_id: "dd1", publisher: "Nine" }), item({ publisher: "Seven" })],
      digitalVideo: [
        item({ line_item_id: "yt1", publisher: "YouTube" }),
        item({ line_item_id: "dv1", publisher: "Nine" }),
      ],
      progDisplay: [item({ line_item_id: "pd1", publisher: "DV360" })],
      search: [item({ line_item_id: "nat1", publisher: "Taboola" })],
      socialMedia: [
        item({ line_item_id: "sm1", publisher: "Meta" }),
        item({ line_item_id: "sm2", publisher: "TikTok" }),
      ],
      television: [item({ line_item_id: "tv1", publisher: "Seven" })],
    },
  })
  const names = workbook.worksheets.map((s) => s.name)
  assert.deepEqual(names, [
    "Start here",
    "Input sheet",
    "Lists",
    "Digital Display",
    "Digital Video",
    "Prog Display",
    "Search",
    "Meta",
    "TikTok",
    "YouTube",
    "Native",
    "Guide",
    "Rules",
  ])
  assert.equal(workbook.getWorksheet("Lists")!.state, "hidden")
  const tiktok = blocks(workbook.getWorksheet("TikTok")!).map((b) => b.title)
  assert.deepEqual(tiktok, ["Campaign", "Ad group", "Ad"])
})

test("buildNamingWorkbook: every seeded name formula gives its cached name; line id last", async () => {
  const workbook = await buildNamingWorkbook({
    globals: GLOBALS,
    version: 1,
    lineItems: {
      digitalDisplay: [item({ line_item_id: "jayco001DD1", publisher: "Nine Now", targeting: "retargeting", size: "300x250" })],
      digitalAudio: [item({ line_item_id: "jayco001DA1", publisher: "Fear and Greed", targeting: "host reads", duration: "30s", creative_name: "Host read" })],
      progVideo: [item({ line_item_id: "jayco001PV1", publisher: "DV360", targeting: "prospecting" })],
      search: [item({ line_item_id: "jayco001SE1", publisher: "Google", targeting: "brand" })],
      socialMedia: [item({ line_item_id: "jayco001SM1", publisher: "Meta", targeting: "lookalike", market: "nsw" })],
    },
  })
  const input = workbook.getWorksheet("Input sheet")!
  let checked = 0
  for (const sheet of workbook.worksheets) {
    if (SHEETS_WITHOUT_NAMES.has(sheet.name)) continue
    const cells = { ...cellMapFromSheet(input, "Input sheet"), ...cellMapFromSheet(sheet) }
    for (const block of blocks(sheet)) {
      for (const r of block.rows) {
        const v = nameCell(sheet, block, r)
        if (v.formula.startsWith("IF(")) continue // spare row
        assert.equal(evaluateNamingFormula(`=${v.formula}`, cells), v.result, `${sheet.name} ${block.title} row ${r}`)
        assert.ok(!String(v.result).endsWith("-"), `dangling dash: ${v.result}`)
        if (block.keys.includes("line_item_id")) {
          const id = String(sheet.getCell(r, 1).value).toLowerCase()
          assert.ok(String(v.result).endsWith(`-${id}`), `${v.result} should end with ${id}`)
        }
        checked++
      }
    }
  }
  assert.ok(checked >= 15, `checked ${checked} names`)
})

test("buildNamingWorkbook: one row per line, sizes from the line only, repeats merged", async () => {
  const workbook = await buildNamingWorkbook({
    globals: GLOBALS,
    version: 1,
    lineItems: {
      digitalDisplay: [
        item({ line_item_id: "jayco001DD1", publisher: "Nine", targeting: "a25", size: "300x250, 728x90", bursts: bursts("2026-07-01", "2026-07-31") }),
        item({ line_item_id: "jayco001DD1", publisher: "Nine", targeting: "a25", size: "300x250", bursts: bursts("2026-08-01", "2026-08-31") }),
      ],
      digitalAudio: [item({ line_item_id: "jayco001DA1", publisher: "Nova", targeting: "pods" })],
    },
  })
  const display = blocks(workbook.getWorksheet("Digital Display")!)
  const placement = display.find((b) => b.title === "Placement")!
  const sheet = workbook.getWorksheet("Digital Display")!
  const seeded = placement.rows.filter((r) => !nameCell(sheet, placement, r).formula.startsWith("IF("))
  assert.deepEqual(
    seeded.map((r) => nameCell(sheet, placement, r).result),
    [
      "jayco-jayco001-nine-display-300x250-a25-jayco001dd1",
      "jayco-jayco001-nine-display-728x90-a25-jayco001dd1",
    ],
  )
  assert.equal(display.find((b) => b.title === "Package")!.rows.length - SPARE_ROWS, 1)

  // Audio line with no size on the plan: one row, the size is the trader's to pick.
  const audioSheet = workbook.getWorksheet("Digital Audio")!
  const audio = blocks(audioSheet).find((b) => b.title === "Placement")!
  assert.equal(audio.rows.length, 1 + SPARE_ROWS)
  const check = audioSheet.getCell(audio.rows[0], audio.keys.indexOf("Check") + 1).value as { result: string }
  assert.equal(check.result, "Fill the green cells.")
})

test("buildNamingWorkbook: spare rows stay blank until a line is picked; split word before the id", async () => {
  const workbook = await buildNamingWorkbook({
    globals: GLOBALS,
    version: 1,
    lineItems: { digitalDisplay: [item({ line_item_id: "jayco001DD1", publisher: "Nine", targeting: "a25", size: "300x250" })] },
  })
  const sheet = workbook.getWorksheet("Digital Display")!
  const placement = blocks(sheet).find((b) => b.title === "Placement")!
  assert.deepEqual(placement.keys.slice(-4), ["split (your word)", "line_item_id", "Name", "Check"])
  assert.equal(placement.keys[0], "line")
  const spare = placement.rows.at(-1)!
  const v = nameCell(sheet, placement, spare)
  assert.ok(v.formula.startsWith(`IF($A${spare}="","",`), v.formula)
  assert.equal(v.result ?? "", "")
  // A seeded name with an empty split word is the template's own name (unchanged by Q802).
  const seeded = nameCell(sheet, placement, placement.rows[0]).result
  assert.equal(
    seeded,
    composeName(getTemplate("cm360", "placement")!, {
      brand: "jayco",
      campaign: "jayco001",
      publisher: "nine",
      media_type: "display",
      size: "300x250",
      targeting: "a25",
      line_item_id: "jayco001DD1",
    }),
  )
  // DV360 line items keep their own custom part as the split word: no second one.
  const dv = await buildNamingWorkbook({
    globals: GLOBALS,
    version: 1,
    lineItems: { progDisplay: [item({ line_item_id: "jayco001PD1", publisher: "DV360", targeting: "x" })] },
  })
  const li = blocks(dv.getWorksheet("Prog Display")!).find((b) => b.title === "Line item")!
  assert.ok(li.keys.includes("custom") && !li.keys.includes("split (your word)"))
})

test("buildNamingWorkbook: budget IOs only for the months the plan runs", async () => {
  const workbook = await buildNamingWorkbook({
    globals: GLOBALS,
    version: 1,
    lineItems: {
      progDisplay: [
        item({ line_item_id: "jayco001PD1", publisher: "DV360", targeting: "x", bursts: bursts("2026-07-14", "2026-09-30") }),
      ],
      // Another channel's longer run does not add months to this tab.
      search: [item({ line_item_id: "jayco001SE1", publisher: "Google", targeting: "x", bursts: bursts("2026-01-01", "2026-12-31") })],
    },
  })
  const sheet = workbook.getWorksheet("Prog Display")!
  const budget = blocks(sheet).find((b) => b.title === "Budget insertion order")!
  const names = budget.rows.map((r) => nameCell(sheet, budget, r).result).filter(Boolean)
  assert.deepEqual(names, ["jayco-jayco001-display-jul", "jayco-jayco001-display-aug", "jayco-jayco001-display-sep"])
})

test("buildNamingWorkbook: Input sheet counts rows built at the pacing level", async () => {
  const workbook = await buildNamingWorkbook({
    globals: GLOBALS,
    version: 1,
    lineItems: { socialMedia: [item({ line_item_id: "jayco001SM1", publisher: "Meta", targeting: "x" })] },
  })
  const input = workbook.getWorksheet("Input sheet")!
  const r = INPUT_TABLE_DATA_START_ROW
  const built = input.getCell(r, INPUT_COLUMNS.indexOf("rows_built") + 1).value as { formula: string; result: number }
  const status = input.getCell(r, INPUT_COLUMNS.indexOf("status") + 1).value as { formula: string; result: string }
  assert.match(built.formula, /^COUNTIF\('Meta'!\$A\$\d+:\$A\$\d+,\$A7\)$/)
  assert.equal(built.result, 1)
  assert.equal(status.result, "Built")
  assert.equal(input.getCell(r, INPUT_COLUMNS.indexOf("publisher_token") + 1).value, "meta")
})

test("buildNamingWorkbook: best practice lives on the Guide tab only", async () => {
  const workbook = await buildNamingWorkbook({
    globals: GLOBALS,
    version: 1,
    lineItems: { digitalDisplay: [item({ line_item_id: "dd1", publisher: "Nine" })] },
    containerBestPractice: [{ id: 1, media_container: "digidisplay", is_active: true, best_practice: sampleBp }],
    publishers: [
      {
        id: 10,
        publisher_name: "Nine",
        publisherid: "nine",
        publishertype: "direct",
        billingagency: "assembled media",
        financecode: "NINE",
        best_practice: sampleBp,
      } as Publisher,
    ],
  })
  const guide = JSON.stringify(workbook.getWorksheet("Guide")!.getSheetValues())
  assert.match(guide, /Best Practice - Digital Display/)
  assert.match(guide, /Best Practice - Nine/)
  assert.match(guide, /Use approved size list/)
  assert.doesNotMatch(JSON.stringify(workbook.getWorksheet("Digital Display")!.getSheetValues()), /Best Practice/)
})

test("buildNamingWorkbook: Check flags empty green cells and has live duplicate and length checks", async () => {
  const workbook = await buildNamingWorkbook({
    globals: GLOBALS,
    version: 1,
    lineItems: { search: [item({ line_item_id: "jayco001SE1", publisher: "Google" })] },
  })
  const sheet = workbook.getWorksheet("Search")!
  const campaign = blocks(sheet).find((b) => b.title === "Campaign")!
  const check = sheet.getCell(campaign.rows[0], campaign.keys.indexOf("Check") + 1).value as {
    formula: string
    result: string
  }
  assert.equal(check.result, "Fill the green cells.")
  assert.match(check.formula, /SUMPRODUCT\(--\(\$\w\$\d+:\$\w\$\d+=\$\w\d+\)\)>1/)
  assert.match(check.formula, /LEN\(\$\w\d+\)>255/)
  assert.equal(nameCell(sheet, campaign, campaign.rows[0]).result, "jayco-jayco001-search")
  assert.equal(INVALID_NAME_CELL, "INVALID: fix in AV")
})

test("buildNamingWorkbook: blank plan values warn, picks link to their parent, sizes split on | and and", async () => {
  const workbook = await buildNamingWorkbook({
    globals: GLOBALS,
    version: 1,
    lineItems: {
      digitalDisplay: [item({ line_item_id: "jayco001DD1", publisher: "Nine", targeting: "", size: "300X250 | 728x90 and 160x600" })],
    },
  })
  const sheet = workbook.getWorksheet("Digital Display")!
  const placement = blocks(sheet).find((b) => b.title === "Placement")!
  const seeded = placement.rows.filter((r) => nameCell(sheet, placement, r).result)
  assert.equal(seeded.length, 3)
  const check = sheet.getCell(seeded[0], placement.keys.indexOf("Check") + 1).value as { formula: string; result: string }
  assert.match(check.result, /Plan value missing/)
  // A line part looked up from the Input sheet stays text when the plan cell is blank (INDEX gives 0 otherwise).
  const target = sheet.getCell(seeded[0], placement.keys.indexOf("targeting") + 1).value as { formula: string }
  assert.match(target.formula, /\)&"",""\)\)$/)

  // Seeded ad set parents point at the campaign's name cell, so edits there flow down.
  const meta = await buildNamingWorkbook({
    globals: GLOBALS,
    version: 1,
    lineItems: { socialMedia: [item({ line_item_id: "jayco001SM1", publisher: "Meta", targeting: "x" })] },
  })
  const ms = meta.getWorksheet("Meta")!
  const [campaignBlock, adSet] = blocks(ms)
  const parentCol = adSet.keys.indexOf("campaign_name") + 1
  const link = ms.getCell(adSet.rows[0], parentCol).value as { formula: string; result: string }
  const campaignNameCol = campaignBlock.keys.indexOf("Name") + 1
  assert.equal(link.formula.replace(/\$/g, ""), `${ms.getColumn(campaignNameCol).letter}${campaignBlock.rows[0]}`)
  assert.equal(link.result, nameCell(ms, campaignBlock, campaignBlock.rows[0]).result)
})
