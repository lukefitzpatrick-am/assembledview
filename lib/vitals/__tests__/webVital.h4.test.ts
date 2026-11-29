import assert from "node:assert/strict"
import { test } from "node:test"

import { parseWebVital } from "../webVital"

test("H4: a vital keeps name, value, rating, path (no query) and navigation type", () => {
  assert.deepEqual(parseWebVital({ name: "LCP", value: 1234.56789, rating: "good", path: "/mediaplans?q=acme#x", navigationType: "navigate" }), {
    name: "LCP",
    value: 1234.568,
    rating: "good",
    path: "/mediaplans",
    navigationType: "navigate",
  })
})

test("H4: unknown names, bad values or paths are refused; an odd rating reads unknown", () => {
  assert.equal(parseWebVital({ name: "XSS", value: 1, path: "/" }), null)
  assert.equal(parseWebVital({ name: "CLS", value: -1, path: "/" }), null)
  assert.equal(parseWebVital({ name: "CLS", value: 0.1, path: "https://evil" }), null)
  assert.equal(parseWebVital(null), null)
  assert.equal(parseWebVital({ name: "CLS", value: 0.1, rating: "<b>", path: "/" })?.rating, "unknown")
})
