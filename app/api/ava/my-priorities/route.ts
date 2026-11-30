/**
 * GET /api/ava/my-priorities: the dashboard's "My day" row (R9, switch
 * `ava_home_brief`). The same read as Ava's get_my_priorities, from app data
 * only, with no model call. Staff only; each part keeps its own checks.
 */
import { NextRequest, NextResponse } from "next/server"

import { readMyPriorities } from "@/lib/ava/tools/getMyPriorities"
import type { AvaToolContext } from "@/lib/ava/tools/types"
import { isFeatureOn } from "@/lib/features/server"
import { getUserClientSlugs, getUserMbaNumbers } from "@/lib/rbac"
import { requireRole } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const gate = await requireRole(request, "admin")
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("ava_home_brief"))) return NextResponse.json({ error: "off" }, { status: 404 })
  const user = gate.session?.user
  const context: AvaToolContext = {
    pageContext: { route: { pathname: "/dashboard" } },
    clientSlug: undefined,
    mbaNumber: undefined,
    versionNumber: undefined,
    enabledMediaTypes: undefined,
    userSub: typeof user?.sub === "string" ? user.sub : undefined,
    userEmail: typeof user?.email === "string" ? user.email : undefined,
    roles: gate.roles,
    clientSlugs: user ? getUserClientSlugs(user) : [],
    mbaNumbers: user ? getUserMbaNumbers(user) : [],
    capturedPatch: null,
    capturedAttachments: null,
    capturedQuestions: null,
    pendingParsedPlan: null,
    pendingIngest: null,
    capturedLineItemsLoad: null,
    currentLineItems: null,
  }
  try {
    // My day shows no pacing (the dashboard has its own list), so that read is skipped.
    const result = await readMyPriorities(context, { pacing: false })
    if (result.isError) return NextResponse.json({ error: result.content }, { status: 403 })
    return NextResponse.json(JSON.parse(result.content), { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    console.error("[AVA] my priorities failed", error)
    return NextResponse.json({ error: "My day could not be loaded." }, { status: 500 })
  }
}
