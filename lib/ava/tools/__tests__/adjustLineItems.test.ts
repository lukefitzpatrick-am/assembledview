import assert from "node:assert/strict"
import test from "node:test"
import { adjustLineItemsTool } from "../adjustLineItems.js"

process.env.APP_SIGNING_SECRET ??= "x".repeat(40)
import type { AvaToolContext } from "../types.js"

function ctx(overrides: Partial<AvaToolContext> = {}): AvaToolContext {
  return {
    pageContext: undefined,
    clientSlug: undefined,
    mbaNumber: undefined,
    versionNumber: undefined,
    enabledMediaTypes: undefined,
    userSub: "u1",
    userEmail: "a@b.com",
    roles: ["admin"],
    clientSlugs: [],
    mbaNumbers: [],
    capturedPatch: null,
    capturedAttachments: null,
    capturedQuestions: null,
    pendingParsedPlan: null,
    capturedLineItemsLoad: null,
    currentLineItems: null,
    ...overrides,
  }
}

const items = [
  {
    network: "QMS",
    format: "Portrait",
    buy_type: "",
    market: "Sydney",
    is_bonus: false,
    bursts: [{ budget: "1000" }],
  },
  {
    network: "oOh!",
    format: "Landscape",
    buy_type: "",
    market: "Melbourne",
    is_bonus: false,
    bursts: [{ budget: "500" }],
  },
]

test("adjust_line_items preview without confirm does not capture", async () => {
  const c = ctx({ currentLineItems: { ooh: items } })
  const preview = await adjustLineItemsTool.execute(
    {
      channel: "ooh",
      ops: [{ type: "setField", field: "market", value: "National" }],
      confirm: false,
    },
    c,
  )
  assert.equal(preview.isError, false)
  assert.match(preview.content, /Preview/)
  assert.match(preview.content, /National/)
  assert.equal(c.capturedLineItemsLoad, null)
})

test("adjust_line_items confirm captures adjusted items", async () => {
  const shown = ctx({ currentLineItems: { ooh: items } })
  await adjustLineItemsTool.execute({ channel: "ooh", ops: [{ type: "setField", field: "market", value: "National" }] }, shown)
  const c = ctx({ currentLineItems: { ooh: items }, previewTokens: shown.capturedPreviewTokens })
  const ok = await adjustLineItemsTool.execute(
    {
      channel: "ooh",
      ops: [{ type: "setField", field: "market", value: "National" }],
      confirm: true,
    },
    c,
  )
  assert.equal(ok.isError, false)
  assert.ok(c.capturedLineItemsLoad)
  assert.equal(c.capturedLineItemsLoad?.channel, "ooh")
  assert.equal(c.capturedLineItemsLoad?.items.length, 2)
  assert.ok(c.capturedLineItemsLoad?.items.every((r) => r.market === "National"))
  assert.deepEqual(
    (c.capturedLineItemsLoad?.items[0].bursts as { budget: string }[])[0],
    { budget: "1000" },
  )
})

test("adjust_line_items refuses pure money ops", async () => {
  const c = ctx({ currentLineItems: { radio: items } })
  const denied = await adjustLineItemsTool.execute(
    {
      channel: "radio",
      ops: [{ type: "setField", field: "budget", value: "9999" }],
      confirm: true,
    },
    c,
  )
  assert.equal(denied.isError, true)
  assert.match(denied.content, /grid/i)
  assert.equal(c.capturedLineItemsLoad, null)
})

test("adjust_line_items requires currentLineItems", async () => {
  const c = ctx()
  const denied = await adjustLineItemsTool.execute(
    {
      channel: "ooh",
      ops: [{ type: "setField", field: "market", value: "National" }],
      confirm: false,
    },
    c,
  )
  assert.equal(denied.isError, true)
  assert.match(denied.content, /No current line items/)
})

test("L10: the apply needs the preview's token from an earlier run, for the same ops", async () => {
  const input = { channel: "ooh", ops: [{ type: "setField", field: "market", value: "National" }] }
  const run1 = ctx({ currentLineItems: { ooh: items } })
  await adjustLineItemsTool.execute({ ...input, confirm: false }, run1)
  const token = run1.capturedPreviewTokens?.lines
  assert.ok(token)
  // Same run: the token is not in the request yet.
  const same = await adjustLineItemsTool.execute({ ...input, confirm: true }, run1)
  assert.equal(same.isError, true)
  assert.equal(run1.capturedLineItemsLoad, null)
  // No preview at all.
  const none = await adjustLineItemsTool.execute({ ...input, confirm: true }, ctx({ currentLineItems: { ooh: items } }))
  assert.equal(none.isError, true)
  // Other ops than the ones shown.
  const other = ctx({ currentLineItems: { ooh: items }, previewTokens: { lines: token } })
  const changed = await adjustLineItemsTool.execute({ ...input, ops: [{ type: "setField", field: "market", value: "Perth" }], confirm: true }, other)
  assert.equal(changed.isError, true)
  // The next message, same ops (key order does not matter).
  const run2 = ctx({ currentLineItems: { ooh: items }, previewTokens: { lines: token } })
  const later = await adjustLineItemsTool.execute({ confirm: true, ops: [{ value: "National", field: "market", type: "setField" }], channel: "ooh" }, run2)
  assert.equal(later.isError, false)
  assert.ok(run2.capturedLineItemsLoad)
  // Another person's token.
  const theirs = ctx({ userSub: "u2", currentLineItems: { ooh: items }, previewTokens: { lines: token } })
  assert.equal((await adjustLineItemsTool.execute({ ...input, confirm: true }, theirs)).isError, true)
})
