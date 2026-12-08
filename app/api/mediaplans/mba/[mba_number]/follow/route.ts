import { NextRequest, NextResponse } from "next/server"

import { listCampaignFollowers, setCampaignFollow } from "@/lib/campaignFollows/store.server"
import { FOLLOWS_NOT_READY_RESPONSE, followerEmail, NO_EMAIL_RESPONSE } from "@/lib/campaignFollows/http"
import { invalidMbaNumberResponse, parseMbaNumber } from "@/lib/mediaplan/mbaNumber"
import { requireRole } from "@/lib/requireRole"
import { withAdminAudit } from "@/lib/audit/adminAudit"

export const dynamic = "force-dynamic"
export const revalidate = 0

type Ctx = { params: Promise<{ mba_number: string }> }

/**
 * Follow a campaign. Staff only: a client never follows and never sees who
 * follows (no client route reads campaign_follows).
 *   GET    { mba_number, me, following, followers } (staff see who else follows, Q139)
 *   PUT    follow (idempotent)
 *   DELETE unfollow (idempotent; deletes the row)
 */
async function handle(request: NextRequest, ctx: Ctx, on: boolean | null) {
  const mba = parseMbaNumber((await ctx.params).mba_number)
  if (!mba) return invalidMbaNumberResponse()
  const gate = await requireRole(request, ["admin"])
  if ("response" in gate) return gate.response
  const email = await followerEmail(gate)
  if (!email) return NO_EMAIL_RESPONSE()

  try {
    let canonical = mba
    if (on !== null) {
      const result = await setCampaignFollow(mba, email, on)
      if (result.status === "missing_table") return FOLLOWS_NOT_READY_RESPONSE()
      if (result.status === "not_found") return NextResponse.json({ error: "Campaign not found" }, { status: 404 })
      canonical = result.mba
    }
    const followers = await listCampaignFollowers(canonical)
    if (followers === null) return FOLLOWS_NOT_READY_RESPONSE()
    return NextResponse.json({ mba_number: canonical, me: email, following: followers.includes(email), followers })
  } catch (err) {
    console.error("[api/mediaplans/mba/[mba_number]/follow]", err)
    return NextResponse.json({ error: "Could not update the follow" }, { status: 500 })
  }
}

export async function GET(request: NextRequest, ctx: Ctx) {
  return handle(request, ctx, null)
}

async function handlePUT(request: NextRequest, ctx: Ctx) {
  return handle(request, ctx, true)
}

async function handleDELETE(request: NextRequest, ctx: Ctx) {
  return handle(request, ctx, false)
}

export const PUT = withAdminAudit(handlePUT)
export const DELETE = withAdminAudit(handleDELETE)
