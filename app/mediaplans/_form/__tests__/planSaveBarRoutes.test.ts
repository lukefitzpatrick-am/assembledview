/**
 * S3 A2.5: every save bar route on both plan pages is one `handleSaveAll`
 * call with the options it had in each page.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { SAVE_PUBLISHES_IMMEDIATELY } from "@/lib/mediaplan/resolvePostgresSaveMode"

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
    SAVE_PUBLISHES_IMMEDIATELY ? { intent: "publish", download: true } : undefined,
    { intent: "publish", exitAfter: true },
    { exitAfter: true },
    { intent: "publish", download: true },
    { intent: "publish", exitAfter: true },
  ])
  assert.equal(routes.savePublishesImmediately, SAVE_PUBLISHES_IMMEDIATELY)
})

test("a route returns nothing, so the bar never awaits a save", () => {
  const { routes } = record()
  assert.equal(routes.onPrimary(), undefined)
  assert.equal(routes.onSaveAndExit(), undefined)
})
