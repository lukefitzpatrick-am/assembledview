import {
  applySessionExpiredToSaveItems,
  isUnauthorizedStatus,
  SESSION_EXPIRED_SAVE_MESSAGE,
  SESSION_EXPIRED_TITLE,
  type SaveStatusLike,
} from "@/lib/auth/writeSessionExpiry"
import { applyPublishDocumentsStep, skipUnrunPostgresSaveSteps, type SaveDocStepStatus } from "@/lib/docs/saveDocSteps"
import type { PlansSaveResponse } from "@/lib/mediaplan/buildPostgresSavePayload"
import { MASTER_ID_MISMATCH, masterIdMismatchMessage } from "@/lib/mediaplan/createHeldMaster"
import { formatMissingBurstDatesMessage, MISSING_BURST_DATES } from "@/lib/mediaplan/missingBurstDatesGate"
import { formatMissingBuyTypeMessage, MISSING_BUY_TYPE } from "@/lib/mediaplan/missingBuyTypeGate"
import { PUBLISHER_NOT_IN_PUBLISHERS, type PublisherGuardFinding } from "@/lib/mediaplan/publisherGuard"
import { publisherGuardBlockedToast, publisherWarningsToast } from "@/lib/mediaplan/publisherGuardClient"
import { PUBLISH_VALIDATION_REFUSED } from "@/lib/mediaplan/publishValidation"
import { catchPlanDraftAction } from "@/lib/mediaplan/planWizardSaveBar"
import { emptyLinesRemovedNotice } from "@/lib/mediaplan/stripEmptyLineItems"
import { PLAN_CHANNEL_KEYS, type PlanChannelKey, type PlanChannelRecord } from "./planChannels"
import { publishCheckFromRefusal, publishRefusedToast, type PlanPublishCheck } from "./publishValidation"
import { apiFailureToast } from "@/components/ui/apiFailureToast"
import { failureText } from "@/lib/http/readApiError"

/**
 * The steps both plan pages run on the `POST /api/plans/save` answer (S3
 * batch 6): every refusal's status line, toast and issue marks, and the
 * notices after a save. The save itself stays in each page.
 */

const SAVE_STEP = "Save plan (transactional)"

type UpdateSaveStatus = (name: string, status: SaveDocStepStatus, error?: string) => void
type Toast = (t: { title: string; description?: string; variant?: "destructive" }) => void

/** How a refused save ended: the page throws or stops on a lapsed session, and stops on the rest. */
export type PlanSaveRefusal = "session_expired" | "failed"

export function handlePlanSaveRefusal<T extends SaveStatusLike>(
  result: { status: number; data: PlansSaveResponse },
  ctx: {
    mode: "create" | "edit"
    updateSaveStatus: UpdateSaveStatus
    setSaveStatus: (update: (prev: T[]) => T[]) => void
    toast: Toast
    setStaleCompare: (compare: NonNullable<PlansSaveResponse["compare"]>) => void
    setMissingBuyTypeLineIds: (ids: string[]) => void
    setMissingBurstDateLineIds: (ids: string[]) => void
    setPublisherGuardBlocked: (issues: PublisherGuardFinding[]) => void
    setPublishCheck: (check: PlanPublishCheck) => void
  }
): PlanSaveRefusal {
  const { data } = result
  const { updateSaveStatus, toast } = ctx
  skipUnrunPostgresSaveSteps(updateSaveStatus)
  if (isUnauthorizedStatus(result.status)) {
    ctx.setSaveStatus((prev) => applySessionExpiredToSaveItems(prev, SAVE_STEP))
    toast({ variant: "destructive", title: SESSION_EXPIRED_TITLE, description: SESSION_EXPIRED_SAVE_MESSAGE })
    return "session_expired"
  }
  if (data.code === "STALE_BASE_VERSION" && data.compare) {
    ctx.setStaleCompare(data.compare)
    updateSaveStatus(SAVE_STEP, "error", "Someone published a new version — compare and re-apply")
    toast({
      variant: "destructive",
      title: "Someone published this plan while you were editing",
      description: "Your draft is kept. Compare the two, then re-apply what you need.",
    })
    return "failed"
  }
  if (data.code === MISSING_BUY_TYPE) {
    const ids = data.lineItemIds ?? []
    ctx.setMissingBuyTypeLineIds(ids)
    const human = formatMissingBuyTypeMessage(ids)
    updateSaveStatus(SAVE_STEP, "error", human)
    toast({ variant: "destructive", title: "Buy type required", description: human })
    return "failed"
  }
  if (data.code === MISSING_BURST_DATES) {
    const ids = data.lineItemIds ?? []
    ctx.setMissingBurstDateLineIds(ids)
    const human = formatMissingBurstDatesMessage(ids)
    updateSaveStatus(SAVE_STEP, "error", human)
    toast({ variant: "destructive", title: "Burst dates required", description: human })
    return "failed"
  }
  if (data.code === PUBLISHER_NOT_IN_PUBLISHERS) {
    const issues = data.publisherIssues ?? []
    ctx.setPublisherGuardBlocked(issues)
    const human = data.error || publisherGuardBlockedToast(issues).description
    updateSaveStatus(SAVE_STEP, "error", human)
    toast({ variant: "destructive", title: publisherGuardBlockedToast(issues).title, description: human })
    return "failed"
  }
  if (data.code === PUBLISH_VALIDATION_REFUSED) {
    ctx.setPublishCheck(publishCheckFromRefusal(data.publishProblems))
    updateSaveStatus(SAVE_STEP, "error", publishRefusedToast(data).description)
    toast({ variant: "destructive", ...publishRefusedToast(data) })
    return "failed"
  }
  const human =
    data.code === MASTER_ID_MISMATCH
      ? masterIdMismatchMessage(ctx.mode)
      : data.code === "BOSS006_EMPTY_PUBLISH"
        ? "Cannot publish version with 0 line items (BOSS006)"
        : data.code === "DUPLICATE_LINE_ITEM_ID"
          ? `Duplicate line_item_id rejected: ${data.lineItemId ?? "(unknown)"}`
          : data.code === "VERSION_ALREADY_EXISTS"
            ? data.error || "That version number already exists"
            : data.code === "MISSING_CAMPAIGN_STATUS"
              ? "Campaign status is required on publish"
              : data.code === "BILLING_OVERRIDE_SUM_VIOLATION"
                ? data.error || "Manual billing months do not sum to the line total"
                : data.code === "UNIQUE_VIOLATION"
                  ? data.error || "Unique constraint violated on save"
                  : data.error || "The plan wasn't saved. Try again. Nothing was saved."
  // Q858-869: the reference goes with the words, so it can be found on Admin > Errors.
  const failure = { message: human, ref: data.ref, detail: data.detail }
  updateSaveStatus(SAVE_STEP, "error", failureText(failure))
  toast(apiFailureToast("Couldn't save the plan", failure))
  return "failed"
}

