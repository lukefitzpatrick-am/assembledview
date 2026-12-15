/** Roz plain-words descriptions (Luke 14 Dec). */
import assert from "node:assert/strict"
import test from "node:test"

import { CHANGE_KINDS, changeKind, describeChange } from "../describe"

test("tracking: removed, added and swapped read as plain sentences", () => {
  assert.match(describeChange({ field: "tracking:gtm", before: ["GTM-AAAA"], after: [] }), /^The Google Tag Manager container GTM-AAAA was removed\. Tracking and conversions/)
  assert.equal(describeChange({ field: "tracking:meta_pixel", before: [], after: ["123456"] }), "A Meta pixel was added: 123456.")
  assert.match(describeChange({ field: "tracking:ga4", before: ["G-OLD12345"], after: ["G-NEW12345"] }), /swapped from G-OLD12345 to G-NEW12345/)
})

test("search fields say what it means, quoting the values", () => {
  assert.equal(
    describeChange({ field: "title", before: "Home", after: "Summer menu" }),
    'The page title (the blue link in Google) changed from "Home" to "Summer menu".',
  )
  assert.match(describeChange({ field: "robots_meta", before: "", after: "noindex, follow" }), /not to list it \(noindex\)/)
  assert.match(describeChange({ field: "robots_meta", before: "noindex", after: "noindex, nofollow" }), /instructions to search engines changed/)
  assert.match(describeChange({ field: "robots_txt", diff: { lines: ["+ Disallow: /"], total: 1 } }), /blocks search engines from the whole site/)
  assert.match(describeChange({ field: "canonical", before: "https://a.example/x", after: "https://b.example/x" }), /^The main address given to Google now points to b\.example instead of a\.example\./)
  assert.match(
    describeChange({ field: "canonical", before: "https://www.a.example/x", after: "https://a.example/y", pages: 40 }),
    /^On 40 pages, the main address given to Google changed, on the same site\./,
  )
  assert.match(describeChange({ field: "canonical", before: "https://a.example/x", after: "https://a.example/y" }), /changed from "https:\/\/a\.example\/x" to/)
})

test("errors, sitemap, copy and styling", () => {
  assert.match(describeChange({ field: "status", before: 200, after: 404 }), /error 404 \(not found\)/)
  assert.match(describeChange({ field: "page_failed", after: "HTTP 500" }), /could not load the page \(HTTP 500\)/)
  assert.equal(describeChange({ field: "sitemap_added", after: { urls: ["x"], total: 14 } }), "14 pages were added to the site's page list for Google (sitemap).")
  assert.equal(
    describeChange({ field: "page_text", diff: { lines: ["- Old offer", "+ New summer menu out now"], total: 2 } }),
    'The words on the page changed. New text includes "New summer menu out now".',
  )
  assert.match(describeChange({ field: "stylesheet_content", after: ["a.css"] }), /styling changed/)
  assert.equal(describeChange({ field: "something_new" }), "something new changed.")
})

test("long values are cut", () => {
  const text = describeChange({ field: "title", before: "x".repeat(500), after: "y" })
  assert.ok(text.length < 200)
})

test("every field falls in one filter kind", () => {
  assert.equal(changeKind("canonical"), "search")
  assert.equal(changeKind("tracking:gtm"), "tracking")
  assert.equal(changeKind("final_url"), "errors")
  assert.equal(changeKind("page_text"), "copy")
  assert.equal(changeKind("stylesheet_content"), "look")
  assert.deepEqual(new Set(CHANGE_KINDS.map((k) => k.id)).size, CHANGE_KINDS.length)
})
