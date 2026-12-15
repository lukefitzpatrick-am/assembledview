import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { addGeneralFolders, copyPitchFiles, fileContracts, makeTeam, readTeamsStep } from "@/lib/clientOnboarding/teams.server"
import { safeErrorMessage } from "@/lib/db/pgError"
import { normaliseEmail } from "@/lib/email/address"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * A client's Teams step (CC5a). Admin only, like the client hub.
 *   GET                                         the Team link, the General folders against the template, the last filing
 *   POST { action: "folders", names }           makes the ticked missing General folders
 *   POST { action: "file_contracts" }           files the live contract drafts and signed copies in General > 03. Contracts
 *   POST { action: "make_team", owners, members, isPublic }   CC5b: AV makes the Team (safe to press twice)
 *   POST { action: "copy_pitch" }               CC5b: copies the won opportunity's files into General > 02. Pitch
 */
type Ctx = { params: Promise<{ id: string }> }

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })

async function clientIdOf(params: Ctx["params"]): Promise<number | null> {
  const id = Number((await params).id)
  return Number.isInteger(id) && id > 0 ? id : null
}

export async function GET(request: NextRequest, { params }: Ctx) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const clientId = await clientIdOf(params)
  if (!clientId) return bad("Invalid client id")
  try {
    const step = await readTeamsStep(clientId, normaliseEmail(gate.session?.user?.email))
    return step ? NextResponse.json(step) : bad("Client not found.", 404)
  } catch (err) {
    console.error("[api/clients/teams GET]", err)
    return bad(safeErrorMessage(err), 500)
  }
}

async function handlePOST(request: NextRequest, { params }: Ctx) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const actor = normaliseEmail(gate.session?.user?.email)
  if (!actor) return bad("Your login has no email.")
  const clientId = await clientIdOf(params)
  if (!clientId) return bad("Invalid client id")
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    let out
    if (body?.action === "folders") {
      const names = Array.isArray(body.names) ? body.names.filter((n): n is string => typeof n === "string" && n.length <= 100).slice(0, 40) : []
      if (names.length === 0) return bad("Tick the folders to add.")
      out = await addGeneralFolders(clientId, names, actor)
    } else if (body?.action === "file_contracts") {
      out = await fileContracts(clientId, actor)
    } else if (body?.action === "make_team") {
      const list = (v: unknown) => (Array.isArray(v) ? v.filter((e): e is string => typeof e === "string" && e.length <= 200).slice(0, 25) : [])
      out = await makeTeam(clientId, { owners: list(body.owners), members: list(body.members), isPublic: body.isPublic === true }, actor)
    } else if (body?.action === "copy_pitch") {
      out = await copyPitchFiles(clientId, actor)
    } else return bad("Unknown action.")
    if (!out.ok) return bad(out.error, out.status)
    return NextResponse.json(out)
  } catch (err) {
    console.error("[api/clients/teams POST]", err)
    return bad(safeErrorMessage(err), 500)
  }
}

export const POST = withAdminAudit(handlePOST)
