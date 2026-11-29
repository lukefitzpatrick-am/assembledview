import assert from "node:assert/strict"
import test from "node:test"

import {
  announcePlanSaved,
  billingKeyForRemovedLineKey,
  finishPlanSaveNotices,
  handlePlanSaveRefusal,
  removedLineChannels,
} from "../savePlanResponse"
import { PLAN_CHANNEL_KEYS } from "../planChannels"

function ctx(mode: "create" | "edit" = "edit") {
  const log: string[] = []
  const toasts: Array<{ title: string; description?: string }> = []
  let items = [{ name: "Save plan (transactional)", status: "pending" as const }]
  return {
    log,
    toasts,
    items: () => items,
    c: {
      mode,
      updateSaveStatus: (name: string, status: string, error?: string) => log.push(`${name}:${status}${error ? `:${error}` : ""}`),
      setSaveStatus: (u: (prev: any[]) => any[]) => void (items = u(items)),
      toast: (t: { title: string; description?: string }) => toasts.push(t),
      setStaleCompare: () => log.push("stale"),
      setMissingBuyTypeLineIds: (ids: string[]) => log.push(`buy:${ids}`),
      setMissingBurstDateLineIds: (ids: string[]) => log.push(`dates:${ids}`),
      setPublisherGuardBlocked: () => log.push("blocked"),
      setPublishCheck: () => log.push("check"),
    },
  }
}

test("a lapsed session is its own outcome; the unrun steps are skipped first", () => {
  const t = ctx()
  assert.equal(handlePlanSaveRefusal({ status: 401, data: {} as any }, t.c as any), "session_expired")
  assert.match(t.log[0]!, /skipped/)
  assert.notEqual(t.items()[0]!.status, "pending")
  assert.equal(t.toasts.length, 1)
  assert.match(t.toasts[0]!.title, /session/i)
})

test("a missing buy type marks its lines and names them", () => {
  const t = ctx()
  assert.equal(handlePlanSaveRefusal({ status: 422, data: { code: "MISSING_BUY_TYPE", lineItemIds: ["L1"] } as any }, t.c as any), "failed")
  assert.ok(t.log.includes("buy:L1"))
  assert.equal(t.toasts.at(-1)!.title, "Buy type required")
})

test("the billing override sum and unique refusals name themselves on both pages", () => {
  for (const mode of ["create", "edit"] as const) {
    const t = ctx(mode)
    handlePlanSaveRefusal({ status: 409, data: { code: "UNIQUE_VIOLATION" } as any }, t.c as any)
    assert.equal(t.toasts.at(-1)!.description, "Unique constraint violated on save")
    handlePlanSaveRefusal({ status: 422, data: { code: "BILLING_OVERRIDE_SUM_VIOLATION" } as any }, t.c as any)
    assert.equal(t.toasts.at(-1)!.description, "Manual billing months do not sum to the line total")
  }
})

test("after a save: success line, document failure toast, warnings stored", () => {
  const log: string[] = []
  const toasts: string[] = []
  let warnings: unknown[] = ["x"]
  announcePlanSaved({ documents: { status: "error", error: "boom" }, deliverableWarnings: [{ message: "rate" }] } as any, {
    updateSaveStatus: (n, s) => log.push(`${n}:${s}`),
    toast: (t) => toasts.push(t.title),
    setPublisherGuardWarnings: (w) => (warnings = w),
  })
  assert.equal(log[0], "Save plan (transactional):success")
  assert.deepEqual(toasts, ["Plan saved without documents", "Check the rate"])
  assert.deepEqual(warnings, [])
})

test("the cleanup keys round-trip to billing keys, Social keeps its old key", () => {
  const channels = Object.fromEntries(PLAN_CHANNEL_KEYS.map((k) => [k, { mediaLineItems: [] }])) as any
  const list = removedLineChannels(channels)
  assert.equal(list.length, 20)
  assert.ok(list.some((c) => c.key === "social"))
  assert.equal(list.find((c) => c.key === "production")!.channel, "production")
  for (const c of list) assert.ok(billingKeyForRemovedLineKey(c.key))
})

test("the last notices clear a retained stage and the draft", async () => {
  const done: string[] = []
  finishPlanSaveNotices({ ingestStageRetained: true } as any, 2, {
    toast: (t) => done.push(t.title),
    clearIngestStage: () => done.push("stage"),
    clearDraftAfterPublish: async () => done.push("draft"),
  })
  await Promise.resolve()
  assert.equal(done.length, 3)
  // Count toast, then the stage cleared, then the draft cleared.
  assert.match(done[0]!, /2/)
  assert.deepEqual(done.slice(1), ["stage", "draft"])
})

test("C-164: every server refusal ends failed, with its status line set to error", () => {
  const kinds = [
    { code: "STALE_BASE_VERSION", compare: { baseVersionId: 1, currentVersionId: 2, sections: { base: "", yours: "", current: "" } } },
    { code: "MISSING_BUY_TYPE", lineItemIds: ["a"] },
    { code: "MISSING_BURST_DATES", lineItemIds: ["a"] },
    { code: "PUBLISHER_NOT_IN_PUBLISHERS", publisherIssues: [] },
    { code: "PUBLISH_VALIDATION_REFUSED", publishProblems: [] },
    { code: "MASTER_ID_MISMATCH" },
    { code: "BOSS006_EMPTY_PUBLISH" },
    { error: "anything else" },
  ]
  const marks: Record<string, string> = {
    STALE_BASE_VERSION: "stale",
    MISSING_BUY_TYPE: "buy:a",
    MISSING_BURST_DATES: "dates:a",
    PUBLISHER_NOT_IN_PUBLISHERS: "blocked",
    PUBLISH_VALIDATION_REFUSED: "check",
  }
  for (const data of kinds) {
    const t = ctx("create")
    assert.equal(handlePlanSaveRefusal({ status: 422, data: data as any }, t.c as any), "failed", JSON.stringify(data))
    const mark = marks[(data as { code?: string }).code ?? ""]
    if (mark) assert.ok(t.log.includes(mark), `${mark} set`)
    assert.match(t.log.at(-1)!, /^Save plan \(transactional\):error:/)
    assert.equal(t.toasts.length, 1)
  }
})
