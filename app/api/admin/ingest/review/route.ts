import { NextRequest, NextResponse } from "next/server"
import { requireAdmin } from "@/lib/requireRole"
import { listPublisherProfiles } from "@/lib/mediaplans/ingest/loadPublisherProfiles.server"
import { stageIngestReviewFromBuffer } from "@/lib/mediaplans/ingest/stageIngestReview"
import { createAnthropicLineAuditClient } from "@/lib/mediaplans/ingest/lineAudit.server"
import { isPdfUpload, PDF_SCHEDULE_MAX_BYTES, pdfWorkbookFileName } from "@/lib/mediaplans/ingest/pdfSchedule"
import { isFeatureOn } from "@/lib/features/server"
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
    let buf: Buffer = Buffer.from(await file.arrayBuffer())
    let fileName = file.name
    // R7/4.x: a PDF (text or scanned) is read by Claude into a workbook, then staged like any .xlsx.
    if (isPdfUpload(file.name, buf.subarray(0, 1024))) {
      if (!(await isFeatureOn("ava_plan_drafts"))) {
        return NextResponse.json({ error: "PDF schedules aren't turned on yet. Upload the .xlsx." }, { status: 415 })
      }
      if (buf.length > PDF_SCHEDULE_MAX_BYTES) {
        return NextResponse.json({ error: "That PDF is over 4 MB. Split it into smaller files." }, { status: 413 })
      }
      const { pdfScheduleToXlsx } = await import("@/lib/mediaplans/ingest/pdfSchedule.server")
      try {
        buf = await pdfScheduleToXlsx(buf)
      } catch (e) {
        return NextResponse.json({ error: e instanceof Error ? e.message : "I couldn't read that PDF." }, { status: 422 })
      }
      fileName = pdfWorkbookFileName(file.name)
    }
    const { profiles } = await listPublisherProfiles()
    const pinnedPublisherName =
      String(form.get("publisherName") ?? "").trim() || null
    const uploadedBy =
      typeof auth.session?.user?.email === "string"
        ? auth.session.user.email.trim().toLowerCase()
        : null
    const auditOff = process.env.INGEST_AUDIT === "off"
    const mbaNumber = String(form.get("mbaNumber") ?? "").trim() || null
    const { review, stageId, summary } = await stageIngestReviewFromBuffer(buf, {
      fileName,
      uploadedBy,
      profiles,
      pinnedPublisherName,
      mbaNumber,
      lineAuditClient: auditOff ? null : createAnthropicLineAuditClient(),
    })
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
