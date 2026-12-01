/** L11: a partner attachment is inflated with a counted cap, never on the sizes it declares. */
import assert from "node:assert/strict"
import test from "node:test"
import JSZip from "jszip"

import { readPartnerFileMatrix } from "../parsers"

async function zipOf(name: string, data: Uint8Array): Promise<Buffer> {
  const zip = new JSZip()
  zip.file(name, data)
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" })
}

test("a zipped CSV that unpacks past the cap is refused", async () => {
  const buf = await zipOf("report.csv", new Uint8Array(101 * 1024 * 1024))
  await assert.rejects(readPartnerFileMatrix(buf, "report.zip"), { name: "ZipLimitError" })
})

test("an xlsx that unpacks past the cap is refused before the spreadsheet parser loads it", async () => {
  const buf = await zipOf("xl/worksheets/sheet1.xml", new Uint8Array(101 * 1024 * 1024))
  await assert.rejects(readPartnerFileMatrix(buf, "report.xlsx"), { name: "ZipLimitError" })
})
