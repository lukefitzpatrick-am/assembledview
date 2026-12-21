import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import test from "node:test"

import JSZip from "jszip"

import { EMIT_CLIENT_DETAILS_TOOL, parseDetailSuggestions } from "../details"
import { buildFormDocx, FORM_SECTIONS, formSuggestions, readFormDocx, readFormXml } from "../form"
import { cleanFormExtra, FORM_SOURCE, parseFormAnswers } from "../formFields"

const letterhead = readFileSync(path.join(process.cwd(), "lib/clientOnboarding/contracts/assets/Assembled-Media-Letterhead.dotx"))
const input = {
  clientName: "Krusty Krab",
  values: { legalbusinessname: "Krusty Krab Pty Ltd", abn: "51824753556", trading_name: "Krusty & Co", keyphone: "0416 154 429" },
  returnTo: "lead@example.com",
  dateText: "21 December 2026",
}

/** What a client does in Word: types into an empty box (Word drops the placeholder flag). */
function typeInto(xml: string, key: string, text: string): string {
  return xml.replace(new RegExp(`(<w:tag w:val="avform:${key}"/><w:id w:val="\\d+"/>)<w:showingPlcHdr/>([\\s\\S]*?<w:sdtContent>)[\\s\\S]*?(</w:sdtContent>)`), `$1$2<w:p><w:r><w:t>${text}</w:t></w:r></w:p>$3`)
}

