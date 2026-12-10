import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { listResponseFiles, readResponseFile } from "@/lib/campaignPath/responses.server"
import { isFeatureOn } from "@/lib/features/server"
import { ingestParseReviewPath } from "@/lib/mediaplans/ingest/ingestParseReviewPath"
import { stageScheduleFile } from "@/lib/mediaplans/ingest/stageScheduleFile.server"
import { invalidMbaNumberResponse, parseMbaNumber } from "@/lib/mediaplan/mbaNumber"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300

type Ctx = { params: Promise<{ mba_number: string }> }

/**
 * Load into plan from responses (campaign path phase D, Q316, switch
 * campaign_load_responses). Staff only.
 *   GET   the files in the campaign's 04. Media Responses (and one level of partner subfolders)
 *   POST  { itemId, publisherName? } reads that file with the existing schedule
 *         ingest and returns the review page to open. Nothing is saved to the
 *         plan: the review page loads lines into the form and a person saves.
 */
const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404 })

async function gate(request: NextRequest, ctx: Ctx): Promise<{ response: Response } | { mba: string; email: string | null }> {
  const mba = parseMbaNumber((await ctx.params).mba_number)
  if (!mba) return { response: invalidMbaNumberResponse() }
  const g = await requireAdmin(request)
  if ("response" in g) return { response: g.response as Response }
  if (!(await isFeatureOn("campaign_load_responses"))) return { response: notFound() }
  const email = g.session?.user?.email
  return { mba, email: typeof email === "string" ? email.trim().toLowerCase() || null : null }
}

export async function GET(request: NextRequest, ctx: Ctx) {
  const g = await gate(request, ctx)
  if ("response" in g) return g.response as NextResponse
  const out = await listResponseFiles(g.mba)
  if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status })
  return NextResponse.json({ folderUrl: out.folderUrl, files: out.files, notRead: out.notRead })
}

async function handlePOST(request: NextRequest, ctx: Ctx) {
  const g = await gate(request, ctx)
  if ("response" in g) return g.response as NextResponse
  const body = (await request.json().catch(() => null)) as { itemId?: unknown; publisherName?: unknown } | null
  const itemId = typeof body?.itemId === "string" ? body.itemId.trim() : ""
  if (!itemId || itemId.length > 200) return NextResponse.json({ error: "itemId is required." }, { status: 400 })
  const publisherName = typeof body?.publisherName === "string" ? body.publisherName.trim().slice(0, 200) || null : null
  try {
    const file = await readResponseFile(g.mba, itemId)
    if (!file.ok) return NextResponse.json({ error: file.error }, { status: file.status })
    const staged = await stageScheduleFile(file.bytes, file.name, { uploadedBy: g.email, mbaNumber: g.mba, publisherName })
    if (!staged.ok) return NextResponse.json({ error: staged.error }, { status: staged.status })
    return NextResponse.json({ stageId: staged.stageId, reviewPath: ingestParseReviewPath(staged.stageId, g.mba), summary: staged.summary })
  } catch (err) {
    console.error("[api/mediaplans/mba/[mba_number]/responses] POST", err)
    return NextResponse.json({ error: "Could not read that file into a review." }, { status: 500 })
  }
}

export const POST = withAdminAudit(handlePOST)
