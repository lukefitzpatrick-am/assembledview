import { NextResponse } from "next/server"

import { assertCronSecret } from "@/lib/auth/assertCronSecret"
import { getOpsEmailRecipients, sendHtmlEmail } from "@/lib/email/sendHtmlEmail"
import { buildPacingDigest } from "@/lib/ops/digest/buildPacingDigest"
import { followerDigestSubject, followerDigests } from "@/lib/ops/digest/followers"
import { listAllFollows } from "@/lib/campaignFollows/store.server"
import { isFeatureOn } from "@/lib/features/server"
import { runCloseUntouchedRelabelTasks } from "@/lib/pacing/relabel/autoClose"
import {
  buildPacingDigestEmailHtml,
  buildPacingDigestSubject,
} from "@/lib/ops/digest/email"
import { logJob } from "@/lib/log"

export const dynamic = "force-dynamic"
export const maxDuration = 300
export const runtime = "nodejs"
export const preferredRegion = ["syd1"]

/**
 * Q320 (switch pacing_digest_to_followers): after the ops email, one email per
 * follower listing only the campaigns they follow. A failed send is logged and
 * the rest still go; it never fails the cron (the ops email has gone).
 */
async function sendFollowerDigests(payload: Awaited<ReturnType<typeof buildPacingDigest>>) {
  if (!(await isFeatureOn("pacing_digest_to_followers"))) return null
  const follows = await listAllFollows()
  if (!follows) return { sent: 0, failed: 0 }
  let sent = 0
  let failed = 0
  for (const d of followerDigests(payload, follows)) {
    try {
      await sendHtmlEmail({ to: d.email, subject: followerDigestSubject(d.payload), html: buildPacingDigestEmailHtml(d.payload) })
      sent += 1
    } catch (err) {
      failed += 1
      console.error("[pacing-digest] follower email failed", err)
    }
  }
  return { sent, failed }
}

/** B34: one-line summary of the data checks for the job log (null when the switch is off). */
function dataChecksLog(payload: Awaited<ReturnType<typeof buildPacingDigest>>) {
  const checks = payload.dataChecks
  if (!checks) return null
  return {
    cm360Drift:
      checks.cm360Drift.status === "ok"
        ? { total: checks.cm360Drift.totalRows, outOfWindow: checks.cm360Drift.outOfWindowRows }
        : checks.cm360Drift.reason,
    labelMapDuplicateKeys:
      checks.labelMapDuplicates.status === "ok"
        ? checks.labelMapDuplicates.duplicateKeys
        : checks.labelMapDuplicates.reason,
  }
}

export async function GET(request: Request) {
  if (!assertCronSecret(request)) {
    return NextResponse.json(
      { error: "unauthorised", hint: "cron_secret_required" },
      { status: 401 },
    )
  }

  const startedAt = new Date()
  const handlerStarted = Date.now()
  try {
    const digestStarted = Date.now()
    const payload = await buildPacingDigest(startedAt)
    logJob(
      JSON.stringify({
        event: "pacing_digest_stage",
        stage: "build",
        ms: Date.now() - digestStarted,
        campaigns: payload.counts.total,
      }),
    )
    const closeStarted = Date.now()
    const closedRelabelTasks = await runCloseUntouchedRelabelTasks(startedAt)
    logJob(
      JSON.stringify({
        event: "pacing_digest_stage",
        stage: "relabel_close",
        ms: Date.now() - closeStarted,
        closedRelabelTasks,
      }),
    )
    const subject = buildPacingDigestSubject(payload)
    const html = buildPacingDigestEmailHtml(payload)
    const to = getOpsEmailRecipients()

    const emailStarted = Date.now()
    await sendHtmlEmail({ to, subject, html })
    logJob(
      JSON.stringify({
        event: "pacing_digest_stage",
        stage: "email",
        ms: Date.now() - emailStarted,
        handlerMs: Date.now() - handlerStarted,
      }),
    )

    const followers = await sendFollowerDigests(payload).catch((err: unknown) => {
      console.error("[pacing-digest] follower digests failed", err)
      return { sent: 0, failed: -1 }
    })

    logJob(
      JSON.stringify({
        event: "pacing_digest",
        asOfDate: payload.asOfDate,
        counts: payload.counts,
        subject,
        cacheNote: payload.cacheNote,
        closedRelabelTasks,
        relabelEvents: payload.relabels?.events.length ?? 0,
        dataChecks: dataChecksLog(payload),
        ...(followers ? { followers } : {}),
      }),
    )

    return NextResponse.json({
      status: "ok",
      subject,
      recipients: to,
      ...(followers ? { followers } : {}),
      counts: payload.counts,
      closedRelabelTasks,
      relabelEvents: payload.relabels?.events.length ?? 0,
      atRiskSample: payload.atRisk.slice(0, 10),
    })
  } catch (err) {
    console.error("[pacing-digest] fatal", err)
    return NextResponse.json(
      {
        status: "error",
        message: err instanceof Error ? err.message : String(err),
      },
      { status: 500 },
    )
  }
}
