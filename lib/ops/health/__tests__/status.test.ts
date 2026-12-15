import assert from "node:assert/strict"
import { test } from "node:test"

import {
  buildOpsHealthSubject,
  sourcesHealth,
  summariseStatuses,
} from "../status"

test("subject all green", () => {
  assert.equal(
    buildOpsHealthSubject([
      { name: "A", status: "green", detail: "ok" },
      { name: "B", status: "green", detail: "ok" },
    ]),
    "AV ops ✅ all green",
  )
})

test("subject amber only", () => {
  assert.equal(
    buildOpsHealthSubject([
      { name: "A", status: "green", detail: "ok" },
      { name: "B", status: "amber", detail: "warn" },
      { name: "C", status: "amber", detail: "warn" },
    ]),
    "AV ops ⚠ 2 amber",
  )
})

test("subject red uses first red name", () => {
  assert.equal(
    buildOpsHealthSubject([
      { name: "Warehouse freshness", status: "red", detail: "stale" },
      { name: "Xano", status: "amber", detail: "x" },
    ]),
    "AV ops 🔴 1 red — Warehouse freshness",
  )
})

test("data sources: missing is red, late amber, quiet green (Q463)", () => {
  assert.deepEqual(sourcesHealth([{ sourceKey: "reddit", state: "quiet" }, { sourceKey: "meta", state: "on_time" }]), {
    name: "Data sources",
    status: "green",
    detail: "All 2 sources fine",
  })
  const r = sourcesHealth([
    { sourceKey: "meta", state: "late" },
    { sourceKey: "google_ads", state: "missing" },
    { sourceKey: "reddit", state: "quiet" },
  ])
  assert.equal(r.status, "red")
  assert.match(r.detail, /^Meta: .+; Google Ads: .+$/)
  assert.equal(sourcesHealth([{ sourceKey: "pinterest", state: "partial" }]).status, "amber")
})

test("summariseStatuses", () => {
  const s = summariseStatuses([
    { name: "a", status: "green", detail: "" },
    { name: "b", status: "amber", detail: "" },
    { name: "c", status: "red", detail: "" },
    { name: "d", status: "red", detail: "" },
  ])
  assert.deepEqual(s, { greenCount: 1, amberCount: 1, redCount: 2 })
})