/** The first notices after a save: the step lines, a document failure, rate checks and publisher warnings. */
export function announcePlanSaved(
  data: PlansSaveResponse,
  ctx: { updateSaveStatus: UpdateSaveStatus; toast: Toast; setPublisherGuardWarnings: (w: PublisherGuardFinding[]) => void }
): void {
  const { updateSaveStatus, toast } = ctx
  updateSaveStatus(SAVE_STEP, "success")
  applyPublishDocumentsStep(updateSaveStatus, data.documents)
  if (data.documents?.status === "error") {
    toast({
      variant: "destructive",
      title: "Plan saved without documents",
      description: data.documents.error || "Document generation failed",
    })
  }
  for (const warning of data.deliverableWarnings ?? []) {
    toast({ title: "Check the rate", description: warning.message })
  }
  const warnings = data.publisherWarnings ?? []
  ctx.setPublisherGuardWarnings(warnings)
  const warningToast = publisherWarningsToast(warnings)
  if (warningToast) toast(warningToast)
}

/** The empty line cleanup's key per channel (Social keeps its old key). */
const REMOVED_LINE_KEY: Partial<Record<PlanChannelKey, string>> = { socialMedia: "social" }

/** Every channel's media lines for `removedEmptyLineUpdates`, by the cleanup's key. */
export function removedLineChannels<T>(channels: PlanChannelRecord<{ mediaLineItems: readonly T[] }>) {
  return PLAN_CHANNEL_KEYS.map((key) => ({
    key: REMOVED_LINE_KEY[key] ?? key,
    lines: channels[key].mediaLineItems,
    ...(key === "production" ? { channel: "production" } : {}),
  }))
}

/** The cleanup key back to the billing key. */
export function billingKeyForRemovedLineKey(key: string): PlanChannelKey | undefined {
  if (key === "social") return "socialMedia"
  return (PLAN_CHANNEL_KEYS as readonly string[]).includes(key) ? (key as PlanChannelKey) : undefined
}

/** The last notices after a save: removed empty lines, a retained ingest stage, a panel failure, and the draft cleared. */
export function finishPlanSaveNotices(
  data: PlansSaveResponse,
  removedCount: number,
  ctx: { toast: Toast; clearIngestStage: () => void; clearDraftAfterPublish: () => Promise<unknown> }
): void {
  const { toast } = ctx
  if (removedCount > 0) toast({ title: emptyLinesRemovedNotice(removedCount) })
  if (data.ingestStageRetained) ctx.clearIngestStage()
  if (data.ingestPanelError) {
    toast({ variant: "destructive", title: "Plan saved without panels", description: data.ingestPanelError })
  }
  catchPlanDraftAction(ctx.clearDraftAfterPublish(), toast)
}
