/**
 * Q759: a staged file with several paid campaign tabs is re-read from its
 * stored source file with the one tab the person picked. Shared by the
 * pick-tab route and AVA's tab card. Keeps the AVA chat answers.
 */
import "server-only"

import type { IngestReviewPackage } from "@/lib/mediaplans/ingest/buildIngestReview"
import { lookupIngestStage, patchIngestStageReview } from "@/lib/mediaplans/ingest/ingestStageStore.server"
import { reparseStagedIngestFromSourceFile } from "@/lib/mediaplans/ingest/ingestSourceFile"
import { createAnthropicLineAuditClient } from "@/lib/mediaplans/ingest/lineAudit.server"
import { listPublisherProfiles } from "@/lib/mediaplans/ingest/loadPublisherProfiles.server"

export async function pickStagedIngestTab(
  stageId: string,
  sheetName: string,
): Promise<{ ok: true; review: IngestReviewPackage } | { ok: false; status: number; error: string; code?: string }> {
  const looked = await lookupIngestStage(stageId)
  if (!looked.ok) return { ok: false, status: 404, error: "Staged ingest not found" }
  const tab = (looked.staged.review.campaign_tabs ?? []).find((t) => t.sheet_name.trim() === sheetName.trim())
  if (!tab) return { ok: false, status: 400, error: `"${sheetName}" is not a campaign tab in this file.` }
  const { profiles } = await listPublisherProfiles()
  const auditOff = process.env.INGEST_AUDIT === "off"
  const reparsed = await reparseStagedIngestFromSourceFile({
    stageId,
    profiles,
    pinnedPublisherName: looked.staged.review.detected_publisher,
    pinnedSheetName: tab.sheet_name,
    lineAuditClient: auditOff ? null : createAnthropicLineAuditClient(),
  })
  if (!reparsed.ok) return reparsed
  const review = { ...reparsed.review, ava_chat: looked.staged.review.ava_chat }
  await patchIngestStageReview(stageId, review)
  return { ok: true, review }
}
