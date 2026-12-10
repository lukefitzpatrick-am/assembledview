import { NextRequest, NextResponse } from "next/server"

import { CAMPAIGN_STEP_MARKS, type CampaignStepMark } from "@/db/schema/campaignStepMarks"
import { withAdminAudit } from "@/lib/audit/adminAudit"
import { getCampaignPath, setStepMark } from "@/lib/campaignPath/marks.server"
import { melbourneParts } from "@/lib/dates/melbourne"
import { normaliseEmail } from "@/lib/email/address"
import { isFeatureOn } from "@/lib/features/server"
import { invalidMbaNumberResponse, parseMbaNumber } from "@/lib/mediaplan/mbaNumber"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

type Ctx = { params: Promise<{ mba_number: string }> }

/**
 * The campaign path strip (phase C, switch campaign_path_strip). Staff only:
 * clients never see the strip or its ticks.
 *   GET   the seven steps for this campaign
 *   POST  { mark, on, versionNumber? } tick or untick Brief confirmed,
 *         Response presented, Peer reviewed (latest version) or Closed (after
 *         the end date). Never changes the campaign status.
 */
const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404 })

async function gate(request: NextRequest, ctx: Ctx): Promise<{ response: Response } | { mba: string; email: string }> {
  const mba = parseMbaNumber((await ctx.params).mba_number)
  if (!mba) return { response: invalidMbaNumberResponse() }
  const g = await requireAdmin(request)
  if ("response" in g) return { response: g.response as Response }
  if (!(await isFeatureOn("campaign_path_strip"))) return { response: notFound() }
  const login = g.session?.user?.email
  return { mba, email: normaliseEmail(typeof login === "string" ? login : "") }
}

export async function GET(request: NextRequest, ctx: Ctx) {
  const g = await gate(request, ctx)
  if ("response" in g) return g.response as NextResponse
  try {
    const path = await getCampaignPath(g.mba, melbourneParts(new Date()).ymd)
    return path ? NextResponse.json({ path }) : notFound()
  } catch (err) {
    console.error("[api/mediaplans/mba/[mba_number]/path] GET", err)
    return NextResponse.json({ error: "Could not load the campaign steps." }, { status: 500 })
  }
}

async function handlePOST(request: NextRequest, ctx: Ctx) {
  const g = await gate(request, ctx)
  if ("response" in g) return g.response as NextResponse
  if (!g.email) return NextResponse.json({ error: "Your sign-in has no email. Sign in again." }, { status: 401 })
  const body = (await request.json().catch(() => null)) as { mark?: unknown; on?: unknown; versionNumber?: unknown } | null
  const mark = body?.mark
  if (!CAMPAIGN_STEP_MARKS.includes(mark as CampaignStepMark) || typeof body?.on !== "boolean") {
    return NextResponse.json({ error: "mark and on are required." }, { status: 400 })
  }
  const versionNumber = body.versionNumber == null ? undefined : Number(body.versionNumber)
  if (mark === "peer_reviewed" && !(Number.isInteger(versionNumber) && versionNumber! > 0)) {
    return NextResponse.json({ error: "versionNumber is required for a peer review." }, { status: 400 })
  }
  try {
    const out = await setStepMark(g.mba, { mark: mark as CampaignStepMark, on: body.on, versionNumber }, g.email, melbourneParts(new Date()).ymd)
    return out.ok ? NextResponse.json({ path: out.path }) : NextResponse.json({ error: out.error }, { status: out.status })
  } catch (err) {
    console.error("[api/mediaplans/mba/[mba_number]/path] POST", err)
    return NextResponse.json({ error: "Could not save the tick." }, { status: 500 })
  }
}

export const POST = withAdminAudit(handlePOST)
