/**
 * 4.1 (C-195): with ava_taint_record on, /api/chat-v2 asks the server record
 * before the turn and records every reply of a tainted turn. The agent loop,
 * the switches and the record are mocked.
 * Requires --experimental-test-module-mocks.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"

import { mockModuleSkip, supportsMockModule } from "../../../../lib/test/mockModuleHarness.js"

const skip = mockModuleSkip()
const agentCalls: Array<{ tainted?: boolean }> = []
const recorded: Array<{ conversationId: string; replyText: string }> = []
let serverSays = false
let agentTainted = false

if (supportsMockModule()) {
  await mock.module!("@/lib/auth0", {
    namedExports: {
      auth0: { getSession: async () => ({ user: { sub: "auth0|luke", email: "luke@example.com", roles: ["admin"] } }) },
    },
  })
  await mock.module!("@/lib/rbac", {
    namedExports: { getUserRoles: () => ["admin"], getUserClientSlugs: () => [], getUserMbaNumbers: () => [] },
  })
  await mock.module!("@/lib/features/server", {
    namedExports: { isFeatureOn: async (key: string) => key === "ava_taint_record" },
  })
  await mock.module!("@/lib/ava/taintRecord", {
    namedExports: {
      serverTaint: async () => serverSays,
      recordTaint: async (input: { conversationId: string; replyText: string }) => {
        recorded.push({ conversationId: input.conversationId, replyText: input.replyText })
      },
    },
  })
  await mock.module!("@/lib/ava/agentLoop", {
    namedExports: {
      runAvaAgent: async (input: { tainted?: boolean }) => {
        agentCalls.push({ tainted: input.tainted })
        return {
          replyText: "Here is the summary of the thread you asked about, in full.",
          patch: null,
          lineItemsLoad: null,
          attachments: null,
          questions: null,
          actionProposal: null,
          toolCalls: [],
          usage: { inputTokens: 1, outputTokens: 1, cacheCreationInputTokens: 0, cacheReadInputTokens: 0 },
          tainted: input.tainted === true || agentTainted,
          taintedThisTurn: agentTainted && input.tainted !== true,
          profile: "chat",
          model: "claude-opus-5-5",
          effort: "medium",
        }
      },
    },
  })
}

async function post(body: Record<string, unknown>) {
  const prev = process.env.ANTHROPIC_API_KEY
  process.env.ANTHROPIC_API_KEY = "test"
  try {
    const { POST } = await import("../route.js")
    const res = await POST(
      new Request("http://localhost/api/chat-v2", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }) as never,
    )
    return (await res.json()) as { replyText: string; meta: Record<string, unknown> }
  } finally {
    if (prev === undefined) delete process.env.ANTHROPIC_API_KEY
    else process.env.ANTHROPIC_API_KEY = prev
  }
}

const turn = { messages: [{ role: "user", content: "hi" }], route: "/clients", conversationId: "conv-0002-bbbb" }

test("the server record taints a turn the browser sent clean, and its reply is recorded", { skip }, async () => {
  agentCalls.length = 0
  recorded.length = 0
  serverSays = true
  agentTainted = false
  const json = await post(turn)
  assert.equal(agentCalls[0]?.tainted, true)
  assert.equal(json.meta.tainted, true)
  assert.equal(recorded.length, 1)
  assert.equal(recorded[0]?.conversationId, "conv-0002-bbbb")
  assert.equal(recorded[0]?.replyText, json.replyText)
})

test("a clean turn records nothing; a turn a capture tool taints is recorded", { skip }, async () => {
  agentCalls.length = 0
  recorded.length = 0
  serverSays = false
  agentTainted = false
  await post(turn)
  assert.equal(agentCalls[0]?.tainted, false)
  assert.equal(recorded.length, 0)
  agentTainted = true
  await post(turn)
  assert.equal(recorded.length, 1)
})
