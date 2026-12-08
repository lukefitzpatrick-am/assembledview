/**
 * Q88: the extraction call. No chat, no write tools, one forced emit (C-372),
 * as for publisher PDFs. Captured text goes in; only checked suggestions come out.
 */
import "server-only"

import type Anthropic from "@anthropic-ai/sdk"

import { getAnthropicClient } from "@/lib/ava/anthropic"
import { completeClaudeMessage } from "@/lib/ava/modelConfig"

import {
  buildExtractionText,
  INBOX_EMIT_TOOL,
  INBOX_EXTRACT_SYSTEM_PROMPT,
  parseExtraction,
  type ExtractedSuggestion,
  type InboxSource,
} from "./extract"

const EMIT: Anthropic.Tool = {
  name: INBOX_EMIT_TOOL,
  description: "Emit the person's task suggestions, one per message that needs them to act.",
  input_schema: {
    type: "object",
    properties: {
      suggestions: {
        type: "array",
        items: {
          type: "object",
          properties: {
            message: { type: "integer" },
            kind: { type: "string", enum: ["action", "reply", "meeting"] },
            title: { type: "string" },
            note: { type: ["string", "null"] },
            due: { type: ["string", "null"] },
            client: { type: ["string", "null"] },
          },
          required: ["message", "kind", "title"],
        },
      },
    },
    required: ["suggestions"],
  },
}

export async function extractSuggestions(sources: readonly InboxSource[], client: Anthropic = getAnthropicClient()): Promise<ExtractedSuggestion[]> {
  if (sources.length === 0) return []
  const response = await completeClaudeMessage(
    client,
    "report",
    {
      system: INBOX_EXTRACT_SYSTEM_PROMPT,
      tools: [EMIT],
      tool_choice: { type: "tool", name: INBOX_EMIT_TOOL },
      messages: [{ role: "user", content: [{ type: "text", text: buildExtractionText(sources) }] }],
    },
    { signal: AbortSignal.timeout(120_000) },
  )
  if (response.stop_reason === "refusal") return []
  const block = response.content.find((b) => b.type === "tool_use" && b.name === INBOX_EMIT_TOOL)
  return parseExtraction(block && block.type === "tool_use" ? block.input : null, sources)
}
