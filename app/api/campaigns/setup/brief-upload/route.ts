import { NextRequest, NextResponse } from "next/server"
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { briefBlobPrefix, isBriefPathFor } from "@/lib/campaignSetup/briefFiles.server"
import { getShell } from "@/lib/campaignSetup/store.server"
import { BRIEF_MAX_BYTES, briefFileProblem } from "@/lib/campaignSetup/validate"
import { isFeatureOn } from "@/lib/features/server"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * Create campaign (phase A): token for a browser upload of one brief file to
 * private Blob, under campaign-setup/<mba>/. Admin only, switch
 * campaign_shell_create, the campaign must exist. The file is recorded on the
 * campaign by POST /api/campaigns/setup/briefs afterwards.
 */
async function handlePOST(request: NextRequest) {
  let body: HandleUploadBody
  try {
    body = (await request.json()) as HandleUploadBody
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }
  try {
    const json = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const gate = await requireAdmin(request)
        if ("response" in gate) throw new Error("forbidden")
        if (!(await isFeatureOn("campaign_shell_create"))) throw new Error("not found")
        const p = JSON.parse(clientPayload || "{}") as { mba?: unknown; size?: unknown }
        const mba = typeof p.mba === "string" ? p.mba.trim().toLowerCase() : ""
        if (!mba || !(await getShell(mba))) throw new Error("Campaign not found.")
        if (!isBriefPathFor(pathname, mba)) throw new Error(`The file must go inside ${briefBlobPrefix(mba)}`)
        const problem = briefFileProblem(pathname.slice(briefBlobPrefix(mba).length), Number(p.size) || 1)
        if (problem) throw new Error(problem)
        return { maximumSizeInBytes: BRIEF_MAX_BYTES, addRandomSuffix: true, tokenPayload: JSON.stringify({ mba }) }
      },
      // No onUploadCompleted: the browser's second call records the file, and a
      // callback from Blob to this signed-in route would only be refused.
    })
    return NextResponse.json(json)
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Upload refused." }, { status: 400 })
  }
}

export const POST = withAdminAudit(handlePOST)
