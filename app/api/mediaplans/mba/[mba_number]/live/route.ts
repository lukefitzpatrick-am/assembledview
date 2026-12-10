import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { MONTH_END_ITEMS, type MonthEndItem } from "@/lib/campaignPath/live"
import { addOptimisation, archiveOptimisation, pacingFlagsFor, readMonthEnd, readOptimisations, setMonthEndMark } from "@/lib/campaignPath/live.server"
import { melbourneParts } from "@/lib/dates/melbourne"
import { normaliseEmail } from "@/lib/email/address"
import { isFeatureOn } from "@/lib/features/server"
import { invalidMbaNumberResponse, parseMbaNumber } from "@/lib/mediaplan/mbaNumber"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

type Ctx = { params: Promise<{ mba_number: string }> }

/**
 * The live loop (campaign path phase F, step 6). Staff only: clients never see
 * the flags, the log or the month-end card.
 *   GET   ?part=pacing     the digest's flags for this campaign (pacing_digest_to_followers)
 *         ?part=log        the optimisation log and the published plan's lines (campaign_optimisation_log)
 *         ?part=month-end  the month-end cards (campaign_month_end_card)
 *   POST  { action: "log", loggedOn, lineItemId?, change, why }
 *         { action: "archive_log", id }                         kept, never deleted
 *         { action: "month_mark", month, item, on }             a view only; billing never reads it
 * Each part is 404 while its switch is off.
 */
const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404 })
const SWITCH = { pacing: "pacing_digest_to_followers", log: "campaign_optimisation_log", "month-end": "campaign_month_end_card" } as const
type Part = keyof typeof SWITCH

async function gate(request: NextRequest, ctx: Ctx, part: Part) {
  const mba = parseMbaNumber((await ctx.params).mba_number)
  if (!mba) return { response: invalidMbaNumberResponse() as Response }
  const g = await requireAdmin(request)
  if ("response" in g) return { response: g.response as Response }
  if (!(await isFeatureOn(SWITCH[part]))) return { response: notFound() as Response }
  const login = g.session?.user?.email
  return { mba, email: normaliseEmail(typeof login === "string" ? login : "") }
}

export async function GET(request: NextRequest, ctx: Ctx) {
  const part = new URL(request.url).searchParams.get("part") as Part
  if (!Object.hasOwn(SWITCH, part ?? "")) return NextResponse.json({ error: "part must be pacing, log or month-end." }, { status: 400 })
  const g = await gate(request, ctx, part)
  if ("response" in g) return g.response as NextResponse
  try {
    const today = melbourneParts(new Date()).ymd
    if (part === "pacing") return NextResponse.json({ pacing: await pacingFlagsFor([g.mba]) })
    const out = part === "log" ? await readOptimisations(g.mba) : await readMonthEnd(g.mba, today)
    return out ? NextResponse.json(out) : notFound()
  } catch (err) {
    console.error("[api/mediaplans/mba/[mba_number]/live] GET", err)
    return NextResponse.json({ error: "Could not load this." }, { status: 500 })
  }
}

async function handlePOST(request: NextRequest, ctx: Ctx) {
  const mba = parseMbaNumber((await ctx.params).mba_number)
  if (!mba) return invalidMbaNumberResponse() as NextResponse
  const admin = await requireAdmin(request)
  if ("response" in admin) return admin.response as NextResponse
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const action = body?.action
  const part: Part | null = action === "log" || action === "archive_log" ? "log" : action === "month_mark" ? "month-end" : null
  if (!part) return NextResponse.json({ error: "Unknown action." }, { status: 400 })
  if (!(await isFeatureOn(SWITCH[part]))) return notFound()
  const login = admin.session?.user?.email
  const email = normaliseEmail(typeof login === "string" ? login : "")
  if (!email) return NextResponse.json({ error: "Your sign-in has no email. Sign in again." }, { status: 401 })
  const g = { mba, email }
  const today = melbourneParts(new Date()).ymd
  try {
    let out: { ok: true } | { ok: false; status: number; error: string }
    if (action === "log") {
      out = await addOptimisation(g.mba, body, g.email, today)
    } else if (action === "archive_log") {
      const id = Number(body?.id)
      if (!(Number.isInteger(id) && id > 0)) return NextResponse.json({ error: "id is required." }, { status: 400 })
      out = await archiveOptimisation(g.mba, id, g.email)
    } else {
      const month = String(body?.month ?? "")
      const item = body?.item as MonthEndItem
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !MONTH_END_ITEMS.includes(item) || typeof body?.on !== "boolean") {
        return NextResponse.json({ error: "month, item and on are required." }, { status: 400 })
      }
      out = await setMonthEndMark(g.mba, month, item, body.on, g.email, today)
    }
    return out.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: out.error }, { status: out.status })
  } catch (err) {
    console.error("[api/mediaplans/mba/[mba_number]/live] POST", err)
    return NextResponse.json({ error: "Could not save that." }, { status: 500 })
  }
}

export const POST = withAdminAudit(handlePOST)
