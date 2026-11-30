/**
 * R10: live reply text. Only calls made while the turn is untainted stream
 * text, text before a tool call is cleared, and a tainted turn shows nothing
 * before the finished (cleaned) reply.
 */
import assert from "node:assert/strict"
import test from "node:test"
import type Anthropic from "@anthropic-ai/sdk"

import { runAvaAgent, type AvaToolCatalog } from "@/lib/ava/agentLoop"
import type AvaTool from "@/lib/ava/tools/types"
import type { AvaToolContext } from "@/lib/ava/tools/types"
import { avaToolTag, type AvaToolTagLookup } from "@/lib/ava/tools/toolAccess"

const context = (pathname: string): AvaToolContext =>
  ({
    pageContext: { route: { pathname } },
    userSub: "auth0|luke",
    userEmail: "luke@assembledmedia.com.au",
    roles: ["admin"],
    clientSlugs: [],
    mbaNumbers: [],
    capturedPatch: null,
    capturedAttachments: null,
    capturedQuestions: null,
    pendingParsedPlan: null,
    pendingIngest: null,
    capturedLineItemsLoad: null,
    currentLineItems: null,
  }) as unknown as AvaToolContext

const CAPTURE = "summarise_capture_fixture"
const READ = "get_client_details"
const tool = (name: string): AvaTool => ({
  definition: { name, description: name, input_schema: { type: "object", properties: {} } },
  execute: async () => ({ content: "ok" }),
})
const tools: Record<string, AvaTool> = { [CAPTURE]: tool(CAPTURE), [READ]: tool(READ) }
const tagOf: AvaToolTagLookup = (name) => (name === CAPTURE ? { access: "read", capture: true } : avaToolTag(name))
const catalog: AvaToolCatalog = { definitions: Object.values(tools).map((t) => t.definition), getTool: (n) => tools[n], tagOf }

type Step = { text: string; toolName?: string }

/** Each step is one Claude call: its text, then a tool call or the end. Records which calls streamed. */
function scriptedClient(steps: Step[]) {
  const how: Array<"stream" | "create"> = []
  let i = 0
  const next = () => {
    const step = steps[i++] ?? { text: "Done." }
    const content = [
      { type: "text", text: step.text },
      ...(step.toolName ? [{ type: "tool_use", id: `t${i}`, name: step.toolName, input: {} }] : []),
    ]
    return {
      stop_reason: step.toolName ? "tool_use" : "end_turn",
      model: "claude-opus-5-5",
      usage: { input_tokens: 1, output_tokens: 1 },
      content,
    }
  }
  const client = {
    messages: {
      create: async () => {
        how.push("create")
        return next()
      },
      stream: () => {
        how.push("stream")
        let onText: ((d: string) => void) | undefined
        const s = {
          on: (_event: string, fn: (d: string) => void) => {
            onText = fn
            return s
          },
          finalMessage: async () => {
            const msg = next()
            for (const block of msg.content) if (block.type === "text") onText?.(block.text ?? "")
            return msg
          },
        }
        return s
      },
    },
  }
  return { client: client as unknown as Anthropic, how }
}

test("an untainted turn streams text and clears what came before a tool call", async () => {
  const { client, how } = scriptedClient([{ text: "Let me check.", toolName: READ }, { text: "Fees are 10%." }])
  const events: Array<string | null> = []
  const result = await runAvaAgent({
    systemPrompt: "Ava",
    messages: [{ role: "user", content: "fees?" }],
    context: context("/client/acme"),
    client,
    toolCatalog: catalog,
    onText: (d) => events.push(d),
  })
  assert.deepEqual(events, ["Let me check.", null, "Fees are 10%."])
  assert.deepEqual(how, ["stream", "stream"])
  assert.equal(result.replyText, "Fees are 10%.")
})

test("no listener: the chat profile does not stream", async () => {
  const { client, how } = scriptedClient([{ text: "Hi." }])
  await runAvaAgent({ systemPrompt: "Ava", messages: [{ role: "user", content: "hi" }], context: context("/client/acme"), client, toolCatalog: catalog })
  assert.deepEqual(how, ["create"])
})

test("a tainted conversation shows no live text", async () => {
  const { client } = scriptedClient([{ text: "Captured says hi." }])
  const events: Array<string | null> = []
  await runAvaAgent({
    systemPrompt: "Ava",
    messages: [{ role: "user", content: "hi" }],
    context: context("/client/acme"),
    client,
    toolCatalog: catalog,
    tainted: true,
    onText: (d) => events.push(d),
  })
  assert.deepEqual(events, [])
})

test("once a capture tool taints the turn, later calls do not stream", async () => {
  const { client, how } = scriptedClient([{ text: "Reading.", toolName: CAPTURE }, { text: "Injected reply." }])
  const events: Array<string | null> = []
  const result = await runAvaAgent({
    systemPrompt: "Ava",
    messages: [{ role: "user", content: "summarise" }],
    context: context("/tasks/12"),
    client,
    toolCatalog: catalog,
    onText: (d) => events.push(d),
  })
  assert.equal(result.tainted, true)
  assert.deepEqual(events, ["Reading.", null])
  assert.deepEqual(how, ["stream", "create"])
})