test("the form is a .docx on the letterhead with one tagged box per field, known values filled in", async () => {
  const zip = await JSZip.loadAsync(await buildFormDocx(letterhead, input))
  const types = await zip.file("[Content_Types].xml")!.async("string")
  assert.match(types, /wordprocessingml\.document\.main\+xml/)
  assert.ok(zip.file("word/header1.xml"), "letterhead header kept")
  const xml = await zip.file("word/document.xml")!.async("string")
  const boxes = FORM_SECTIONS.flatMap((s) => s.fields).length
  assert.equal(xml.match(/<w:tag w:val="avform:/g)?.length, boxes)
  assert.match(xml, /Krusty &amp; Co/)
  assert.match(xml, /Send the completed file back to lead@example\.com\./)
  assert.doesNotMatch(xml, /Prepared for/)
  assert.match(xml, />21 December 2026</)
  assert.doesNotMatch(xml, /Dear |\[Day Month Year\]/, "the letterhead's sample letter is gone")
  assert.match(xml, /<w:sectPr>/)
})

test("reading back: filled boxes count, untouched prompts do not, typed answers do", async () => {
  const zip = await JSZip.loadAsync(await buildFormDocx(letterhead, input))
  let xml = await zip.file("word/document.xml")!.async("string")
  const before = readFormXml(xml)!
  assert.deepEqual(before, { legalbusinessname: "Krusty Krab Pty Ltd", trading_name: "Krusty & Co", abn: "51824753556", keyphone: "0416 154 429" })
  xml = typeInto(xml, "signatory_name", "Eugene Krabs")
  xml = typeInto(xml, "spend_3_months", "$45,000")
  xml = typeInto(xml, "state_dropdown", "Victoria")
  zip.file("word/document.xml", xml)
  const read = (await readFormDocx(await zip.generateAsync({ type: "uint8array" })))!
  assert.equal(read.signatory_name, "Eugene Krabs")
  const split = formSuggestions(read, "form.docx")
  assert.deepEqual(
    split.suggestions.map((s) => [s.field, s.value, s.source]),
    [
      ["legalbusinessname", "Krusty Krab Pty Ltd", FORM_SOURCE + "form.docx"],
      ["abn", "51824753556", FORM_SOURCE + "form.docx"],
      ["keyphone", "0416 154 429", FORM_SOURCE + "form.docx"],
    ],
  )
  assert.deepEqual(split.answers, { trading_name: "Krusty & Co", signatory_name: "Eugene Krabs", spend_3_months: "45000" })
  assert.deepEqual(split.rejected, ["state_dropdown"])
})

test("a document with no avform boxes is not our form", async () => {
  assert.equal(readFormXml('<w:body><w:sdt><w:sdtPr><w:tag w:val="other"/></w:sdtPr></w:sdt></w:body>'), null)
  assert.equal(await readFormDocx(new Uint8Array([1, 2, 3])), null)
})

test("multi-line answers keep their lines; entities are decoded", () => {
  const xml = '<w:sdt><w:sdtPr><w:tag w:val="avform:invoice_notes"/></w:sdtPr><w:sdtContent><w:p><w:r><w:t>A &amp; B</w:t></w:r><w:r><w:br/></w:r><w:r><w:t> C Smith </w:t></w:r></w:p></w:sdtContent></w:sdt>'
  assert.deepEqual(readFormXml(xml), { invoice_notes: "A & B\nC Smith" })
})

test("each extra answer keeps only a value the set-up can take", () => {
  assert.equal(cleanFormExtra("acn", "004 085 616"), "004085616")
  assert.equal(cleanFormExtra("acn", "12345"), null)
  assert.equal(cleanFormExtra("entity_type", "pty ltd company"), "Pty Ltd company")
  assert.equal(cleanFormExtra("entity_type", "Co-op"), null)
  assert.equal(cleanFormExtra("po_required", "yes"), "Yes")
  assert.equal(cleanFormExtra("signatory_email", "Bob@X.com"), "bob@x.com")
  assert.equal(cleanFormExtra("years_trading", "12 years"), "12")
  assert.equal(cleanFormExtra("spend_12_months", "$120,000 ex GST"), "120000")
  assert.equal(cleanFormExtra("spend_12_months", "lots"), null)
  assert.equal(cleanFormExtra("trading_name", "  "), null)
  assert.deepEqual(parseFormAnswers({ trading_name: "X", junk: "y", acn: "bad" }), { trading_name: "X" })
  assert.deepEqual(parseFormAnswers(["x"]), {})
})

test("AVA is never asked for, and never fills, a phone", () => {
  const props = (EMIT_CLIENT_DETAILS_TOOL.input_schema as { properties: { details: { items: { properties: { field: { enum: string[] } } } } } }).properties
  assert.ok(!props.details.items.properties.field.enum.includes("keyphone"))
  assert.deepEqual(parseDetailSuggestions({ details: [{ field: "keyphone", value: "0416154429", source: "a" }] }, ["a"]), [])
})

test("tracked changes read as the new text; a box wrapped in another control reads only itself", () => {
  const tracked =
    '<w:sdt><w:sdtPr><w:tag w:val="avform:legalbusinessname"/></w:sdtPr><w:sdtContent><w:p><w:del w:id="1"><w:r><w:delText>Acme Pty Ltd</w:delText></w:r></w:del><w:ins w:id="2"><w:r><w:t>Acme Holdings Pty Ltd</w:t></w:r></w:ins></w:p></w:sdtContent></w:sdt>'
  assert.deepEqual(readFormXml(tracked), { legalbusinessname: "Acme Holdings Pty Ltd" })
  const nested =
    '<w:sdt><w:sdtPr><w:tag w:val="group"/></w:sdtPr><w:sdtContent><w:p><w:r><w:t>Heading</w:t></w:r></w:p>' +
    '<w:sdt><w:sdtPr><w:tag w:val="avform:suburb"/></w:sdtPr><w:sdtContent><w:p><w:r><w:t>Richmond</w:t></w:r></w:p></w:sdtContent></w:sdt>' +
    '<w:sdt><w:sdtPr><w:tag w:val="avform:postcode"/><w:showingPlcHdr/></w:sdtPr><w:sdtContent><w:p><w:r><w:t>Type here</w:t></w:r></w:p></w:sdtContent></w:sdt>' +
    "</w:sdtContent></w:sdt>"
  assert.deepEqual(readFormXml(nested), { suburb: "Richmond" })
})

test("control characters in held values never reach the Word file", async () => {
  const zip = await JSZip.loadAsync(await buildFormDocx(letterhead, { ...input, values: { suburb: "Rich\u000bmond" } }))
  const xml = await zip.file("word/document.xml")!.async("string")
  assert.match(xml, />Richmond</)
})
