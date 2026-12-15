import assert from "node:assert/strict"
import test from "node:test"

import { abnSuggestions, cleanDetail, isValidAbn, pageText, parseAbnRecord, parseDetailSuggestions, pickScanPages, pitchFileChoices } from "../details"

test("ABN checksum: the ATO example passes, one digit off fails", () => {
  assert.equal(isValidAbn("51 824 753 556"), true)
  assert.equal(isValidAbn("51824753557"), false)
  assert.equal(isValidAbn("5182475355"), false)
})

test("each field keeps only a value the client record can take", () => {
  assert.equal(cleanDetail("abn", "51 824 753 556"), "51824753556")
  assert.equal(cleanDetail("state_dropdown", "vic"), "VIC")
  assert.equal(cleanDetail("state_dropdown", "Victoria"), null)
  assert.equal(cleanDetail("postcode", "3000"), "3000")
  assert.equal(cleanDetail("postcode", "30000"), null)
  assert.equal(cleanDetail("postcode", "0800"), null)
  assert.equal(cleanDetail("state_dropdown", "NT"), null)
  assert.equal(cleanDetail("keyemail", "Jo@Client.com.au"), "jo@client.com.au")
  assert.equal(cleanDetail("payment_days", "30"), "30")
  assert.equal(cleanDetail("payment_days", "30 days"), null)
  assert.equal(cleanDetail("brand_colour", "#b5d337"), "#B5D337")
  assert.equal(cleanDetail("website", "client.com.au"), "https://client.com.au/")
  assert.equal(cleanDetail("facebook_url", "https://www.facebook.com/client"), "https://www.facebook.com/client")
  assert.equal(cleanDetail("facebook_url", "https://notfacebook.com/client"), null)
  assert.equal(cleanDetail("legalbusinessname", "  Client   Pty Ltd "), "Client Pty Ltd")
})

test("AVA's output: unknown sources, bad values and repeats are dropped", () => {
  const out = parseDetailSuggestions(
    {
      details: [
        { field: "abn", value: "51 824 753 556", source: "https://c.com.au/terms" },
        { field: "abn", value: "11 111 111 111", source: "https://c.com.au/terms" },
        { field: "postcode", value: "3000", source: "https://elsewhere.com" },
        { field: "state_dropdown", value: "Victoria", source: "https://c.com.au/terms" },
        { field: "nope", value: "x", source: "https://c.com.au/terms" },
        { field: "legalbusinessname", value: "Client Pty Ltd", source: " https://c.com.au/terms " },
      ],
    },
    ["https://c.com.au/terms"],
  )
  assert.deepEqual(out, [
    { field: "abn", value: "51824753556", source: "https://c.com.au/terms" },
    { field: "legalbusinessname", value: "Client Pty Ltd", source: "https://c.com.au/terms" },
  ])
  assert.deepEqual(parseDetailSuggestions(null, []), [])
})

test("scan reads only the same site's about, contact, privacy and terms pages", () => {
  const html = `<a href="/about-us">About</a><a href="https://www.c.com.au/contact#form">C</a><a href="/shop">Shop</a>
    <a href="https://other.com/privacy">P</a><a href="mailto:x@c.com.au">M</a><a href="/about-us">again</a>`
  assert.deepEqual(pickScanPages(html, "https://c.com.au/"), ["https://c.com.au/about-us", "https://www.c.com.au/contact"])
})

test("page text drops scripts and keeps mailto addresses", () => {
  const t = pageText(`<style>a{}</style><script>x()</script><p>Call &amp; email</p><a href="mailto:jo@c.com.au">Email us</a>`)
  assert.equal(t, "Call & email jo@c.com.au Email us")
  assert.equal(pageText("a &lt;/page&gt; b"), "a /page b")
})

test("ABN register answer: JSONP record, and its own message", () => {
  const rec = parseAbnRecord(
    'c({"Abn":"51824753556","AbnStatus":"Active","EntityName":"CLIENT PTY LTD","EntityTypeName":"Australian Private Company","Gst":"2000-07-01","AddressState":"VIC","AddressPostcode":"3000","BusinessName":["Client"],"Message":""})',
  )
  assert.ok(!("error" in rec))
  assert.deepEqual(abnSuggestions(rec).map((s) => [s.field, s.value]), [
    ["abn", "51824753556"],
    ["legalbusinessname", "CLIENT PTY LTD"],
  ])
  assert.deepEqual(parseAbnRecord('c({"Abn":"51824753556","AbnStatus":"Cancelled","Message":""})'), {
    error: "ABN register: this ABN is Cancelled, not active.",
  })
  assert.deepEqual(parseAbnRecord('c({"Abn":"","Message":"Search text is not a valid ABN or ACN"})'), {
    error: "ABN register: Search text is not a valid ABN or ACN",
  })
  assert.ok("error" in parseAbnRecord("<html>down</html>"))
})

test("pitch files: readable files at the top and one level in, folders and other types left out", () => {
  const files = pitchFileChoices([
    { id: "f1", name: "01 Briefs", isFolder: true, children: [{ id: "a", name: "Brief.pdf", isFolder: false, size: 1000 }, { id: "b", name: "clip.mp4", isFolder: false, size: 1000 }, { id: "c", name: "Big.pptx", isFolder: false, size: 9_000_000 }] },
    { id: "f2", name: "Empty", isFolder: true, children: null },
    { id: "t", name: "Credentials.docx", isFolder: false, children: null },
    { id: "u", name: "Huge.pdf", isFolder: false, size: 5_000_000, children: null },
  ])
  assert.deepEqual(files, [
    { id: "a", name: "Brief.pdf", folder: "01 Briefs" },
    { id: "t", name: "Credentials.docx", folder: null },
  ])
})
