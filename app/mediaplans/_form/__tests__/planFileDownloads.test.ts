import assert from "node:assert/strict"
import { afterEach, beforeEach, test } from "node:test"

import { downloadPublishedMediaPlan, downloadStoredOrDraftPlanFile } from "../planFileDownloads"

type Toast = { title: string; description?: string; variant?: string }
let toasts: Toast[]
let busy: boolean[]
let calls: string[]
const realFetch = globalThis.fetch

/** Each fetch answers with the next response in the queue. */
function serve(...responses: Array<{ status: number; body?: unknown }>) {
  globalThis.fetch = (async (url: string) => {
    calls.push(String(url))
    const r = responses.shift()!
    if (r.status === 200) {
      return new Response("xlsx", { status: 200, headers: { "Content-Disposition": 'attachment; filename="Plan.xlsx"' } })
    }
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status })
  }) as typeof fetch
}

beforeEach(() => {
  toasts = []
  busy = []
  calls = []
  ;(globalThis as any).document = undefined
})
afterEach(() => {
  globalThis.fetch = realFetch
})

const common = { toast: (t: Toast) => toasts.push(t), save: () => {}, setBusy: (b: boolean) => busy.push(b) }

test("publish turn: no version id says the file is not ready and fetches nothing", async () => {
  serve()
  assert.equal(await downloadPublishedMediaPlan({ versionId: undefined, quiet: true, ...common }), false)
  assert.equal(toasts[0]!.title, "File not ready")
  assert.equal(calls.length, 0)
})

test("publish turn: a file still being written gets one retry", async () => {
  serve({ status: 404, body: { code: "NOT_SAVED" } }, { status: 404, body: { code: "NOT_SAVED" } })
  const waits: number[] = []
  const ok = await downloadPublishedMediaPlan({ versionId: 7, quiet: true, ...common, wait: async (ms) => void waits.push(ms) })
  assert.equal(ok, false)
  assert.deepEqual(waits, [2000])
  assert.equal(calls.length, 2)
  assert.equal(toasts[0]!.title, "File not ready")
  assert.deepEqual(busy, [true, false])
})

test("no published version serves the draft without a fetch", async () => {
  serve()
  let drafted = 0
  const ok = await downloadStoredOrDraftPlanFile({
    kind: "media_plan",
    publishedVersionId: null,
    draft: async () => (drafted++, true),
    successDescription: "Media plan downloaded",
    quiet: false,
    ...common,
  })
  assert.equal(ok, true)
  assert.equal(drafted, 1)
  assert.equal(calls.length, 0)
})

test("a version that is not approved serves the draft", async () => {
  serve({ status: 422 })
  let drafted = 0
  await downloadStoredOrDraftPlanFile({
    kind: "media_plan",
    publishedVersionId: 9,
    draft: async () => (drafted++, true),
    successDescription: "x",
    quiet: false,
    ...common,
  })
  assert.equal(drafted, 1)
  assert.match(calls[0]!, /\/api\/mediaplans\/9\/download\?kind=media_plan/)
})

test("no stored file runs the page's notSaved, else says not ready", async () => {
  serve({ status: 404, body: { code: "NOT_SAVED" } })
  const seen: number[] = []
  await downloadStoredOrDraftPlanFile({
    kind: "aa_media_plan",
    publishedVersionId: 5,
    draft: async () => true,
    notSaved: async (id) => (seen.push(id), true),
    successDescription: "x",
    quiet: false,
    ...common,
  })
  assert.deepEqual(seen, [5])
  assert.equal(toasts.length, 0)

  serve({ status: 404, body: { code: "NOT_SAVED" } })
  await downloadStoredOrDraftPlanFile({
    kind: "aa_media_plan",
    publishedVersionId: 5,
    draft: async () => true,
    successDescription: "x",
    quiet: false,
    ...common,
  })
  assert.equal(toasts[0]!.title, "File not ready")
})

test("a quiet failure logs without a toast", async () => {
  serve({ status: 500, body: { error: "boom" } })
  const err = console.error
  console.error = () => {}
  try {
    const ok = await downloadStoredOrDraftPlanFile({
      kind: "media_plan",
      publishedVersionId: 3,
      draft: async () => true,
      successDescription: "x",
      quiet: true,
      ...common,
    })
    assert.equal(ok, false)
    assert.equal(toasts.length, 0)
  } finally {
    console.error = err
  }
})
