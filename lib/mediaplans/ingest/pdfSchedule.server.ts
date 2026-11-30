/**
 * Claude reads a publisher PDF (text or scanned) as a document block, in a call
 * of its own: no chat, no write tools, one forced emit (C-372). Its cells then
 * go through the Hub engine like an .xlsx (pdfSchedule.ts).
 */
import "server-only"

import type Anthropic from "@anthropic-ai/sdk"

import { getAnthropicClient } from "@/lib/ava/anthropic"
import { completeClaudeMessage } from "@/lib/ava/modelConfig"

import {
  PDF_SCHEDULE_SYSTEM_PROMPT,
  PDF_SCHEDULE_TOOL_NAME,
  parseScheduleGrid,
  scheduleGridToXlsx,
} from "./pdfSchedule"

const EMIT: Anthropic.Tool = {
  name: PDF_SCHEDULE_TOOL_NAME,
  description: "Emit the schedule's tables as rows of cell text, exactly as printed.",
  input_schema: {
    type: "object",
    properties: {
      sheets: {
        type: "array",
        items: {
          type: "object",
          properties: {
            name: { type: "string" },
            rows: { type: "array", items: { type: "array", items: { type: "string" } } },
          },
          required: ["name", "rows"],
        },
      },
    },
    required: ["sheets"],
  },
}

/** The PDF as a workbook the Hub engine reads. Throws a person-ready message on failure. */
export async function pdfScheduleToXlsx(pdf: Buffer, client: Anthropic = getAnthropicClient()): Promise<Buffer> {
  // The autopopulate profile: streamed, 64k output, for a long schedule.
  const response = await completeClaudeMessage(client, "autopopulate", {
    system: PDF_SCHEDULE_SYSTEM_PROMPT,
    tools: [EMIT],
    tool_choice: { type: "tool", name: PDF_SCHEDULE_TOOL_NAME },
    messages: [
      {
        role: "user",
        content: [
          { type: "document", source: { type: "base64", media_type: "application/pdf", data: pdf.toString("base64") } },
          { type: "text", text: "Copy this schedule's tables." },
        ],
      },
    ],
  })
  if (response.stop_reason === "max_tokens") throw new Error("That PDF is too long to read in one go. Split it into smaller files.")
  const block = response.content.find((b) => b.type === "tool_use" && b.name === PDF_SCHEDULE_TOOL_NAME)
  return scheduleGridToXlsx(parseScheduleGrid(block && block.type === "tool_use" ? block.input : null))
}
