import { NextRequest, NextResponse } from "next/server"
import { eq } from "drizzle-orm"
import { getDb, schema } from "@/db"
import { getCurrentUser } from "@/lib/auth/getCurrentUser"
import { billingScheduleAliasGhostRefusal } from "@/lib/billing/billingAliasGhostFinanceGuard"
import { readBillingOverridesForVersion } from "@/lib/data/readFinance"
import { readDeliveryFlags } from "@/lib/delivery/deliveryFlags.server"
import {
  BillingScheduleWriteError,
  patchBillingScheduleOnPostgres,
} from "@/lib/data/writeBillingSchedule"
import type { BillingOverrideRow } from "@/lib/finance/billingOverrides"
import type { FeeLoading, LineItemInput } from "@/lib/finance/campaignFinancials.types"
import { clearRelevantPlanVersionsCache } from "@/lib/finance/relevantPlanVersions"
import { recomputeAndValidateBillingScheduleOnSave } from "@/lib/finance/recomputeBillingScheduleOnSave"
import {
  extraFeesInput,
  extraFeesTotalCents,
  readExtraFees,
  scheduleExtraFeesCents,
} from "@/lib/mediaplan/extraFees"
import { diffBillingSchedules } from "@/lib/finance/scheduleDiff"
import { writeScheduleDiffEdits } from "@/lib/finance/writeFinanceAuditEdits"
import { requireFinanceAdmin } from "@/lib/requireRole"
import { withAdminAudit } from "@/lib/audit/adminAudit"
import { apiErrorResponse } from "@/lib/http/apiErrorResponse.server"

/**
 * PATCH /api/mediaplans/versions/[id]/billing-schedule
 * Postgres legacy_schedules + billing schedule_months (X3).
 *
 * B35 (MB-37): with `billing_ghost_row_finance_guard` on, a sent schedule
 * that holds an old line id and the current id of the same line, both with
 * money in one month, is refused (409 `BILLING_ALIAS_GHOST_ROWS`, naming each
 * line and month). Nothing is written. A schedule built here from the line
 * items is never checked: it holds current ids only. STACKfix (review M1):
 * also refused, an old-id row that still has money where the stored schedule
 * paired it and the sent schedule zeroed (or dropped) its current row.
 */
