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

/** Leaves the route (300 s) time for the line audit after the read. */
const READ_TIMEOUT_MS = 200_000

/** The PDF as a workbook the Hub engine reads. Throws a person-ready message on failure. */
export async function pdfScheduleToXlsx(pdf: Buffer, client: Anthropic = getAnthropicClient()): Promise<Buffer> {
  let response: Anthropic.Message
  try {
    // The autopopulate profile: streamed, 64k output, for a long schedule.
    response = await completeClaudeMessage(client, "autopopulate", {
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
    }, { signal: AbortSignal.timeout(READ_TIMEOUT_MS) })
  } catch (error) {
    // The API's own text (over 100 pages, locked, damaged, timed out) is not for the person.
    console.error("[ingest] pdf read failed", error)
    throw new Error("I couldn't read that PDF. It may be locked, damaged, over 100 pages or too long to read in time. Split it or send the .xlsx.")
  }
  if (response.stop_reason === "refusal") throw new Error("That PDF couldn't be read. Send the .xlsx instead.")
  if (response.stop_reason === "max_tokens") throw new Error("That PDF is too long to read in one go. Split it into smaller files.")
  const block = response.content.find((b) => b.type === "tool_use" && b.name === PDF_SCHEDULE_TOOL_NAME)
  return scheduleGridToXlsx(parseScheduleGrid(block && block.type === "tool_use" ? block.input : null))
}
