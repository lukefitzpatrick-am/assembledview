import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { describe, it } from "node:test"

import { INVOICED_TO_DATE_BASIS } from "../invoicedToDate"

describe("invoicedToDate", () => {
  it("captions the tile as Xero AR ex-GST", () => {
    assert.equal(INVOICED_TO_DATE_BASIS, "Invoiced = Xero AR, ex-GST")
  })

  it("C-406: the card leaves voided and deleted Xero invoices out", () => {
    const src = readFileSync(new URL("../summaryQuery.ts", import.meta.url), "utf8")
    const agg = src.slice(src.indexOf("const invoicedAgg"), src.indexOf("const monthlyAgg"))
    assert.match(agg, /\$\{RECORD_XERO_STATUS_SQL\}, ''\)\)\) NOT IN \('VOIDED', 'DELETED'\)/)
  })
})
