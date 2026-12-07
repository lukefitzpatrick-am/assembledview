import { NextResponse } from "next/server"

import { assertCronSecret } from "@/lib/auth/assertCronSecret"
import { sendHtmlEmail } from "@/lib/email/sendHtmlEmail"
import { isFeatureOn } from "@/lib/features/server"
import { isMelbourneCronHour } from "@/lib/cron/melbourneCrons"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { buildCodexDigestHtml } from "@/lib/codex/notificationsEmail"
import { runDailyNotifications } from "@/lib/codex/notificationsRepo"
import { runMondayBriefs } from "@/lib/codex/mondayBrief"
import { logJob } from "@/lib/log"
import { codexNotificationsRunLock } from "@/lib/cron/codexNotificationsRunLock"

export const dynamic = "force-dynamic"
export const maxDuration = 300
export const runtime = "nodejs"
export const preferredRegion = ["syd1"]

/**
 * Codex daily notifications (B41). vercel.json runs it at 21:30 and 22:30
 * UTC; only the run in the Melbourne 08:00 hour (08:30 in AEDT and AEST)
 * acts (`lib/cron/melbourneCrons`, S31). First the due tomorrow and overdue reminders, then one email digest
 * per person that already carries them (quiet hours and the per-person switch
 * respected; `runDailyNotifications`). On a Melbourne Monday with
 * codex_routines on (phase 4), the client briefs are written first
 * (`runMondayBriefs`), so they are in that morning's digest.
 * Auth: CRON_SECRET. Off (codex_notifications, which needs 0118): skipped, 200.
 * `?now=` (ISO) sets the clock for a local run.
 */
export async function GET(request: Request) {
  if (!assertCronSecret(request)) {
    return NextResponse.json({ error: "unauthorised", hint: "cron_secret_required" }, { status: 401 })
  }
  let now = new Date()
  const q = new URL(request.url).searchParams.get("now")
  if (q) {
    const parsed = new Date(q)
    if (!Number.isNaN(parsed.getTime())) now = parsed
  }
  try {
    if (!(await isFeatureOn("codex_notifications"))) return NextResponse.json({ status: "skipped", reason: "switch_off" })
    if (!isMelbourneCronHour("/api/cron/codex-notifications", now)) return NextResponse.json({ status: "skipped", reason: "not_melbourne_0800_hour" })
    const appBaseUrl = process.env.APP_BASE_URL ?? ""
    const asOf = getMelbourneTodayISO(now)
    // C-242: a manual run at the same time as the cron would send a second digest (and write the briefs twice).
    const run = await codexNotificationsRunLock().runExclusive(async () => {
      // A brief failure never stops the reminders and digest below.
      let briefs: Awaited<ReturnType<typeof runMondayBriefs>> | { error: string } | null = null
      if (await isFeatureOn("codex_routines")) {
        try {
          briefs = await runMondayBriefs(now)
        } catch (err) {
          console.error("[codex-notifications] briefs failed", err)
          briefs = { error: err instanceof Error ? err.message : String(err) }
        }
      }
      // Reminders then the digest, in one store call, so today's reminders are in today's email.
      const { reminders, digest } = await runDailyNotifications(
        now,
        ({ to, subject, html }) => sendHtmlEmail({ to, subject, html }),
        (d) => buildCodexDigestHtml(d, { appBaseUrl, asOf })
      )
      return { reminders, digest, briefs }
    })
    if (!run.acquired) return NextResponse.json({ status: "skipped", reason: "already_running" })
    const { reminders, digest, briefs } = run.value
    const body = { status: "ok", reminders, digest, ...(briefs ? { briefs } : {}) }
    logJob(JSON.stringify({ event: "codex_notifications", ...body }))
    return NextResponse.json(body)
  } catch (err) {
    console.error("[codex-notifications] fatal", err)
    return NextResponse.json({ status: "error", message: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}

export async function POST(request: Request) {
  return GET(request)
}
