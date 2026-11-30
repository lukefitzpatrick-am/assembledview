/**
 * get_client_codex_context (Codex phase 4, P4-D3): offered only with
 * codex_ava_memory on and never on /tasks, a read tool that taints the chat,
 * staff only. The reads themselves are tested on Postgres in
 * lib/codex/__tests__/notes.db.test.ts.
 */
import assert from "node:assert/strict"
import { test } from "node:test"

import { getClientCodexContextTool } from "../getClientCodexContext"
import { avaToolDefinitionsForPage } from "../pageToolOffer"
import { AVA_TOOL_TAGS, taintsConversation } from "../toolAccess"
import type { AvaToolContext } from "../types"

const page = (pathname: string) => ({ route: { pathname } }) as never
const flags = (codexMemory: boolean) => ({ billingRevisions: false, trueUp: false, codexMemory })

test("offered only with codex_ava_memory on, never on /tasks; read, and it taints the chat", () => {
  const tools = [{ name: "get_client_codex_context" }]
  const names = (on: boolean, p: string) => avaToolDefinitionsForPage(tools, page(p), flags(on)).map((t) => t.name)
  assert.deepEqual(names(false, "/dashboard/golf"), [])
  assert.deepEqual(names(true, "/dashboard/golf"), ["get_client_codex_context"])
  assert.deepEqual(names(true, "/tasks"), [])
  assert.deepEqual(avaToolDefinitionsForPage(tools, page("/dashboard/golf"), flags(true), { tainted: true }).map((t) => t.name), ["get_client_codex_context"], "still offered once tainted (read)")
  assert.equal(AVA_TOOL_TAGS.get_client_codex_context.access, "read")
  assert.equal(taintsConversation("get_client_codex_context"), true)
})

test("a client login gets a refusal and nothing is read", async () => {
  const context = { roles: ["client"], userEmail: "c@client.com", clientSlug: "golf", clientSlugs: ["golf"], mbaNumbers: [] } as unknown as AvaToolContext
  const out = await getClientCodexContextTool.execute({ client: "golf" }, context)
  assert.equal(out.isError, true)
  assert.match(out.content, /staff only/)
})
