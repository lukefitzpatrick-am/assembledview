import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { requireRole } from "@/lib/requireRole"
import {
  CampaignStatusWriteError,
  writeCampaignStatus,
} from "@/lib/data/writeCampaignStatus"
import { SELECTABLE_CAMPAIGN_STATUSES } from "@/lib/mediaplan/campaignStatusGuard"
import { invalidMbaNumberResponse, parseMbaNumber } from "@/lib/mediaplan/mbaNumber"
import { withAdminAudit } from "@/lib/audit/adminAudit"
import { apiErrorResponse } from "@/lib/http/apiErrorResponse.server"

export const dynamic = "force-dynamic"
export const revalidate = 0

const patchBodySchema = z.object({
  status: z.enum(SELECTABLE_CAMPAIGN_STATUSES),
})

async function handlePATCH(
  request: NextRequest,
  { params }: { params: Promise<{ mba_number: string }> }
) {
  try {
    const { mba_number: rawMbaNumber } = await params
    const mba_number = parseMbaNumber(rawMbaNumber)
    if (!mba_number) return invalidMbaNumberResponse()

    // SEC-B (C-450): staff only, like the sibling plan PATCH (C-302).
    const gate = await requireRole(request, ["admin"])
    if ("response" in gate) return gate.response

    const parsed = patchBodySchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json(
        { error: "status must be one of planned, approved, booked, cancelled" },
        { status: 422 }
      )
    }

    const result = await writeCampaignStatus(mba_number, parsed.data.status)
    return NextResponse.json(result)
  } catch (error) {
    if (error instanceof CampaignStatusWriteError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
    }
    return apiErrorResponse(request, error, { action: "Update campaign status", saved: "unknown" })
  }
}

export const PATCH = withAdminAudit(handlePATCH)
