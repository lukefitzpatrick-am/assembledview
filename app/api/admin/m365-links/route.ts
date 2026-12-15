import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { canonicalMba } from "@/lib/campaignFollows/store.server"
import { SHAREPOINT_HOST } from "@/lib/config/endpoints"
import { getDb } from "@/db"
import { normaliseEmail } from "@/lib/email/address"
import { m365ProvisioningLog } from "@/db/schema"
import { isFeatureOn } from "@/lib/features/server"
import { folderInClientSpace, parsePersonLink } from "@/lib/m365/links/personLink"
import { activeMove } from "@/lib/m365/links/previousCampaigns.server"
import {
  archiveLink,
  hideTeam,
  insertLinks,
  linkForCampaign,
  linksForClient,
  listActiveLinks,
  loadAvKeys,
  unlinkedCampaignsFor,
} from "@/lib/m365/links/store.server"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const NOT_READY = () => NextResponse.json({ error: "Run SQL 0143 first.", ready: false }, { status: 503 })

/**
 * Microsoft 365 links (admins). GET ?client=<code> | ?mba=<mba> | ?unlinkedFor=<code> | (all).
 * ?unlinkedFor= lists the client's campaigns with no campaign link (the "Link to a campaign" picker).
 * POST { action: "link", ... } stores a link a person picked;
 * POST { action: "unlink", id } archives one;
 * POST { action: "hide_team", teamId, name } marks a Team "not a client" (0147). Nothing here calls Microsoft.
 */
export async function GET(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const client = request.nextUrl.searchParams.get("client")
  const mba = request.nextUrl.searchParams.get("mba")
  const unlinkedFor = request.nextUrl.searchParams.get("unlinkedFor")
  try {
    if (unlinkedFor) {
      const campaigns = await unlinkedCampaignsFor(unlinkedFor)
      return campaigns === null ? NOT_READY() : NextResponse.json({ ready: true, campaigns })
    }
    if (mba) {
      const link = await linkForCampaign(mba)
      if (link === null) return NOT_READY()
      // zz Previous Campaigns (Q495): a moved campaign says so, and offers Move back.
      const moved = link && (await isFeatureOn("m365_previous_campaigns")) ? await activeMove(link.recordKey) : null
      return NextResponse.json({
        ready: true,
        link: link ? { ...link, moved: moved ? { at: moved.movedAt, by: moved.movedBy, fy: moved.fy, reason: moved.reason, archived: moved.channelArchived, error: moved.lastError } : null } : null,
      })
    }
    const links = client ? await linksForClient(client) : await listActiveLinks()
    return links === null ? NOT_READY() : NextResponse.json({ ready: true, links })
  } catch (err) {
    console.error("[api/admin/m365-links GET]", err)
    return NextResponse.json({ error: "Could not read the links." }, { status: 500 })
  }
}

async function handlePOST(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const actor = normaliseEmail(gate.session?.user?.email)
  if (!actor) return NextResponse.json({ error: "Your login has no email." }, { status: 400 })
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null

  try {
    if (body?.action === "unlink") {
      const id = Number(body.id)
      if (!Number.isSafeInteger(id) || id <= 0) return NextResponse.json({ error: "id is required." }, { status: 400 })
      const done = await archiveLink(id, actor)
      if (done === null) return NOT_READY()
      return done ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "No such link." }, { status: 404 })
    }
    if (body?.action === "hide_team") {
      const teamId = typeof body.teamId === "string" ? body.teamId.trim() : ""
      const name = typeof body.name === "string" ? body.name.trim() : ""
      if (!teamId || teamId.length > 200 || !name || name.length > 400) {
        return NextResponse.json({ error: "teamId and name are required." }, { status: 400 })
      }
      const stored = await hideTeam(teamId, name, actor)
      if (stored === null) return NextResponse.json({ error: "Run SQL 0147 first.", ready: false }, { status: 503 })
      return NextResponse.json({ ok: true })
    }
    if (body?.action !== "link") return NextResponse.json({ error: "action must be link, unlink or hide_team." }, { status: 400 })

    const parsed = parsePersonLink(body, SHAREPOINT_HOST)
    if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
    const link = parsed.link
    const { codes } = await loadAvKeys()
    if (!codes.includes(link.clientCode)) return NextResponse.json({ error: "Unknown client code." }, { status: 400 })
    if (link.recordType === "client" && link.recordKey !== link.clientCode) {
      return NextResponse.json({ error: "A client link's key is its code." }, { status: 400 })
    }
    if (link.recordType === "campaign") {
      const mba = await canonicalMba(getDb(), link.recordKey)
      if (!mba) return NextResponse.json({ error: "Campaign not found." }, { status: 404 })
      if (!mba.toLowerCase().startsWith(link.clientCode)) {
        return NextResponse.json({ error: `${mba} is not a ${link.clientCode} campaign.` }, { status: 400 })
      }
      link.recordKey = mba
    }
    if (link.itemId && link.recordType !== "client") {
      const active = await listActiveLinks()
      if (active === null) return NOT_READY()
      if (active.some((l) => l.itemId === link.itemId)) {
        return NextResponse.json({ error: "That folder already has a link. Unlink it first." }, { status: 409 })
      }
      if (link.recordType === "campaign") {
        // Phase B: a campaign's folder must be in its own client's Team and site.
        const clientLink = active.find((l) => l.recordType === "client" && l.recordKey.toLowerCase() === link.clientCode)
        const away = folderInClientSpace(link, clientLink)
        if (away) return NextResponse.json({ error: away }, { status: 400 })
      }
    }
    const stored = await insertLinks([link], "person", actor)
    if (stored === null) return NOT_READY()
    if (stored === 0) return NextResponse.json({ error: "That record already has a link. Unlink it first." }, { status: 409 })
    if (link.recordType === "campaign") {
      await getDb()
        .insert(m365ProvisioningLog)
        .values({ entityType: "campaign", entityId: link.recordKey, action: "channel_linked", actor, outcome: "success", error: link.name })
        .catch((err) => console.error("[api/admin/m365-links] provisioning log", err))
    }
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error("[api/admin/m365-links POST]", err)
    return NextResponse.json({ error: "Could not save the link." }, { status: 500 })
  }
}

export const POST = withAdminAudit(handlePOST)
