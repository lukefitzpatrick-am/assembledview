import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { archiveApproval, bookingWarning, draftPublishNote, readReview, savePublishNote } from "@/lib/campaignPath/review.server"
import { checkAdCopyRateLimit } from "@/lib/creative/adCopy/rateLimit"
import { normaliseEmail } from "@/lib/email/address"
import { isFeatureOn } from "@/lib/features/server"
import { invalidMbaNumberResponse, parseMbaNumber } from "@/lib/mediaplan/mbaNumber"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

type Ctx = { params: Promise<{ mba_number: string }> }

/**
 * The review step (campaign path phase E). Staff only: clients never see
 * notes, approvals or the warning.
 *   GET   (?part=warning | review) published versions with their notes (plan_publish_note), approvals
 *         (campaign_approval_upload) and the booking warning (campaign_booking_warning)
 *   POST  { action: "draft_note", versionNumber }               AVA drafts (saves nothing)
 *         { action: "save_note", versionNumber, note, avaDrafted } empty note = not needed
 *         { action: "archive_approval", id }                    the file stays in Teams
 * Each part is 404 while its switch is off.
 */
const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404 })

async function gate(request: NextRequest, ctx: Ctx) {
  const mba = parseMbaNumber((await ctx.params).mba_number)
  if (!mba) return { response: invalidMbaNumberResponse() as Response }
  const g = await requireAdmin(request)
  if ("response" in g) return { response: g.response as Response }
  const [note, approval, warning] = await Promise.all([
    isFeatureOn("plan_publish_note"),
    isFeatureOn("campaign_approval_upload"),
    isFeatureOn("campaign_booking_warning"),
  ])
  if (!note && !approval && !warning) return { response: notFound() as Response }
  const login = g.session?.user?.email
  return { mba, email: normaliseEmail(typeof login === "string" ? login : ""), on: { note, approval, warning } }
}

export async function GET(request: NextRequest, ctx: Ctx) {
  const g = await gate(request, ctx)
  if ("response" in g) return g.response as NextResponse
  try {
    // ?part=warning (the banner) skips the notes and approvals; ?part=review (the dialog) skips the folder read.
    const part = new URL(request.url).searchParams.get("part")
    const review = part !== "warning" && (g.on.note || g.on.approval) ? await readReview(g.mba) : null
    let warning: string | null = null
    if (g.on.warning && part !== "review") {
      try {
        warning = await bookingWarning(g.mba)
      } catch (err) {
        console.warn("[api/mediaplans/mba/[mba_number]/review] booking warning read failed", err)
      }
    }
    return NextResponse.json({
      on: g.on,
      published: review?.published.map((p) => (g.on.note ? p : { ...p, note: null, noteBy: null, avaDrafted: false })) ?? [],
      approvals: g.on.approval ? (review?.approvals ?? []) : [],
      warning,
    })
  } catch (err) {
    console.error("[api/mediaplans/mba/[mba_number]/review] GET", err)
    return NextResponse.json({ error: "Could not load the review step." }, { status: 500 })
  }
}

async function handlePOST(request: NextRequest, ctx: Ctx) {
  const g = await gate(request, ctx)
  if ("response" in g) return g.response as NextResponse
  if (!g.email) return NextResponse.json({ error: "Your sign-in has no email. Sign in again." }, { status: 401 })
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const action = body?.action
  const versionNumber = Number(body?.versionNumber)
  const needsVersion = action === "draft_note" || action === "save_note"
  if (needsVersion && !(Number.isInteger(versionNumber) && versionNumber > 0)) {
    return NextResponse.json({ error: "versionNumber is required." }, { status: 400 })
  }
  try {
    if (action === "draft_note") {
      if (!g.on.note) return notFound()
      if (!checkAdCopyRateLimit(`publish-note:${g.email}`).ok) {
        return NextResponse.json({ error: "Too many drafts in a row. Wait a minute." }, { status: 429 })
      }
      const out = await draftPublishNote(g.mba, versionNumber)
      return out.ok ? NextResponse.json({ note: out.note, ava: out.ava }) : NextResponse.json({ error: out.error }, { status: out.status })
    }
    if (action === "save_note") {
      if (!g.on.note) return notFound()
      const out = await savePublishNote(g.mba, versionNumber, body?.note, body?.avaDrafted === true, g.email)
      return out.ok ? NextResponse.json({ note: out.note }) : NextResponse.json({ error: out.error }, { status: out.status })
    }
    if (action === "archive_approval") {
      if (!g.on.approval) return notFound()
      const id = Number(body?.id)
      if (!(Number.isInteger(id) && id > 0)) return NextResponse.json({ error: "id is required." }, { status: 400 })
      const out = await archiveApproval(g.mba, id, g.email)
      return out.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: out.error }, { status: out.status })
    }
    return NextResponse.json({ error: "Unknown action." }, { status: 400 })
  } catch (err) {
    console.error("[api/mediaplans/mba/[mba_number]/review] POST", err)
    return NextResponse.json({ error: "Could not save that." }, { status: 500 })
  }
}

export const POST = withAdminAudit(handlePOST)
