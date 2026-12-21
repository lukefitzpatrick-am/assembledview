import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import {
  clientOpenCampaigns,
  clientTeamsState,
  createCampaignShell,
  getShell,
  listShells,
  suggestedTeam,
  updateShellDates,
} from "@/lib/campaignSetup/store.server"
import { createShellFromChannel, parseChannelFolder } from "@/lib/campaignSetup/fromChannel.server"
import { parseSetupInput } from "@/lib/campaignSetup/validate"
import { loadRosterPeople } from "@/lib/codex/rosterRead"
import { isStaffEmail } from "@/lib/m365/links/write"
import { apiErrorResponse } from "@/lib/http/apiErrorResponse.server"
import { melbourneParts } from "@/lib/dates/melbourne"
import { normaliseEmail } from "@/lib/email/address"
import { isFeatureOn } from "@/lib/features/server"
import { END_BEFORE_START_MESSAGE } from "@/lib/mediaplan/dateOrder"
import { requireAdmin } from "@/lib/requireRole"
import { ClientArchivedError } from "@/lib/clients/archive.server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * Create campaign (phase A, switch campaign_shell_create). Admin only; clients
 * never see campaign shells.
 *   GET                 the shells (campaigns with no plan yet), for the list and home
 *   GET ?mba=           one campaign made by Create campaign (the campaign page)
 *   GET ?clientId=      the Create screen's client facts: Teams link, suggested team, open campaigns
 *   GET ?staff=1        active staff on the Codex roster, for the people pickers
 *   POST                make the shell (quick; no Microsoft 365)
 *   POST {..., fromChannel} phase B: make the shell for a channel made in Teams first, and link it
 *   PATCH {mba,start,end} change a shell's dates before its plan exists
 */
const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404 })
const YMD = /^\d{4}-\d{2}-\d{2}$/

/** The Codex roster (active Assembled Media staff), for the account lead and team pickers. Typing an address still works without it. */
function rosterStaff(): Promise<{ email: string; name: string }[]> {
  return loadRosterPeople()
    .then((rows) => rows.filter((m) => m.active !== false && isStaffEmail(m.email)).map((m) => ({ email: m.email.toLowerCase(), name: m.name || m.email })))
    .catch(() => [])
}

export async function GET(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("campaign_shell_create"))) return notFound()
  const params = new URL(request.url).searchParams
  try {
    const mba = (params.get("mba") ?? "").trim()
    if (mba) {
      const shell = await getShell(mba)
      return shell ? NextResponse.json({ shell }) : notFound()
    }
    // Staff for the people pickers, before a client is picked.
    if (params.get("staff") === "1") return NextResponse.json({ staff: await rosterStaff() })
    const clientId = Number(params.get("clientId"))
    if (params.has("clientId")) {
      if (!Number.isInteger(clientId) || clientId <= 0) return NextResponse.json({ error: "clientId is required." }, { status: 400 })
      const today = melbourneParts(new Date()).ymd
      const [teams, suggested, open, staff] = await Promise.all([
        clientTeamsState(clientId),
        suggestedTeam(clientId),
        clientOpenCampaigns(clientId, today),
        rosterStaff(),
      ])
      return NextResponse.json({ teams, suggested, open, staff, m365On: await isFeatureOn("m365_campaign_create") })
    }
    const shells = await listShells()
    return NextResponse.json({ shells: shells ?? [], ready: shells !== null })
  } catch (err) {
    return apiErrorResponse(request, err, { action: "Load campaign set-up", user: gate.session?.user ?? null, saved: "read", appErrorText: true })
  }
}

async function handlePOST(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("campaign_shell_create"))) return notFound()
  const actor = normaliseEmail(gate.session?.user?.email)
  if (!actor) return NextResponse.json({ error: "Your login has no email." }, { status: 400 })
  const raw = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (raw?.fromChannel) return createFromChannel(request, raw, actor, gate.session?.user ?? null)
  const parsed = parseSetupInput(raw, melbourneParts(new Date()).ymd)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  if (parsed.value.teamsSkippedReason === null && !(await isFeatureOn("m365_campaign_create"))) {
    return NextResponse.json({ error: "Set up in Teams is switched off. Untick it and give the reason." }, { status: 400 })
  }
  try {
    const out = await createCampaignShell(parsed.value, actor)
    if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status })
    const v = out.value
    return NextResponse.json({ ok: true, mba: v.mba, replayed: v.replayed, tasksMade: v.tasksMade, warnings: v.warnings, campaignPageUrl: `/mediaplans/mba/${encodeURIComponent(v.mba)}` })
  } catch (err) {
    if (err instanceof ClientArchivedError) return NextResponse.json({ error: err.message }, { status: 409 })
    // Q858-869: the shell, its Teams set-up and tasks are separate steps, so some may have saved.
    return apiErrorResponse(request, err, { action: "Create campaign", user: gate.session?.user ?? null, saved: "unknown", appErrorText: true })
  }
}

/** Phase B: no Teams call (the channel exists); the lead is the team; then the scanned channel is linked. */
async function createFromChannel(request: NextRequest, raw: Record<string, unknown>, actor: string, user: { email?: unknown } | null) {
  const folder = parseChannelFolder(raw.fromChannel)
  if (!folder.ok) return NextResponse.json({ error: folder.error }, { status: 400 })
  const lead = typeof raw.accountLead === "string" ? raw.accountLead : ""
  const parsed = parseSetupInput(
    { ...raw, team: [lead], setUpTeams: false, teamsSkippedReason: `Made from the existing channel "${folder.link.name}".`.slice(0, 500) },
    melbourneParts(new Date()).ymd,
  )
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  try {
    const out = await createShellFromChannel(parsed.value, folder.link, actor)
    if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status })
    const v = out.value
    return NextResponse.json({ ok: true, mba: v.mba, linked: out.linked ?? false, replayed: v.replayed, warnings: v.warnings, campaignPageUrl: `/mediaplans/mba/${encodeURIComponent(v.mba)}` })
  } catch (err) {
    if (err instanceof ClientArchivedError) return NextResponse.json({ error: err.message }, { status: 409 })
    return apiErrorResponse(request, err, { action: "Create campaign from a Teams channel", user, saved: "unknown", appErrorText: true })
  }
}

async function handlePATCH(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("campaign_shell_create"))) return notFound()
  const body = (await request.json().catch(() => null)) as { mba?: unknown; start?: unknown; end?: unknown } | null
  const mba = typeof body?.mba === "string" ? body.mba.trim() : ""
  const start = typeof body?.start === "string" ? body.start.trim() : ""
  const end = typeof body?.end === "string" ? body.end.trim() : ""
  if (!mba || !YMD.test(start) || !YMD.test(end)) return NextResponse.json({ error: "mba, start and end are required." }, { status: 400 })
  if (end < start) return NextResponse.json({ error: END_BEFORE_START_MESSAGE }, { status: 400 })
  try {
    const ok = await updateShellDates(mba, start, end)
    if (!ok) return NextResponse.json({ error: "Only a campaign with no plan yet can change its dates here. Change them in the plan." }, { status: 409 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return apiErrorResponse(request, err, { action: "Change campaign dates", user: gate.session?.user ?? null, appErrorText: true })
  }
}

export const POST = withAdminAudit(handlePOST)
export const PATCH = withAdminAudit(handlePATCH)
