import { NextRequest, NextResponse } from "next/server"
import { requireAdmin } from "@/lib/requireRole"
import { stageScheduleFile } from "@/lib/mediaplans/ingest/stageScheduleFile.server"
import { withAdminAudit } from "@/lib/audit/adminAudit"

export const runtime = "nodejs"
export const maxDuration = 300

/** Upload a publisher schedule → staged review package (no plan writes). */
async function handlePOST(request: NextRequest) {
  const auth = await requireAdmin(request)
  if ("response" in auth) {
    return auth.response
  }

  try {
    const form = await request.formData()
    const file = form.get("file")
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "file required" }, { status: 400 })
    }
    const uploadedBy =
      typeof auth.session?.user?.email === "string"
        ? auth.session.user.email.trim().toLowerCase()
        : null
    const out = await stageScheduleFile(Buffer.from(await file.arrayBuffer()), file.name, {
      uploadedBy,
      mbaNumber: String(form.get("mbaNumber") ?? "").trim() || null,
      publisherName: String(form.get("publisherName") ?? "").trim() || null,
    })
    if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status })
    const { review, stageId, summary } = out
    return NextResponse.json({ review, stageId, summary })
  } catch (e) {
    console.error("[admin/ingest/review]", e)
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Review failed" },
      { status: 500 },
    )
  }
}

export const POST = withAdminAudit(handlePOST)
