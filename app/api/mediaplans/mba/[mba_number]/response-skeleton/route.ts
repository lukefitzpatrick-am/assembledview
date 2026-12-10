import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { draftResponseSkeleton } from "@/lib/campaignPath/skeleton.server"
import { checkAdCopyRateLimit } from "@/lib/creative/adCopy/rateLimit"
import { melbourneParts } from "@/lib/dates/melbourne"
import { isFeatureOn } from "@/lib/features/server"
import { invalidMbaNumberResponse, parseMbaNumber } from "@/lib/mediaplan/mbaNumber"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300

type Ctx = { params: Promise<{ mba_number: string }> }

/**
 * Draft response skeleton (campaign path phase D, Q317, Q333, switch
 * campaign_response_skeleton). Staff only. POST: AVA reads the campaign's
 * 01. Brief and 04. Media Responses, the published plan's lines and the
 * client's notes, and AV saves a new skeleton deck in 05. Campaign
 * Presentations. Returns its name and link. Never overwrites a file.
 */
async function handlePOST(request: NextRequest, ctx: Ctx) {
  const mba = parseMbaNumber((await ctx.params).mba_number)
  if (!mba) return invalidMbaNumberResponse()
  const g = await requireAdmin(request)
  if ("response" in g) return g.response as NextResponse
  if (!(await isFeatureOn("campaign_response_skeleton"))) return NextResponse.json({ error: "Not found" }, { status: 404 })
  const email = typeof g.session?.user?.email === "string" ? g.session.user.email.trim().toLowerCase() : ""
  if (!email) return NextResponse.json({ error: "Your sign-in has no email. Sign in again." }, { status: 401 })
  if (!checkAdCopyRateLimit(`response-skeleton:${email}`).ok) {
    return NextResponse.json({ error: "Too many AVA drafts in a minute. Try again shortly." }, { status: 429 })
  }
  try {
    const out = await draftResponseSkeleton(mba, email, melbourneParts(new Date()).ymd)
    if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status })
    const notes = out.notRead.length ? [`Not read: ${out.notRead.join("; ")}.`] : []
    return NextResponse.json({ name: out.name, webUrl: out.webUrl, read: out.read, notes })
  } catch (err) {
    console.error("[api/mediaplans/mba/[mba_number]/response-skeleton] POST", err)
    return NextResponse.json({ error: "AVA could not write the skeleton. Try again." }, { status: 500 })
  }
}

export const POST = withAdminAudit(handlePOST)
