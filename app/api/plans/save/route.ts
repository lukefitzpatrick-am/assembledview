import { NextRequest, NextResponse, after } from "next/server"
import { eq, sql } from "drizzle-orm"

import { getDb, schema } from "@/db"
import { LINE_CHANNELS } from "@/db/schema"
import { checkClientMbaAccess } from "@/lib/auth/checkClientMbaAccess"
import { isFeatureOn } from "@/lib/features/server"
import { plansSaveBodySchema } from "@/lib/mediaplan/plansSaveBodySchema"
import { missingBurstDatesGateResult } from "@/lib/mediaplan/missingBurstDatesGate"
import {
  normaliseSaveLineDeliverables,
  zeroDeliverableWarnings,
} from "@/lib/mediaplan/deliverableBudget"
import { missingBuyTypeGateResult } from "@/lib/mediaplan/missingBuyTypeGate"
import { publisherGuardForSave } from "@/lib/mediaplan/publisherGuard.server"
import { normaliseSaveLinesFixedCostFrom } from "@/lib/mediaplan/fixedCostFrom"
import { fixedCostFromGateForSave } from "@/lib/mediaplan/fixedCostFrom.server"
import { stripEmptyLinesOnPublish } from "@/lib/mediaplan/stripEmptyLineItems"
import { SavePlanError, savePlanVersion } from "@/lib/data/savePlan"
import { completeStagedIngestAfterSave } from "@/lib/mediaplans/ingest/completeStagedIngestAfterSave"
import { ingestSourceRowRefsFromAttrs } from "@/lib/mediaplans/ingest/ingestSourceRowRefs"
import { campaignStatusForWrite } from "@/lib/mediaplan/campaignStatusGuard"
import { requireRole } from "@/lib/requireRole"
import { apiErrorBody, apiErrorResponse } from "@/lib/http/apiErrorResponse.server"
import {
  countVersionLines,
  deleteWorkingDraft,
  getWorkingDraft,
  resolvePublishedVersionId,
} from "@/lib/mediaplan/drafts/serverStore"
import {
  buildStaleBaseCompare,
  isStalePublishedTip,
} from "@/lib/mediaplan/drafts/pill"
import { shouldClearWorkingDraftAfterSave } from "@/lib/mediaplan/shouldClearWorkingDraftAfterSave"
import { createAdServingRateResolver } from "@/lib/billing/adServingRateResolver"
import {
  normalisePublishedByEmail,
  warnIfPublishMissingPublishedBy,
} from "@/lib/mediaplan/versionPublication"
import { withAdminAudit } from "@/lib/audit/adminAudit"

export const dynamic = "force-dynamic"
export const revalidate = 0
export const maxDuration = 60

/**
 * POST /api/plans/save — the only plan save: one Postgres transaction
 * (`savePlanVersion`). Create and edit call it once per save (B5). There is no
 * Xano mirror and no write-backend switch (B6).
 */
