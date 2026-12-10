/**
 * One publisher schedule file to a staged review (no plan writes): the body of
 * the Hub upload (POST /api/admin/ingest/review), shared with Load into plan
 * from the campaign's 04 folder (phase D). A PDF is read by Claude into a
 * workbook first, only with ava_plan_drafts on.
 */
import "server-only"

import { isFeatureOn } from "@/lib/features/server"
import { createAnthropicLineAuditClient } from "@/lib/mediaplans/ingest/lineAudit.server"
import { listPublisherProfiles } from "@/lib/mediaplans/ingest/loadPublisherProfiles.server"
import { isPdfUpload, PDF_SCHEDULE_MAX_BYTES, pdfWorkbookFileName } from "@/lib/mediaplans/ingest/pdfSchedule"
import { stageIngestReviewFromBuffer } from "@/lib/mediaplans/ingest/stageIngestReview"

type Staged = Awaited<ReturnType<typeof stageIngestReviewFromBuffer>>

export async function stageScheduleFile(
  bytes: Buffer,
  fileName: string,
  args: { uploadedBy: string | null; mbaNumber: string | null; publisherName: string | null },
): Promise<({ ok: true } & Staged) | { ok: false; status: number; error: string }> {
  let buf = bytes
  let name = fileName
  // R7/4.x: a PDF (text or scanned) is read by Claude into a workbook, then staged like any .xlsx.
  if (isPdfUpload(fileName, buf.subarray(0, 1024))) {
    if (!(await isFeatureOn("ava_plan_drafts"))) return { ok: false, status: 415, error: "PDF schedules aren't turned on yet. Upload the .xlsx." }
    if (buf.length > PDF_SCHEDULE_MAX_BYTES) return { ok: false, status: 413, error: "That PDF is over 4 MB. Split it into smaller files." }
    const { pdfScheduleToXlsx } = await import("@/lib/mediaplans/ingest/pdfSchedule.server")
    try {
      buf = await pdfScheduleToXlsx(buf)
    } catch (e) {
      return { ok: false, status: 422, error: e instanceof Error ? e.message : "I couldn't read that PDF." }
    }
    name = pdfWorkbookFileName(fileName)
  }
  const { profiles } = await listPublisherProfiles()
  const auditOff = process.env.INGEST_AUDIT === "off"
  const staged = await stageIngestReviewFromBuffer(buf, {
    fileName: name,
    uploadedBy: args.uploadedBy,
    profiles,
    pinnedPublisherName: args.publisherName,
    mbaNumber: args.mbaNumber,
    lineAuditClient: auditOff ? null : createAnthropicLineAuditClient(),
  })
  return { ok: true, ...staged }
}
