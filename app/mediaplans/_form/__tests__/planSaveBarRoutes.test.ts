/**
 * S3 A2.5: every save bar route on both plan pages is one `handleSaveAll`
 * call with the options it had in each page.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { setClientFeatureSnapshot } from "@/lib/features/client"

import { planSaveBarRoutes, type PlanSaveAllOpts } from "../planSaveBarRoutes"

function record(isPublished = false) {
  const calls: (PlanSaveAllOpts | undefined)[] = []
  const routes = planSaveBarRoutes(async (opts) => {
    calls.push(opts)
  }, isPublished)
  return { routes, calls }
}

test("each route saves once with its own options", () => {
  const { routes, calls } = record()
  routes.onPrimary()
  routes.onPublishAndExit()
  routes.onSaveAndExit()
  routes.onExplicitPublish()
  routes.onExplicitPublishAndExit()
  assert.deepEqual(calls, [
    { intent: "publish", download: true },
    { intent: "publish", exitAfter: true },
    { exitAfter: true },
    { intent: "publish", download: true },
    { intent: "publish", exitAfter: true },
  ])
  assert.equal(routes.savePublishesImmediately, true)
  assert.equal(routes.showExplicitPublish, false)
})

test("private drafts on: primary is a plain Save and Publish shows beside it", () => {
  setClientFeatureSnapshot({ plan_private_drafts: true })
  try {
    const { routes, calls } = record()
    routes.onPrimary()
    assert.deepEqual(calls, [undefined])
    assert.equal(routes.savePublishesImmediately, false)
    assert.equal(routes.showExplicitPublish, true)
  } finally {
    setClientFeatureSnapshot(null)
  }
})

test("a route returns nothing, so the bar never awaits a save", () => {
  const { routes } = record()
  assert.equal(routes.onPrimary(), undefined)
  assert.equal(routes.onSaveAndExit(), undefined)
})