async function handlePOST(request: NextRequest) {
  const gate = await requireRole(request, ["admin"])
  if ("response" in gate) return gate.response

  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const parsed = plansSaveBodySchema.safeParse(raw)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.flatten() },
      { status: 400 }
    )
  }

  const body = parsed.data
  if (body.masterId === 0 && !body.validateOnly) {
    return NextResponse.json(
      { error: "Validation failed", issues: { formErrors: [], fieldErrors: { masterId: ["masterId must be positive"] } } },
      { status: 400 }
    )
  }
  // Every mode. Round the quantity the editor sent. Do not recompute from budget and rate.
  body.lineItems = normaliseSaveLineDeliverables(body.lineItems)
  const deliverableWarnings =
    body.mode === "publish" ? zeroDeliverableWarnings(body.lineItems) : []
  // Publish only. Draft and new_version keep every line. An all-empty plan is
  // left intact so the buy-type and burst-date gates still answer.
  const strippedPublish = stripEmptyLinesOnPublish(body.mode, body.lineItems)
  body.lineItems = strippedPublish.lineItems
  const removedIds = strippedPublish.removedIds
  const access = await checkClientMbaAccess(request, body.mbaNumber)
  if (!access.ok) return access.response

  // BT-1 — publish intent is body.mode === "publish" (shouldRejectMissingBuyTypeOnSave).
  // While plan_private_drafts is off, UI Save already sends mode: "publish"
  // (resolvePostgresSaveMode). Draft and new_version are not this gate.
  const buyTypeGate = missingBuyTypeGateResult(body.mode, body.lineItems)
  if (buyTypeGate.reject) {
    return NextResponse.json(buyTypeGate.body, { status: 422 })
  }

  // AV-D12 — same publish intent as the buy type gate. Draft and new_version pass.
  const burstDatesGate = missingBurstDatesGateResult(body.mode, body.lineItems)
  if (burstDatesGate.reject) {
    return NextResponse.json(burstDatesGate.body, { status: 422 })
  }

  // B19 Q4 publisher guard, publish only, behind the publisher_guard switch.
  // Blocks typed names not in Publishers and production lines with none;
  // media lines with no publisher only warn.
  const publisherGate = await publisherGuardForSave(body.mode, body.lineItems)
  if (publisherGate.reject) {
    return NextResponse.json(publisherGate.body, { status: 422 })
  }
  const publisherWarnings = publisherGate.warnings

  // B23 FC2 and FC7: with fixed_cost_from_date on, a fixed-cost line's date
  // must be a real date inside its flight (publish and new_version). Every
  // mode then keeps a date only on fixed-cost lines (FC8).
  const fixedCostFromGate = await fixedCostFromGateForSave(body.mode, body.lineItems)
  if (fixedCostFromGate.reject) {
    return NextResponse.json(fixedCostFromGate.body, { status: 422 })
  }
  body.lineItems = normaliseSaveLinesFixedCostFrom(body.lineItems)

  // C-318: create's first save asks before it writes the master. The body
  // passed every refusal above; nothing is written.
  if (body.validateOnly) {
    return NextResponse.json({ ok: true, validateOnly: true })
  }

  // SV-1 stale-base: another editor published during this session.
  // Compares tip-at-load to the current published pointer — not baseVersionId
  // (the version this cut is forked from). Create sends null → never 409.
  if (body.mode === "publish" || body.mode === "new_version") {
    const currentId = await resolvePublishedVersionId(body.masterId)
    if (
      isStalePublishedTip({
        mode: body.mode,
        tipVersionIdAtLoad: body.tipVersionIdAtLoad,
        currentPublishedVersionId: currentId,
      })
    ) {
      const tipNowId = currentId as number
      const tipAtLoadId = body.tipVersionIdAtLoad as number
      const [yours, tip] = await Promise.all([
        Promise.resolve(body.lineItems.length),
        countVersionLines(tipNowId),
      ])
      return NextResponse.json(
        {
          error: "Published tip moved since you started editing",
          code: "STALE_BASE_VERSION",
          compare: buildStaleBaseCompare({
            baseVersionId: tipAtLoadId,
            currentVersionId: tipNowId,
            yoursLineCount: yours,
            tipLineCount: tip,
          }),
        },
        { status: 409 }
      )
    }
  }

  // X9 safety net — masters are created PG-first via POST /api/mediaplans.
  // Log when this path still inserts (should be rare after X9).
  if (body.ensureMaster) {
    const db = getDb()
    const [existing] = await db
      .select({ id: schema.mediaPlanMasters.id })
      .from(schema.mediaPlanMasters)
      .where(eq(schema.mediaPlanMasters.id, body.masterId))
      .limit(1)
    if (!existing) {
      console.warn("[plans/save] ensureMaster safety-net insert firing", {
        masterId: body.masterId,
        mbaNumber: body.ensureMaster.mbaNumber,
      })
      try {
        const { resolveClientIdForMaster } = await import("@/lib/data/writeClients")
        const resolvedClientId = await resolveClientIdForMaster({
          clientId: body.ensureMaster.clientId ?? null,
          mpClientName: body.ensureMaster.mpClientName ?? null,
        })
        const { assertClientNotArchived } = await import("@/lib/clients/archive.server")
        await assertClientNotArchived(resolvedClientId)
        await db.insert(schema.mediaPlanMasters).values({
          id: body.masterId,
          mbaNumber: body.ensureMaster.mbaNumber,
          mpClientName: body.ensureMaster.mpClientName ?? null,
          campaignName: body.ensureMaster.campaignName ?? null,
          campaignStatus: campaignStatusForWrite(body.ensureMaster.campaignStatus),
          campaignStartDate: body.ensureMaster.campaignStartDate ?? null,
          campaignEndDate: body.ensureMaster.campaignEndDate ?? null,
          campaignBudgetCents: body.ensureMaster.campaignBudgetCents ?? null,
          clientId: resolvedClientId,
        })
      } catch (err) {
        // Q858-869: plain words and a reference, never the database's own text.
        const { status, body: failure } = await apiErrorBody(request, err, {
          action: "Create campaign for a new plan",
          user: (gate as { session?: { user?: { email?: unknown } } }).session?.user ?? null,
        })
        return NextResponse.json({ ...failure, code: "ENSURE_MASTER_FAILED", reason: failure.code }, { status })
      }
    }
  }

  // Misdiagnosis backstop: version-row id sent as masterId → name the mismatch.
  // Never silently remap to mbaNumber's master.
  {
    const db = getDb()
    const [byId] = await db
      .select({
        id: schema.mediaPlanMasters.id,
        mbaNumber: schema.mediaPlanMasters.mbaNumber,
      })
      .from(schema.mediaPlanMasters)
      .where(eq(schema.mediaPlanMasters.id, body.masterId))
      .limit(1)

    if (!byId) {
      const [byMba] = await db
        .select({ id: schema.mediaPlanMasters.id })
        .from(schema.mediaPlanMasters)
        .where(
          sql`lower(${schema.mediaPlanMasters.mbaNumber}) = ${body.mbaNumber.trim().toLowerCase()}`
        )
        .limit(1)
      if (byMba) {
        return NextResponse.json(
          {
            error: `masterId ${body.masterId} does not match mba ${body.mbaNumber} (master ${byMba.id})`,
            code: "MASTER_ID_MISMATCH",
          },
          { status: 422 }
        )
      }
    } else if (
      String(byId.mbaNumber ?? "")
        .trim()
        .toLowerCase() !== body.mbaNumber.trim().toLowerCase()
    ) {
      return NextResponse.json(
        {
          error: `masterId ${body.masterId} does not match mba ${body.mbaNumber} (master ${byId.id})`,
          code: "MASTER_ID_MISMATCH",
        },
        { status: 422 }
      )
    }
  }

  const adservRates = {
    video: body.adservvideo ?? 0,
    audio: body.adservaudio ?? 0,
    display: body.adservdisplay ?? 0,
    imp: body.adservimp ?? 0,
  }
  const getRateForMediaType = createAdServingRateResolver(adservRates)

  // VC Stage 1 — published_by is email-only. Auth0 sub is a weaker claim
  // (the 0018 CHECK would accept auth0|…; never write it). Missing email →
  // null; warnIfPublishMissingPublishedBy fires; publish still succeeds.
  const sessionUser = (gate as { session?: { user?: { email?: string; sub?: string } } })
    .session?.user
  const publishedByEmail = normalisePublishedByEmail(sessionUser?.email ?? null)
  warnIfPublishMissingPublishedBy(body.mode, publishedByEmail, {
    mbaNumber: body.mbaNumber,
  })

  const saveInput = {
    masterId: body.masterId,
    mbaNumber: body.mbaNumber,
    versionNumber: body.versionNumber,
    mode: body.mode,
    campaignName: body.campaignName,
    campaignStatus: body.campaignStatus,
    campaignStartDate: body.campaignStartDate,
    campaignEndDate: body.campaignEndDate,
    brand: body.brand,
    clientContact: body.clientContact,
    poNumber: body.poNumber,
    campaignBudgetCents: body.campaignBudgetCents,
    fixedFee: body.fixedFee,
    extraFees: body.extraFees,
    channelFlags: body.channelFlags,
    mediaPlanFile: body.mediaPlanFile,
    mbaPdfFile: body.mbaPdfFile,
    aaMediaPlanFile: body.aaMediaPlanFile,
    feeLoading: body.feeLoading,
    feeSnapshot: body.feeSnapshot,
    adservaudio: body.adservaudio,
    getRateForMediaType,
    selectedMonthYears: body.selectedMonthYears,
    mbaScope: body.mbaScope ?? null,
    clientBillingSchedulePreview: body.clientBillingSchedulePreview as
      | import("@/lib/billing/types").BillingMonth[]
      | null
      | undefined,
    billingOverrides: body.billingOverrides ?? null,
    publishedByEmail,
    baseVersionId: body.baseVersionId ?? null,
    billedMonthsChoice: body.billedMonthsChoice ?? null,
    lineItems: body.lineItems.map((l) => ({
      ...l,
      channel: l.channel as (typeof LINE_CHANNELS)[number],
      bursts: l.bursts ?? [],
    })),
  }

  // Once the version is saved, a later step failing means the save did land (Q859).
  let versionSaved = false
  try {
    const result = await savePlanVersion(saveInput)
    versionSaved = true

    // PC7 / Stage 2b: clear server working draft once tier 3 (save/publish) lands.
    // Flag off: every save clears. Flag on: only matching-base (the draft whose
    // base_version_id is the version just saved from). Stale-base rows stay.
    try {
      const g = gate as { session?: { user?: { email?: string; sub?: string } } }
      const uid = String(g.session?.user?.email || g.session?.user?.sub || "")
      if (uid) {
        const draft = await getWorkingDraft({
          masterId: body.masterId,
          userId: uid,
        })
        if (
          shouldClearWorkingDraftAfterSave({
            savePublishesImmediately: !(await isFeatureOn("plan_private_drafts")),
            draftBaseVersionId: draft?.baseVersionId,
            savedFromBaseVersionId: body.baseVersionId,
          })
        ) {
          await deleteWorkingDraft({ masterId: body.masterId, userId: uid })
        }
      }
    } catch (err) {
      console.warn("[PC7] clear working draft after save failed", err)
    }

    const ingestComplete = await completeStagedIngestAfterSave({
      ingestStageId: body.ingestStageId,
      mbaNumber: body.mbaNumber,
      masterId: body.masterId,
      acceptedVersionId: result.versionId,
      savedLineItems: body.lineItems.map((l) => ({
        lineItemId: l.lineItemId,
        channel: l.channel,
        ingestSourceRowRefs: ingestSourceRowRefsFromAttrs(l.attrs),
      })),
      uploadedBy: publishedByEmail,
    })

    // Followed campaigns (0139, Q135): after the response, never failing or slowing the save.
    const change = {
      mbaNumber: body.mbaNumber,
      versionNumber: result.versionNumber,
      published: result.published,
      actor: publishedByEmail,
    }
    try {
      after(async () => {
        try {
          const { notifyCampaignChange } = await import("@/lib/codex/campaignNotify")
          await notifyCampaignChange(change)
        } catch (err) {
          console.warn("[plans/save] campaign follow notice failed", err)
        }
        // Phase E (switch campaign_publish_files_to_teams): the published plan into 06 and 07.
        if (result.published && result.documents?.status !== "error") {
          try {
            const { filePublishedDocuments } = await import("@/lib/campaignPath/review.server")
            await filePublishedDocuments({ mba: body.mbaNumber, versionId: result.versionId, actor: publishedByEmail ?? "" })
          } catch (err) {
            console.warn("[plans/save] filing the published plan to Teams failed", err)
          }
        }
      })
    } catch (err) {
      // after() throws outside a request scope (direct handler calls in tests); the save stands.
      console.warn("[plans/save] campaign follow notice not scheduled", err)
    }

    return NextResponse.json({
      versionId: result.versionId,
      versionNumber: result.versionNumber,
      lineCount: result.lineCount,
      scheduleRowCount: result.scheduleRowCount,
      published: result.published,
      documents: result.documents,
      ...(removedIds.length > 0 ? { removedIds: strippedPublish.removedIds } : {}),
      ...(deliverableWarnings.length > 0 ? { deliverableWarnings } : {}),
      ...(publisherWarnings.length > 0 ? { publisherWarnings } : {}),
      ...(result.billingCorrection
        ? { billingCorrection: result.billingCorrection }
        : {}),
      ...(result.droppedBillingOverrides &&
      result.droppedBillingOverrides.length > 0
        ? { droppedBillingOverrides: result.droppedBillingOverrides }
        : {}),
      ...(ingestComplete.ingestStageRetained
        ? { ingestStageRetained: true }
        : {}),
      ...(ingestComplete.ingestPanelError
        ? { ingestPanelError: ingestComplete.ingestPanelError }
        : {}),
    })
  } catch (err) {
    if (err instanceof SavePlanError) {
      const status =
        err.code === "BOSS006_EMPTY_PUBLISH" ||
        err.code === "C1_FULL_SCOPE" ||
        err.code === "BILLING_OVERRIDE_SUM_VIOLATION" ||
        err.code === "VERSION_PUBLISHED_IMMUTABLE" ||
        err.code === "LINE_ITEM_ID_RETIRED" ||
        err.code === "TRUE_UP_LOCKED" ||
        err.code.startsWith("BILLED_MONTHS_")
          ? 409
          : err.code === "PUBLISH_VALIDATION_REFUSED"
            ? 422
          : err.code === "MASTER_NOT_FOUND"
            ? 404
            : err.code === "DUPLICATE_LINE_ITEM_ID" ||
                err.code === "VERSION_ALREADY_EXISTS" ||
                err.code === "MISSING_LINE_ITEM_ID" ||
                err.code === "UNIQUE_VIOLATION"
              ? 400
              : 500
      // LINE_ITEM_ID_RETIRED adds `retiredLineItemIds` and `lineIdFloors`;
      // the BILLED_MONTHS_ refusals add `billedMonths`.
      const details =
        err.details && typeof err.details === "object" ? err.details : {}
      return NextResponse.json(
        { ...details, error: err.message, code: err.code, lineItemId: err.lineItemId },
        { status }
      )
    }
    // Q858-869: plain words and a reference, never the SQL. The save is one transaction.
    return apiErrorResponse(request, err, {
      action: body.mode === "publish" ? "Publish plan" : "Save plan",
      saved: versionSaved ? "unknown" : "nothing",
      user: (gate as { session?: { user?: { email?: unknown } } }).session?.user ?? null,
    })
  }
}

export const POST = withAdminAudit(handlePOST)
