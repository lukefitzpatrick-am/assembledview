/**
 * C-400: To bill picks each MBA's version by the published pointer
 * (`media_plan_masters.published_version_id`, stamped), never by version number.
 * An unpublished plan keeps the highest version, as before.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  buildMbaToLatestVersionMap,
  selectRelevantVersionsForMonth,
} from "../relevantPlanVersions.js"

const may = { campaign_start_date: "2026-05-01", campaign_end_date: "2026-05-31" }

test("C-400: a published plan picks the pointer's version by id", () => {
  // Watermark says 3, pointer says id 2 (v2). The pointer wins.
  const masters = [{ id: 10, mba_number: "AC-001", version_number: 3, published_version_id: 2 }]
  const versions = [
    { id: 1, mba_number: "AC-001", version_number: 1, media_plan_master_id: 10, published_at: "2026-04-01", ...may },
    { id: 2, mba_number: "AC-001", version_number: 2, media_plan_master_id: 10, published_at: "2026-04-02", ...may },
    { id: 3, mba_number: "AC-001", version_number: 3, media_plan_master_id: 10, published_at: null, ...may },
  ]
  const picked = selectRelevantVersionsForMonth(versions, buildMbaToLatestVersionMap(masters), 2026, 5)
  assert.deepEqual(picked.map((v) => v.id), [2])
})

test("C-400: no pointer, or a pointer to an unstamped version, keeps the highest version", () => {
  const versions = [
    { id: 1, mba_number: "AC-002", version_number: 1, media_plan_master_id: 20, published_at: null, ...may },
    { id: 2, mba_number: "AC-002", version_number: 2, media_plan_master_id: 20, published_at: null, ...may },
  ]
  for (const published_version_id of [null, 1]) {
    const masters = [{ id: 20, mba_number: "AC-002", version_number: 2, published_version_id }]
    const picked = selectRelevantVersionsForMonth(versions, buildMbaToLatestVersionMap(masters), 2026, 5)
    assert.deepEqual(picked.map((v) => v.id), [2])
  }
})

test("C-400: the pointer's version still has to overlap the month", () => {
  const masters = [{ id: 30, mba_number: "AC-003", version_number: 1, published_version_id: 5 }]
  const versions = [
    {
      id: 5, mba_number: "AC-003", version_number: 1, media_plan_master_id: 30, published_at: "2026-04-01",
      campaign_start_date: "2026-07-01", campaign_end_date: "2026-07-31",
    },
  ]
  assert.equal(selectRelevantVersionsForMonth(versions, buildMbaToLatestVersionMap(masters), 2026, 5).length, 0)
})
