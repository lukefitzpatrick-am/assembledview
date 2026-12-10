import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { requireRole } from "@/lib/requireRole"
import { isFeatureOn } from "@/lib/features/server"
import { getAnthropicClient } from "@/lib/ava/anthropic"
import { completeClaudeMessage } from "@/lib/ava/modelConfig"
import { fetchClientBrainForAdCopy } from "@/lib/creative/adCopy/fetchClientBrain"
import { checkAdCopyRateLimit } from "@/lib/creative/adCopy/rateLimit"
import { readScopeOfWork } from "@/lib/data/readFinance"
import { readScopeTemplates } from "@/lib/data/scopeTemplatesStore"
import { sumScopeCostItems } from "@/lib/scopes/scopeListHelpers"
import { resolveScopeStage } from "@/lib/scopes/scopeStage"
import { TEMPLATE_TEXT_KEYS } from "@/lib/scopes/scopeTemplates"
import {
  buildScopeDraftPrompt,
  buildSectionRewritePrompt,
  EMIT_SCOPE_DRAFT_TOOL,
  EMIT_SECTION_TOOL,
  parseScopeDraft,
  parseSectionRewrite,
} from "@/lib/scopes/scopeDraft"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 120

const bodySchema = z.object({
  client_name: z.string().trim().min(1).max(200),
  scope_type: z.string().trim().min(1).max(40),
  brief: z.string().max(4_000).default(""),
  /** Present: rewrite one section ("Ask AVA to change this"). */
  section: z
    .object({
      key: z.enum(TEMPLATE_TEXT_KEYS),
      current: z.string().max(8_000),
      instruction: z.string().trim().min(1).max(1_000),
    })
    .optional(),
})

/**
 * AVA drafts a scope of work (Q219/Q220). Admin only, like every scopes route.
 * Returns a draft for the page to show on a card; nothing is saved here.
 */
export async function POST(req: NextRequest) {
  const gate = await requireRole(req, ["admin"])
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("scope_ava_drafting"))) {
    return NextResponse.json({ error: "AVA drafting is off. Turn it on in Admin Features." }, { status: 403 })
  }
  // Each call costs money: the ad-copy limiter (20 a minute), in its own bucket.
  const who = gate.session?.user?.sub || gate.session?.user?.email || "anonymous"
  if (!checkAdCopyRateLimit(`scope-draft:${who}`).ok) {
    return NextResponse.json({ error: "Too many AVA drafts in a minute. Wait a moment and try again." }, { status: 429 })
  }
  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Pick a client and a type first." }, { status: 400 })
  const body = parsed.data

  try {
    const client = getAnthropicClient()
    if (body.section) {
      const prompt = buildSectionRewritePrompt({
        clientName: body.client_name,
        scopeType: body.scope_type,
        sectionKey: body.section.key,
        current: body.section.current,
        instruction: body.section.instruction,
      })
      const res = await completeClaudeMessage(client, "chat", {
        system: prompt.system,
        tools: [EMIT_SECTION_TOOL],
        tool_choice: { type: "tool", name: EMIT_SECTION_TOOL.name },
        messages: [{ role: "user", content: prompt.user }],
      })
      const use = res.content.find((b) => b.type === "tool_use")
      const text = use?.type === "tool_use" ? parseSectionRewrite(use.input) : null
      if (!text) return NextResponse.json({ error: "AVA didn't return a section. Try again." }, { status: 502 })
      return NextResponse.json({ text })
    }

    const [templates, brain, scopes] = await Promise.all([
      readScopeTemplates(),
      fetchClientBrainForAdCopy(body.client_name),
      readScopeOfWork(),
    ])
    const template = templates.find((t) => t.scope_type === body.scope_type) ?? null
    const want = body.client_name.toLowerCase()
    const pastScopes = scopes
      .filter((s) => String(s.client_name ?? "").trim().toLowerCase() === want)
      .map((s) => ({
        project_name: String(s.project_name ?? ""),
        scope_type: (s.scope_type as string | null) ?? null,
        value: sumScopeCostItems(s.cost),
        stage: resolveScopeStage(s.project_status as string) ?? String(s.project_status ?? ""),
        deliverables: String(s.deliverables ?? ""),
      }))
    const prompt = buildScopeDraftPrompt({
      clientName: body.client_name,
      scopeType: body.scope_type,
      brief: body.brief,
      template,
      clientBrain: brain,
      pastScopes,
    })
    const res = await completeClaudeMessage(client, "chat", {
      system: prompt.system,
      tools: [EMIT_SCOPE_DRAFT_TOOL],
      tool_choice: { type: "tool", name: EMIT_SCOPE_DRAFT_TOOL.name },
      messages: [{ role: "user", content: prompt.user }],
    })
    const use = res.content.find((b) => b.type === "tool_use")
    const draft = use?.type === "tool_use" ? parseScopeDraft(use.input, template, body.brief) : null
    if (!draft) return NextResponse.json({ error: "AVA didn't return a draft. Try again." }, { status: 502 })
    return NextResponse.json({ draft, read: { template: Boolean(template), clientBrain: Boolean(brain), pastScopes: pastScopes.length } })
  } catch (error) {
    console.error("[scopes] AVA draft failed:", error)
    return NextResponse.json({ error: "AVA could not draft right now. Try again." }, { status: 502 })
  }
}
