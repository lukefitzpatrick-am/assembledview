import { NextRequest, NextResponse } from "next/server"
import { requireAdmin } from "@/lib/requireRole"
import { executeIngestAcceptWithCampaign } from "@/lib/mediaplans/ingest/executeIngestAccept"
import type { IngestProposal } from "@/lib/mediaplans/ingest/proposeLineItems"
import type { FeeLoading } from "@/lib/finance/campaignFinancials.types"
import type { SavePlanMode } from "@/lib/data/savePlan"
import { withAdminAudit } from "@/lib/audit/adminAudit"

export const runtime = "nodejs"

/**
 * Accept a reviewed ingest proposal.
 * Always goes through savePlanVersion — never a parallel write path.
 * Never auto-accepts; caller must POST after human confirmation.
 */
async function handlePOST(request: NextRequest) {
  const auth = await requireAdmin(request)
  if ("response" in auth) {
    return auth.response
  }

  try {
    const body = (await request.json()) as {
      proposal?: IngestProposal
      masterId?: number
      mbaNumber?: string
      versionNumber?: number
      mode?: SavePlanMode
      feeLoading?: FeeLoading
      campaignName?: string | null
      campaignStatus?: string | null
      campaignStartDate?: string | null
      campaignEndDate?: string | null
      brand?: string | null
      channelFlags?: Record<string, unknown> | null
      fileName?: string | null
      detectedConfidence?: number | null
      stageId?: string | null
    }

    if (!body.proposal || !body.masterId || !body.mbaNumber?.trim()) {
      return NextResponse.json(
        { error: "proposal, masterId, mbaNumber required" },
        { status: 400 },
      )
    }
    // C-303: an accept saves a draft only. A publish here would skip the save
    // route's gates and its stale-base check; publish from the plan page.
    if (body.mode !== undefined && body.mode !== "draft") {
      return NextResponse.json(
        { error: "Schedule ingest saves a draft only. Open the plan and publish it from there." },
        { status: 400 },
      )
    }

    const uploadedBy =
      typeof auth.session?.user?.email === "string"
        ? auth.session.user.email.trim().toLowerCase()
        : null

    const result = await executeIngestAcceptWithCampaign({
      proposal: body.proposal,
      campaign: {
        masterId: body.masterId,
        mbaNumber: body.mbaNumber.trim(),
        versionNumber: body.versionNumber ?? 1,
        mode: "draft",
        campaignName: body.campaignName,
        campaignStatus: body.campaignStatus,
        campaignStartDate: body.campaignStartDate,
        campaignEndDate: body.campaignEndDate,
        brand: body.brand,
        channelFlags: body.channelFlags,
      },
      uploadedBy,
      fileName: body.fileName ?? null,
      detectedConfidence: body.detectedConfidence ?? null,
      feeLoading: body.feeLoading ?? {},
      stageId: body.stageId ?? null,
    })

    if (!result.ok) {
      return NextResponse.json(
        {
          error: result.error,
          reconciliation: result.reconciliation,
        },
        { status: result.status },
      )
    }

    const { ok: _ok, ...payload } = result
    return NextResponse.json({ ok: true, ...payload })
  } catch (e) {
    console.error("[admin/ingest/accept]", e)
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Accept failed" },
      { status: 500 },
    )
  }
}

export const POST = withAdminAudit(handlePOST)
