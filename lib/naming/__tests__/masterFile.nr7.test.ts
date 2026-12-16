/** NR7: the naming master file's Social codes, campaign per platform and monthly budget IOs (Q110-117). */
import assert from "node:assert/strict"
import test from "node:test"

import { buildNamingWorkbook } from "../exportNamingWorkbook.js"
import { socialPlatformCode } from "../fromPlan.js"

const globals = {
  brand: "jayco",
  client: "jayco",
  campaign: "jayco001",
  mba: "jayco001",
  month_start: "jan26",
  campaign_start_date: "2026-01-01",
}

function sheetStrings(sheet: { eachRow: (cb: (row: { getCell: (c: number) => { value: unknown } }) => void) => void }): string[] {
  const out: string[] = []
  sheet.eachRow((row) => {
    for (let c = 1; c <= 30; c++) {
      const v = row.getCell(c).value
      if (typeof v === "string") out.push(v)
      // Formula cells carry the composed name even while a free part still needs input.
      else if (v && typeof v === "object" && "result" in v) out.push(String((v as { result: unknown }).result))
    }
  })
  return out
}

test("socialPlatformCode: the master file codes, rd for Reddit, Meta otherwise", () => {
  const code = (publisher: string, platform = "") => socialPlatformCode({ publisher, platform })
  assert.equal(code("TikTok"), "tt")
  assert.equal(code("Pinterest"), "pi")
  assert.equal(code("Linked In"), "li")
  assert.equal(code("Twitter"), "tw")
  assert.equal(code("X"), "tw")
  assert.equal(code("Snapchat"), "sc")
  assert.equal(code("Reddit"), "rd")
  assert.equal(code("Meta"), "fbig")
  assert.equal(code("Facebook x Instagram"), "fbig")
  assert.equal(code("Meta", "Instagram"), "ig")
  assert.equal(code("Facebook"), "fb")
  assert.equal(code(""), "fbig")
})

test("Social: a tab per platform, the campaign carries its platform code, ad sets stay on their own tab", async () => {
  const workbook = await buildNamingWorkbook({
    globals,
    version: 1,
    lineItems: {
      socialMedia: [
        { line_item_id: "jayco001sm1", publisher: "Meta", targeting: "interest" },
        { line_item_id: "jayco001sm2", publisher: "TikTok", targeting: "interest" },
      ],
    },
  })
  const meta = sheetStrings(workbook.getWorksheet("Meta")!)
  const tiktok = sheetStrings(workbook.getWorksheet("TikTok")!)
  assert.ok(meta.includes("fbig-jayco-jayco001-fy26q1-awareness"))
  assert.ok(tiktok.includes("tt-jayco-jayco001-fy26q1-awareness"))
  assert.ok(meta.some((s) => s.endsWith("-jayco001sm1")))
  assert.ok(tiktok.some((s) => s.endsWith("-jayco001sm2")))
  assert.ok(!meta.some((s) => s.endsWith("-jayco001sm2")))
  assert.ok(!tiktok.some((s) => s.endsWith("-jayco001sm1")))
})

test("DV360: a plan with no burst dates gets all twelve monthly budget IOs, IO name then the month", async () => {
  const workbook = await buildNamingWorkbook({
    globals,
    version: 1,
    lineItems: {
      progDisplay: [
        { line_item_id: "jayco001pd1", publisher: "DV360", targeting: "in_market", media_type: "display" },
        { line_item_id: "jayco001pd2", publisher: "DV360", targeting: "in_market", media_type: "display" },
      ],
    },
  })
  const strings = sheetStrings(workbook.getWorksheet("Prog Display")!)
  const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
  for (const m of months) {
    assert.ok(strings.includes(`jayco-jayco001-display-${m}`), `missing budget IO for ${m}`)
  }
})
