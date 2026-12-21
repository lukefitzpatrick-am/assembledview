import { NextRequest, NextResponse } from "next/server"
import { apiErrorResponse } from "@/lib/http/apiErrorResponse.server"

import {
  buildCampaignPrefillPrompt,
  EMIT_CAMPAIGN_PREFILL_TOOL,
  emlText,
  parseCampaignPrefill,
  PREFILL_IMAGE_TYPES,
  PREFILL_TEXT_CAP,
  prefillFileProblem,
} from "@/lib/campaignSetup/avaPrefill"
import { clientTeamsState } from "@/lib/campaignSetup/store.server"
import { getAnthropicClient } from "@/lib/ava/anthropic"
import { completeClaudeMessage } from "@/lib/ava/modelConfig"
import { fileText, noTextNote } from "@/lib/ava/tools/searchClientFiles"
import { fetchClientBrainForAdCopy } from "@/lib/creative/adCopy/fetchClientBrain"
import { checkAdCopyRateLimit } from "@/lib/creative/adCopy/rateLimit"
import { melbourneParts } from "@/lib/dates/melbourne"
import { isFeatureOn } from "@/lib/features/server"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * Create campaign: AVA reads one dropped brief file (multipart: file, clientId)
 * and returns name, start, end and budget for the screen to fill and mark.
 * Admin only, switches campaign_shell_create and campaign_shell_ava_prefill.
 * Saves nothing and keeps nothing: the file is read in memory and dropped.
 */
export async function POST(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("campaign_shell_create")) || !(await isFeatureOn("campaign_shell_ava_prefill"))) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }
  const who = gate.session?.user?.sub || gate.session?.user?.email || "anonymous"
  if (!checkAdCopyRateLimit(`campaign-prefill:${who}`).ok) {
    return NextResponse.json({ error: "Too many AVA reads in a minute. Fill the fields by hand or try again shortly." }, { status: 429 })
  }
  const form = await request.formData().catch(() => null)
  const file = form?.get("file")
  if (!(file instanceof File)) return NextResponse.json({ error: "No file." }, { status: 400 })
  const problem = prefillFileProblem(file.name, file.size)
  if (problem) return NextResponse.json({ error: problem }, { status: 400 })

  const clientId = Number(form?.get("clientId"))
  let clientName = ""
  if (Number.isInteger(clientId) && clientId > 0) {
    clientName = (await clientTeamsState(clientId).catch(() => null))?.name ?? ""
  }

  try {
    const bytes = Buffer.from(await file.arrayBuffer())
    const ext = file.name.toLowerCase().split(".").pop() ?? ""
    const image = PREFILL_IMAGE_TYPES[ext]
    let fileBlock:
      | { type: "image"; source: { type: "base64"; media_type: "image/png" | "image/jpeg"; data: string } }
      | { type: "document"; source: { type: "base64"; media_type: "application/pdf"; data: string } }
      | { type: "text"; text: string }
    if (ext === "pdf") {
      // Claude reads the PDF itself, scans included (as the plan PDF reader does).
      fileBlock = { type: "document", source: { type: "base64", media_type: "application/pdf", data: bytes.toString("base64") } }
    } else if (image) {
      fileBlock = { type: "image", source: { type: "base64", media_type: image, data: bytes.toString("base64") } }
    } else {
      const text = ext === "eml" ? emlText(bytes.toString("utf8")) : await fileText(file.name, bytes)
      if (!text?.trim()) return NextResponse.json({ error: noTextNote(file.name) }, { status: 422 })
      fileBlock = { type: "text", text: `<brief>\n${text.slice(0, PREFILL_TEXT_CAP)}\n</brief>` }
    }
    const brain = clientName ? await fetchClientBrainForAdCopy(clientName).catch(() => null) : null
    const prompt = buildCampaignPrefillPrompt({ clientName: clientName || "not picked yet", fileName: file.name, today: melbourneParts(new Date()).ymd })
    const res = await completeClaudeMessage(getAnthropicClient(), "chat", {
      system: brain ? `${prompt.system}\n\nWhat we know about this client (context only):\n${brain.slice(0, 4_000)}` : prompt.system,
      tools: [EMIT_CAMPAIGN_PREFILL_TOOL],
      tool_choice: { type: "tool", name: EMIT_CAMPAIGN_PREFILL_TOOL.name },
      messages: [{ role: "user", content: [fileBlock, { type: "text", text: prompt.user }] }],
    })
    const use = res.content.find((b) => b.type === "tool_use")
    const fields = use?.type === "tool_use" ? parseCampaignPrefill(use.input) : {}
    return NextResponse.json({ fields, read: file.name })
  } catch (error) {
    // Q866: AVA busy or a set-up fault in plain words; a set-up fault is listed for admins on Admin > Errors.
    return apiErrorResponse(request, error, { action: "AVA read campaign brief", user: gate.session?.user ?? null, saved: "read" })
  }
}
