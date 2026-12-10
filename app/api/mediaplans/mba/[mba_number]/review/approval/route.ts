import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { APPROVAL_MAX_BYTES } from "@/lib/campaignPath/review"
import { uploadApproval } from "@/lib/campaignPath/review.server"
import { melbourneParts } from "@/lib/dates/melbourne"
import { normaliseEmail } from "@/lib/email/address"
import { isFeatureOn } from "@/lib/features/server"
import { invalidMbaNumberResponse, parseMbaNumber } from "@/lib/mediaplan/mbaNumber"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 120

type Ctx = { params: Promise<{ mba_number: string }> }

/**
 * POST multipart { file (at most 4 MB), versionNumber, approvedOn (YYYY-MM-DD, not after today) }:
 * the client approval for a published version, saved as a new file in the
 * campaign's 07. MBA & PO (Q305, switch campaign_approval_upload). Staff only.
 * Never changes the campaign status.
 */
async function handlePOST(request: NextRequest, ctx: Ctx) {
  const g = await requireAdmin(request)
  if ("response" in g) return g.response as NextResponse
  const mba = parseMbaNumber((await ctx.params).mba_number)
  if (!mba) return invalidMbaNumberResponse()
  if (!(await isFeatureOn("campaign_approval_upload"))) return NextResponse.json({ error: "Not found" }, { status: 404 })
  const login = g.session?.user?.email
  const email = normaliseEmail(typeof login === "string" ? login : "")
  if (!email) return NextResponse.json({ error: "Your sign-in has no email. Sign in again." }, { status: 401 })

  const length = Number(request.headers.get("content-length") ?? 0)
  if (length > APPROVAL_MAX_BYTES + 64 * 1024) return NextResponse.json({ error: "The file is over 4 MB. Save a smaller PDF, or put it in 07 by hand." }, { status: 413 })
  const form = await request.formData().catch(() => null)
  const file = form?.get("file")
  const versionNumber = Number(form?.get("versionNumber"))
  const approvedOn = String(form?.get("approvedOn") ?? "")
  if (!(file instanceof File)) return NextResponse.json({ error: "Pick the approval file." }, { status: 400 })
  if (file.size > APPROVAL_MAX_BYTES) return NextResponse.json({ error: "The file is over 4 MB. Save a smaller PDF, or put it in 07 by hand." }, { status: 413 })
  if (!(Number.isInteger(versionNumber) && versionNumber > 0)) return NextResponse.json({ error: "Pick the version approved." }, { status: 400 })
  const today = melbourneParts(new Date()).ymd
  if (!/^\d{4}-\d{2}-\d{2}$/.test(approvedOn) || Number.isNaN(Date.parse(approvedOn)) || approvedOn > today) {
    return NextResponse.json({ error: "The approval date must be a real date, today or earlier." }, { status: 400 })
  }
  try {
    const out = await uploadApproval({ mba, versionNumber, approvedOn, name: file.name, bytes: new Uint8Array(await file.arrayBuffer()), by: email })
    return out.ok ? NextResponse.json({ fileName: out.fileName, webUrl: out.webUrl }) : NextResponse.json({ error: out.error }, { status: out.status })
  } catch (err) {
    console.error("[api/mediaplans/mba/[mba_number]/review/approval] POST", err)
    return NextResponse.json({ error: "Could not save the approval." }, { status: 500 })
  }
}

export const POST = withAdminAudit(handlePOST)