async function handlePATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const gate = await requireFinanceAdmin(request)
  if ("response" in gate) return gate.response

  try {
    const { id } = await params
    if (!id) {
      return NextResponse.json({ error: "Missing version id" }, { status: 400 })
    }
    const versionId = Number(id)
    if (!Number.isFinite(versionId) || versionId <= 0) {
      return NextResponse.json({ error: "Invalid version id" }, { status: 400 })
    }

    const body = await request.json().catch(() => null)
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Request body must be a JSON object" },
        { status: 400 }
      )
    }

    const db = getDb()
    const versionRows = await db
      .select()
      .from(schema.mediaPlanVersions)
      .where(eq(schema.mediaPlanVersions.id, versionId))
      .limit(1)
    const versionPg = versionRows[0]
    if (!versionPg) {
      return NextResponse.json({ error: "Media plan version not found" }, { status: 404 })
    }

    const legacy =
      versionPg.legacySchedules && typeof versionPg.legacySchedules === "object"
        ? (versionPg.legacySchedules as Record<string, unknown>)
        : {}
    const oldSchedule = legacy.billingSchedule ?? null
    const versionRow: Record<string, unknown> = {
      id: versionPg.id,
      mba_number: versionPg.mbaNumber,
      campaign_start_date: versionPg.campaignStartDate,
      campaign_end_date: versionPg.campaignEndDate,
      billingSchedule: legacy.billingSchedule ?? null,
      deliverySchedule: legacy.deliverySchedule ?? null,
    }

    const bodyRecord = body as Record<string, unknown>
    const clientSentSchedule = Object.prototype.hasOwnProperty.call(
      bodyRecord,
      "billingSchedule"
    )
    const clientBillingSchedule = clientSentSchedule
      ? bodyRecord.billingSchedule
      : undefined

    if (!clientSentSchedule) {
      const hasLineItems =
        Array.isArray(bodyRecord.lineItems) || Array.isArray(bodyRecord.financialLineItems)
      if (!hasLineItems) {
        return NextResponse.json(
          { error: "Request body must include billingSchedule (or lineItems to regenerate)" },
          { status: 400 }
        )
      }
    }

    if (clientSentSchedule && clientBillingSchedule != null) {
      const refusal = billingScheduleAliasGhostRefusal(clientBillingSchedule, versionPg.mbaNumber, oldSchedule)
      if (refusal) {
        console.warn("[billing-schedule-patch] refused: duplicate old-id billing rows", {
          versionId,
          mba: versionPg.mbaNumber,
          lines: refusal.body.lines.length,
          doubledTotal: refusal.body.doubledTotal,
        })
        return NextResponse.json(refusal.body, { status: refusal.status })
      }
    }

    let scheduleToPersist: unknown = clientBillingSchedule
    let deliveryToPersist: unknown | undefined
    let inputsHash: string | undefined

    const financialLineItems = (Array.isArray(bodyRecord.lineItems)
      ? bodyRecord.lineItems
      : Array.isArray(bodyRecord.financialLineItems)
        ? bodyRecord.financialLineItems
        : null) as LineItemInput[] | null
    const feeLoading = (bodyRecord.feeLoading ??
      bodyRecord.fee_loading ??
      null) as FeeLoading | null

    if (financialLineItems && financialLineItems.length > 0 && feeLoading) {
      const overrideRows = (await readBillingOverridesForVersion(
        versionId
      )) as BillingOverrideRow[]
      const startRaw = versionRow.campaign_start_date
      const endRaw = versionRow.campaign_end_date
      const recompute = recomputeAndValidateBillingScheduleOnSave({
        lineItems: financialLineItems,
        feeLoading,
        clientBillingSchedule: clientSentSchedule ? clientBillingSchedule : null,
        overrideRows,
        opts: {
          ...(startRaw ? { campaignStart: new Date(String(startRaw)) } : {}),
          ...(endRaw ? { campaignEnd: new Date(String(endRaw)) } : {}),
          oneNetMedia: (await readDeliveryFlags()).oneNetMedia,
          extraFees: extraFeesInput(
            readExtraFees(versionPg.extraFees),
            versionPg.campaignStartDate,
            versionPg.campaignEndDate
          ),
        },
      })
      if (!recompute.ok) {
        return NextResponse.json(recompute.body, { status: recompute.status })
      }
      scheduleToPersist = recompute.billingSchedule
      inputsHash = recompute.inputs_hash
      if (recompute.generatedFromServer) {
        deliveryToPersist = recompute.deliverySchedule
      }
    } else if (scheduleToPersist == null) {
      return NextResponse.json(
        {
          error:
            "billingSchedule cannot be null — omit with lineItems to regenerate, or send a schedule",
        },
        { status: 400 }
      )
    }

    // I-592: a sent schedule must still carry the version's extra fees, or
    // re-explode would drop their __service__fees rows. Nothing is written.
    if (inputsHash === undefined) {
      const wantCents = extraFeesTotalCents(readExtraFees(versionPg.extraFees))
      const gotCents = scheduleExtraFeesCents(scheduleToPersist)
      if (wantCents !== gotCents) {
        return NextResponse.json(
          {
            error:
              "This billing schedule is missing the plan's extra fees. Reload the plan and try again.",
            code: "EXTRA_FEES_MISSING",
          },
          { status: 409 }
        )
      }
    }

    const patched = await patchBillingScheduleOnPostgres({
      versionId,
      billingSchedule: scheduleToPersist,
      ...(deliveryToPersist != null ? { deliverySchedule: deliveryToPersist } : {}),
      inputsHash: inputsHash ?? null,
    })

    clearRelevantPlanVersionsCache()

    try {
      const user = await getCurrentUser(request)
      const changes = diffBillingSchedules(oldSchedule, scheduleToPersist)
      if (user && changes.length > 0) {
        const audit = await writeScheduleDiffEdits(changes, {
          editedBy: user.id,
          editedByName: user.name ?? user.email ?? String(user.id),
          recordType: "schedule_patch",
        })
        if (audit.succeeded < audit.attempted) {
          console.warn("[billing-schedule-patch] partial audit failure", audit)
        }
      } else if (!user) {
        console.error("[billing-schedule-patch] no user resolved; skipping audit")
      }
    } catch (auditError) {
      console.error("[billing-schedule-patch] audit step threw", {
        message: auditError instanceof Error ? auditError.message : String(auditError),
      })
    }

    return NextResponse.json({
      ok: true,
      data: {
        id: patched.versionId,
        mba_number: patched.mbaNumber,
        billingSchedule: patched.legacySchedules.billingSchedule,
        deliverySchedule: patched.legacySchedules.deliverySchedule,
      },
      ...(inputsHash ? { inputs_hash: inputsHash, rebill_needed: false } : {}),
    })
  } catch (error) {
    if (error instanceof BillingScheduleWriteError) {
      const status =
        error.code === "NOT_FOUND"
          ? 404
          : error.code === "VERSION_PUBLISHED_IMMUTABLE"
            ? 409
            : 400
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status }
      )
    }
    return apiErrorResponse(request, error, { action: "Patch billing schedule", saved: "unknown" })
  }
}

export const PATCH = withAdminAudit(handlePATCH)
