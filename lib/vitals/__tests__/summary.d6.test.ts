import assert from "node:assert/strict"
import { test } from "node:test"

import { matchRoute } from "@/lib/nav/routeManifest"

import { webVitalsCheck, type VitalsP75Row } from "../summary"

const row = (route: string, metric: string, p75: number, samples = 10): VitalsP75Row => ({ route, metric, p75, samples })

test("D6: table missing is amber and names the migration", () => {
  const r = webVitalsCheck(null)
  assert.equal(r.status, "amber")
  assert.match(r.detail, /0130/)
})

test("D6: no page with enough readings is green", () => {
  assert.equal(webVitalsCheck([]).status, "green")
  assert.equal(webVitalsCheck([row("/finance", "LCP", 9000, 4)]).status, "green", "4 readings are too few")
})

test("D6: a poor core vital is red, needs-improvement amber, FCP and TTFB only listed", () => {
  assert.equal(webVitalsCheck([row("/a", "INP", 504)]).status, "red")
  assert.equal(webVitalsCheck([row("/a", "INP", 300)]).status, "amber")
  assert.equal(webVitalsCheck([row("/a", "CLS", 0.05), row("/a", "LCP", 2000)]).status, "green")
  const ttfb = webVitalsCheck([row("/a", "TTFB", 5000), row("/a", "LCP", 1000)])
  assert.equal(ttfb.status, "green")
  assert.match(ttfb.detail, /\/a TTFB 5000 ms/)
})

test("D6: detail lists the worst first, against each metric's good boundary", () => {
  const r = webVitalsCheck([
    row("/mediaplans/mba/[mba_number]/edit", "INP", 600, 40),
    row("/finance", "LCP", 3000, 12),
    row("/finance", "CLS", 0.4, 12),
    row("/tasks", "LCP", 1000, 12),
  ])
  assert.equal(r.status, "red")
  assert.equal(
    r.detail,
    "Worst: /finance CLS 0.40 (12); /mediaplans/mba/[mba_number]/edit INP 600 ms (40); /finance LCP 3000 ms (12). 3 pages measured.",
  )
})

test("D6: the stored route is the manifest pattern, never the plan number", () => {
  assert.equal(matchRoute("/mediaplans/mba/SML001/edit")?.path, "/mediaplans/mba/[mba_number]/edit")
})
